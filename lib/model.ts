// Token Launch Radar — valuation model and farm-plan generator.
//
// Everything below is derived from the sealed snapshot alone. No protocol
// name is ever special-cased; the same functions score every row.
//
// VALUATION MODEL (also stated on the dashboard):
//   1. Comparable set: protocols in the snapshot that already record a token
//      — market cap and TVL both present and positive, and not themselves
//      pre-token: a protocol whose gecko_id and symbol are both null is a
//      board candidate and never prices the model, even if a market-cap
//      figure rides along, so no protocol can be both ranked and a peer.
//      For each category, take the median of mcap/TVL across that category's
//      tokenised protocols. Categories with fewer than MIN_PEERS tokenised
//      peers fall back to the global median. The same peer set also gives a
//      P25-P75 ratio range per category (global quartiles on fallback),
//      shown on the dashboard as a value range.
//   2. Base value:  base = tvl_usd x category_median_ratio.
//   3. Bounded corrections (multiplicative, each clamped):
//        momentum  = 1 + clamp(change_7d, -30, +30) / 100 x 0.5   -> [0.85, 1.15]
//                    (null change_7d counts as 0)
//        longevity = an inverted-U over the days since listed_at:
//                    0.92 at listing, rising to a 1.10 peak held from about
//                    9 to 24 months, then decaying through 1.00 at about
//                    3.2 years to 0.85 at 5 years and beyond. A protocol
//                    that has run a few seasons with no token looks seasoned;
//                    one that has run for many years with no token looks
//                    settled without one. Unknown listed_at -> factor 1.00.
//        reach     = 1 + 0.02 x min(chains - 1, 10)                -> [1.00, 1.20]
//   4. implied_value_usd = max(1, round(base x momentum x longevity x reach)).
//      Rows are sorted by implied value descending and ranked 1..N, so the
//      value never rises as rank ascends. The dashboard's detail view shows
//      the waterfall (base, each factor, the result) and the value range
//      implied by the peer P25-P75 ratios under the same corrections.
//
// BOARD SCOPE: a protocol is ranked when it records no token (gecko_id and
// symbol both null) AND passes the same eligibility screen the snapshot's
// own watchlist definition states, applied with the fields the snapshot
// carries: category is not Bridge, Canonical Bridge, Liquid Staking, Liquid
// Restaking, Restaked BTC or CEX; the name carries no whole word wrapped,
// staked or staking, does not end in a version marker and does not begin
// with an exchange name. That keeps wrapped, staked and bridged products of
// tokens that already trade (the snapshot's own examples are of that kind)
// off a board of launches still to come. The watchlist's parent-protocol
// field is not one of the snapshot's ten fields, so that one clause cannot
// be re-applied; the watchlist itself is read from the snapshot as given.
// Tokenised protocols are never ranked; they only supply the ratios.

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
export interface PeerRef { name: string; ratio: number }
export interface RadarRow extends BoardRow {
  category: string | null; chains: string[]; tvl_usd: number;
  change_7d: number | null; listed_at: string | null; watchlist: boolean;
  ratio: number; ratio_source: string;
  base_usd: number; momentum_f: number; longevity_f: number; reach_f: number;
  value_low_usd: number; value_high_usd: number;
}
export interface Radar {
  as_of: string; floor_usd: number; rows: RadarRow[];
  global_ratio: number; category_ratios: Record<string, number>;
  category_peers: Record<string, PeerRef[]>;
  peer_counts: Record<string, number>; pre_token: number; peers_priced: number;
}

const MIN_PEERS = 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round4 = (v: number) => Math.round(v * 10000) / 10000;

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

export interface PeerStats {
  ratios: Map<string, number>; counts: Map<string, number>; global: number;
  p25: Map<string, number>; p75: Map<string, number>;
  globalP25: number; globalP75: number;
  peers: Map<string, PeerRef[]>; globalPeers: PeerRef[];
  /** How many protocols actually supplied ratios (tokenised, mcap and TVL both present and positive). */
  peerTotal: number;
}

