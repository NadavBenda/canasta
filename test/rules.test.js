import test from 'node:test'; import assert from 'node:assert/strict'; import * as E from '../public/engine.js';
const id = (r, s, d = 0) => (r === 0 ? 104 + s : d * 52 + s * 13 + r - 2); // suits: 0♠ 1♥ 2♦ 3♣
function game(o = {}) {
  const g = E.newGame(0); g.turn = 0; g.phase = 'play'; g.pile = []; g.red3 = [[], []]; g.known = [[], [], [], []];
  return Object.assign(g, o);
}
const K = n => Array.from({ length: n }, (_, i) => id(13, i % 4, i >> 2)), err = (f, re) => assert.throws(f, re);
test('deal: starter 15, others 14, no pile', () => { const g = E.newGame(2); assert.deepEqual(g.hands.map(h => h.length), [14, 14, 15, 14]); assert.equal(g.pile.length, 0); assert.equal(g.phase, 'play'); });
test('card values', () => { const v = (r) => E.VAL[id(r, 0)]; assert.deepEqual([0, 2, 14, 8, 7, 3].map(v), [50, 20, 20, 10, 5, 5]); });
test('wilds always fewer than naturals, also beyond 7', () => {
  const w = [id(0, 0), id(0, 1), id(2, 1), id(2, 2), id(2, 0)];
  assert.ok(E.classify([...K(2), w[0]])); assert.equal(E.classify([K(1)[0], w[0], w[1]]), null);
  assert.ok(E.classify([...K(4), ...w.slice(0, 3)])); assert.equal(E.classify([...K(3), ...w.slice(0, 3)]), null);
  assert.ok(E.classify([...K(6), ...w]));
});
test('threes never meld', () => assert.equal(E.classify([id(3, 0), id(3, 3), id(3, 0, 1)]), null));
test('runs: one suit, 4..A, no wilds', () => {
  assert.equal(E.classify([id(12, 1), id(13, 1), id(14, 1)]).type, 'seq');
  for (const c of [[id(14, 1), id(4, 1), id(5, 1)], [id(4, 1), id(5, 1), id(0, 0)], [id(4, 1), id(5, 1), id(6, 2)], [id(3, 0), id(4, 0), id(5, 0)], [id(2, 0), id(4, 0), id(5, 0)]]) assert.equal(E.classify(c), null);
});
test('canasta bonuses', () => {
  const run = [4, 5, 6, 7, 8, 9, 10].map(r => id(r, 1)), b = (type, cards) => E.meldBonus({ type, cards });
  assert.deepEqual([b('seq', run), b('set', K(7)), b('set', [...K(6), id(2, 0)]), b('set', [...K(7), id(2, 0)]), b('set', K(6))], [1500, 500, 300, 300, 0]);
});
test('opening minimum by score; full run exempt', () => {
  for (const [s, m] of [[-300, 50], [-5, 50], [0, 50], [1495, 50], [1500, 90], [2995, 90], [3000, 120], [4995, 120], [5000, 150], [9000, 150]]) assert.equal(E.RULES.minMeld(s), m);
  const run = [4, 5, 6, 7, 8, 9, 10].map(r => id(r, 1)); let g = game({ scores: [3000, 0] });
  g.hands[0] = [...run, id(9, 0), id(9, 2)]; E.meld(g, 0, [{ cards: run }]); assert.equal(g.melds[0].length, 1);
  g = game({ scores: [0, 0] }); g.hands[0] = [...K(3), id(9, 0), id(9, 2), id(5, 0)]; err(() => E.meld(g, 0, [{ cards: K(3) }]), /לפחות 50/);
});
test('taking the pile: natural pair, +1 per wild in pile', () => {
  const mk = (pile, hand) => { const g = game({ phase: 'draw', pile }); g.melds[0] = [{ id: 900, type: 'set', rank: 9, cards: [id(9, 0), id(9, 1), id(9, 2)] }]; g.hands[0] = hand; return g; };
  const t = (g, cards) => E.takePile(g, 0, [{ cards }]), top = id(13, 0, 1);
  err(() => t(mk([id(5, 0), top], [K(1)[0], id(2, 0), id(7, 0), id(6, 0)]), [K(1)[0], id(2, 0)]), /2 קלפים/);
  let g = mk([id(5, 0), top], [...K(2), id(7, 0)]); t(g, K(2)); assert.ok(g.hands[0].includes(id(5, 0))); assert.equal(g.pile.length, 0);
  g = mk([id(2, 0), top], [...K(3), id(7, 0)]); err(() => t(g, K(2)), /3 קלפים/); t(g, K(3));
  g = mk([id(2, 0), id(0, 0), top], [...K(4), id(7, 0)]); err(() => t(g, K(3)), /4 קלפים/); t(g, K(4));
  err(() => t(mk([id(3, 0)], K(4)), K(2)), /חוסם/);
  err(() => t(mk([id(5, 0), id(2, 0)], K(4)), K(2)), /ג׳וקר/);
  err(() => t(mk([id(9, 3)], [id(9, 0, 1), ...K(3)]), [id(9, 0, 1)]), /./);
});
test('pile for a run only when it completes 7 from hand', () => {
  const run = [4, 5, 6, 7, 8, 9].map(r => id(r, 1)), g = game({ phase: 'draw', pile: [id(12, 0), id(10, 1)] });
  g.hands[0] = [...run, id(6, 0), id(7, 0)]; err(() => E.takePile(g, 0, [{ cards: run.slice(3) }]), /עולה/); E.takePile(g, 0, [{ cards: run }]); assert.equal(g.melds[0][0].type, 'seq');
});
test('going out needs a canasta and a final discard', () => {
  let g = game(); g.melds[0] = [{ id: 1, type: 'set', rank: 13, cards: K(6) }]; const k7 = id(13, 2, 1); g.hands[0] = [k7, id(13, 3, 1)];
  err(() => E.meld(g, 0, [{ to: 1, cards: g.hands[0].slice() }]), /לזרוק/); E.meld(g, 0, [{ to: 1, cards: [k7] }]); E.discard(g, 0, id(13, 3, 1));
  assert.equal(g.result.out, 0); assert.equal(g.result.teams[0].out, 300);
  g = game(); g.hands[0] = [id(5, 0)]; g.melds[0] = [{ id: 1, type: 'set', rank: 13, cards: K(3) }]; err(() => E.discard(g, 0, id(5, 0)), /בלי קנסטה/);
});
test('no canasta: table, hand and red threes negative', () => {
  const g = game(); g.melds[0] = [{ id: 1, type: 'set', rank: 13, cards: K(3) }]; g.hands[0] = [id(5, 0)]; g.hands[2] = [id(0, 0)];
  g.red3[0] = [id(3, 1)]; assert.equal(E.scoreTeam(g, 0, -1).total, -30 - 55 - 100); g.red3[0] = [1, 2, 3, 4]; assert.equal(E.scoreTeam(g, 0, -1).total, -30 - 55 - 800);
  g.melds[0] = [{ id: 1, type: 'set', rank: 13, cards: K(7) }]; assert.equal(E.scoreTeam(g, 0, 0).total, 500 + 70 + 800 + 300 - 55);
});
test('empty stock: pile reshuffled', () => { const g = game({ phase: 'draw', stock: [], pile: [id(5, 0), id(6, 0), id(7, 0)] }); const n = g.hands[0].length; E.draw(g, 0); assert.equal(g.hands[0].length, n + 1); assert.equal(g.stock.length, 2); });
test('two runs of one suit stay separate', () => { const g = game(), q = a => a.map(r => id(r, 1)); g.melds[0] = [{ id: 1, type: 'seq', suit: 1, cards: q([4, 5, 6]) }, { id: 2, type: 'seq', suit: 1, cards: q([8, 9, 10]) }];
  g.hands[0] = [id(7, 1), id(7, 0), id(9, 0)]; E.meld(g, 0, [{ to: 1, cards: [id(7, 1)] }]); assert.deepEqual(g.melds[0].map(m => m.cards.length), [4, 3]); });
