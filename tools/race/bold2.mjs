// Team A vs team B, each "memory:style" at the hard level (Monte-Carlo with a fixed number of samples). Seats swap every 4 rounds.
import * as E from '../../public/engine.js'; import { thinkWhy, CFG } from '../../bot.js';
const [, , A, B, rounds, samples] = process.argv; CFG.samples = +samples; const spec = x => x.split(':');
const R = { n: 0, diff: 0, sq: 0, big: [0, 0], seq: [0, 0], out: [0, 0], neg: [0, 0], pts: [0, 0] };
for (let k = 0; k < +rounds; k++) {
  const g = E.newGame(k & 3), ta = (k >> 2) & 1; g.scores = [Math.floor(Math.random() * 7000), Math.floor(Math.random() * 7000)];
  let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 700) { const s = g.turn, [mem, sty] = spec((s & 1) === ta ? A : B); E.act(g, s, thinkWhy(E.view(g, s), 100, 'hard', mem, sty).a); }
  if (!g.result) continue;
  const T = [ta, 1 - ta].map(t => g.result.teams[t]), d = T[0].total - T[1].total; R.n++; R.diff += d; R.sq += d * d;
  T.forEach((t, i) => { R.pts[i] += t.total; if (t.total >= 2000) R.big[i]++; if (t.total < 0) R.neg[i]++; R.seq[i] += t.seq; if (g.result.out >= 0 && (g.result.out & 1) === (i ? 1 - ta : ta)) R.out[i]++; });
}
console.log(JSON.stringify(R));
