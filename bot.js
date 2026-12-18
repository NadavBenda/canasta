// Canasta bot. `decide(v)` is a fast heuristic using only what a seat may see (engine.view).
// `think(v)` improves on it with Monte-Carlo: deal the unseen cards at random, play out, compare.
import * as E from './public/engine.js';
const { RANK, SUIT, VAL, isWild, isThree, isBlack3, isRed3 } = E;

export const DEFAULTS = {
  pileCard: 34, keepPairs: 0, seqStart: 3, openWilds: 4, minHand: 2, dumpAll: 0, holdNew: 1, smallPile: 0, freezeBig: 0, freezeHand: 9, partnerThrown: 0, outAny: 1, outLead: -9999, wildKeep: 110, pairKeep: 42,
  tripleKeep: 34, setKeep: 30, seqKeep: 1, freeze: 1, cleanWait: 1, minTake: 1,
};

function prep(v) {
  const team = v.seat & 1, nat = Array.from({ length: 15 }, () => []), wilds = [], b3 = [];
  for (const c of v.hand) isWild(c) ? wilds.push(c) : isThree(c) ? b3.push(c) : nat[RANK[c]].push(c);
  wilds.sort((a, b) => VAL[a] - VAL[b]);
  const mine = v.melds[team], opp = v.melds[1 - team], sets = {}, seqs = [];
  for (const m of mine) m.type === 'set' ? (sets[m.rank] = m) : seqs.push(m);
  return { team, nat, wilds, b3, mine, opp, sets, seqs, opened: mine.length > 0, can: E.hasCanasta(mine), oppCan: E.hasCanasta(opp) };
}
function unseen(v) {
  const left = new Int8Array(108).fill(1);
  const mark = cs => { for (const c of cs) left[c] = 0; };
  mark(v.hand); mark(v.pile); for (const t of v.melds) for (const m of t) mark(m.cards);
  for (const t of v.red3) mark(t); for (const k of v.known) mark(k);
  const rk = new Int8Array(15), sc = new Int8Array(60); let pool = 0;
  for (let c = v.deck || 108; c < 108; c++) left[c] = 0; // jokers that are not in this deck
  for (let c = 0; c < 108; c++) if (left[c]) { pool++; rk[RANK[c]]++; if (SUIT[c] >= 0) sc[SUIT[c] * 15 + RANK[c]]++; }
  return { left, rk, sc, pool };
}
// P(at least k successes) when drawing n of N cards, K of which are good.
function atLeast(k, n, K, N) {
  if (k <= 0) return 1; if (K < k || n < k || N <= 0) return 0;
  const p = Math.min(1, K / N); let q = 0, t = Math.pow(1 - p, n);
  if (p >= 1) return 1;
  for (let i = 0; i < k; i++) { q += t; t *= ((n - i) / (i + 1)) * (p / (1 - p)); }
  return Math.max(0, 1 - q);
}
// Runs of consecutive ranks in one suit in hand: lists of cards, one per rank.
function runs(cards) {
  const out = [];
  for (let s = 0; s < 4; s++) {
    const by = new Array(16).fill(-1); for (const c of cards) if (SUIT[c] === s && RANK[c] > 3) by[RANK[c]] = c;
    let cur = [];
    for (let r = 4; r <= 15; r++) { if (by[r] >= 0) cur.push(by[r]); else { if (cur.length >= 3) out.push(cur); cur = []; } }
  }
  return out.sort((a, b) => b.length - a.length);
}
function seqEnds(m) { return [RANK[m.cards[0]] - 1, RANK[m.cards[m.cards.length - 1]] + 1]; }

