"""
The robustness check behind one sentence on the page: holding two and a half
to four weeks, checking after two to four sessions, or measuring the trend
over a fixed 40 to 100 sessions instead of since the last report all give
similar results.

    python -m drift.robust

Each row changes one setting of core.py and leaves the rest as published.
Reads drift/data only; no LSEG. Not shown on the page.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from . import core

BASE = dict(HOLD=core.HOLD, CHECK=core.CHECK, TREND_FALLBACK=core.TREND_FALLBACK, TREND_MIN=core.TREND_MIN)


def _sharpe(q: pd.Series, rf: pd.Series) -> float:
    ex = q - rf
    return float(ex.mean() / ex.std() * np.sqrt(252)) if ex.std() > 0 else float("nan")


def run(label: str, **over) -> dict:
    for k, v in {**BASE, **over}.items():
        setattr(core, k, v)
    u, ev, bars, rate = core.load()
    O, Cl = core.panel(bars, "open"), core.panel(bars, "close")
    ev = core.classify(ev, Cl)
    sig, wt = core.trades(ev, O, Cl, "signal"), core.trades(ev, O, Cl, "with_trend")
    cal = Cl.loc["2022-01-03":].index
    rf = core.tbill_daily(rate, cal)
    q = core.portfolio(sig, cal) + rf
    s = core.stats(q, rf)
    r = np.array([t["ret"] for t in sig if t["closed"]])
    w = np.array([t["ret"] for t in wt if t["closed"]])
    early = q.index < "2025-01-01"
    return {"variant": label, "trades": len(r), "mean %": r.mean() * 100,
            "t": r.mean() / r.std(ddof=1) * np.sqrt(len(r)), "with-trend %": w.mean() * 100,
            "a year %": s["cagr"], "Sharpe": s["sharpe"], "max DD %": s["max_dd"],
            "Sharpe 22-24": _sharpe(q[early], rf[early]), "Sharpe 25-26": _sharpe(q[~early], rf[~early]),
            **{y: v for y, v in s["years"].items()}}


def main() -> None:
    rows = [run("published: hold 16, check 3, trend since last report")]
    rows += [run(f"hold {h}", HOLD=h) for h in range(13, 21) if h != core.HOLD]
    rows += [run(f"check {c}", CHECK=c) for c in (2, 4)]
    rows += [run(f"trend over the last {n} sessions", TREND_FALLBACK=n, TREND_MIN=10**9) for n in (40, 60, 80, 100)]
    for k, v in BASE.items():
        setattr(core, k, v)
    pd.set_option("display.width", 250)
    pd.set_option("display.max_columns", 30)
    print(pd.DataFrame(rows).round(2).to_string(index=False))


if __name__ == "__main__":
    main()
