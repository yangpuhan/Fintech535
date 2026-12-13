"""
The rule, in one place, for the backtest on the page and the nightly tracker.

    universe   the 20 largest S&P 500 companies by market cap on the first
               session of each year (one share class per company)
    implied    at the last close before the report, the at-the-money call plus
               put on the first weekly expiring after the reaction day, at the
               mid, divided by the share price: the move the options priced
    reaction   the first session that trades on the news (the next day for a
               report after the close, the same day for one before the open)
    surprise   |close-to-close move into the reaction day| > implied
    trend      the stock's return minus SPY's from the close of its previous
               reaction day to the last close before this report (the last
               60 sessions when no earlier report is on file)
    signal     a surprise whose move goes against that trend
    trade      the next open, in the direction of the move, with an equal and
               opposite SPY position beside it. Out at the open 16 sessions
               on, or at the open after the third session if the trade is
               losing at that close
    size       35% of equity a position; with three or more open, all scale
               down so the stock side never exceeds equity. Idle cash sits in
               a T-bill ETF, modelled at the 3-month T-bill rate
    costs      5 bp a side on the stock and on SPY: 20 bp a round trip

Reports that are not signals are followed the same way as two control groups:
surprises that went with the trend, and reports that stayed inside the implied
move.
"""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(__file__).resolve().parent / "data"
OUT = ROOT / "docs" / "drift" / "tracker.json"

HOLD = 16            # sessions
CHECK = 3            # sessions; a trade losing at this close leaves at the next open
SIZE = 0.35          # of equity, per position
COST = 10e-4         # charged on entry and on exit (stock + SPY, 5 bp each)
TREND_FALLBACK = 60  # sessions of trend when no earlier report is on file
TREND_MIN = 15       # a previous report closer than this many sessions is not used
PAUSE_N = 10         # trades in the short window
LONG_DAYS = 730      # the long window, in calendar days
LOW_SURPRISE = 0.20  # share of reports beating the implied move
GROUPS = ("signal", "with_trend", "no_surprise")


def tick(ric: str) -> str:
    t = ric.split(".")[0].upper()
    return {"GOOG": "GOOGL"}.get(t, t)


# ---------------------------------------------------------------- data

def load():
    u = json.load(open(DATA / "universe.json"))
    ev = pd.read_csv(DATA / "events.csv", parse_dates=["t0", "t1"])
    bars = pd.read_csv(DATA / "bars.csv.gz", parse_dates=["date"])
    rate = pd.read_csv(DATA / "rate.csv", parse_dates=["date"]).set_index("date")["yield"]
    return u, ev, bars, rate


def panel(bars: pd.DataFrame, field: str) -> pd.DataFrame:
    return bars.pivot_table(index="date", columns="name", values=field).sort_index()


# ---------------------------------------------------------------- signals

def classify(ev: pd.DataFrame, Cl: pd.DataFrame) -> pd.DataFrame:
    """Every report with its surprise, its trend (percent, relative to SPY) and its group."""
    pos = {d: i for i, d in enumerate(Cl.index)}
    trend = []
    for r in ev.itertuples():
        i0 = pos.get(r.t0)
        if i0 is None or r.name not in Cl.columns:
            trend.append(np.nan)
            continue
        prev = ev[(ev["name"] == r.name) & (ev["t1"] < r.t0)]
        a = pos.get(prev["t1"].max()) if len(prev) else None
        if a is None or i0 - a < TREND_MIN:
            a = max(0, i0 - TREND_FALLBACK)
        c, s = Cl[r.name], Cl["SPY"]
        x = (c.iat[i0] / c.iat[a] - 1) - (s.iat[i0] / s.iat[a] - 1)
        trend.append(float(x) * 100 if i0 > a and np.isfinite(x) else np.nan)
    out = ev.copy()
    out["trend"] = trend
    out["surprise"] = out["move"].abs() > out["implied"]
    against = out["trend"].notna() & (np.sign(out["trend"]) != np.sign(out["move"]))
    out["group"] = np.where(out["surprise"] & against, "signal",
                            np.where(out["surprise"], "with_trend", "no_surprise"))
    return out


# ---------------------------------------------------------------- trades