// Work out a set of meld ops. mode: 'normal' | 'dump' (put down as much as possible)
function buildOps(v, p, P, mode, order = 0) {
  const hand = new Set(v.hand), ops = [], dump = mode === 'dump';
  const take = cs => cs.forEach(c => hand.delete(c));
  const doSeqs = () => {
    for (const m of p.seqs) {
      if (m.cards.length >= 7) continue; // closed
      let [lo, hi] = seqEnds(m), add = [], go = true;
      while (go && m.cards.length + add.length < 7) {
        go = false;
        for (const c of hand) if (SUIT[c] === m.suit && !isThree(c) && !isWild(c) && (RANK[c] === lo || RANK[c] === hi)) {
          if (RANK[c] === lo) lo--; else hi++;
          add.push(c); hand.delete(c); go = true; break;
        }
      }
      if (add.length) ops.push({ to: m.id, cards: add });
    }
    for (const r of runs([...hand])) {
      const cs = r.filter(c => hand.has(c)).slice(-7);
      const hasSame = p.seqs.some(m => m.suit === SUIT[cs[0]] && m.cards.length < 7);
      if (cs.length < 3 || (!dump && cs.length < P.seqStart + (hasSame ? 2 : 0))) continue;
      if (!dump && cs.length < 5 && cs.filter(c => p.nat[RANK[c]].length >= 3 || p.sets[RANK[c]]).length >= 2) continue;
      ops.push({ cards: cs }); take(cs);
    }
  };
  const newSets = {};
  const doSets = () => {
    for (let r = 14; r >= 4; r--) {
      const cs = p.nat[r].filter(c => hand.has(c)); if (!cs.length) continue;
      const m = p.sets[r];
      if (m) {
        let use = cs;
        // Hold a pair back as "pile currency" unless it finishes a canasta now.
        if (!dump && P.keepPairs && cs.length === 2 && m.cards.length + 2 < 7 && v.pile.length + v.stock > 12) use = [];
        else if (!dump && P.keepPairs && cs.length >= 3 && m.cards.length + cs.length < 7) use = cs.slice(0, cs.length - 2);
        if (use.length) { ops.push({ to: m.id, cards: use }); take(use); }
      } else if (cs.length >= 3) {
        if (!dump && P.holdNew && p.opened && cs.length < 5 && v.hand.length > 6 && v.stock > 18) continue;
        const use = !dump && P.keepPairs && cs.length >= 5 && cs.length < 7 ? cs.slice(0, cs.length - 2) : cs;
        ops.push((newSets[r] = { cards: use })); take(use);
      }
    }
  };
  if (order) { doSets(); doSeqs(); } else { doSeqs(); doSets(); }
  // Wild cards.
  const w = p.wilds.filter(c => hand.has(c));
  const state = [];
  for (const r in p.sets) { const m = p.sets[r]; let n = 0, k = 0; for (const c of m.cards) isWild(c) ? k++ : n++; let op = ops.find(o => o.to === m.id);
    if (op) n += op.cards.length; state.push({ id: m.id, op, n, k, r: +r }); }
  for (const r in newSets) state.push({ op: newSets[r], n: newSets[r].cards.length, k: 0, r: +r });
  const give = (s, cnt) => { const cs = w.splice(0, cnt); take(cs); if (!s.op) { s.op = { to: s.id, cards: [] }; ops.push(s.op); } s.op.cards.push(...cs); s.k += cnt; };
  let haveCan = p.can || state.some(s => s.n + s.k >= 7) || ops.some(o => !o.to && o.cards.length >= 7 && !newSets[RANK[o.cards[0]]]);
  state.sort((a, b) => b.n + b.k - a.n - a.k);
  for (const s of state) {
    const miss = 7 - s.n - s.k;
    if (miss <= 0 || miss > w.length || s.k + miss >= s.n) continue;
    const clean = s.k === 0, late = v.stock < 18 || Math.min(v.counts[(v.seat + 1) & 3], v.counts[(v.seat + 3) & 3]) <= 4;
    if (!dump && clean && haveCan && s.n >= 5 && P.cleanWait && !late) continue;
    give(s, miss); haveCan = true;
  }
  if (dump) {
    for (let r = 14; r >= 4 && w.length; r--) { // pair + wild
      const cs = p.nat[r].filter(c => hand.has(c));
      if (cs.length === 2 && !p.sets[r]) { const x = w.splice(0, 1); const op = { cards: [...cs, ...x] }; ops.push(op); take(op.cards); state.push({ op, n: 2, k: 1, r }); }
    }
    for (const s of state) { const room = s.n - 1 - s.k; if (room > 0 && w.length && s.k > 0) give(s, Math.min(room, w.length)); }
    // a wild on a closed clean canasta costs 200, so it goes anywhere else first
    const red = s => s.k === 0 && s.n >= 7;
    for (const s of state) { const room = s.n - 1 - s.k; if (room > 0 && w.length && !red(s)) give(s, Math.min(room, w.length)); }
    for (const s of state) { const room = s.n - 1 - s.k; if (room > 0 && w.length) give(s, Math.min(room, w.length)); }
  }
  return { ops, left: [...hand], haveCan };
}
// Can we legally finish the round this turn? Returns the ops (possibly empty) or null.
export function goOutOps(v, P = DEFAULTS, p = prep(v)) {
  for (const order of [0, 1]) {
    const { ops, left, haveCan } = buildOps(v, p, P, 'dump', order);
    if (!haveCan) continue;
    if (left.length === 1) { if (valid(v, p, ops)) return ops; }
    if (left.length === 0) { // must keep one card to throw
      for (const op of ops) for (const c of op.cards) {
        const rest = op.cards.filter(x => x !== c), o2 = ops.map(o => (o === op ? { ...o, cards: rest } : o)).filter(o => o.cards.length);
        if (valid(v, p, o2)) return o2;
      }
    }
  }
  return null;
}
// Cheap legality test against the engine's planner.
function valid(v, p, ops) {
  const g = { hands: [], melds: v.melds, scores: v.scores, nextMeld: 1000, phase: 'play', turn: v.seat, known: [[], [], [], []], log: [] };
  g.hands[v.seat] = v.hand.slice(); g.melds = v.melds.slice();
  if (!ops.length) return p.can;
  try { E.meld(g, v.seat, ops); return true; } catch (e) { if (e.rule) return false; throw e; }
}
export function validTake(v, ops) {
  const g = { hands: [], melds: v.melds.slice(), scores: v.scores, nextMeld: 1000, phase: 'draw', turn: v.seat, known: [[], [], [], []], log: [], pile: v.pile.slice(), sim: true };
  g.hands[v.seat] = v.hand.slice();
  try { E.takePile(g, v.seat, ops); return true; } catch (e) { if (e.rule) return false; throw e; }
}
// Smallest reasonable opening that reaches the minimum.
function opening(v, p, P, base = 0, usedCards = [], rank0 = -1, fullSeq = false) {
  const min = E.RULES.minMeld(v.scores[p.team]);
  if (fullSeq) return [];
  const hand = v.hand.filter(c => !usedCards.includes(c)), ops = []; let val = base; const used = new Set();
  if (val >= min) return ops;
  for (const r of runs(hand)) if (r.length >= 7) return [{ cards: r.slice(-7) }];
  const cand = [];
  for (const r of runs(hand)) if (r.length >= P.seqStart) { const q = r.slice(-7); cand.push({ cards: q, val: E.sumVal(q), cost: 0 }); }
  for (let r = 4; r <= 14; r++) { if (r === rank0) continue; const cs = p.nat[r].filter(c => !usedCards.includes(c)); if (cs.length >= 3) cand.push({ cards: cs, val: E.sumVal(cs), cost: cs.length > 3 ? 0 : 1 }); }
  cand.sort((a, b) => a.cost - b.cost || b.val - a.val);
  for (const c of cand) {
    if (val >= min) break;
    if (c.cards.some(x => used.has(x))) continue;
    ops.push({ cards: c.cards.slice() }); c.cards.forEach(x => used.add(x)); val += c.val;
  }
  if (val < min) {
    const w = p.wilds.filter(c => !usedCards.includes(c)); let quota = Math.min(P.openWilds, w.length);
    for (let r = 14; r >= 4 && val < min && quota > 0; r--) {
      if (r === rank0) continue;
      const cs = p.nat[r].filter(c => !used.has(c) && !usedCards.includes(c));
      if (cs.length === 2) { const x = w.shift(); quota--; ops.push({ cards: [...cs, x] }); cs.forEach(c => used.add(c)); val += E.sumVal(cs) + VAL[x]; }
    }
    for (const op of ops) while (val < min && quota > 0 && w.length) {
      const k = E.countWild(op.cards), n = op.cards.length - k;
      if (RANK[op.cards[0]] !== RANK[op.cards[1]] || k + 1 >= n) break;
      const x = w.shift(); quota--; op.cards.push(x); val += VAL[x];
    }
  }
  return val >= min ? ops : null;
}
// All legal ways (at most two) to take the pile.
export function takeOps(v, P = DEFAULTS, p = prep(v)) {
  if (!v.pile.length) return null;
  const top = v.pile[v.pile.length - 1]; if (isWild(top) || isThree(top)) return null;
  // Completing a rising canasta from hand.
  const same = v.hand.filter(c => SUIT[c] === SUIT[top] && !isThree(c) && !isWild(c) && RANK[c] !== RANK[top]);
  for (const r of runs([...same, top])) if (r.length >= 7 && r.includes(top)) { const i = r.indexOf(top), a = Math.max(0, Math.min(i, r.length - 7)); return [{ cards: r.slice(a, a + 7).filter(c => c !== top) }]; }
  const r = RANK[top], need = E.pileNeed(v.pile), m = p.nat[r];
  if (m.length < need) return null;
  const set = p.sets[r], base = set ? set.cards.length : 0;
  const use = m.length === need + 1 || base + m.length + 1 >= 7 ? m.slice() : m.slice(0, need);
  if (p.opened) return [{ cards: use }];
  const ex = opening(v, p, P, E.sumVal(use) + VAL[top], use, r);
  if (ex) return [{ cards: use }, ...ex];
  const ex2 = opening(v, p, P, E.sumVal(m) + VAL[top], m, r);
  if (ex2) return [{ cards: m.slice() }, ...ex2];
  // Put wilds on the pair itself.
  const w = p.wilds.slice(); const cards = m.slice(); let val = E.sumVal(m) + VAL[top];
  const min = E.RULES.minMeld(v.scores[p.team]);
  while (val < min && w.length && E.countWild(cards) + 1 < m.length + 1) { const x = w.pop(); cards.push(x); val += VAL[x]; }
  return val >= min ? [{ cards }] : null;
}
// Chance that the next player can take the pile if we throw card c.
function takeRisk(v, p, u, c) {
  if (isWild(c) || isBlack3(c)) return 0;
  const o = (v.seat + 1) & 3, r = RANK[c], need = 2 + E.countWild(v.pile);
  let kn = 0; for (const x of v.known[o]) if (RANK[x] === r) kn++;
  const hidden = v.counts[o] - v.known[o].length;
  let pr = atLeast(need - kn, hidden, u.rk[r], Math.max(1, u.pool));
  if (kn < need) { // they recently threw this rank, so a pair is unlikely
    const d = v.discards[o], i = d.lastIndexOf(r); if (i >= 0) pr *= d.length - i < 6 ? 0.25 : 0.55;
  }
  if (!p.opp.length) { const m = E.RULES.minMeld(v.scores[1 - p.team]); pr *= m === 50 ? 0.7 : m === 90 ? 0.45 : 0.3; }
  return pr;
}
export function discardScores(v, P = DEFAULTS, p = prep(v), u = unseen(v)) {
  const oppMin = Math.min(v.counts[(v.seat + 1) & 3], v.counts[(v.seat + 3) & 3]);
  const danger = p.oppCan && oppMin <= 3; // somebody may go out: shed points
  const pileVal = 20 + v.pile.length * P.pileCard + E.countWild(v.pile) * 60 + (p.oppCan ? 0 : 40);
  const out = [], done = new Set();
  for (const c of v.hand) {
    const key = isWild(c) ? 'w' + RANK[c] : isThree(c) ? 'b' : RANK[c] * 4 + SUIT[c];
    if (done.has(key)) continue; done.add(key);
    let keep;
    if (isWild(c)) {
      keep = P.wildKeep + VAL[c] - (danger ? 60 : 0);
      if (!P.freeze) keep += 1000;
      if (P.freezeBig && v.pile.length >= P.freezeBig && RANK[c] === 2 && !E.countWild(v.pile) && Math.max(v.counts[(v.seat + 1) & 3], v.counts[(v.seat + 3) & 3]) >= P.freezeHand) keep -= 70;
    } else if (isBlack3(c)) keep = 6 + Math.min(30, v.pile.length * 2); // save blocks for a fat pile
    else {
      const r = RANK[c], n = p.nat[r].length, s = p.sets[r];
      const rest = u.rk[r]; // copies we might still meet
      keep = n === 1 ? 2 + rest * 1.2 : n === 2 ? P.pairKeep + rest : P.tripleKeep + (n === 3 ? 6 : 0);
      if (s) keep += s.cards.length >= 7 ? 4 : P.setKeep + s.cards.length * 4;
      // sequence potential
      const su = SUIT[c]; let best = 0;
      for (let a = Math.max(4, r - 6); a <= Math.min(8, r); a++) {
        let have = 0, dead = false;
        for (let k = a; k < a + 7; k++) {
          let h = false; for (const x of v.hand) if (SUIT[x] === su && RANK[x] === k) { h = true; break; }
          if (h) have++; else if (!u.sc[su * 15 + k]) { dead = true; break; }
        }
        if (!dead && have > best) best = have;
      }
      let sk = best >= 6 ? 160 : best === 5 ? 90 : best === 4 ? 40 : best === 3 ? 14 : 0;
      if (n >= 2 && p.nat[r].some(x => x !== c && SUIT[x] === su)) sk = 0; // duplicate copy
      for (const m of p.seqs) if (m.suit === su && m.cards.length < 7) {
        const [lo, hi] = seqEnds(m);
        const gap = r < lo ? lo - r : r > hi ? r - hi : -1;
        if (gap === 0 || r === lo || r === hi) { sk = Math.max(sk, 120); continue; }
        if (gap !== 1 && gap !== 2) continue;
        if (P.gapCheck) { // a card past a gap is worth keeping only if the run can still reach it and stay within 7
          if (Math.max(hi - 1, r) - Math.min(lo + 1, r) + 1 > 7) continue;
          let alive = 9; for (let q = r < lo ? r + 1 : hi; q <= (r < lo ? lo : r - 1); q++) alive = Math.min(alive, u.sc[su * 15 + q] + v.hand.filter(x => SUIT[x] === su && RANK[x] === q).length * 9);
          if (!alive) continue;
          sk = Math.max(sk, (gap === 1 ? 60 : 30) * (alive >= 2 ? 1 : 0.6));
        } else sk = Math.max(sk, gap === 1 ? 60 : 30);
      }
      keep += sk * P.seqKeep;
      if (danger) keep = keep * 0.4 - VAL[c] * 2;
      else keep -= VAL[c] * 0.3;
    }
    if (P.partnerThrown && !isThree(c) && !isWild(c) && v.discards[(v.seat + 2) & 3].includes(RANK[c])) keep += P.partnerThrown;
    const risk = takeRisk(v, p, u, c);
    out.push({ card: c, score: keep + risk * pileVal, risk });
  }
  return out.sort((a, b) => a.score - b.score);
}
function bestDiscard(v, P, p) {
  const l = discardScores(v, P, p);
  return { type: 'discard', card: l[0].card };
}
function wantOut(v, p, P) {
  if (P.outAny || !p.oppCan) return true;
  // Keep building only while ahead of nobody and nobody is close to finishing.
  const worth = ms => ms.reduce((s, m) => s + E.meldBonus(m) + E.sumVal(m.cards), 0);
  const oppMin = Math.min(v.counts[(v.seat + 1) & 3], v.counts[(v.seat + 3) & 3]);
  return oppMin <= 4 || worth(p.mine) - worth(p.opp) > P.outLead;
}
function completes(v, p, t) { const r = RANK[v.pile[v.pile.length - 1]], s = p.sets[r], b = s ? s.cards.length : 0; return b < 7 && b + t[0].cards.length + 1 >= 7; }
export function decide(v, P = DEFAULTS) {
  const p = prep(v);
  if (v.phase === 'draw') {
    const t = takeOps(v, P, p);
    if (t && validTake(v, t) && v.pile.length >= P.minTake && !(v.pile.length <= P.smallPile && !completes(v, p, t))) return { type: 'take', ops: t };
    return { type: 'draw' };
  }
  const out = p.can || v.hand.length > 6 ? goOutOps(v, P, p) : null;
  if (out && wantOut(v, p, P)) {
    if (out.length) return { type: 'meld', ops: out };
    return { type: 'discard', card: v.hand[0] };
  }
  const m = meldAction(v, P, p); if (m) return m;
  return bestDiscard(v, P, p);
}
export function meldAction(v, P = DEFAULTS, p = prep(v), mode = 'normal') {
  let ops;
  if (!p.opened) { ops = opening(v, p, P); if (!ops || !ops.length) return null; }
  else {
    const o1 = (v.seat + 1) & 3, o2 = (v.seat + 3) & 3;
    const panic = p.oppCan && Math.min(v.counts[o1], v.counts[o2]) <= 2 && p.can;
    ops = buildOps(v, p, P, panic || P.dumpAll ? 'dump' : mode).ops;
  }
  // Never strip the hand bare unless going out.
  while (ops.length) {
    const n = ops.reduce((s, o) => s + o.cards.length, 0);
    const makes = ops.some(o => { const m = o.to != null && p.mine.find(x => x.id === o.to); const b = m ? m.cards.length : 0; return b < 7 && b + o.cards.length >= 7; });
    const floor = makes ? 1 : P.minHand;
    if (v.hand.length - n >= floor && valid(v, p, ops)) return { type: 'meld', ops };
    if (!p.opened) return null;
    ops = ops.slice(); ops.sort((a, b) => score(b) - score(a)); ops.pop();
  }
  return null;
  function score(o) { const m = o.to != null && p.mine.find(x => x.id === o.to); return (m ? m.cards.length : 0) + o.cards.length; }
}

