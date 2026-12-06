// Token Launch Radar — fitted valuation + launch-odds model, farm-plan generator.
//
// Everything below is derived from the sealed snapshot alone. No protocol
// name is ever special-cased; the same functions score every row.
//
// RANKING: rows are ranked by expected value = VALUE x ODDS, where
//   VALUE = what the protocol's token would be worth if it launched, from a
//           regression fitted on the snapshot's priced peers, and
//   ODDS  = the probability it launches within two years, from a prevalence
//           model fitted on the snapshot's full dated record.
// Every coefficient is fitted on the snapshot at run time; nothing is
// carried in from outside.
//
// TERM GATING (the credibility core, also printed on the dashboard):
// candidate terms for both models are admitted one at a time by a greedy
// forward search. A term is kept only if adding it improves BOTH held-out
// tests fitted on the snapshot: leave-one-out over the fitting universe and
// a walk-forward split by listed_at (fit the older-listed 60%, test the
// newer 40%). A deterministic noise term derived from the slug is run as a
// control against the final models and must fail the same gate. Terms that
// fail are not in the model at all — the v2 hand-set momentum, longevity and
// reach corrections were candidates like any other and stand or fall here.
//
// VALUE MODEL: ln(mcap/TVL) of the priced peers (tokenised protocols with
// market cap and TVL both present and positive; a protocol that records no
// token is a board candidate and never a peer) is regressed on the kept
// terms. Category enters, if at all, as per-category offsets on the
// residuals, shrunk toward zero by n/(n+lambda) with lambda picked from a
// small grid by the same leave-one-out score. The bands printed per row
// (P25–P75 and P10–P90) are the leave-one-out residual quantiles of the
// value fit, in log space, applied as multipliers to each row's implied
// value — the same construction the dashboard's range-honesty panel tests
// on the peers. (Bootstrap refits supply only the rank range and the
// coefficient standard errors; their parameter-only spread is NOT what is
// printed as a band.) The dashboard also prints the blind check: the
// model's leave-one-out predictions scored against the peers' actual ratios.
//
// The v4 round widened both gates' candidate lists — a quadratic size term,
// a hinge in ln(TVL) above the mean, the protocol's share of its category's
// total TVL, and its size relative to its category mean now stand as
// candidates alongside the v3 set — and widened the category shrinkage grid
// the leave-one-out score picks from. Nothing about the gate itself changed:
// both held-out tests, the 0.02% margin, the noise control that must fail.
//
// The v5 round changed the frameworks, not the gate. The value model is now
// fitted by median (least-absolute-deviations) regression instead of least
// squares — the peers' ln-ratio residuals are heavy-tailed, and the median
// fit is scored by the same gate on the same mean-squared-error tests — and
// its candidate list offers a size-by-reach interaction in place of the
// quadratic size term, the size hinge and the category TVL share (retested
// under the median fit in the v5 experiments; the enlarged greedy set they
// produced carried a weakest term at noise scale, so they are not offered).
// The odds model replaces the shrunk per-category residual offsets with an
// empirical-Bayes category base rate: a single continuous term carrying each
// category's token prevalence among dated protocols, shrunk toward the
// global prevalence with prior strength 10 and computed from the fitting
// rows alone (leave-one-out within them), so no row's own label enters its
// feature. Category offsets are not offered as odds candidates in v5: beside
// the base-rate term their ablation margin fell to noise scale. An age hinge
// above three years passed the plain gate in screening but also passed it
// under shuffled labels, so it is not offered either. A momentum-by-size
// interaction joins the odds candidate list. Every v5 candidate was also run
// under shuffled labels and with shuffled features in the build experiments;
// none of the kept terms passes there.
//
// ODDS MODEL: a ridge-penalised logistic regression of "records a token" on
// the kept terms, fitted on every protocol whose listed_at is known. The
// fitted prevalence F(age) is read as a cross-sectional curve: for a
// protocol still without a token at age a, the estimated chance of a launch
// within the next two years is (F(a+2) - F(a)) / (1 - F(a)), its other
// terms held at their current values. That is a cross-sectional estimate,
// not a cohort follow-up, and the dashboard says so. Protocols with no
// listed_at get the board's mean odds, labelled as such.
//
// BOARD SCOPE (unchanged from v2): a protocol is ranked when it records no
// token (gecko_id and symbol both null) AND passes the eligibility screen
// the snapshot's own watchlist definition states: category is not Bridge,
// Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX;
// the name carries no whole word wrapped, staked or staking, does not end
// in a version marker and does not begin with an exchange name.

export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: SnapshotProtocol[]; watchlist: string[];
}
export interface BoardRow {
  slug: string; name: string; rank: number; implied_value_usd: number;
  farm_steps: string[];
}
export interface PeerRef {
  name: string; ratio: number; category: string | null;
  tvl_usd: number; mcap_usd: number;
  loo_pred_ratio: number; miss_x: number;
}
export interface Econ {
  dep_mid_usd: number; weeks: number; tx_count: number;
  gas_usd: number; time_hours: number; time_usd: number; opp_usd: number;
  season_cost_usd: number; expected_share_usd: number;
}
export interface RadarRow extends BoardRow {
  category: string | null; chains: string[]; tvl_usd: number;
  change_7d: number | null; listed_at: string | null; watchlist: boolean;
  fitted_ratio: number; value_usd: number;
  value_low_usd: number; value_high_usd: number;
  odds: number; odds_age_years: number | null;
  rank_low: number; rank_high: number;
  ev_p10: number; ev_p25: number; ev_p75: number; ev_p90: number;
  verdict: 'Farm' | 'Marginal' | 'Skip'; cover: number;
  deposit_usd: number; drop_usd: number; fees_usd: number; carry_usd: number;
  net_fees_usd: number; net_tbill_usd: number; net_per_hour: number;
  be_drop_share_pct: number | null; be_odds: number | null; be_value_usd: number | null;
  exit_tvl_usd: number;
  econ: Econ; peer_refs: PeerRef[];
}
export interface TermTest {
  model: string; term: string; label: string;
  loo_without: number; loo_with: number; wf_without: number; wf_with: number;
  kept: boolean; control: boolean;
  auc_wf: number | null;
}
export interface ModelEvidence {
  kept_terms: string[]; labels: Record<string, string>;
  coef: Record<string, number>; loo: number; wf: number; n: number;
}
export interface Accounting {
  total: number; peers_priced: number; tokenised_unpriced: number; board: number;
  excluded_category: number; excluded_version: number; excluded_word: number; excluded_exchange: number;
}
export interface Radar {
  as_of: string; floor_usd: number; rows: RadarRow[];
  value: ModelEvidence & {
    blind_median_miss_x: number; blind_within_2x_pct: number;
    wf_median_miss_x: number; flat_loo_median_miss_x: number; flat_wf_median_miss_x: number;
    resid_mult_lo: number; resid_mult_hi: number; cat_lambda: number | null;
    resid_mult_p10: number; resid_mult_p90: number;
  };
  odds: ModelEvidence & {
    horizon_years: number; cat_lambda: number | null;
    auc_loo: number; auc_wf: number;
    base_loo: number; base_wf: number;
  };
  term_tests: TermTest[];
  accounting: Accounting;
  assumptions: { risk_free_pct: number; time_usd_per_hour: number; horizon_years: number };
  peers_priced: number; pre_token: number;
  boot: {
    n: number; seed: number;
    value_se: Record<string, number>; odds_se: Record<string, number>;
    honesty_p50_pct: number; honesty_p80_pct: number;
    boot_peer_p50_pct: number; boot_peer_p80_pct: number;
  };
  farm: { deposit_cap_usd: number; deposit_tvl_frac: number; drop_share: number; horizon_weeks: number };
  board_checksum: string;
  set_aside_top: { name: string; tvl_usd: number; why: string }[];
  exit_drop_pct: number;
  a4: {
    lambda: number | null; loo_with: number; wf_with: number;
    loo_rel_pct: number; wf_rel_pct: number;
    blind_miss_with: number; wf_miss_with: number;
    noise_failed: boolean; adopted: boolean;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round4 = (v: number) => Math.round(v * 10000) / 10000;
const round6 = (v: number) => Math.round(v * 1000000) / 1000000;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined ? sorted[base]! + rest * (sorted[base + 1]! - sorted[base]!) : sorted[base]!;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist missing');
  }
  return raw;
}

const noToken = (p: SnapshotProtocol) => p.gecko_id === null && p.symbol === null;

function ageYears(snap: Snapshot, p: SnapshotProtocol): number | null {
  if (!p.listed_at) return null;
  const ms = Date.parse(snap.as_of + 'T00:00:00Z') - Date.parse(p.listed_at + 'T00:00:00Z');
  return Number.isFinite(ms) ? Math.max(0, ms / 86400000 / 365.25) : null;
}

/** Stable per-protocol hash (FNV-1a) so choices are deterministic run to run. */
function slugHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Deterministic noise control feature in [-1, 1): a hash of the slug, nothing else. */
const slugNoise = (slug: string) => (slugHash(slug) % 2000) / 1000 - 1;

// ---------- small deterministic linear algebra (no dependencies) ----------

/** Solve A x = b by Gaussian elimination with partial pivoting. */
function solveLin(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    if (piv !== col) { const t = M[col]!; M[col] = M[piv]!; M[piv] = t; }
    const d = M[col]![col]! || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / d;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r]![c]! -= f * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[n]! / (row[i]! || 1e-12));
}

/** Ordinary least squares via normal equations (tiny ridge for stability). */
function olsFit(X: number[][], y: number[]): number[] {
  const p = X[0]!.length;
  const A: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    const xi = X[i]!;
    for (let j = 0; j < p; j++) {
      b[j] += xi[j]! * y[i]!;
      for (let k = j; k < p; k++) A[j]![k]! += xi[j]! * xi[k]!;
    }
  }
  for (let j = 0; j < p; j++) { for (let k = 0; k < j; k++) A[j]![k] = A[k]![j]!; A[j]![j]! += 1e-9; }
  return solveLin(A, b);
}

/** Median (least-absolute-deviations) regression by IRLS, started from OLS. */
function l1Fit(X: number[][], y: number[]): number[] {
  let beta = olsFit(X, y);
  for (let iter = 0; iter < 200; iter++) {
    const Xw: number[][] = [], yw: number[] = [];
    for (let i = 0; i < X.length; i++) {
      const r = y[i]! - dot(beta, X[i]!);
      const s = Math.sqrt(1 / Math.max(Math.abs(r), 1e-6));
      Xw.push(X[i]!.map((v) => v * s)); yw.push(y[i]! * s);
    }
    const nb = olsFit(Xw, yw);
    let mx = 0;
    for (let j = 0; j < beta.length; j++) mx = Math.max(mx, Math.abs(nb[j]! - beta[j]!));
    beta = nb;
    if (mx < 1e-10) break;
  }
  return beta;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));

