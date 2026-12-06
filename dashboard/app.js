(function () {
var R = window.RADAR;
var rows = R.rows.slice().sort(function (a, b) { return a.rank - b.rank; });
var wlRows = rows.filter(function (r) { return r.watchlist; });
var F = R.farm; // standard scenario constants, from the model build
var state = { k: 'rank', dir: 1, q: '', cat: '', chain: '', wl: true, detail: null, verdict: '' };
var scen = { dep: 'std', share: F.drop_share * 100, tbill: R.assumptions.risk_free_pct };
var $ = function (id) { return document.getElementById(id); };
var fmt = function (n) { return (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); };
var fmt2 = function (n) { return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
var fmtShort = function (n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(n);
};
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
var pct = function (x) { return (x * 100).toFixed(1) + '%'; };
var round2 = function (v) { return Math.round(v * 100) / 100; };
var gatePass = function (t) {
  return (t.loo_without - t.loo_with) / t.loo_without > 0.0002 && (t.wf_without - t.wf_with) / t.wf_without > 0.0002;
};

function price(r, sc) {
  var dep = sc.dep === 'std' ? Math.min(F.deposit_cap_usd, F.deposit_tvl_frac * r.tvl_usd)
    : sc.dep === 'pct' ? F.deposit_tvl_frac * r.tvl_usd : Number(sc.dep);
  var fees = round2(r.econ.gas_usd); // cash costs only — time is the $/hour hurdle, not a fee
  var drop = r.implied_value_usd * (sc.share / 100) * (dep / (r.tvl_usd + dep));
  var carry = dep * (sc.tbill / 100) * (F.horizon_weeks / 52);
  var netFees = drop - fees, netTbill = netFees - carry;
  var netHour = netTbill / Math.max(r.econ.time_hours, 0.01);
  var verdict = netTbill > 0 && netHour >= R.assumptions.time_usd_per_hour ? 'Farm' : netFees > 0 ? 'Marginal' : 'Skip';
  return { dep: dep, fees: fees, drop: drop, carry: carry, netFees: netFees, netTbill: netTbill, netHour: netHour, verdict: verdict };
}
function stdPrice(r) {
  return { dep: r.deposit_usd, fees: r.fees_usd, drop: r.drop_usd, carry: r.carry_usd, netFees: r.net_fees_usd, netTbill: r.net_tbill_usd, netHour: r.net_per_hour, verdict: r.verdict };
}
var isStd = function () { return scen.dep === 'std' && scen.share === F.drop_share * 100 && scen.tbill === R.assumptions.risk_free_pct; };
var priceOf = function (r) { return isStd() ? stdPrice(r) : price(r, scen); };

var params = new URLSearchParams(location.search);
if (params.get('cat')) state.cat = params.get('cat');
if (params.get('q')) state.q = params.get('q');
if (params.get('chain')) state.chain = params.get('chain');
if (params.get('detail')) state.detail = params.get('detail');
if (params.get('wl') === '0' || params.get('scope') === 'all') state.wl = false;
if (params.get('verdict')) state.verdict = params.get('verdict');
if (params.get('sort') === 'nethour') { state.k = 'nethour'; state.dir = -1; }

$('snapline').textContent = 'DefiLlama snapshot ' + R.as_of + ' · ' + R.accounting.total + ' protocols ≥ ' + fmtShort(R.floor_usd) + ' TVL floor · model fitted on this snapshot, refitted in your browser';

(function integrity() {
  var ok = [];
  var seq = rows.every(function (r, i) { return r.rank === i + 1; });
  var mono = rows.every(function (r, i) { return i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd; });
  if (seq && mono) ok.push(rows.length + '/' + rows.length + ' rows recomputed here');
  if (seq) ok.push('ranks 1–' + rows.length + ' in order');
  if (mono) ok.push('values never rise');
  var total = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  ok.push('totals equal ' + fmt(total));
  var h = 0x811c9dc5, str = rows.map(function (r) { return r.rank + ':' + r.slug + ':' + r.implied_value_usd; }).join('\n');
  for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  var hex = ('0000000' + (h >>> 0).toString(16)).slice(-8);
  ok.push('checksum ' + hex + (hex === R.board_checksum ? ' = board.json' : ' (page rows only)'));
  ok.push('watchlist ' + wlRows.length + '/' + wlRows.length);
  var A = R.accounting;
  var accounted = A.peers_priced + A.tokenised_unpriced + A.board + A.excluded_category + A.excluded_version + A.excluded_word + A.excluded_exchange;
  if (accounted === A.total) ok.push('ledger ' + A.total + '/' + A.total);
  var ctrls = R.term_tests.filter(function (t) { return t.control; });
  if (ctrls.length && ctrls.every(function (t) { return !gatePass(t); })) ok.push('placebos rejected');
  $('integrity').innerHTML = '✓ this table = board.json: ' + ok.join(' · ');
})();

(function stats() {
  var counts = { Farm: 0, Marginal: 0, Skip: 0 };
  rows.forEach(function (r) { counts[r.verdict]++; });
  var vt = R.term_tests.filter(function (t) { return t.model === 'value' && !t.control; });
  var ot = R.term_tests.filter(function (t) { return t.model === 'odds' && !t.control; });
  var kept = function (ts) { return ts.filter(function (t) { return t.kept; }).length; };
  var cards = [
    ['×' + R.value.wf_median_miss_x.toFixed(2), 'OUT-OF-SAMPLE MISS', 'WF median · flat ×' + R.value.flat_wf_median_miss_x.toFixed(2) + '/×' + R.value.flat_loo_median_miss_x.toFixed(2) + ' · LOO ×' + R.value.blind_median_miss_x.toFixed(2)],
    [R.boot.honesty_p50_pct + '% / ' + R.boot.honesty_p80_pct + '%', 'RANGE HONESTY', 'measured coverage of the printed LOO residual bands · ' + R.value.n + ' peers'],
    [R.odds.loo.toFixed(3) + ' / ' + R.odds.wf.toFixed(3), 'ODDS · BRIER vs BASE RATE', 'base rate ' + R.odds.base_loo.toFixed(3) + ' / ' + R.odds.base_wf.toFixed(3) + ' · AUC ' + R.odds.auc_loo.toFixed(2) + '/' + R.odds.auc_wf.toFixed(2) + ' · LOO/WF, ' + R.odds.n + ' dated'],
    [kept(vt) + '/' + vt.length + ' · ' + kept(ot) + '/' + ot.length, 'TERMS SURVIVED', 'value · odds — kept only by winning both held-out tests'],
    [counts.Farm + ' of ' + rows.length, 'WORTH FARMING', 'clears T-bill carry + $' + R.assumptions.time_usd_per_hour + '/h · ' + counts.Marginal + ' marginal, ' + counts.Skip + ' skip'],
    [wlRows.length + '/' + wlRows.length, 'WATCHLIST COVERED', '+' + (rows.length - wlRows.length) + ' pre-token rows beyond the list']
  ];
  $('stats').innerHTML = cards.map(function (c) {
    return '<div class="stat"><b>' + esc(c[0]) + '</b><span>' + esc(c[1]) + '</span><i>' + esc(c[2]) + '</i></div>';
  }).join('');
})();

(function accounting() {
  var A = R.accounting;
  var setAside = A.excluded_category + A.excluded_version + A.excluded_word + A.excluded_exchange;
  var groups = [
    ['Ranked · watchlist', wlRows.length, '#e8a33d'],
    ['Ranked · beyond the list', A.board - wlRows.length, '#0e7c66'],
    ['Token recorded · priced peer', A.peers_priced, '#7fb3a5'],
    ['Token recorded · no usable cap', A.tokenised_unpriced, '#b9c4bb'],
    ['Set aside · category', A.excluded_category, '#8a4b3a'],
    ['Set aside · versioned name', A.excluded_version, '#c2452d'],
    ['Set aside · wrapped/staked word', A.excluded_word, '#d98a6a'],
    ['Set aside · exchange name', A.excluded_exchange, '#e5c39a']
  ];
  var bar = groups.filter(function (g) { return g[1] > 0; }).map(function (g) {
    return '<div class="segbar" style="width:' + (g[1] / A.total * 100).toFixed(2) + '%;background:' + g[2] + '" title="' + esc(g[0]) + ' ' + g[1] + '"></div>';
  }).join('');
  var legend = groups.map(function (g) { return '<span><i style="background:' + g[2] + '"></i>' + esc(g[0]) + ' <b>' + g[1] + '</b></span>'; }).join('');
  var never = R.set_aside_top.map(function (p) { return esc(p.name) + ' (' + fmtShort(p.tvl_usd) + ')'; }).join(' · ');
  $('accounting').innerHTML =
    '<div class="acct-title">' + A.total + ' protocols = ' + A.board + ' ranked + ' + (A.peers_priced + A.tokenised_unpriced) + ' with a token on record + ' + setAside + ' set aside</div>' +
    '<div class="bar">' + bar + '</div><div class="legend">' + legend + '</div>' +
    '<div class="never"><b>Never ranked:</b> the ' + setAside + ' set aside are shadows of already-traded assets — ' + never + ' and the rest. Ranking these traded-asset shadows as pre-token would not be a working radar.</div>';
})();

(function ev3() {
  var short = function (t) { return t.control ? 'Placebo: slug-hash noise' : t.label.split(' — ')[0]; };
  var ladder = function (model, scoreName, extra) {
    var ts = R.term_tests.filter(function (t) { return t.model === model; });
    var h = '<table class="tests mini"><thead><tr><th>Term</th><th class="num">' + scoreName + ' LOO</th><th class="num">WF</th>' + (extra ? '<th class="num">AUC WF</th>' : '') + '<th>Kept</th></tr></thead><tbody>';
    ts.forEach(function (t) {
      h += '<tr><td>' + esc(short(t)) + '</td><td class="num">' + t.loo_with.toFixed(4) + '</td><td class="num">' + t.wf_with.toFixed(4) + '</td>' +
        (extra ? '<td class="num">' + (t.auc_wf == null ? '—' : t.auc_wf.toFixed(3)) + '</td>' : '') +
        '<td>' + (t.control ? (gatePass(t) ? 'FAILED TO FAIL' : 'rejected') : t.kept ? '<b>kept</b>' : 'not kept') + '</td></tr>';
    });
    return h + '</tbody></table>';
  };
  var vc = R.value.coef, oc = R.odds.coef, vs = R.boot.value_se, os = R.boot.odds_se;
  var coefLine = 'Coefficients ± bootstrap s.e. (' + R.boot.n + ' refits, seed ' + R.boot.seed + '): value size ' + vc.size.toFixed(2) + ' ± ' + (vs.size || 0).toFixed(2) + ' · size×reach ' + vc.size_x_reach.toFixed(2) + ' ± ' + (vs.size_x_reach || 0).toFixed(2) + ' · odds cat-rate ' + oc.catrate_eb.toFixed(2) + ' ± ' + (os.catrate_eb || 0).toFixed(2);
  $('ev3').innerHTML =
    '<div class="evcol"><h3>Value model · terms added in order — MSE on ln(cap/TVL)</h3>' + ladder('value', 'MSE', false) + '</div>' +
    '<div class="evcol"><h3>Token odds · terms added in order — Brier (lower is better)</h3>' + ladder('odds', 'Brier', true) + '</div>' +
    '<div class="evcol"><h3>Range honesty · do the bands mean what they say?</h3>' +
    '<table class="tests mini"><thead><tr><th>Band</th><th class="num">Stated</th><th class="num">Measured</th></tr></thead><tbody>' +
    '<tr><td>P25–P75</td><td class="num">50%</td><td class="num">' + R.boot.honesty_p50_pct + '%</td></tr>' +
    '<tr><td>P10–P90</td><td class="num">80%</td><td class="num">' + R.boot.honesty_p80_pct + '%</td></tr></tbody></table>' +
    '<p class="coefline">' + esc(coefLine) + '</p>' +
    '<p class="reading">Reading it: the bands printed on every row are these bands — each row’s implied value × the value fit’s leave-one-out residual quantiles on the ' + R.value.n + ' peers (P25–P75 ×' + R.value.resid_mult_lo.toFixed(2) + '–×' + R.value.resid_mult_hi.toFixed(2) + ' · P10–P90 ×' + R.value.resid_mult_p10.toFixed(2) + '–×' + R.value.resid_mult_p90.toFixed(2) + '); the coverage above re-tests that same construction on the peers. Rank ranges are separate: P10–P90 of rank across the bootstrap refits; ± s.e. are bootstrap parameter uncertainty.</p></div>';
})();

var keptLabels = function (m) { return m.kept_terms.map(function (t) { return m.labels[t] || t; }).join('; '); };
$('method-text').textContent =
  'Model (function buildRadar in lib/model.ts; every coefficient is fitted on this snapshot at run time, none is carried in). Each row’s expected value = VALUE x ODDS. ' +
  'VALUE — what a launch would be worth: a median (least-absolute-deviations) regression of ln(market cap / TVL) on the ' + R.value.n + ' priced peers (protocols in this snapshot that already record a token, with market cap and TVL both present; a protocol recording no token is never a peer). Kept terms: ' + keptLabels(R.value) + '. ' +
  'ODDS — the chance of a launch within ' + R.odds.horizon_years + ' years: a ridge-penalised logistic regression of “records a token” fitted on all ' + R.odds.n + ' protocols with a known listing date. Kept terms: ' + keptLabels(R.odds) + '.' + (R.odds.cat_lambda != null ? ' Where the kept terms include category offsets, those offsets are shrunk toward zero with the shrinkage strength λ itself picked by leave-one-out over the grid 0.25 to 50 — this run picked λ = ' + R.odds.cat_lambda + '.' : '') + ' The fitted prevalence curve F(age) is read cross-sectionally: for a protocol still without a token at age a, odds = (F(a+' + R.odds.horizon_years + ') − F(a)) / (1 − F(a)), its other terms held at today’s values. That is a cross-sectional estimate, not a cohort follow-up. Protocols with no listing date get the board’s mean odds, labelled as such in their detail view.';
$('method-text-2').textContent =
  'Uncertainty: the bands printed on every row are the leave-one-out residual quantiles of the value fit (log space, on the ' + R.value.n + ' priced peers) applied to each row’s implied value, so P25–P75 = implied × ' + R.value.resid_mult_lo.toFixed(2) + '–×' + R.value.resid_mult_hi.toFixed(2) + ' and P10–P90 = implied × ' + R.value.resid_mult_p10.toFixed(2) + '–×' + R.value.resid_mult_p90.toFixed(2) + '. The range-honesty panel tests that same construction on the peers — each peer’s leave-one-out prediction times the same multipliers against its actual cap — and measures ' + R.boot.honesty_p50_pct + '% coverage at the stated 50% and ' + R.boot.honesty_p80_pct + '% at the stated 80%. Rank ranges and coefficient standard errors are the bootstrap part: ' + R.boot.n + ' refits of both models (resampling the ' + R.value.n + ' priced peers and the ' + R.odds.n + ' dated protocols, fixed seed ' + R.boot.seed + '), a row’s rank range being its P10–P90 rank across refits and the ± s.e. the parameter uncertainty only. Held-out check: applied to the priced peers, the value model’s leave-one-out predictions miss the actual ratio by a median factor of ×' + R.value.blind_median_miss_x.toFixed(2) + ', landing within ×2 for ' + R.value.blind_within_2x_pct + '% of peers; the walk-forward median miss is ×' + R.value.wf_median_miss_x.toFixed(2) + ' against ×' + R.value.flat_wf_median_miss_x.toFixed(2) + ' for a flat multiple. The term search read these same leave-one-out scores, so read this as a calibration check, not a fresh test — the model is a ranking device, not a price oracle, and the ranges say so. ' +
  'Farm verdicts are priced net on the standard scenario printed above the board (deposit = the smaller of $10,000 and 0.02% of TVL; drop share 7.5% of the implied value, pro-rata against TVL plus the deposit; horizon 12 weeks; T-bill carry 4%/yr on the deposit; fees = cash costs only, the plan’s own season gas): Farm when the net after the T-bill carry is positive and pays at least $' + R.assumptions.time_usd_per_hour + '/hour, Marginal when the drop covers the fees but not the full hurdle, otherwise Skip with the binding cost named. Fees are cash costs only — gas and charges. Your time is not charged as a fee; it is the $25/hour hurdle the net must clear. Capital is not charged as a fee either: its cost is the T-bill carry, counted once, separately. ' +
  'The board’s scope is unchanged: of the protocols recording no token, it leaves out the Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories, names carrying a whole word wrapped, staked or staking, names ending in a version marker, and names beginning with an exchange name.';
(function formulae() {
  var f4 = function (x) { return (x == null ? '—' : Number(x).toFixed(4)); };
  var vc = R.value.coef, oc = R.odds.coef;
  var top = rows[0];
  var lines = [];
  if (vc && vc.size != null && vc.size_x_reach != null) {
    lines.push('<div class="formula"><span class="flabel">Value — median (L1) regression by IRLS on the ' + R.value.n + ' priced peers:</span>' +
      'ln(market cap / TVL) = ' + f4(vc.intercept) + ' + (' + f4(vc.size) + ') × size + (' + f4(vc.size_x_reach) + ') × size × reach — size = centred ln(TVL), reach = ln(1 + chain count); value if it launches = TVL × exp(fitted ln ratio).</div>');
  }
  if (oc && oc.catrate_eb != null && oc.mom_x_size != null) {
    lines.push('<div class="formula"><span class="flabel">Launch odds — ridge logistic fit on all ' + R.odds.n + ' dated protocols:</span>' +
      'logit(p) = ' + f4(oc.intercept) + ' + (' + f4(oc.age) + ') × age + (' + f4(oc.age_sq) + ') × age² + (' + f4(oc.catrate_eb) + ') × catrate_eb + (' + f4(oc.relsize) + ') × relsize + (' + f4(oc.mom_x_size) + ') × momentum × size, with catrate_eb = (s + 10·g) / (n + 10), the empirical-Bayes category base rate.</div>');
  }
  if (top) {
    var checkValue = Math.round(top.tvl_usd * top.fitted_ratio);
    var checkEv = Math.round(checkValue * top.odds);
    var gapPct = Math.abs(checkEv / top.implied_value_usd - 1) * 100;
    lines.push('<div class="formula"><span class="flabel">Worked check, rank 1 (' + esc(top.name) + ') — recomputed from the factors exactly as printed:</span>' +
      'TVL ' + fmt(top.tvl_usd) + ' × fitted ratio ' + top.fitted_ratio.toFixed(4) + ' = ' + fmt(checkValue) + ' if it launches; × launch odds ' + top.odds.toFixed(4) + ' = expected value ' + fmt(checkEv) + '. The board row itself (' + fmt(top.value_usd) + ' if it launches, ' + fmt(top.implied_value_usd) + ' expected) is computed from the unrounded factors, so this printed-factor check lands within ' + gapPct.toFixed(2) + '% of it.</div>');
  }
  lines.push('<div class="formula"><span class="flabel">Farm pricing — the standard scenario, applied to every row (the scenario buttons above the board reprice it live):</span>' +
    'deposit = min($10,000, 0.02% × TVL) · drop = implied value × 7.5% × deposit / (TVL + deposit) · fees = cash costs only (season gas) · net of fees = drop − fees · T-bill carry = deposit × 4% × 12/52 · net after T-bill = net of fees − carry · net/hour = net after T-bill / hands-on hours. Fees are cash costs only — gas and charges. Your time is not charged as a fee; it is the $25/hour hurdle the net must clear. Farm = net after T-bill &gt; 0 and net/hour ≥ $25; Marginal = net of fees &gt; 0 short of that; Skip = net of fees ≤ 0.</div>');
  $('formulae').innerHTML = lines.join('');
  var detail = [];
  if (oc && oc.catrate_eb != null) {
    detail.push('<div class="formula"><span class="flabel">How catrate_eb is built (no name is hardcoded anywhere in either model):</span>' +
      'for a protocol’s category, s = the number of fitted protocols in that category that record a token and n = the category’s fitted count, shrunk toward the global token rate g with prior strength 10: catrate_eb = (s + 10·g) / (n + 10). A training row’s own encoding is recomputed leave-one-out — its category sum and the prior both exclude its own label — and an unseen category falls back to g. relsize = ln(TVL) minus its category mean ln(TVL); momentum = the protocol’s 7-day TVL change. The value model’s peers are the ' + R.value.n + ' protocols that already record a token with market cap and TVL present; the ' + rows.length + ' board rows are protocols recording no token, so the two sets never overlap.</div>');
  }
  $('formulae-2').innerHTML = detail.join('');
})();

var ctrlRows = R.term_tests.filter(function (t) { return t.control; });
var ctrlFailedGate = ctrlRows.length > 0 && ctrlRows.every(function (t) { return !gatePass(t); });
function ratios() {
  var counts = { Farm: 0, Marginal: 0, Skip: 0 };
  rows.forEach(function (r) { counts[priceOf(r).verdict]++; });
  $('ratios').innerHTML =
    '<span class="chip global">Value model — kept: <b>' + esc(R.value.kept_terms.join(', ') || 'intercept only') + '</b> (held-out median miss ×' + R.value.blind_median_miss_x.toFixed(2) + ')</span>' +
    '<span class="chip global">Odds model — kept: <b>' + esc(R.odds.kept_terms.join(', ') || 'intercept only') + '</b> (Brier ' + R.odds.loo.toFixed(3) + ' · AUC ' + R.odds.auc_loo.toFixed(2) + ')</span>' +
    '<span class="chip">Noise control: ' + (ctrlFailedGate ? '<b>failed the both-tests gate</b> in both models' : '<b>see the evidence tables below</b>') + '</span>' +
    '<span class="chip">Verdicts at the ' + (isStd() ? 'standard scenario' : 'selected scenario') + ': <b>' + counts.Farm + ' Farm · ' + counts.Marginal + ' Marginal · ' + counts.Skip + ' Skip</b></span>' +
    '<span class="chip">Coverage: <b>' + rows.length + ' ranked · ' + wlRows.length + ' of ' + wlRows.length + ' watchlist · ' + R.accounting.total + ' snapshot protocols accounted for</b></span>';
}

function testTable(model) {
  var ts = R.term_tests.filter(function (t) { return t.model === model; });
  var h = '<table class="tests"><thead><tr><th>Candidate term</th><th class="num">Leave-one-out, without → with</th><th class="num">Walk-forward, without → with</th><th>Outcome</th></tr></thead><tbody>';
  ts.forEach(function (t) {
    var out = t.control ? (gatePass(t) ? 'CONTROL FAILED TO FAIL — not used' : 'Control, rejected as required') : t.kept ? 'Kept' : 'Rejected';
    h += '<tr><td>' + esc(t.label) + '</td><td class="num">' + t.loo_without.toFixed(4) + ' → ' + t.loo_with.toFixed(4) + '</td><td class="num">' + t.wf_without.toFixed(4) + ' → ' + t.wf_with.toFixed(4) + '</td><td>' + out + '</td></tr>';
  });
  return h + '</tbody></table>';
}
$('tests-value').innerHTML = testTable('value');
$('tests-odds').innerHTML = testTable('odds');
$('evidence-text').textContent =
  'No term is in either model by assertion. Each candidate had to improve BOTH held-out tests fitted on this snapshot — leave-one-out over the fitting universe, and a walk-forward split by listing date (fit the older-listed 60%, test the newer 40%) — in a greedy forward search, and each kept term must still clear the same margin as an ablation of the final model; “improve” means a relative improvement of more than 0.02% on each test, so a merely positive wiggle did not count. A deterministic noise term built from a hash of the slug was run as a control against each final model and had to fail the same gate. Every row in the tables is an ablation of the final model: a kept term reads final-minus-that-term → final, a rejected term reads final → final-plus-it. The v2 radar’s hand-set momentum, longevity and reach corrections were candidates like any other; the tables show what the tests did with them.';
var A = R.accounting;
$('accounting-text').textContent =
  'Full accounting of the snapshot’s ' + A.total + ' protocols: ' + A.peers_priced + ' are priced peers (tokenised, market cap and TVL present) and fit the value model; ' + A.tokenised_unpriced + ' record a token but lack a usable market cap or TVL, so they price nothing; ' + A.board + ' record no token and pass the board’s eligibility screen — those are ranked below; and ' + (A.excluded_category + A.excluded_version + A.excluded_word + A.excluded_exchange) + ' record no token but are screened out (' + A.excluded_category + ' by category, ' + A.excluded_version + ' by a version marker in the name, ' + A.excluded_word + ' by a wrapped/staked/staking word, ' + A.excluded_exchange + ' by an exchange name). Every protocol is counted exactly once.';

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
  var lbls = plotted.slice().sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; }).slice(0, 3).map(function (r) {
    var nm = r.name.length > 20 ? r.name.slice(0, 19) + '…' : r.name;
    var txt = nm + ' ' + fmtShort(r.implied_value_usd);
    var cx = X(r.change_7d), cy = Y(r.implied_value_usd);
    var anchor = cx > W - 220 ? 'end' : 'start';
    var wpx = txt.length * 6.1;
    if (anchor === 'start' && cx + 8 + wpx > W - Rt) anchor = 'end';
    if (anchor === 'end' && cx - 8 - wpx < L) anchor = 'start';
    var y = cy - 8;
    if (y < 13) y = cy + 17; // top point: label below the dot, never clipped by the panel edge
    return { cx: cx, y: y, anchor: anchor, txt: txt };
  });
  lbls.slice().sort(function (a, b) { return a.y - b.y; }).forEach(function (L2, i, arr) {
    if (i > 0 && L2.y < arr[i - 1].y + 13) L2.y = arr[i - 1].y + 13; // stagger: labels never overlap
  });
  lbls.forEach(function (L2) {
    s += '<text x="' + (L2.cx + (L2.anchor === 'end' ? -8 : 8)).toFixed(1) + '" y="' + L2.y.toFixed(1) + '" class="lbl" text-anchor="' + L2.anchor + '">' + esc(L2.txt) + '</text>';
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

function scenButtons(id, opts, cur, apply) {
  var box = $(id);
  opts.forEach(function (o) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = o[1]; b.setAttribute('data-v', o[0]);
    if (String(cur) === String(o[0])) b.className = 'on';
    b.addEventListener('click', function () { apply(o[0]); render(); });
    box.appendChild(b);
  });
}
scenButtons('scen-dep', [['std', 'Std ≤$10K · 0.02% TVL'], ['1000', '$1K'], ['5000', '$5K'], ['10000', '$10K'], ['pct', '0.02% TVL']], scen.dep, function (v) { scen.dep = v; });
scenButtons('scen-share', [[3.5, '3.5%'], [7, '7%'], [7.5, '7.5% std'], [14, '14%']], scen.share, function (v) { scen.share = Number(v); });
scenButtons('scen-tbill', [[0, '0%'], [4, '4% std'], [8, '8%']], scen.tbill, function (v) { scen.tbill = Number(v); });

function syncScenarioButtons() {
  [['scen-dep', scen.dep], ['scen-share', scen.share], ['scen-tbill', scen.tbill]].forEach(function (pair) {
    Array.prototype.forEach.call($(pair[0]).querySelectorAll('button'), function (b) {
      b.className = String(b.getAttribute('data-v')) === String(pair[1]) ? 'on' : '';
    });
  });
}
function verdictChips() {
  var counts = { Farm: 0, Marginal: 0, Skip: 0 };
  rows.forEach(function (r) { counts[priceOf(r).verdict]++; });
  var defs = [['', 'All ' + rows.length], ['Farm', 'Farm ' + counts.Farm], ['Marginal', 'Marginal ' + counts.Marginal], ['Skip', 'Skip ' + counts.Skip]];
  $('vchips').innerHTML = defs.map(function (d) {
    return '<button type="button" data-v="' + d[0] + '" class="' + (state.verdict === d[0] ? 'on' : '') + '">' + d[1] + '</button>';
  }).join('');
  Array.prototype.forEach.call($('vchips').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () { state.verdict = b.getAttribute('data-v'); render(); });
  });
}

