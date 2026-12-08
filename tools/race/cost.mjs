import * as E from '../../public/engine.js'; import { decide, _internal as I } from '../../bot.js';
let tS = 0, nS = 0, tM = 0, nM = 0, tC = 0, nC = 0;
for (let k = 0; k < 60; k++) {
  const g = E.newGame(k & 3); for (let t = 0; t < 10 + (k % 20) && (g.phase === 'draw' || g.phase === 'play'); t++) E.act(g, g.turn, decide(E.view(g, g.turn)));
  if (g.phase !== 'draw' && g.phase !== 'play') continue; const v = JSON.parse(JSON.stringify(E.view(g, g.turn)));
  for (let d = 0; d < 40; d++) {
    let t0 = performance.now(); const base = I.sample(v); tS += performance.now() - t0; nS++;
    t0 = performance.now(); const h = I.clone(base); tC += performance.now() - t0; nC++;
    t0 = performance.now(); let m = 0; while ((h.phase === 'draw' || h.phase === 'play') && m < 900) { E.act(h, h.turn, decide(E.view(h, h.turn))); m++; } tM += performance.now() - t0; nM += m;
  }
}
console.log(JSON.stringify({ sampleMs: +(tS / nS).toFixed(4), cloneMs: +(tC / nC).toFixed(4), moveMs: +(tM / nM).toFixed(4) }));
