// How do scores and paired differences spread? Per decision point: every move vs the true best, over 1000 shared deals.
import fs from 'node:fs';
const P = []; for (const f of fs.readdirSync('/tmp/exp').filter(f => /^data\d\.jsonl$/.test(f))) for (const l of fs.readFileSync('/tmp/exp/' + f, 'utf8').split('\n')) if (l.trim()) P.push(JSON.parse(l));
const mean = a => a.reduce((s, x) => s + x, 0) / a.length, sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
const kurt = a => { const m = mean(a), s = sd(a); return a.reduce((t, x) => t + ((x - m) / s) ** 4, 0) / a.length - 3; };
let ratios = [], kurts = [], zeroFrac = [], gaps = [], sdInd = [], sdDiff = [], pooled = [], tails = [];
for (const p of P) {
  const n = p.cands.length, xs = p.xs.filter(r => r.every(x => x != null)); if (xs.length < 500) continue;
  const mu = [...Array(n).keys()].map(i => mean(xs.map(r => r[i]))), b = mu.indexOf(Math.max(...mu));
  for (let i = 0; i < n; i++) {
    if (i === b) continue;
    const ind = xs.map(r => r[i]), d = xs.map(r => r[i] - r[b]);
    const s1 = sd(ind), s2 = sd(d); sdInd.push(s1); sdDiff.push(s2); ratios.push(s1 / s2); kurts.push(kurt(d)); zeroFrac.push(d.filter(x => Math.abs(x) < 1e-9).length / d.length);
    gaps.push(mu[b] - mu[i]); const md = mean(d); for (const x of d) pooled.push((x - md) / s2);
    tails.push(d.filter(x => Math.abs(x - md) > 4 * s2).length / d.length);
  }
}
const f = x => Math.round(x);
console.log(`decision points ${P.length}, moves compared to the best ${ratios.length}`);
console.log(`spread of one move's score (sd): median ${f(q(sdInd, .5))}  [10%-90%: ${f(q(sdInd, .1))}..${f(q(sdInd, .9))}]`);
console.log(`spread of the paired difference (sd): median ${f(q(sdDiff, .5))}  [10%-90%: ${f(q(sdDiff, .1))}..${f(q(sdDiff, .9))}]`);
console.log(`ratio one-move sd / difference sd: median ${q(ratios, .5).toFixed(1)}  [10%-90%: ${q(ratios, .1).toFixed(1)}..${q(ratios, .9).toFixed(1)}] -> samples saved by pairing ~ ratio^2 = ${f(q(ratios, .5) ** 2)}x`);
console.log(`deals where the two moves end exactly the same: median ${(100 * q(zeroFrac, .5)).toFixed(0)}%  [10%-90%: ${(100 * q(zeroFrac, .1)).toFixed(0)}..${(100 * q(zeroFrac, .9)).toFixed(0)}%]`);
console.log(`excess kurtosis of the difference (normal = 0): median ${q(kurts, .5).toFixed(1)}  [10%-90%: ${q(kurts, .1).toFixed(1)}..${q(kurts, .9).toFixed(1)}]`);
console.log(`share of deals beyond 4 sd (normal: 0.006%): median ${(100 * q(tails, .5)).toFixed(2)}%  90%: ${(100 * q(tails, .9)).toFixed(2)}%`);
console.log(`true gap to the best move: median ${f(q(gaps, .5))}, 25% ${f(q(gaps, .25))}, 75% ${f(q(gaps, .75))}, share within 30 points ${(100 * gaps.filter(g => g < 30).length / gaps.length).toFixed(0)}%`);
// pooled standardized shape
const bins = [-6, -4, -3, -2, -1, 0, 1, 2, 3, 4, 6, 99]; const cnt = bins.map(() => 0); for (const x of pooled) { const k = bins.findIndex(b => x < b); cnt[k]++; }
console.log('standardized difference histogram:', bins.map((b, i) => `<${b}:${(100 * cnt[i] / pooled.length).toFixed(2)}%`).join(' '));
