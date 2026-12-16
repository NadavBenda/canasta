// Canasta rules engine (house rules). Pure; shared by server, bots and client.
// Card ids: 0..103 naturals/twos/threes of two decks, 104..107 jokers.
export const DECK = 106; // two decks + two jokers (ids 104,105); rounds dealt before this change used 108
export const SUITS = ['S', 'H', 'D', 'C'];
export const RULES = {
  target: 10000, deal: 14,
  goOutBonus: 300, cleanBonus: 500, dirtyBonus: 300, seqBonus: 1500,
  red3: 100, red3All: 800,
  minMeld: s => (s < 1500 ? 50 : s < 3000 ? 90 : s < 5000 ? 120 : 150),
  longTurns: 50, // mean 28.3 + 2*sd 10.8 over 4000 simulated rounds: offer to replay the round
  maxTurns: 600, // safety valve: a round that cannot end is scored with no go-out bonus
};
export const RANK = new Int8Array(108), SUIT = new Int8Array(108), VAL = new Int16Array(108);
for (let i = 0; i < 108; i++) {
  if (i >= 104) { RANK[i] = 0; SUIT[i] = -1; VAL[i] = 50; continue; }
  const r = (i % 13) + 2;
  RANK[i] = r; SUIT[i] = Math.floor((i % 52) / 13);
  VAL[i] = r === 2 || r === 14 ? 20 : r >= 8 ? 10 : 5;
}
export const isWild = c => RANK[c] === 0 || RANK[c] === 2;
export const isThree = c => RANK[c] === 3;
export const isRed3 = c => RANK[c] === 3 && (SUIT[c] === 1 || SUIT[c] === 2);
export const isBlack3 = c => RANK[c] === 3 && (SUIT[c] === 0 || SUIT[c] === 3);
export const teamOf = seat => seat & 1;
export const sumVal = cs => { let s = 0; for (const c of cs) s += VAL[c]; return s; };
export const countWild = cs => { let s = 0; for (const c of cs) if (isWild(c)) s++; return s; };

export class RuleError extends Error { constructor(m) { super(m); this.rule = true; } }
const bad = m => { throw new RuleError(m); };

// Classify a full list of cards as a legal meld, or return null.
export function classify(cards) {
  if (cards.length < 3) return null;
  let w = 0, rank = -1, sameRank = true, suit = -1, sameSuit = true;
  for (const c of cards) {
    if (isThree(c)) return null;
    if (isWild(c)) { w++; continue; }
    if (rank < 0) { rank = RANK[c]; suit = SUIT[c]; }
    else { if (RANK[c] !== rank) sameRank = false; if (SUIT[c] !== suit) sameSuit = false; }
  }
  const n = cards.length - w;
  if (n === 0) return null;
  if (sameRank) return w < n ? { type: 'set', rank } : null;
  if (w === 0 && sameSuit) {
    const rs = cards.map(c => RANK[c]).sort((a, b) => a - b);
    for (let i = 1; i < rs.length; i++) if (rs[i] !== rs[i - 1] + 1) return null;
    return { type: 'seq', suit };
  }
  return null;
}
// Human readable reason for an illegal meld.
export function whyNot(cards) {
  if (cards.length < 3) return 'צריך לפחות 3 קלפים';
  if (cards.some(isThree)) return 'אי אפשר להוריד קלפי 3';
  const nat = cards.filter(c => !isWild(c)), w = cards.length - nat.length;
  if (!nat.length) return 'אי אפשר סדרה של ג׳וקרים בלבד';
  if (nat.every(c => RANK[c] === RANK[nat[0]])) return 'חייבים להיות פחות ג׳וקרים מקלפים רגילים';
  if (w && nat.every(c => SUIT[c] === SUIT[nat[0]])) return 'אין ג׳וקרים ברצף עולה';
  return 'זו לא סדרה ולא רצף באותה צורה';
}
export const isCanasta = m => m.cards.length >= 7;
export function meldBonus(m) {
  if (m.cards.length < 7) return 0;
  if (m.type === 'seq') return RULES.seqBonus;
  return countWild(m.cards) ? RULES.dirtyBonus : RULES.cleanBonus;
}
export const hasCanasta = melds => { for (const m of melds) if (m.cards.length >= 7) return true; return false; };

