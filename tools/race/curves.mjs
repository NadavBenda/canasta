// Bad throws caught vs thinking time, and ROC, for several elimination bounds. Truth from deals the strategy never sees.
import fs from 'node:fs';
const [, , only, ...files] = process.argv, P = [];
for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) { const p = JSON.parse(l); p.xs = p.xs.filter(r => r.every(x => x != null)); if (p.xs.length >= 1800 && p.cands.length >= 3) P.push(p); }
let seed = 2024; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const POOL = 1000, M0 = 30, EVERY = 5;
// width of the bound on the mean paired difference after n deals (s = sample sd, R = observed range)
const BOUNDS = {
  none: null,
  'z=1': (s, n) => 1 * s / Math.sqrt(n), 'z=1.5': (s, n) => 1.5 * s / Math.sqrt(n), 'z=2': (s, n) => 2 * s / Math.sqrt(n), 'z=3': (s, n) => 3 * s / Math.sqrt(n),
  'Bernstein δ=0.1': (s, n, R) => Math.sqrt(2 * s * s * Math.log(3 / 0.1) / n) + 3 * R * Math.log(3 / 0.1) / n,
  'Hoeffding δ=0.1': (s, n, R) => R * Math.sqrt(Math.log(2 / 0.1) / (2 * n)),
};
function run(pool, n, B, bound) {
  let alive = [...Array(n).keys()], cost = 0; const rows = [];
  for (const r of pool) {
    if (cost + alive.length > B) break;
    const row = Array(n); for (const i of alive) row[i] = r[i]; rows.push(row); cost += alive.length;
    if (bound && rows.length >= M0 && rows.length % EVERY === 0 && alive.length > 2) {
      const k = rows.length, mean = i => rows.reduce((s, x) => s + x[i], 0) / k, L = alive.reduce((b, i) => (mean(i) > mean(b) ? i : b), alive[0]);
      const keep = alive.filter(i => { if (i === L) return true; let t = 0, q = 0, lo = Infinity, hi = -Infinity; for (const x of rows) { const d = x[i] - x[L]; t += d; q += d * d; lo = Math.min(lo, d); hi = Math.max(hi, d); } const m = t / k, s = Math.sqrt(Math.max(1, q / k - m * m)); return m + bound(s, k, hi - lo) >= 0; });
      alive = keep.length >= 2 ? keep : alive;
    }
  }
  return rows;
}
function verdict(rows, full, p) { // backfill p, choose the best on even deals among complete moves, measure on odd deals
  const k = rows.length, R = rows.map((r, t) => { const x = r.slice(); if (x[p] === undefined) x[p] = full[t][p]; return x; });
  const n = full[0].length, cands = [...Array(n).keys()].filter(i => R.every(r => r[i] !== undefined));
  const st = (i, j, par) => { let s = 0, q = 0, c = 0; for (let t = 0; t < k; t++) { if (par >= 0 && (t & 1) !== par) continue; const d = R[t][i] - R[t][j]; s += d; q += d * d; c++; } const m = s / c; return { m, se: Math.sqrt(Math.max(1, q / c - m * m) / c) }; };
  let best = p; for (const i of cands) if (i !== p && st(i, best, 0).m > 0) best = i;
  if (best === p) return { gain: 0, se: 1 };
  const d = st(best, p, 1); return { gain: d.m, se: d.se };
}
const BUD = [300, 600, 1000, 1600, 2500, 3300, 5000, 7500, 10000];
const out = { budgets: BUD, recall: {}, falseRate: {}, roc: {} };
for (const [name, bound] of Object.entries(BOUNDS).filter(([k]) => k === only)) {
  out.recall[name] = []; out.falseRate[name] = [];
  for (const B of BUD) {
    const recs = [];
    for (const p of P) for (let rep = 0; rep < 3; rep++) {
      const rows = shuffle(p.xs.slice()), pool = rows.slice(0, POOL), truth = rows.slice(POOL), n = p.cands.length;
      const mu = [...Array(n).keys()].map(i => truth.reduce((s, r) => s + r[i], 0) / truth.length), top = Math.max(...mu);
      const used = run(pool, n, B, bound);
      for (let q = 0; q < n; q++) { const v = verdict(used, pool, q); recs.push({ gap: top - mu[q], gain: v.gain, z: v.gain / v.se }); }
    }
    const bad = recs.filter(r => r.gap >= 150), good = recs.filter(r => r.gap < 40), speak = r => r.gain >= 80 && r.z > 2;
    out.recall[name].push(bad.filter(speak).length / bad.length); out.falseRate[name].push(good.filter(speak).length / good.length);
    if (B === 3300) out.roc[name] = [0, .25, .5, .75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6].map(zc => ({ zc, tpr: bad.filter(r => r.gain > 0 && r.z > zc).length / bad.length, fpr: good.filter(r => r.gain > 0 && r.z > zc).length / good.length }));
    process.stderr.write(`${name} B=${B} recall ${(100 * out.recall[name].at(-1)).toFixed(1)}% false ${(100 * out.falseRate[name].at(-1)).toFixed(1)}%\n`);
  }
}
out.positions = P.length;
fs.writeFileSync(`/tmp/exp/curves-${only.replace(/[^a-z0-9.]/gi, '_')}.json`, JSON.stringify(out));