// ---------- Monte-Carlo layer ----------
function sample(v) { // a full game state consistent with what this seat knows
  const u = unseen(v), reds = [], cards = [];
  for (let c = 0; c < 108; c++) if (u.left[c]) (isRed3(c) ? reds : cards).push(c);
  E.shuffle(cards);
  const hands = v.known.map(k => k.slice()); hands[v.seat] = v.hand.slice();
  for (let s = 0; s < 4; s++) if (s !== v.seat) while (hands[s].length < v.counts[s]) hands[s].push(cards.pop());
  // Soft inference: a seat that declined rank r (or threw it lately) rarely holds a pair of it.
  for (let s = 0; s < 4; s++) if (s !== v.seat) {
    const avoid = new Map();
    for (const q of v.passed[s]) if (q.open && v.turns - q.turn < 24) avoid.set(q.r, q.need);
    const d = v.discards[s]; for (let i = Math.max(0, d.length - 4); i < d.length; i++) if (d[i] > 3 && !avoid.has(d[i])) avoid.set(d[i], 2);
    for (const [r, need] of avoid) {
      let n = 0;
      for (let i = 0; i < hands[s].length; i++) if (RANK[hands[s][i]] === r && ++n >= need && i >= v.known[s].length && Math.random() < 0.8) {
        for (let t = 0; t < 8 && cards.length; t++) { const j = Math.floor(Math.random() * cards.length);
          if (RANK[cards[j]] !== r) { const x = cards[j]; cards[j] = hands[s][i]; hands[s][i] = x; n--; break; } }
      }
    }
  }
  const stock = E.shuffle(cards.concat(reds));
  return { sim: true, scores: v.scores, round: v.round, starter: v.starter, turn: v.seat, stock, pile: v.pile.slice(), hands,
    melds: v.melds.slice(), red3: v.red3.map(x => x.slice()), known: v.known.map(x => x.slice()), discards: v.discards.map(x => x.slice()),
    passed: v.passed.map(x => x.slice()), nextMeld: v.nextMeld ?? 5000, turns: v.turns, phase: v.phase, reshuffles: v.reshuffles, deck: v.deck, history: [], log: [], justDrawn: [], result: null, winner: null };
}
const clone = g => ({ ...g, stock: g.stock.slice(), pile: g.pile.slice(), hands: g.hands.map(x => x.slice()), melds: g.melds.slice(), red3: g.red3.map(x => x.slice()),
  known: g.known.map(x => x.slice()), discards: g.discards.map(x => x.slice()), passed: g.passed.map(x => x.slice()), history: [] });
function value(g, team) {
  const [a, b] = [g.scores[team], g.scores[1 - team]]; let d = a - b;
  // Winning or losing the whole game matters more than the margin.
  if (g.phase === 'gameOver') d += g.winner === team ? 1500 : -1500;
  return d;
}
// A simulation that runs too long is scored as if the round ended there (the score is a running total, so 0 would be far off).
function cutValue(g, team) { return value(g, team) + E.scoreTeam(g, team, -1).total - E.scoreTeam(g, 1 - team, -1).total; }
// hold: for that many of its own turns the studied player does not go out (unless an opponent is about to): a "build a bit more" plan
function rollout(g, seat, first, P, h = null, hold = 0, B = null) {
  const team = seat & 1, HP = hold ? { ...P, outAny: 0, outLead: 1e9 } : P; let a = first, guard = 0, moves = -1;
  while (true) {
    if (a) { const own = g.turn === seat && a.type === 'discard'; E.act(g, g.turn, a); a = null; moves++; if (own && hold) hold--; }
    if (g.phase === 'roundEnd' || g.phase === 'gameOver') return B ? boldU(value(g, team) - B.ref, B) : value(g, team);
    if (h != null && moves >= h) return B ? boldEval(g, team, B) : posValue(g, team); // cut short and evaluated, as the coach does
    if (++guard > 900) return cutValue(g, team);
    a = decide(E.view(g, g.turn), g.turn === seat && hold ? HP : P);
  }
}
// Pick the best candidate. Candidate 0 is the heuristic choice; we leave it only on real evidence (paired deals).
export const STATS = { calls: 0, samples: 0, changed: 0 };
export const CFG = { z: 0.7, samples: 0, topD: 6, off: '' };
let WHY = null, CTX = '';
function compare(v, cands, budget, P) {
  const n = cands.length; if (n === 1) return 0;
  const RP = DEFAULTS, team = v.seat & 1; // the rest of the game is played by the plain policy (for bold too)
  const sum = new Float64Array(n), sq = new Float64Array(n); let alive = []; for (let i = 1; i < n; i++) alive.push(i);
  const run = (base, i) => {
    const g = clone(base);
    try { const acts = cands[i]; for (let j = 0; j < acts.length - 1; j++) E.act(g, v.seat, acts[j]); // bold: the same search as "hard"; only the value of an outcome differs (measured from where this deal stood)
      return rollout(g, v.seat, acts[acts.length - 1], RP, BOT.h, acts.hold || 0, P.bold ? { ...P.bold, ref: posValue(base, team) } : null); }
    catch (e) { if (!e.rule) throw e; return P.bold ? -5000 : value(base, v.seat & 1) - 5000; }
  };
  const end = Date.now() + budget; let k = 0;
  while (CFG.samples ? k < CFG.samples : Date.now() < end && k < 2000) {
    const base = sample(v), x0 = run(base, 0); k++;
    for (const i of alive) { const d = run(base, i) - x0; sum[i] += d; sq[i] += d * d; }
    if (k >= 30 && k % 15 === 0) {
      const z = i => sum[i] / Math.sqrt(Math.max(1, sq[i] - sum[i] * sum[i] / k));
      const best = Math.max(0, ...alive.map(i => sum[i] / k));
      alive = alive.filter(i => z(i) > -1.5 && sum[i] / k > best - 2.5 * Math.sqrt(Math.max(1, sq[i] / k)) / Math.sqrt(k));
      if (!alive.length) break;
    }
  }
  STATS.calls++; STATS.samples += k;
  let b = 0, bx = 0;
  if (k >= 24) for (const i of alive) { const m = sum[i] / k, se = Math.sqrt(Math.max(1, sq[i] / k - m * m) / k); if (m - CFG.z * se > bx) { bx = m - CFG.z * se; b = i; } }
  if (b) STATS.changed++;
  if (WHY) WHY.push({ ctx: CTX, samples: k, chosen: b, mean: cands.map((c, i) => Math.round(sum[i] / Math.max(1, k))), cands: cands.map(c => c[0]) });
  return b;
}
const sameOps = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A very good human memory instead of a perfect one. The bot keeps what matters to its own hand,
// part of the rest, and forgets with time. Decided once per card (seeded), so a forgotten card stays forgotten.
export const MEM = { rel: 0.9, relHalf: 24, other: 0.35, half: 8, cap: 6, lastThrows: 3, oldThrow: 0.7, passTurns: 8 };
// memory profiles: human (easy, medium), good (hard: a little better), sharp (hard and bold: close to perfect), perfect (too hard)
export const MEMS = { human: MEM, good: { rel: 0.95, relHalf: 40, other: 0.5, half: 14, cap: 8, lastThrows: 5, oldThrow: 0.85, passTurns: 12 },
  sharp: { rel: 1, relHalf: 400, other: 0.9, half: 60, cap: 14, lastThrows: 12, oldThrow: 1, passTurns: 40 } };
