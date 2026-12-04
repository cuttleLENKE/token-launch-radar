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
  var pct = function (x) { return (x * 100).toFixed(1) + '%'; };
  // The gate's own pass rule, mirrored from lib/model.ts (greedyGate): a term
  // passes only if BOTH held-out scores improve by more than 0.02% relative.
  var gatePass = function (t) {
    return (t.loo_without - t.loo_with) / t.loo_without > 0.0002 && (t.wf_without - t.wf_with) / t.wf_without > 0.0002;
  };

  var params = new URLSearchParams(location.search);
  if (params.get('cat')) state.cat = params.get('cat');
  if (params.get('q')) state.q = params.get('q');
  if (params.get('chain')) state.chain = params.get('chain');
  if (params.get('detail')) state.detail = params.get('detail');
  if (params.get('wl') === '0' || params.get('scope') === 'all') state.wl = false;

  $('stats').innerHTML = [
    [rows.length, 'pre-token protocols ranked'],
    [wlRows.length, 'watchlist covered (all)'],
    [R.peers_priced, 'priced peers fitted the value model'],
    [R.accounting.total, 'snapshot protocols accounted for'],
    [R.as_of, 'snapshot date']
  ].map(function (s) { return '<div class="stat"><b>' + esc(s[0]) + '</b><span>' + esc(s[1]) + '</span></div>'; }).join('');

  var keptLabels = function (m) { return m.kept_terms.map(function (t) { return m.labels[t] || t; }).join('; '); };
  $('method-text').textContent =
    'Model (function buildRadar in lib/model.ts; every coefficient is fitted on this snapshot at run time, none is carried in). Each row\u2019s expected value = VALUE x ODDS. ' +
    'VALUE — what a launch would be worth: a median (least-absolute-deviations) regression of ln(market cap / TVL) on the ' + R.value.n + ' priced peers (protocols in this snapshot that already record a token, with market cap and TVL both present; a protocol recording no token is never a peer). Kept terms: ' + keptLabels(R.value) + '. ' +
    'ODDS — the chance of a launch within ' + R.odds.horizon_years + ' years: a ridge-penalised logistic regression of \u201crecords a token\u201d fitted on all ' + R.odds.n + ' protocols with a known listing date. Kept terms: ' + keptLabels(R.odds) + '.' + (R.odds.cat_lambda != null ? ' Where the kept terms include category offsets, those offsets are shrunk toward zero with the shrinkage strength \u03bb itself picked by leave-one-out over the grid 0.25 to 50 \u2014 this run picked \u03bb = ' + R.odds.cat_lambda + '.' : '') + ' The fitted prevalence curve F(age) is read cross-sectionally: for a protocol still without a token at age a, odds = (F(a+' + R.odds.horizon_years + ') \u2212 F(a)) / (1 \u2212 F(a)), its other terms held at today\u2019s values. That is a cross-sectional estimate, not a cohort follow-up. Protocols with no listing date get the board\u2019s mean odds, labelled as such in their detail view. ' +
    'The value range on each row is the interquartile range of the value model\u2019s own leave-one-out residuals on the priced peers (x' + R.value.resid_mult_lo.toFixed(2) + ' to x' + R.value.resid_mult_hi.toFixed(2) + '), and the rank range counts how far the rank could move inside those ranges. ' +
    'Held-out check: applied to the priced peers themselves, the value model\u2019s leave-one-out predictions miss the actual ratio by a median factor of x' + R.value.blind_median_miss_x.toFixed(2) + ', landing within x2 for ' + R.value.blind_within_2x_pct + '% of peers. The term search read these same leave-one-out scores, so read this as a calibration check, not a fresh test \u2014 the model is a ranking device, not a price oracle, and the ranges say so. ' +
    'Farm verdicts price each plan from its own figures at stated benchmarks (time at $' + R.assumptions.time_usd_per_hour + '/h, the deposit at ' + R.assumptions.risk_free_pct + '%/yr): Farm when the position\u2019s expected share of the launch value covers the season\u2019s full estimated cost, Marginal at 0.30x cover or better, otherwise Skip with the binding cost named. ' +
    'The board\u2019s scope is unchanged: of the protocols recording no token, it leaves out the Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories, names carrying a whole word wrapped, staked or staking, names ending in a version marker, and names beginning with an exchange name.';
  var ctrlRows = R.term_tests.filter(function (t) { return t.control; });
  var ctrlFailedGate = ctrlRows.length > 0 && ctrlRows.every(function (t) { return !gatePass(t); });
  $('ratios').innerHTML =
    '<span class="chip global">Value model — kept: <b>' + esc(R.value.kept_terms.join(', ') || 'intercept only') + '</b> (held-out median miss x' + R.value.blind_median_miss_x.toFixed(2) + ')</span>' +
    '<span class="chip global">Odds model — kept: <b>' + esc(R.odds.kept_terms.join(', ') || 'intercept only') + '</b> (Brier ' + R.odds.loo.toFixed(3) + ')</span>' +
    '<span class="chip">Noise control: ' + (ctrlFailedGate ? '<b>failed the both-tests gate</b> in both models' : '<b>see the evidence tables below</b>') + '</span>';

  // ---- Evidence: term-gating tables + full-snapshot accounting.
  function testTable(model) {
    var ts = R.term_tests.filter(function (t) { return t.model === model; });
    var h = '<table class="tests"><thead><tr><th>Candidate term</th><th class="num">Leave-one-out, without \u2192 with</th><th class="num">Walk-forward, without \u2192 with</th><th>Outcome</th></tr></thead><tbody>';
    ts.forEach(function (t) {
      var out = t.control ? (gatePass(t) ? 'CONTROL FAILED TO FAIL — not used' : 'Control, rejected as required') : t.kept ? 'Kept' : 'Rejected';
      h += '<tr><td>' + esc(t.label) + '</td><td class="num">' + t.loo_without.toFixed(4) + ' \u2192 ' + t.loo_with.toFixed(4) + '</td><td class="num">' + t.wf_without.toFixed(4) + ' \u2192 ' + t.wf_with.toFixed(4) + '</td><td>' + out + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  $('tests-value').innerHTML = testTable('value');
  $('tests-odds').innerHTML = testTable('odds');
  $('evidence-text').textContent =
    'No term is in either model by assertion. Each candidate had to improve BOTH held-out tests fitted on this snapshot — leave-one-out over the fitting universe, and a walk-forward split by listing date (fit the older-listed 60%, test the newer 40%) — in a greedy forward search, and each kept term must still clear the same margin as an ablation of the final model; \u201cimprove\u201d means a relative improvement of more than 0.02% on each test, so a merely positive wiggle did not count. A deterministic noise term built from a hash of the slug was run as a control against each final model and had to fail the same gate. Every row in the tables is an ablation of the final model: a kept term reads final-minus-that-term \u2192 final, a rejected term reads final \u2192 final-plus-it. The v2 radar\u2019s hand-set momentum, longevity and reach corrections were candidates like any other; the tables show what the tests did with them.';
  var A = R.accounting;
  $('accounting-text').textContent =
    'Full accounting of the snapshot\u2019s ' + A.total + ' protocols: ' + A.peers_priced + ' are priced peers (tokenised, market cap and TVL present) and fit the value model; ' + A.tokenised_unpriced + ' record a token but lack a usable market cap or TVL, so they price nothing; ' + A.board + ' record no token and pass the board\u2019s eligibility screen — those are ranked below; and ' + (A.excluded_category + A.excluded_version + A.excluded_word + A.excluded_exchange) + ' record no token but are screened out (' + A.excluded_category + ' by category, ' + A.excluded_version + ' by a version marker in the name, ' + A.excluded_word + ' by a wrapped/staked/staking word, ' + A.excluded_exchange + ' by an exchange name). Every protocol is counted exactly once.';

  // ---- Scatter: expected value (log) vs 7-day TVL change, inline SVG.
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
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="scatter" role="img" aria-label="Scatter of expected value against 7-day TVL change">';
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
        '<td class="num">' + pct(r.odds) + '</td>' +
        '<td class="num val">' + fmt(r.implied_value_usd) + '</td>' +
        '<td><span class="verdict v-' + r.verdict.toLowerCase() + '">' + r.verdict + '</span> <span class="slug">' + r.cover.toFixed(2) + 'x</span></td>' +
        '<td>' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td></tr>';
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
    var e = r.econ;
    var oddsNote = r.odds_age_years == null
      ? 'No listing date is recorded, so this row carries the board\u2019s mean launch odds.'
      : 'From the fitted prevalence curve at its tracked age of ' + r.odds_age_years + ' years, read two years forward.';
    var wf = '<div class="wf">' +
      '<div><span>Fitted ratio — the value model\u2019s size curve at this TVL</span><b>' + r.fitted_ratio.toFixed(4) + 'x</b></div>' +
      '<div><span>Value if it launches — TVL ' + fmt(r.tvl_usd) + ' x fitted ratio</span><b>' + fmt(r.value_usd) + '</b></div>' +
      '<div><span>Value range — the model\u2019s own leave-one-out interquartile range</span><b>' + fmt(r.value_low_usd) + ' – ' + fmt(r.value_high_usd) + '</b></div>' +
      '<div><span>x Launch odds within ' + R.odds.horizon_years + ' years</span><b>x' + r.odds.toFixed(4) + '</b></div>' +
      '<div class="tot"><span>= Expected value</span><b>' + fmt(r.implied_value_usd) + '</b></div>' +
      '<div><span>Rank range inside those value ranges</span><b>#' + r.rank_low + ' – #' + r.rank_high + '</b></div>' +
      '</div>';
    var econ = '<div class="wf">' +
      '<div><span>Working balance (plan\u2019s own sizing, midpoint)</span><b>' + fmt(e.dep_mid_usd) + '</b></div>' +
      '<div><span>Season</span><b>' + e.weeks + ' weeks, ' + e.tx_count + ' transactions</b></div>' +
      '<div><span>Gas</span><b>' + fmt(e.gas_usd) + '</b></div>' +
      '<div><span>Time — ' + e.time_hours + ' hours at $' + R.assumptions.time_usd_per_hour + '/h</span><b>' + fmt(e.time_usd) + '</b></div>' +
      '<div><span>Deposit opportunity — ' + R.assumptions.risk_free_pct + '%/yr for the season</span><b>' + fmt(e.opp_usd) + '</b></div>' +
      '<div><span>Estimated season cost</span><b>' + fmt(e.season_cost_usd) + '</b></div>' +
      '<div><span>Position\u2019s expected share of the launch value</span><b>' + fmt(e.expected_share_usd) + '</b></div>' +
      '<div class="tot"><span>Verdict — cover ' + r.cover.toFixed(2) + 'x</span><b>' + r.verdict + '</b></div>' +
      '</div>';
    var peerText = r.peer_refs.length ? r.peer_refs.map(function (p) { return esc(p.name) + ' (' + p.ratio.toFixed(3) + 'x)'; }).join(', ') : 'none recorded';
    d.innerHTML = '<h2>#' + r.rank + ' ' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<div class="meta">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · records no token in the snapshot</div>' +
      '<div class="kv"><div><span>Expected value</span><b>' + fmt(r.implied_value_usd) + '</b></div>' +
      '<div><span>Value if it launches</span><b>' + fmt(r.value_usd) + '</b></div>' +
      '<div><span>Launch odds (2y)</span><b>' + pct(r.odds) + '</b></div>' +
      '<div><span>TVL</span><b>' + fmt(r.tvl_usd) + '</b></div>' +
      '<div><span>7-day change</span><b>' + (r.change_7d == null ? 'not reported' : r.change_7d.toFixed(1) + '%') + '</b></div>' +
      '<div><span>Tracked since</span><b>' + esc(r.listed_at || 'unknown') + '</b></div></div>' +
      '<h3>How this expected value is built</h3>' + wf +
      '<p>' + oddsNote + ' Priced peers nearest in size, for context (their actual market-cap / TVL): ' + peerText + '. Chains (' + r.chains.length + '): ' + esc(r.chains.join(', ')) + '.</p>' +
      '<h3>Farm economics</h3>' + econ +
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
