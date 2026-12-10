// New "hard" (cut simulations, thinks during the pause, wait-k options) vs the old "hard", thinking times scaled by S. Seats swap every 4 rounds.
import * as E from './new/public/engine.js'; import * as NEW from './new/bot.js'; import * as OLD from './code/bot.js';
const [, , rounds, S] = process.argv, s = +S;
const R = { n: 0, diff: 0, sq: 0, pts: [0, 0], out: [0, 0] };
for (let k = 0; k < +rounds; k++) {
  const g = E.newGame(k & 3), tn = (k >> 2) & 1; g.scores = [Math.floor(Math.random() * 7000), Math.floor(Math.random() * 7000)];
  let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 700) {
    const seat = g.turn, v = E.view(g, seat), isNew = (seat & 1) === tn;
    const a = isNew ? NEW.thinkWhy(v, (v.phase === 'draw' ? 1100 : 2200) * s, 'hard', 'good').a : OLD.thinkWhy(v, 900 * s, 'hard', 'good').a;
    E.act(g, seat, a);
  }
  if (!g.result) continue;
  const T = [tn, 1 - tn].map(t => g.result.teams[t]), d = T[0].total - T[1].total; R.n++; R.diff += d; R.sq += d * d;
  T.forEach((t, i) => { R.pts[i] += t.total; if (g.result.out >= 0 && (g.result.out & 1) === (i ? 1 - tn : tn)) R.out[i]++; });
}
console.log(JSON.stringify(R));
