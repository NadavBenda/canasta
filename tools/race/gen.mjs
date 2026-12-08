// Make decision points from simulated games and record, for every deal, the result of every possible throw.
import fs from 'node:fs'; import * as E from '../../public/engine.js'; import { decide, DEFAULTS, _internal as I } from '../../bot.js';
const [, , out, nPos, nDeals, seed] = process.argv; let s = +seed;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const W = { write: s => fs.appendFileSync(out, s), end() {} };
let made = 0;
while (made < +nPos) {
  const g = E.newGame(Math.floor(rnd() * 4)); g.scores = [Math.floor(rnd() * 9000), Math.floor(rnd() * 9000)]; g.round = 1 + Math.floor(rnd() * 10);
  const stopAt = 2 + Math.floor(rnd() * 40); let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 400) {
    if (g.phase === 'play' && g.turns >= stopAt && g.hands[g.turn].length >= 4) break;
    E.act(g, g.turn, decide(E.view(g, g.turn)));
  }
  if (g.phase !== 'play') continue;
  // lay down what the medium player would, then judge the throw
  const v0 = E.view(g, g.turn); const a0 = decide(v0); if (a0.type === 'meld') { try { E.act(g, g.turn, a0); } catch { continue; } }
  if (g.phase !== 'play' || g.hands[g.turn].length < 3) continue;
  const v = JSON.parse(JSON.stringify(E.view(g, g.turn))), seen = new Set(), cands = [];
  for (const c of v.hand) { const k = I.cardKey(c); if (!seen.has(k)) { seen.add(k); cands.push([{ type: 'discard', card: c }]); } }
  const xs = [], t0 = Date.now();
  for (let d = 0; d < +nDeals; d++) {
    const base = I.sample(v), row = [];
    for (const c of cands) { let r; try { r = I.rolloutStats(I.clone(base), v.seat, c, DEFAULTS).x; } catch (e) { r = null; } row.push(r); }
    xs.push(row);
  }
  W.write(JSON.stringify({ seat: v.seat, scores: v.scores, pile: v.pile.length, hand: v.hand.length, cands: cands.map(c => c[0].card), ms: (Date.now() - t0) / (+nDeals * cands.length), xs }) + '\n');
  made++; process.stderr.write(`pos ${made} ${cands.length} cands ${((Date.now() - t0) / (+nDeals * cands.length)).toFixed(2)} ms/rollout\n`);
}
W.end();