export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
export function newGame(starter = Math.floor(Math.random() * 4), rnd = Math.random) {
  const g = { scores: [0, 0], round: 0, starter: (starter + 3) & 3, history: [], phase: 'roundEnd', winner: null };
  startRound(g, rnd);
  return g;
}
export function startRound(g, rnd = Math.random, deal = null) {
  if (g.phase !== 'roundEnd') bad('הסיבוב עוד לא נגמר');
  g.round++; g.starter = (g.starter + 1) & 3; g.turn = g.starter;
  g.stock = deal ? deal.slice() : shuffle([...Array(DECK).keys()], rnd); g.deck = DECK; g.pile = [];
  g.deal = g.sim ? null : g.stock.slice(); g.reshuffled = []; // the exact deck order (and every reshuffle), so the round can be replayed
  g.hands = [[], [], [], []]; g.melds = [[], []]; g.red3 = [[], []];
  g.known = [[], [], [], []]; // cards publicly known to be in each hand (from taking the pile)
  g.discards = [[], [], [], []]; g.passed = [[], [], [], []];
  g.knownT = [{}, {}, {}, {}]; g.salt = Math.floor(rnd() * 2 ** 30); // when each pile card was taken; per-round memory seed // ranks thrown by each seat this round (public)
  g.nextMeld = 1; g.turns = 0; g.phase = 'play'; g.reshuffles = 0; g.result = null;
  g.log = []; g.justDrawn = []; g.drawn = true;
  g.snap = null;
  for (let k = 0; k < 4; k++) for (let i = 0; i < RULES.deal + (k === g.starter ? 1 : 0); i++) g.hands[k].push(g.stock.pop());
  for (let k = 0; k < 4; k++) pullRed3(g, (g.starter + k) & 3);
  log(g, { t: 'start', seat: g.starter });
}
// Replay a stuck round: same starter, same round number, nothing is scored.
export function restartRound(g, rnd = Math.random) {
  if (g.phase !== 'draw' && g.phase !== 'play') bad('אין סיבוב פעיל');
  if (g.turns < RULES.longTurns) bad('הסיבוב עוד לא ארוך מספיק');
  g.phase = 'roundEnd'; g.round--; g.starter = (g.starter + 3) & 3;
  startRound(g, rnd);
}
export const note = (g, e) => log(g, e); // for the server: an event that is not a move (taking back a meld)
function log(g, e) { if (g.sim) return; e.n = g.evN = (g.evN || 0) + 1; g.log.push(e); if (g.log.length > 5000) g.log.shift(); }
// Move red threes to the table and replace them. (Reshuffles if the stock runs out.)
function pullRed3(g, seat) {
  const h = g.hands[seat];
  for (let i = 0; i < h.length; i++) {
    if (!isRed3(h[i])) continue;
    g.red3[teamOf(seat)].push(h[i]); h.splice(i, 1);
    log(g, { t: 'red3', seat, card: g.red3[teamOf(seat)].at(-1) });
    const c = drawStock(g); if (c >= 0) h.push(c);
    i = -1;
  }
}
function drawStock(g, rnd = Math.random) {
  if (!g.stock.length) {
    if (!g.pile.length) return -1;
    g.stock = g.replay?.length ? g.replay.shift() : shuffle(g.pile, rnd); g.pile = []; g.reshuffles++;
    if (g.reshuffled && !g.sim) g.reshuffled.push(g.stock.slice());
    log(g, { t: 'reshuffle' });
  }
  return g.stock.pop();
}
const pick = (g, seat, c) => { const i = g.hands[seat].indexOf(c); if (i < 0) bad('הקלף לא ביד שלך'); g.hands[seat].splice(i, 1);
  const k = g.known[seat].indexOf(c); if (k >= 0) g.known[seat].splice(k, 1); };
const need = (g, seat, phase) => { if (g.turn !== seat) bad('זה לא התור שלך'); if (g.phase !== phase) bad(phase === 'draw' ? 'כבר לקחת קלף' : 'קודם צריך לקחת קלף'); };

