// Pooled difference (best − other, in points) across all decision points: histogram and fitted densities, for the chart.
import fs from 'node:fs';
const P = []; for (const f of process.argv.slice(2)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) { const p = JSON.parse(l); p.xs = p.xs.filter(r => r.every(x => x != null)); if (p.xs.length >= 1000 && p.cands.length >= 3) P.push(p); }
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
let d = [];
for (const p of P) { const n = p.cands.length, mu = [...Array(n).keys()].map(i => mean(p.xs.map(r => r[i]))), b = mu.indexOf(Math.max(...mu)); for (let i = 0; i < n; i++) if (i !== b) for (const r of p.xs) d.push(r[b] - r[i]); }
let s = 7; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const sub = []; for (const x of d) if (rnd() < 250000 / d.length) sub.push(x);
const zeros = d.filter(x => x === 0).length / d.length, m = mean(d), sd = Math.sqrt(mean(d.map(x => (x - m) ** 2)));
// mixture of a point mass at 0 and two normals with a shared center (EM on the non-zero part)
const nz = sub.filter(x => x !== 0); let w = 0.4, s1 = 50, s2 = sd, c = 0;
const nd = (x, mm, ss) => Math.exp(-0.5 * ((x - mm) / ss) ** 2) / (ss * 2.5066282746310002);
for (let it = 0; it < 150; it++) {
  let R = 0, a1 = 0, a2 = 0, cm = 0, cw = 0;
  for (const x of nz) { const p1 = w * nd(x, c, s1), p2 = (1 - w) * nd(x, c, s2), r = p1 / (p1 + p2 + 1e-300); R += r; a1 += r * (x - c) ** 2; a2 += (1 - r) * (x - c) ** 2; const wt = r / (s1 * s1) + (1 - r) / (s2 * s2); cm += wt * x; cw += wt; }
  w = R / nz.length; s1 = Math.sqrt(a1 / R); s2 = Math.sqrt(a2 / (nz.length - R)); c = cm / cw;
}
// Student-t on the non-zero part
const LG = x => { const g = 7, cc = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - LG(1 - x); x -= 1; let a = cc[0]; const t = x + g + 0.5; for (let i = 1; i < 9; i++) a += cc[i] / (x + i); return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a); };
let bt = null; for (const nu of [0.4, 0.5, 0.6, 0.8, 1, 1.3, 1.6, 2, 3, 5]) { let mm = 0, s2t = sd * sd; for (let it = 0; it < 80; it++) { let sw = 0, sx = 0; const wv = nz.map(x => (nu + 1) / (nu + (x - mm) ** 2 / s2t)); wv.forEach((v, i) => { sw += v; sx += v * nz[i]; }); mm = sx / sw; s2t = nz.reduce((a, x, i) => a + wv[i] * (x - mm) ** 2, 0) / nz.length; } const k = LG((nu + 1) / 2) - LG(nu / 2) - 0.5 * Math.log(nu * Math.PI * s2t); const ll = mean(nz.map(x => k - (nu + 1) / 2 * Math.log(1 + (x - mm) ** 2 / (nu * s2t)))); if (!bt || ll > bt.ll) bt = { ll, nu, m: mm, s: Math.sqrt(s2t), k }; }
const llN = mean(nz.map(x => Math.log(nd(x, m, sd)))), llM = mean(nz.map(x => Math.log(w * nd(x, c, s1) + (1 - w) * nd(x, c, s2))));
const W = 100, edges = []; for (let x = -6000; x <= 6000; x += W) edges.push(x);
const hist = edges.slice(0, -1).map((e, i) => d.filter(x => x >= e && x < edges[i + 1]).length / d.length / W);
const out = { n: d.length, zeros, mean: m, sd, mix: { w, s1, s2, c }, t: { nu: bt.nu, m: bt.m, s: bt.s }, ll: { normal: llN, t: bt.ll, mix: llM }, edges, hist, outside: d.filter(x => x < -6000 || x >= 6000).length / d.length };
fs.writeFileSync('/tmp/exp/fitpool.json', JSON.stringify(out));
console.log(JSON.stringify({ ...out, edges: undefined, hist: undefined }, null, 1));