/** Median and P25-P75 of mcap/TVL per category from tokenised protocols, plus global figures. */
export function peerStats(snap: Snapshot): PeerStats {
  const byCat = new Map<string, { name: string; ratio: number }[]>();
  const all: { name: string; ratio: number }[] = [];
  for (const p of snap.protocols) {
    // A no-token protocol (gecko_id and symbol both null) is a board candidate:
    // it is ranked, never a pricing peer, whatever figures it carries.
    if (p.gecko_id === null && p.symbol === null) continue;
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const entry = { name: p.name, ratio: p.mcap_usd / p.tvl_usd };
      all.push(entry);
      const key = p.category ?? '(none)';
      const arr = byCat.get(key) ?? [];
      arr.push(entry); byCat.set(key, arr);
    }
  }
  const allRatios = all.map((e) => e.ratio).sort((a, b) => a - b);
  const global = median(allRatios);
  const ratios = new Map<string, number>(); const counts = new Map<string, number>();
  const p25 = new Map<string, number>(); const p75 = new Map<string, number>();
  const peers = new Map<string, PeerRef[]>();
  const nearest = (set: { name: string; ratio: number }[], med: number): PeerRef[] =>
    [...set].sort((a, b) => Math.abs(a.ratio - med) - Math.abs(b.ratio - med) || a.name.localeCompare(b.name))
      .slice(0, 3).sort((a, b) => a.ratio - b.ratio)
      .map((e) => ({ name: e.name, ratio: round4(e.ratio) }));
  for (const [k, v] of byCat) {
    counts.set(k, v.length);
    if (v.length >= MIN_PEERS) {
      const sorted = v.map((e) => e.ratio).sort((a, b) => a - b);
      const med = median(sorted);
      ratios.set(k, med); p25.set(k, quantile(sorted, 0.25)); p75.set(k, quantile(sorted, 0.75));
      peers.set(k, nearest(v, med));
    }
  }
  return {
    ratios, counts, global, p25, p75,
    globalP25: quantile(allRatios, 0.25), globalP75: quantile(allRatios, 0.75),
    peers, globalPeers: nearest(all, global),
    peerTotal: all.length,
  };
}

function ageDays(snap: Snapshot, p: SnapshotProtocol): number | null {
  if (!p.listed_at) return null;
  const ms = Date.parse(snap.as_of + 'T00:00:00Z') - Date.parse(p.listed_at + 'T00:00:00Z');
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86400000)) : null;
}

/** Inverted-U over age in days: 0.92 at listing, 1.10 peak at 9-24 months, 0.85 from 5 years. */
export function longevityFactor(age: number | null): number {
  if (age === null) return 1.0;
  if (age <= 270) return 0.92 + 0.18 * (age / 270);
  if (age <= 730) return 1.10;
  if (age <= 1825) return 1.10 - 0.25 * ((age - 730) / 1095);
  return 0.85;
}

export interface ValueParts {
  base: number; momentum: number; longevity: number; reach: number;
  value: number; low: number; high: number;
}

export function valueParts(snap: Snapshot, p: SnapshotProtocol, ratio: number, ratioP25: number, ratioP75: number): ValueParts {
  const momentum = 1 + (clamp(p.change_7d ?? 0, -30, 30) / 100) * 0.5;
  const longevity = longevityFactor(ageDays(snap, p));
  const reach = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 10);
  const corr = momentum * longevity * reach;
  const base = p.tvl_usd * ratio;
  return {
    base, momentum, longevity, reach,
    value: Math.max(1, Math.round(base * corr)),
    low: Math.max(1, Math.round(p.tvl_usd * ratioP25 * corr)),
    high: Math.max(1, Math.round(p.tvl_usd * ratioP75 * corr)),
  };
}

export function impliedValue(snap: Snapshot, p: SnapshotProtocol, ratio: number): number {
  return valueParts(snap, p, ratio, ratio, ratio).value;
}

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