export function draw(g, seat) {
  need(g, seat, 'draw');
  const before = g.hands[seat].length;
  if (g.pile.length) { const t = g.pile[g.pile.length - 1]; // everyone saw that this pile was declined
    if (!isWild(t) && !isThree(t)) g.passed[seat].push({ r: RANK[t], need: pileNeed(g.pile), turn: g.turns, open: g.melds[teamOf(seat)].length > 0 }); }
  const c = drawStock(g);
  if (c >= 0) { g.hands[seat].push(c); pullRed3(g, seat); }
  g.justDrawn = g.hands[seat].slice(before);
  g.phase = 'play';
  log(g, { t: 'draw', seat });
  if (c < 0) endRound(g, -1); // stock and pile are both empty: nobody can play on, scored like a round that cannot end
}
// How many matching naturals from hand are required to take the pile.
export const pileNeed = pile => 2 + countWild(pile);

// ops: [{cards:[...], to?: meldId}] applied atomically. Returns the resulting meld list.
function planMelds(g, seat, ops, extraTop = -1) {
  const team = teamOf(seat), table = g.melds[team].map(m => ({ ...m, cards: m.cards.slice() }));
  const used = new Set(), done = []; let value = 0, fullSeq = false, nextId = g.nextMeld;
  for (const op of ops) {
    if (!op.cards || !op.cards.length) bad('לא נבחרו קלפים');
    for (const c of op.cards) {
      if (used.has(c)) bad('קלף נבחר פעמיים');
      used.add(c);
      if (c !== extraTop && !g.hands[seat].includes(c)) bad('הקלף לא ביד שלך');
      value += VAL[c];
    }
    let m;
    if (op.to != null) {
      m = table.find(x => x.id === op.to); if (!m) bad('הסדרה לא נמצאה');
      if (m.type === 'seq' && m.cards.length >= 7) bad('אי אפשר להוסיף לקנסטה עולה סגורה');
      const all = m.cards.concat(op.cards), k = classify(all);
      if (!k || k.type !== m.type) bad(m.type === 'seq' ? 'הקלפים לא ממשיכים את הרצף' : all.some(isThree) ? 'אי אפשר להוריד קלפי 3' : 'הקלפים לא מתאימים לסדרה');
      m.cards = all;
    } else {
      const k = classify(op.cards); if (!k) bad(whyNot(op.cards));
      m = k.type === 'set' ? table.find(x => x.type === 'set' && x.rank === k.rank) : null;
      if (m) {
        const all = m.cards.concat(op.cards);
        if (!classify(all)) bad('חייבים להיות פחות ג׳וקרים מקלפים רגילים');
        m.cards = all;
      } else { m = { id: nextId++, ...k, cards: op.cards.slice() }; table.push(m); }
    }
    if (m.type === 'seq' && m.cards.length > 7) bad('קנסטה עולה היא בדיוק 7 קלפים');
    done.push({ id: m.id, cards: op.cards.slice() });
    if (m.type === 'seq') { m.cards.sort((a, b) => RANK[a] - RANK[b]); if (m.cards.length >= 7) fullSeq = true; }
  }
  return { table, used, value, fullSeq, nextId, done };
}
function checkOpen(g, team, plan) {
  if (g.melds[team].length) return;
  const min = RULES.minMeld(g.scores[team]);
  if (!plan.fullSeq && plan.value < min) bad(`בהורדה ראשונה צריך לפחות ${min} נקודות (יש ${plan.value})`);
}
function checkLeft(left, table) {
  if (left < 1) bad('חייב להישאר לך קלף לזרוק');
  if (left < 2 && !hasCanasta(table)) bad('בלי קנסטה אי אפשר לצאת, ולכן חייבים להישאר לפחות 2 קלפים');
}
function commit(g, seat, plan, top = -1) {
  for (const c of plan.used) if (c !== top) pick(g, seat, c);
  g.melds[teamOf(seat)] = plan.table; g.nextMeld = plan.nextId;
}
export function meld(g, seat, ops) {
  need(g, seat, 'play');
  if (!ops || !ops.length) bad('לא נבחרו קלפים');
  const team = teamOf(seat), plan = planMelds(g, seat, ops);
  checkOpen(g, team, plan);
  checkLeft(g.hands[seat].length - plan.used.size, plan.table);
  const before = g.melds[team].filter(isCanasta).map(m => m.id);
  commit(g, seat, plan);
  log(g, { t: 'meld', seat, cards: [...plan.used], ops: plan.done });
  for (const m of g.melds[team]) if (isCanasta(m) && !before.includes(m.id)) log(g, { t: 'canasta', seat, kind: m.type === 'seq' ? 'seq' : countWild(m.cards) ? 'dirty' : 'clean' });
}
// ops[0] is the meld that uses the top card; ops[0].cards are the hand cards joining it.
export function takePile(g, seat, ops) {
  need(g, seat, 'draw');
  const team = teamOf(seat), pile = g.pile;
  if (!pile.length) bad('הערימה ריקה');
  const top = pile[pile.length - 1];
  if (isThree(top)) bad('3 שחור חוסם את הערימה');
  if (isWild(top)) bad('אי אפשר לקחת כשיש ג׳וקר בראש הערימה');
  const first = ops && ops[0]; if (!first || !first.cards || !first.cards.length) bad('צריך לבחור קלפים מהיד שמתאימים לקלף העליון');
  const all = [top, ...first.cards], k = classify(all);
  let plan;
  if (k && k.type === 'seq') {
    if (all.length < 7) bad('לקחת ערימה לרצף אפשר רק כשהקלף משלים מהיד קנסטה עולה');
    plan = planMelds(g, seat, [{ cards: all }, ...ops.slice(1)], top);
  } else {
    const n = pileNeed(pile), match = first.cards.filter(c => RANK[c] === RANK[top]).length;
    if (!first.cards.every(c => RANK[c] === RANK[top] || isWild(c))) bad('הקלפים לא תואמים לקלף העליון');
    if (match < n) bad(`צריך ${n} קלפים תואמים מהיד` + (n > 2 ? ` (יש ${n - 2} ג׳וקרים בערימה)` : ''));
    plan = planMelds(g, seat, [{ cards: all }, ...ops.slice(1)], top);
  }
  checkOpen(g, team, plan);
  checkLeft(g.hands[seat].length + pile.length - plan.used.size, plan.table);
  const before = g.melds[team].filter(isCanasta).map(m => m.id);
  const n = pile.length;
  commit(g, seat, plan, top);
  const rest = pile.slice(0, -1);
  for (const c of rest) { g.hands[seat].push(c); g.known[seat].push(c); if (g.knownT) g.knownT[seat][c] = g.turns; }
  g.pile = []; g.justDrawn = rest; g.phase = 'play';
  log(g, { t: 'take', seat, num: n, cards: [...plan.used], ops: plan.done, top });
  for (const m of g.melds[team]) if (isCanasta(m) && !before.includes(m.id)) log(g, { t: 'canasta', seat, kind: m.type === 'seq' ? 'seq' : countWild(m.cards) ? 'dirty' : 'clean' });
}
export function discard(g, seat, c) {
  need(g, seat, 'play');
  if (!g.hands[seat].includes(c)) bad('הקלף לא ביד שלך');
  const team = teamOf(seat), last = g.hands[seat].length === 1;
  if (last && !hasCanasta(g.melds[team])) bad('אי אפשר לצאת בלי קנסטה');
  pick(g, seat, c); g.pile.push(c); g.discards[seat].push(RANK[c]);
  log(g, { t: 'discard', seat, card: c });
  g.turns++; g.justDrawn = [];
  if (last) return endRound(g, seat);
  if (g.turns >= RULES.maxTurns) return endRound(g, -1);
  g.turn = (seat + 1) & 3; g.phase = 'draw';
}
export function scoreTeam(g, team, out) {
  const melds = g.melds[team], can = hasCanasta(melds), reds = g.red3[team].length;
  const d = { bonus: 0, clean: 0, dirty: 0, seq: 0, table: 0, hand: 0, red3: reds, red3pts: reds === 4 ? RULES.red3All : reds * RULES.red3, out: 0, canasta: can, total: 0 };
  for (const m of melds) {
    d.table += sumVal(m.cards); const b = meldBonus(m); d.bonus += b;
    if (b) { if (m.type === 'seq') d.seq++; else if (b === RULES.cleanBonus) d.clean++; else d.dirty++; }
  }
  d.hand = sumVal(g.hands[team]) + sumVal(g.hands[team + 2]);
  if (out >= 0 && teamOf(out) === team) d.out = RULES.goOutBonus;
  if (can) d.total = d.bonus + d.table + d.red3pts + d.out - d.hand;
  else { d.red3pts = -d.red3pts; d.table = -d.table; d.total = d.table - d.hand + d.red3pts; }
  return d;
}
function endRound(g, out) {
  const teams = [scoreTeam(g, 0, out), scoreTeam(g, 1, out)];
  g.scores = [g.scores[0] + teams[0].total, g.scores[1] + teams[1].total];
  g.result = { out, teams, scores: g.scores.slice(), hands: g.hands.map(h => h.slice()) };
  g.history.push({ out, pts: [teams[0].total, teams[1].total], scores: g.scores.slice() });
  g.phase = 'roundEnd';
  log(g, { t: 'end', seat: out });
  const [a, b] = g.scores;
  if ((a >= RULES.target || b >= RULES.target) && a !== b) { g.phase = 'gameOver'; g.winner = a > b ? 0 : 1; }
}
export function act(g, seat, a) {
  switch (a.type) {
    case 'draw': return draw(g, seat);
    case 'take': return takePile(g, seat, a.ops);
    case 'meld': return meld(g, seat, a.ops);
    case 'discard': return discard(g, seat, a.card);
    default: bad('פעולה לא מוכרת');
  }
}
// What a given seat may legitimately see.
export function view(g, seat) {
  return {
    seat, phase: g.phase, turn: g.turn, round: g.round, starter: g.starter, scores: g.scores, hand: g.hands[seat],
    counts: g.hands.map(h => h.length), melds: g.melds, red3: g.red3, pile: g.pile, stock: g.stock.length,
    known: g.known, knownT: g.knownT, salt: g.salt, discards: g.discards, passed: g.passed, log: g.log, justDrawn: g.turn === seat ? g.justDrawn : [], result: g.result,
    deck: g.deck || 108, winner: g.winner, history: g.history, turns: g.turns, reshuffles: g.reshuffles,
  };
}