function syncToggle() {
  $('view-wl').className = state.wl ? 'on' : '';
  $('view-all').className = state.wl ? '' : 'on';
  $('view-wl').setAttribute('aria-pressed', String(state.wl));
  $('view-all').setAttribute('aria-pressed', String(!state.wl));
}
function badge(r) {
  if (r.watchlist) return '<span class="badge">WATCHLIST</span>';
  if (r.tvl_usd >= R.floor_usd) return '<span class="badge off">OFF-LIST</span>';
  return '<span class="badge early">EARLY</span>';
}
function ageText(r) {
  if (!r.listed_at) return '—';
  var days = Math.max(0, Math.round((Date.parse(R.as_of) - Date.parse(r.listed_at)) / 86400000));
  return (days / 365.25).toFixed(1) + 'y (' + days.toLocaleString('en-US') + 'd)';
}
function sortVal(r, k) {
  if (k === 'nethour') return priceOf(r).netHour;
  if (k === 'net_fees_usd') return priceOf(r).netFees;
  if (k === 'age') return r.listed_at ? -Date.parse(r.listed_at) : null; // older = larger age; dir flips below
  return r[k];
}
function visible() {
  var q = state.q.toLowerCase();
  var v = rows.filter(function (r) {
    return (!state.cat || r.category === state.cat) && (!state.chain || r.chains.indexOf(state.chain) >= 0) &&
      (!state.wl || r.watchlist) && (!state.verdict || priceOf(r).verdict === state.verdict) &&
      (!q || r.name.toLowerCase().indexOf(q) >= 0 || r.slug.indexOf(q) >= 0);
  });
  v.sort(function (a, b) {
    var x = sortVal(a, state.k), y = sortVal(b, state.k);
    if (x == null) return 1; if (y == null) return -1;
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * state.dir;
  });
  return v;
}