def trades(ev: pd.DataFrame, O: pd.DataFrame, Cl: pd.DataFrame, group: str | bool = "signal") -> list[dict]:
    """The trades of one group (signals by default), each as a daily path of hedged returns."""
    if group is True:
        group = "signal"
    ev = ev if "group" in ev.columns else classify(ev, Cl)
    spy_o, spy_c = O["SPY"], Cl["SPY"]
    sess = Cl.index
    out = []
    for r in ev[ev["group"] == group].itertuples():
        if r.name not in Cl.columns:
            continue
        d = 1 if r.move > 0 else -1
        after = sess[sess > r.t1]
        if not len(after):
            continue
        days = after[: HOLD + 1]
        path, kind = {}, None
        for j, t in enumerate(days):
            p = sess[sess.get_loc(t) - 1]
            stop = j == CHECK and (1 + pd.Series(path)).prod() - 1 < 0
            if j == 0:
                s, m = Cl.at[t, r.name] / O.at[t, r.name] - 1, spy_c[t] / spy_o[t] - 1
            elif j == HOLD or stop:
                s, m = O.at[t, r.name] / Cl.at[p, r.name] - 1, spy_o[t] / spy_c[p] - 1
            else:
                s, m = Cl.at[t, r.name] / Cl.at[p, r.name] - 1, spy_c[t] / spy_c[p] - 1
            path[t] = d * (s - m) - (COST if j == 0 else 0.0)
            if stop:
                kind = "stop"
                break
            if j == HOLD:
                kind = "time"
        closed = kind is not None
        if closed:
            path[list(path)[-1]] -= COST
        ser = pd.Series(path, dtype=float)
        out.append(dict(name=r.name, t1=r.t1, dir=d, implied=r.implied, move=r.move, trend=r.trend,
                        entry=ser.index[0], exit=ser.index[-1] if closed else None, closed=closed, kind=kind,
                        held=len(ser), ret=float((1 + ser).prod() - 1), path=ser))
    return out


def portfolio(tr: list[dict], cal: pd.DatetimeIndex) -> pd.Series:
    """Daily excess return over cash of the book: SIZE each, scaled when the stock side would exceed equity."""
    if not tr:
        return pd.Series(0.0, index=cal)
    M = pd.concat([t["path"] for t in tr], axis=1).reindex(cal)
    n = M.notna().sum(axis=1)
    return (M.fillna(0) * SIZE).sum(axis=1) / np.maximum(1, n * SIZE)


def tbill_daily(rate: pd.Series, cal: pd.DatetimeIndex) -> pd.Series:
    r = rate.reindex(cal).ffill().bfill() / 100
    days = pd.Series(cal, index=cal).diff().dt.days.fillna(0)
    return (r.shift(1).bfill() * days / 360).fillna(0)


def stats(q: pd.Series, rf: pd.Series) -> dict:
    eq = (1 + q).cumprod()
    yrs = (q.index[-1] - q.index[0]).days / 365.25
    ex = q - rf
    by = q.groupby(q.index.year).apply(lambda z: (1 + z).prod() - 1)
    return {"cagr": round((eq.iloc[-1] ** (1 / yrs) - 1) * 100, 1),
            "vol": round(q.std() * np.sqrt(252) * 100, 1),
            "sharpe": round(ex.mean() / ex.std() * np.sqrt(252), 2) if ex.std() > 0 else None,
            "max_dd": round((eq / eq.cummax() - 1).min() * 100, 1),
            "years": {str(y): round(v * 100, 1) for y, v in by.items()}}


def _mean(x):
    return float(np.mean(x) * 100) if len(x) else None


# ---------------------------------------------------------------- status

def status(tr: list[dict], with_trend: list[dict], ev: pd.DataFrame, today: pd.Timestamp) -> dict:
    closed = sorted([t for t in tr if t["closed"]], key=lambda t: t["exit"])
    lastn = [t["ret"] for t in closed[-PAUSE_N:]]
    recent = [t["ret"] for t in closed if (today - t["exit"]).days <= LONG_DAYS]
    other = [t["ret"] for t in with_trend if t["closed"] and (today - t["exit"]).days <= LONG_DAYS]
    q = ev.assign(season=ev.t1.dt.to_period("Q"), sur=ev.move.abs() > ev.implied)
    seasons = q.groupby("season").agg(n=("sur", "size"), rate=("sur", "mean"))
    done = seasons[(seasons.index < today.to_period("Q")) & (seasons.n >= 10)].tail(2)
    s1, s2, s3 = _mean(lastn), _mean(recent), _mean(other)
    return {
        "short": {"value": s1, "n": len(lastn), "rule": f"average of the last {PAUSE_N} closed trades < 0: no new trades",
                  "tripped": s1 is not None and s1 < 0},
        "long": {"value": s2, "n": len(recent), "rule": "average of the trades closed in the last two years < 0: the thesis is wrong",
                 "tripped": s2 is not None and s2 < 0},
        "trend": {"value": [s2, s3], "n": [len(recent), len(other)],
                  "rule": "over the last two years, signals average less than surprises that went with the trend: the trend condition is wrong",
                  "tripped": s2 is not None and s3 is not None and s2 < s3},
        "surprise": {"value": [round(float(x) * 100, 1) for x in done["rate"]], "seasons": [str(p) for p in done.index],
                     "rule": f"fewer than {LOW_SURPRISE:.0%} of reports beat the implied move in two straight seasons: the options caught up",
                     "tripped": len(done) == 2 and bool((done["rate"] < LOW_SURPRISE).all())},
    }


def rolling(tr: list[dict]) -> dict:
    closed = sorted([t for t in tr if t["closed"]], key=lambda t: t["exit"])
    if len(closed) < PAUSE_N:
        return {"dates": [], "avg": []}
    r = pd.Series([t["ret"] for t in closed], index=[t["exit"] for t in closed]).rolling(PAUSE_N).mean().dropna()
    return {"dates": [str(d.date()) for d in r.index], "avg": [round(v * 100, 3) for v in r]}