function coin(salt, a, b) { let x = Math.imul((a + 1) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 7, 0xc2b2ae35) ^ salt; x = Math.imul(x ^ (x >>> 16), 0x7feb352d); x ^= x >>> 15; return (x >>> 0) / 4294967296; }
export function humanMemory(v, M = MEM) {
  if (!v.knownT) return v;
  const salt = (v.salt | 0) ^ Math.imul(v.seat + 1, 0x27d4eb2d), ranks = new Set(), near = new Set();
  for (const c of v.hand) if (!isWild(c) && !isThree(c)) { ranks.add(RANK[c]); for (let d = -2; d <= 2; d++) near.add(SUIT[c] * 15 + RANK[c] + d); }
  for (const m of v.melds[v.seat & 1]) if (m.type === 'seq') { const [lo, hi] = seqEnds(m); near.add(m.suit * 15 + lo); near.add(m.suit * 15 + hi); }
  const rel = c => isWild(c) || ranks.has(RANK[c]) || near.has(SUIT[c] * 15 + RANK[c]);
  const known = v.known.map((k, o) => {
    if (o === v.seat) return k;
    const keep = k.filter(c => { const age = v.turns - (v.knownT[o]?.[c] ?? v.turns); const r = rel(c), p = (r ? M.rel : M.other) * Math.pow(0.5, Math.max(0, age) / (r ? M.relHalf : M.half)); return coin(salt, c, o) < p; });
    return keep.sort((a, b) => rel(b) - rel(a)).slice(0, M.cap);
  });
  const discards = v.discards.map((d, o) => d.map((r, i) => (o === v.seat || i >= d.length - M.lastThrows || (ranks.has(r) && coin(salt, 200 + i, o) < M.oldThrow) ? r : 0)));
  const passed = v.passed.map(q => q.filter(x => v.turns - x.turn <= M.passTurns));
  return { ...v, known, discards, passed };
}
export function thinkWhy(v, budget, level = 'hard', memory = 'human', style = 'normal') {
  if (memory !== 'perfect') v = humanMemory(v, MEMS[memory] || MEM);
  WHY = [];
  try {
    // easy: weak parameters. medium: the plain heuristic. hard: full Monte-Carlo. bold: the same, leaning towards big rounds.
    const a = level === 'easy' ? decide(v, EASY) : level === 'medium' ? decide(v) : think(v, budget, style === 'bold' ? { ...DEFAULTS, ...BOLD } : style === 'wild' ? { ...DEFAULTS, ...WILD } : DEFAULTS);
    let why = [];
    try { why = explain(v, a, WHY); } catch (e) { console.error('explain', e); }
    return { a, why };
  } finally { WHY = null; }
}
// bold: goes out late when the other side already has a canasta, chases rising canastas, keeps wilds longer; at "hard" it also values outcomes risk-seekingly
// bold, calibrated (same search as hard, 2,200 rounds each): a=0.5 p=1.5 vs hard +33 ± 32 per round; rounds of 2000+ 12.4% vs 10.5%,
// 2500+ 6.4% vs 4.9%, 3000+ 2.7% vs 1.7%; negative rounds unchanged. (a=1 cost 55-83 per round.)
export const BOLD = { bold: { a: 0.5, p: 1.5 } };
// "hard and daring" (style wild): hungry for big rounds (a=1, p=2) and shrugs off losses (exponential below zero, λ=1.2).
// Calibrated 2026-12-12: vs hard -14 ± 56 per round (826 rounds), 2000+ rounds 15.5% vs 12.5%; with all four daring:
// 1022 ± 24 points per side vs 820 ± 19 (all hard), 2000+ 16.3% vs 8.1%, twice the rising canastas. (λ=0.6, a=0.5 played like bold.)
export const WILD = { bold: { a: 1, p: 2, lam: 1.2 } };
// the computer players' simulations: cut 24 moves after the studied move + the learned evaluation, as for the coach (null: to the end of the round)
export const BOT = { h: 24, hold: [2, 5] };
export const EASY = { ...DEFAULTS, openWilds: 1, pileCard: 0, keepPairs: 1, seqKeep: 0.3, minTake: 3 };
export function think(v, budget = 600, P = DEFAULTS) {
  const p = prep(v);
  if (v.phase === 'draw') {
    const t = takeOps(v, P, p);
    if (!t || !validTake(v, t)) return { type: 'draw' };
    if (CFG.off.includes('t')) return { type: 'take', ops: t };
    const cands = [[{ type: 'take', ops: t }], [{ type: 'draw' }]];
    CTX = 'draw'; return cands[compare(v, cands, budget, P)][0];
  }
  if (v.hand.length === 1) return { type: 'discard', card: v.hand[0] };
  const cands = [], add = m => { if (m && !cands.some(c => c[0].type === 'meld' && sameOps(c[0].ops, m.ops))) cands.push([m]); };
  const out = goOutOps(v, P, p); if (out && out.length) add({ type: 'meld', ops: out }); 
  if (out && !out.length) cands.push([{ type: 'discard', card: v.hand[0] }]);
  add(meldAction(v, P, p));
  if (p.opened) {
    add(meldAction(v, { ...P, keepPairs: 0 }, p));
    add(meldAction(v, { ...P, minHand: 2 }, p, 'dump'));
  } else add(meldAction(v, { ...P, openWilds: 0 }, p));
  const ds = discardScores(v, P, p), canLast = v.hand.length > 1 || p.can;
  if (cands.length && CFG.off.includes('m')) { if (cands[0][0].type === 'meld') return cands[0][0]; }
  else if (cands.length) {
    cands.push([{ type: 'discard', card: ds[0].card }]);
    if (out && BOT.hold) for (const k of BOT.hold) cands.push(Object.assign([{ type: 'discard', card: ds[0].card }], { hold: k })); // wait k of my turns before going out
    CTX = out ? 'meld-out' : 'meld'; const c = cands[compare(v, cands, budget, P)][0];
    if (c.type === 'meld') return c;
    if (out && !out.length && c === cands[0][0] && v.hand.length === 1) return c;
  }
  if (CFG.off.includes('d')) return { type: 'discard', card: ds[0].card };
  const dc = ds.slice(0, CFG.topD).map(x => [{ type: 'discard', card: x.card }]);
  const wild = ds.find(x => isWild(x.card)), b3 = ds.find(x => isBlack3(x.card)); // always consider freezing and blocking
  for (const x of [wild, b3]) if (x && v.pile.length >= 4 && !dc.some(d => d[0].card === x.card)) dc.push([{ type: 'discard', card: x.card }]);
  CTX = 'disc'; return dc[compare(v, dc, budget, P)][0];
}
// ---------- plain-language reasons ----------
// Facts only: what the bot saw and what its simulations measured. The phones turn them into sentences.
function gainOf(r, i) { // how much better option i looked than the best other one
  let o = -Infinity; r.mean.forEach((m, j) => { if (j !== i) o = Math.max(o, m); });
  return Math.round(r.mean[i] - o);
}
export function explain(v, a, recs = []) {
  const p = prep(v), u = unseen(v), out = [], o1 = (v.seat + 1) & 3, o2 = (v.seat + 3) & 3, mate = (v.seat + 2) & 3;
  const rec = c => recs.find(r => r.ctx === c || (c === 'meld' && r.ctx === 'meld-out'));
  const top = v.pile.length ? v.pile[v.pile.length - 1] : -1;
  if (v.phase === 'draw') {
    const r = rec('draw');
    if (a.type === 'take') {
      const f = { k: 'take', imp: 30 + v.pile.length * 4, n: v.pile.length, w: E.countWild(v.pile), top, open: !p.opened };
      if (r) f.gain = gainOf(r, r.chosen);
      if (f.n >= 4 || f.w || f.open) out.push(f);
    } else if (r) out.push({ k: 'skip', imp: 20 + v.pile.length * 4, n: v.pile.length, top, gain: -gainOf(r, 0), oppMin: Math.min(v.counts[o1], v.counts[o2]) });
    return out;
  }
  if (a.type === 'meld') {
    for (const op of a.ops) {
      const m = op.to != null ? p.mine.find(x => x.id === op.to) : null, before = m ? m.cards.length : 0, cards = m ? [...m.cards, ...op.cards] : op.cards;
      const k = E.classify(cards); if (!k || before >= 7 || cards.length < 7) continue;
      const w = E.countWild(cards);
      const f = { k: 'canasta', kind: k.type === 'seq' ? 'seq' : w ? 'dirty' : 'clean', cards: cards.slice().sort((x, y) => RANK[x] - RANK[y]), w, imp: k.type === 'seq' ? 95 : 55 };
      if (f.kind === 'dirty') { f.left = u.rk[k.rank]; f.need = 7 - (cards.length - w); f.oppMin = Math.min(v.counts[o1], v.counts[o2]); }
      out.push(f);
    }
    if (!p.opened) out.push({ k: 'open', imp: 25, val: a.ops.reduce((s, op) => s + E.sumVal(op.cards), 0), min: E.RULES.minMeld(v.scores[p.team]) });
    const r = rec('meld');
    if (r && r.ctx === 'meld-out') { /* going out comes with the last throw */ }
    return out;
  }
  if (a.type === 'discard') {
    const r = rec('meld');
    if (r && r.ctx === 'meld-out' && v.hand.length > 1 && r.cands[r.chosen] && r.cands[r.chosen].type === 'discard' && r.chosen !== 0)
      out.push({ k: 'stay', imp: 80, gain: gainOf(r, r.chosen), mate: v.counts[mate] });
    else if (r && r.chosen === r.cands.length - 1) { // kept cards in hand on purpose
      const held = r.cands.find(c => c.type === 'meld');
      const gn = gainOf(r, r.chosen);
      if (held && gn >= 60) out.push({ k: 'hold', imp: 35 + Math.min(gn, 400) / 10, cards: held.ops.flatMap(o => o.cards).slice(0, 6), gain: gn });
    }
    const c = a.card;
    if (v.hand.length === 1) {
      out.push({ k: 'out', imp: 100, oppCan: p.oppCan, opp: v.counts[o1] + v.counts[o2], mate: v.counts[mate], mine: p.mine.filter(m => m.cards.length >= 7).length });
    } else if (isWild(c)) out.push({ k: 'freeze', imp: 50 + v.pile.length * 2, n: v.pile.length, need: 3 + E.countWild(v.pile), card: c });
    else if (isBlack3(c) && v.pile.length >= 5) out.push({ k: 'block', imp: 30 + v.pile.length * 2, n: v.pile.length, next: o1 });
    else if (v.pile.length >= 8 && !isThree(c)) {
      const risk = Math.round(100 * takeRisk(v, p, u, c));
      out.push({ k: 'safe', imp: 20 + v.pile.length * 1.5, n: v.pile.length, card: c, risk, next: o1, seen: 8 - u.rk[RANK[c]] - p.nat[RANK[c]].length });
    }
  }
  return out;
}