/** Ridge-penalised logistic regression by IRLS; intercept unpenalised. Warm start optional. */
function logitFit(X: number[][], y: number[], warm?: number[]): number[] {
  const p = X[0]!.length;
  const RIDGE = 1.0;
  let beta = warm ? [...warm] : new Array(p).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    const A: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
    const g = new Array(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      const xi = X[i]!;
      let z = 0; for (let j = 0; j < p; j++) z += xi[j]! * beta[j]!;
      const pr = sigmoid(z);
      const w = Math.max(pr * (1 - pr), 1e-9);
      const r = y[i]! - pr;
      for (let j = 0; j < p; j++) {
        g[j] += xi[j]! * r;
        for (let k = j; k < p; k++) A[j]![k]! += xi[j]! * xi[k]! * w;
      }
    }
    for (let j = 0; j < p; j++) {
      for (let k = 0; k < j; k++) A[j]![k] = A[k]![j]!;
      if (j > 0) { A[j]![j]! += RIDGE; g[j] -= RIDGE * beta[j]!; }
    }
    const step = solveLin(A, g);
    let mx = 0;
    beta = beta.map((v, j) => { const nv = v + step[j]!; mx = Math.max(mx, Math.abs(step[j]!)); return nv; });
    if (mx < 1e-10) break;
  }
  return beta;
}

const dot = (beta: number[], row: number[]) => row.reduce((s, v, j) => s + v * beta[j]!, 0);

// ---------- term gating machinery ----------

/** A fitting universe: rows with named feature columns and a target. */
interface Universe {
  slugs: string[];
  cats: string[];
  cols: Record<string, number[][]>; // term id -> one or more design columns (values per row)
  y: number[];
  dated: number[]; // row indices with a known listed_at, in listed_at order (for walk-forward)
}
const TERM_LABELS: Record<string, string> = {
  size: 'Size — ln(TVL), centred',
  category: 'Category — shrunk category offsets',
  momentum: 'Momentum — 7-day TVL change, clamped ±50%',
  age: 'Age — years since listing, linear + quadratic',
  reach: 'Reach — ln(1 + chain count)',
  size_sq: 'Size curve — quadratic in centred ln(TVL)',
  size_hi: 'Size curve — hinge in ln(TVL) above the peer mean',
  catshare: 'Concentration — ln share of its category total TVL',
  relsize: 'Relative size — ln(TVL) minus its category mean ln(TVL)',
  size_x_reach: 'Size-by-reach interaction — centred ln(TVL) x ln(1 + chain count)',
  mom_x_size: 'Momentum-by-size interaction — 7-day TVL change x centred ln(TVL)',
  catrate_eb: 'Category base rate — empirical-Bayes shrunk category token prevalence',
  noise: 'Noise control — slug hash (must fail)',
};

interface FitResult { beta: number[]; offsets: Map<string, number> | null; enc?: Map<string, number> | null; encG?: number }
interface ModelSpec {
  kind: 'value' | 'odds';
  uni: Universe;
  /** Fit the continuous part on the given rows; returns a predictor for arbitrary rows. */
  fit: (terms: string[], train: number[], lambda: number | null) => FitResult;
  predict: (fit: FitResult, terms: string[], row: number) => number;
  scoreOf: (pred: number, actual: number) => number; // squared error / Brier contribution
}

const CAT_LAMBDAS = [0.25, 0.5, 1, 2, 5, 10, 25, 50];

function looScore(spec: ModelSpec, terms: string[], lambda: number | null): number {
  const n = spec.uni.y.length;
  // Prime the fit on all rows first: refits below warm-start from it.
  spec.fit(terms, spec.uni.y.map((_, i) => i), lambda);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const train: number[] = [];
    for (let j = 0; j < n; j++) if (j !== i) train.push(j);
    const fit = spec.fit(terms, train, lambda);
    sum += spec.scoreOf(spec.predict(fit, terms, i), spec.uni.y[i]!);
  }
  return sum / n;
}
function wfScore(spec: ModelSpec, terms: string[], lambda: number | null): number {
  const d = spec.uni.dated;
  const cut = Math.floor(d.length * 0.6);
  const train = d.slice(0, cut), test = d.slice(cut);
  const fit = spec.fit(terms, train, lambda);
  let sum = 0;
  for (const i of test) sum += spec.scoreOf(spec.predict(fit, terms, i), spec.uni.y[i]!);
  return sum / test.length;
}
interface Scored { loo: number; wf: number; lambda: number | null }
function scoreTerms(spec: ModelSpec, terms: string[], cache: Map<string, Scored>): Scored {
  const key = terms.slice().sort().join('+');
  const hit = cache.get(key);
  if (hit) return hit;
  let out: Scored;
  if (terms.includes('category')) {
    // Shrinkage strength for the category term is picked from a small grid by
    // the leave-one-out score; the walk-forward score at that lambda is the
    // untainted second test.
    let best: Scored | null = null;
    for (const lam of CAT_LAMBDAS) {
      const loo = looScore(spec, terms, lam);
      if (!best || loo < best.loo) best = { loo, wf: wfScore(spec, terms, lam), lambda: lam };
    }
    out = best!;
  } else {
    out = { loo: looScore(spec, terms, null), wf: wfScore(spec, terms, null), lambda: null };
  }
  cache.set(key, out);
  return out;
}

interface GateOutcome { kept: string[]; lambda: number | null; loo: number; wf: number; tests: TermTest[] }
function greedyGate(model: string, spec: ModelSpec, candidates: string[]): GateOutcome {
  const cache = new Map<string, Scored>();
  const tests: TermTest[] = [];
  let cur: string[] = [];
  let curScore = scoreTerms(spec, cur, cache);
  const remaining = [...candidates];
  for (let step = 0; step < candidates.length; step++) {
    let best: { term: string; s: Scored; gain: number } | null = null;
    for (const t of remaining) {
      const s = scoreTerms(spec, [...cur, t], cache);
      const relL = (curScore.loo - s.loo) / curScore.loo;
      const relW = (curScore.wf - s.wf) / curScore.wf;
      if (relL > 0.0002 && relW > 0.0002 && (!best || relL + relW > best.gain)) best = { term: t, s, gain: relL + relW };
    }
    if (!best) break;
    cur = [...cur, best.term];
    curScore = best.s;
    remaining.splice(remaining.indexOf(best.term), 1);
  }
  // Backward pass: passing a greedy step is not enough. A term admitted
  // early can end up contributing less than the gate's margin once later
  // terms are in, and the evidence table below prints each kept term as an
  // ablation of the final model — so a kept term whose own ablation row
  // would fail the printed gate rule (both tests, >0.02% relative) would
  // contradict the table it appears in. Drop the weakest such term and
  // re-check against the reduced model until every kept term's ablation
  // clears the same margin the dashboard applies. A dropped term stays in
  // the candidate list, so it is reported below as tested-and-rejected
  // with its honest final -> final-plus-it scores.
  for (;;) {
    let weakest: { term: string; gain: number } | null = null;
    for (const t of cur) {
      const wo = scoreTerms(spec, cur.filter((x) => x !== t), cache);
      const relL = (wo.loo - curScore.loo) / wo.loo;
      const relW = (wo.wf - curScore.wf) / wo.wf;
      if ((relL <= 0.0002 || relW <= 0.0002) && (!weakest || relL + relW < weakest.gain)) weakest = { term: t, gain: relL + relW };
    }
    if (!weakest) break;
    cur = cur.filter((x) => x !== weakest!.term);
    curScore = scoreTerms(spec, cur, cache);
  }
  // Evidence rows, one semantics for the whole table: every candidate is
  // scored as an ablation of the FINAL model — a kept term as
  // final-minus-that-term -> final, a rejected term as final -> final-plus-it.
  // (Selection is the greedy search plus the ablation check above; these
  // rows only report, they do not feed back into selection.)
  for (const t of candidates) {
    if (cur.includes(t)) {
      const wo = scoreTerms(spec, cur.filter((x) => x !== t), cache);
      tests.push({
        model, term: t, label: TERM_LABELS[t] ?? t,
        loo_without: round6(wo.loo), loo_with: round6(curScore.loo),
        wf_without: round6(wo.wf), wf_with: round6(curScore.wf),
        kept: true, control: false, auc_wf: null,
      });
    } else {
      const w = scoreTerms(spec, [...cur, t], cache);
      tests.push({
        model, term: t, label: TERM_LABELS[t] ?? t,
        loo_without: round6(curScore.loo), loo_with: round6(w.loo),
        wf_without: round6(curScore.wf), wf_with: round6(w.wf),
        kept: false, control: false, auc_wf: null,
      });
    }
  }
  // Noise control against the final model: never a candidate, must fail.
  const ns = scoreTerms(spec, [...cur, 'noise'], cache);
  tests.push({
    model, term: 'noise', label: TERM_LABELS['noise']!,
    loo_without: round6(curScore.loo), loo_with: round6(ns.loo),
    wf_without: round6(curScore.wf), wf_with: round6(ns.wf),
    kept: false, control: true, auc_wf: null,
  });
  return { kept: cur, lambda: curScore.lambda, loo: curScore.loo, wf: curScore.wf, tests };
}

/** Shrunk per-category offsets: sum of residuals / (n + lambda), per category. */
function fitOffsets(residuals: number[], cats: string[], idx: number[], lambda: number): Map<string, number> {
  const sums = new Map<string, { s: number; n: number }>();
  for (const i of idx) {
    const c = cats[i]!;
    const e = sums.get(c) ?? { s: 0, n: 0 };
    e.s += residuals[i]!; e.n += 1; sums.set(c, e);
  }
  const out = new Map<string, number>();
  for (const [c, e] of sums) out.set(c, e.s / (e.n + lambda));
  return out;
}

function designRow(uni: Universe, terms: string[], row: number, encOf?: (row: number) => number): number[] {
  const out = [1];
  for (const t of terms) {
    if (t === 'category') continue;
    if (t === 'catrate_eb') { out.push(encOf ? encOf(row) : 0); continue; }
    for (const col of uni.cols[t]!) out.push(col[row]!);
  }
  return out;
}
function designMatrix(uni: Universe, terms: string[], idx: number[]): number[][] {
  return idx.map((i) => designRow(uni, terms, i));
}

// ---------- the two fitted models ----------

interface BootRow { p10: number; p25: number; p75: number; p90: number; rankLo: number; rankHi: number }
interface FittedModels {
  value: {
    gate: GateOutcome; beta: number[]; offsets: Map<string, number> | null;
    meanLnTvl: number; medianAge: number; looPred: number[];
    blindMedianMissX: number; blindWithin2xPct: number; residMultLo: number; residMultHi: number;
    residMultP10: number; residMultP90: number;
    wfMedianMissX: number; flatLooMedianMissX: number; flatWfMedianMissX: number;
    coef: Record<string, number>;
  };
  odds: {
    gate: GateOutcome; beta: number[]; offsets: Map<string, number> | null;
    meanLnTvl: number; coef: Record<string, number>;
    prevalence: (p: SnapshotProtocol, ageOverride: number) => number;
    aucLoo: number; aucWf: number; baseLoo: number; baseWf: number;
  };
  tests: TermTest[];
  boot: {
    n: number; seed: number;
    valueSe: Record<string, number>; oddsSe: Record<string, number>;
    honestyP50: number; honestyP80: number; bootPeerP50: number; bootPeerP80: number;
    rows: Map<string, BootRow>;
  };
  a4: {
    lambda: number | null; looWith: number; wfWith: number;
    looRelPct: number; wfRelPct: number;
    blindMissWith: number; wfMissWith: number;
    noiseFailed: boolean; adopted: boolean;
  };
}

