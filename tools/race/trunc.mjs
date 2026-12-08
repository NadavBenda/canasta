// Full simulations vs simulations cut after H moves + learned evaluation, at equal thinking time. Truth: full simulations on held-out deals.
import fs from 'node:fs';
const P = []; for (const f of (process.env.DATA || 'tr1.jsonl,tr2.jsonl,tr3.jsonl').split(',')) { if (!fs.existsSync('/tmp/exp/' + f)) continue; for (const l of fs.readFileSync('/tmp/exp/' + f, 'utf8').split('\n')) if (l.trim()) { const p = JSON.parse(l); p.xs = p.xs.filter(r => r.every(x => x)); if (p.xs.length >= +(process.env.MIN || 1400) && p.cands.length >= 3) P.push(p); } }
const HS = P[0]?.hs || [4, 8, 12, 16, 24, 32], COST = { sample: 0.0518, clone: 0.0122, move: 0.078, evalP: 0.0424 };
// scale to the coach's measured speed on a free server: 0.61 ms per full simulation including its share of drawing the hidden cards
let tot = 0, cnt = 0; for (const p of P) for (const r of p.xs.slice(0, 200)) { for (const x of r) { tot += COST.clone + x[7] * COST.move + COST.sample / r.length; cnt++; } }
const SCALE = 0.61 / (tot / cnt);
const POOL = +(process.env.POOL || 900), Z = 1.5, M0 = 30, EVERY = 5;
const col = h => (h === 'full' ? 0 : 1 + HS.indexOf(h));
const simCost = (x, h) => SCALE * (COST.clone + (h === 'full' ? x[7] : Math.min(h, x[7])) * COST.move + (h !== 'full' && x[7] > h ? COST.evalP : 0));
let seed = 77; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function race(pool, n, ms, h, race = true) {
  let alive = [...Array(n).keys()], t = 0; const rows = [];
  for (const r of pool) {
    let c = SCALE * COST.sample; for (const i of alive) c += simCost(r[i], h); if (t + c > ms) return { rows, full: false };
    t += c; const row = Array(n); for (const i of alive) row[i] = r[i][col(h)]; rows.push(row);
    if (race && rows.length >= M0 && rows.length % EVERY === 0 && alive.length > 2) {
      const k = rows.length, mean = i => rows.reduce((s, x) => s + x[i], 0) / k, L = alive.reduce((b, i) => (mean(i) > mean(b) ? i : b), alive[0]);
      const keep = alive.filter(i => { if (i === L) return true; let s = 0, q = 0; for (const x of rows) { const d = x[i] - x[L]; s += d; q += d * d; } const m = s / k; return m + Z * Math.sqrt(Math.max(1, q / k - m * m) / k) >= 0; });
      alive = keep.length >= 2 ? keep : alive;
    }
  }
  return { rows, full: true }; // ran out of stored deals
}
function verdict(rows, pool, p, h) {
  const k = rows.length; if (k < 4) return { gain: 0, se: 1 };
  const R = rows.map((r, t) => { const x = r.slice(); if (x[p] === undefined) x[p] = pool[t][p][col(h)]; return x; }), n = pool[0].length;
  const cands = [...Array(n).keys()].filter(i => R.every(r => r[i] !== undefined));
  const st = (i, j, par) => { let s = 0, q = 0, c = 0; for (let t = 0; t < k; t++) { if (par >= 0 && (t & 1) !== par) continue; const d = R[t][i] - R[t][j]; s += d; q += d * d; c++; } const m = s / c; return { m, se: Math.sqrt(Math.max(1, q / c - m * m) / c) }; };
  let best = p; for (const i of cands) if (i !== p && st(i, best, 0).m > 0) best = i;
  if (best === p) return { gain: 0, se: 1 }; const d = st(best, p, 1); return { gain: d.m, se: d.se };
}
const ROC_T = +(process.env.ROC_T || 1), ZC = [0, .5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6];
const TIMES = [0.25, 0.5, 1, 1.5, 2, 3, 4, 5, 7, 10], out = { times: TIMES, positions: P.length, scale: SCALE, series: {} };
const which = process.argv[2] ? [process.argv[2] === 'full' ? 'full' : +process.argv[2]] : ['full', ...HS];
for (const h of which) {
  const s = out.series[h] = { recall: [], falseRate: [], limited: [] };
  for (const T of TIMES) {
    let bad = 0, caught = 0, good = 0, fals = 0, lim = 0, trials = 0; const recs = [];
    for (const p of P) for (let rep = 0; rep < 3; rep++) {
      const rows = shuffle(p.xs.slice()), pool = rows.slice(0, POOL), truth = rows.slice(POOL), n = p.cands.length;
      const mu = [...Array(n).keys()].map(i => truth.reduce((a, r) => a + r[i][0], 0) / truth.length), top = Math.max(...mu);
      const res = race(pool, n, T * 1000, h, !process.env.NORACE); if (res.full) lim++; trials++;
      for (let q = 0; q < n; q++) { const v = verdict(res.rows, pool, q, h), gap = top - mu[q], speak = v.gain >= 80 && v.gain > 2 * v.se; recs.push({ gap, gain: v.gain, z: v.gain / v.se });
        if (gap >= 150) { bad++; if (speak) caught++; } if (gap < 40) { good++; if (speak) fals++; } }
    }
    s.recall.push(caught / bad); s.falseRate.push(fals / good); s.limited.push(lim / trials);
    if (T === ROC_T) s.roc = ZC.map(zc => ({ zc, tpr: recs.filter(r => r.gap >= 150 && r.gain > 0 && r.z > zc).length / bad, fpr: recs.filter(r => r.gap < 40 && r.gain > 0 && r.z > zc).length / good }));
    process.stderr.write(`H=${h} T=${T}s caught ${(100 * caught / bad).toFixed(1)}% false ${(100 * fals / good).toFixed(1)}% out-of-data ${(100 * lim / trials).toFixed(0)}%\n`);
  }
}
fs.writeFileSync(`/tmp/exp/trunc-${process.env.TAG || ''}${process.argv[2] || 'all'}.json`, JSON.stringify(out));