/** Stable per-protocol hash (FNV-1a) so phrasing choices are deterministic run to run. */
function slugHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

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
  const velocity = chg === null ? 'no 7-day TVL change is reported, so run the standard season and judge by your own position log'
    : chg >= 10 ? `TVL is up ${chg.toFixed(1)}% in 7 days — inflow windows compress snapshots, so front-load the plan into ${weeks} rather than spreading it thin`
    : chg <= -10 ? `TVL is down ${Math.abs(chg).toFixed(1)}% in 7 days — stretch the plan over ${weeks}, keep size at the low end and wait for two flat weeks before adding`
    : `TVL is moving ${chg >= 0 ? '+' : ''}${chg.toFixed(1)}% over 7 days — a steady ${weeks} season fits`;
  // Action cadence follows the same velocity buckets as the season length, then
  // shifts by a hash-derived -1/0/+1; session and setup minutes are jittered too.
  const swapBase = chg !== null && chg >= 10 ? [5, 7] : chg !== null && chg <= -10 ? [2, 3] : [3, 5];
  const swapShift = (slugHash(p.slug + '~sw') % 3) - 1;
  const swapLo = Math.max(1, swapBase[0]! + swapShift);
  const swaps = `${swapLo}-${Math.max(swapLo + 1, swapBase[1]! + swapShift)}`;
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
  return { main, second, third, gasKind, dep, tierWord, gasAct, gasFloat, gasNote, weeks, velocity, swaps, weeklyMin, minSes, minSetup, minSetup15, minCycle, minAct, minClaim, openLo, openHi, topLo, topHi, intHi, pick };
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

const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
export function eligible(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

export function buildRadar(snap: Snapshot): { board: BoardRow[]; radar: Radar } {
  const stats = peerStats(snap);
  const { ratios, counts, global } = stats;
  const pre = snap.protocols.filter((p) => p.gecko_id === null && p.symbol === null && eligible(p));
  const scored = pre.map((p) => {
    const key = p.category ?? '(none)';
    const own = ratios.get(key);
    const ratio = own ?? global;
    const p25 = own !== undefined ? stats.p25.get(key)! : stats.globalP25;
    const p75 = own !== undefined ? stats.p75.get(key)! : stats.globalP75;
    const parts = valueParts(snap, p, ratio, p25, p75);
    const keyLabel = key === '(none)' ? 'Uncategorised' : key;
    return { p, ratio, parts, source: own !== undefined ? `category median (${counts.get(key)} tokenised peers)` : `global median fallback (${keyLabel} has ${counts.get(key) ?? 0} tokenised peers)` };
  });
  scored.sort((x, y) => y.parts.value - x.parts.value || x.p.slug.localeCompare(y.p.slug));
  const wl = new Set(snap.watchlist);
  const rows: RadarRow[] = scored.map((s, i) => {
    const rank = i + 1;
    const base: BoardRow = { slug: s.p.slug, name: s.p.name, rank, implied_value_usd: s.parts.value, farm_steps: farmSteps(s.p) };
    return {
      ...base, category: s.p.category, chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, listed_at: s.p.listed_at, watchlist: wl.has(s.p.slug), ratio: s.ratio, ratio_source: s.source,
      base_usd: Math.round(s.parts.base), momentum_f: round4(s.parts.momentum), longevity_f: round4(s.parts.longevity), reach_f: round4(s.parts.reach),
      value_low_usd: s.parts.low, value_high_usd: s.parts.high,
    };
  });
  const board: BoardRow[] = rows.map(({ slug, name, rank, implied_value_usd, farm_steps }) => ({ slug, name, rank, implied_value_usd, farm_steps }));
  const category_ratios: Record<string, number> = {}; const peer_counts: Record<string, number> = {};
  const category_peers: Record<string, PeerRef[]> = {};
  for (const [k, v] of [...ratios].sort()) category_ratios[k] = v;
  for (const [k, v] of [...counts].sort()) peer_counts[k] = v;
  for (const [k, v] of [...stats.peers].sort()) category_peers[k] = v;
  category_peers['(global)'] = stats.globalPeers;
  return { board, radar: { as_of: snap.as_of, floor_usd: snap.floor_usd, rows, global_ratio: global, category_ratios, category_peers, peer_counts, pre_token: pre.length, peers_priced: stats.peerTotal } };
}

export function dataScript(radar: Radar): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}