def cumulative(tr: list[dict]) -> dict:
    """Sum of trade returns in order of entry: what following every trade of a group earned."""
    tr = sorted(tr, key=lambda t: t["entry"])
    c = np.cumsum([t["ret"] * 100 for t in tr])
    return {"dates": [str(t["entry"].date()) for t in tr], "cum": [round(float(x), 3) for x in c],
            "name": [t["name"] for t in tr]}


def _r(x, n=1):
    return None if x is None or not np.isfinite(x) else round(float(x), n)


def build_json(u, ev, bars, rate, generated: str, note: str = "") -> dict:
    O, Cl = panel(bars, "open"), panel(bars, "close")
    ev = classify(ev, Cl)
    sig, wt, ns = (trades(ev, O, Cl, g) for g in GROUPS)
    cal = Cl.loc["2022-01-03":].index
    rf = tbill_daily(rate, cal)
    book = portfolio(sig, cal) + rf
    spy = Cl["SPY"].reindex(cal).pct_change().fillna(0)
    today = Cl.index[-1]
    st = status(sig, wt, ev, today)
    closed = [t for t in sig if t["closed"]]
    r = np.array([t["ret"] for t in closed])
    open_tr = [t for t in sig if not t["closed"]]
    last = sorted(sig, key=lambda t: t["entry"])[-12:]
    eq = (1 + book).cumprod()
    yrs = (today - pd.Timestamp("2022-01-03")).days / 365.25
    side = lambda s: [t["ret"] for t in closed if t["dir"] == s]
    return {
        "generated_utc": generated, "through": str(today.date()), "note": note,
        "spec": {"hold": HOLD, "check": CHECK, "size": SIZE, "pause_n": PAUSE_N, "cost_bp_round_trip": COST * 2e4},
        "universe": {y: [tick(x) for x in rics] for y, rics in u["top20"].items()},
        "counts": {"reports": int(len(ev)), "surprises": int(ev["surprise"].sum()), "signals": len(sig),
                   "with_trend": len(wt), "closed": len(closed), "stopped": sum(t["kind"] == "stop" for t in closed),
                   "per_year": round(len(sig) / yrs, 1),
                   "surprise_rate": round(float(ev["surprise"].mean()) * 100, 1)},
        "trade": {"mean": round(float(r.mean()) * 100, 2), "median": round(float(np.median(r)) * 100, 2),
                  "win": round(float((r > 0).mean()) * 100, 0),
                  "t": round(float(r.mean() / r.std(ddof=1) * np.sqrt(len(r))), 2),
                  "long": _r(_mean(side(1)), 2), "short": _r(_mean(side(-1)), 2),
                  "with_trend_mean": _r(_mean([t["ret"] for t in wt if t["closed"]]), 2),
                  "no_surprise_mean": _r(_mean([t["ret"] for t in ns if t["closed"]]), 2),
                  "stopped_mean": _r(_mean([t["ret"] for t in closed if t["kind"] == "stop"]), 2),
                  "full_mean": _r(_mean([t["ret"] for t in closed if t["kind"] == "time"]), 2)},
        "backtest": {"strategy": stats(book, rf), "spy": stats(spy, rf), "tbills": stats(rf, rf),
                     "equity": {"dates": [str(d.date()) for d in eq.index[::2]], "strategy": [round(float(x), 4) for x in eq.iloc[::2]],
                                "spy": [round(float(x), 4) for x in (1 + spy).cumprod().iloc[::2]]}},
        "tracker": {"signals": cumulative(sig), "with_trend": cumulative(wt), "no_surprise": cumulative(ns),
                    "rolling": rolling(sig)},
        "status": st,
        "open": [{"name": t["name"], "dir": "long" if t["dir"] > 0 else "short", "entry": str(t["entry"].date()),
                  "held": t["held"], "ret": round(t["ret"] * 100, 2), "implied": round(t["implied"], 1),
                  "move": round(t["move"], 1), "trend": _r(t["trend"])} for t in open_tr],
        "recent": [{"name": t["name"], "dir": "long" if t["dir"] > 0 else "short", "reaction": str(t["t1"].date()),
                    "implied": round(t["implied"], 1), "move": round(t["move"], 1), "trend": _r(t["trend"]),
                    "entry": str(t["entry"].date()), "exit": str(t["exit"].date()) if t["exit"] is not None else None,
                    "closed": t["closed"], "kind": t["kind"], "ret": round(t["ret"] * 100, 2)} for t in reversed(last)],
        "latest_reports": [{"name": x.name, "reaction": str(x.t1.date()), "implied": round(x.implied, 1), "move": round(x.move, 1),
                            "trend": _r(x.trend), "group": x.group}
                           for x in ev.sort_values("t1").tail(10).itertuples()][::-1],
    }
