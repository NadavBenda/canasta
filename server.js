import http from 'node:http'; import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { WebSocketServer } from 'ws';
import * as E from './public/engine.js'; import { decide, coachPick, focusCands, moveIndex, goOutOps } from './bot.js';
const DIR = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(DIR, 'public'), DATA = process.env.DATA || path.join(DIR, 'data');
const PORT = +process.env.PORT || 8473, BUDGET = +process.env.BUDGET || 900, PACE = +(process.env.PACE ?? 1300), SAME = +(process.env.SAME ?? 2400); // SAME: between steps of one bot's turn
fs.mkdirSync(DATA, { recursive: true });
const FILE = path.join(DATA, 'rooms.json'); let rooms = {};
try { rooms = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
for (const c in rooms) if (Date.now() - rooms[c].last > 60 * 864e5) delete rooms[c];
let saveT = null;
const write = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(rooms, (k, v) => (k[0] === '_' || k === 'tstart' || k === 'fed' ? undefined : v))); fs.renameSync(FILE + '.tmp', FILE); };
const save = () => { saveT ??= setTimeout(() => { saveT = null; write(); }, 400); };

// ---- playing without internet (hotspot): the addresses the other phones can open ----
const HOST = process.env.HOST || '127.0.0.1';
const isPrivate = a => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
const reached = new Set(); // addresses of this machine that other phones already used (for when the system hides them)
function lanUrls() {
  if (HOST !== '0.0.0.0' && HOST !== '::') return isPrivate(HOST) ? [`http://${HOST}:${PORT}`] : null; // not listening for other phones
  let nets = {}; try { nets = os.networkInterfaces(); } catch {}
  const rank = n => (/^(ap|swlan|softap)/.test(n) ? 0 : /^(wlan|wl|en|eth)/.test(n) ? 1 : 2);
  const found = Object.entries(nets).filter(([n]) => !/^(lo|rmnet|v4-|ccmni|tun|dummy|pdp|clat|docker|br-|veth)/.test(n)).sort((a, b) => rank(a[0]) - rank(b[0]))
    .flatMap(([, xs]) => (xs || []).filter(x => x.family === 'IPv4' && !x.internal && isPrivate(x.address)).map(x => x.address));
  return [...new Set([...found, ...reached])].map(a => `http://${a}:${PORT}`);
}
// ---- bots ----
let worker, wid = 0; const jobs = new Map();
function spawn() {
  worker = new Worker(path.join(DIR, 'botworker.js'));
  worker.on('message', ({ id, a, why }) => { jobs.get(id)?.({ a, why }); jobs.delete(id); });
  worker.on('error', e => { console.error(e); for (const f of jobs.values()) f({}); jobs.clear(); spawn(); });
}
spawn();
// The coach runs in its own worker so it never slows the computer players down.
let coachW, cid = 0, running = null; const cjobs = new Map(), cqueue = [];
const COACH = +(process.env.COACH ?? 30000); // longest a single move may be studied; normally it stops earlier
const stopFlag = new Int32Array(new SharedArrayBuffer(4)); // the id of the job that should stop now
function spawnCoach() {
  coachW = new Worker(path.join(DIR, 'coachworker.js'), { workerData: { stop: stopFlag.buffer } });
  coachW.on('message', ({ id, r }) => { if (process.env.COACH_LOG) console.log('coach job', id, ...(Array.isArray(r) ? r.map(x => `${x.kind} ${x.verdict} ${x.gain}±${x.se} n=${x.samples} [${(x.why || []).map(w => w.k)}]`) : [r ? (r.col ? `fill ${r.col.length}` : `pre k=${r.k} alive ${r.alive?.length}/${r.n}`) : 'nothing'])); const j = cjobs.get(id); cjobs.delete(id); running = null; j?.done(r); nextCoach(); });
  coachW.on('error', e => { console.error(e); for (const j of cjobs.values()) j.done(null); cjobs.clear(); cqueue.length = 0; running = null; spawnCoach(); });
}
function nextCoach() { if (running || !cqueue.length) return; running = cqueue.shift(); coachW.postMessage(running.msg); }
const stopCoach = id => Atomics.store(stopFlag, 0, id);
// A move is studied while the others play: until the same player's turn comes back,
// or the next human move needs the coach (that one then starts and this one keeps what it has).
function addCoach(room, seat, round, turn, id, rs, deal) {
  if (!rs || room.game?.round !== round || (deal && room.game.deal !== deal)) return; // a restarted deal keeps the round number
  room.coach = (room.coach || []).filter(x => x.round === round);
  rs.forEach((r, i) => {
    const x = { id: id * 2 + i, seat, turn, round, ...r };
    if (x.kind === 'discard' || x.why?.some(w => w.k === 'turnThrow')) x.after = room.fed?.[round + ':' + turn];
    // the throw and the whole turn are one moment: one note, the bigger verdict, the lessons of both (each lesson once)
    const decision = k => (k === 'draw' || k === 'out' ? k : 'throw');
    const same = room.coach.find(e => e.seat === seat && e.round === round && e.turn === turn && decision(e.kind) === decision(x.kind)); // one note per decision
    if (same) {
      if (x.verdict !== same.verdict) { if (x.gain > same.gain) Object.assign(same, { ...x, id: same.id }); return; } // a good throw in a bad turn: the bigger one speaks
      const big = x.gain > same.gain, why = lessons([...(big ? x.why : same.why), ...(big ? same.why : x.why)]), after = same.after || x.after;
      if (big) Object.assign(same, { ...x, id: same.id }); same.why = why; if (after) same.after = after; return;
    }
    room.coach.push(x);
  });
  push(room);
}
const LESSON = { brokePair: 'pair', meldedPairAway: 'pair', knownPair: 'feed', liveRank: 'feed', simTake: 'feed', turnThrow: 'feed' };
const lessons = ws => ws.filter((w, i) => ws.findIndex(y => (LESSON[y.k] || y.k) === (LESSON[w.k] || w.k)) === i).slice(0, 3);
const coachOn = (room, seat) => COACH && room.seats[seat]?.pid && !room.seats[seat].auto && !room.seats[seat].noCoach;
function queueJob(job, urgent = false) {
  cjobs.set(job.id, job);
  if (urgent) { cqueue.unshift(job); return nextCoach(); } // short and needed now: goes first without dropping anything
  if (running) stopCoach(running.id);
  for (const q of cqueue.splice(0)) if (q.keep) cqueue.push(q); else { cjobs.delete(q.id); q.done(null); } // an older job that never started is dropped, unless it judges going out
  cqueue.push(job); nextCoach();
}
// After the move: studies what could not be prepared (the whole turn with what was laid down).
function coachMove(room, seat, v, a, extra, quick = null) {
  if (!coachOn(room, seat)) return;
  const id = ++cid, round = room.game.round, turn = room.game.turns, deal = room.game.deal;
  // quick: the first verdict, kept if the longer study ends with nothing to say about the throw
  const keep = rs => (quick && !(rs || []).some(r => r.kind === 'discard') ? [...(rs || []), quick] : rs);
  const mayOut = a.type === 'discard' && extra?.start && (v.hand.length === 1 || !!safe(() => goOutOps(extra.start)));
  queueJob({ id, room, seat, keep: mayOut, msg: { id, v, a, budget: COACH, extra }, done: rs => addCoach(room, seat, round, turn, id, keep(rs), deal) });
}
// While a person is on turn: study every choice they could make, so the verdict is ready the moment they choose.
const preKey = (g, s) => `${g.round}:${g.turns}:${g.phase}:${g.pile.length}:${g.hands[s].slice().sort((x, y) => x - y).join(',')}`;
function coachPreStart(room) {
  const g = room.game; if (!COACH || !g || (g.phase !== 'draw' && g.phase !== 'play')) return;
  const seat = g.turn; if (!coachOn(room, seat)) return;
  const key = preKey(g, seat); if (room._pre?.key === key) return;
  const id = ++cid, v = JSON.parse(JSON.stringify(E.view(g, seat)));
  const pre = room._pre = { id, key, seat, v, result: undefined, onDone: null };
  queueJob({ id, room, seat, msg: { id, type: 'pre', v, budget: 180000 }, done: r => { pre.result = r || null; pre.onDone?.(); } });
}
// The person chose: stop the study and judge exactly that choice. Falls back to studying afterwards if there was no time.
function coachChoice(room, seat, key, before, a, extra) {
  const pre = room._pre, g = room.game, round = g.round, turn = g.turns, deal = g.deal;
  const fallback = () => coachMove(room, seat, before, a, extra);
  if (!coachOn(room, seat) || !pre || pre.key !== key || pre.seat !== seat) return fallback();
  room._pre = null;
  const finish = () => {
    const r = pre.result, x = r ? coachPick(pre.v, r, a) : null, sure = x && x.gain > 2.5 * x.se;
    if (!r || r.k < 50) { if (x) addCoach(room, seat, round, turn, pre.id, [x], deal); return fallback(); }
    if (sure || a.type !== 'discard') { if (x) addCoach(room, seat, round, turn, pre.id, [x], deal); if (extra) coachMove(room, seat, before, a, { ...extra, turnOnly: true }); return; }
    // not sure yet: go on with just this move and the two best others while the others play (the whole turn is judged in the same job)
    const focus = focusCands(r, a);
    if (focus) coachMove(room, seat, before, a, { ...(extra || {}), focus, kind: 'discard' }, x);
    else if (extra) coachMove(room, seat, before, a, { ...extra, turnOnly: true });
  };
  // the race may have stopped playing the move the person picked: fill it in on the same deals first (a fraction of a second)
  const fill = () => {
    const r = pre.result, i = r ? moveIndex(r, a) : -1;
    if (i < 0 || r.alive.includes(i)) return finish();
    const id = ++cid, t0 = Date.now();
    queueJob({ id, room, seat, msg: { id, type: 'fill', pre: pre.id, idx: i }, done: f => {
      if (process.env.COACH_LOG) console.log('coach fill', Date.now() - t0, 'ms');
      if (f) { for (let j = 0; j < r.k; j++) r.xs[j * r.n + i] = f.col[j]; r.stats[i] = f.st; r.cnt[i] = f.cnt; r.alive = [...r.alive, i]; } else r.k = 0; // lost: fall back to studying afterwards
      finish();
    } }, true);
  };
  if (pre.result !== undefined) fill(); else { pre.onDone = fill; stopCoach(pre.id); }
}
if (COACH) spawnCoach();
// The next player took the pile right after a person's throw: keep it with that throw (the coach mentions it).
function noteTaken(room, taker, turn, n) {
  const g = room.game, from = (taker + 3) & 3; if (!room.seats[from]?.pid) return;
  const key = g.round + ':' + turn; (room.fed ||= {})[key] = { n, who: taker };
  const x = (room.coach || []).find(e => e.seat === from && e.round === g.round && e.turn === turn && (e.kind === 'discard' || e.why?.some(w => w.k === 'turnThrow')));
  if (x) { x.after = room.fed[key]; }
}
function coachTurn(room) { // the player is on turn again: wrap up the study of their last move
  // wrap up when the player before them starts, so the note is on screen before their own turn comes back
  const g = room.game; if (running && !running.msg.type && running.room === room && g && (g.turn === running.seat || g.turn === ((running.seat + 3) & 3)) && g.phase === 'draw') stopCoach(running.id);
}
const ask = (v, level, memory, style, budget = BUDGET) => new Promise(r => { const id = ++wid; jobs.set(id, r); worker.postMessage({ id, v, level, memory, style, budget }); setTimeout(() => { if (jobs.delete(id)) r({}); }, 15000); });
const VER = crypto.createHash('md5').update(['app.js', 'engine.js', 'style.css', 'art.js', 'sound.js', 'index.html'].map(f => fs.readFileSync(path.join(PUB, f))).join('')).digest('hex').slice(0, 8);
// "very hard" is the hard player with a perfect memory; every other level remembers like a very good person.
// (Older tables that chose a perfect memory separately count as very hard.)
// level -> [how it decides, how it remembers, style]. Hard and bold: perfect memory, calibrated vs hard: -36 ± 90 per round (sharp memory: -136 ± 96). Older tables that chose a perfect memory separately count as "too hard".
const LEVELS = { easy: ['easy', 'human', 'normal'], medium: ['medium', 'human', 'normal'], hard: ['hard', 'good', 'normal'], daring: ['hard', 'perfect', 'wild'], expert: ['hard', 'perfect', 'normal'] };
const OLD_LEVEL = { bold: 'daring', wild: 'daring' }; // levels that were folded into "hard and daring"
const levelName = room => { const l = OLD_LEVEL[room.level] || room.level || 'hard'; return room.memory === 'perfect' && l === 'hard' ? 'expert' : l; };
const levelOf = room => (Object.hasOwn(LEVELS, levelName(room)) ? LEVELS[levelName(room)] : LEVELS.hard);
const isBot = s => !s.pid || s.auto;
async function runBots(room) {
  const g = room.game; if (!g || room._busy || (g.phase !== 'draw' && g.phase !== 'play')) return;
  const seat = g.turn; if (!isBot(room.seats[seat])) return;
  room._busy = true;
  try {
    const pace = PACE && (room._lastSeat === seat ? SAME : PACE) + (room._extra || 0), t0 = Date.now(), lg = g.log; // a replayed round gets a new log
    // the computer uses the pause it takes anyway (so the table can follow) to think: no extra waiting, better moves
    const { a, why } = await ask(JSON.parse(JSON.stringify(E.view(g, seat))), ...levelOf(room), Math.max(BUDGET, pace - 200));
    await new Promise(r => setTimeout(r, Math.max(0, pace - (Date.now() - t0))));
    if (room.game !== g || g.log !== lg || g.turn !== seat || !isBot(room.seats[seat])) return;
    const pileBefore = g.pile.length, turnBefore = g.turns;
    // laying down several groups after opening: one group at a time, so the history shows each part
    if (a?.type === 'meld' && a.ops?.length > 1 && g.melds[seat & 1].length) {
      let done = 0;
      for (const op of a.ops) {
        if (room.game !== g || g.log !== lg || g.turn !== seat || !isBot(room.seats[seat])) return;
        if (done) { push(room); await new Promise(r => setTimeout(r, PACE ? 900 : 0)); }
        if (tryAct(g, seat, { type: 'meld', ops: [op] })) done++;
        else break; // not on its own (e.g. a group that needs another first): lay down the rest together
      }
      if (done < a.ops.length) tryAct(g, seat, { type: 'meld', ops: a.ops.slice(done) });
    } else
    if (a?.type === 'take' && tryAct(g, seat, a)) { noteTaken(room, seat, turnBefore, pileBefore); }
    else if (!tryAct(g, seat, a) && !tryAct(g, seat, safe(() => decide(E.view(g, seat))))) {
      console.error('bot fallback', JSON.stringify(a));
      if (g.phase === 'draw') E.draw(g, seat); else g.hands[seat].some(c => tryAct(g, seat, { type: 'discard', card: c }));
    }
    if (why?.length) { if (room.thRound !== g.round) { room.th = []; room.thRound = g.round; } for (const w of why) room.th.push({ seat, turn: g.turns, ...w }); if (room.th.length > 120) room.th.shift(); }
    room._lastSeat = seat; room._extra = PACE && a?.ops ? a.ops.length * 800 : 0; // let the phones finish animating
    push(room);
  } catch (e) { console.error(e); }
  finally { room._busy = false; }
  setImmediate(() => runBots(room));
}
const safe = f => { try { return f(); } catch { return null; } };
function tryAct(g, seat, a) { if (!a) return false; try { E.act(g, seat, a); return true; } catch (e) { if (!e.rule) console.error(e); return false; } }

