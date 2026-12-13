// Earnings Surprise Drift: draws drift/tracker.json, which the nightly Action
// rebuilds (python -m drift.tracker). Numbers in the text are filled in from the
// same file so the prose and the tables never disagree.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var BASE = new URL('.', document.currentScript.src).href;
  var css = getComputedStyle(document.documentElement);
  var v = function (n) { return css.getPropertyValue(n).trim(); };
  var C = { sig: v('--sig'), spy: v('--spy'), ctl: v('--ctl'), ink: v('--ink'), muted: v('--muted'), hair: v('--hair'), rule: v('--rule') };
  var SANS = v('--sans');
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  // signed percentage with a real minus sign
  function pct(x, d) {
    if (x == null) return '–';
    var s = Math.abs(x).toFixed(d == null ? 1 : d) + '%';
    return x > 0 ? '+' + s : x < 0 ? '−' + s : s;
  }
  function num(x, d) { return x == null ? '–' : (x < 0 ? '−' : '') + Math.abs(x).toFixed(d == null ? 1 : d) + '%'; }
  function cls(x) { return x == null ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : ''; }
  function day(s) {
    if (!s) return '–';
    var p = s.split('-');
    return +p[2] + ' ' + MON[+p[1] - 1] + ' ' + p[0];
  }
  function set(id, text) { if ($(id)) $(id).textContent = text; }
  function last(a) { return a[a.length - 1]; }

  function table(id, head, rows, rightFrom) {
    var h = '<tr>' + head.map(function (x, i) {
      return '<th class="' + (i >= rightFrom ? 'r' : '') + '">' + x + '</th>';
    }).join('') + '</tr>';
    var b = rows.map(function (r) {
      return '<tr class="' + (r.hl ? 'hl' : '') + '">' + r.cells.map(function (c, i) {
        var o = typeof c === 'object' && c !== null ? c : { t: c };
        return '<td class="' + (i >= rightFrom ? 'r ' : '') + (o.c || '') + '">' + (o.h != null ? o.h : esc(o.t)) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    $(id).innerHTML = h + b;
  }

  function text(j) {
    var t = j.trade, b = j.backtest, s = j.tracker, n = j.counts;
    set('v-signals', n.signals);
    set('v-mean', pct(t.mean, 2));
    set('v-wt', pct(t.with_trend_mean, 2));
    set('v-ns', num(-t.no_surprise_mean, 2));
    set('v-cagr', num(b.strategy.cagr));
    set('v-spy', num(b.spy.cagr));
    set('v-peryear', Math.round(n.per_year));
    set('v-sigcum', pct(last(s.signals.cum), 0));
    set('v-sign', s.signals.cum.length);
    set('v-wtcum', pct(last(s.with_trend.cum), 0));
    set('v-wtn', s.with_trend.cum.length);
    set('v-nscum', pct(last(s.no_surprise.cum), 0));
    set('v-nsn', s.no_surprise.cum.length);
    set('r-mean', pct(t.mean, 2));
    set('r-mean1', num(t.mean, 1));
    set('r-med', pct(t.median, 2));
    set('r-win', Math.round(t.win));
    set('r-n', n.closed);
    set('r-t', t.t.toFixed(1));
    set('r-stopn', n.stopped);
    set('r-stopmean', num(-t.stopped_mean, 1));
    set('r-fulln', n.closed - n.stopped);
    set('r-fullmean', num(t.full_mean, 1));
    set('r-long', pct(t.long, 2));
    set('r-short', pct(t.short, 2));
    set('r-cagr', num(b.strategy.cagr));
    set('r-spy', num(b.spy.cagr));
    set('r-bill', num(b.tbills.cagr));
    set('r-vol', Math.round(b.strategy.vol) + '%');
    set('r-spyvol', Math.round(b.spy.vol) + '%');
    set('r-dd', num(b.strategy.max_dd));
    set('r-spydd', num(b.spy.max_dd));
    set('r-sharpe', b.strategy.sharpe.toFixed(2));
    set('r-spysharpe', b.spy.sharpe.toFixed(2));
    set('r-alpha', Math.round(b.strategy.cagr - b.tbills.cagr) + '%');
    var y = Object.keys(j.universe).sort().pop();
    set('u-now', 'In ' + y + ': ' + j.universe[y].join(', ') + '.');
  }

  function status(j) {
    var s = j.status, sp = j.spec, msg;
    if (s.long.tripped || s.surprise.tripped) {
      msg = '<b>Thesis wrong.</b> One of the long-window conditions has tripped, so the rule takes no new trades.';
    } else if (s.short.tripped) {
      msg = '<b>Paused.</b> The last ' + sp.pause_n + ' closed trades average ' + pct(s.short.value, 2) + ', so a new signal is ' +
        'recorded in the tracker but not traded until that average is back above zero.';
    } else {
      msg = '<b>Active.</b> The last ' + sp.pause_n + ' closed trades average ' + pct(s.short.value, 2) +
        ' and the long-window checks hold, so new signals are taken.';
    }
    if (s.trend.tripped) {
      msg += ' The trend check has failed: over two years the signals did worse than surprises that went with the trend.';
    }
    if (j.open.length) {
      msg += ' Open: ' + j.open.map(function (t) {
        var when = t.held < sp.check ? ', checked at the close of day ' + sp.check : '';
        return esc(t.name) + ' ' + t.dir + ' since ' + day(t.entry) + ' (day ' + t.held + ' of ' + sp.hold + ', ' +
          pct(t.ret, 1) + ' so far' + when + ')';
      }).join('; ') + '.';
    } else {
      msg += ' No positions are open.';
      if (j.through.slice(5, 7) === '12') {
        msg += ' December is quiet: Oracle and Broadcom are the only top-20 companies that report before the January season.';
      }
    }
    $('status').innerHTML = 'Status with data through ' + day(j.through) + ': ' + msg;
  }

  // shared chart styling: recessive 1px solid grid, no axis lines, sans text in the page's inks
  function axis(extra) {
    var a = { gridcolor: C.hair, gridwidth: 1, zeroline: false, showline: false, ticks: '', tickfont: { size: 12, color: C.muted } };
    for (var k in extra) a[k] = extra[k];
    return a;
  }
  function endLabel(x, y, text, yref) {
    return { x: x, y: y, xref: 'x', yref: yref || 'y', text: text, showarrow: false, xanchor: 'left', xshift: 8,
      font: { family: SANS, size: 12.5, color: C.ink }, align: 'left' };
  }
  // end labels whose values sit close together get pushed apart vertically, so they never overlap
  function spread(labels, lo, hi, px) {
    var need = 36, ls = labels.slice().sort(function (a, b) { return b.y - a.y; });
    var at = ls.map(function (l) { return (hi - l.y) / (hi - lo) * px; });   // pixels from the top
    var pos = at.slice();
    for (var i = 1; i < pos.length; i++) if (pos[i] - pos[i - 1] < need) pos[i] = pos[i - 1] + need;
    var drift = (pos.reduce(function (a, b) { return a + b; }, 0) - at.reduce(function (a, b) { return a + b; }, 0)) / pos.length;
    ls.forEach(function (l, i) { var sh = -(pos[i] - drift - at[i]); if (Math.abs(sh) > 0.5) l.yshift = sh; });
  }
  function range(arrs) {
    var all = [].concat.apply([], arrs);
    return [Math.min.apply(null, all), Math.max.apply(null, all)];
  }
  var CONFIG = { displayModeBar: false, responsive: true };

  function tracker(j) {
    var s = j.tracker.signals, w = j.tracker.with_trend, ns = j.tracker.no_surprise, r = j.tracker.rolling, sp = j.spec;
    var traces = [
      { x: ns.dates, y: ns.cum, mode: 'lines', line: { color: C.ctl, width: 1.5, shape: 'hv', dash: 'dot' },
        hovertemplate: 'no surprise, running sum %{y:.0f}%<extra></extra>' },
      { x: w.dates, y: w.cum, text: w.name, mode: 'lines', line: { color: C.ctl, width: 2, shape: 'hv' },
        hovertemplate: '%{text} entered %{x|%d %b %Y}<br>surprise with the trend, running sum %{y:.0f}%<extra></extra>' },
      { x: s.dates, y: s.cum, text: s.name, mode: 'lines', line: { color: C.sig, width: 2, shape: 'hv' },
        hovertemplate: '%{text} entered %{x|%d %b %Y}<br>signals, running sum %{y:.0f}%<extra></extra>' },
      { x: r.dates, y: r.avg, mode: 'lines', xaxis: 'x', yaxis: 'y2', line: { color: C.sig, width: 1.5 },
        hovertemplate: '%{x|%d %b %Y}: last ' + sp.pause_n + ' closed trades average %{y:.2f}%<extra></extra>' }
    ];
    var labs = [endLabel(last(s.dates), last(s.cum), '<b>Signals</b><br>' + pct(last(s.cum), 0)),
                endLabel(last(w.dates), last(w.cum), '<b>Surprise, with trend</b><br>' + pct(last(w.cum), 0)),
                endLabel(last(ns.dates), last(ns.cum), '<b>No surprise</b><br>' + pct(last(ns.cum), 0))];
    var rg = range([s.cum, w.cum, ns.cum]);
    spread(labs, rg[0], rg[1], (560 - 62) * 0.64);
    var first = [s.dates[0], w.dates[0], ns.dates[0]].sort()[0];
    var lay = {
      font: { family: SANS, size: 12, color: C.muted }, paper_bgcolor: '#fff', plot_bgcolor: '#fff',
      margin: { l: 52, r: 150, t: 28, b: 34 }, showlegend: false, hovermode: 'closest',
      hoverlabel: { bgcolor: '#fff', bordercolor: C.rule, font: { family: SANS, size: 12.5, color: C.ink } },
      xaxis: axis({ type: 'date', anchor: 'y2', range: [first, j.through], showspikes: true, spikemode: 'across', spikethickness: 1, spikecolor: C.rule, spikedash: 'solid' }),
      yaxis: axis({ domain: [0.36, 1], ticksuffix: '%' }),
      yaxis2: axis({ domain: [0, 0.24], ticksuffix: '%' }),
      shapes: [
        { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 0, y1: 0, line: { color: C.rule, width: 1 } },
        { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y2', y0: 0, y1: 0, line: { color: C.ink, width: 1 } }
      ],
      annotations: labs.concat([
        { xref: 'paper', x: 0, yref: 'paper', y: 1, yanchor: 'bottom', yshift: 6, showarrow: false, xanchor: 'left',
          text: 'Running sum of trade returns', font: { family: SANS, size: 12.5, color: C.ink } },
        { xref: 'paper', x: 0, yref: 'paper', y: 0.24, yanchor: 'bottom', yshift: 6, showarrow: false, xanchor: 'left',
          text: 'Average of the last ' + sp.pause_n + ' closed trades (below zero: no new trades)', font: { family: SANS, size: 12.5, color: C.ink } }
      ])
    };
    Plotly.newPlot('chart', traces, lay, CONFIG);
    $('chart-cap').innerHTML = '<b>Figure 1.</b> The tracker, data through ' + esc(day(j.through)) + ' (rebuilt ' + esc(j.generated_utc) +
      '). Each step is one trade, added on its entry date: the stock’s return minus SPY’s in the direction of the earnings move, ' +
      'held ' + sp.hold + ' sessions or closed after ' + sp.check + ' if losing, after 20 bp of costs. Returns are summed, not compounded. ' +
      j.counts.reports + ' reports since January 2022: ' + j.counts.surprises + ' (' + j.counts.surprise_rate + '%) moved more than the ' +
      'options priced, and ' + j.counts.signals + ' of those went against the stock’s trend. The two grey lines take the same trade ' +
      'after the other reports.';
  }

  function equity(j) {
    var e = j.backtest.equity,
        labs = [endLabel(last(e.dates), last(e.strategy), '<b>The rule</b><br>$' + last(e.strategy).toFixed(2)),
                endLabel(last(e.dates), last(e.spy), '<b>SPY</b><br>$' + last(e.spy).toFixed(2))],
        rg = range([e.strategy, e.spy]);
    spread(labs, rg[0], rg[1], 400 - 62);
    Plotly.newPlot('equity', [
      { x: e.dates, y: e.spy, mode: 'lines', line: { color: C.spy, width: 2 }, hovertemplate: 'SPY $%{y:.2f}<extra></extra>' },
      { x: e.dates, y: e.strategy, mode: 'lines', line: { color: C.sig, width: 2 }, hovertemplate: 'The rule $%{y:.2f}<extra></extra>' }
    ], {
      font: { family: SANS, size: 12, color: C.muted }, paper_bgcolor: '#fff', plot_bgcolor: '#fff',
      margin: { l: 52, r: 96, t: 28, b: 34 }, showlegend: false, hovermode: 'x unified',
      hoverlabel: { bgcolor: '#fff', bordercolor: C.rule, font: { family: SANS, size: 12.5, color: C.ink } },
      xaxis: axis({ type: 'date', range: [e.dates[0], last(e.dates)], showspikes: true, spikemode: 'across', spikethickness: 1, spikecolor: C.rule, spikedash: 'solid' }),
      yaxis: axis({ tickprefix: '$', tickformat: '.1f' }),
      shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 1, y1: 1, line: { color: C.rule, width: 1 } }],
      annotations: labs.concat([
        { xref: 'paper', x: 0, yref: 'paper', y: 1, yanchor: 'bottom', yshift: 6, showarrow: false, xanchor: 'left',
          text: 'Value of $1 invested on 3 Jan 2022', font: { family: SANS, size: 12.5, color: C.ink } }
      ])
    }, CONFIG);
  }

  function tables(j) {
    var GROUP = { signal: 'yes', with_trend: 'with trend', no_surprise: 'no' };
    table('t-reports', ['Company', 'Reaction day', 'Priced', 'Moved', 'Trend', 'Signal'],
      j.latest_reports.map(function (r) {
        return { hl: r.group === 'signal', cells: [r.name, day(r.reaction), '±' + r.implied.toFixed(1) + '%',
          { t: pct(r.move, 1), c: cls(r.move) }, { t: pct(r.trend, 0), c: cls(r.trend) }, GROUP[r.group]] };
      }), 2);
    table('t-trades', ['Company', 'Side', 'In', 'Out', 'Exit', 'Return'],
      j.recent.map(function (t) {
        return { hl: !t.closed, cells: [t.name, t.dir, day(t.entry), t.closed ? day(t.exit) : 'open',
          t.kind === 'stop' ? 'day ' + (j.spec.check + 1) : t.kind === 'time' ? 'full' : '–',
          { t: pct(t.ret, 1), c: cls(t.ret) }] };
      }), 5);

    var b = j.backtest, yrs = Object.keys(b.strategy.years);
    function row(label, x) {
      return { cells: [label, num(x.cagr), num(x.vol), x.sharpe == null ? '–' : x.sharpe.toFixed(2), num(x.max_dd)]
        .concat(yrs.map(function (y) { return { t: pct(x.years[y], 1), c: cls(x.years[y]) }; })) };
    }
    table('t-bt', ['', 'Annual return', 'Volatility', 'Sharpe', 'Worst drawdown'].concat(yrs),
      [row('The rule', b.strategy), row('SPY', b.spy), row('T-bills', b.tbills)], 1);
    set('bt-cap', 'Daily, 3 Jan 2022 to ' + day(j.through) + '; ' + last(yrs) + ' is year to date. Every signal is taken ' +
      '(the pause is not applied to the history). Sharpe is the return over the 3-month T-bill rate divided by its ' +
      'volatility, annualised.');

    var s = j.status, sp = j.spec;
    function verdict(tripped, word) { return tripped ? '<b class="neg">' + word + '</b>' : 'holds'; }
    table('t-conds', ['', 'Condition', 'Now', ''], [
      { cells: ['Pause', 'Average of the last ' + sp.pause_n + ' closed trades is below zero. No new trades until it is back above.',
        pct(s.short.value, 2), { h: verdict(s.short.tripped, 'paused') }] },
      { cells: ['Wrong', 'Average of every trade closed in the last two years is below zero.',
        pct(s.long.value, 2) + ' (' + s.long.n + ' trades)', { h: verdict(s.long.tripped, 'wrong') }] },
      { cells: ['Wrong', 'Over the last two years, the signals average less than surprises that went with the trend, ' +
        'traded the same way. The trend condition would be adding nothing.',
        pct(s.trend.value[0], 2) + ' vs ' + pct(s.trend.value[1], 2), { h: verdict(s.trend.tripped, 'drop the trend') }] },
      { cells: ['Wrong', 'Fewer than 20% of reports move more than the options priced, two seasons in a row ' +
        '(the long-run share is about ' + Math.round(j.counts.surprise_rate) + '%).',
        s.surprise.seasons.map(function (q, i) { return q + ': ' + s.surprise.value[i] + '%'; }).join(', '),
        { h: verdict(s.surprise.tripped, 'wrong') }] }
    ], 2);
  }

  fetch(new URL('tracker.json', BASE).href + '?t=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (j) { text(j); status(j); tracker(j); equity(j); tables(j); })
    .catch(function (e) { $('status').textContent = 'Could not load the tracker data: ' + e.message; });
})();
