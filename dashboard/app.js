// Token Launch Radar dashboard. Reads window.RADAR from ../data.js (written by main.ts).
(function () {
  var R = window.RADAR;
  var rows = R.rows.slice();
  var wlRows = rows.filter(function (r) { return r.watchlist; });
  var state = { k: 'rank', dir: 1, q: '', cat: '', chain: '', wl: true, detail: null };
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var fmtShort = function (n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  var params = new URLSearchParams(location.search);
  if (params.get('cat')) state.cat = params.get('cat');
  if (params.get('q')) state.q = params.get('q');
  if (params.get('chain')) state.chain = params.get('chain');
  if (params.get('detail')) state.detail = params.get('detail');
  if (params.get('wl') === '0' || params.get('scope') === 'all') state.wl = false;

  $('stats').innerHTML = [
    [rows.length, 'pre-token protocols ranked'],
    [wlRows.length, 'watchlist covered (all)'],
    [R.peers_priced, 'tokenised peers priced the model'],
    [R.as_of, 'snapshot date']
  ].map(function (s) { return '<div class="stat"><b>' + esc(s[0]) + '</b><span>' + esc(s[1]) + '</span></div>'; }).join('');

  $('method-text').textContent =
    'Model (functions buildRadar and valueParts in lib/model.ts): for each category, take the median market-cap / TVL ratio of the protocols in this same snapshot that already record a token (categories with fewer than 3 tokenised peers use the global median of ' +
    R.global_ratio.toFixed(3) + '). Base value = TVL x that category ratio. Three bounded corrections follow: momentum from the 7-day TVL change (clamped to -30%..+30%, weight 0.5, so a factor of 0.85-1.15); longevity as an inverted-U over the time since listed_at — 0.92 at listing, a 1.10 peak held from about 9 to 24 months, then decaying through 1.00 at about 3.2 years to 0.85 at five years, because a protocol that has run a few seasons with no token looks seasoned while one that has run for many years looks settled without one (unknown listing date is neutral); and reach from the chain count (1.00-1.20). Each detail view shows the full waterfall and the value range implied by the peer ratios\u2019 25th-75th percentiles. No protocol name is special-cased and nothing outside the snapshot is used. Tokenised protocols are never ranked — they only supply the ratios. The board\u2019s scope is the eligible pre-token set: of the protocols recording no token, it leaves out the Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories, names carrying a whole word wrapped, staked or staking, names ending in a version marker, and names beginning with an exchange name — wrapped, staked and bridged products of tokens that already trade are not launches still to come.';
  // One chip per category that supplied peers, sub-3-peer categories marked as
  // fallback, plus a global chip. The category chips' peer counts sum to the
  // peers_priced headline in the stats row above.
  $('ratios').innerHTML = '<span class="chip global">Global — all categories <b>' + R.global_ratio.toFixed(3) + 'x</b> (' + R.peers_priced + ' peers)</span>' +
    Object.keys(R.peer_counts).sort().map(function (c) {
      var label = c === '(none)' ? 'Uncategorised' : c;
      if (R.category_ratios[c] !== undefined) return '<span class="chip">' + esc(label) + ' <b>' + R.category_ratios[c].toFixed(3) + 'x</b> (' + R.peer_counts[c] + ' peers)</span>';
      return '<span class="chip fb">' + esc(label) + ' <b>' + R.global_ratio.toFixed(3) + 'x</b> (global fallback, ' + R.peer_counts[c] + ' peers)</span>';
    }).join('');

  // ---- Scatter: implied value (log) vs 7-day TVL change, drawn as inline SVG.
  (function scatter() {
    var W = 720, H = 340, L = 64, Rt = 12, T = 10, B = 30;
    var plotted = rows.filter(function (r) { return r.change_7d != null; });
    var skipped = rows.length - plotted.length;
    var vals = rows.map(function (r) { return r.implied_value_usd; });
    var lo = Math.log10(Math.max(1, Math.min.apply(null, vals)));
    var hi = Math.log10(Math.max.apply(null, vals));
    if (hi - lo < 1) hi = lo + 1;
    var X = function (c) { return L + ((Math.max(-50, Math.min(50, c)) + 50) / 100) * (W - L - Rt); };
    var Y = function (v) { return T + (1 - (Math.log10(Math.max(1, v)) - lo) / (hi - lo)) * (H - T - B); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="scatter" role="img" aria-label="Scatter of implied value against 7-day TVL change">';
    s += '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - Rt) + '" y2="' + (H - B) + '" class="ax"/>';
    s += '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '" class="ax"/>';
    s += '<line x1="' + X(0) + '" y1="' + T + '" x2="' + X(0) + '" y2="' + (H - B) + '" class="zero"/>';
    [-50, -25, 0, 25, 50].forEach(function (c) {
      s += '<text x="' + X(c) + '" y="' + (H - B + 16) + '" class="tick" text-anchor="middle">' + (c > 0 ? '+' : '') + c + '%</text>';
    });
    [0, 0.5, 1].forEach(function (f) {
      var v = Math.pow(10, lo + f * (hi - lo));
      s += '<text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" class="tick" text-anchor="end">' + fmtShort(v) + '</text>';
      s += '<line x1="' + L + '" y1="' + Y(v) + '" x2="' + (W - Rt) + '" y2="' + Y(v) + '" class="grid"/>';
    });
    plotted.forEach(function (r) {
      s += '<circle cx="' + X(r.change_7d).toFixed(1) + '" cy="' + Y(r.implied_value_usd).toFixed(1) + '" r="3.2" class="' + (r.watchlist ? 'pt wl' : 'pt') + '"><title>' + esc(r.name) + ' — ' + fmt(r.implied_value_usd) + ', ' + (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%</title></circle>';
    });
    // Callout labels for the three largest dots, so the hero chart names its leaders.
    plotted.slice().sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; }).slice(0, 3).forEach(function (r) {
      var cx = X(r.change_7d), anchor = cx > W - 220 ? 'end' : 'start';
      var nm = r.name.length > 24 ? r.name.slice(0, 23) + '…' : r.name;
      s += '<text x="' + (cx + (anchor === 'end' ? -8 : 8)).toFixed(1) + '" y="' + (Y(r.implied_value_usd) - 8).toFixed(1) + '" class="lbl" text-anchor="' + anchor + '">' + esc(nm) + ' ' + fmtShort(r.implied_value_usd) + '</text>';
    });
    s += '</svg>';
    $('scatter').innerHTML = s;
    $('scatter-note').textContent = 'One dot per protocol with a reported 7-day change, across the full board: amber = on the snapshot watchlist, teal = the wider board. 7-day change is clamped to -50%..+50%.' +
      (skipped ? ' ' + skipped + ' protocols report no 7-day change and are not plotted.' : '');
  })();

  var cats = {}, chains = {};
  rows.forEach(function (r) { if (r.category) cats[r.category] = 1; r.chains.forEach(function (c) { chains[c] = 1; }); });
  Object.keys(cats).sort().forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; $('cat').appendChild(o); });
  Object.keys(chains).sort().forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; $('chain').appendChild(o); });
  $('cat').value = state.cat; $('chain').value = state.chain; $('q').value = state.q;
  $('view-wl').textContent = 'Watchlist ' + wlRows.length;
  $('view-all').textContent = 'Full board ' + rows.length;

  function syncToggle() {
    $('view-wl').className = state.wl ? 'on' : '';
    $('view-all').className = state.wl ? '' : 'on';
    $('view-wl').setAttribute('aria-pressed', String(state.wl));
    $('view-all').setAttribute('aria-pressed', String(!state.wl));
  }

  function visible() {
    var q = state.q.toLowerCase();
    var v = rows.filter(function (r) {
      return (!state.cat || r.category === state.cat) && (!state.chain || r.chains.indexOf(state.chain) >= 0) &&
        (!state.wl || r.watchlist) && (!q || r.name.toLowerCase().indexOf(q) >= 0 || r.slug.indexOf(q) >= 0);
    });
    v.sort(function (a, b) {
      var x = a[state.k], y = b[state.k];
      if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * state.dir;
    });
    return v;
  }

  function render() {
    syncToggle();
    var v = visible();
    $('count').textContent = v.length + ' shown';
    $('rows').innerHTML = v.slice(0, 400).map(function (r) {
      var chg = r.change_7d == null ? '—' : '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%</span>';
      return '<tr data-slug="' + esc(r.slug) + '" class="' + (r.watchlist ? 'wl' : '') + '"><td>' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || 'Uncategorised') + '</td><td class="num">' + fmt(r.tvl_usd) + '</td><td class="num">' + chg + '</td>' +
        '<td class="num val">' + fmt(r.implied_value_usd) + '</td><td>' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call($('rows').querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () { showDetail(tr.getAttribute('data-slug')); });
    });
    if (state.detail) showDetail(state.detail);
  }

  function peersFor(r) {
    var key = r.category || '(none)';
    return R.category_peers[key] || R.category_peers['(global)'] || [];
  }

  function showDetail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    state.detail = slug;
    var d = $('detail');
    d.hidden = false;
    var age = 'unknown listing date, factor neutral';
    if (r.listed_at) {
      var days = Math.round((Date.parse(R.as_of + 'T00:00:00Z') - Date.parse(r.listed_at + 'T00:00:00Z')) / 86400000);
      if (isFinite(days)) age = 'listed ' + r.listed_at + ' (' + days.toLocaleString('en-US') + ' days tracked)';
    }
    var peers = peersFor(r);
    var peerText = peers.length ? peers.map(function (p) { return esc(p.name) + ' (' + p.ratio.toFixed(3) + 'x)'; }).join(', ') : 'none recorded';
    var peerLabel = R.category_ratios[r.category || '(none)'] !== undefined ? 'The category median is set by peers such as ' : 'The global median behind it is set by peers such as ';
    var rangeScope = R.category_ratios[r.category || '(none)'] !== undefined ? 'the category P25\u2013P75 ratios' : 'the global P25\u2013P75 ratios';
    var wf = '<div class="wf">' +
      '<div><span>Base — TVL ' + fmt(r.tvl_usd) + ' x ratio ' + r.ratio.toFixed(4) + 'x (\u2248, rounded)</span><b>' + fmt(r.base_usd) + '</b></div>' +
      '<div><span>x Momentum (7-day change ' + (r.change_7d == null ? 'not reported' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + ')</span><b>x' + r.momentum_f.toFixed(4) + '</b></div>' +
      '<div><span>x Longevity (' + age + ')</span><b>x' + r.longevity_f.toFixed(4) + '</b></div>' +
      '<div><span>x Reach (' + r.chains.length + (r.chains.length === 1 ? ' chain' : ' chains') + ')</span><b>x' + r.reach_f.toFixed(4) + '</b></div>' +
      '<div class="tot"><span>= Implied value (\u2248, rounded)</span><b>' + fmt(r.implied_value_usd) + '</b></div>' +
      '<div><span>Peer range — same model at ' + rangeScope + '</span><b>' + fmt(r.value_low_usd) + ' – ' + fmt(r.value_high_usd) + '</b></div>' +
      '</div>';
    d.innerHTML = '<h2>#' + r.rank + ' ' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<div class="meta">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · records no token in the snapshot</div>' +
      '<div class="kv"><div><span>Implied value</span><b>' + fmt(r.implied_value_usd) + '</b></div>' +
      '<div><span>TVL</span><b>' + fmt(r.tvl_usd) + '</b></div>' +
      '<div><span>7-day change</span><b>' + (r.change_7d == null ? 'not reported' : r.change_7d.toFixed(1) + '%') + '</b></div>' +
      '<div><span>Tracked since</span><b>' + esc(r.listed_at || 'unknown') + '</b></div>' +
      '<div><span>Valuation ratio</span><b>' + r.ratio.toFixed(3) + 'x</b></div></div>' +
      '<h3>How this value is built</h3>' + wf +
      '<p>Ratio source: ' + esc(r.ratio_source) + '. ' + peerLabel + peerText + '. Chains (' + r.chains.length + '): ' + esc(r.chains.join(', ')) + '.</p>' +
      '<h3>Farm plan</h3><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    d.scrollIntoView({ block: 'nearest' });
  }

  document.querySelectorAll('th[data-k]').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.k === k) state.dir *= -1; else { state.k = k; state.dir = k === 'name' || k === 'category' ? 1 : -1; if (k === 'rank') state.dir = 1; }
      render();
    });
  });
  $('q').addEventListener('input', function () { state.q = $('q').value; render(); });
  $('cat').addEventListener('change', function () { state.cat = $('cat').value; render(); });
  $('chain').addEventListener('change', function () { state.chain = $('chain').value; render(); });
  $('view-wl').addEventListener('click', function () { state.wl = true; render(); });
  $('view-all').addEventListener('click', function () { state.wl = false; render(); });
  render();
})();
