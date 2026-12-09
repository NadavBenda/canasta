// Progressive deepening, offline: cut simulations (24 moves + evaluation) first, then full ones on the few moves left.
// Compared with cut-only and full-only at equal thinking time. Truth: full simulations on 1000 held-out deals.
import fs from 'node:fs';
const P = []; for (const f of ['long1.jsonl', 'long2.jsonl', 'long3.jsonl']) for (const l of fs.readFileSync('/tmp/exp/' + f, 'utf8').split('\n')) if (l.trim()) { const p = JSON.parse(l); p.xs = p.xs.filter(r => r.every(x => x)); if (p.xs.length >= 5900 && p.cands.length >= 3) P.push(p); }
const HS = P[0].hs, CH = 1 + HS.indexOf(24), COST = { sample: 0.0518, clone: 0.0122, move: 0.078, evalP: 0.0424 };
let tot = 0, cnt = 0; for (const p of P) for (const r of p.xs.slice(0, 200)) for (const x of r) { tot += COST.clone + x[7] * COST.move + COST.sample / r.length; cnt++; }
const SCALE = 0.61 / (tot / cnt), POOL = 5000, Z = 1.5, M0 = 30;
const cut = x => SCALE * (COST.clone + Math.min(24, x[7]) * COST.move + (x[7] > 24 ? COST.evalP : 0)), full = x => SCALE * (COST.clone + x[7] * COST.move);
let seed = 5; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// rows: {t: deal index, ph: 1 cut / 2 full, v: [per move value or undefined], h: [cut value on phase-2 deals]}
function run(pool, n, ms, mode, tSwitch = 1500, keep = 3) {
  let alive = [...Array(n).keys()], t = 0, ph = mode === 'full' ? 2 : 1; const rows = [];
  for (let d = 0; d < pool.length; d++) {
    const r = pool[d]; if (ph === 1 && mode !== 'cut' && (alive.length <= keep || t >= tSwitch)) ph = 2;
    let c = SCALE * COST.sample; for (const i of alive) c += ph === 1 ? cut(r[i]) : full(r[i]); if (t + c > ms) break; t += c;
    const row = { t: d, ph, v: Array(n), h: Array(n) }; for (const i of alive) { row.v[i] = ph === 1 ? r[i][CH] : r[i][0]; row.h[i] = r[i][CH]; } rows.push(row);
    const k = rows.length;
    if (k >= M0 && k % 5 === 0 && alive.length > 2) { // the race works on whatever is measured (cut values in phase 1, full in phase 2, each against its own kind)
      const same = rows.filter(x => x.ph === ph), m = same.length; if (m < M0) continue;
      const mean = i => same.reduce((s, x) => s + x.v[i], 0) / m, L = alive.reduce((b, i) => (mean(i) > mean(b) ? i : b), alive[0]);
      const kept = alive.filter(i => { if (i === L) return true; let s = 0, q = 0; for (const x of same) { const dd = x.v[i] - x.v[L]; s += dd; q += dd * dd; } const mm = s / m; return mm + Z * Math.sqrt(Math.max(1, q / m - mm * mm) / m) >= 0; });
      alive = kept.length >= 2 ? kept : alive;
    }
  }
  return rows;
}
// verdict on move q: backfill q on every used deal (cut value in phase 1, full in phase 2), choose the best on even deals, measure on odd deals
function verdict(rows, pool, q, how) {
  const n = pool[0].length, R = rows.map(x => { const v = x.v.slice(), h = x.h.slice(); if (v[q] === undefined) { const r = pool[x.t][q]; v[q] = x.ph === 1 ? r[CH] : r[0]; h[q] = r[CH]; } return { ...x, v, h }; });
  const cands = [...Array(n).keys()].filter(i => R.every(x => x.v[i] !== undefined));
  const est = (i, j, par) => { // estimate of mean(i − j)
    const S = R.filter((x, k) => par < 0 || (k & 1) === par), A = S.filter(x => x.ph === 1), B = S.filter(x => x.ph === 2);
    const mv = (a, f) => { if (!a.length) return [0, 0]; const v = a.map(f), m = v.reduce((s, y) => s + y, 0) / v.length; return [m, v.reduce((s, y) => s + (y - m) ** 2, 0) / Math.max(1, v.length - 1) / v.length]; };
    if (how === 'cv' && B.length >= 20) { // all cut values, corrected by the measured bias on the full deals
      const [mh, vh] = mv(S, x => x.h[i] - x.h[j]), [mb, vb] = mv(B, x => (x.v[i] - x.v[j]) - (x.h[i] - x.h[j])); return { m: mh + mb, se: Math.sqrt(vh + vb + 1) };
    }
    if (how === 'last' && B.length >= 20) { const [m, v] = mv(B, x => x.v[i] - x.v[j]); return { m, se: Math.sqrt(v + 1) }; }
    const [m, v] = mv(S, x => x.v[i] - x.v[j]); return { m, se: Math.sqrt(v + 1) };
  };
  let best = q; for (const i of cands) if (i !== q && est(i, best, 0).m > 0) best = i;
  if (best === q) return { gain: 0, se: 1, back: 0 };
  const d = est(best, q, 1); return { gain: d.m, se: d.se };
}
const TIMES = [1, 2, 3, 4, 5, 6, 7, 8, 10];
const STRATS = { 'cut only (today)': ['cut', 'plain'], 'full only': ['full', 'plain'], 'deepening': ['deep', 'last'], 'deepening + bias correction': ['deep', 'cv'] };
const only = process.argv[2], out = { times: TIMES, series: {} };
for (const [name, [mode, how]] of Object.entries(STRATS).filter(([k]) => !only || k === only)) {
  const s = out.series[name] = { recall: [], falseRate: [], limited: [] };
  for (const T of TIMES) {
    let bad = 0, caught = 0, good = 0, fals = 0, lim = 0, tr = 0;
    for (const p of P) for (let rep = 0; rep < 3; rep++) {
      const rows = shuffle(p.xs.slice()), pool = rows.slice(0, POOL), truth = rows.slice(POOL), n = p.cands.length;
      const mu = [...Array(n).keys()].map(i => truth.reduce((a, r) => a + r[i][0], 0) / truth.length), top = Math.max(...mu);
      const used = run(pool, n, T * 1000, mode); if (used.length >= pool.length) lim++; tr++;
      for (let q = 0; q < n; q++) { const v = verdict(used, pool, q, how), gap = top - mu[q], speak = v.gain >= 80 && v.gain > 2 * v.se;
        if (gap >= 150) { bad++; if (speak) caught++; } if (gap < 40) { good++; if (speak) fals++; } }
    }
    s.recall.push(caught / bad); s.falseRate.push(fals / good); s.limited.push(lim / tr);
    process.stderr.write(`${name} T=${T}s caught ${(100 * caught / bad).toFixed(1)}% false ${(100 * fals / good).toFixed(1)}% out-of-data ${(100 * lim / tr).toFixed(0)}%\n`);
  }
}
fs.writeFileSync(`/tmp/exp/deep-${(only || 'all').replace(/[^a-z]/gi, '_')}.json`, JSON.stringify(out));
