// Token Launch Radar dashboard. Reads window.RADAR from ../data.js (written by main.ts).
(function () {
  var R = window.RADAR;
  var rows = R.rows.slice();
  var state = { k: 'rank', dir: 1, q: '', cat: '', chain: '', wl: false, detail: null };
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  var params = new URLSearchParams(location.search);
  if (params.get('cat')) state.cat = params.get('cat');
  if (params.get('q')) state.q = params.get('q');
  if (params.get('chain')) state.chain = params.get('chain');
  if (params.get('detail')) state.detail = params.get('detail');
  if (params.get('wl')) state.wl = true;

  $('stats').innerHTML = [
    [rows.length, 'pre-token protocols ranked'],
    [rows.filter(function (r) { return r.watchlist; }).length, 'watchlist covered (all)'],
    [R.tokenised, 'tokenised peers priced the model'],
    [R.as_of, 'snapshot date']
  ].map(function (s) { return '<div class="stat"><b>' + esc(s[0]) + '</b><span>' + esc(s[1]) + '</span></div>'; }).join('');

  $('method-text').textContent =
    'Model (function impliedValue in lib/model.ts): for each category, take the median market-cap / TVL ratio of the protocols in this same snapshot that already record a token (categories with fewer than 3 tokenised peers use the global median of ' +
    R.global_ratio.toFixed(3) + '). Base value = TVL x that category ratio. Three bounded corrections follow: momentum from the 7-day TVL change (clamped to -30%..+30%, weight 0.5, so a factor of 0.85-1.15), longevity from the time since listed_at (0.90-1.10 over five years; unknown listing date is neutral), and reach from the chain count (1.00-1.20). No protocol name is special-cased and nothing outside the snapshot is used. Tokenised protocols are never ranked — they only supply the ratios.';
  $('ratios').innerHTML = Object.keys(R.category_ratios).sort().map(function (c) {
    return '<span class="chip">' + esc(c) + ' <b>' + R.category_ratios[c].toFixed(3) + 'x</b> (' + R.peer_counts[c] + ' peers)</span>';
  }).join('');

  var cats = {}, chains = {};
  rows.forEach(function (r) { if (r.category) cats[r.category] = 1; r.chains.forEach(function (c) { chains[c] = 1; }); });
  Object.keys(cats).sort().forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; $('cat').appendChild(o); });
  Object.keys(chains).sort().forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; $('chain').appendChild(o); });
  $('cat').value = state.cat; $('chain').value = state.chain; $('q').value = state.q; $('wl').checked = state.wl;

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
    var v = visible();
    $('count').textContent = v.length + ' shown';
    $('rows').innerHTML = v.slice(0, 400).map(function (r) {
      var chg = r.change_7d == null ? '—' : '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%</span>';
      return '<tr data-slug="' + esc(r.slug) + '" class="' + (r.watchlist ? 'wl' : '') + '"><td>' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td><td class="num">' + fmt(r.tvl_usd) + '</td><td class="num">' + chg + '</td>' +
        '<td class="num val">' + fmt(r.implied_value_usd) + '</td><td>' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call($('rows').querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () { showDetail(tr.getAttribute('data-slug')); });
    });
    if (state.detail) showDetail(state.detail);
  }

  function showDetail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    state.detail = slug;
    var d = $('detail');
    d.hidden = false;
    d.innerHTML = '<h2>#' + r.rank + ' ' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<div class="meta">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · records no token in the snapshot</div>' +
      '<div class="kv"><div><span>Implied value</span><b>' + fmt(r.implied_value_usd) + '</b></div>' +
      '<div><span>TVL</span><b>' + fmt(r.tvl_usd) + '</b></div>' +
      '<div><span>7-day change</span><b>' + (r.change_7d == null ? 'not reported' : r.change_7d.toFixed(1) + '%') + '</b></div>' +
      '<div><span>Tracked since</span><b>' + esc(r.listed_at || 'unknown') + '</b></div>' +
      '<div><span>Valuation ratio</span><b>' + r.ratio.toFixed(3) + 'x</b></div></div>' +
      '<p>Ratio source: ' + esc(r.ratio_source) + '. Chains (' + r.chains.length + '): ' + esc(r.chains.join(', ')) + '.</p>' +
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
  $('wl').addEventListener('change', function () { state.wl = $('wl').checked; render(); });
  render();
})();
