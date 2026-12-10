// "Hard and bold" (a, p) vs the new "hard", thinking times scaled by S. One JSON line per round with both sides' results.
import * as E from './v3/public/engine.js'; import { thinkWhy, BOLD } from './v3/bot.js';
const [, , a, p, rounds, S] = process.argv; BOLD.bold = { a: +a, p: +p }; const s = +S;
for (let k = 0; k < +rounds; k++) {
  const g = E.newGame(Math.floor(Math.random() * 4)), tb = Math.floor(Math.random() * 2); g.scores = [Math.floor(Math.random() * 7000), Math.floor(Math.random() * 7000)];
  let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 700) { const seat = g.turn, v = E.view(g, seat);
    E.act(g, seat, thinkWhy(v, (v.phase === 'draw' ? 1100 : 2200) * s, 'hard', 'good', (seat & 1) === tb ? 'bold' : 'normal').a); }
  if (!g.result) continue;
  const t = [tb, 1 - tb].map(x => g.result.teams[x]);
  console.log(JSON.stringify({ a: +a, p: +p, A: t[0].total, B: t[1].total, As: t[0].seq, Ac: t[0].clean, Bs: t[1].seq, Bc: t[1].clean, out: g.result.out < 0 ? 0 : (g.result.out & 1) === tb ? 1 : 2 }));
}
