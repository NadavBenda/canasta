// Learn what a mid-round position is worth: final round difference ~ features of the table now (ridge regression).
import fs from 'node:fs'; import * as E from '../../public/engine.js'; import { decide } from '../../bot.js';
export function feats(g, T) {
  const O = 1 - T, st = t => E.scoreTeam(g, t, -1), a = st(T), b = st(O);
  const hands = t => [t, t + 2].map(s => g.hands[s]), hn = t => hands(t).reduce((n, h) => n + h.length, 0), hv = t => hands(t).reduce((n, h) => n + E.sumVal(h), 0);
  const wild = t => hands(t).reduce((n, h) => n + h.filter(E.isWild).length, 0), can = t => g.melds[t].filter(m => m.cards.length >= 7).length;
  const near = t => g.melds[t].filter(m => m.cards.length >= 5 && m.cards.length < 7).length, open = t => (g.melds[t].length ? 1 : 0), hasCan = t => (can(t) ? 1 : 0);
  const minH = t => Math.min(...hands(t).map(h => h.length)), nextT = (g.turn & 1) === T ? 1 : -1, P = g.pile.length;
  return [1, (a.total - b.total) / 100, can(T) - can(O), hn(T) / 10, hn(O) / 10, hv(T) / 100, hv(O) / 100, open(T), open(O), near(T), near(O), wild(T), wild(O), P * nextT / 10, g.stock.length / 10,
    hasCan(T), hasCan(O), hasCan(O) * hv(T) / 100, hasCan(T) * hv(O) / 100, hasCan(O) * (minH(O) <= 3 ? 1 : 0), hasCan(T) * (minH(T) <= 3 ? 1 : 0), (1 - open(T)) * hv(T) / 100, (1 - open(O)) * hv(O) / 100];
}
function solve(X, y, lam) { const k = X[0].length, A = Array.from({ length: k }, () => new Float64Array(k)), bb = new Float64Array(k);
  for (let r = 0; r < X.length; r++) { const x = X[r]; for (let i = 0; i < k; i++) { bb[i] += x[i] * y[r]; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; } }
  for (let i = 1; i < k; i++) A[i][i] += lam;
  for (let c = 0; c < k; c++) { let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [bb[c], bb[p]] = [bb[p], bb[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = c; j < k; j++) A[r][j] -= f * A[c][j]; bb[r] -= f * bb[c]; } }
  return Array.from(bb, (v, i) => v / A[i][i]); }
if (process.argv[2] === 'train') {
  const rows = [], ys = [], gid = [];
  for (let k = 0; k < +process.argv[3]; k++) {
    const g = E.newGame(k & 3); g.scores = [Math.floor(Math.random() * 6000), Math.floor(Math.random() * 6000)]; const snaps = [];
    let guard = 0; while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 900) { if (g.phase === 'draw' && Math.random() < 0.35) snaps.push([feats(g, 0), feats(g, 1)]); E.act(g, g.turn, decide(E.view(g, g.turn))); }
    if (!g.result) continue; const d = g.result.teams[0].total - g.result.teams[1].total;
    for (const [f0, f1] of snaps) { rows.push(f0); ys.push(d); gid.push(k); rows.push(f1); ys.push(-d); gid.push(k); }
  }
  const tr = [], te = []; rows.forEach((r, i) => ((gid[i] % 5) ? tr : te).push(i));
  const w = solve(tr.map(i => rows[i]), tr.map(i => ys[i]), 1), pred = r => r.reduce((s, x, i) => s + x * w[i], 0);
  const r2 = idx => { const m = idx.reduce((s, i) => s + ys[i], 0) / idx.length; let a = 0, b = 0; for (const i of idx) { a += (ys[i] - pred(rows[i])) ** 2; b += (ys[i] - m) ** 2; } return { r2: 1 - a / b, rmse: Math.sqrt(a / idx.length), sd: Math.sqrt(b / idx.length) }; };
  const base = idx => { const m = idx.reduce((s, i) => s + ys[i], 0) / idx.length; let a = 0, b = 0; for (const i of idx) { a += (ys[i] - rows[i][1] * 100) ** 2; b += (ys[i] - m) ** 2; } return 1 - a / b; };
  const T = r2(te);
  console.log(`positions ${rows.length} (train ${tr.length}, test ${te.length}); test R² ${T.r2.toFixed(3)}, error sd ${Math.round(T.rmse)} vs spread ${Math.round(T.sd)}; "score as if the round ended now" alone: R² ${base(te).toFixed(3)}`);
  fs.writeFileSync('/tmp/exp/valuew.json', JSON.stringify(w));
}