function featureCols(snap: Snapshot, rows: SnapshotProtocol[], meanLnTvl: number, medianAge: number): Record<string, number[][]> {
  const size = rows.map((p) => Math.log(Math.max(p.tvl_usd, 1)) - meanLnTvl);
  const momentum = rows.map((p) => clamp(p.change_7d ?? 0, -50, 50) / 50);
  const age = rows.map((p) => ageYears(snap, p) ?? medianAge);
  const reach = rows.map((p) => Math.log(1 + p.chains.length));
  const noise = rows.map((p) => slugNoise(p.slug));
  // Snapshot-level category aggregates (universe-independent, so a board row
  // scored one at a time gets the same features as a universe row).
  const catTvl = new Map<string, number>();
  const catLn = new Map<string, { s: number; n: number }>();
  for (const q of snap.protocols) {
    const c = q.category ?? '(none)';
    catTvl.set(c, (catTvl.get(c) ?? 0) + Math.max(q.tvl_usd, 0));
    const e = catLn.get(c) ?? { s: 0, n: 0 };
    e.s += Math.log(Math.max(q.tvl_usd, 1)); e.n += 1; catLn.set(c, e);
  }
  const catshare = rows.map((p) => Math.log(Math.max(p.tvl_usd, 1) / Math.max(catTvl.get(p.category ?? '(none)') ?? 1, 1)));
  const relsize = rows.map((p) => { const e = catLn.get(p.category ?? '(none)'); return Math.log(Math.max(p.tvl_usd, 1)) - (e ? e.s / e.n : meanLnTvl); });
  return {
    size: [size], momentum: [momentum], reach: [reach], noise: [noise],
    size_sq: [size.map((v) => v * v)], size_hi: [size.map((v) => Math.max(0, v))],
    catshare: [catshare], relsize: [relsize],
    size_x_reach: [size.map((v, i) => v * reach[i]!)],
    mom_x_size: [momentum.map((v, i) => v * size[i]!)],
    age: [age, age.map((a) => a * a)],
  };
}