test('a view never leaks other hands', () => { const g = E.newGame(0), v = E.view(g, 1); assert.ok(!('hands' in v)); assert.equal(typeof v.stock, 'number'); });
test('a long round can be replayed without scoring', () => { const g = E.newGame(1), st = g.starter; g.scores = [700, 200]; g.turns = 10; err(() => E.restartRound(g), /ארוך/);
  g.turns = E.RULES.longTurns; E.restartRound(g); assert.equal(g.starter, st); assert.equal(g.round, 1); assert.deepEqual(g.scores, [700, 200]); assert.equal(g.turns, 0); assert.equal(g.history.length, 0); assert.equal(g.hands[st].length, 15); });
test('first meld via the pile: other groups laid in the same turn count', () => {
  const g = game({ phase: 'draw', pile: [id(5, 0), id(6, 0, 1)], scores: [0, 0] }); g.hands[0] = [id(6, 0), id(6, 1), ...K(3), id(9, 0), id(8, 0), id(2, 0)];
  err(() => E.takePile(g, 0, [{ cards: [id(6, 0), id(6, 1)] }]), /לפחות 50 נקודות \(יש 15\)/);
  err(() => E.takePile(g, 0, [{ cards: [id(6, 0), id(6, 1)] }, { cards: K(3) }]), /יש 45/);
  E.takePile(g, 0, [{ cards: [id(6, 0), id(6, 1)] }, { cards: [...K(3), id(2, 0)] }]);
  assert.equal(g.melds[0].length, 2); const e = g.log.at(-1); assert.equal(e.t, 'take'); assert.equal(e.ops.length, 2); assert.ok(e.n > 0); });
