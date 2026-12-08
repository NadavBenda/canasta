// Fit distributions to paired differences (vs the best and vs the worst move) and to the scores themselves.
import fs from 'node:fs';
const files = process.argv.slice(2); const P = [];
for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) { const p = JSON.parse(l); p.xs = p.xs.filter(r => r.every(x => x != null)); if (p.xs.length >= 500 && p.cands.length >= 3) P.push(p); }
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const median = a => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
const LG = x => { // log-gamma (Lanczos)
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - LG(1 - x); x -= 1; let a = c[0]; const t = x + g + 0.5; for (let i = 1; i < 9; i++) a += c[i] / (x + i); return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a); };
function fitNormal(d) { const m = mean(d), s = Math.sqrt(mean(d.map(x => (x - m) ** 2))); return { ll: mean(d.map(x => -0.5 * Math.log(2 * Math.PI * s * s) - (x - m) ** 2 / (2 * s * s))), m, s }; }
function fitLaplace(d) { const m = median(d), b = mean(d.map(x => Math.abs(x - m))); return { ll: mean(d.map(x => -Math.log(2 * b) - Math.abs(x - m) / b)), m, b }; }
function fitT(d) { // EM for location/scale at each df on a grid; keep the best
  let best = null;
  for (const nu of [0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.3, 1.6, 2, 2.5, 3, 4, 5, 7, 10, 15, 30, 100]) {
    let m = median(d), s2 = mean(d.map(x => (x - m) ** 2)) || 1;
    for (let it = 0; it < 60; it++) { const w = d.map(x => (nu + 1) / (nu + (x - m) ** 2 / s2)); const sw = w.reduce((a, b) => a + b, 0); m = d.reduce((a, x, i) => a + w[i] * x, 0) / sw; s2 = Math.max(1e-6, d.reduce((a, x, i) => a + w[i] * (x - m) ** 2, 0) / d.length); }
    const k = LG((nu + 1) / 2) - LG(nu / 2) - 0.5 * Math.log(nu * Math.PI * s2);
    const ll = mean(d.map(x => k - (nu + 1) / 2 * Math.log(1 + (x - m) ** 2 / (nu * s2))));
    if (!best || ll > best.ll) best = { ll, m, s: Math.sqrt(s2), nu };
  }
  return best;
}
function fitMix(d) { // two normals with a shared center: "similar outcome" and "the game went another way"
  const m0 = median(d), v = mean(d.map(x => (x - m0) ** 2)); let w = 0.5, s1 = Math.sqrt(v) / 6 + 1, s2 = Math.sqrt(v) * 1.2, m = m0;
  const nd = (x, s) => Math.exp(-0.5 * ((x - m) / s) ** 2) / (s * 2.5066282746310002);
  for (let it = 0; it < 200; it++) {
    const r = d.map(x => { const a = w * nd(x, s1), b = (1 - w) * nd(x, s2); return a / (a + b + 1e-300); });
    const R = r.reduce((a, b) => a + b, 0); w = Math.min(0.999, Math.max(0.001, R / d.length));
    m = d.reduce((a, x, i) => a + x * (r[i] / Math.max(1e-9, s1 * s1) + (1 - r[i]) / (s2 * s2)), 0) / d.reduce((a, x, i) => a + r[i] / Math.max(1e-9, s1 * s1) + (1 - r[i]) / (s2 * s2), 0);
    s1 = Math.max(1, Math.sqrt(d.reduce((a, x, i) => a + r[i] * (x - m) ** 2, 0) / R)); s2 = Math.max(1, Math.sqrt(d.reduce((a, x, i) => a + (1 - r[i]) * (x - m) ** 2, 0) / (d.length - R)));
  }
  return { ll: mean(d.map(x => Math.log(w * nd(x, s1) + (1 - w) * nd(x, s2) + 1e-300))), w, s1, s2, m };
}
function study(label, groups) {
  const win = { normal: 0, laplace: 0, t: 0, mix: 0 }, gainT = [], gainL = [], gainM = [], nus = [], zeros = [], sds = [], mixW = [], mixS1 = [], mixS2 = [];
  const pooled = [];
  for (const g of groups) {
    zeros.push(g.filter(x => x === 0).length / g.length);
    const d = g.filter(x => x !== 0); if (d.length < 200) continue;
    const N = fitNormal(d), L = fitLaplace(d), T = fitT(d), M = fitMix(d); sds.push(N.s); gainM.push(M.ll - N.ll); mixW.push(M.w); mixS1.push(M.s1); mixS2.push(M.s2);
    const lls = { normal: N.ll, laplace: L.ll, t: T.ll, mix: M.ll }; win[Object.keys(lls).reduce((a, b) => (lls[a] > lls[b] ? a : b))]++;
    gainT.push(T.ll - N.ll); gainL.push(L.ll - N.ll); nus.push(T.nu);
    for (const x of d) pooled.push((x - T.m) / T.s); // on the t's own scale
  }
  const q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(p * (b.length - 1))]; };
  console.log(`\n== ${label}: ${groups.length} distributions`);
  console.log(`   exact ties (difference 0): median ${(100 * q(zeros, .5)).toFixed(0)}%`);
  console.log(`   sd of the non-zero part: median ${Math.round(q(sds, .5))}  [10%-90%: ${Math.round(q(sds, .1))}..${Math.round(q(sds, .9))}]`);
  console.log(`   best fit (log-likelihood): mixture of 2 normals ${win.mix}, Student-t ${win.t}, Laplace ${win.laplace}, normal ${win.normal}`);
  console.log(`   log-likelihood gain per point over normal: mixture ${q(gainM, .5).toFixed(3)}, t ${q(gainT, .5).toFixed(3)}, Laplace ${q(gainL, .5).toFixed(3)} nats (median)`);
  console.log(`   mixture: narrow part weight ${(100 * q(mixW, .5)).toFixed(0)}% with sd ${Math.round(q(mixS1, .5))}, wide part sd ${Math.round(q(mixS2, .5))}`);
  console.log(`   fitted t degrees of freedom: median ${q(nus, .5)}  [10%-90%: ${q(nus, .1)}..${q(nus, .9)}]`);
  return { pooled, nu: q(nus, .5), zeros: q(zeros, .5), mix: { w: q(mixW, .5), s1: q(mixS1, .5), s2: q(mixS2, .5) } };
}
const vsBest = [], vsWorst = [], scores = [];
for (const p of P) {
  const n = p.cands.length, mu = [...Array(n).keys()].map(i => mean(p.xs.map(r => r[i]))), b = mu.indexOf(Math.max(...mu)), w = mu.indexOf(Math.min(...mu));
  for (let i = 0; i < n; i++) { if (i !== b) vsBest.push(p.xs.map(r => r[b] - r[i])); if (i !== w) vsWorst.push(p.xs.map(r => r[i] - r[w])); scores.push(p.xs.map(r => r[i] - mu[i])); }
}
const A = study('difference best − other', vsBest), B = study('difference other − worst', vsWorst), C = study('score of one move (centered)', scores);
// histogram of the pooled best-vs-other difference on the t scale, for the chart
const edges = []; for (let x = -12; x <= 12.001; x += 0.5) edges.push(+x.toFixed(2));
const hist = edges.slice(0, -1).map((e, i) => A.pooled.filter(x => x >= e && x < edges[i + 1]).length / A.pooled.length / 0.5);
fs.writeFileSync('/tmp/exp/fit.json', JSON.stringify({ edges, hist, nu: A.nu, n: A.pooled.length, out: A.pooled.filter(x => Math.abs(x) > 12).length / A.pooled.length, zerosBest: A.zeros, mix: A.mix, scoreNu: C.nu, worstNu: B.nu }));
console.log('\npositions', P.length);