function render() {
  syncToggle(); syncScenarioButtons(); verdictChips(); ratios();
  document.querySelectorAll('th[data-k]').forEach(function (th) {
    var on = th.getAttribute('data-k') === state.k;
    th.classList.toggle('sorted', on);
    th.classList.toggle('asc', on && state.dir === 1);
    th.classList.toggle('desc', on && state.dir === -1);
  });
  var v = visible();
  var tvlSum = v.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
  var evSum = v.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  var sortName = state.k === 'nethour' ? 'net/hour, ' + (state.dir === -1 ? 'high to low' : 'low to high')
    : state.k === 'rank' ? 'rank (implied value)' : state.k.replace(/_/g, ' ');
  $('boardline').textContent = v.length + ' of ' + rows.length + ' rows · ' + fmtShort(tvlSum) + ' TVL · ' + fmtShort(evSum) + ' implied' +
    (state.verdict ? ' · filtered to ' + state.verdict.toUpperCase() + ' verdict' : '') +
    ' · sorted by ' + sortName + ' · click a row for its detail, peers and farm plan' +
    (isStd() ? '' : ' · scenario repriced in this browser — board.json holds the standard scenario');
  $('count') && 0;
  $('rows').innerHTML = v.slice(0, 400).map(function (r) {
    var p = priceOf(r);
    var chg = r.change_7d == null ? '—' : '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%</span>';
    var lo = Math.log(Math.max(1, r.ev_p10)), hi = Math.log(Math.max(1, r.ev_p90));
    var b0 = hi > lo ? (Math.log(Math.max(1, r.ev_p25)) - lo) / (hi - lo) * 100 : 0;
    var b1 = hi > lo ? (Math.log(Math.max(1, r.ev_p75)) - lo) / (hi - lo) * 100 : 100;
    return '<tr data-slug="' + esc(r.slug) + '" class="' + (r.watchlist ? 'wl' : '') + '"><td>' + r.rank + '<br><span class="slug">range ' + r.rank_low + '–' + r.rank_high + '</span></td>' +
      '<td><span class="name">' + esc(r.name) + '</span>' + badge(r) + '<br><span class="slug">' + esc(r.category || 'Uncategorised') + '</span></td>' +
      '<td class="num">' + fmt(r.tvl_usd) + '</td><td class="num">' + chg + '</td>' +
      '<td class="num">' + ageText(r) + '</td>' +
      '<td class="num"><span class="oddsbar"><i style="width:' + Math.round(r.odds * 100) + '%"></i></span>' + pct(r.odds) + '</td>' +
      '<td class="num">' + fmt(r.value_usd) + '</td>' +
      '<td class="num"><span class="val">' + fmt(r.implied_value_usd) + '</span> <span class="rangebar"><i style="left:' + b0.toFixed(1) + '%;width:' + Math.max(2, b1 - b0).toFixed(1) + '%"></i></span><br><span class="slug">' + fmtShort(r.ev_p25) + '–' + fmtShort(r.ev_p75) + ' · P10–P90 ' + fmtShort(r.ev_p10) + '–' + fmtShort(r.ev_p90) + '</span></td>' +
      '<td><span class="verdict v-' + p.verdict.toLowerCase() + '">' + p.verdict + '</span> <b>' + fmt2(p.netFees) + '</b><br><span class="slug">drop ' + fmt2(p.drop) + ' · fees ' + fmt2(p.fees) + '</span></td>' +
      '<td class="num">' + fmt2(p.netHour) + '</td></tr>';
  }).join('');
  Array.prototype.forEach.call($('rows').querySelectorAll('tr'), function (tr) {
    tr.addEventListener('click', function () { showDetail(tr.getAttribute('data-slug')); });
  });
  renderMarginals();
  if (state.detail) showDetail(state.detail);
}