// ---------- coach: judge a human move, and say why in terms people use ----------
// Each candidate is played out to the end of the round many times on the same random deals.
// Besides the score we count plain events: did the next player take the pile, did we close a canasta,
// who went out, were we caught without a canasta, how much was left in our hands.
function canCount(ms) { const c = { clean: 0, dirty: 0, seq: 0 }; for (const m of ms) if (m.cards.length >= 7) c[m.type === 'seq' ? 'seq' : E.countWild(m.cards) ? 'dirty' : 'clean']++; return c; }
// What a mid-round position is worth: the running total plus the predicted rest of the round.
// A ridge regression on table features, trained on 76k positions from self-play (test R² 0.32; "score if it ended now" alone: 0.25).
const VW = [8.106805139248039e-11,81.35703358322266,123.33177008725157,76.43453874706827,-76.43453874708423,177.67551455872726,-177.6755145587121,1564.6331122939744,-1564.633112294051,122.80903068299635,-122.80903068299662,83.20058596302874,-83.20058596303018,25.831536655477457,-1.7287234330060365e-13,-187.3028408494241,187.3028408494253,90.50692252887609,-90.50692252887686,-274.69976139768033,274.699761397679,245.52220490454135,-245.52220490456773];
function posFeats(g, T) {
  const O = 1 - T, a = E.scoreTeam(g, T, -1), b = E.scoreTeam(g, O, -1);
  const hands = t => [g.hands[t], g.hands[t + 2]], hn = t => hands(t).reduce((n, h) => n + h.length, 0), hv = t => hands(t).reduce((n, h) => n + E.sumVal(h), 0);
  const wild = t => hands(t).reduce((n, h) => n + h.filter(isWild).length, 0), can = t => g.melds[t].filter(m => m.cards.length >= 7).length;
  const near = t => g.melds[t].filter(m => m.cards.length >= 5 && m.cards.length < 7).length, open = t => (g.melds[t].length ? 1 : 0), hasCan = t => (can(t) ? 1 : 0);
  const minH = t => Math.min(...hands(t).map(h => h.length)), nextT = (g.turn & 1) === T ? 1 : -1, Pn = g.pile.length;
  return [1, (a.total - b.total) / 100, can(T) - can(O), hn(T) / 10, hn(O) / 10, hv(T) / 100, hv(O) / 100, open(T), open(O), near(T), near(O), wild(T), wild(O), Pn * nextT / 10, g.stock.length / 10,
    hasCan(T), hasCan(O), hasCan(O) * hv(T) / 100, hasCan(T) * hv(O) / 100, hasCan(O) * (minH(O) <= 3 ? 1 : 0), hasCan(T) * (minH(T) <= 3 ? 1 : 0), (1 - open(T)) * hv(T) / 100, (1 - open(O)) * hv(O) / 100];
}
const posValue = (g, T) => value(g, T) + posFeats(g, T).reduce((s, x, i) => s + x * VW[i], 0);
// How much the rest of the round can still swing from here: a second ridge regression for E|outcome − prediction| (test R² 0.11,
// from ~400 in calm positions to ~1300 in open ones); for a normal error σ = E|ε|·√(π/2).
const SWW = [1054.5130267040458,6.85340786483031e-14,-9.20647534951957e-13,-49.998271899491336,-49.998271899510904,-23.844022401602274,-23.844022401581267,332.83519473369245,332.83519473355506,8.655305655834882,8.655305655835564,7.301823477825252,7.301823477824055,-2.7237776477888998e-14,-73.39772334655756,-428.9401231823748,-428.9401231823781,31.974627998797835,31.974627998794915,-123.23113554493142,-123.23113554493126,155.14630789454583,155.1463078944977];
const posSigma = (g, T) => Math.max(150, posFeats(g, T).reduce((s, x, i) => s + x * SWW[i], 0)) * 1.2533;
// Bold utility of a gain g (points more than where the deal stood when the move was chosen): losses at face value, big gains count extra.
// wild: below zero like the exponential utility (a loss counts less than its points), above zero the power part
const boldU = (g, B) => (g < 0 && B.lam ? (Math.exp(B.lam * g / 1000) - 1) * 1000 / B.lam : g + B.a * 1000 * Math.pow(Math.max(0, g) / 1000, B.p));
// E[u] for a position whose rest of the round is ~ N(μ, σ²): 10-point Gauss-Hermite (the convexity sees the swing that is still to come)
const GH = [[0.3429013272, 0.6108626337], [1.0366108298, 0.2401386111], [1.7566836493, 0.0338743945], [2.5327316742, 0.0013436457], [3.4361591188, 0.0000076404]];
function boldEval(g, T, B) {
  const d = posValue(g, T) - B.ref, sd = posSigma(g, T) * Math.SQRT2; let e = 0;
  for (const [t, w] of GH) e += w * (boldU(d + sd * t, B) + boldU(d - sd * t, B));
  return e / Math.sqrt(Math.PI);
}
// horizon: stop after that many moves past the studied move and evaluate the position (null: play to the end of the round)
function rolloutStats(g, seat, acts, P, horizon = null) {
  const team = seat & 1, next = (seat + 1) & 3, before = canCount(g.melds[team]), t0 = g.turns;
  const st = { took: 0, pile: 0, weTook: 0, clean: 0, dirty: 0, seq: 0, weOut: 0, oppOut: 0, caught: 0, hand: 0, turns: 0, win: 0 };
  for (let r = 4; r <= 14; r++) st['tk' + r] = 0; // pile takes by our team, by the rank on top (stripped before reporting)
  let a = null, guard = 0, nextSeen = false, moves = -1;
  for (let j = 0; j < acts.length - 1; j++) E.act(g, seat, acts[j]);
  a = acts[acts.length - 1];
  while (true) {
    if (a) {
      if (!nextSeen && g.turn === next && g.phase === 'draw') { nextSeen = true; if (a.type === 'take') { st.took = 1; st.pile = g.pile.length; } }
      if (a.type === 'take' && (g.turn & 1) === team) { st.weTook++; const tr = RANK[g.pile[g.pile.length - 1]]; if (tr >= 4) st['tk' + tr]++; }
      E.act(g, g.turn, a); a = null; moves++;
    }
    if (g.phase === 'roundEnd' || g.phase === 'gameOver') {
      const r = g.result, after = canCount(g.melds[team]);
      st.clean = after.clean - before.clean; st.dirty = after.dirty - before.dirty; st.seq = after.seq - before.seq;
      if (r.out >= 0) (r.out & 1) === team ? (st.weOut = 1) : (st.oppOut = 1);
      st.caught = r.teams[team].canasta ? 0 : 1; st.hand = r.teams[team].hand; st.turns = g.turns - t0; st.win = g.phase === 'gameOver' && g.winner === team ? 1 : 0;
      return { x: value(g, team), st };
    }
    if (horizon != null && moves >= horizon) { // cut short: what is known so far, and the evaluated position
      const after = canCount(g.melds[team]); st.clean = after.clean - before.clean; st.dirty = after.dirty - before.dirty; st.seq = after.seq - before.seq;
      st.caught = E.hasCanasta(g.melds[team]) ? 0 : 1; st.hand = [g.hands[team], g.hands[team + 2]].reduce((n, h) => n + E.sumVal(h), 0); st.turns = g.turns - t0;
      return { x: posValue(g, team), st };
    }
    if (++guard > 900) return { x: cutValue(g, team), st };
    a = decide(E.view(g, g.turn), P);
  }
}
const cardKey = c => (isWild(c) ? 'w' + RANK[c] : RANK[c] * 4 + SUIT[c]);
// Which human moves we judge: draw-or-take when the pile could be taken, and every throw (incl. "could have gone out").
function coachCands(v, a, P, p) {
  if (v.phase === 'draw') {
    const t = takeOps(v, P, p), can = t && validTake(v, t);
    if (a.type === 'take') return { kind: 'draw', cands: [[a], [{ type: 'draw' }]] };
    if (!can) return null;
    return { kind: 'draw', cands: [[a], [{ type: 'take', ops: t }]] };
  }
  if (a.type !== 'discard' || v.hand.length === 1) return null; // throwing the last card is going out: nothing to judge
  const seen = new Set([cardKey(a.card)]), cands = [[a]];
  const ds = discardScores(v, P, p);
  for (const x of ds) { if (cands.length >= 6) break; const k = cardKey(x.card); if (!seen.has(k)) { seen.add(k); cands.push([{ type: 'discard', card: x.card }]); } }
  for (const x of ds) if ((isWild(x.card) || isBlack3(x.card)) && !seen.has(cardKey(x.card)) && v.pile.length >= 4) { seen.add(cardKey(x.card)); cands.push([{ type: 'discard', card: x.card }]); }
  return { kind: 'discard', cands }; // going out or not is judged on its own (coachOut)
}
// Play every candidate (a list of actions) to the end of the round on the same random deals.
function runCands(v, cands, budget, P, stopped, h = null, raw = false) {
  const n = cands.length, sum = new Float64Array(n), sq = new Float64Array(n), stats = cands.map(() => ({ took: 0, pile: 0, weTook: 0, clean: 0, dirty: 0, seq: 0, weOut: 0, oppOut: 0, caught: 0, hand: 0, turns: 0 }));
  const half = [0, 1].map(() => ({ sum: new Float64Array(n), sq: new Float64Array(n), k: 0 })); // even samples choose, odd ones measure
  const t0 = Date.now(), end = t0 + budget; let k = 0;
  while ((CFG.samples ? k < CFG.samples : Date.now() < end && !(k >= 20 && Date.now() - t0 > 2500 && stopped())) && k < 4000) {
    const base = sample(v); let x0 = 0; k++; half[k & 1].k++;
    for (let i = 0; i < n; i++) {
      let r; try { r = rolloutStats(clone(base), v.seat, cands[i], P, h); } catch (e) { if (!e.rule) throw e; r = { x: value(base, v.seat & 1) - 5000, st: null }; }
      if (i === 0) x0 = r.x; const d = r.x - x0; sum[i] += d; sq[i] += d * d; half[k & 1].sum[i] += d; half[k & 1].sq[i] += d * d;
      if (r.st) for (const f in r.st) stats[i][f] += r.st[f];
    }
    if (!CFG.samples && k >= 300 && k % 50 === 0) { // stop early once the verdict is clear either way
      let b = 0; for (let i = 1; i < n; i++) if (sum[i] > sum[b]) b = i;
      const m = sum[b] / k, s = Math.sqrt(Math.max(1, sq[b] / k - m * m) / k);
      if (b ? m > 4 * s + 80 || m < s : false) break;
    }
  }
  if (k < 20) return null;
  // With many candidates the best-looking one is partly luck; choose on one half of the samples, measure on the other.
  const split = n > 2 && k >= 40, C = split ? half[0] : { sum, sq, k }, M = split ? half[1] : { sum, sq, k };
  const pickM = i => C.sum[i] / C.k, mean = i => M.sum[i] / M.k, se = i => Math.sqrt(Math.max(1, M.sq[i] / M.k - mean(i) ** 2) / M.k);
  let best = 0; for (let i = 1; i < n; i++) if (pickM(i) > pickM(best)) best = i;
  let second = -1; for (let i = 0; i < n; i++) if (i !== best && (second < 0 || pickM(i) > pickM(second))) second = i;
  if (best !== 0 && mean(best) <= 0 && !raw) return null; // the other half did not confirm it
  const avg = i => { const s = {}; for (const f in stats[i]) s[f] = Math.round((stats[i][f] / k) * 100) / 100; s.pile = stats[i].took ? Math.round(stats[i].pile / stats[i].took) : 0; return s; };
  const out = { samples: k, mineIdx: 0, mine: { a: cands[0][cands[0].length - 1], acts: cands[0], st: avg(0) }, means: cands.map((_, i) => Math.round(mean(i))), ses: cands.map((_, i) => Math.round(se(i))) };
  if (best !== 0) Object.assign(out, { verdict: 'worse', bestIdx: best, gain: Math.round(mean(best)), se: Math.round(se(best)), best: { a: cands[best][cands[best].length - 1], acts: cands[best], st: avg(best) } });
  else Object.assign(out, { verdict: 'best', bestIdx: second, gain: Math.round(-mean(second)), se: Math.round(se(second)), best: { a: cands[second][cands[second].length - 1], acts: cands[second], st: avg(second) } });
  return out;
}
// A picture of the table at the moment of the decision (for the end-of-round review).
function snapOf(v, mark) {
  const meld = m => ({ t: m.type, r: m.type === 'set' ? m.rank : null, s: m.type === 'seq' ? m.suit : null, n: m.cards.length, w: E.countWild(m.cards), lo: m.type === 'seq' ? RANK[m.cards[0]] : null, hi: m.type === 'seq' ? RANK[m.cards[m.cards.length - 1]] : null });
  const full = ms => ms.map(m => ({ id: m.id, type: m.type, rank: m.rank, suit: m.suit, cards: m.cards.slice() }));
  return { usFull: full(v.melds[v.seat & 1]), themFull: full(v.melds[1 - (v.seat & 1)]), red3: [v.red3[v.seat & 1].length, v.red3[1 - (v.seat & 1)].length], seat: v.seat, turn: v.turns, hand: v.hand.slice(), us: v.melds[v.seat & 1].map(meld), them: v.melds[1 - (v.seat & 1)].map(meld), top: v.pile.length ? v.pile[v.pile.length - 1] : -1, pile: v.pile.length, counts: v.counts, ...mark };
}
// The moves a person makes in one turn, judged as a whole from the start of the turn:
// what they laid down (or kept) together with the card they threw.
function planTurn(s, mode, P, keep) {
  const p = prep(s); let ops = null;
  if (mode === 'heur') ops = meldAction(s, P, p)?.ops;
  else if (mode === 'dump') ops = meldAction(s, { ...P, minHand: 1 }, p, 'dump')?.ops;
  else if (mode === 'close') ops = closeOps(s, p);
  if ((mode === 'close' || mode === 'dump') && !ops) return null;
  const g = { sim: true, hands: [], melds: s.melds.slice(), scores: s.scores, nextMeld: 1000, phase: 'play', turn: s.seat, known: [[], [], [], []], log: [] };
  g.hands[s.seat] = s.hand.slice();
  if (ops) { try { E.meld(g, s.seat, ops); } catch (e) { if (e.rule) return null; throw e; } }
  const v2 = { ...s, hand: g.hands[s.seat], melds: g.melds };
  const card = keep != null && v2.hand.includes(keep) ? keep : discardScores(v2, P)[0]?.card;
  if (card == null) return null;
  return [...(ops ? [{ type: 'meld', ops }] : []), { type: 'discard', card }];
}
// Laying down what closes one of your own canastas right now (naturals first, then wilds).
function closeOps(s, p) {
  for (const m of p.mine) {
    if (m.cards.length >= 7 || m.cards.length < 4) continue;
    const miss = 7 - m.cards.length;
    if (m.type === 'set') {
      const nat = p.nat[m.rank].slice(0, miss), w = p.wilds.slice(0, miss - nat.length), cards = [...nat, ...w];
      if (cards.length === miss && E.classify([...m.cards, ...cards])) return [{ to: m.id, cards }];
    } else {
      let [lo, hi] = seqEnds(m); const add = []; let go = true;
      while (go && m.cards.length + add.length < 7) { go = false; for (const c of s.hand) if (!isWild(c) && !isThree(c) && SUIT[c] === m.suit && (RANK[c] === lo || RANK[c] === hi) && !add.includes(c)) { RANK[c] === lo ? lo-- : hi++; add.push(c); go = true; break; } }
      if (m.cards.length + add.length === 7) return [{ to: m.id, cards: add }];
    }
  }
  return null;
}
// ---- going out: which way of going out scores most ----
// Once a person goes out the round is over, so different ways of going out differ only in what ends up on the table:
// card points and canasta bonuses (and whether that reaches 10,000). That is exact, no simulation needed.
function applyLine(s, line) { // the team's melds after the line's melds, or null when illegal
  const g = { sim: true, hands: [], melds: s.melds.slice(), scores: s.scores, nextMeld: s.nextMeld ?? 1000, phase: 'play', turn: s.seat, known: [[], [], [], []], log: [] };
  g.hands[s.seat] = s.hand.slice();
  try { for (const x of line.slice(0, -1)) E.meld(g, s.seat, x.ops); } catch (e) { if (e.rule) return null; throw e; }
  const last = line[line.length - 1];
  if (g.hands[s.seat].length !== 1 || g.hands[s.seat][0] !== last.card || !E.hasCanasta(g.melds[s.seat & 1])) return null;
  return g.melds[s.seat & 1];
}
const tableScore = ms => ms.reduce((t, m) => t + E.sumVal(m.cards) + E.meldBonus(m), 0);
function flatOps(s, ms) { // the melds after a line, as one list of ops from the start of the turn
  const ops = [];
  for (const m of ms) { const was = s.melds[s.seat & 1].find(x => x.id === m.id);
    if (!was) ops.push({ cards: m.cards.slice() }); else if (m.cards.length > was.cards.length) ops.push({ to: m.id, cards: m.cards.filter(c => !was.cards.includes(c)) }); }
  return ops;
}
export function bestGoOut(s, line) {
  let ms = applyLine(s, line); if (!ms) return null;
  let cur = { line, score: tableScore(ms) }; const start = cur.score;
  for (let round = 0; round < 3; round++) { // swap the thrown card with one that was laid down, a few times over
    const ops = flatOps(s, ms), d = cur.line[cur.line.length - 1].card; let best = null;
    const homes = [...s.melds[s.seat & 1].map(m => ({ to: m.id })), ...ops.map((o, i) => ({ op: i }))];
    for (let i = 0; i < ops.length; i++) for (const x of ops[i].cards) for (const h of homes) {
      const o2 = ops.map(o => ({ ...o, cards: o.cards.filter(c => c !== x) }));
      if (h.op != null) o2[h.op].cards.push(d); else { const t = o2.find(o => o.to === h.to); t ? t.cards.push(d) : o2.push({ to: h.to, cards: [d] }); }
      const ops2 = o2.filter(o => o.cards.length), l2 = [...(ops2.length ? [{ type: 'meld', ops: ops2 }] : []), { type: 'discard', card: x }];
      const m2 = applyLine(s, l2); if (!m2) continue;
      const sc = tableScore(m2); if (sc > (best?.score ?? cur.score)) best = { line: l2, score: sc, ms: m2 };
    }
    if (!best) break; cur = best; ms = best.ms;
  }
  if (cur.score <= start) return null;
  const before = canCount(applyLine(s, line)), after = canCount(ms);
  return { line: cur.line, pts: cur.score - start, closes: { clean: after.clean - before.clean, dirty: after.dirty - before.dirty, seq: after.seq - before.seq } };
}
// Going out or playing on: judged from the start of the turn, whenever going out was possible.
// Each way is played to the end of the round on the same deals; "playing on" is the best of a few reasonable turns
// that keep the round alive. null when going out was not an option.
export function coachOut(s, acts, a, budget = 4000, P = DEFAULTS, stopped = () => false) {
  const laid = line => line.slice(0, -1).reduce((n, x) => n + x.ops.reduce((m, op) => m + op.cards.length, 0), 0);
  const mine = [...acts, a], went = s.hand.length - laid(mine) === 1;
  let go = went ? mine : null;
  if (!go) {
    const ops = goOutOps(s, P); if (!ops) return null;
    const used = new Set(ops.flatMap(op => op.cards)), left = s.hand.filter(c => !used.has(c)); if (left.length !== 1) return null;
    go = [...(ops.length ? [{ type: 'meld', ops }] : []), { type: 'discard', card: left[0] }];
  }
  const alt = bestGoOut(s, go); // a better way to go out with the same cards (e.g. closing a canasta on the way)
  if (alt) go = alt.line;
  const stays = [], seen = new Set();
  const add = t => { if (!t || s.hand.length - laid(t) < 2) return; const k = JSON.stringify(t); if (!seen.has(k)) { seen.add(k); stays.push(t); } };
  if (!went) add(mine);
  for (const [mode, keep] of [['hold', went ? null : a.card], ['heur'], ['heur', went ? null : a.card]]) add(planTurn(s, mode, P, keep));
  if (!stays.length) return null;
  const lines = [go, ...stays], xs = lines.map(() => []), wins = lines.map(() => 0), end = Date.now() + budget; let k = 0, mineX = 0, mineWin = 0;
  const diff = (i, par) => { let t = 0, q = 0, c = 0; for (let j = par; j < k; j += 2) { const d = xs[0][j] - xs[i][j]; t += d; q += d * d; c++; } const m = t / c; return { m, se: Math.sqrt(Math.max(1, q / c - m * m) / c) }; };
  const bestStay = () => { let b = 1; for (let i = 2; i < lines.length; i++) if (diff(i, 0).m < diff(b, 0).m) b = i; return b; }; // even deals choose, odd deals measure
  while (k < 1500 && (CFG.samples ? k < CFG.samples : Date.now() < end && !(k >= 100 && stopped()))) {
    const base = sample(s);
    for (let i = 0; i < lines.length; i++) {
      try { const r = rolloutStats(clone(base), s.seat, lines[i], P); xs[i].push(r.x); wins[i] += r.st.win; }
      catch (e) { if (!e.rule) throw e; return null; }
    }
    if (went && alt) { const r = rolloutStats(clone(base), s.seat, mine, P); mineX += r.x - xs[0][k]; mineWin += r.st.win; } // the way it was done (ends the round: exact)
    k++;
    if (!CFG.samples && k >= 200 && k % 50 === 0) { const d = diff(bestStay(), 1); if (Math.abs(d.m) > 4 * d.se + 80) break; }
  }
  if (k < 20) return null;
  const bs = bestStay(), d = diff(bs, 1), p = prep(s), shouldGo = d.m > 0;
  const call = { k: 'outCall', oppCan: p.oppCan, opp: s.counts[(s.seat + 1) & 3] + s.counts[(s.seat + 3) & 3], mate: s.counts[(s.seat + 2) & 3] };
  // the chance of winning the whole game in this round, when it is in play at all
  const wGo = Math.round(100 * wins[0] / k), wStay = Math.round(100 * wins[bs] / k);
  if (wGo >= 3 || wStay >= 3 || Math.max(...s.scores) >= E.RULES.target - 3000) Object.assign(call, { winGo: wGo, winStay: wStay });
  const why = [call], lost = went && alt ? Math.round(-mineX / k) : 0; // what the way of going out cost, against the best way
  if (alt) why.unshift({ k: 'betterOut', acts: alt.line, pts: alt.pts, closes: alt.closes, winMine: went ? Math.round(100 * mineWin / k) : null, winAlt: wGo, went });
  if (went && alt && shouldGo) return { kind: 'out', how: true, went, verdict: 'worse', gain: lost, se: 1, samples: k, pile: s.pile.length, next: (s.seat + 1) & 3, why, snap: snapOf(s, { thrown: null, better: null }) };
  return { kind: 'out', went, verdict: went === shouldGo ? 'best' : 'worse', gain: Math.round(Math.abs(d.m)) + (went && !shouldGo ? lost : 0), se: Math.round(d.se), samples: k, pile: s.pile.length, next: (s.seat + 1) & 3,
    why: !went && !shouldGo ? [call] : why, snap: snapOf(s, { thrown: null, better: null }) };
}
export function coachEval(v, a, budget = 900, P = DEFAULTS, stopped = () => false, extra = null) {
  const out = [], p = prep(v);
  const s = extra?.start, acts = extra?.acts || [];
  if (a.type === 'discard' && s?.hand) { const o = coachOut(s, acts, a, Math.min(budget / 5, 6000), P, stopped); if (o) out.push(o); }
  const turnToo = a.type === 'discard' && s && s.hand && v.hand.length > 1;
  const c = extra?.turnOnly ? null : extra?.focus ? { kind: extra.kind, cands: extra.focus } : coachCands(v, a, P, p);
  if (c && c.cands.length >= 2) {
    const r = runCands(v, c.cands, turnToo ? budget / 2 : budget, P, stopped, c.kind === 'discard' ? RACE.h : null);
    if (r) {
      Object.assign(r, { kind: c.kind, pile: v.pile.length, next: (v.seat + 1) & 3 });
      r.why = coachWhy(v, p, r);
      if (r.why) { r.snap = snapOf(v, { thrown: a.type === 'discard' ? a.card : null, better: r.verdict === 'worse' && r.best.a.type === 'discard' ? r.best.a.card : null }); delete r.mine.acts; delete r.best.acts; out.push(r); }
    }
  }
  if (turnToo) { // the whole turn: what was laid down or kept, plus the throw
    const ps = prep(s), human = [...acts, a];
    const oppCan = E.hasCanasta(s.melds[1 - ps.team]), oppMin = Math.min(s.counts[(s.seat + 1) & 3], s.counts[(s.seat + 3) & 3]);
    const close = closeOps(s, ps), worth = acts.length || close || (oppCan && oppMin <= 4);
    if (worth) {
      const seen = new Set([JSON.stringify(human)]), cands = [human];
      for (const [mode, keep] of [['heur'], ['hold', a.card], ['dump'], ['close', a.card], ['heur', a.card]]) {
        const t = planTurn(s, mode, P, keep); if (!t) continue; const k = JSON.stringify(t); if (seen.has(k)) continue; seen.add(k); cands.push(t);
      }
      if (cands.length >= 2) {
        const r = runCands(s, cands, budget / 2, P, stopped);
        if (r) {
          Object.assign(r, { kind: 'turn', pile: s.pile.length, next: (s.seat + 1) & 3 });
          const split = r.verdict === 'worse' ? splitTurn(s, human, r.best.acts, budget / 4, P, stopped) : null;
          r.why = turnWhy(s, ps, r, acts, close, split);
          if (r.why) { r.snap = snapOf(s, { thrown: a.card, better: null }); out.push(r); }
        }
      }
    }
  }
  for (const x of out) { delete x.means; delete x.ses; for (const k of ['mine', 'best']) if (x[k]?.st) for (let r = 4; r <= 14; r++) delete x[k].st['tk' + r]; }
  return out.length ? out : null; // no concrete reason a person can act on: say nothing
}
// A turn is what was laid down plus the card thrown. When the better turn differs in both, which part carried the difference?
// Plays "my melds + the better throw" and "the better melds + my throw" on the same deals.
function splitTurn(s, mine, best, budget, P, stopped) {
  const melds = l => l.filter(x => x.type === 'meld'), card = l => l[l.length - 1].card;
  if (cardKey(card(mine)) === cardKey(card(best)) || JSON.stringify(melds(mine)) === JSON.stringify(melds(best))) return null;
  const ok = l => { const g = { sim: true, hands: [], melds: s.melds.slice(), scores: s.scores, nextMeld: s.nextMeld ?? 1000, phase: 'play', turn: s.seat, known: [[], [], [], []], log: [] };
    g.hands[s.seat] = s.hand.slice(); try { for (const x of melds(l)) E.meld(g, s.seat, x.ops); } catch (e) { if (e.rule) return false; throw e; }
    return g.hands[s.seat].includes(card(l)) && g.hands[s.seat].length >= 2; };
  const H = [...melds(mine), { type: 'discard', card: card(best) }], K = [...melds(best), { type: 'discard', card: card(mine) }];
  if (!ok(H) || !ok(K)) return null;
  const r = runCands(s, [mine, H, K], budget, P, stopped, null, true); if (!r) return null;
  return { throwPart: r.means[1], meldPart: r.means[2], card: card(mine), better: card(best) };
}
// Reasons about laying down and keeping, from the start of the turn.
function turnWhy(s, p, o, acts, close, split = null) {
  const worse = o.verdict === 'worse'; if (!worse) return null;
  // the throw carried the difference, not what was laid down: say that, and leave out reasons about laying down
  if (split && split.throwPart >= Math.max(0.6 * o.gain, 25) && split.meldPart <= split.throwPart / 2) {
    const u = unseen(s), next = (s.seat + 1) & 3;
    return [{ w: 70, k: 'turnThrow', card: split.card, better: split.better, meldPart: Math.max(0, Math.round(split.meldPart)), throwPart: Math.round(split.throwPart),
      fb: rankFacts(s, p, u, RANK[split.card], next), fg: rankFacts(s, p, u, RANK[split.better], next) }];
  }
  const u = unseen(s);
  const G = o.best.st, B = o.mine.st, goodActs = o.best.acts, R = [];
  const melded = acts.flatMap(x => x.ops.flatMap(op => op.cards)), goodMelded = goodActs.filter(x => x.type === 'meld').flatMap(x => x.ops.flatMap(op => op.cards));
  const cansG = G.clean + G.dirty + G.seq, cansB = B.clean + B.dirty + B.seq;
  if (close) { // a canasta could have been closed right now and was not
    const id = close[0].to, m = p.mine.find(x => x.id === id), added = acts.flatMap(x => x.ops.filter(op => op.to === id)).reduce((t, op) => t + op.cards.length, 0), closedIt = m.cards.length + added >= 7;
    const worth = (G.clean - B.clean) * 500 + (G.dirty - B.dirty) * 300 + (G.seq - B.seq) * 1500 + (B.caught - G.caught) * 600; // canasta points the closing brought
    if (!closedIt && goodMelded.some(c => close[0].cards.includes(c)) && worth >= 60)
      R.push({ w: 90, k: 'missedCanasta', cards: close[0].cards, rank: m.type === 'set' ? m.rank : null, seq: m.type === 'seq', n: m.cards.length, clean: m.type === 'set' && !E.countWild([...m.cards, ...close[0].cards]) });
  }
  for (let r = 4; r <= 14; r++) { // laid down a whole pair that was the ticket to the pile
    const had = p.nat[r].length, gone = melded.filter(c => RANK[c] === r).length;
    // only a live rank: the opponents (who throw to us) have no set of it, and at least two more are out there;
    // and in the simulations the pair really did take piles with that rank on top
    const live = !p.opp.some(m => m.type === 'set' && m.rank === r) && u.rk[r] >= 2;
    if (had >= 2 && gone >= had - 1 && had - gone < 2 && goodMelded.filter(c => RANK[c] === r).length <= had - 2 && live && (G['tk' + r] ?? 0) - (B['tk' + r] ?? 0) >= 0.05) { R.push({ w: 60, k: 'meldedPairAway', rank: r, out: u.rk[r] }); break; }
  }
  const oppCan = E.hasCanasta(s.melds[1 - p.team]), oppMin = Math.min(s.counts[(s.seat + 1) & 3], s.counts[(s.seat + 3) & 3]);
  if (!melded.length && goodMelded.length >= 2 && oppCan && oppMin <= 4 && B.hand - G.hand >= 40) {
    // every group of the better plan, and for a first meld the total against the minimum (a partial list looked short of it)
    const groups = goodActs.filter(x => x.type === 'meld').flatMap(x => x.ops.map(op => op.cards));
    R.push({ w: 80, k: 'heldTooMuch', oppMin, pts: Math.round(B.hand - G.hand), cards: goodMelded.slice(0, 6), groups, open: !p.opened, total: E.sumVal(goodMelded), min: E.RULES.minMeld(s.scores[p.team]) });
  }
  if (!R.length) return null;
  R.sort((a, b) => b.w - a.w);
  return R.slice(0, 2);
}
// ---------- concrete reasons, the kind a player can learn from ----------
// Each reason is a fact about this table, checked against what the simulations showed.
// ---------- facts from the table, to say WHY a move is better (not only that the simulations liked it) ----------
// What everyone saw about one rank and one player: cards they took from the pile and still hold, their own recent throws of it,
// passing on the pile when it was on top (with a plain pair enough), and how many copies can still be out there.
function rankFacts(v, p, u, r, who) {
  const kn = v.known[who].filter(c => !isWild(c) && RANK[c] === r), ago = t => Math.max(1, Math.round((v.turns - t) / 4));
  const knownAgo = kn.length ? ago(Math.min(...kn.map(c => v.knownT?.[who]?.[c] ?? v.turns))) : null;
  const d = v.discards[who], i = d.lastIndexOf(r), q = v.passed[who].filter(x => x.r === r && x.need === 2 && x.open).at(-1);
  const theirs = v.melds[who & 1].find(m => m.type === 'set' && m.rank === r);
  return { r, known: kn.length, knownAgo, threwAgo: i >= 0 ? d.length - i : null, threwEver: i >= 0, passedAgo: q ? ago(q.turn) : null,
    out: outThere(v, u, r), mine: p.nat[r].length, theirSet: theirs ? theirs.cards.length : 0, throws: d.length };
}
// What a card does for its holder right now.
function cardRole(v, p, c) {
  if (isWild(c)) return { k: 'wild' };
  if (isBlack3(c)) return { k: 'black3' };
  const r = RANK[c], su = SUIT[c];
  if (p.sets[r]) return { k: 'fitSet', r, n: p.sets[r].cards.length };
  const sq = p.seqs.find(m => m.cards.length < 7 && m.suit === su && seqEnds(m).includes(r)); if (sq) return { k: 'fitSeq', n: sq.cards.length };
  if (p.nat[r].length >= 2) return { k: 'pair', r, n: p.nat[r].length };
  const near = v.hand.filter(x => x !== c && !isWild(x) && SUIT[x] === su && Math.abs(RANK[x] - r) <= 2 && RANK[x] !== r);
  if (near.length >= 1) return { k: 'run', near };
  return { k: 'single', r };
}
// Cards left in hand that do nothing yet (no pair, no table set or run, no run partner, not wild), after throwing one card.
function deadAfter(v, p, thrown) {
  const h = v.hand.filter(c => c !== thrown), cnt = {}; for (const c of h) if (!isWild(c)) cnt[RANK[c]] = (cnt[RANK[c]] || 0) + 1;
  return h.filter(c => { if (isWild(c)) return false; if (isThree(c)) return true; const r = RANK[c];
    if (p.sets[r] || cnt[r] >= 2) return false; if (p.seqs.some(m => m.cards.length < 7 && m.suit === SUIT[c] && seqEnds(m).includes(r))) return false;
    return !h.some(x => x !== c && !isWild(x) && SUIT[x] === SUIT[c] && Math.abs(RANK[x] - r) <= 2 && RANK[x] !== r); }).length;
}
// Copies of a rank in other players' hands: never seen, or seen when someone took them from the pile.
const outThere = (v, u, r) => u.rk[r] + [1, 2, 3].reduce((t, d) => t + v.known[(v.seat + d) & 3].filter(c => RANK[c] === r).length, 0);
function safeWhy(v, p, u, c, next) {
  if (isBlack3(c)) return { k: 'black3' };
  if (isWild(c)) return { k: 'freeze', need: 3 + E.countWild(v.pile) };
  const r = RANK[c];
  const d = v.discards[next], i = d.lastIndexOf(r); if (i >= 0 && d.length - i <= 3) return { k: 'theyThrew', rank: r };
  // passing says "no pair" only if a plain pair was enough and they had already laid down (so the minimum was no obstacle)
  const q = v.passed[next].find(x => x.r === r && v.turns - x.turn <= 8 && x.need === 2 && x.open); if (q) return { k: 'theyPassed', rank: r };
  const out = outThere(v, u, r); if (out <= 2) return { k: 'seen', rank: r, out }; // copies still out there, in any hand: what a pair depends on
  return null;
}
function coachWhy(v, p, o) {
  const u = unseen(v), next = o.next, worse = o.verdict === 'worse';
  const good = worse ? o.best : o.mine, bad = worse ? o.mine : o.best, G = good.st, B = bad.st;
  const R = [];
  if (o.kind === 'discard') {
    const bc = bad.a.type === 'discard' ? bad.a.card : null, gc = good.a.type === 'discard' ? good.a.card : null;
    if (bc != null && !isWild(bc) && !isThree(bc)) {
      const r = RANK[bc], need = 2 + E.countWild(v.pile), kn = v.known[next].filter(c => RANK[c] === r).length;
      const feeds = B.took - G.took;
      if (kn >= need && feeds >= 0.3) R.push({ w: 90, k: 'knownPair', rank: r, n: kn, who: next, f: rankFacts(v, p, u, r, next), pile: v.pile.length + 1, safe: gc != null ? safeWhy(v, p, u, gc, next) : null, gc });
      else if (feeds >= 0.15 && v.pile.length >= 5) {
        const seen = 8 - u.rk[r] - p.nat[r].length;
        if (outThere(v, u, r) >= 3) R.push({ w: 70, k: 'liveRank', rank: r, seen, unseen: outThere(v, u, r), f: rankFacts(v, p, u, r, next), fg: gc != null && !isWild(gc) && !isThree(gc) ? rankFacts(v, p, u, RANK[gc], next) : null, who: next, pile: v.pile.length + 1, kn, safe: gc != null ? safeWhy(v, p, u, gc, next) : null, gc });
      }
      const fit = p.sets[r] || p.seqs.some(m => m.cards.length < 7 && m.suit === SUIT[bc] && seqEnds(m).includes(r));
      const cans = (G.clean + G.dirty + G.seq) - (B.clean + B.dirty + B.seq);
      if (fit && cans >= 0.1) R.push({ w: 60, k: 'ownFit', card: bc, rank: r, seq: !p.sets[r] });
      else if (p.nat[r].length === 2 && v.pile.length >= 4 && G.weTook - B.weTook >= 0.04) { // keeping the pair really did win the pile in the simulations
        const takeOurs = cans >= 0.08 || G.weOut - B.weOut >= 0.08;
        if (takeOurs) R.push({ w: 50, k: 'brokePair', rank: r });
      }
    }
    if (bc != null && isWild(bc) && v.pile.length < 6) R.push({ w: 55, k: 'wastedWild', card: bc, pile: v.pile.length });
    if (!R.length && worse && bc != null && gc != null) { // no rule of thumb fits: say what the simulations saw
      const cans = (G.clean + G.dirty + G.seq) - (B.clean + B.dirty + B.seq);
      const nat = c => !isWild(c) && !isThree(c);
      if (B.took - G.took >= 0.12 && v.pile.length >= 3) R.push({ w: 20, k: 'simTake', card: bc, gc, who: next, fb: nat(bc) ? rankFacts(v, p, u, RANK[bc], next) : null, fg: nat(gc) ? rankFacts(v, p, u, RANK[gc], next) : null, sg: safeWhy(v, p, u, gc, next), a: Math.round(B.took * 100), b: Math.round(G.took * 100), who: next, pile: v.pile.length + 1 });
      else if (cans >= 0.15) R.push({ w: 20, k: 'simCans', card: bc, gc, rb: cardRole(v, p, bc), rg: cardRole(v, p, gc), a: Math.round((B.clean + B.dirty + B.seq) * 100), b: Math.round((G.clean + G.dirty + G.seq) * 100) });
      else if (G.weOut - B.weOut >= 0.12) R.push({ w: 20, k: 'simOut', card: bc, gc, db: deadAfter(v, p, bc), dg: deadAfter(v, p, gc), rb: cardRole(v, p, bc), a: Math.round(B.weOut * 100), b: Math.round(G.weOut * 100) });
    }
    if (!worse && gc != null) { // a good throw: say what made it safe
      const sw = safeWhy(v, p, u, gc, next);
      if (sw && B.took - G.took >= 0.15) R.push({ w: 65, k: 'safeThrow', safe: sw, card: gc, risky: bc, pile: v.pile.length + 1, who: next });
    }
  } else { // draw or take
    const takeGood = good.a.type === 'take', top = v.pile[v.pile.length - 1];
    const useful = v.pile.filter(c => isWild(c) || p.sets[RANK[c]] || p.nat[RANK[c]].length >= 1).length, wild = E.countWild(v.pile);
    const oppMin = Math.min(v.counts[(v.seat + 1) & 3], v.counts[(v.seat + 3) & 3]);
    let opens = null; // not opened yet: could the pile have opened the team right now?
    if (!p.opened && top != null && !isWild(top) && !isThree(top)) { const mo = E.maxOpen(v.hand, top, 2 + wild), min = E.RULES.minMeld(v.scores[p.team]); if (mo && mo.value >= min) opens = { value: mo.value, min }; }
    if (takeGood) R.push({ w: 70, k: 'shouldTake', n: v.pile.length, useful, wild, top, opens });
    else if (oppMin <= 5 && E.hasCanasta(v.melds[1 - p.team])) R.push({ w: 70, k: 'lateTake', n: v.pile.length, pts: E.sumVal(v.pile), oppMin });
    else if (v.pile.length >= 3 && useful <= 1) R.push({ w: 50, k: 'junkTake', n: v.pile.length, pts: E.sumVal(v.pile) });
  }
  if (!R.length) return null;
  R.sort((a, b) => b.w - a.w);
  return R.slice(0, 2);
}

