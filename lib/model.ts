// Token Launch Radar — valuation model and farm-plan generator.
//
// Everything below is derived from the sealed snapshot alone. No protocol
// name is ever special-cased; the same functions score every row.
//
// VALUATION MODEL (also stated on the dashboard):
//   1. Comparable set: protocols in the snapshot that already record a token
//      (mcap_usd present). For each category, take the median of mcap/TVL
//      across that category's tokenised protocols. Categories with fewer
//      than MIN_PEERS tokenised peers fall back to the global median.
//   2. Base value:  base = tvl_usd x category_median_ratio.
//   3. Bounded corrections (multiplicative, each clamped):
//        momentum  = 1 + clamp(change_7d, -30, +30) / 100 x 0.5   -> [0.85, 1.15]
//                    (null change_7d counts as 0)
//        longevity = 0.90 + 0.20 x min(age_days, 1825) / 1825     -> [0.90, 1.10]
//                    (age = as_of - listed_at; unknown listed_at -> factor 1.00)
//        reach     = 1 + 0.02 x min(chains - 1, 10)                -> [1.00, 1.20]
//   4. implied_value_usd = max(1, round(base x momentum x longevity x reach)).
//      Rows are sorted by implied value descending and ranked 1..N, so the
//      value never rises as rank ascends.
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
export interface RadarRow extends BoardRow {
  category: string | null; chains: string[]; tvl_usd: number;
  change_7d: number | null; listed_at: string | null; watchlist: boolean;
  ratio: number; ratio_source: string;
}
export interface Radar {
  as_of: string; floor_usd: number; rows: RadarRow[];
  global_ratio: number; category_ratios: Record<string, number>;
  peer_counts: Record<string, number>; pre_token: number; tokenised: number;
}

const MIN_PEERS = 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist missing');
  }
  return raw;
}

/** Median mcap/TVL per category from tokenised protocols, plus the global median. */
export function categoryRatios(snap: Snapshot): { ratios: Map<string, number>; counts: Map<string, number>; global: number } {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snap.protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const r = p.mcap_usd / p.tvl_usd;
      all.push(r);
      const key = p.category ?? '(none)';
      const arr = byCat.get(key) ?? [];
      arr.push(r); byCat.set(key, arr);
    }
  }
  const global = median(all);
  const ratios = new Map<string, number>(); const counts = new Map<string, number>();
  for (const [k, v] of byCat) { counts.set(k, v.length); if (v.length >= MIN_PEERS) ratios.set(k, median(v)); }
  return { ratios, counts, global };
}

function ageDays(snap: Snapshot, p: SnapshotProtocol): number | null {
  if (!p.listed_at) return null;
  const ms = Date.parse(snap.as_of + 'T00:00:00Z') - Date.parse(p.listed_at + 'T00:00:00Z');
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86400000)) : null;
}

export function impliedValue(snap: Snapshot, p: SnapshotProtocol, ratio: number): number {
  const momentum = 1 + (clamp(p.change_7d ?? 0, -30, 30) / 100) * 0.5;
  const age = ageDays(snap, p);
  const longevity = age === null ? 1.0 : 0.9 + 0.2 * (Math.min(age, 1825) / 1825);
  const reach = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 10);
  return Math.max(1, Math.round(p.tvl_usd * ratio * momentum * longevity * reach));
}

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