test('deck: exactly two jokers', () => { const g = E.newGame(0), all = [...g.stock, ...g.hands.flat(), ...g.red3.flat()]; assert.equal(all.length, 106); assert.equal(all.filter(c => E.RANK[c] === 0).length, 2); assert.equal(all.filter(c => E.RANK[c] === 2).length, 8); });
test('a closed rising canasta takes no more cards, and is never longer than 7', () => {
  const q = a => a.map(r => id(r, 1)), g = game(); g.melds[0] = [{ id: 1, type: 'seq', suit: 1, cards: q([4, 5, 6, 7, 8, 9, 10]) }]; g.hands[0] = [id(11, 1), id(5, 0), id(6, 0)];
  err(() => E.meld(g, 0, [{ to: 1, cards: [id(11, 1)] }]), /סגורה/);
  g.melds[0] = [{ id: 1, type: 'seq', suit: 1, cards: q([4, 5, 6, 7, 8, 9]) }]; g.hands[0] = [id(10, 1), id(11, 1), id(5, 0), id(6, 0)];
  err(() => E.meld(g, 0, [{ to: 1, cards: q([10, 11]) }]), /בדיוק 7/); E.meld(g, 0, [{ to: 1, cards: [id(10, 1)] }]); assert.equal(g.melds[0][0].cards.length, 7);
  const h = game(); h.hands[0] = [...q([4, 5, 6, 7, 8, 9, 10, 11]), id(5, 0), id(6, 0)]; err(() => E.meld(h, 0, [{ cards: q([4, 5, 6, 7, 8, 9, 10, 11]) }]), /בדיוק 7/); });
