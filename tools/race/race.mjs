// Offline: replay sampling strategies on stored results (deal x move). Truth comes from deals the strategy never sees.
import fs from 'node:fs';
const P = []; for (const f of fs.readdirSync('/tmp/exp').filter(f => /^data\d\.jsonl$/.test(f))) for (const l of fs.readFileSync('/tmp/exp/' + f, 'utf8').split('\n')) if (l.trim()) { const p = JSON.parse(l); p.xs = p.xs.filter(r => r.every(x => x != null)); if (p.xs.length >= 600 && p.cands.length >= 3) P.push(p); }
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const POOL = 400; // deals a strategy may use; the rest are the truth
const LEVEL = { min: 80, z: 2 }; // the coach's "normal" level
function stat(rows, i, j, par = -1) { let s = 0, q = 0, c = 0; rows.forEach((r, t) => { if (par >= 0 && (t & 1) !== par) return; const d = r[i] - r[j]; s += d; q += d * d; c++; }); const m = s / c; return { m, se: Math.sqrt(Math.max(1, q / c - m * m) / c), c }; }
// strategy: returns { rows: deals used (each row has values only for evaluated moves, others undefined), cost }
function uniform(pool, n, budget) { const k = Math.min(pool.length, Math.floor(budget / n)); return { rows: pool.slice(0, k).map(r => r.slice()), cost: k * n }; }
function race(pool, n, budget, z, m0, every = 5) {
  let alive = [...Array(n).keys()], cost = 0; const rows = [];
  for (const r of pool) {
    if (cost + alive.length > budget) break;
    const row = Array(n); for (const i of alive) row[i] = r[i]; rows.push(row); cost += alive.length;
    if (rows.length >= m0 && rows.length % every === 0 && alive.length > 1) {
      const mean = i => rows.reduce((s, x) => s + x[i], 0) / rows.length, L = alive.reduce((b, i) => (mean(i) > mean(b) ? i : b), alive[0]);
      alive = alive.filter(i => { if (i === L) return true; const d = stat(rows, i, L); return d.m + z * d.se >= 0; });
    }
  }
  return { rows, cost, alive };
}
// The coach's verdict on move p: backfill p on every deal used (that is the "run only my move" step), choose the best among the moves
// that were evaluated on every deal using even deals, measure p against it on odd deals.
function verdict(res, full, p) {
  const k = res.rows.length, rows = res.rows.map((r, t) => { const x = r.slice(); if (x[p] === undefined) x[p] = full[t][p]; return x; });
  const backfill = res.rows.filter(r => r[p] === undefined).length;
  const cands = [...Array(full[0].length).keys()].filter(i => rows.every(r => r[i] !== undefined));
  let best = p; for (const i of cands) if (i !== p && stat(rows, i, best, 0).m > 0) best = i;
  if (best === p) return { worse: false, backfill };
  const d = stat(rows, best, p, 1); return { worse: d.m > 0 && d.m >= LEVEL.min && d.m > LEVEL.z * d.se, gain: d.m, backfill };
}
const strategies = [['uniform (today)', (pool, n, B) => uniform(pool, n, B)]];
for (const z of [1.5, 2, 2.5, 3]) for (const m0 of [20, 30, 50]) strategies.push([`race z=${z} first look after ${m0}`, (pool, n, B) => race(pool, n, B, z, m0)]);
for (const B of [600, 1200, 2400]) {
  console.log(`\n=== budget ${B} simulations (~${(B * 1.6 / 1000).toFixed(1)} s of thinking) ===`);
  console.log('strategy'.padEnd(34), 'deals', 'leader regret', 'bad found', 'false alarm', 'gain shown/true', 'backfill');
  for (const [name, fn] of strategies) {
    let regret = 0, trials = 0, bad = 0, badFound = 0, said = 0, falseSaid = 0, ratio = [], deals = 0, back = [];
    for (const p of P) for (let rep = 0; rep < 6; rep++) {
      const rows = shuffle(p.xs.slice()), pool = rows.slice(0, POOL), truth = rows.slice(POOL), n = p.cands.length;
      const mu = [...Array(n).keys()].map(i => truth.reduce((s, r) => s + r[i], 0) / truth.length), tb = mu.indexOf(Math.max(...mu));
      const res = fn(pool, n, B); deals += res.rows.length; trials++;
      const mean = i => { const v = res.rows.filter(r => r[i] !== undefined); return v.length ? v.reduce((s, r) => s + r[i], 0) / v.length : -1e9; };
      const alive = res.alive || [...Array(n).keys()], L = alive.reduce((b, i) => (mean(i) > mean(b) ? i : b), alive[0]);
      regret += mu[tb] - mu[L];
      for (let q = 0; q < n; q++) { // every move as the person's choice
        const gap = mu[tb] - mu[q], v = verdict(res, pool, q); back.push(v.backfill);
        if (gap >= 150) { bad++; if (v.worse) badFound++; }
        if (v.worse) { said++; if (gap < 40) falseSaid++; if (gap > 20) ratio.push(v.gain / gap); }
      }
    }
    ratio.sort((a, b) => a - b); back.sort((a, b) => a - b);
    console.log(name.padEnd(34), String(Math.round(deals / trials)).padStart(5), String(Math.round(regret / trials)).padStart(13), `${(100 * badFound / bad).toFixed(0)}%`.padStart(9), `${(100 * falseSaid / Math.max(1, said)).toFixed(0)}% of ${said}`.padStart(11), (ratio[ratio.length >> 1] ?? 0).toFixed(2).padStart(15), String(back[Math.floor(back.length * 0.9)]).padStart(8));
  }
}
console.log(`\npositions ${P.length}`);
