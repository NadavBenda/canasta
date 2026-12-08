import * as E from '../../public/engine.js'; import { decide, coachPre, RACE } from '../../bot.js';
RACE.z = 0; let tot = 0, ms = 0, n = 0;
for (let k = 0; k < 40 && n < 10; k++) {
  const g = E.newGame(k & 3); let guard = 0; const stopAt = 5 + (k * 7) % 30;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 300) { if (g.phase === 'play' && g.turns >= stopAt && g.hands[g.turn].length >= 5) break; E.act(g, g.turn, decide(E.view(g, g.turn))); }
  if (g.phase !== 'play') continue;
  const v = JSON.parse(JSON.stringify(E.view(g, g.turn))), t0 = Date.now(), r = coachPre(v, 2000); const dt = Date.now() - t0;
  const roll = r.cnt.reduce((a, b) => a + b, 0); tot += roll; ms += dt; n++;
}
console.log(`positions ${n}: ${(ms / tot).toFixed(2)} ms per simulation in the coach (incl. drawing the hidden cards) -> ${Math.round(tot / (ms / 1000))} per second`);
