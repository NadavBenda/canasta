// Two throws on the same deal, every move recorded to the end of the round: where and why do the two games part?
import * as E from '../../public/engine.js'; import { decide, DEFAULTS, _internal as I } from '../../bot.js';
let s = 99; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const key = a => a.type === 'discard' ? 'D' + I.cardKey(a.card) : a.type === 'draw' ? 'draw' : a.type[0] + JSON.stringify(a.ops.map(o => [o.to ?? null, o.cards.map(I.cardKey).sort()]));
function play(base, seat, first) {
  const g = I.clone(base), team = seat & 1, acts = [];
  E.act(g, seat, first); acts.push({ s: seat, k: key(first), t: first.type });
  let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 900) { const a = decide(E.view(g, g.turn)); acts.push({ s: g.turn, k: key(a), t: a.type }); E.act(g, g.turn, a); }
  const val = g.scores[team] - g.scores[1 - team] + (g.phase === 'gameOver' ? (g.winner === team ? 1500 : -1500) : 0);
  return { g, acts, val };
}
const C = { same: [], heldOnly: [], diverged: [] }, cause = {}, takeAfter = { thrown: 0, n: 0 }, firstAt = [];
let pos = 0;
while (pos < 30) {
  const g = E.newGame(Math.floor(rnd() * 4)); g.scores = [Math.floor(rnd() * 8000), Math.floor(rnd() * 8000)];
  const stopAt = 3 + Math.floor(rnd() * 35); let guard = 0;
  while ((g.phase === 'draw' || g.phase === 'play') && guard++ < 400) { if (g.phase === 'play' && g.turns >= stopAt && g.hands[g.turn].length >= 5) break; E.act(g, g.turn, decide(E.view(g, g.turn))); }
  if (g.phase !== 'play') continue;
  const v = JSON.parse(JSON.stringify(E.view(g, g.turn))), seat = v.seat;
  const a1 = decide(v); if (a1.type !== 'discard') continue;
  const others = v.hand.filter(c => I.cardKey(c) !== I.cardKey(a1.card)); if (!others.length) continue;
  const c2 = others[Math.floor(rnd() * others.length)]; pos++;
  for (let d = 0; d < 300; d++) {
    const base = I.sample(v), A = play(base, seat, a1), B = play(base, seat, { type: 'discard', card: c2 }), diff = A.val - B.val;
    // the first move (after the two different throws) where the two games differ
    let i = 1; while (i < A.acts.length && i < B.acts.length && A.acts[i].k === B.acts[i].k && A.acts[i].s === B.acts[i].s) i++;
    const ended = i >= A.acts.length && i >= B.acts.length;
    const handsSame = A.g.result && B.g.result && A.g.result.hands.every((h, k) => k === seat || JSON.stringify(h.slice().sort()) === JSON.stringify(B.g.result.hands[k].slice().sort()));
    const tableSame = JSON.stringify(A.g.melds.map(t => t.map(m => m.cards.length))) === JSON.stringify(B.g.melds.map(t => t.map(m => m.cards.length)));
    if (diff === 0) C.same.push(diff); else if (handsSame && tableSame) C.heldOnly.push(diff); else C.diverged.push(diff);
    if (!ended && diff !== 0) {
      const x = A.acts[i], y = B.acts[i]; let why;
      if (!x || !y) why = 'the round ended in one game only';
      else if (x.s !== y.s) why = 'a different player was on turn';
      else if ((x.t === 'take') !== (y.t === 'take')) why = (x.s === ((seat + 1) & 3) && i === 1) ? 'the next player took the pile right after the throw (one game only)' : 'someone took the pile in one game only';
      else if (x.t === 'discard' && y.t === 'discard') why = x.s === seat ? 'the same player threw a different card later' : 'another player threw a different card';
      else if (x.t === 'meld' || y.t === 'meld') why = 'a different meld';
      else why = 'other';
      cause[why] = (cause[why] || 0) + 1; firstAt.push(i);
    }
  }
}
const N = C.same.length + C.heldOnly.length + C.diverged.length, sd = a => { const m = a.reduce((p, q) => p + q, 0) / a.length; return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / a.length); };
console.log(`games compared: ${N} (30 decision points × 300 deals)`);
console.log(`same result exactly: ${(100 * C.same.length / N).toFixed(1)}%`);
console.log(`same game, only the card left in hand differs: ${(100 * C.heldOnly.length / N).toFixed(1)}%  sd ${Math.round(sd(C.heldOnly))}, values: ${[...new Set(C.heldOnly.map(Math.abs))].sort((a, b) => a - b).slice(0, 12).join(', ')}`);
console.log(`games went different ways: ${(100 * C.diverged.length / N).toFixed(1)}%  sd ${Math.round(sd(C.diverged))}`);
const tc = Object.values(cause).reduce((a, b) => a + b, 0);
console.log('first difference between the two games (when the results differ):'); for (const [k, v] of Object.entries(cause).sort((a, b) => b[1] - a[1])) console.log(`   ${(100 * v / tc).toFixed(1)}%  ${k}`);
firstAt.sort((a, b) => a - b); console.log(`moves until the first difference: median ${firstAt[firstAt.length >> 1]}, 25% ${firstAt[Math.floor(firstAt.length * .25)]}, 75% ${firstAt[Math.floor(firstAt.length * .75)]}`);