// ---------- replay ----------
// Rebuild a finished round from its archive record: the deck order, every reshuffle, and the moves in the log.
// onStep(game, event) is called after each move, so a tool can look at every hand at every moment.
export function replayRound(rec, onStep = () => {}) {
  if (!rec.deal) throw new Error('this round was saved before deals were recorded');
  const g = { scores: rec.scoresBefore.slice(), round: rec.round - 1, starter: (rec.starter + 3) & 3, history: [], phase: 'roundEnd', winner: null, replay: (rec.reshuffled || []).map(x => x.slice()) };
  startRound(g, Math.random, rec.deal);
  let snap = null; const keep = () => JSON.parse(JSON.stringify({ ...g, log: undefined, replay: undefined }));
  for (const e of rec.log) {
    if (e.t === 'undo') { Object.assign(g, JSON.parse(JSON.stringify(snap)), { log: g.log, replay: g.replay }); onStep(g, e); continue; }
    if (e.t === 'draw') draw(g, e.seat);
    else if (e.t === 'discard') discard(g, e.seat, e.card);
    else if (e.t === 'meld' || e.t === 'take') {
      const table = g.melds[e.seat & 1];
      const ops = e.ops.map(op => {
        const cards = e.t === 'take' ? op.cards.filter(c => c !== e.top) : op.cards;
        return table.some(m => m.id === op.id) ? { to: op.id, cards } : { cards };
      });
      if (e.t === 'take') { const k = e.ops.findIndex(op => op.cards.includes(e.top)); const [first] = ops.splice(k, 1); takePile(g, e.seat, [{ cards: first.cards }, ...ops]); }
      else meld(g, e.seat, ops);
    } else continue;
    if ((e.t === 'draw' || e.t === 'take') && g.phase === 'play') snap = keep();
    onStep(g, e);
  }
  return g;
}
// Where the points went in a finished round, from the moves themselves (no guessing).
// fed: big piles (8+) the next player took right after a throw; wilds: jokers and 2s still in hand at the end;
// fit: cards left in hand that could simply have been added to one of the team's sets; firstCan: team that closed a canasta first.
export function roundStory(g) {
  const from = g.log.findLastIndex(e => e.t === 'start'), T = [0, 1].map(() => ({ takes: 0, cards: 0, fed: [] }));
  let last = -1, firstCan = -1;
  for (const e of g.log.slice(Math.max(0, from))) {
    if (e.t === 'discard') last = e.seat;
    else if (e.t === 'take') { const t = teamOf(e.seat); T[t].takes++; T[t].cards += e.num || 0; if (last === ((e.seat + 3) & 3) && e.num >= 8) T[1 - t].fed.push({ seat: last, n: e.num }); }
    else if (e.t === 'canasta' && firstCan < 0) firstCan = teamOf(e.seat);
  }
  const hands = g.result?.hands || g.hands, seats = hands.map((h, s) => {
    const sets = new Set(g.melds[teamOf(s)].filter(m => m.type === 'set').map(m => m.rank ?? RANK[m.cards.find(c => !isWild(c))]));
    const w = h.filter(isWild), fit = h.filter(c => !isWild(c) && !isThree(c) && sets.has(RANK[c]));
    return { wilds: w.length, wildPts: sumVal(w), fit: fit.length, fitPts: sumVal(fit), hand: h.length, pts: sumVal(h) };
  });
  return { teams: T, seats, firstCan };
}
// The most a first meld can be worth when taking the pile: the top card with `need` matching naturals from the hand,
// plus any sets and runs from the rest of the hand, wilds placed where they are worth most (fewer wilds than naturals, none in runs).
// Exact (tries every choice of runs), so a pile that cannot open is never offered. Returns { value, groups } or null.
export function maxOpen(hand, top, need) {
  const R = RANK[top], wild = hand.filter(isWild).sort((a, b) => VAL[b] - VAL[a]);
  const nat = hand.filter(c => !isWild(c) && !isThree(c));
  if (nat.filter(c => RANK[c] === R).length < need) return null;
  let best = null;
  const finish = (rest, runs) => {
    const by = {}; for (const c of rest) (by[RANK[c]] ??= []).push(c);
    if ((by[R] || []).length < need) return;
    const topG = [top, ...(by[R] || [])], sets = [topG], pairs = [];
    for (const r in by) if (+r !== R) { const cs = by[r]; if (cs.length >= 3) sets.push(cs.slice()); else if (cs.length === 2) pairs.push(cs); }
    pairs.sort((a, b) => sumVal(b) - sumVal(a));
    const cap = sets.reduce((t, s) => t + s.length - 1, 0), base = sets.reduce((t, s) => t + sumVal(s), 0) + runs.reduce((t, s) => t + sumVal(s), 0);
    for (let p = 0; p <= Math.min(pairs.length, wild.length); p++) {
      const use = Math.min(wild.length, cap + p), v = base + sumVal(pairs.slice(0, p).flat()) + sumVal(wild.slice(0, use));
      if (best && v <= best.value) continue;
      // build the groups: one wild per activated pair, the rest wherever there is room
      const gs = sets.map(s => s.slice()), ws = wild.slice(0, use), act = pairs.slice(0, p).map((q, i) => [...q, ws[ws.length - 1 - i]]);
      let left = ws.slice(0, ws.length - p);
      for (const s of gs) { const room = s.length - 1; s.push(...left.splice(0, room)); }
      best = { value: v, groups: [...gs, ...act, ...runs.map(s => s.slice())] };
    }
  };
  // every way to take runs (3 to 7 in a row, one suit, no wilds) out of the naturals, in a fixed order to avoid repeats
  const rec = (rest, runs, from) => {
    finish(rest, runs);
    for (let s = 0; s < 4; s++) for (let lo = 4; lo <= 12; lo++) {
      const key = s * 16 + lo; if (key < from) continue;
      const seg = [];
      for (let r = lo; r <= 14 && seg.length < 7; r++) {
        const c = rest.find(x => SUIT[x] === s && RANK[x] === r && !seg.includes(x)); if (c === undefined) break; seg.push(c);
        if (seg.length >= 3) rec(rest.filter(x => !seg.includes(x)), [...runs, seg.slice()], key);
      }
    }
  };
  rec(nat, [], 0);
  return best;
}