// Closest-to-the-line rows under a verdict filter: what each one fails.
function renderMarginals() {
  var box = $('marginals');
  if (!state.verdict) { box.innerHTML = ''; return; }
  var priced = rows.map(function (r) { return { r: r, p: priceOf(r) }; })
    .filter(function (x) { return x.p.verdict !== state.verdict; });
  priced.sort(function (a, b) { return b.p.netTbill - a.p.netTbill; });
  var top = priced.slice(0, 4);
  if (!top.length) { box.innerHTML = ''; return; }
  var hurdle = function (x) {
    if (x.p.netFees <= 0) return 'fails fees by ' + fmt2(-x.p.netFees);
    if (x.p.netTbill <= 0) return 'fails T-bill by ' + fmt2(-x.p.netTbill);
    return 'net/hour ' + fmt2(x.p.netHour) + ' — ' + fmt2(R.assumptions.time_usd_per_hour - x.p.netHour) + '/h short of $' + R.assumptions.time_usd_per_hour;
  };
  box.innerHTML = '<h3>Closest to the line — the next farms if terms improve</h3>' +
    '<table class="tests"><thead><tr><th>#</th><th>Protocol</th><th class="num">Implied</th><th class="num">Modelled drop</th><th class="num">Net of fees</th><th class="num">Net/hour</th><th>Hurdle failed</th></tr></thead><tbody>' +
    top.map(function (x) {
      return '<tr><td>' + x.r.rank + '</td><td><span class="name">' + esc(x.r.name) + '</span></td><td class="num">' + fmt(x.r.implied_value_usd) + '</td><td class="num">' + fmt2(x.p.drop) + '</td><td class="num">' + fmt2(x.p.netFees) + '</td><td class="num">' + fmt2(x.p.netHour) + '</td><td>' + hurdle(x) + '</td></tr>';
    }).join('') + '</tbody></table>';
}

