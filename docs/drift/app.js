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
    var t = j.trade, b = j.backtest, s = j.tracker;
    set('v-signals', j.counts.signals);
    set('v-mean', pct(t.mean, 2));
    set('v-ctl', num(-t.control_mean, 2));
    set('v-cagr', num(b.strategy.cagr));
    set('v-spy', num(b.spy.cagr));
    set('v-peryear', Math.round(j.counts.per_year));
    set('v-sigcum', pct(last(s.signals.cum), 0));
    set('v-sign', s.signals.cum.length);
    set('v-ctlcum', pct(last(s.control.cum), 0));
    set('v-ctln', s.control.cum.length);
    set('r-mean', pct(t.mean, 2));
    set('r-mean1', num(t.mean, 1));
    set('r-med', pct(t.median, 2));
    set('r-win', Math.round(t.win));
    set('r-n', j.counts.closed);
    set('r-t', t.t.toFixed(1));
    set('r-cagr', num(b.strategy.cagr));
    set('r-spy', num(b.spy.cagr));
    set('r-bill', num(b.tbills.cagr));
    set('r-vol', Math.round(b.strategy.vol) + '%');
    set('r-spyvol', Math.round(b.spy.vol) + '%');
    set('r-dd', num(b.strategy.max_dd));
    set('r-spydd', num(b.spy.max_dd));
    set('r-alpha', Math.round(b.strategy.cagr - b.tbills.cagr) + '%');
    set('r-sharpe', b.strategy.sharpe.toFixed(2));
    set('r-spysharpe', b.spy.sharpe.toFixed(2));
    var y = Object.keys(j.universe).sort().pop();
    set('u-now', 'In ' + y + ': ' + j.universe[y].join(', ') + '.');
  }

  function status(j) {
    var s = j.status, msg;
    if (s.long.tripped || s.surprise.tripped) {
      msg = '<b>Thesis wrong.</b> One of the two long-window conditions has tripped, so the rule takes no new trades.';
    } else if (s.short.tripped) {
      msg = '<b>Paused.</b> The last 20 closed trades average ' + pct(s.short.value, 2) + ', so a new signal is ' +
        'recorded in the tracker but not traded until that average is back above zero. The two long-window checks hold.';
    } else {
      msg = '<b>Active.</b> The last 20 closed trades average ' + pct(s.short.value, 2) +
        ' and the two long-window checks hold, so new signals are taken.';
    }
    if (j.open.length) {
      msg += ' Open: ' + j.open.map(function (t) {
        return esc(t.name) + ' ' + t.dir + ' since ' + day(t.entry) + ' (' + pct(t.ret, 1) + ' so far)';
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
  // two end labels whose values sit close together get pushed apart vertically, so they never overlap
  function apart(a, b, lo, hi, px) {
    var gap = Math.abs(a.y - b.y) / (hi - lo) * px, need = 36;
    if (gap >= need) return;
    var top = a.y >= b.y ? a : b, bot = top === a ? b : a;
    top.yshift = (need - gap) / 2; bot.yshift = -(need - gap) / 2;
  }
  var CONFIG = { displayModeBar: false, responsive: true };

  function tracker(j) {
    var s = j.tracker.signals, c = j.tracker.control, r = j.tracker.rolling, hold = j.spec.hold;
    var traces = [
      { x: c.dates, y: c.cum, mode: 'lines', line: { color: C.ctl, width: 2, shape: 'hv' },
        hovertemplate: 'control, running sum %{y:.0f}%<extra></extra>' },
      { x: s.dates, y: s.cum, text: s.name, mode: 'lines', line: { color: C.sig, width: 2, shape: 'hv' },
        hovertemplate: '%{text} entered %{x|%d %b %Y}<br>signals, running sum %{y:.0f}%<extra></extra>' },
      { x: r.dates, y: r.avg, mode: 'lines', xaxis: 'x', yaxis: 'y2', line: { color: C.sig, width: 1.5 },
        hovertemplate: '%{x|%d %b %Y}: last 20 closed trades average %{y:.2f}%<extra></extra>' }
    ];
    var sigLab = endLabel(last(s.dates), last(s.cum), '<b>Signals</b><br>' + pct(last(s.cum), 0)),
        ctlLab = endLabel(last(c.dates), last(c.cum), '<b>Control</b><br>' + pct(last(c.cum), 0)),
        all = s.cum.concat(c.cum);
    apart(sigLab, ctlLab, Math.min.apply(null, all), Math.max.apply(null, all), (560 - 62) * 0.64);
    var lay = {
      font: { family: SANS, size: 12, color: C.muted }, paper_bgcolor: '#fff', plot_bgcolor: '#fff',
      margin: { l: 52, r: 96, t: 28, b: 34 }, showlegend: false, hovermode: 'closest',
      hoverlabel: { bgcolor: '#fff', bordercolor: C.rule, font: { family: SANS, size: 12.5, color: C.ink } },
      xaxis: axis({ type: 'date', anchor: 'y2', range: [s.dates[0] < c.dates[0] ? s.dates[0] : c.dates[0], j.through], showspikes: true, spikemode: 'across', spikethickness: 1, spikecolor: C.rule, spikedash: 'solid' }),
      yaxis: axis({ domain: [0.36, 1], ticksuffix: '%' }),
      yaxis2: axis({ domain: [0, 0.24], ticksuffix: '%' }),
      shapes: [
        { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 0, y1: 0, line: { color: C.rule, width: 1 } },
        { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y2', y0: 0, y1: 0, line: { color: C.ink, width: 1 } }
      ],
      annotations: [
        sigLab, ctlLab,
        { xref: 'paper', x: 0, yref: 'paper', y: 1, yanchor: 'bottom', yshift: 6, showarrow: false, xanchor: 'left',
          text: 'Running sum of trade returns', font: { family: SANS, size: 12.5, color: C.ink } },
        { xref: 'paper', x: 0, yref: 'paper', y: 0.24, yanchor: 'bottom', yshift: 6, showarrow: false, xanchor: 'left',
          text: 'Average of the last 20 closed trades (below zero: no new trades)', font: { family: SANS, size: 12.5, color: C.ink } }
      ]
    };
    Plotly.newPlot('chart', traces, lay, CONFIG);
    $('chart-cap').innerHTML = '<b>Figure 1.</b> The tracker, data through ' + esc(day(j.through)) + ' (rebuilt ' + esc(j.generated_utc) +
      '). Each step is one trade, added on its entry date: the stock’s return minus SPY’s over ' + hold + ' sessions, in the direction ' +
      'of the earnings move, after 20 bp of costs. Returns are summed, not compounded. ' + j.counts.reports + ' reports since ' +
      'January 2022, of which ' + j.counts.signals + ' (' + j.counts.surprise_rate + '%) moved more than the options priced.';
  }

  function equity(j) {
    var e = j.backtest.equity,
        ruleLab = endLabel(last(e.dates), last(e.strategy), '<b>The rule</b><br>$' + last(e.strategy).toFixed(2)),
        spyLab = endLabel(last(e.dates), last(e.spy), '<b>SPY</b><br>$' + last(e.spy).toFixed(2)),
        all = e.strategy.concat(e.spy);
    apart(ruleLab, spyLab, Math.min.apply(null, all), Math.max.apply(null, all), 400 - 62);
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
      annotations: [
        ruleLab, spyLab,
        { xref: 'paper', x: 0, yref: 'paper', y: 1, yanchor: 'bottom', yshift: 6, showarrow: false, xanchor: 'left',
          text: 'Value of $1 invested on 3 Jan 2022', font: { family: SANS, size: 12.5, color: C.ink } }
      ]
    }, CONFIG);
  }

  function tables(j) {
    table('t-reports', ['Company', 'Reaction day', 'Priced', 'Moved', 'Signal'],
      j.latest_reports.map(function (r) {
        return { hl: r.signal, cells: [r.name, day(r.reaction), '±' + r.implied.toFixed(1) + '%',
          { t: pct(r.move, 1), c: cls(r.move) }, r.signal ? 'yes' : 'no'] };
      }), 2);
    table('t-trades', ['Company', 'Side', 'In', 'Out', 'Return'],
      j.recent.map(function (t) {
        return { hl: !t.closed, cells: [t.name, t.dir, day(t.entry), t.closed ? day(t.exit) : 'open',
          { t: pct(t.ret, 1), c: cls(t.ret) }] };
      }), 4);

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

    var s = j.status;
    function verdict(tripped, word) { return tripped ? '<b class="neg">' + word + '</b>' : 'holds'; }
    table('t-conds', ['', 'Condition', 'Now', ''], [
      { cells: ['Pause', 'Average of the last 20 closed trades is below zero. No new trades until it is back above.',
        pct(s.short.value, 2), { h: verdict(s.short.tripped, 'paused') }] },
      { cells: ['Wrong', 'Average of every trade closed in the last two years is below zero (about 55 trades).',
        pct(s.long.value, 2) + ' (' + s.long.n + ' trades)', { h: verdict(s.long.tripped, 'wrong') }] },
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
