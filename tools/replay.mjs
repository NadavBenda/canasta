// Replay a saved round move by move, showing the hands of the people at every decision.
// Usage: node tools/replay.mjs ARCHIVE.jsonl [code] [round]     (without code/round: lists what can be replayed)
import fs from 'node:fs'; import * as E from '../public/engine.js';
const [, , file, code, round] = process.argv;
const N = { 0: 'JK', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }, S = '♠♥♦♣';
const nm = c => (E.RANK[c] === 0 ? 'JK' : (N[E.RANK[c]] ?? E.RANK[c]) + S[E.SUIT[c]]);
const recs = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.deal);
if (!code) { for (const r of recs) console.log(r.code, 'round', r.round, r.at, r.seats.map(s => s || 'bot').join(' / ')); process.exit(0); }
const rec = recs.filter(r => r.code === code && String(r.round) === String(round)).pop();
if (!rec) { console.log('no such round with a recorded deal'); process.exit(1); }
const who = s => rec.seats[s] || 'bot' + s;
E.replayRound(rec, (g, e) => {
  const t = e.t === 'discard' ? `throws ${nm(e.card)}` : e.t === 'draw' ? 'draws' : e.t === 'take' ? `takes the pile (${e.num})` : `lays down ${e.cards.map(nm).join(' ')}`;
  const line = `${String(g.turns).padStart(3)} ${who(e.seat).padEnd(6)} ${t}`;
  console.log(rec.seats[e.seat] ? `${line}\n      hand: ${g.hands[e.seat].map(nm).join(' ')}` : line);
});