/** Category playbooks: concrete actions with cost and time, templated per protocol. */
function playbook(p: SnapshotProtocol): [string, string, string, string] {
  const c = (p.category ?? '').toLowerCase();
  const main = p.chains[0] ?? 'Ethereum';
  if (c.includes('dex') || c.includes('derivatives') || c.includes('perps')) return [
    `Swap on ${p.name} on ${main}: run 3-5 real trades a week (about $200-$1,000 each) so volume and fee history build naturally; each swap costs roughly $0.10-$5 in gas and fees, about 5 minutes per session.`,
    `Provide liquidity on ${p.name}: park $500-$2,000 in its busiest pool on ${main} for at least 8-12 weeks; expect impermanent-loss risk plus about $1-$10 to enter and exit, 20 minutes to set up.`,
    `Repeat weekly, not in bursts: keep a steady cadence of trades and LP top-ups for 6-10 weeks; total time about 30 minutes a week, gas budget roughly $20-$60 a month on ${main}.`];
  if (c.includes('lending') || c.includes('cdp') || c.includes('money')) return [
    `Supply assets on ${p.name} via ${main}: deposit $500-$2,500 of a major stablecoin or ETH and leave it supplied for 8-12 weeks; deposit and withdrawal gas is about $1-$15 total, 15 minutes to set up.`,
    `Borrow small and repay on ${p.name}: take a loan at under 40% of your collateral limit, hold it 2-4 weeks, then repay in full; interest cost is roughly $5-$40 and the full cycle takes about 30 minutes.`,
    `Rotate one action a week on ${p.name} (supply, borrow, repay, withdraw a slice) for 6-10 weeks so the address shows a full lending lifecycle; about 10 minutes and under $5 gas per action on ${main}.`];
  if (c.includes('bridge') || c.includes('cross')) return [
    `Bridge with ${p.name}: move $200-$1,000 from ${main} to one of its destination chains and back, twice a month for 2-3 months; each hop costs about $1-$12 in fees and takes 5-30 minutes to settle.`,
    `Use more than one route on ${p.name}: cover at least 3 different source-destination pairs across its ${p.chains.length} supported chains over 6-8 weeks; budget roughly $30-$80 in total bridge and gas fees.`,
    `Keep bridged funds active: after each hop on ${p.name}, make one small swap or deposit on the destination chain before bridging back; about 10 extra minutes per trip and under $5 in destination gas.`];
  if (c.includes('yield') || c.includes('staking') || c.includes('restaking') || c.includes('risk') || c.includes('allocator')) return [
    `Deposit into a live ${p.name} vault or strategy on ${main}: start with $300-$1,500, stay in for at least 10-12 weeks, and screenshot your position weekly; entry and exit gas is about $2-$20, setup takes 20 minutes.`,
    `Split across two ${p.name} strategies: put roughly 60% in its lowest-risk option and 40% in a higher-yield one for 8+ weeks so your history spans products; rebalancing costs about $5-$25 in gas per move.`,
    `Claim and re-deposit rewards on ${p.name} every 2 weeks for 2-3 months instead of letting them idle; each claim is about 5 minutes and $0.50-$5 in gas on ${main}.`];
  if (c.includes('cex') || c.includes('exchange')) return [
    `Trade spot on ${p.name}: complete its account verification (about 20-30 minutes, no fee), then run 2-3 modest trades a week ($100-$500 each) for 6-8 weeks; trading fees run about 0.1%-0.5% per trade.`,
    `Hold a working balance on ${p.name}: keep $200-$1,000 on the exchange for 8+ weeks and use its earn or staking product if offered; deposits are usually free, withdrawals cost roughly $1-$15.`,
    `Try one advanced product on ${p.name} (margin, futures or its card/earn feature) with under $100 at risk, once a month for 3 months; each trial takes about 30 minutes including reading its fee page first.`];
  if (c.includes('rwa') || c.includes('indexes') || c.includes('launchpad')) return [
    `Onboard with ${p.name} on ${main}: finish any KYC or allowlist step it requires (about 15-30 minutes, normally free), then make a first allocation of $250-$1,000 and hold it 10+ weeks.`,
    `Add monthly on ${p.name}: top up $100-$300 a month for 3 months so the account shows recurring, long-term use rather than one drive-by deposit; each top-up takes about 10 minutes plus $1-$10 gas.`,
    `Use its secondary feature (redemption, secondary trade or report download) once on ${p.name} before month 3, so your history covers the full product loop; about 15 minutes, fees typically under $10.`];
  return [
    `Use the core product of ${p.name} on ${main}: make a first real transaction of $200-$1,000, then repeat a similar action weekly for 6-10 weeks; each action costs roughly $0.50-$10 in gas and takes about 10 minutes.`,
    `Hold a position in ${p.name} for at least 8-12 weeks: keep $300-$1,500 committed rather than dipping in and out in one day; entry plus exit costs about $2-$20 total on ${main}.`,
    `Cover a second feature of ${p.name} (a different pool, market or chain among its ${p.chains.length} chains) once a month for 3 months; budget about $10-$30 in extra gas and 20 minutes per session.`];
}