test('human-like memory: keeps relevant cards, forgets others over time, stays consistent', async () => {
  const { humanMemory, decide } = await import('../bot.js');
  let kept = 0, total = 0, relKept = 0, relTotal = 0, same = true;
  for (let k = 0; k < 200; k++) {
    const g = E.newGame(); let steps = 80;
    while ((g.phase === 'draw' || g.phase === 'play') && steps-- > 0) E.act(g, g.turn, decide(E.view(g, g.turn)));
    if (!(g.phase === 'draw' || g.phase === 'play')) continue;
    const v = E.view(g, g.turn), h = humanMemory(v), h2 = humanMemory(E.view(g, g.turn));
    if (JSON.stringify(h.known) !== JSON.stringify(h2.known)) same = false;
    const ranks = new Set(v.hand.map(c => E.RANK[c]));
    for (let o = 0; o < 4; o++) if (o !== v.seat) for (const c of v.known[o]) { const rel = E.isWild(c) || ranks.has(E.RANK[c]); const in_ = h.known[o].includes(c); total++; kept += in_; if (rel) { relTotal++; relKept += in_; } }
    for (let o = 0; o < 4; o++) assert.ok(h.known[o].length <= (o === v.seat ? 99 : 6));
    assert.deepEqual(h.hand, v.hand); assert.equal(h.pile, v.pile);
  }
  assert.ok(same, 'the same moment gives the same memory');
  assert.ok(total > 50 && kept / total < 0.7, `forgets a good part: kept ${kept}/${total}`);
  assert.ok(relKept / relTotal > kept / total, `relevant cards are kept more: ${relKept}/${relTotal}`);
});
test('a finished round replays exactly from its record (deal, reshuffles, moves)', async () => {
  const { decide } = await import('../bot.js');
  let checked = 0;
  for (let k = 0; k < 40; k++) {
    const g = E.newGame(k & 3); g.scores = [k * 37, 1600]; const before = g.scores.slice();
    while (g.phase === 'draw' || g.phase === 'play') E.act(g, g.turn, decide(E.view(g, g.turn)));
    const rec = JSON.parse(JSON.stringify({ round: g.round, starter: g.starter, deal: g.deal, reshuffled: g.reshuffled, scoresBefore: before, log: g.log }));
    let steps = 0; const r = E.replayRound(rec, () => steps++);
    assert.deepEqual(r.result.teams.map(t => t.total), g.result.teams.map(t => t.total)); assert.deepEqual(r.result.hands, g.result.hands); assert.equal(r.result.out, g.result.out);
    checked++; if (g.reshuffles) checked += 0;
  }
  assert.equal(checked, 40);
});
test('going out, a wild goes to an open set before a closed clean canasta (keeps the 500)', async () => {
  const B = await import('../bot.js'), id = (r, s, d = 0) => d * 52 + s * 13 + r - 2, JK = 104;
  const g = E.newGame(0); g.turn = 0; g.phase = 'play';
  const Ks = [0, 1, 2, 3].map(s => id(13, s)).concat([0, 1, 2].map(s => id(13, s, 1)));
  g.melds = [[{ id: 1, type: 'set', rank: 13, cards: Ks }, { id: 2, type: 'set', rank: 5, cards: [id(5, 0), id(5, 1), id(5, 2)] }], [{ id: 3, type: 'set', rank: 9, cards: [id(9, 0, 1), id(9, 1, 1), id(9, 2, 1)] }]];
  g.hands[0] = [JK, id(5, 3), id(5, 0, 1), id(6, 1)]; g.nextMeld = 4;
  const ops = B.goOutOps(E.view(g, 0)); assert.ok(ops);
  E.meld(g, 0, ops); assert.equal(E.countWild(g.melds[0][0].cards), 0); assert.equal(E.scoreTeam(g, 0, 0).clean, 1);
});
test('stock and pile both empty: the round ends instead of getting stuck', () => {
  const g = E.newGame(0); g.melds = [[], []]; g.stock = []; g.pile = []; g.turn = 1; g.phase = 'draw'; g.hands[1] = [5];
  E.draw(g, 1); assert.equal(g.phase, 'roundEnd'); assert.equal(g.result.out, -1);
});
test('round story: fed piles, wilds and fitting cards left in hand', async () => {
  const { decide } = await import('../bot.js');
  for (let k = 0; k < 20; k++) {
    const g = E.newGame(k & 3);
    while (g.phase === 'draw' || g.phase === 'play') E.act(g, g.turn, decide(E.view(g, g.turn)));
    const s = E.roundStory(g), takes = g.log.filter(e => e.t === 'take');
    assert.equal(s.teams[0].takes + s.teams[1].takes, takes.length);
    for (const t of [0, 1]) for (const f of s.teams[t].fed) { assert.equal(f.seat & 1, t); assert.ok(f.n >= 8); }
    s.seats.forEach((x, i) => assert.equal(x.wilds, g.result.hands[i].filter(E.isWild).length));
  }
});
test('the best first meld with the pile is exact: the engine accepts it at that value', () => {
  let checked = 0;
  for (let k = 0; k < 600; k++) {
    const g = E.newGame(0); g.turn = 0; g.phase = 'draw'; g.melds = [[], []]; g.red3 = [[], []]; g.scores = [9000, 0];
    const deck = [...Array(E.DECK).keys()].filter(c => !E.isRed3(c)); E.shuffle(deck);
    const top = deck.find(c => !E.isWild(c) && !E.isThree(c)), rest = deck.filter(c => c !== top);
    g.hands[0] = rest.slice(0, 11 + (k % 15)); g.pile = [rest[40], rest[41], top];
    const m = E.maxOpen(g.hands[0], top, E.pileNeed(g.pile)); if (!m) continue;
    const ops = [{ cards: m.groups[0].filter(c => c !== top) }, ...m.groups.slice(1).map(cards => ({ cards }))];
    if (g.hands[0].length + 2 - ops.reduce((t, o) => t + o.cards.length, 0) < 2) continue;
    let v; try { E.takePile(g, 0, ops); v = E.sumVal(g.melds[0].flatMap(x => x.cards)); } catch (e) { const x = /\(יש (\d+)\)/.exec(e.message); assert.ok(x, e.message); v = +x[1]; }
    assert.equal(v, m.value); checked++;
  }
  assert.ok(checked > 100);
});
test('a round with a meld taken back (undo) still replays exactly', async () => {
  const { decide } = await import('../bot.js');
  let done = 0;
  for (let k = 0; k < 60 && done < 5; k++) {
    const g = E.newGame(k & 3), before = g.scores.slice(); let undone = false, snap = null;
    while (g.phase === 'draw' || g.phase === 'play') {
      const a = decide(E.view(g, g.turn)), s = g.turn; E.act(g, s, a);
      if ((a.type === 'draw' || a.type === 'take') && g.phase === 'play') snap = JSON.parse(JSON.stringify({ ...g, log: undefined }));
      if (a.type === 'meld' && !undone && g.phase === 'play' && snap) { // take it back, the way the server does
        const log = g.log, evN = g.evN; Object.assign(g, JSON.parse(JSON.stringify(snap))); g.log = log; g.evN = evN; E.note(g, { t: 'undo', seat: s }); undone = true;
      }
    }
    if (!undone) continue;
    const rec = JSON.parse(JSON.stringify({ round: g.round, starter: g.starter, deal: g.deal, reshuffled: g.reshuffled, scoresBefore: before, log: g.log }));
    const r = E.replayRound(rec);
    assert.deepEqual(r.result.teams.map(t => t.total), g.result.teams.map(t => t.total)); assert.deepEqual(r.result.hands, g.result.hands); done++;
  }
  assert.ok(done >= 3, 'rounds with an undo: ' + done);
});
test('coach: a better way to go out (close a canasta on the way) is found exactly', async () => {
  const { bestGoOut } = await import('../bot.js');
  const fours = [0, 1, 2, 3, 0, 1].map((s, i) => id(4, s, i >> 2)), Q = [id(12, 0), id(12, 3), id(12, 2), id(12, 0, 1)], d4 = id(4, 2, 1);
  const s = { seat: 0, hand: [...Q, d4], scores: [0, 0], nextMeld: 10, melds: [[{ id: 1, type: 'set', rank: 13, cards: K(7) }, { id: 2, type: 'set', rank: 4, cards: fours }], []] };
  const alt = bestGoOut(s, [{ type: 'meld', ops: [{ cards: Q }] }, { type: 'discard', card: d4 }]);
  assert.ok(alt && alt.closes.clean === 1, 'closes the red canasta of 4s');
  assert.equal(alt.pts, 500 + 5 - 10);
  assert.equal(alt.line.at(-1).type, 'discard'); assert.equal(E.RANK[alt.line.at(-1).card], 12);
  assert.equal(bestGoOut(s, alt.line), null, 'nothing better than the best');
});
