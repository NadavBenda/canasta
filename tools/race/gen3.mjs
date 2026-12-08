// Like gen.mjs, but every simulation also records the evaluated position after H moves (a truncated simulation is a prefix of the full one).
import fs from 'node:fs'; import * as E from '../../public/engine.js'; import { decide, DEFAULTS, _internal as I } from '../../bot.js'; import { feats } from './value.mjs';
const W = JSON.parse(fs.readFileSync('/tmp/exp/valuew.json')), HS = [8, 16, 24, 32, 40, 48];
const [, , out, nPos, nDeals, seed] = process.argv; let s = +seed; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const value = (g, T) => g.scores[T] - g.scores[1 - T] + (g.phase === 'gameOver' ? (g.winner === T ? 1500 : -1500) : 0);
const evalPos = (g, T) => value(g, T) + feats(g, T).reduce((a, x, i) => a + x * W[i], 0); // running total so far + predicted rest of the round
function sim(base, seat, act) {
  const g = I.clone(base), T = seat & 1, row = new Array(HS.length + 2).fill(null); E.act(g, seat, act); let m = 0, guard = 0;
  while (g.phase === 'draw' || g.phase === 'play') {
    const k = HS.indexOf(m); if (k >= 0) row[1 + k] = evalPos(g, T);
    if (++guard > 900) break; E.act(g, g.turn, decide(E.view(g, g.turn), DEFAULTS)); m++;
  }
  const fin = (g.phase === 'draw' || g.phase === 'play') ? evalPos(g, T) : value(g, T);
  row[0] = fin; for (let k = 0; k < HS.length; k++) if (row[1 + k] === null) row[1 + k] = fin; row[HS.length + 1] = m; return row;
}
let made = 0;
while (made < +nPos) {
  const g = E.newGame(Math.floor(rnd() * 4)); g.scores = [Math.floor(rnd() * 9000), Math.floor(rnd() * 9000)]; g.round = 1 + Math.floor(rnd() * 10);
  const stopAt = 2 + Math.floor(rnd() * 40); let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 400) { if (g.phase === 'play' && g.turns >= stopAt && g.hands[g.turn].length >= 4) break; E.act(g, g.turn, decide(E.view(g, g.turn))); }
  if (g.phase !== 'play') continue;
  const a0 = decide(E.view(g, g.turn)); if (a0.type === 'meld') { try { E.act(g, g.turn, a0); } catch { continue; } }
  if (g.phase !== 'play' || g.hands[g.turn].length < 3) continue;
  const v = JSON.parse(JSON.stringify(E.view(g, g.turn))), seen = new Set(), cands = [];
  for (const c of v.hand) { const k = I.cardKey(c); if (!seen.has(k)) { seen.add(k); cands.push({ type: 'discard', card: c }); } }
  const xs = [], t0 = Date.now();
  for (let d = 0; d < +nDeals; d++) { const base = I.sample(v); xs.push(cands.map(c => { try { return sim(base, v.seat, c); } catch { return null; } })); }
  fs.appendFileSync(out, JSON.stringify({ hs: HS, cands: cands.map(c => c.card), xs }) + '\n');
  made++; process.stderr.write(`pos ${made} ${cands.length} cands ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
}