export function farmSteps(p: SnapshotProtocol, rank: number): string[] {
  const main = p.chains[0] ?? 'Ethereum';
  const extra = p.chains.length > 1 ? ` It also runs on ${p.chains.slice(1, 3).join(' and ')} — one action there counts as separate coverage.` : '';
  const size = p.tvl_usd >= 1e9 ? 'large-cap' : p.tvl_usd >= 1e8 ? 'mid-cap' : 'early';
  const [a, b, cstep] = playbook(p);
  return [
    `Open ${p.name} on ${main} and connect a wallet you control; verify the contract address from the protocol's own site before signing anything. Setup is free apart from about $1-$5 of gas and takes 10-15 minutes.`,
    a, b, cstep,
    `Stay consistent for one full quarter on ${p.name} (${size}, ${money(p.tvl_usd)} TVL): one or two genuine actions a week beats a single busy day, and a realistic all-in budget is $50-$250 of gas and fees over 10-12 weeks.${extra}`,
    `Track ${p.name} weekly: log your position, points or share balance in a spreadsheet every Sunday (5 minutes, free), and stop adding funds if TVL falls more than 25% in a week — currently ${p.change_7d === null ? 'no 7-day change is reported' : (p.change_7d >= 0 ? '+' : '') + p.change_7d.toFixed(1) + '% over 7 days'}.`,
  ];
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
  const { ratios, counts, global } = categoryRatios(snap);
  const pre = snap.protocols.filter((p) => p.gecko_id === null && p.symbol === null && eligible(p));
  const scored = pre.map((p) => {
    const key = p.category ?? '(none)';
    const own = ratios.get(key);
    const ratio = own ?? global;
    return { p, ratio, source: own !== undefined ? `category median (${counts.get(key)} tokenised peers)` : `global median fallback (${key} has ${counts.get(key) ?? 0} tokenised peers)` };
  });
  scored.sort((x, y) => impliedValue(snap, y.p, y.ratio) - impliedValue(snap, x.p, x.ratio) || x.p.slug.localeCompare(y.p.slug));
  const wl = new Set(snap.watchlist);
  const rows: RadarRow[] = scored.map((s, i) => {
    const rank = i + 1;
    const base: BoardRow = { slug: s.p.slug, name: s.p.name, rank, implied_value_usd: impliedValue(snap, s.p, s.ratio), farm_steps: farmSteps(s.p, rank) };
    return { ...base, category: s.p.category, chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, listed_at: s.p.listed_at, watchlist: wl.has(s.p.slug), ratio: s.ratio, ratio_source: s.source };
  });
  const board: BoardRow[] = rows.map(({ slug, name, rank, implied_value_usd, farm_steps }) => ({ slug, name, rank, implied_value_usd, farm_steps }));
  const category_ratios: Record<string, number> = {}; const peer_counts: Record<string, number> = {};
  for (const [k, v] of [...ratios].sort()) category_ratios[k] = v;
  for (const [k, v] of [...counts].sort()) peer_counts[k] = v;
  return { board, radar: { as_of: snap.as_of, floor_usd: snap.floor_usd, rows, global_ratio: global, category_ratios, peer_counts, pre_token: pre.length, tokenised: snap.protocols.length - pre.length } };
}

export function dataScript(radar: Radar): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}