// ---- rooms ----
const BOTS = ['רובי', 'זיגי', 'פיקסל', 'ג׳וקי'];
const code = () => { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; let c; do c = Array.from(crypto.randomBytes(5), b => A[b % A.length]).join(''); while (rooms[c]); return c; };
const clients = new Set();
const online = (room, pid) => [...clients].some(c => c.room === room && c.pid === pid);
const seatOf = (room, pid) => room.seats.findIndex(s => s.pid === pid);
function payload(room, c) {
  const seat = seatOf(room, c.pid), g = room.game;
  const seats = room.seats.map((s, i) => ({ name: s.pid ? s.name : BOTS[i], bot: !s.pid, auto: !!s.auto, online: s.pid ? online(room, s.pid) : true }));
  let game = null;
  if (g) {
    const v = E.view(g, seat < 0 ? 0 : seat), top = g.pile.length ? g.pile[g.pile.length - 1] : -1;
    game = { ...v, seat, hand: seat < 0 ? [] : v.hand, justDrawn: seat === g.turn ? g.justDrawn : [], pile: undefined, known: undefined, passed: undefined, discards: undefined,
      log: g.log.slice(-40), pileTop: top, pileCards: g.pile, pileCount: g.pile.length, pileWild: E.countWild(g.pile), logN: room.logN || 0 };
  }
  const ended = g && (g.phase === 'roundEnd' || g.phase === 'gameOver');
  return { t: 'state', ver: VER, level: levelName(room), memory: room.memory || 'human', helpers: room.helpers !== false, coach: (room.coach || []).filter(x => x.round === g?.round && (ended || x.seat === seat)), thoughts: ended ? room.th : undefined, // revealed only after the round
    code: room.code, seat, seats, game, ready: ended ? room.ready?.seats || [] : undefined };
}
// Next round / new game starts when every person at the table who is here has pressed (computer players never wait).
function ready(room, seat) {
  const g = room.game; if (!g || (g.phase !== 'roundEnd' && g.phase !== 'gameOver')) return;
  const key = g.phase + g.round; if (room.ready?.key !== key) room.ready = { key, seats: [] };
  if (seat != null && !room.ready.seats.includes(seat)) room.ready.seats.push(seat);
  if (!room.ready.seats.length) return;
  const wait = room.seats.map((s, i) => i).filter(i => room.seats[i].pid && !room.seats[i].auto && online(room, room.seats[i].pid) && !room.ready.seats.includes(i));
  if (wait.length) return;
  room.ready = null;
  if (g.phase === 'roundEnd') E.startRound(g); else { room.game = E.newGame(); room.th = []; room.thRound = 1; room.tips = {}; }
}
// ---- the games a person still has open, and their record with each line-up ----
function lineups(pid) { // wins and losses of finished games, by partner and opponents (all computer players count as one)
  const tag = pidTag(pid), mine = new Set(), seen = new Set(), by = new Map(), games = [];
  let lines = []; try { lines = fs.readFileSync(path.join(DATA, 'archive.jsonl'), 'utf8').split('\n'); } catch {}
  for (const l of lines) {
    let r; try { r = JSON.parse(l); } catch { continue; }
    const i = r.who?.indexOf(tag) ?? -1; if (i >= 0 && r.seats[i]) mine.add(r.seats[i]); // the same person from another address has another id, but the same name
    const [a, b] = r.scores || [], k = r.code + ':' + r.round + ':' + r.scores; if (seen.has(k)) continue; seen.add(k);
    if ((a >= E.RULES.target || b >= E.RULES.target) && a !== b) games.push(r);
  }
  for (const r of games) {
    let i = r.who?.indexOf(tag) ?? -1; if (i < 0) i = r.seats.findIndex(n => n && mine.has(n)); if (i < 0) continue;
    const partner = r.seats[(i + 2) & 3], opp = [r.seats[(i + 1) & 3], r.seats[(i + 3) & 3]].filter(Boolean).sort();
    const key = JSON.stringify([partner, opp]), x = by.get(key) || { partner, opp, wins: 0, losses: 0 };
    r.scores[i & 1] > r.scores[1 - (i & 1)] ? x.wins++ : x.losses++; by.delete(key); by.set(key, x); // the latest played comes last
  }
  return [...by.values()].reverse().slice(0, 6);
}
function openGames(pid, pins = []) { // the latest 30, plus any pinned ones that are older
  const mine = Object.values(rooms).filter(r => r.game && r.game.phase !== 'gameOver' && seatOf(r, pid) >= 0).sort((a, b) => b.last - a.last);
  return mine.filter((r, i) => i < 30 || pins.includes(r.code)).map(r => {
    const i = seatOf(r, pid), g = r.game, name = k => (r.seats[k].pid ? r.seats[k].name : BOTS[k]);
    return { code: r.code, partner: name((i + 2) & 3), opp: [name((i + 1) & 3), name((i + 3) & 3)], us: g.scores[i & 1], them: g.scores[1 - (i & 1)], round: g.round, last: r.last, myTurn: g.turn === i && g.phase !== 'roundEnd' };
  });
}
// ---- habits: a few numbers per person over every saved round, with the trend of the latest ones ----
const pidTag = pid => crypto.createHash('sha256').update('canasta:' + pid).digest('hex').slice(0, 12); // the archive never holds the id itself
function roundHabits(rec, seat) {
  const from = rec.log.findLastIndex(e => e.t === 'start'), h = { b3: 0, b3big: 0, fed: 0, fedCards: 0, takes: 0, oppOut: 0, caught: 0, handPts: 0 };
  let pile = 0, last = -1;
  for (const e of rec.log.slice(Math.max(0, from))) {
    if (e.t === 'start' || e.t === 'reshuffle') pile = 0;
    else if (e.t === 'discard') { if (e.seat === seat && E.isThree(e.card)) { h.b3++; if (pile >= 6) h.b3big++; } pile++; last = e.seat; }
    else if (e.t === 'take') { if (e.seat === seat) h.takes++; if (last === seat && e.seat === ((seat + 1) & 3) && e.num >= 8) { h.fed++; h.fedCards += e.num; } pile = 0; }
  }
  const out = rec.result?.out, hand = rec.result?.hands?.[seat] || [];
  if (out >= 0 && (out & 1) !== (seat & 1)) { h.oppOut = 1; h.caught = hand.some(E.isWild) ? 1 : 0; h.handPts = E.sumVal(hand); }
  return h;
}
function habits(room, seat) {
  const me = room.seats[seat], tag = pidTag(me.pid), rows = [], seen = new Set();
  let lines = []; try { lines = fs.readFileSync(path.join(DATA, 'archive.jsonl'), 'utf8').split('\n'); } catch {}
  for (const l of lines) {
    let r; try { r = JSON.parse(l); } catch { continue; }
    const k = r.code + ':' + r.round + ':' + r.scores; if (seen.has(k)) continue; seen.add(k);
    const i = r.who ? r.who.indexOf(tag) : r.seats.indexOf(me.name); if (i < 0) continue;
    rows.push({ level: r.level, ...roundHabits(r, i) });
  }
  const sum = rs => { const t = { n: rs.length, b3: 0, b3big: 0, fed: 0, fedCards: 0, takes: 0, oppOut: 0, caught: 0, handPts: 0 }; for (const x of rs) for (const f in x) if (f !== 'level') t[f] += x[f]; return t; };
  return { t: 'habits', all: sum(rows), recent: sum(rows.slice(-15)), tally: lineups(me.pid) };
}
const send = (c, m) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };
// Keep every finished round (moves + result) so we can later study how the game went.
function archive(room) {
  const g = room.game; if (!g || (g.phase !== 'roundEnd' && g.phase !== 'gameOver')) return;
  const key = g.round + ':' + (g.log[0]?.n ?? 0); if (room.arch === key) return; room.arch = key; // saved with the room, so a restart does not archive the same round again
  const rec = { at: new Date().toISOString(), code: room.code, seats: room.seats.map(s => (s.pid ? s.name : null)), who: room.seats.map(s => (s.pid ? pidTag(s.pid) : null)), level: room.level || 'hard', memory: room.memory || 'human', round: g.round, scores: g.scores, result: g.result, log: g.log,
    starter: g.starter, deal: g.deal, reshuffled: g.reshuffled, scoresBefore: g.scores.map((x, i) => x - (g.result?.teams[i].total || 0)),
    // the coach's notes of this round, to check later whether following them paid off
    coach: (room.coach || []).filter(x => x.round === g.round).map(({ snap, ...x }) => ({ ...x, why: (x.why || []).map(w => w.k) })) };
  fs.appendFile(path.join(DATA, 'archive.jsonl'), JSON.stringify(rec) + '\n', e => e && console.error(e));
}
function push(room) { archive(room); coachTurn(room); coachPreStart(room); room.last = Date.now(); for (const c of clients) if (c.room === room) send(c, payload(room, c)); save(); }
const clean = s => String(s || '').replace(/[<>&"]/g, '').trim().slice(0, 14) || 'אורח';

function handle(c, m) {
  if (m.t === 'hello') { c.pid = String(m.pid || '').slice(0, 40); c.name = clean(m.name); if (!c.pid) return;
    if (m.code) { const r = rooms[String(m.code).toLowerCase()]; if (!r) return send(c, { t: 'err', m: 'המשחק לא נמצא', gone: true }); c.room = r; push(r); runBots(r); } return; }
  if (m.t === 'lan') return send(c, { t: 'lan', urls: c.local ? lanUrls() : null });
  if (!c.pid) return;
  if (m.t === 'mine') return send(c, { t: 'mine', games: openGames(c.pid, Array.isArray(m.pins) ? m.pins.slice(0, 50).map(String) : []), tally: lineups(c.pid) });
  if (m.t === 'create') {
    if (Object.keys(rooms).length > 500) return send(c, { t: 'err', m: 'יותר מדי משחקים פתוחים' });
    const r = { code: code(), seats: [{}, {}, {}, {}], game: null, last: Date.now(), helpers: false }; // new tables: no peeking at the pile or the history
    c.name = clean(m.name); r.seats[0] = { pid: c.pid, name: c.name }; rooms[r.code] = r; c.room = r; return push(r);
  }
  const room = c.room; if (!room) return;
  const seat = seatOf(room, c.pid), g = room.game;
  switch (m.t) {
    case 'log': if (g && room.helpers !== false) send(c, { t: 'log', round: g.round, log: g.log.filter(e => e.t !== 'draw') }); return;
    case 'leave': c.room = null; push(room); return;
    case 'habits': if (seat >= 0) send(c, habits(room, seat)); return;
    case 'undo': { // take back everything laid down since drawing (not the meld that came with taking the pile)
      const tk = g && g.round + ':' + g.turns + ':' + seat, sn = room._snap;
      if (!g || g.turn !== seat || g.phase !== 'play' || !sn || sn.key !== tk || !sn.melded) return send(c, { t: 'err', m: 'אין הורדה לבטל' });
      const log = g.log, evN = g.evN; Object.assign(g, JSON.parse(JSON.stringify(sn.g))); g.log = log; g.evN = evN;
      E.note(g, { t: 'undo', seat }); sn.melded = false; if (room.tstart?.key === tk) room.tstart.acts = []; room._pre = null;
      break;
    }
    case 'coach': if (seat >= 0) {
      room.seats[seat].noCoach = m.off ? true : undefined; save();
      if (m.off) { // switched off: stop the study that runs now for this player and drop the ones waiting
        if (room._pre?.seat === seat) room._pre = null;
        for (const q of cqueue.splice(0)) if (q.room === room && q.seat === seat) { cjobs.delete(q.id); q.done(null); } else cqueue.push(q);
        if (running?.room === room && running.seat === seat) stopCoach(running.id);
      }
    } return; // a coach that is off costs no work
    case 'sit': {
      const i = m.seat | 0; if (i < 0 || i > 3 || room.seats[i].pid) return send(c, { t: 'err', m: 'המקום תפוס' });
      if (seat >= 0) { if (g) return; room.seats[seat] = {}; }
      c.name = clean(m.name || c.name); room.seats[i] = { pid: c.pid, name: c.name }; break;
    }
    case 'rename': { if (seat < 0) return; c.name = clean(m.name); room.seats[seat].name = c.name; break; }
    case 'claim': { // same person from another browser: take back a seat nobody is connected to
      const i = m.seat | 0, s = room.seats[i]; if (seat >= 0 || !s?.pid) return;
      if (online(room, s.pid)) return send(c, { t: 'err', m: 'השחקן הזה מחובר עכשיו' });
      c.name = clean(m.name || s.name); room.seats[i] = { pid: c.pid, name: c.name }; break;
    }
    case 'start': if (seat < 0 || g) return; room.game = E.newGame(); room.th = []; room.thRound = 1; room.tips = {}; break;
    case 'helpers': if (seat < 0) return; room.helpers = !!m.on; break;
    case 'memory': if (seat < 0 || !['human', 'perfect'].includes(m.memory)) return; room.memory = m.memory; break;
    case 'level': if (seat < 0 || !Object.hasOwn(LEVELS, m.level)) return; room.level = m.level; delete room.memory; break;
    case 'next': if (seat < 0 || g?.phase !== 'roundEnd') return; ready(room, seat); break;
    case 'restart': if (seat < 0 || !g) return; try { E.restartRound(g); } catch (e) { if (!e.rule) throw e; return send(c, { t: 'err', m: e.message }); } room.th = []; room.thRound = g.round;
      room.coach = (room.coach || []).filter(x => x.round !== g.round); room.fed = {}; room._pre = null; room.ready = null; break;
    case 'newGame': if (seat < 0 || g?.phase !== 'gameOver') return; ready(room, seat); break;
    case 'auto': { // let the computer play for someone who is away (or come back)
      const i = m.seat | 0, s = room.seats[i]; if (seat < 0 || !s?.pid) return;
      if (m.on && i !== seat && online(room, s.pid)) return send(c, { t: 'err', m: 'השחקן מחובר' });
      if (!m.on && i !== seat) return;
      s.auto = !!m.on; ready(room); break;
    }
    case 'act': {
      if (seat < 0 || !g) return;
      const before = m.a && (m.a.type === 'discard' || m.a.type === 'draw' || m.a.type === 'take') ? JSON.parse(JSON.stringify(E.view(g, seat))) : null;
      const tk = g.round + ':' + g.turns + ':' + seat; // this player's turn, to judge it as a whole at the throw
      if (g.phase === 'play' && room.tstart?.key !== tk) room.tstart = { key: tk, v: JSON.parse(JSON.stringify({ ...E.view(g, seat), nextMeld: g.nextMeld })), acts: [] };
      const pileBefore = g.pile.length, turnBefore = g.turns, keyBefore = preKey(g, seat);
      try {
        E.act(g, seat, m.a || {});
        if (m.a?.type === 'take') noteTaken(room, seat, turnBefore, pileBefore);
        if (m.a?.type === 'meld' && room.tstart?.key === tk) room.tstart.acts.push(m.a);
        // what the turn looked like right after drawing: laying down can be taken back until the throw
        if ((m.a?.type === 'draw' || m.a?.type === 'take') && g.phase === 'play') room._snap = { key: tk, g: JSON.parse(JSON.stringify({ ...g, log: undefined })), melded: false };
        else if (m.a?.type === 'meld' && room._snap?.key === tk) room._snap.melded = true;
        else if (m.a?.type === 'discard') room._snap = null;
        if ((m.a?.type === 'draw' || m.a?.type === 'take') && g.phase === 'play') room.tstart = { key: tk, v: JSON.parse(JSON.stringify({ ...E.view(g, seat), nextMeld: g.nextMeld })), acts: [] };
        if (before) coachChoice(room, seat, keyBefore, before, m.a, m.a.type === 'discard' && room.tstart?.key === tk ? { start: room.tstart.v, acts: room.tstart.acts } : null);
      } catch (e) { if (!e.rule) { console.error(e); return; } return send(c, { t: 'err', m: e.message }); }
      break;
    }
    default: return;
  }
  push(room); runBots(room);
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, s) => {
  let u; try { u = decodeURIComponent(q.url.split('?')[0]); } catch { s.writeHead(400); return s.end(); }
  if (u === '/health') return s.end('ok');
  if (u === '/' || /^\/g\/[a-z0-9]+$/i.test(u)) u = '/index.html';
  const f = path.join(PUB, path.normalize(u));
  if (!f.startsWith(PUB + path.sep)) { s.writeHead(403); return s.end(); }
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end('not found'); } s.writeHead(200, { 'content-type': (TYPES[path.extname(f)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-cache' }); s.end(d); });
});
const wss = new WebSocketServer({ server, maxPayload: 16384 });
wss.on('connection', (ws, q) => {
  // local: opened by a private address and not through a proxy. Only such a page is told this machine's addresses.
  const host = String(q.headers.host || '').replace(/:\d+$/, ''), here = String(q.socket.localAddress || '').replace(/^::ffff:/, '');
  const local = !q.headers['x-forwarded-for'] && (host === 'localhost' || host === '127.0.0.1' || isPrivate(host));
  if (local && isPrivate(here)) reached.add(here);
  const c = { ws, pid: null, room: null, local }; clients.add(c); ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('message', d => { let m; try { m = JSON.parse(d); } catch { return; } if (m?.t === 'ping') return send(c, { t: 'pong' }); try { handle(c, m); } catch (e) { console.error(e); } });
  ws.on('close', () => { clients.delete(c); if (c.room) { ready(c.room); push(c.room); runBots(c.room); } });
  ws.on('error', () => {});
});
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { try { write(); } catch {} process.exit(0); });
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 25000);
server.listen(PORT, HOST, () => { console.log('canasta on', PORT); for (const r of Object.values(rooms)) runBots(r); });
