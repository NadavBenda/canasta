import * as E from './public/engine.js'; import { decide, DEFAULTS } from './bot.js';
export function play(pol, maxRounds = 60) { // pol: [f0,f1,f2,f3]
  const st = { rounds: 0, turns: 0, out: 0, can: [0, 0], seq: 0, clean: 0, dirty: 0, takes: 0, pileSum: 0, noCan: 0, resh: 0, capped: 0, freeze: 0 };
  const g = E.newGame();
  while (g.phase !== 'gameOver' && st.rounds < maxRounds) {
    if (g.phase === 'roundEnd') { E.startRound(g); continue; }
    const s = g.turn, a = pol[s](E.view(g, s));
    if (a.type === 'take') { st.takes++; st.pileSum += g.pile.length; }
    if (a.type === 'discard' && E.isWild(a.card)) st.freeze++;
    try { E.act(g, s, a); } catch (e) { e.message += ' ' + JSON.stringify(a) + ' ' + g.phase; throw e; }
    const n = g.stock.length + g.pile.length + g.hands.flat().length + g.melds.flat().reduce((x, m) => x + m.cards.length, 0) + g.red3.flat().length;
    const all = new Set([...g.stock, ...g.pile, ...g.hands.flat(), ...g.melds.flat().flatMap(m => m.cards), ...g.red3.flat()]);
    if (n !== E.DECK || all.size !== E.DECK) throw new Error('cards lost ' + n + ' ' + all.size);
    for (const m of g.melds.flat()) if (!E.classify(m.cards)) throw new Error('bad meld');
    if (g.result && (g.phase === 'roundEnd' || g.phase === 'gameOver')) {
      st.rounds++; st.turns += g.turns; st.resh += g.reshuffles; if (g.result.out >= 0) st.out++; else st.capped++;
      for (const t of g.result.teams) { st.seq += t.seq; st.clean += t.clean; st.dirty += t.dirty; if (!t.canasta) st.noCan++; }
    }
  }
  return { g, st };
}
export function match(A, B, n) { // A vs B, alternating teams
  let w = 0, diff = 0, rn = 0, rs = 0, rq = 0, tot = {}, errs = {}, t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const a = i & 1; const pol = [0, 1, 2, 3].map(s => ((s & 1) === a ? A : B));
    let r; try { r = play(pol); } catch (e) { if (!e.rule) throw e; errs[e.message.slice(0, 60)] = (errs[e.message.slice(0, 60)] || 0) + 1; globalThis.lastErr = e; continue; }
    if (r.g.winner === a) w++; diff += r.g.scores[a] - r.g.scores[1 - a];
    for (const h of r.g.history) { const d = h.pts[a] - h.pts[1 - a]; rn++; rs += d; rq += d * d; }
    for (const k in r.st) if (typeof r.st[k] === 'number') tot[k] = (tot[k] || 0) + r.st[k];
  }
  const mean = rs / rn, se = Math.sqrt((rq / rn - mean * mean) / rn);
  return { perRound: mean.toFixed(0) + '±' + se.toFixed(0), win: w / n, diff: Math.round(diff / n), ms: Date.now() - t0, tot, errs };
}
if (process.argv[1]?.endsWith('sim.js')) {
  const f = v => decide(v), N = +process.argv[2] || 100;
  const r = match(f, f, N); console.log(r); const t = r.tot;
  console.log('per round: turns', t.turns / t.rounds, 'takes', t.takes / t.rounds, 'pile', t.pileSum / t.takes, 'seq', t.seq / t.rounds, 'clean', t.clean / t.rounds, 'dirty', t.dirty / t.rounds, 'noCan', t.noCan / t.rounds, 'freeze', t.freeze / t.rounds, 'rounds/game', t.rounds / N);
  if (globalThis.lastErr) console.log(globalThis.lastErr);
}
