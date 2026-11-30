// Token Launch Radar — entry program (Node 22, standard library only).
// Reads the sealed snapshot, scores every protocol that records no token with
// lib/model.ts, writes /output/board.json and /output/data.js, copies
// dashboard/ and screenshots/ into /output, then writes /output/dossier.json
// with buildDossier from vendor/makefun-board.ts.
// Local check: mkdir -p /tmp/io/input /tmp/io/output, copy snapshot.json into
// /tmp/io/input, then MAKEFUN_OUTPUT_DIR=/tmp/io/output node main.ts --input /tmp/io/input/snapshot.json
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf('--' + name);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith('--' + name + '='));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) { process.stderr.write('radar: no snapshot at ' + inputFile + '\n'); process.exit(2); }
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
// Self-check before writing anything.
const slugs = new Set(snapshot.protocols.map((p) => p.slug));
for (const w of snapshot.watchlist) {
  if (!board.some((r) => r.slug === w)) { process.stderr.write('radar: watchlist slug missing from board: ' + w + '\n'); process.exit(1); }
}
board.forEach((r, i) => {
  if (r.rank !== i + 1 || !slugs.has(r.slug)) { process.stderr.write('radar: rank/slug fault at row ' + i + '\n'); process.exit(1); }
  if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) { process.stderr.write('radar: values rise at rank ' + r.rank + '\n'); process.exit(1); }
  if (r.farm_steps.length < 3 || r.farm_steps.length > 12 || r.farm_steps.some((s) => s.trim().length < 20 || s.trim().length > 600)) {
    process.stderr.write('radar: farm_steps fault at ' + r.slug + '\n'); process.exit(1);
  }
});
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), JSON.stringify({ rows: board }) + '\n');
writeFileSync(join(out, 'data.js'), dataScript(radar));
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const done: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const p = join(from, name);
    if (!statSync(p).isFile()) continue;
    copyFileSync(p, join(to, name)); done.push(name);
  }
  return done;
}
copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
// Screenshots ship in the repository as base64 text (screenshots/<name>.b64)
// so the whole entry travels as plain text; decode them back to images here.
// A plain image file beside its .b64 twin is copied as-is.
function copyShots(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const done: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const p = join(from, name);
    if (!statSync(p).isFile()) continue;
    if (name.endsWith('.b64')) {
      const real = name.slice(0, -4);
      writeFileSync(join(to, real), Buffer.from(readFileSync(p, 'utf8'), 'base64'));
      done.push(real);
    } else {
      copyFileSync(p, join(to, name)); done.push(name);
    }
  }
  return done;
}
const shots = copyShots(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) { process.stderr.write('radar: need 3 screenshots, found ' + shots.length + '\n'); process.exit(1); }
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } }));
process.stdout.write(`radar: ${board.length} rows, watchlist ${snapshot.watchlist.length}/${snapshot.watchlist.length} covered, wrote board.json, data.js, dashboard/, screenshots/ (${shots.length}), dossier.json\n`);
