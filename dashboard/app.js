/* Launch Radar — renders the board, the filters and the per-protocol detail.
   Everything it shows comes from zdata.js, which main.ts writes from the snapshot. */

(function () {
  'use strict';

  var DATA = window.RADAR || { meta: {}, rows: [], excluded: [] };
  var META = DATA.meta || {};
  var ROWS = DATA.rows || [];
  var EXCLUDED = DATA.excluded || [];

  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  };

  // ---------------------------------------------------------------- format

  var money = function (n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(a >= 1e10 ? 1 : 2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + Math.round(n);
  };
  var exact = function (n) { return n === null || n === undefined ? '—' : n.toLocaleString('en-US'); };
  var pct = function (n, d) { return n === null || n === undefined ? '—' : (n * 100).toFixed(d === undefined ? 0 : d) + '%'; };
  var signed = function (n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  };
  var age = function (d) {
    if (d === null || d === undefined) return '—';
    if (d >= 730) return (d / 365).toFixed(1) + 'y';
    return Math.round(d) + 'd';
  };

  // ---------------------------------------------------------------- header

  var stamp = $('stamp');
  stamp.innerHTML = '';
  stamp.appendChild(el('div', null, 'as of ')).appendChild(el('b', null, META.as_of || '—'));
  stamp.appendChild(el('div', null, META.protocols + ' protocols tracked · ' + (META.trading || 0) + ' already trade'));

  var tiles = [
    {
      k: 'Watchlist covered',
      v: (META.watchlist_covered || 0) + ' / ' + (META.watchlist || 0),
      s: (META.ranked || 0) + ' pre-token protocols ranked of ' + (META.pre_token || 0)
    },
    {
      k: 'Peer multiple (mcap / TVL)',
      v: (META.ratio_median || 0).toFixed(3),
      s: 'median of ' + (META.peer_basis || 0) + ' traded protocols, IQR ' + (META.ratio_p25 || 0).toFixed(3) + '–' + (META.ratio_p75 || 0).toFixed(2)
    },
    {
      k: 'Tested, not asserted',
      v: META.validation ? 'R² ' + META.validation.r2.toFixed(2) : '—',
      s: (META.validation ? 'value fit, Spearman ' + META.validation.spearman.toFixed(2) + ' out of sample' : 'value fit') +
         (META.listing ? ' · listing AUC ' + META.listing.auc.toFixed(2) + ', LOO ' + META.listing.loo.toFixed(2) + ' on ' + META.listing.n + ' protocols' : '')
    },
    {
      k: 'Not ranked, with a reason',
      v: String(META.excluded || EXCLUDED.length),
      s: 'exchanges, bridges, wrapped or staked products, and versions of a counted protocol'
    }
  ];
  var strip = $('strip');
  strip.innerHTML = '';
  tiles.forEach(function (t) {
    var box = el('div', 'tile');
    box.appendChild(el('div', 'k', t.k));
    var v = el('div', 'v');
    v.textContent = t.v;
    box.appendChild(v);
    box.appendChild(el('div', 's', t.s));
    strip.appendChild(box);
  });

  // ---------------------------------------------------------------- model card

  (function modelCard() {
    var host = document.getElementById('modelcard');
    if (!host) return;
    var v = META.validation || {}, l = META.listing || {};
    var items = [
      ['Watchlist covered', (META.watchlist_covered || 0) + '/' + (META.watchlist || 0), 'of the house list'],
      ['Candidates ranked', String(META.ranked || 0), 'of ' + (META.pre_token || 0) + ' pre-token'],
      ['Peer multiple', (META.ratio_median || 0).toFixed(3), 'n=' + (META.peer_basis || 0)],
      ['Value fit', 'R² ' + (v.r2 || 0).toFixed(2), 'ρ ' + (v.spearman || 0).toFixed(2) + ' out of sample'],
      ['Listing fit', 'AUC ' + (l.auc || 0).toFixed(2), 'LOO ' + (l.loo || 0).toFixed(2) + ' · Brier ' + (l.brier || 0).toFixed(2)],
      ['Excluded, with reason', String(META.excluded || 0), 'of ' + (META.pre_token || 0) + ' pre-token']
    ];
    items.forEach(function (it) {
      var box = el('div');
      box.appendChild(el('div', 'k', it[0]));
      var val = el('div', 'v');
      val.textContent = it[1];
      box.appendChild(val);
      var s = el('div', 'k');
      s.textContent = it[2];
      box.appendChild(s);
      host.appendChild(box);
    });
  })();

  // ---------------------------------------------------------------- filters

  var state = { q: '', category: '', chain: '', band: 0, verdict: '', only: true, sort: 'implied_value_usd', dir: -1 };

  var uniq = function (list) {
    var seen = {}, out = [];
    list.forEach(function (x) { if (!seen[x]) { seen[x] = 1; out.push(x); } });
    return out.sort();
  };

  var catSel = $('category');
  catSel.appendChild(el('option', null, 'Any category'));
  catSel.lastChild.value = '';
  uniq(ROWS.map(function (r) { return r.category; })).forEach(function (c) {
    var o = el('option', null, c);
    o.value = c;
    catSel.appendChild(o);
  });

  var chainSel = $('chain');
  chainSel.appendChild(el('option', null, 'Any chain'));
  chainSel.lastChild.value = '';
  uniq(ROWS.reduce(function (all, r) { return all.concat(r.chains || []); }, [])).forEach(function (c) {
    var o = el('option', null, c);
    o.value = c;
    chainSel.appendChild(o);
  });

  $('q').addEventListener('input', function (e) { state.q = e.target.value.toLowerCase(); draw(); });
  catSel.addEventListener('change', function (e) { state.category = e.target.value; draw(); });
  chainSel.addEventListener('change', function (e) { state.chain = e.target.value; draw(); });
  $('band').addEventListener('change', function (e) { state.band = Number(e.target.value); draw(); });
  $('verdict').addEventListener('change', function (e) { state.verdict = e.target.value; draw(); });
  $('only').addEventListener('change', function (e) { state.only = e.target.checked; draw(); });

  Array.prototype.forEach.call(document.querySelectorAll('th.sortable'), function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-key');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = (key === 'name' || key === 'category') ? 1 : -1; }
      draw();
    });
  });

  var visible = function () {
    return ROWS.filter(function (r) {
      if (state.category && r.category !== state.category) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.band && r.tvl_usd < state.band) return false;
      if (state.verdict && r.verdict !== state.verdict) return false;
      if (state.q && r.name.toLowerCase().indexOf(state.q) < 0 && r.slug.indexOf(state.q) < 0) return false;
      return true;
    });
  };

  // ---------------------------------------------------------------- board

  var tbody = $('rows');

  function draw() {
    var rows = visible();
    var key = state.sort;
    rows = rows.slice().sort(function (a, b) {
      var x = a[key], y = b[key];
      if (x === null || x === undefined) x = -Infinity;
      if (y === null || y === undefined) y = -Infinity;
      if (typeof x === 'string') return x.localeCompare(y) * state.dir;
      return (x - y) * state.dir;
    });

    tbody.innerHTML = '';
    rows.forEach(function (r) {
      var tr = el('tr');
      tr.setAttribute('data-slug', r.slug);

      var rank = el('td', 'num');
      rank.appendChild(el('span', 'rank' + (r.rank <= 3 ? ' top' : ''), String(r.rank)));
      tr.appendChild(rank);

      var name = el('td', 'name');
      name.appendChild(document.createTextNode(r.name));
      name.appendChild(el('small', null, r.slug));
      tr.appendChild(name);

      var cat = el('td');
      cat.appendChild(el('span', 'chip', r.category));
      tr.appendChild(cat);

      tr.appendChild(el('td', 'dim', (r.chains || []).slice(0, 2).join(', ') + ((r.chains || []).length > 2 ? ' +' + ((r.chains || []).length - 2) : '')));

      tr.appendChild(el('td', 'num', money(r.tvl_usd)));

      var ch = el('td', 'num ' + (r.change_7d === null ? 'dim' : r.change_7d >= 0 ? 'pos' : 'neg'), signed(r.change_7d));
      tr.appendChild(ch);

      tr.appendChild(el('td', 'num dim', age(r.age_days)));
      tr.appendChild(el('td', 'num', pct(r.odds)));
      tr.appendChild(el('td', 'num dim', money(r.conditional_usd)));
      tr.appendChild(el('td', 'num', money(r.implied_value_usd)));
      tr.appendChild(el('td', 'num ' + (r.net_per_hour_usd >= 8 ? 'pos' : 'dim'), '$' + exact(r.net_per_hour_usd)));
      tr.appendChild(el('td', null, '')).appendChild(el('span', 'pill ' + r.verdict, r.verdict));

      tr.addEventListener('click', function () { location.hash = '#/p/' + r.slug; });
      tbody.appendChild(tr);
    });

    $('count').textContent = rows.length + ' of ' + ROWS.length + ' ranked rows shown';
    markSort();
    paintOpen();
  }

  function markSort() {
    Array.prototype.forEach.call(document.querySelectorAll('th.sortable'), function (th) {
      th.removeAttribute('aria-sort');
      if (th.getAttribute('data-key') === state.sort) {
        th.setAttribute('aria-sort', state.dir === -1 ? 'descending' : 'ascending');
      }
    });
  }

  // ---------------------------------------------------------------- detail

  var detail = $('detail');

  function paintOpen() {
    Array.prototype.forEach.call(tbody.children, function (tr) {
      tr.classList.toggle('open', location.hash === '#/p/' + tr.getAttribute('data-slug'));
    });
  }

  function bySlug(slug) {
    for (var i = 0; i < ROWS.length; i++) if (ROWS[i].slug === slug) return ROWS[i];
    return null;
  }

  function closeDetail() {
    detail.hidden = true;
    detail.innerHTML = '';
  }

  function showDetail(r) {
    detail.hidden = false;
    detail.innerHTML = '';

    var head = el('div');
    head.appendChild(el('h3', null, r.name));
    var sub = el('div', 'sub');
    sub.textContent = '#' + r.rank + ' of ' + ROWS.length + ' · ' + r.category + ' · ' + (r.chains || []).join(', ') + ' · ' + r.slug;
    head.appendChild(sub);
    detail.appendChild(head);

    var cols = el('div', 'cols');

    // left: inputs and the arithmetic
    var left = el('div');
    left.appendChild(el('h4', null, 'How this value is computed'));
    var kv = el('dl', 'kv');
    [
      ['TVL today', money(r.tvl_usd)],
      ['7-day TVL change', signed(r.change_7d)],
      ['Tracked without a token', age(r.age_days)],
      [r.ratio_source === 'category'
        ? 'Peer multiple for ' + r.category
        : 'Global peer multiple (' + r.category + ' has fewer than 5 traded peers)', '×' + r.ratio.toFixed(3)],
      ['Conditional value (TVL × multiple)', money(r.conditional_usd)],
      ['Fitted odds of a token', pct(r.odds)],
      ['Its category base rate, for contrast', pct(r.odds_base === undefined ? r.odds : r.odds_base)],
      ['Implied launch value', money(r.implied_value_usd)],
      ['Low band (25th percentile multiple)', money(r.implied_low_usd)],
      ['Position the plan takes', money(r.position_usd)],
      ['Expected payout at a 3% farmer share', money(r.payout_usd)],
      ['Net after gas and time', '$' + exact(r.net_per_hour_usd) + ' / hour']
    ].forEach(function (pair) {
      kv.appendChild(el('dt', null, pair[0]));
      kv.appendChild(el('dd', null, pair[1]));
    });
    left.appendChild(kv);

    var f = el('div', 'formula');
    f.innerHTML = '';
    f.appendChild(document.createTextNode(money(r.tvl_usd) + ' TVL × ' + r.ratio.toFixed(3) + ' multiple × ' + pct(r.odds) + ' odds = '));
    f.appendChild(el('b', null, money(r.implied_value_usd)));
    left.appendChild(f);
    cols.appendChild(left);

    // right: the farm plan
    var right = el('div');
    right.appendChild(el('h4', null, 'Farm plan — ' + r.hours + ' hours, about $' + r.cost_usd + ' of cost'));
    var ol = el('ol', 'steps');
    (r.farm_steps || []).forEach(function (s) { ol.appendChild(el('li', null, s)); });
    right.appendChild(ol);
    var verdict = el('div', 'formula');
    verdict.appendChild(document.createTextNode('Verdict: '));
    verdict.appendChild(el('b', null, r.verdict));
    verdict.appendChild(document.createTextNode(' at $' + exact(r.net_per_hour_usd) + ' per hour net, after about $' + r.cost_usd + ' of costs and ' + r.hours + ' hours, on a ' + money(r.position_usd) + ' position.'));
    right.appendChild(verdict);
    cols.appendChild(right);

    detail.appendChild(cols);

    // The peers behind this category's multiple: the working, not just the number.
    var comps = (DATA.comps || {})[r.category] || [];
    if (comps.length) {
      var wrap = el('div');
      wrap.appendChild(el('h4', null, 'The traded peers behind the ×' + r.ratio.toFixed(3) + ' multiple'));
      var t = el('table', 'comps');
      var head = el('thead');
      var hrow = el('tr');
      ['Protocol', 'Market cap', 'TVL', 'mcap / TVL'].forEach(function (h, i) {
        hrow.appendChild(el('th', i ? 'num' : '', h));
      });
      head.appendChild(hrow);
      t.appendChild(head);
      var body = el('tbody');
      comps.forEach(function (c) {
        var tr = el('tr');
        tr.appendChild(el('td', null, c.name));
        tr.appendChild(el('td', 'num', money(c.mcap_usd)));
        tr.appendChild(el('td', 'num', money(c.tvl_usd)));
        tr.appendChild(el('td', 'num', '×' + c.multiple.toFixed(3)));
        body.appendChild(tr);
      });
      var medianRow = el('tr');
      medianRow.appendChild(el('td', 'comps-note', 'median of the category, used for this row'));
      medianRow.appendChild(el('td', 'num', ''));
      medianRow.appendChild(el('td', 'num', ''));
      medianRow.appendChild(el('td', 'num', '×' + r.ratio.toFixed(3)));
      body.appendChild(medianRow);
      t.appendChild(body);
      wrap.appendChild(t);
      detail.appendChild(wrap);
    }
  }

  function route() {
    var m = /^#\/p\/(.+)$/.exec(location.hash);
    if (!m) { closeDetail(); paintOpen(); return; }
    var r = bySlug(m[1]);
    if (!r) { closeDetail(); return; }
    showDetail(r);
    paintOpen();
  }

  window.addEventListener('hashchange', route);

  // ---------------------------------------------------------------- farm now

  (function farmNow() {
    var host = document.getElementById('farmcards');
    if (!host) return;
    var best = ROWS.filter(function (r) { return r.verdict === 'farm'; })
      .sort(function (a, b) { return b.net_per_hour_usd - a.net_per_hour_usd; })
      .slice(0, 3);
    best.forEach(function (r) {
      var card = el('div', 'card');
      card.appendChild(el('div', 'n', r.name));
      card.appendChild(el('div', 'c', '#' + r.rank + ' by value · ' + r.category));
      var big = el('div', 'big', '$' + exact(r.net_per_hour_usd));
      big.appendChild(el('span', null, ' / hour net'));
      card.appendChild(big);
      card.appendChild(el('div', 'sub', money(r.position_usd) + ' position, ' + r.hours + ' hours, ' +
        money(r.payout_usd) + ' expected payout, implied value ' + money(r.implied_value_usd)));
      card.addEventListener('click', function () { location.hash = '#/p/' + r.slug; });
      host.appendChild(card);
    });
  })();

  // ---------------------------------------------------------------- excluded

  $('excludedCount').textContent = String(EXCLUDED.length);
  var exBody = $('excludedRows');
  EXCLUDED.slice()
    .sort(function (a, b) { return (b.tvl_usd || 0) - (a.tvl_usd || 0); })
    .forEach(function (x) {
      var tr = el('tr');
      tr.appendChild(el('td', null, x.name));
      tr.appendChild(el('td', 'dim', x.category || '—'));
      tr.appendChild(el('td', 'num', money(x.tvl_usd)));
      tr.appendChild(el('td', 'dim', x.reason));
      exBody.appendChild(tr);
    });

  $('footer').textContent = 'Source: ' + (META.source || 'DefiLlama protocols snapshot') + ' · as of ' + META.as_of +
    ' · floor ' + money(META.floor_usd || 5e7) + ' · ' + META.protocols + ' protocols, ' + META.pre_token +
    ' without a token, ' + META.ranked + ' ranked, ' + META.excluded + ' excluded with a reason';

  draw();
  route();
})();