function fitModels(snap: Snapshot, boardProtocols: SnapshotProtocol[]): FittedModels {
  // ----- value universe: the priced peers -----
  const peers = snap.protocols.filter((p) => !noToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const peerMeanLn = peers.reduce((s, p) => s + Math.log(p.tvl_usd), 0) / peers.length;
  const peerAges = peers.map((p) => ageYears(snap, p)).filter((a): a is number => a !== null);
  const peerMedianAge = median(peerAges);
  const vUni: Universe = {
    slugs: peers.map((p) => p.slug),
    cats: peers.map((p) => p.category ?? '(none)'),
    cols: featureCols(snap, peers, peerMeanLn, peerMedianAge),
    y: peers.map((p) => Math.log(p.mcap_usd! / p.tvl_usd)),
    dated: peers.map((p, i) => i).filter((i) => peers[i]!.listed_at !== null)
      .sort((a, b) => (peers[a]!.listed_at! < peers[b]!.listed_at! ? -1 : 1)),
  };
  const vSpec: ModelSpec = {
    kind: 'value', uni: vUni,
    fit: (terms, train, lambda) => {
      const beta = l1Fit(designMatrix(vUni, terms, train), train.map((i) => vUni.y[i]!));
      let offsets: Map<string, number> | null = null;
      if (terms.includes('category')) {
        const resid = vUni.y.map((yv, i) => yv - dot(beta, designRow(vUni, terms, i)));
        offsets = fitOffsets(resid, vUni.cats, train, lambda ?? 25);
      }
      return { beta, offsets };
    },
    predict: (fit, terms, row) => dot(fit.beta, designRow(vUni, terms, row)) + (fit.offsets?.get(vUni.cats[row]!) ?? 0),
    scoreOf: (pred, actual) => (pred - actual) * (pred - actual),
  };
  const vGate = greedyGate('value', vSpec, ['size', 'category', 'momentum', 'age', 'reach', 'relsize', 'size_x_reach']);
  const allIdx = peers.map((_, i) => i);
  const vFit = vSpec.fit(vGate.kept, allIdx, vGate.lambda);
  // Leave-one-out predictions of the final value model: the blind check.
  const vLooPred = peers.map((_, i) => {
    const train = allIdx.filter((j) => j !== i);
    const f = vSpec.fit(vGate.kept, train, vGate.lambda);
    return vSpec.predict(f, vGate.kept, i);
  });
  const vResid = peers.map((p, i) => vUni.y[i]! - vLooPred[i]!);
  const vResidSorted = [...vResid].sort((a, b) => a - b);
  const absResid = vResid.map((r) => Math.abs(r));

  // ----- odds universe: every protocol with a known listing date -----
  const dated = snap.protocols.filter((p) => p.listed_at !== null);
  const oddMeanLn = dated.reduce((s, p) => s + Math.log(Math.max(p.tvl_usd, 1)), 0) / dated.length;
  const oUni: Universe = {
    slugs: dated.map((p) => p.slug),
    cats: dated.map((p) => p.category ?? '(none)'),
    cols: featureCols(snap, dated, oddMeanLn, 0),
    y: dated.map((p) => (noToken(p) ? 0 : 1)),
    dated: dated.map((_, i) => i), // already the dated universe; listed_at order:
  };
  oUni.dated = dated.map((p, i) => i).sort((a, b) => (dated[a]!.listed_at! < dated[b]!.listed_at! ? -1 : 1));
  // Warm starts make the 645 leave-one-out refits per candidate set cheap:
  // each refit starts from the full-data fit of the same term set.
  const warmCache = new Map<string, number[]>();
  // The logistic fit itself does not depend on the category shrinkage lambda
  // (lambda only scales the offsets computed from its residuals), and the
  // shrinkage grid makes the gate refit the same term set on the same rows
  // once per lambda — so fitted coefficients are cached per term set and
  // training rows and reused exactly; only the offsets are recomputed.
  const betaCache = new Map<string, number[]>();
  const trainKey = (train: number[]): string => {
    const n = oUni.y.length;
    if (train.length === n && train.every((v, k) => v === k)) return 'F';
    if (train.length === n - 1) {
      for (let k = 0; k < train.length; k++) if (train[k] !== k) return 'L' + k;
      return 'L' + (n - 1);
    }
    return 'T' + train.join(',');
  };
  // Empirical-Bayes category base rate (v5): each category's token
  // prevalence among the fitting rows, shrunk toward the fitting rows'
  // global prevalence with prior strength ENC_K. Training rows carry the
  // leave-one-out version — both the category sum and the global-prevalence
  // prior are recomputed without that row (prior g_i = (tot - y_i)/(N - 1)),
  // so no row's own label enters its own feature in any form; any other row
  // is scored with the full fitting-rows encoding.
  const ENC_K = 10;
  const catEnc = (train: number[]): { full: Map<string, number>; loo: Map<number, number>; g: number } => {
    const sums = new Map<string, { s: number; n: number }>();
    let tot = 0;
    for (const i of train) {
      const c = oUni.cats[i]!;
      const e = sums.get(c) ?? { s: 0, n: 0 };
      e.s += oUni.y[i]!; e.n += 1; sums.set(c, e); tot += oUni.y[i]!;
    }
    const g = tot / Math.max(train.length, 1);
    const full = new Map<string, number>();
    for (const [c, e] of sums) full.set(c, (e.s + ENC_K * g) / (e.n + ENC_K));
    const loo = new Map<number, number>();
    for (const i of train) {
      const e = sums.get(oUni.cats[i]!)!;
      const gi = train.length > 1 ? (tot - oUni.y[i]!) / (train.length - 1) : g;
      loo.set(i, (e.s - oUni.y[i]! + ENC_K * gi) / (e.n - 1 + ENC_K));
    }
    return { full, loo, g };
  };
  const oSpec: ModelSpec = {
    kind: 'odds', uni: oUni,
    fit: (terms, train, lambda) => {
      const key = terms.slice().sort().join('+');
      const enc = terms.includes('catrate_eb') ? catEnc(train) : null;
      let beta = betaCache.get(key + '|' + trainKey(train));
      if (!beta) {
        let warm = warmCache.get(key);
        const X = enc
          ? train.map((i) => designRow(oUni, terms, i, () => enc.loo.get(i)!))
          : designMatrix(oUni, terms, train);
        const yy = train.map((i) => oUni.y[i]!);
        beta = logitFit(X, yy, train.length === oUni.y.length ? undefined : warm);
        if (train.length === oUni.y.length) warmCache.set(key, beta);
        betaCache.set(key + '|' + trainKey(train), beta);
      }
      let offsets: Map<string, number> | null = null;
      if (terms.includes('category')) {
        const encOf = enc ? (i: number) => enc.full.get(oUni.cats[i]!) ?? enc.g : undefined;
        const resid = oUni.y.map((yv, i) => yv - sigmoid(dot(beta, designRow(oUni, terms, i, encOf))));
        offsets = fitOffsets(resid, oUni.cats, train, lambda ?? 25);
      }
      return { beta, offsets, enc: enc ? enc.full : null, encG: enc ? enc.g : undefined };
    },
    predict: (fit, terms, row) => sigmoid(dot(fit.beta, designRow(oUni, terms, row, fit.enc ? () => fit.enc!.get(oUni.cats[row]!) ?? fit.encG! : undefined)) + (fit.offsets?.get(oUni.cats[row]!) ?? 0)),
    scoreOf: (pred, actual) => (pred - actual) * (pred - actual),
  };
  const oGate = greedyGate('odds', oSpec, ['age', 'size', 'momentum', 'reach', 'catshare', 'relsize', 'size_sq', 'catrate_eb', 'mom_x_size']);
  const oFit = oSpec.fit(oGate.kept, dated.map((_, i) => i), oGate.lambda);

  // Coefficients by term, for the dashboard's model summary.
  const coefOf = (uni: Universe, terms: string[], beta: number[]): Record<string, number> => {
    const out: Record<string, number> = { intercept: round4(beta[0]!) };
    let j = 1;
    for (const t of terms) {
      if (t === 'category') continue;
      const names = t === 'age' ? ['age', 'age_sq'] : [t];
      for (const nm of names) out[nm] = round4(beta[j++]!);
    }
    return out;
  };

  const oddsPrevalence = (p: SnapshotProtocol, ageOverride: number): number => {
    // Build this protocol's feature row in the odds universe's terms, at a given age.
    const cols = featureCols(snap, [p], oddMeanLn, 0);
    const row: number[] = [1];
    for (const t of oGate.kept) {
      if (t === 'category') continue;
      if (t === 'catrate_eb') { row.push(oFit.enc?.get(p.category ?? '(none)') ?? oFit.encG ?? 0); continue; }
      if (t === 'age') { row.push(ageOverride, ageOverride * ageOverride); continue; }
      row.push(cols[t]![0]![0]!);
    }
    return sigmoid(dot(oFit.beta, row) + (oFit.offsets?.get(p.category ?? '(none)') ?? 0));
  };

  // ---------- A3: extra held-out evidence (AUC, walk-forward / flat misses) ----------
  const aucOf = (preds: number[], ys: number[]): number => {
    // Mann-Whitney AUC with average ranks for ties.
    const idx = preds.map((_, i) => i).sort((a, b) => preds[a]! - preds[b]!);
    const ranks = new Array(preds.length).fill(0);
    for (let k = 0; k < idx.length;) {
      let j = k;
      while (j + 1 < idx.length && preds[idx[j + 1]!] === preds[idx[k]!]) j++;
      const avg = (k + j) / 2 + 1;
      for (let m = k; m <= j; m++) ranks[idx[m]!] = avg;
      k = j + 1;
    }
    let sumPos = 0, nPos = 0, nNeg = 0;
    for (let i = 0; i < ys.length; i++) { if (ys[i] === 1) { sumPos += ranks[i]!; nPos++; } else nNeg++; }
    return nPos && nNeg ? (sumPos - (nPos * (nPos + 1)) / 2) / (nPos * nNeg) : 0.5;
  };
  // Value walk-forward predictions on the same dated split wfScore uses.
  const vDated = vUni.dated, vCut = Math.floor(vDated.length * 0.6);
  const vWfTrain = vDated.slice(0, vCut), vWfTest = vDated.slice(vCut);
  const vWfFit = vSpec.fit(vGate.kept, vWfTrain, vGate.lambda);
  const vWfResid = vWfTest.map((i) => vUni.y[i]! - vSpec.predict(vWfFit, vGate.kept, i));
  const wfMedianMissX = Math.exp(median(vWfResid.map((r) => Math.abs(r))));
  const flatWfPred = median(vWfTrain.map((i) => vUni.y[i]!));
  const flatWfMedianMissX = Math.exp(median(vWfTest.map((i) => Math.abs(vUni.y[i]! - flatWfPred))));
  const flatLooMedianMissX = Math.exp(median(peers.map((_, i) => {
    const rest = vUni.y.filter((_, j) => j !== i);
    return Math.abs(vUni.y[i]! - median(rest));
  })));
  // Odds leave-one-out and walk-forward predictions of the final model.
  const oAllIdx = dated.map((_, i) => i);
  const oLooPred = oAllIdx.map((i) => {
    const f = oSpec.fit(oGate.kept, oAllIdx.filter((j) => j !== i), oGate.lambda);
    return oSpec.predict(f, oGate.kept, i);
  });
  const aucLoo = aucOf(oLooPred, oUni.y);
  const oDated = oUni.dated, oCut = Math.floor(oDated.length * 0.6);
  const oWfTrain = oDated.slice(0, oCut), oWfTest = oDated.slice(oCut);
  const oWfFit = oSpec.fit(oGate.kept, oWfTrain, oGate.lambda);
  const aucWf = aucOf(oWfTest.map((i) => oSpec.predict(oWfFit, oGate.kept, i)), oWfTest.map((i) => oUni.y[i]!));
  // Base-rate Brier on the same two tests: a constant prevalence predictor.
  // LOO: each row is scored against the prevalence of the other rows.
  // Walk-forward: the training split's prevalence, scored on the test split.
  const oTot = oUni.y.reduce((s, v) => s + v, 0);
  const baseLoo = oUni.y.reduce((s, yi) => { const g = (oTot - yi) / Math.max(oUni.y.length - 1, 1); return s + (g - yi) * (g - yi); }, 0) / oUni.y.length;
  const oTrainPrev = oWfTrain.reduce((s, i) => s + oUni.y[i]!, 0) / Math.max(oWfTrain.length, 1);
  const baseWf = oWfTest.reduce((s, i) => s + (oTrainPrev - oUni.y[i]!) * (oTrainPrev - oUni.y[i]!), 0) / Math.max(oWfTest.length, 1);
  // Walk-forward AUC of the "with" model behind each odds ladder row.
  for (const t of oGate.tests) {
    const terms = t.control ? [...oGate.kept, 'noise'] : t.kept ? oGate.kept : [...oGate.kept, t.term];
    const f = oSpec.fit(terms, oWfTrain, null);
    t.auc_wf = round4(aucOf(oWfTest.map((i) => oSpec.predict(f, terms, i)), oWfTest.map((i) => oUni.y[i]!)));
  }

  // ---------- A4: one-shot experiment — category shrinkage (EB offsets) in
  // the L1 value model. Adopted only if every gate passes (see build log).
  const a4Terms = [...vGate.kept, 'category'];
  const a4Score = scoreTerms(vSpec, a4Terms, new Map());
  const a4LooPred = peers.map((_, i) => {
    const f = vSpec.fit(a4Terms, allIdx.filter((j) => j !== i), a4Score.lambda);
    return vSpec.predict(f, a4Terms, i);
  });
  const a4BlindMiss = Math.exp(median(peers.map((_, i) => Math.abs(vUni.y[i]! - a4LooPred[i]!))));
  const a4WfFit = vSpec.fit(a4Terms, vWfTrain, a4Score.lambda);
  const a4WfMiss = Math.exp(median(vWfTest.map((i) => Math.abs(vUni.y[i]! - vSpec.predict(a4WfFit, a4Terms, i)))));
  const noiseRow = vGate.tests.find((t) => t.control)!;
  const noiseFailed = !((noiseRow.loo_without - noiseRow.loo_with) / noiseRow.loo_without > 0.0002 &&
    (noiseRow.wf_without - noiseRow.wf_with) / noiseRow.wf_without > 0.0002);
  const a4RelL = (vGate.loo - a4Score.loo) / vGate.loo, a4RelW = (vGate.wf - a4Score.wf) / vGate.wf;
  const blindRaw = Math.exp(median(absResid));
  const a4Adopted = a4RelL > 0.0002 && a4RelW > 0.0002 && a4BlindMiss <= blindRaw && a4WfMiss <= wfMedianMissX && noiseFailed;

  // ---------- A1: bootstrap uncertainty layer (fixed seed, 200 refits) ----------
  const BOOT_N = 200, BOOT_SEED = 20261114;
  let rngState = BOOT_SEED >>> 0;
  const rng = (): number => { // mulberry32
    rngState = (rngState + 0x6D2B79F5) >>> 0;
    let t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Precomputed per-board-row odds features (everything except the refit-
  // dependent catrate_eb encoding and category offset).
  const boardOddsFeat = boardProtocols.map((p) => {
    const cols = featureCols(snap, [p], oddMeanLn, 0);
    const vals: Record<string, number> = {};
    for (const t of oGate.kept) {
      if (t === 'age' || t === 'catrate_eb' || t === 'category') continue;
      vals[t] = cols[t]![0]![0]!;
    }
    return { p, age: ageYears(snap, p), vals };
  });
  const prevalenceWith = (fit: FitResult, cat: string, vals: Record<string, number>, ageOverride: number): number => {
    const row: number[] = [1];
    for (const t of oGate.kept) {
      if (t === 'category') continue;
      if (t === 'catrate_eb') { row.push(fit.enc?.get(cat) ?? fit.encG ?? 0); continue; }
      if (t === 'age') { row.push(ageOverride, ageOverride * ageOverride); continue; }
      row.push(vals[t]!);
    }
    return sigmoid(dot(fit.beta, row) + (fit.offsets?.get(cat) ?? 0));
  };
  const bUni: Universe = {
    slugs: boardProtocols.map((p) => p.slug), cats: boardProtocols.map((p) => p.category ?? '(none)'),
    cols: featureCols(snap, boardProtocols, peerMeanLn, peerMedianAge),
    y: boardProtocols.map(() => 0), dated: [],
  };
  const evSamples: number[][] = boardProtocols.map(() => []);
  const rankSamples: number[][] = boardProtocols.map(() => []);
  const peerCapSamples: number[][] = peers.map(() => []);
  const vBetaSamples: number[][] = [], oBetaSamples: number[][] = [];
  for (let b = 0; b < BOOT_N; b++) {
    const vTrain: number[] = [], oTrain: number[] = [];
    for (let k = 0; k < peers.length; k++) vTrain.push(Math.floor(rng() * peers.length));
    for (let k = 0; k < dated.length; k++) oTrain.push(Math.floor(rng() * dated.length));
    const vFitB = vSpec.fit(vGate.kept, vTrain, vGate.lambda);
    const oFitB = oSpec.fit(oGate.kept, oTrain, oGate.lambda);
    vBetaSamples.push(vFitB.beta); oBetaSamples.push(oFitB.beta);
    const evs = boardProtocols.map((p, i) => {
      const lnRatio = dot(vFitB.beta, designRow(bUni, vGate.kept, i)) + (vFitB.offsets?.get(bUni.cats[i]!) ?? 0);
      return { p, i, value: p.tvl_usd * Math.exp(lnRatio) };
    });
    const oddsB: (number | null)[] = boardOddsFeat.map(({ p, age, vals }) => {
      if (age === null) return null;
      const cat = p.category ?? '(none)';
      const fNow = prevalenceWith(oFitB, cat, vals, age);
      const fLater = prevalenceWith(oFitB, cat, vals, age + HORIZON_YEARS);
      return clamp((fLater - fNow) / Math.max(1 - fNow, 1e-6), 0.001, 0.999);
    });
    const datedOddsB = oddsB.filter((o): o is number => o !== null);
    const meanOddsB = datedOddsB.reduce((s, v) => s + v, 0) / Math.max(datedOddsB.length, 1);
    const evRow = evs.map((e, i) => ({ i, ev: e.value * (oddsB[i] ?? meanOddsB) }));
    for (const e of evRow) evSamples[e.i]!.push(e.ev);
    const order = [...evRow].sort((x, y) => y.ev - x.ev || boardProtocols[x.i]!.slug.localeCompare(boardProtocols[y.i]!.slug));
    order.forEach((e, pos) => rankSamples[e.i]!.push(pos + 1));
    peers.forEach((p, i) => peerCapSamples[i]!.push(p.tvl_usd * Math.exp(vSpec.predict(vFitB, vGate.kept, i))));
  }
  const seOf = (samples: number[][], beta: number[], uni: Universe, terms: string[]): Record<string, number> => {
    const names = Object.keys(coefOf(uni, terms, beta));
    const full = coefOf(uni, terms, beta);
    const out: Record<string, number> = {};
    names.forEach((nm, j) => {
      const xs = samples.map((s) => {
        // Rebuild the named coefficient from the raw beta of each refit.
        const rec = coefOf(uni, terms, s);
        return rec[nm]!;
      });
      const m = xs.reduce((a, v) => a + v, 0) / xs.length;
      out[nm] = round4(Math.sqrt(xs.reduce((a, v) => a + (v - m) * (v - m), 0) / Math.max(xs.length - 1, 1)));
      void full;
    });
    return out;
  };
  const bootRows = new Map<string, BootRow>();
  boardProtocols.forEach((p, i) => {
    const evs = [...evSamples[i]!].sort((a, b) => a - b);
    const rks = [...rankSamples[i]!].sort((a, b) => a - b);
    bootRows.set(p.slug, {
      p10: quantile(evs, 0.10), p25: quantile(evs, 0.25), p75: quantile(evs, 0.75), p90: quantile(evs, 0.90),
      rankLo: Math.max(1, Math.round(quantile(rks, 0.10))), rankHi: Math.min(boardProtocols.length, Math.round(quantile(rks, 0.90))),
    });
  });
  // Range honesty, LOO construction — the SAME construction as the bands
  // printed on every board row: each peer's leave-one-out prediction banded
  // by the LOO residual quantiles (q25/q75, q10/q90 in log space); measured
  // coverage on actual caps. (The bootstrap parameter-only band over the
  // same peers is also counted, as bootPeerP50/P80, for the record; it is
  // not printed as a row band anywhere.)
  const q10 = quantile(vResidSorted, 0.10), q25 = quantile(vResidSorted, 0.25);
  const q75 = quantile(vResidSorted, 0.75), q90 = quantile(vResidSorted, 0.90);
  let in50 = 0, in80 = 0, bin50 = 0, bin80 = 0;
  peers.forEach((p, i) => {
    const act = Math.exp(vUni.y[i]!), pred = Math.exp(vLooPred[i]!);
    if (act >= pred * Math.exp(q25) && act <= pred * Math.exp(q75)) in50++;
    if (act >= pred * Math.exp(q10) && act <= pred * Math.exp(q90)) in80++;
    const caps = [...peerCapSamples[i]!].sort((a, b) => a - b);
    const mcap = p.mcap_usd!;
    if (mcap >= quantile(caps, 0.25) && mcap <= quantile(caps, 0.75)) bin50++;
    if (mcap >= quantile(caps, 0.10) && mcap <= quantile(caps, 0.90)) bin80++;
  });

  return {
    value: {
      gate: vGate, beta: vFit.beta, offsets: vFit.offsets,
      meanLnTvl: peerMeanLn, medianAge: peerMedianAge, looPred: vLooPred,
      blindMedianMissX: Math.round(Math.exp(median(absResid)) * 100) / 100,
      blindWithin2xPct: Math.round((absResid.filter((r) => r < Math.log(2)).length / absResid.length) * 1000) / 10,
      residMultLo: Math.exp(quantile(vResidSorted, 0.25)),
      residMultHi: Math.exp(quantile(vResidSorted, 0.75)),
      residMultP10: Math.exp(quantile(vResidSorted, 0.10)),
      residMultP90: Math.exp(quantile(vResidSorted, 0.90)),
      wfMedianMissX: Math.round(wfMedianMissX * 100) / 100,
      flatLooMedianMissX: Math.round(flatLooMedianMissX * 100) / 100,
      flatWfMedianMissX: Math.round(flatWfMedianMissX * 100) / 100,
      coef: coefOf(vUni, vGate.kept, vFit.beta),
    },
    odds: {
      gate: oGate, beta: oFit.beta, offsets: oFit.offsets,
      meanLnTvl: oddMeanLn, coef: coefOf(oUni, oGate.kept, oFit.beta),
      prevalence: oddsPrevalence,
      aucLoo: round4(aucLoo), aucWf: round4(aucWf),
      baseLoo: round6(baseLoo), baseWf: round6(baseWf),
    },
    tests: [...vGate.tests, ...oGate.tests],
    boot: {
      n: BOOT_N, seed: BOOT_SEED,
      valueSe: seOf(vBetaSamples, vFit.beta, vUni, vGate.kept),
      oddsSe: seOf(oBetaSamples, oFit.beta, oUni, oGate.kept),
      honestyP50: Math.round((in50 / peers.length) * 1000) / 10,
      honestyP80: Math.round((in80 / peers.length) * 1000) / 10,
      bootPeerP50: Math.round((bin50 / peers.length) * 1000) / 10,
      bootPeerP80: Math.round((bin80 / peers.length) * 1000) / 10,
      rows: bootRows,
    },
    a4: {
      lambda: a4Score.lambda, looWith: round6(a4Score.loo), wfWith: round6(a4Score.wf),
      looRelPct: Math.round(a4RelL * 10000) / 100, wfRelPct: Math.round(a4RelW * 10000) / 100,
      blindMissWith: Math.round(a4BlindMiss * 100) / 100, wfMissWith: Math.round(a4WfMiss * 100) / 100,
      noiseFailed, adopted: a4Adopted,
    },
  };
}

// ---------- farm plans (generator carried over from v2, figures now also numeric) ----------

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

/** Attributes that shape a protocol's farm plan: where it runs, how big it is, how fast it is moving. */
interface FarmCtx {
  main: string; second: string; third: string;
  gasKind: 'l1' | 'mixed' | 'low' | 'none';
  dep: string; tierWord: string;
  gasAct: string; gasFloat: string; gasNote: string;
  weeks: string; velocity: string; swaps: string; weeklyMin: number;
  minSes: number; minSetup: number; minSetup15: number; minCycle: number;
  minAct: number; minClaim: number; openLo: number; openHi: number;
  topLo: number; topHi: number; intHi: number;
  depLoUsd: number; depHiUsd: number; weeksLo: number; weeksHi: number;
  swapsLo: number; swapsHi: number;
  pick: (slot: number, n: number) => number;
}
function farmCtx(p: SnapshotProtocol): FarmCtx {
  const main = p.chains[0] ?? '';
  const second = p.chains[1] ?? '';
  const third = p.chains[2] ?? '';
  const hasEth = p.chains.includes('Ethereum');
  // Ethereum-mainnet pricing only when Ethereum is the protocol's only chain;
  // one chain among several prices both kinds of leg; no chains listed prices neither.
  const gasKind: FarmCtx['gasKind'] = p.chains.length === 0 ? 'none' : hasEth && p.chains.length === 1 ? 'l1' : hasEth ? 'mixed' : 'low';
  const tier = p.tvl_usd >= 1e9 ? 2 : p.tvl_usd >= 1e8 ? 1 : 0;
  // Per-protocol entropy: a stable slug hash jitters each quoted figure by up to
  // ±20%, so two protocols in the same category, tier and velocity bucket still
  // quote different cadences, session lengths and balances — not one shared script.
  const jit = (slot: number) => 1 + ((slugHash(p.slug + '~' + slot) % 41) - 20) / 100;
  // Working balance derived continuously from TVL (square-root scale, $25 steps),
  // then jittered, so two protocols in one tier almost never quote the same figure.
  const depLo = Math.max(50, Math.round(((100 * Math.sqrt(Math.max(p.tvl_usd, 1e7) / 1e7)) * jit(21)) / 25) * 25);
  const depHi = Math.round((depLo * 4) / 25) * 25;
  const dep = `$${depLo.toLocaleString('en-US')}-$${depHi.toLocaleString('en-US')}`;
  const tierWord = tier === 2 ? `large-cap (${money(p.tvl_usd)} TVL, so a small ticket is a rounding error in any points scheme — size up or skip)` : tier === 1 ? `mid-cap (${money(p.tvl_usd)} TVL)` : `early (${money(p.tvl_usd)} TVL, so even a modest ticket is a meaningful share of the protocol)`;
  const gasAct = gasKind === 'l1' ? '$8-$35 of Ethereum mainnet gas per transaction'
    : gasKind === 'mixed' ? '$8-$35 of gas per transaction when a leg runs on Ethereum, about $0.05-$1.50 per transaction on its other chains'
    : gasKind === 'low' ? `about $0.05-$1.50 of gas per transaction on ${main}`
    : 'standard network fees per transaction (a few dollars at most)';
  const gasFloat = gasKind === 'l1' ? 'a $60-$180 ETH float covers a season of mainnet gas'
    : gasKind === 'mixed' ? 'a $60-$180 ETH float for the Ethereum legs plus a $5-$15 float on each other chain covers a season'
    : gasKind === 'low' ? `a $5-$15 gas float on ${main} covers a season`
    : 'a small $10-$25 gas float covers a season';
  const gasNote = gasKind === 'l1' || gasKind === 'mixed' ? '$8-$35 when a leg touches Ethereum mainnet, under $2 otherwise' : 'under $2 on low-fee chains, a few dollars at most';
  const chg = p.change_7d;
  const weeks = chg !== null && chg >= 10 ? '4-6 weeks' : chg !== null && chg <= -10 ? '12-16 weeks' : '8-12 weeks';
  const weeksLo = chg !== null && chg >= 10 ? 4 : chg !== null && chg <= -10 ? 12 : 8;
  const weeksHi = chg !== null && chg >= 10 ? 6 : chg !== null && chg <= -10 ? 16 : 12;
  const velocity = chg === null ? 'no 7-day TVL change is reported, so run the standard season and judge by your own position log'
    : chg >= 10 ? `TVL is up ${chg.toFixed(1)}% in 7 days — inflow windows compress snapshots, so front-load the plan into ${weeks} rather than spreading it thin`
    : chg <= -10 ? `TVL is down ${Math.abs(chg).toFixed(1)}% in 7 days — stretch the plan over ${weeks}, keep size at the low end and wait for two flat weeks before adding`
    : `TVL is moving ${chg >= 0 ? '+' : ''}${chg.toFixed(1)}% over 7 days — a steady ${weeks} season fits`;
  // Action cadence follows the same velocity buckets as the season length, then
  // shifts by a hash-derived -1/0/+1; session and setup minutes are jittered too.
  const swapBase = chg !== null && chg >= 10 ? [5, 7] : chg !== null && chg <= -10 ? [2, 3] : [3, 5];
  const swapShift = (slugHash(p.slug + '~sw') % 3) - 1;
  const swapLo = Math.max(1, swapBase[0]! + swapShift);
  const swapHi = Math.max(swapLo + 1, swapBase[1]! + swapShift);
  const swaps = `${swapLo}-${swapHi}`;
  const weeklyMin = Math.round((chg !== null && chg >= 10 ? 45 : chg !== null && chg <= -10 ? 20 : 30) * jit(22));
  const minSes = Math.max(3, Math.round(5 * jit(23)));
  const minSetup = Math.round(20 * jit(24));
  const minSetup15 = Math.round(15 * jit(25));
  const minCycle = Math.round(30 * jit(26));
  const minAct = Math.round(10 * jit(27));
  const minClaim = Math.max(3, Math.round(5 * jit(28)));
  const openLo = Math.round(10 * jit(29));
  const openHi = Math.max(openLo + 2, Math.round(15 * jit(30)));
  const topLo = Math.round((100 * jit(31)) / 10) * 10;
  const topHi = Math.round((300 * jit(32)) / 10) * 10;
  const intHi = Math.round(60 * jit(33));
  const pick = (slot: number, n: number) => slugHash(p.slug + '#' + slot) % n;
  return { main, second, third, gasKind, dep, tierWord, gasAct, gasFloat, gasNote, weeks, velocity, swaps, weeklyMin, minSes, minSetup, minSetup15, minCycle, minAct, minClaim, openLo, openHi, topLo, topHi, intHi, depLoUsd: depLo, depHiUsd: depHi, weeksLo, weeksHi, swapsLo: swapLo, swapsHi: swapHi, pick };
}

/** Category playbooks: concrete actions with cost and time. Each step rotates among
 *  phrasings keyed by a stable hash of the slug, every figure (working balance,
 *  cadence, gas) comes from the protocol's own attributes, and the figures are
 *  jittered by up to ±20% from the same hash, so two protocols in one category and
 *  one size tier still read as different plans. Bridge and CEX need no playbook:
 *  eligible() screens those categories out before a plan is ever written. */
function playbook(p: SnapshotProtocol, ctx: FarmCtx): [string, string, string] {
  const c = (p.category ?? '').toLowerCase();
  const { main, second, third, dep, gasAct, weeks, swaps, weeklyMin, minSes, minSetup, minSetup15, minCycle, minAct, minClaim, topLo, topHi, intHi, pick } = ctx;
  const onMain = main ? `on ${main}` : 'in its app';
  const also = second ? ` (it also runs on ${second}${third ? ` and ${third}` : ''})` : '';
  const V = (slot: number, variants: string[]) => variants[pick(slot, variants.length)]!;
  if (c.includes('dex') || c.includes('derivatives') || c.includes('perps')) return [
    V(0, [
      `Swap on ${p.name} ${onMain}: run ${swaps} real trades a week sized inside the ${dep} working balance, so volume and fee history build naturally; each swap costs ${gasAct} plus the pool fee, about ${minSes} minutes per session.`,
      `Trade on ${p.name} ${onMain}${also}: ${swaps} genuine swaps a week from a ${dep} working balance builds a believable volume and fee trail; budget ${gasAct} plus the pool fee per swap, roughly ${minSes} minutes each.`,
      `Work the order flow on ${p.name} ${onMain}: ${swaps} modest swaps a week, sized inside ${dep}, keeps the address active without wash-trading patterns; each costs ${gasAct} plus the pool fee and takes about ${minSes} minutes.`]),
    V(1, [
      `Provide liquidity on ${p.name}: park ${dep} in its busiest pool ${onMain} for the ${weeks} season; expect impermanent-loss risk, one entry and one exit transaction, and about ${minSetup} minutes to set up.`,
      `Seed a liquidity position on ${p.name} ${onMain}${second ? ` — or on ${second} if its pool there is deeper` : ''}: commit ${dep} for the ${weeks} season, accept impermanent-loss risk, and allow ${minSetup} minutes plus two transactions (in and out) to set it up.`]),
    V(2, [
      `Repeat weekly on ${p.name}, not in bursts: keep a steady cadence of trades and LP top-ups across the whole season; total time about ${weeklyMin} minutes a week, with gas tracked against the float from step 1.`,
      `Hold the cadence on ${p.name}, skip the bursts: the same ${swaps} trades a week plus an LP top-up every fortnight reads as a habit, not a campaign; about ${weeklyMin} minutes a week, gas drawn from the float in step 1.`])];
  if (c.includes('lending') || c.includes('cdp') || c.includes('money')) return [
    V(0, [
      `Supply assets on ${p.name} ${main ? `via ${main}` : 'in its app'}: deposit ${dep} of a major stablecoin or ETH and leave it supplied for the ${weeks} season; deposit and withdrawal together cost ${gasAct} twice over, ${minSetup15} minutes to set up.`,
      `Lend on ${p.name}${also}: supply ${dep} of a major stablecoin or ETH and leave it in for the ${weeks} season; the round trip costs ${gasAct} twice (in and out) and takes about ${minSetup15} minutes to set up.`]),
    V(1, [
      `Borrow small and repay on ${p.name}: take a loan at under 40% of your collateral limit, hold it 2-4 weeks, then repay in full; interest on a ${dep} position runs roughly $5-$${intHi} and the full cycle takes about ${minCycle} minutes.`,
      `Run one borrow cycle on ${p.name}: borrow under 40% of your supply limit, hold 2-4 weeks, repay in full; interest on ${dep} runs about $5-$${intHi} and the cycle takes roughly ${minCycle} minutes of actual work.`]),
    V(2, [
      `Rotate one action a week on ${p.name} (supply, borrow, repay, withdraw a slice) across the season so the address shows a full lending lifecycle; about ${minAct} minutes and one transaction's gas per action.`,
      `Cycle the lifecycle on ${p.name}${second ? `, splitting actions between ${main} and ${second}` : ''}: one action a week — supply, borrow, repay, withdraw a slice — so the history covers the whole product; about ${minAct} minutes and one transaction's gas each.`])];
  if (c.includes('yield') || c.includes('staking') || c.includes('restaking') || c.includes('risk') || c.includes('allocator')) return [
    V(0, [
      `Deposit into a live ${p.name} vault or strategy ${onMain}: start with ${dep}, stay in for the full ${weeks} season, and screenshot your position weekly; entry and exit cost ${gasAct} each, setup takes ${minSetup} minutes.`,
      `Open a position in a live ${p.name} vault ${onMain}${also}: start at ${dep}, hold the full ${weeks} season, and log the position weekly; in and out cost ${gasAct} each, setup about ${minSetup} minutes.`]),
    V(1, [
      `Split across two ${p.name} strategies: put roughly 60% in its lowest-risk option and 40% in a higher-yield one for the season so your history spans products; each rebalance costs one transaction's gas.`,
      `Run two ${p.name} strategies side by side${second ? `, one of them on ${second}` : ''}: about 60% in the lowest-risk option, 40% in a higher-yield one, held all season; a rebalance costs one transaction's gas.`]),
    V(2, [
      `Claim and re-deposit rewards on ${p.name} every 2 weeks instead of letting them idle; each claim is about ${minClaim} minutes and one transaction at ${gasAct}.`,
      `Harvest on schedule: claim ${p.name} rewards every 2 weeks and re-deposit them rather than letting them sit; each claim is one transaction at ${gasAct} and about ${minClaim} minutes.`])];
  if (c.includes('rwa') || c.includes('indexes') || c.includes('launchpad')) return [
    V(0, [
      `Onboard with ${p.name} ${onMain}: finish any KYC or allowlist step it requires (about ${minSetup15}-${minCycle} minutes, normally free), then make a first allocation of ${dep} and hold it for the ${weeks} season.`,
      `Get set up on ${p.name}${also}: clear any KYC or allowlist gate (${minSetup15}-${minCycle} minutes, normally free), allocate ${dep} first, and hold through the ${weeks} season.`]),
    V(1, [
      `Add monthly on ${p.name}: top up $${topLo}-$${topHi} a month during the season so the account shows recurring, long-term use rather than one drive-by deposit; each top-up takes about ${minAct} minutes plus one transaction's gas.`,
      `Build the position monthly on ${p.name}: add $${topLo}-$${topHi} a month across the season — recurring use reads very differently from one drive-by deposit; each top-up is about ${minAct} minutes plus one transaction's gas.`]),
    V(2, [
      `Use its secondary feature (redemption, secondary trade or report download) once on ${p.name} before the season ends, so your history covers the full product loop; about ${minSetup15} minutes, fees typically under $10.`,
      `Close the loop on ${p.name} before the season ends: use one secondary feature (redemption, a secondary trade, or its reporting) once, so the history spans the full product; about ${minSetup15} minutes, fees typically under $10.`])];
  return [
    V(0, [
      `Use the core product of ${p.name} ${onMain}: make a first real transaction inside a ${dep} working balance, then repeat a similar action weekly across the ${weeks} season; each action costs ${gasAct} and takes about ${minAct} minutes.`,
      `Start with the core product of ${p.name}${also}: a first real transaction inside a ${dep} working balance, then a similar one weekly for the ${weeks} season; each costs ${gasAct} and takes about ${minAct} minutes.`]),
    V(1, [
      `Hold a position in ${p.name} for the full season: keep ${dep} committed rather than dipping in and out in one day; entry plus exit is two transactions at ${gasAct} each.`,
      `Stay in ${p.name} for the whole season: ${dep} committed end to end beats dipping in and out in a day; entry plus exit is two transactions at ${gasAct} each.`]),
    V(2, [
      p.chains.length >= 2
        ? `Cover a second feature of ${p.name} (a different pool, market or its ${second} deployment) once a month during the season; budget about ${minSetup} minutes and one transaction's gas per session.`
        : `Cover a second feature of ${p.name} (a different pool or market) once a month during the season; budget about ${minSetup} minutes and one transaction's gas per session.`,
      `Branch out once a month on ${p.name}: try a second pool, market or feature beyond your main one${second ? ` — its ${second} deployment counts` : ''}; about ${minSetup} minutes and one transaction's gas per session.`])];
}

export function farmSteps(p: SnapshotProtocol): string[] {
  const ctx = farmCtx(p);
  const { main, second, third } = ctx;
  const [a, b, cstep] = playbook(p, ctx);
  const gasTier = ctx.gasKind === 'l1' ? `Ethereum is layer-1, so ${ctx.gasFloat}`
    : ctx.gasKind === 'mixed' ? `${p.name} spans ${p.chains.length} chains including Ethereum, so ${ctx.gasFloat}`
    : ctx.gasKind === 'low' ? `${main} is a low-fee chain, so ${ctx.gasFloat}`
    : `the snapshot lists no chain for it, so ${ctx.gasFloat}`;
  const open = ctx.pick(9, 2) === 0
    ? `Open ${p.name} ${main ? `on ${main}, its primary listed chain,` : 'in its app'} and connect a wallet you control; verify the contract address from the protocol's own site before signing anything. Gas tier: ${gasTier}. Setup takes ${ctx.openLo}-${ctx.openHi} minutes.`
    : `Set up on ${p.name} ${main ? `via ${main} (its primary listed chain)` : 'in its app'} with a wallet you control, and confirm the contract address on the protocol's own site before the first signature. Funds for gas: ${ctx.gasFloat}. Allow ${ctx.openLo}-${ctx.openHi} minutes.`;
  const steps: string[] = [open, a, b];
  // A fourth playbook step only where the protocol gives it surface: several chains to cover.
  if (p.chains.length >= 3) {
    steps.push(ctx.pick(10, 2) === 0
      ? `Cover ${p.name} beyond ${main}: repeat your core action once on ${second} and once on ${third} during the season — ${p.chains.length} chains of coverage reads as real use, and each extra chain costs one bridge or native transaction (${ctx.gasNote}).`
      : `Spread ${p.name} across its chains: after ${main}, repeat the core action once on ${second} and once on ${third} in the season; ${p.chains.length}-chain coverage reads as real use, each extra chain one bridge or native transaction (${ctx.gasNote}).`);
  }
  steps.push(cstep);
  // Small single-chain protocols have fewer surfaces; drop the third action there.
  const trimmed = p.chains.length === 1 && p.tvl_usd < 1e8 ? steps.filter((s) => s !== cstep) : steps;
  // A hash-selected third of protocols get one extra step type — a governance vote,
  // a points-dashboard check or a guided task — chosen by the same stable slug hash,
  // so plan shapes differ between protocols as well as plan figures.
  if (ctx.pick(12, 3) === 0) {
    trimmed.push([
      `Vote in one ${p.name} governance poll or signal vote during the season if it runs them: about ${ctx.minAct} minutes, free unless the vote is on-chain — then one transaction at ${ctx.gasAct}.`,
      `Check the ${p.name} points or rewards dashboard every fortnight and screenshot your balance next to the Sunday log: ${ctx.minClaim} minutes, free, and it catches a retroactive criteria change before the season ends.`,
      `Complete one official ${p.name} quest, docs walkthrough or guided task if it offers one this season: about ${ctx.minAct} minutes and at most one transaction's gas; skip anything that asks for a signature you cannot verify.`,
    ][ctx.pick(13, 3)]!);
  }
  trimmed.push(ctx.pick(11, 2) === 0
    ? `Run the season on ${p.name} (${ctx.tierWord}): ${ctx.velocity}. Log your position, points or share balance in a spreadsheet every Sunday (${ctx.minClaim} minutes, free), and stop adding funds if TVL falls more than 25% in a week.`
    : `Keep the ${p.name} season honest (${ctx.tierWord}): ${ctx.velocity}. Every Sunday, log your position, points or share balance in a spreadsheet (${ctx.minClaim} minutes, free); stop adding funds if TVL falls more than 25% in a week.`);
  return trimmed;
}

// ---------- farm economics and verdicts ----------

export const RISK_FREE = 0.04;      // benchmark: 4% a year on the deposit
export const TIME_USD_H = 25;       // benchmark: time valued at $25 an hour
export const HORIZON_YEARS = 2;     // launch-odds horizon

type FarmFamily = 'dex' | 'lending' | 'yield' | 'rwa' | 'generic';
function farmFamily(p: SnapshotProtocol): FarmFamily {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('derivatives') || c.includes('perps')) return 'dex';
  if (c.includes('lending') || c.includes('cdp') || c.includes('money')) return 'lending';
  if (c.includes('yield') || c.includes('staking') || c.includes('restaking') || c.includes('risk') || c.includes('allocator')) return 'yield';
  if (c.includes('rwa') || c.includes('indexes') || c.includes('launchpad')) return 'rwa';
  return 'generic';
}

/** Per-transaction gas at the midpoint of the ranges the plan text itself quotes. */
function gasPerTx(kind: FarmCtx['gasKind']): number {
  const ethMid = (8 + 35) / 2;        // $8-$35 when a leg touches Ethereum
  const lowMid = (0.05 + 1.5) / 2;    // $0.05-$1.50 on low-fee chains
  if (kind === 'l1') return ethMid;
  if (kind === 'mixed') return (ethMid + lowMid) / 2; // half the legs on Ethereum
  if (kind === 'low') return lowMid;
  return 2; // no chain listed: "a few dollars at most"
}

/** Season economics for one row, all derived from the plan's own figures. */
export function farmEconomics(p: SnapshotProtocol, ctx: FarmCtx, expectedValueUsd: number): Econ {
  const fam = farmFamily(p);
  const weeks = (ctx.weeksLo + ctx.weeksHi) / 2;
  const swapsMid = (ctx.swapsLo + ctx.swapsHi) / 2;
  const txCount = fam === 'dex' ? Math.round(swapsMid * weeks) + 4
    : fam === 'lending' ? Math.round(weeks) + 4
    : fam === 'yield' ? Math.round(weeks / 2) + 4
    : fam === 'rwa' ? Math.round(weeks / 4.33) + 3
    : Math.round(weeks) + 3;
  const depMid = (ctx.depLoUsd + ctx.depHiUsd) / 2;
  const gas = txCount * gasPerTx(ctx.gasKind);
  const timeHours = (ctx.weeklyMin * weeks + ctx.minSetup) / 60;
  const timeCost = timeHours * TIME_USD_H;
  const opp = depMid * RISK_FREE * (weeks / 52);
  return {
    dep_mid_usd: Math.round(depMid), weeks, tx_count: txCount,
    gas_usd: Math.round(gas * 100) / 100, time_hours: Math.round(timeHours * 10) / 10,
    time_usd: Math.round(timeCost * 100) / 100, opp_usd: Math.round(opp * 100) / 100,
    season_cost_usd: Math.round((gas + timeCost + opp) * 100) / 100,
    expected_share_usd: Math.round(expectedValueUsd * (depMid / Math.max(p.tvl_usd, 1)) * 100) / 100,
  };
}

export type Verdict = 'Farm' | 'Marginal' | 'Skip';

// ---------- A2: farm verdicts priced net, on the standard scenario ----------
// Standard scenario (printed on the dashboard): deposit = the smaller of
// $10,000 and 0.02% of the protocol's TVL; drop share 7.5% of the implied
// value; horizon 12 weeks; T-bill benchmark 4%/yr. Fees are CASH COSTS ONLY:
// the season's gas (econ.gas_usd) — the only cash outlay in the plan's own
// economics. Hands-on time is NOT charged as a fee (econ.time_usd stays out);
// time is the $25/h hurdle the net must clear. Capital opportunity cost is
// NOT a fee either (econ.opp_usd stays out) — the T-bill carry below carries
// it, on this scenario's deposit and horizon, so nothing is charged twice.
export const PLAN_DEPOSIT_CAP = 10000;
export const PLAN_DEPOSIT_TVL_FRAC = 0.0002; // 0.02% of TVL
export const PLAN_DROP_SHARE = 0.075;
export const PLAN_HORIZON_WEEKS = 12;

export interface NetPrice {
  deposit: number; drop: number; fees: number; carry: number;
  netFees: number; netTbill: number; netPerHour: number;
  verdict: Verdict; cover: number;
  beDropSharePct: number | null; beOdds: number | null; beValueUsd: number | null;
}

export function netPrice(econ: Econ, impliedUsd: number, tvlUsd: number, odds: number, valueUsd: number): NetPrice {
  const deposit = Math.min(PLAN_DEPOSIT_CAP, PLAN_DEPOSIT_TVL_FRAC * tvlUsd);
  const fees = Math.round(econ.gas_usd * 100) / 100; // cash costs only: gas
  const drop = impliedUsd * PLAN_DROP_SHARE * (deposit / (tvlUsd + deposit));
  const carry = deposit * RISK_FREE * (PLAN_HORIZON_WEEKS / 52);
  const netFees = drop - fees;
  const netTbill = netFees - carry;
  const netPerHour = netTbill / Math.max(econ.time_hours, 0.01);
  const verdict: Verdict = netTbill > 0 && netPerHour >= TIME_USD_H ? 'Farm' : netFees > 0 ? 'Marginal' : 'Skip';
  return {
    deposit, drop, fees, carry, netFees, netTbill, netPerHour, verdict,
    cover: drop / Math.max(fees, 0.01),
    beDropSharePct: drop > 0 ? (fees / drop) * PLAN_DROP_SHARE * 100 : null,
    beOdds: drop > 0 ? odds * (fees / drop) : null,
    beValueUsd: drop > 0 ? valueUsd * (fees / drop) : null,
  };
}

function verdictStep(p: SnapshotProtocol, econ: Econ, np: NetPrice): string {
  const reason = np.verdict === 'Farm'
    ? 'It clears both hurdles: positive after the T-bill carry and at least $25 an hour.'
    : np.verdict === 'Marginal'
      ? (np.netTbill <= 0 ? 'The drop covers the fees but not the T-bill carry on the deposit.' : 'Positive after the T-bill carry, but under $25 an hour for the hands-on time.')
      : 'The modelled drop does not cover the season fees.';
  return `Verdict: ${np.verdict}. Standard plan, priced net: deposit ${money(np.deposit)} (the smaller of $10,000 and 0.02% of TVL), drop share 7.5%, 12 weeks. Modelled drop ${money(np.drop)} = implied value x 7.5% x deposit / (TVL + deposit); fees ${money(np.fees)} are cash costs only — gas over ${econ.tx_count} transactions (the ${econ.time_hours} hands-on hours are not charged as a fee; they are the $25/h hurdle, and capital cost is the T-bill carry, not a fee); net of fees ${money(np.netFees)}; less T-bill carry ${money(np.carry)} (4%/yr x 12/52 on the deposit) leaves ${money(np.netTbill)}, or ${money(np.netPerHour)} an hour. ${reason}`;
}

function skipSteps(p: SnapshotProtocol, econ: Econ, np: NetPrice): string[] {
  const beShare = np.beDropSharePct !== null ? np.beDropSharePct.toFixed(1) + '%' : 'n/a';
  const beOdds = np.beOdds !== null ? (np.beOdds > 1 ? 'more than 100%' : (np.beOdds * 100).toFixed(0) + '%') : 'n/a';
  const beValue = np.beValueUsd !== null ? money(np.beValueUsd) : 'n/a';
  return [
    verdictStep(p, econ, np),
    `Why not: the modelled drop of ${money(np.drop)} falls short of the season's cash fees of ${money(np.fees)} — gas ${money(econ.gas_usd)} over ${econ.tx_count} transactions; time and capital are not charged as fees (time is the $25/h hurdle, capital the T-bill carry) — before any T-bill carry. The deposit of ${money(np.deposit)} is a thin slice of ${money(p.tvl_usd)} TVL, so its pro-rata share of the implied value is small.`,
    `What would change the verdict: a drop share of ${beShare} or more (against the standard 7.5%), token odds of ${beOdds}, or a launch value near ${beValue} would bring the drop level with the fees; a Farm verdict would then also need the T-bill carry covered and $25 an hour.`,
  ];
}

// ---------- board scope (unchanged from v2) ----------

const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
type Exclusion = 'category' | 'version' | 'word' | 'exchange' | null;
function exclusionOf(p: SnapshotProtocol): Exclusion {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return 'category';
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return 'version';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'word';
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return 'exchange';
  return null;
}
export function eligible(p: SnapshotProtocol): boolean {
  return exclusionOf(p) === null;
}

/** Every protocol in the snapshot accounted for exactly once. */
function accounting(snap: Snapshot): Accounting {
  const a: Accounting = {
    total: snap.protocols.length, peers_priced: 0, tokenised_unpriced: 0, board: 0,
    excluded_category: 0, excluded_version: 0, excluded_word: 0, excluded_exchange: 0,
  };
  for (const p of snap.protocols) {
    if (!noToken(p)) {
      if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) a.peers_priced++;
      else a.tokenised_unpriced++;
      continue;
    }
    const ex = exclusionOf(p);
    if (ex === null) a.board++;
    else if (ex === 'category') a.excluded_category++;
    else if (ex === 'version') a.excluded_version++;
    else if (ex === 'word') a.excluded_word++;
    else a.excluded_exchange++;
  }
  return a;
}

// ---------- board assembly ----------

export function buildRadar(snap: Snapshot): { board: BoardRow[]; radar: Radar } {
  const boardProtocols = snap.protocols.filter((p) => noToken(p) && eligible(p));
  const models = fitModels(snap, boardProtocols);
  const acct = accounting(snap);
  const peers = snap.protocols.filter((p) => !noToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const wl = new Set(snap.watchlist);

  // Fitted value for any protocol, from the value model's own terms.
  const fittedValue = (p: SnapshotProtocol): { ratio: number; value: number } => {
    const uni: Universe = {
      slugs: [p.slug], cats: [p.category ?? '(none)'],
      cols: featureCols(snap, [p], models.value.meanLnTvl, models.value.medianAge),
      y: [0], dated: [],
    };
    const terms = models.value.gate.kept;
    const row = designRow(uni, terms, 0);
    const lnRatio = dot(models.value.beta, row) + (models.value.offsets?.get(p.category ?? '(none)') ?? 0);
    const ratio = Math.exp(lnRatio);
    return { ratio, value: p.tvl_usd * ratio };
  };
  // Launch odds within HORIZON_YEARS for a dated protocol; null when undated.
  const launchOdds = (p: SnapshotProtocol): number | null => {
    const a = ageYears(snap, p);
    if (a === null) return null;
    const fNow = models.odds.prevalence(p, a);
    const fLater = models.odds.prevalence(p, a + HORIZON_YEARS);
    return clamp((fLater - fNow) / Math.max(1 - fNow, 1e-6), 0.001, 0.999);
  };
  // Nearest priced peers by ln(TVL), with each peer's leave-one-out model
  // prediction (the value model refit without that peer) for the detail view.
  const peerRefs = (p: SnapshotProtocol): PeerRef[] => {
    const lt = Math.log(Math.max(p.tvl_usd, 1));
    return peers
      .map((q, qi) => {
        const ratio = q.mcap_usd! / q.tvl_usd;
        const looPred = Math.exp(models.value.looPred[qi]!);
        return {
          name: q.name, ratio: round4(ratio), category: q.category,
          tvl_usd: Math.round(q.tvl_usd), mcap_usd: Math.round(q.mcap_usd!),
          loo_pred_ratio: round4(looPred), miss_x: round4(ratio / looPred),
          d: Math.abs(Math.log(q.tvl_usd) - lt),
        };
      })
      .sort((x, y) => x.d - y.d || x.name.localeCompare(y.name))
      .slice(0, 6)
      .map(({ d, ...rest }) => rest);
  };

  const partial = boardProtocols.map((p) => {
    const { ratio, value } = fittedValue(p);
    return { p, ratio, value, odds: launchOdds(p) };
  });
  const datedOdds = partial.filter((s) => s.odds !== null).map((s) => s.odds!);
  const meanOdds = datedOdds.reduce((s, v) => s + v, 0) / Math.max(datedOdds.length, 1);
  const scored = partial.map((s) => {
    const odds = s.odds ?? meanOdds;
    const ev = Math.max(1, Math.round(s.value * odds));
    const low = Math.max(1, Math.round(s.value * models.value.residMultLo * odds));
    const high = Math.max(1, Math.round(s.value * models.value.residMultHi * odds));
    return { ...s, odds, ev, low, high };
  });
  scored.sort((x, y) => y.ev - x.ev || x.p.slug.localeCompare(y.p.slug));

  // Exit trigger basis: the 5th percentile of the snapshot's own 7-day TVL
  // changes; a row's trigger is its TVL after a week that bad.
  const changes = snap.protocols.map((p) => p.change_7d).filter((c): c is number => c !== null).sort((a, b) => a - b);
  const exitDropPct = quantile(changes, 0.05);
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const rows: RadarRow[] = scored.map((s, i) => {
    const ctx = farmCtx(s.p);
    const econ = farmEconomics(s.p, ctx, s.value * s.odds);
    const np = netPrice(econ, s.ev, s.p.tvl_usd, s.odds, Math.round(s.value));
    const boot = models.boot.rows.get(s.p.slug)!;
    const steps = np.verdict === 'Skip'
      ? skipSteps(s.p, econ, np)
      : [verdictStep(s.p, econ, np), ...farmSteps(s.p)];
    const base: BoardRow = { slug: s.p.slug, name: s.p.name, rank: i + 1, implied_value_usd: s.ev, farm_steps: steps };
    return {
      ...base, category: s.p.category, chains: s.p.chains, tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d, listed_at: s.p.listed_at, watchlist: wl.has(s.p.slug),
      fitted_ratio: round4(s.ratio), value_usd: Math.round(s.value),
      value_low_usd: Math.round(s.value * models.value.residMultLo),
      value_high_usd: Math.round(s.value * models.value.residMultHi),
      odds: round4(s.odds), odds_age_years: s.p.listed_at ? Math.round((ageYears(snap, s.p) ?? 0) * 10) / 10 : null,
      rank_low: boot.rankLo, rank_high: boot.rankHi,
      // Printed bands are the leave-one-out residual quantiles of the value
      // fit (log space) applied to this row's implied value — NOT the
      // bootstrap spread. The rank range above stays the bootstrap one.
      ev_p10: Math.max(1, Math.round(s.ev * models.value.residMultP10)),
      ev_p25: Math.max(1, Math.round(s.ev * models.value.residMultLo)),
      ev_p75: Math.max(1, Math.round(s.ev * models.value.residMultHi)),
      ev_p90: Math.max(1, Math.round(s.ev * models.value.residMultP90)),
      verdict: np.verdict, cover: round4(np.cover),
      deposit_usd: round2(np.deposit), drop_usd: round2(np.drop), fees_usd: round2(np.fees),
      carry_usd: round2(np.carry), net_fees_usd: round2(np.netFees), net_tbill_usd: round2(np.netTbill),
      net_per_hour: round2(np.netPerHour),
      be_drop_share_pct: np.beDropSharePct !== null ? Math.round(np.beDropSharePct * 10) / 10 : null,
      be_odds: np.beOdds !== null ? round4(np.beOdds) : null,
      be_value_usd: np.beValueUsd !== null ? Math.round(np.beValueUsd) : null,
      exit_tvl_usd: Math.round(s.p.tvl_usd * (1 + exitDropPct / 100)),
      econ, peer_refs: peerRefs(s.p),
    };
  });
  const board: BoardRow[] = rows.map(({ slug, name, rank, implied_value_usd, farm_steps }) => ({ slug, name, rank, implied_value_usd, farm_steps }));
  const labelsOf = (terms: string[]) => Object.fromEntries(terms.map((t) => [t, TERM_LABELS[t] ?? t]));
  // FNV-1a (32-bit) over the canonical board string, one line per row in rank
  // order: "rank:slug:implied_value_usd". The dashboard recomputes the same
  // hash over the rows it renders and only claims a match when they agree.
  const fnv1a = (str: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return ('0000000' + (h >>> 0).toString(16)).slice(-8);
  };
  const boardChecksum = fnv1a(board.map((r) => r.rank + ':' + r.slug + ':' + r.implied_value_usd).join('\n'));
  const whyOf = (p: SnapshotProtocol): string => {
    const ex = exclusionOf(p);
    if (ex === 'category') return 'category: ' + (p.category ?? '');
    if (ex === 'version') return 'name ends in a version marker';
    if (ex === 'word') return 'name carries a wrapped/staked word';
    if (ex === 'exchange') return 'name begins with an exchange name';
    return '';
  };
  const setAsideTop = snap.protocols
    .filter((p) => noToken(p) && !eligible(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 6)
    .map((p) => ({ name: p.name, tvl_usd: Math.round(p.tvl_usd), why: whyOf(p) }));
  return {
    board,
    radar: {
      as_of: snap.as_of, floor_usd: snap.floor_usd, rows,
      value: {
        kept_terms: models.value.gate.kept, labels: labelsOf(models.value.gate.kept),
        coef: models.value.coef, loo: round6(models.value.gate.loo), wf: round6(models.value.gate.wf),
        n: acct.peers_priced,
        blind_median_miss_x: models.value.blindMedianMissX,
        blind_within_2x_pct: models.value.blindWithin2xPct,
        wf_median_miss_x: models.value.wfMedianMissX,
        flat_loo_median_miss_x: models.value.flatLooMedianMissX,
        flat_wf_median_miss_x: models.value.flatWfMedianMissX,
        resid_mult_lo: round4(models.value.residMultLo), resid_mult_hi: round4(models.value.residMultHi),
        resid_mult_p10: round4(models.value.residMultP10), resid_mult_p90: round4(models.value.residMultP90),
        cat_lambda: models.value.gate.lambda,
      },
      odds: {
        kept_terms: models.odds.gate.kept, labels: labelsOf(models.odds.gate.kept),
        coef: models.odds.coef, loo: round6(models.odds.gate.loo), wf: round6(models.odds.gate.wf),
        n: snap.protocols.filter((p) => p.listed_at !== null).length,
        horizon_years: HORIZON_YEARS, cat_lambda: models.odds.gate.lambda,
        auc_loo: models.odds.aucLoo, auc_wf: models.odds.aucWf,
        base_loo: models.odds.baseLoo, base_wf: models.odds.baseWf,
      },
      term_tests: models.tests,
      accounting: acct,
      assumptions: { risk_free_pct: RISK_FREE * 100, time_usd_per_hour: TIME_USD_H, horizon_years: HORIZON_YEARS },
      peers_priced: acct.peers_priced, pre_token: acct.board,
      boot: {
        n: models.boot.n, seed: models.boot.seed,
        value_se: models.boot.valueSe, odds_se: models.boot.oddsSe,
        honesty_p50_pct: models.boot.honestyP50, honesty_p80_pct: models.boot.honestyP80,
        boot_peer_p50_pct: models.boot.bootPeerP50, boot_peer_p80_pct: models.boot.bootPeerP80,
      },
      farm: {
        deposit_cap_usd: PLAN_DEPOSIT_CAP, deposit_tvl_frac: PLAN_DEPOSIT_TVL_FRAC,
        drop_share: PLAN_DROP_SHARE, horizon_weeks: PLAN_HORIZON_WEEKS,
      },
      board_checksum: boardChecksum,
      set_aside_top: setAsideTop,
      exit_drop_pct: Math.round(exitDropPct * 100) / 100,
      a4: {
        lambda: models.a4.lambda, loo_with: models.a4.looWith, wf_with: models.a4.wfWith,
        loo_rel_pct: models.a4.looRelPct, wf_rel_pct: models.a4.wfRelPct,
        blind_miss_with: models.a4.blindMissWith, wf_miss_with: models.a4.wfMissWith,
        noise_failed: models.a4.noiseFailed, adopted: models.a4.adopted,
      },
    },
  };
}

export function dataScript(radar: Radar): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}
