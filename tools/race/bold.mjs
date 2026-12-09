// Bold bots (one team) vs normal bots (the other team), at a given level. Seats swap every round.
import * as E from '../../public/engine.js'; import { thinkWhy, CFG } from '../../bot.js';
const [, , level, rounds, samples] = process.argv; CFG.samples = +samples || 0;
const R = { n: 0, diff: 0, sq: 0, big: [0, 0], seq: [0, 0], clean: [0, 0], out: [0, 0], pts: [0, 0], turns: 0, neg: [0, 0] };
for (let k = 0; k < +rounds; k++) {
  const g = E.newGame(k & 3), bold = (k >> 2) & 1; g.scores = [Math.floor(Math.random() * 7000), Math.floor(Math.random() * 7000)];
  let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 700) { const s = g.turn; const { a } = thinkWhy(E.view(g, s), 100, level, 'human', (s & 1) === bold ? 'bold' : 'normal'); E.act(g, s, a); }
  if (!g.result) continue;
  const T = [bold, 1 - bold].map(t => g.result.teams[t]), d = T[0].total - T[1].total; R.n++; R.diff += d; R.sq += d * d; R.turns += g.turns;
  T.forEach((t, i) => { R.pts[i] += t.total; if (t.total >= 2000) R.big[i]++; if (t.total < 0) R.neg[i]++; R.seq[i] += t.seq; R.clean[i] += t.clean; if (g.result.out >= 0 && (g.result.out & 1) === (i ? 1 - bold : bold)) R.out[i]++; });
}
console.log(JSON.stringify(R));
