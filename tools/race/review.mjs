// Replay the last game and re-derive each coach note with its full reasons, at the moment it was about.
import fs from 'node:fs'; import * as E from '../../public/engine.js'; import { coachPre, coachPick, coachEval } from '../../bot.js';
const sm = c => (c >= 104 ? 'JK' : (['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'][E.RANK[c]]) + '♠♥♦♣'[E.SUIT[c]]);
const recs = fs.readFileSync('/home/rooti/claude/canasta/data/archive.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.code === 's9exg');
const start = recs.map(r => r.round).lastIndexOf(1), game = recs.slice(start);
const melds = ms => ms.map(m => m.cards.map(sm).join('')).join(' | ') || '-';
for (const r of game) for (const note of r.coach || []) {
  if (note.seat !== 0 && note.seat !== 2) continue;
  let before = null, act = null, startV = null, acts = [];
  E.replayRound(r, (g, e) => {
    if (act) return;
    if (e.seat === note.seat && (e.t === 'draw' || e.t === 'take') && note.kind !== 'draw' && g.turns === note.turn - 1) { startV = JSON.parse(JSON.stringify(E.view(g, note.seat))); acts = []; }
    if (e.seat === note.seat && e.t === 'meld' && startV) acts.push({ type: 'meld', ops: e.ops.map(o => ({ to: o.id, cards: o.cards })) });
  });
  // the state right before the decision: replay again and stop just before the event
  const evs = r.log; let idx = -1;
  for (let i = 0; i < evs.length; i++) { const e = evs[i]; if (e.seat !== note.seat) continue;
    if (note.kind === 'draw' && (e.t === 'draw' || e.t === 'take')) { const k = evs.slice(0, i).filter(x => x.t === 'discard').length; if (k === note.turn) { idx = i; break; } }
    if (note.kind !== 'draw' && e.t === 'discard') { const k = evs.slice(0, i).filter(x => x.t === 'discard').length; if (k + 1 === note.turn) { idx = i; break; } } }
  if (idx < 0) { console.log('could not find', note); continue; }
  const part = { ...r, log: evs.slice(0, idx) }; const g = E.replayRound(part); const v = JSON.parse(JSON.stringify(E.view(g, note.seat))), e = evs[idx];
  act = e.t === 'discard' ? { type: 'discard', card: e.card } : e.t === 'draw' ? { type: 'draw' } : { type: 'take' };
  const T = note.seat & 1;
  console.log(`\n### round ${r.round} turn ${note.turn} seat ${note.seat} (${r.seats[note.seat]}) ${note.kind}: saved ${note.verdict} ${note.gain}±${note.se} [${note.why}]`);
  console.log(`   hand: ${v.hand.map(sm).join(' ')} | pile ${v.pile.length} top ${v.pile.length ? sm(v.pile.at(-1)) : '-'} | scores ${v.scores} min ${E.RULES.minMeld(v.scores[T])}`);
  console.log(`   us: ${melds(v.melds[T])}\n   them: ${melds(v.melds[1 - T])} | counts ${v.counts}`);
  console.log(`   did: ${e.t}${e.card != null ? ' ' + sm(e.card) : ''}${e.t === 'take' ? ' (' + e.num + ' cards)' : ''}`);
  let x = null;
  if (note.kind === 'turn' && startV) { const res = coachEval(v, act, 4000, undefined, () => false, { start: startV, acts, turnOnly: true }); x = res && res[0]; }
  else if (note.kind !== 'turn') { const pre = coachPre(v, 3000); if (pre) { pre.v = v; x = coachPick(v, pre, act.type === 'take' ? { type: 'take' } : act); } }
  if (!x) { console.log('   now: no note'); continue; }
  const strip = w => JSON.stringify(w, (k, val) => (k === 'f' || k === 'fb' || k === 'fg' ? (val ? { known: val.known, knownAgo: val.knownAgo, threwAgo: val.threwAgo, passedAgo: val.passedAgo, out: val.out } : val) : Array.isArray(val) && typeof val[0] === 'number' && val.length > 1 && k !== 'groups' ? val.map(sm) : k === 'card' || k === 'gc' || k === 'risky' || k === 'top' ? (val != null ? sm(val) : val) : val));
  console.log(`   now: ${x.verdict} ${x.gain}±${x.se} best=${x.best?.a.type}${x.best?.a.card != null ? ' ' + sm(x.best.a.card) : ''}`);
  for (const w of x.why) console.log('     why', strip(w));
}
