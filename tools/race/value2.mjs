// The value model again, plus a second ridge regression for the spread: E|final − predicted| ~ features (σ = E|ε|·√(π/2) for a normal ε).
import fs from 'node:fs'; import * as E from '../../public/engine.js'; import { decide } from '../../bot.js'; import { feats } from './value.mjs';
const W = JSON.parse(fs.readFileSync('/tmp/exp/valuew.json'));
function solve(X, y, lam) { const k = X[0].length, A = Array.from({ length: k }, () => new Float64Array(k)), bb = new Float64Array(k);
  for (let r = 0; r < X.length; r++) { const x = X[r]; for (let i = 0; i < k; i++) { bb[i] += x[i] * y[r]; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; } }
  for (let i = 1; i < k; i++) A[i][i] += lam;
  for (let c = 0; c < k; c++) { let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [bb[c], bb[p]] = [bb[p], bb[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = c; j < k; j++) A[r][j] -= f * A[c][j]; bb[r] -= f * bb[c]; } }
  return Array.from(bb, (v, i) => v / A[i][i]); }
const rows = [], res = [], gid = [];
for (let k = 0; k < 5000; k++) {
  const g = E.newGame(k & 3); g.scores = [Math.floor(Math.random() * 6000), Math.floor(Math.random() * 6000)]; const snaps = [];
  let guard = 0; while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 900) { if (g.phase === 'draw' && Math.random() < 0.35) snaps.push([feats(g, 0), feats(g, 1)]); E.act(g, g.turn, decide(E.view(g, g.turn))); }
  if (!g.result) continue; const d = g.result.teams[0].total - g.result.teams[1].total;
  for (const [f0, f1] of snaps) for (const [f, y] of [[f0, d], [f1, -d]]) { const pred = f.reduce((s, x, i) => s + x * W[i], 0); rows.push(f); res.push(Math.abs(y - pred)); gid.push(k); }
}
const tr = [], te = []; rows.forEach((r, i) => ((gid[i] % 5) ? tr : te).push(i));
const SW = solve(tr.map(i => rows[i]), tr.map(i => res[i]), 1), pr = r => r.reduce((s, x, i) => s + x * SW[i], 0);
const mt = te.reduce((s, i) => s + res[i], 0) / te.length; let a = 0, b = 0; for (const i of te) { a += (res[i] - pr(rows[i])) ** 2; b += (res[i] - mt) ** 2; }
const preds = te.map(i => pr(rows[i])).sort((x, y) => x - y);
console.log(`spread model: test R² ${(1 - a / b).toFixed(3)}; predicted |error| ranges ${Math.round(preds[Math.floor(preds.length * .05)])}..${Math.round(preds[Math.floor(preds.length * .95)])} (5%-95%), mean ${Math.round(mt)}`);
fs.writeFileSync('/tmp/exp/valuesw.json', JSON.stringify(SW));