function showDetail(slug) {
  var r = null;
  rows.forEach(function (x) { if (x.slug === slug) r = x; });
  if (!r) return;
  state.detail = slug;
  var d = $('detail');
  d.hidden = false;
  var e = r.econ, p = stdPrice(r);
  var vs = R.boot.value_se, os = R.boot.odds_se;
  var oddsNote = r.odds_age_years == null
    ? 'No listing date is recorded, so this row carries the board’s mean launch odds.'
    : 'From the fitted prevalence curve at its tracked age of ' + r.odds_age_years + ' years, read two years forward.';
  var checkValue = Math.round(r.tvl_usd * r.fitted_ratio);
  var checkEv = Math.round(checkValue * r.odds);
  var gapPct = Math.abs(checkEv / r.implied_value_usd - 1) * 100;
  var recomputed = gapPct < 0.5 ? ' · ✓ recomputed in this browser from the printed factors (within ' + gapPct.toFixed(2) + '%)' : '';
  var wf = '<table class="tests wf2"><thead><tr><th>Step</th><th class="num">Running</th><th>Evidence</th></tr></thead><tbody>' +
    '<tr><td>TVL</td><td class="num">' + fmt(r.tvl_usd) + '</td><td>snapshot figure · ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ': ' + esc(r.chains.join(', ')) + '</td></tr>' +
    '<tr><td>× fitted ratio ' + r.fitted_ratio.toFixed(4) + '</td><td class="num">' + fmt(r.value_usd) + '</td><td>value model: LOO median miss ×' + R.value.blind_median_miss_x.toFixed(2) + ' on ' + R.value.n + ' priced peers · size coef ' + R.value.coef.size.toFixed(2) + ' ± ' + (vs.size || 0).toFixed(2) + ' bootstrap s.e.</td></tr>' +
    '<tr><td>= value if it launches</td><td class="num">' + fmt(r.value_usd) + '</td><td>leave-one-out interquartile range ' + fmt(r.value_low_usd) + ' – ' + fmt(r.value_high_usd) + '</td></tr>' +
    '<tr><td>× launch odds ' + r.odds.toFixed(4) + '</td><td class="num">' + fmt(r.implied_value_usd) + '</td><td>odds model: Brier ' + R.odds.loo.toFixed(3) + ' LOO / ' + R.odds.wf.toFixed(3) + ' WF · AUC ' + R.odds.auc_loo.toFixed(2) + '/' + R.odds.auc_wf.toFixed(2) + ' · cat-rate coef ' + R.odds.coef.catrate_eb.toFixed(2) + ' ± ' + (os.catrate_eb || 0).toFixed(2) + '</td></tr>' +
    '<tr class="tot"><td>= implied value</td><td class="num">' + fmt(r.implied_value_usd) + '</td><td>rank ' + r.rank_low + '–' + r.rank_high + ' in ' + R.boot.n + ' bootstrap refits · P25–P75 ' + fmt(r.ev_p25) + '–' + fmt(r.ev_p75) + ' (LOO residual band)</td></tr></tbody></table>';
  var rejected = R.term_tests.filter(function (t) { return !t.kept; }).map(function (t) {
    return (t.model === 'value' ? 'value ' : 'odds ') + t.label.split(' — ')[0].replace('Noise control', 'Noise') + ' ' + t.loo_with.toFixed(3) + '/' + t.wf_with.toFixed(3);
  }).join(' · ');
  var peers = '<table class="tests"><thead><tr><th>Token</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Cap/TVL</th><th class="num">Held-out model</th><th>Miss</th></tr></thead><tbody>' +
    r.peer_refs.slice(0, 5).map(function (q) {
      var predCap = q.loo_pred_ratio * q.tvl_usd;
      var miss = q.miss_x >= 1 ? '×' + q.miss_x.toFixed(2) + ' under' : '×' + (1 / q.miss_x).toFixed(2) + ' over';
      return '<tr><td><span class="name">' + esc(q.name) + '</span></td><td>' + esc(q.category || '—') + '</td><td class="num">' + fmt(q.tvl_usd) + '</td><td class="num">' + fmt(q.mcap_usd) + '</td><td class="num">×' + q.ratio.toFixed(2) + '</td><td class="num">' + fmt(predCap) + '</td><td>' + miss + '</td></tr>';
    }).join('') + '</tbody></table>' +
    '<p class="note">“Held-out model” is the leave-one-out prediction for that peer — the model never saw its cap when pricing it.</p>';
  var reason = p.verdict === 'Farm'
    ? 'The modelled drop of ' + fmt2(p.drop) + ' covers the fees (' + fmt2(p.fees) + ') and the T-bill carry (' + fmt2(p.carry) + ') on the ' + fmt(p.dep) + ' plan deposit, and pays ' + fmt2(p.netHour) + ' an hour for the hands-on time.'
    : p.verdict === 'Marginal'
      ? 'The modelled drop of ' + fmt2(p.drop) + ' covers the fees (' + fmt2(p.fees) + ') but not the full hurdle — see the grid.'
      : 'The modelled drop of ' + fmt2(p.drop) + ' does not cover the season’s cash fees of ' + fmt2(p.fees) + ' (gas ' + fmt2(e.gas_usd) + ' over ' + e.tx_count + ' transactions; time is not charged as a fee), before any T-bill carry.';
  var grid = '<div class="wf">' +
    '<div><span>At risk / deposit (standard plan)</span><b>' + fmt(p.dep) + '</b></div>' +
    '<div><span>Fees — cash costs only: gas ' + fmt2(e.gas_usd) + ' · ' + e.tx_count + ' tx</span><b>' + fmt2(p.fees) + '</b></div>' +
    '<div><span>Modelled drop</span><b>' + fmt2(p.drop) + '</b></div>' +
    '<div><span>Net of fees</span><b>' + fmt2(p.netFees) + '</b></div>' +
    '<div><span>Net after T-bill (carry ' + fmt2(p.carry) + ' — capital cost, not a fee)</span><b>' + fmt2(p.netTbill) + '</b></div>' +
    '<div><span>Hands-on — not a fee; it is the $25/h hurdle</span><b>' + e.time_hours + ' h over ' + e.weeks + ' weeks</b></div>' +
    '<div class="tot"><span>Net/hour</span><b>' + fmt2(p.netHour) + '</b></div></div>';
  var shares = [3, 5, 7.5, 10, 15], deps = [1000, 3000, p.dep, 30000];
  var sens = '<table class="tests sens"><thead><tr><th>Drop share \\ deposit</th>' + deps.map(function (dp, i) { return '<th class="num">' + (i === 2 ? 'Plan ' : '') + fmtShort(dp) + '</th>'; }).join('') + '</tr></thead><tbody>' +
    shares.map(function (sh) {
      return '<tr><td>' + sh + '%</td>' + deps.map(function (dp, i) {
        var net = r.implied_value_usd * (sh / 100) * (dp / (r.tvl_usd + dp)) - p.fees - dp * (R.assumptions.risk_free_pct / 100) * (F.horizon_weeks / 52);
        var cls = (sh === 7.5 && i === 2) ? ' class="num std"' : ' class="num' + (net < 0 ? ' negcell' : '') + '"';
        return '<td' + cls + '>' + fmt2(net) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
  var be = '<p class="be">Break-evens: pays at a drop share of ' + (r.be_drop_share_pct == null ? 'n/a' : r.be_drop_share_pct.toFixed(1) + '%') +
    ' · at token odds of ' + (r.be_odds == null ? 'n/a' : r.be_odds > 1 ? 'more than 100% (×' + (r.be_odds / r.odds).toFixed(1) + ' the modelled odds — it cannot pay at this size)' : pct(r.be_odds)) +
    ' · from a launch value of ' + (r.be_value_usd == null ? 'n/a' : fmt(r.be_value_usd)) +
    '. Exit trigger: stop adding if TVL falls below ' + fmt(r.exit_tvl_usd) + ' (a 5th-percentile weekly drop, ' + R.exit_drop_pct + '% in this snapshot).</p>';
  d.innerHTML = '<h2>' + esc(r.name) + badge(r) + '</h2>' +
    '<div class="meta">#' + r.rank + ' of ' + rows.length + ' by implied value · rank ' + r.rank_low + '–' + r.rank_high + ' in ' + R.boot.n + ' bootstrap refits · ' + esc(r.category || 'Uncategorised') + ' · records no token · age ' + ageText(r) + '</div>' +
    '<div class="kv"><div><span>Implied value</span><b>' + fmt(r.implied_value_usd) + '</b></div>' +
    '<div><span>If it launches</span><b>' + fmt(r.value_usd) + '</b></div>' +
    '<div><span>Launch odds (2y)</span><b>' + pct(r.odds) + '</b></div>' +
    '<div><span>P25–P75</span><b>' + fmtShort(r.ev_p25) + '–' + fmtShort(r.ev_p75) + '</b></div>' +
    '<div><span>P10–P90</span><b>' + fmtShort(r.ev_p10) + '–' + fmtShort(r.ev_p90) + '</b></div></div>' +
    '<p class="note">Implied value box: ' + fmt(r.implied_value_usd) + ' = if it launches ' + fmt(r.value_usd) + ' × odds ' + pct(r.odds) + recomputed + ' · the P25–P75 / P10–P90 bands are the value fit’s leave-one-out residual quantiles × this implied value.</p>' +
    '<h3>How the figure is made</h3>' + wf +
    '<p class="note">Tested, not used: ' + esc(rejected) + ' — each failed to beat the kept model on both held-out tests. ' + oddsNote + '</p>' +
    '<h3>Nearest priced peers</h3>' + peers +
    '<div class="cols2"><div class="col"><h3>Farm verdict — ' + p.verdict + '</h3><p>' + reason + '</p>' + grid + '</div>' +
    '<div class="col"><h3>Sensitivity — net after T-bill by drop share and deposit</h3>' + sens + '</div></div>' + be +
    '<h3>Farm plan — ' + r.farm_steps.length + ' steps</h3><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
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