// ---------- studying the choice while the person is still thinking ----------
// While a person is on turn, every possible throw (or take-vs-draw) is played out again and again.
// The moment they choose, the verdict for their choice is ready: no waiting for the next turn.
export function coachPre(v, budget = 60000, P = DEFAULTS, stopped = () => false) {
  const p = prep(v); let cands = [], kind;
  if (v.phase === 'draw') {
    const t = takeOps(v, P, p); if (!t || !validTake(v, t)) return null;
    kind = 'draw'; cands = [[{ type: 'take', ops: t }], [{ type: 'draw' }]];
  } else {
    if (v.hand.length < 2) return null;
    kind = 'discard'; const seen = new Set();
    for (const c of v.hand) { const k = cardKey(c); if (seen.has(k)) continue; seen.add(k); cands.push([{ type: 'discard', card: c }]); }
  }
  const n = cands.length, xs = [], stats = cands.map(() => ({ took: 0, pile: 0, weTook: 0, clean: 0, dirty: 0, seq: 0, weOut: 0, oppOut: 0, caught: 0, hand: 0, turns: 0 })), cnt = new Array(n).fill(0);
  const bases = [], ph = [], cut = kind === 'discard' ? RACE.h : null; let alive = [...Array(n).keys()];
  // progressive deepening: cut simulations first; after RACE.deep ms only the moves still in the race, played to the end of the round
  const t0 = Date.now(), end = t0 + budget; let k = 0, phase = 1;
  while (Date.now() < end && !(k >= 1 && stopped()) && k < 3000) {
    if (phase === 1 && cut != null && RACE.deep && Date.now() - t0 >= RACE.deep) phase = 2;
    const h = phase === 1 ? cut : null, base = sample(v), row = new Float64Array(n).fill(NaN); k++; bases.push(base); ph.push(phase);
    for (const i of alive) {
      let r; try { r = rolloutStats(clone(base), v.seat, cands[i], P, h); } catch (e) { if (!e.rule) throw e; r = { x: value(base, v.seat & 1) - 5000, st: null }; }
      row[i] = r.x; cnt[i]++; if (r.st) for (const f in r.st) stats[i][f] += r.st[f];
    }
    xs.push(...row);
    // racing: a move whose best case (mean + z·se of its paired difference) is still below the leader stops being played.
    // Its column is filled in later only if the person picks it.
    const rows = []; for (let j = 0; j < k; j++) if (ph[j] === phase) rows.push(j); // compare like with like: cut with cut, full with full
    if (RACE.z && rows.length >= RACE.m0 && rows.length % 5 === 0 && alive.length > 2) {
      const m = rows.length, mean = i => { let t = 0; for (const j of rows) t += xs[j * n + i]; return t / m; };
      const L = alive.reduce((b, i) => (mean(i) > mean(b) ? i : b), alive[0]);
      const keep = alive.filter(i => { if (i === L) return true; let t = 0, q = 0; for (const j of rows) { const d = xs[j * n + i] - xs[j * n + L]; t += d; q += d * d; } const mm = t / m, se = Math.sqrt(Math.max(1, q / m - mm * mm) / m); return mm + RACE.z * se >= 0; });
      alive = keep.length >= 2 ? keep : alive;
    }
  }
  return { kind, cands, n, k, xs, stats, cnt, alive, h: cut, ph, _bases: bases };
}
// Calibrated offline on 75 decision points x 800 deals (z=1.5 after 30: about 1.6x more bad throws caught at ~2 s, same false-alarm rate).
// h: throws are judged on simulations cut 24 moves after the throw + the learned evaluation. Measured on 30 decision points x 6000 deals:
// at 1 s of thinking 90% of bad throws caught vs 56% with full simulations, at the same false-alarm rate (tools/race).
// deep: after 4 s of thinking, switch to full simulations of the moves still in the race (offline: 5-10 s turns 92-95% vs 87-93%)
export const RACE = { z: 1.5, m0: 30, h: 24, deep: 4000 };
// The deals a verdict rests on: once deepened, the first 500 full ones (enough, and quick to fill in); otherwise all of them.
function verdictRows(pre, minSamples = 25) {
  const all = [...Array(pre.k).keys()], full = pre.ph ? all.filter(t => pre.ph[t] === 2) : [];
  return full.length >= 2 * minSamples ? full.slice(0, 500) : all;
}
// Fill in one move on every stored deal where it was not played (the person picked a move the race had dropped).
export function coachFill(pre, idx, P = DEFAULTS) {
  const { v, cands, n, k, xs, stats, cnt, h, ph, _bases: bases } = pre;
  for (const j of verdictRows(pre)) if (Number.isNaN(xs[j * n + idx])) {
    let r; try { r = rolloutStats(clone(bases[j]), v.seat, cands[idx], P, ph && ph[j] === 2 ? null : h); } catch (e) { if (!e.rule) throw e; r = { x: value(bases[j], v.seat & 1) - 5000, st: null }; }
    xs[j * n + idx] = r.x; cnt[idx]++; if (r.st) for (const f in r.st) stats[idx][f] += r.st[f];
  }
  return { idx, col: Array.from({ length: k }, (_, j) => xs[j * n + idx]), st: stats[idx], cnt: cnt[idx] };
}
export const moveIndex = (pre, a) => pre.cands.findIndex(c => c[0].type === a.type && (a.type !== 'discard' || cardKey(c[0].card) === cardKey(a.card)));
// When the quick verdict is not clear: keep studying only the person's move and the two best-looking others
// (a sample then costs 3 simulations instead of one per card in hand, so the answer gets sure much sooner).
export function focusCands(pre, a) {
  if (!pre || pre.kind !== 'discard' || a.type !== 'discard') return null;
  const { cands, n, k, xs } = pre, me = cands.findIndex(c => c[0].type === 'discard' && cardKey(c[0].card) === cardKey(a.card)); if (me < 0) return null;
  const mean = i => { let t = 0; for (let j = 0; j < k; j++) t += xs[j * n + i]; return t / k; };
  const others = [...Array(n).keys()].filter(i => i !== me && !Number.isNaN(mean(i))).sort((x, y) => mean(y) - mean(x)).slice(0, 2);
  return others.length ? [cands[me], ...others.map(i => cands[i])] : null;
}
// The verdict for what the person actually did, from the study above.
export function coachPick(v, pre, a, minSamples = 25) {
  if (!pre || pre.k < minSamples) return null;
  const { cands, n, k, xs, stats } = pre;
  const same = c => (c[0].type === a.type && (a.type !== 'discard' || cardKey(c[0].card) === cardKey(a.card)));
  const me = cands.findIndex(same); if (me < 0) return null;
  // Picking the best of many moves and then measuring it on the same samples overstates the gain
  // (with 11 equal moves one of them looks "clearly better" by luck). So the even samples choose, the odd ones measure.
  const use = verdictRows(pre, minSamples); // deepened: only (up to 500) full simulations
  const diff = (i, j, par = -1) => { let s = 0, q = 0, c = 0; use.forEach((t, u) => { if (par >= 0 && (u & 1) !== par) return; const d = xs[t * n + i] - xs[t * n + j]; s += d; q += d * d; c++; }); const m = s / c; return { m, se: Math.sqrt(Math.max(1, q / c - m * m) / c) }; };
  const split = use.length >= 2 * minSamples, pick = split ? 0 : -1, meas = split ? 1 : -1;
  let best = me; for (let i = 0; i < n; i++) if (i !== me && diff(i, best, pick).m > 0) best = i;
  const avg = i => { const c = pre.cnt ? Math.max(1, pre.cnt[i]) : k, s = {}; for (const f in stats[i]) s[f] = Math.round((stats[i][f] / c) * 100) / 100; s.pile = stats[i].took ? Math.round(stats[i].pile / stats[i].took) : 0; return s; };
  const out = { kind: pre.kind, samples: k, pile: v.pile.length, next: (v.seat + 1) & 3, mine: { a: cands[me][cands[me].length - 1], st: avg(me) } };
  if (best !== me) { const d = diff(best, me, meas); if (d.m <= 0) return null; Object.assign(out, { verdict: 'worse', gain: Math.round(d.m), se: Math.round(d.se), best: { a: cands[best][cands[best].length - 1], st: avg(best) } }); }
  else { // the person picked the best: compare with the runner-up
    let sec = -1, sd = null; for (let i = 0; i < n; i++) if (i !== me) { const d = diff(me, i, pick); if (Number.isFinite(d.m) && (!sd || d.m < sd.m)) { sd = d; sec = i; } } // a dropped move has no data on these deals
    if (sec < 0) return null; sd = diff(me, sec, meas); if (!(sd.m > 0) || !Number.isFinite(sd.se)) return null;
    Object.assign(out, { verdict: 'best', gain: Math.round(sd.m), se: Math.round(sd.se), best: { a: cands[sec][cands[sec].length - 1], st: avg(sec) } });
  }
  const p = prep(v); out.why = coachWhy(v, p, out);
  if (!out.why) return null;
  out.snap = snapOf(v, { thrown: a.type === 'discard' ? a.card : null, better: out.verdict === 'worse' && out.best.a.type === 'discard' ? out.best.a.card : null });
  return out;
}
export const _internal = { bestThrow: v => discardScores(v, DEFAULTS)[0].card, sample: v => sample(v), clone: g => clone(g), rolloutStats: (g, s, a, P, h) => rolloutStats(g, s, a, P, h), cardKey: c => cardKey(c) };
