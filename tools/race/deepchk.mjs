import * as E from '../../public/engine.js'; import { decide, coachPre, coachPick, coachFill, moveIndex } from '../../bot.js';
for (let k = 0; k < 40; k++) {
  const g = E.newGame(k & 3); for (let t = 0; t < 14 && (g.phase === 'draw' || g.phase === 'play'); t++) E.act(g, g.turn, decide(E.view(g, g.turn)));
  if (g.phase !== 'play' || g.hands[g.turn].length < 6) continue;
  const v = JSON.parse(JSON.stringify(E.view(g, g.turn))), t0 = Date.now(), pre = coachPre(v, 6000); pre.v = v;
  const n1 = pre.ph.filter(x => x === 1).length, n2 = pre.ph.filter(x => x === 2).length;
  console.log(`study ${Date.now() - t0} ms: ${pre.k} deals (${n1} cut, ${n2} full), moves left in the race ${pre.alive.length}/${pre.n}`);
  const dropped = [...Array(pre.n).keys()].find(i => !pre.alive.includes(i) && pre.cands[i][0].type === 'discard');
  const a = pre.cands[dropped ?? 0][0]; let t1 = Date.now();
  if (dropped != null) { const f = coachFill(pre, dropped); console.log(`filled in the dropped move: ${Date.now() - t1} ms, ${f.col.filter(x => !Number.isNaN(x)).length} values`); }
  const x = coachPick(v, pre, a); console.log('verdict:', x ? `${x.verdict} ${x.gain}±${x.se} [${x.why.map(w => w.k)}]` : 'none (nothing concrete)');
  break;
}
