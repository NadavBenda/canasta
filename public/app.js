import * as E from '/engine.js';
import { closed, closedKey, edge, setArt, SYM, rn, face, back, tiny, mc, small, badge, count, red3, pin, IC, cardUrl, backUrl } from '/art.js';
import { opt, setOpt, play, buzz, hush, log as soundLog } from '/sound.js';
const { RANK, SUIT, isWild } = E;
const $ = s => document.querySelector(s), app = $('#app'), modal = $('#modal'), fx = $('#fx');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = n => n.toLocaleString('he-IL'), sleep = ms => new Promise(r => setTimeout(r, ms));
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let pid = store.get('pid'); if (!pid) { pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); store.set('pid', pid); }
let code = (location.pathname.match(/^\/g\/([a-z0-9]+)/i) || [])[1] || null, name = store.get('name') || '';
// `st` is what is on screen; `queue` holds newer states whose moves still have to be shown.
let ws, st = null, queue = [], busy = false, sel = new Set(), staged = [], sortBy = store.get('sort') || 'rank', online = false, seenEnd = null, ver = null;
let review = false, coachSeen = new Set(), coachFor = null, coachNote = null, coachLvl = store.get('coachDef') === '2' ? store.get('coachLvl') || 'key' : 'key'; store.set('coachDef', '2'); store.set('coachLvl', coachLvl); // the default became "only when it matters" (2026-12): reset once
let flash = new Set(), marks = {}, marksKey = '', sent = false, turnKey = null;
let lpAt = 0, drag = null, handFix = { key: null }; // throwing: choose a card and tap the pile, or drag a card onto the pile (always both)

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  const me = ws;
  ws.onopen = () => { online = true; sent = false; send({ t: 'hello', pid, name, code }); render(); };
  ws.onclose = () => { if (me !== ws) return; if (online) { online = false; render(); } setTimeout(connect, 1200); };
  ws.onmessage = e => { const m = JSON.parse(e.data);
    if (m.t === 'err') { sent = false; if (m.gone) { code = null; st = null; queue = []; history.replaceState(null, '', '/'); } play('error'); toast(m.m); render(); }
    if (m.t === 'log' && logWanted) { logWanted = false; drawLog(m.log); }
    if (m.t === 'habits') showHabits(m);
    if (m.t === 'lan') showInvite(m.urls);
    if (m.t === 'mine' && !st) openMine(m);
    if (m.t === 'state') { if (ver && m.ver && m.ver !== ver) return location.reload(); ver = m.ver; queue.push(m); pump(); } };
}
const send = m => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
function act(a) { if (sent) return; sent = true; setTimeout(() => (sent = false), 2500); send({ t: 'act', a }); }
setInterval(() => send({ t: 'ping' }), 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ws.readyState > 1) connect(); lock(); });
async function lock() { try { if (!document.hidden && st?.game) await navigator.wakeLock?.request('screen'); } catch {} }
let tt; function toast(t, big) { const e = $('#toast'); e.textContent = t; e.className = 'on' + (big ? ' big' : ''); clearTimeout(tt); tt = setTimeout(() => (e.className = ''), big ? 1900 : 2400); }

// ---------- showing moves one at a time ----------
async function pump() {
  if (busy) return; busy = true;
  try { while (queue.length) { const m = queue.shift(); try { await show(m); } catch (e) { console.error(e); } settle(m); } }
  finally { busy = false; render(); }
}
function settle(m) { // put the real state on screen
  st = m; sent = false;
  picking = null;
  if (m.seat >= 0) { store.set('last', m.game?.phase === 'gameOver' ? '' : m.code); if (hidden().includes(m.code)) store.set('hidden', JSON.stringify(hidden().filter(c => c !== m.code))); /* entering a game (e.g. from its link) brings it back to the list */  }
  if (code !== m.code) { code = m.code; history.replaceState(null, '', '/g/' + code); lock(); }
  const g = m.game;
  if (g) {
    const h = new Set(g.hand); sel = new Set([...sel].filter(c => h.has(c)));
    staged = staged.filter(s => s.cards.every(c => h.has(c)));
    const mine = g.turn === m.seat && (g.phase === 'draw' || g.phase === 'play');
    if (!mine || g.phase !== 'draw') staged = staged.filter(s => !s.pile);
    if (g.phase === 'roundEnd' || g.phase === 'gameOver') staged = [];
    staged = staged.filter(s => s.to == null || g.melds[m.seat & 1]?.some(x => x.id === s.to));
    const k = mine ? g.round + ':' + g.turns : null;
    if (mine && k !== turnKey) { play('turn'); buzz(70); } turnKey = k;
    loadMarks();
    const mineC = (m.coach || []).filter(x => x.seat === m.seat);
    if (coachFor !== m.code) { coachFor = m.code; mineC.forEach(x => coachSeen.add(x.id)); if (m.seat >= 0) send({ t: 'coach', off: coachLvl === 'off' }); } // after a reload, old notes are not shown again
    if (coachNote) { const upd = mineC.find(x => x.id === coachNote.id); if (upd) coachNote = { ...upd, shown: coachNote.shown, tipK: coachNote.tipK }; } // e.g. now we know he took the pile
    const fresh = mineC.filter(x => !coachSeen.has(x.id)); fresh.forEach(x => coachSeen.add(x.id));
    if (fresh.length && coachLvl !== 'off') { // several can arrive together (the throw and the whole turn): the most important one wins
      const said = saidThisRound(m.code, g.round), lesson = x => (x.kind === 'out' ? [`out:${x.went}:${x.verdict}`] : (x.why || []).map(w => LESSON[w.k] || w.k));
      const c = fresh.filter(x => worth(x, coachLvl) && ((x.kind === 'out' && coachLvl === 'chatty') || lesson(x).some(k => !said.has(k)))); // the same lesson once a round while playing; the summary has them all
      if (coachNote && !coachNote.shown) c.push(coachNote);
      const top = c.sort((x, y) => (y.kind === 'out') - (x.kind === 'out') || y.gain - x.gain)[0]; // going out or not comes first
      if (top && top !== coachNote) { coachNote = withTip(top, m.code); lesson(top).forEach(k => said.add(k)); saidThisRound(m.code, g.round, said); }
    }
    if (mine && g.phase === 'draw' && coachNote?.shown && !fresh.some(x => x.id === coachNote.id)) coachNote = null; // a note already seen goes away when my turn comes back
    if (g.phase === 'roundEnd' || g.phase === 'gameOver') coachNote = null;
  }
  render();
}
async function show(m) {
  const a = st?.game, b = m.game;
  if (!st || st.code !== m.code || !b) return;
  if (!a || a.round !== b.round || !a.log.length) return intro(m);
  const last = a.log.at(-1).n || 0, ev = b.log.filter(e => (e.n || 0) > last);
  if (ev.some(e => e.t === 'start')) return intro(m);
  // After a pause (screen off, reconnect) jump straight to the present.
  const quick = document.hidden || ev.length > 9 || queue.length > 6, me = m.seat;
  st = { ...st, seats: m.seats, seat: m.seat };
  for (const e of ev) {
    const g = st.game, upd = o => { st = { ...st, game: { ...st.game, ...o, log: [...st.game.log, e] } }; };
    const cnt = (seat, d) => g.counts.map((x, i) => (i === seat ? x + d : x)), mine = e.seat === me, F = mine ? .75 : 1;
    const drop = cs => (mine ? st.game.hand.filter(c => !cs.includes(c)) : st.game.hand);
    if (quick) continue;
    if (e.t === 'draw') {
      play('draw'); buzz(mine ? 15 : 0);
      const got = mine ? b.hand.find(c => b.justDrawn.includes(c)) : -1;
      await fly($('#stock .face'), seatEl(e.seat), backUrl(), 380 * F, got >= 0 ? cardUrl(got) : null);
      upd({ stock: Math.max(0, g.stock - 1), counts: cnt(e.seat, 1), ...(mine ? { hand: b.hand.filter(c => g.hand.includes(c) || b.justDrawn.includes(c)), justDrawn: b.justDrawn } : {}) }); render(); await sleep(mine ? 0 : 450);
    } else if (e.t === 'red3') {
      if (opt.anim) { play('draw'); await fly($('#stock .face'), seatEl(e.seat), backUrl(), 380 * F, cardUrl(e.card ?? 14)); }
      st = { ...st, game: { ...st.game, stock: Math.max(0, st.game.stock - 1) } };
      await showRed3(e, b); upd({ red3: st.game.red3 }); render();
    } else if (e.t === 'reshuffle') { play('shuffle'); toast('הקופה עורבבה לחפיסה חדשה'); upd({ stock: g.pileCount, pileCards: [], pileCount: 0, pileTop: -1, pileWild: 0 }); render(); await sleep(500);
    } else if (e.t === 'discard') {
      play('discard'); buzz(mine ? 25 : 0);
      const from = mine ? $(`[data-c="${e.card}"]`) || $('.hand') : seatEl(e.seat);
      await fly(from, pileSpot(e.card), cardUrl(e.card), 420 * F);
      upd({ pileCards: [...g.pileCards, e.card], pileTop: e.card, pileCount: g.pileCount + 1, pileWild: g.pileWild + (isWild(e.card) ? 1 : 0), counts: cnt(e.seat, -1), hand: drop([e.card]) }); render(); await sleep(mine ? 120 : 600);
    } else if (e.t === 'meld' || e.t === 'take') {
      let counts = g.counts;
      if (e.t === 'take') {
        play('take'); buzz(mine ? [30, 40, 60] : 30); const src = $('#pile .across') || $('#pile .up .face') || $('#pile .face');
        for (let i = 0; i < Math.min(3, e.num); i++) { fly(src, seatEl(e.seat), i ? backUrl() : g.pileTop >= 0 ? cardUrl(g.pileTop) : backUrl(), 520, null, i * 80); }
        await sleep(700);
        counts = cnt(e.seat, e.num); st = { ...st, game: { ...g, pileCards: [], pileCount: 0, pileTop: -1, pileWild: 0, counts } }; render(); await sleep(150);
      }
      for (const op of e.ops || []) {
        const t = e.seat & 1, had = st.game.melds[t].some(x => x.id === op.id), tgt = $(`[data-mid="${t}:${op.id}"]`) || $(`[data-zone="${t}"] .melds`) || $(`[data-zone="${t}"]`);
        const own = op.cards.map(c => (mine ? $(`[data-c="${c}"]`) || $(`[data-sc="${c}"]`) : null));
        play('meld'); buzz(mine ? 20 : 0);
        await Promise.all(op.cards.slice(0, 7).map((c, i) => fly(own[i] || seatEl(e.seat), tgt, cardUrl(c), 380 * F, null, i * 60, !had)));
        const melds = st.game.melds.map((x, i) => { if (i !== t) return x; const f = x.find(y => y.id === op.id);
          return f ? x.map(y => (y === f ? { ...y, cards: order([...y.cards, ...op.cards], y.type) } : y)) : [...x, { id: op.id, ...E.classify(op.cards), cards: order(op.cards.slice(), E.classify(op.cards)?.type) }]; });
        counts = counts.map((x, i) => (i === e.seat ? x - op.cards.length : x));
        flash = new Set([t + ':' + op.id]); staged = staged.filter(s => !s.cards.some(c => op.cards.includes(c)));
        st = { ...st, game: { ...st.game, melds, counts, hand: drop(op.cards) } }; render(); await sleep(mine ? 300 : 900);
      }
      upd({}); render();
      setTimeout(() => { flash = new Set(); app.querySelectorAll('.flash').forEach(x => x.classList.remove('flash')); }, 900);
    } else if (e.t === 'canasta') { play(e.kind === 'seq' ? 'rise' : 'canasta'); buzz(mine ? [40, 40, 80] : 40);
      toast(`${N(e.seat)}: ` + { seq: 'קנסטה עולה! 🎉', clean: 'קנסטה אדומה! 🎉', dirty: 'קנסטה שחורה!' }[e.kind], true); upd({}); await sleep(500);
    } else if (e.t === 'end') endSound(b, m.seat);
  }
  if (quick) { if (ev.some(e => e.t === 'end')) endSound(b, m.seat); else if (ev.length) play('discard'); }
}
// New round: the deal, then every red three laid down, one by one.
async function intro(m) {
  const b = m.game; play('shuffle'); staged = []; sel.clear(); review = false; seenEnd = null; modal.innerHTML = '';
  if (document.hidden || b.turns > 0 || queue.length > 3) return;
  const i = b.log.findLastIndex(e => e.t === 'start'), reds = []; for (let k = i - 1; k >= 0 && b.log[k].t === 'red3'; k--) reds.unshift(b.log[k]);
  st = { ...m, game: { ...b, red3: [[], []] } }; render(); await sleep(350);
  for (const e of reds) await showRed3(e, b);
}
async function showRed3(e, b) {
  const t = e.seat & 1, n = st.game.red3[t].length, card = e.card ?? b.red3[t][n] ?? 14;
  play('red3'); buzz(e.seat === st.seat ? [40, 40, 40] : 30); toast(`${N(e.seat)}: 3 אדום!`, true);
  const from = seatEl(e.seat), to = $(`[data-zone="${t}"] .r3`);
  if (opt.anim && from && to) {
    const A = from.getBoundingClientRect(), B = to.getBoundingClientRect(), W = 52 * Z, H = 74 * Z, cx = innerWidth / 2 - W / 2, cy = innerHeight * .4 - H / 2, el = document.createElement('canvas');
    setArt(el, cardUrl(card)); el.className = 'flyer r3fly'; fx.appendChild(el);
    const x0 = A.left + A.width / 2 - W / 2, y0 = A.top + A.height / 2 - H / 2, x1 = B.left + B.width / 2 - W / 2, y1 = B.top + B.height / 2 - H / 2;
    const an = el.animate([{ transform: `translate(${x0}px,${y0}px) scale(.5)`, opacity: .3 }, { transform: `translate(${cx}px,${cy}px) scale(2.1) rotate(-4deg)`, opacity: 1, offset: .3 }, { transform: `translate(${cx}px,${cy}px) scale(2.3) rotate(4deg)`, offset: .68 }, { transform: `translate(${x1}px,${y1}px) scale(.35)`, opacity: .9 }], { duration: 1500, easing: 'ease-in-out', fill: 'both' });
    await Promise.race([an.finished.catch(() => {}), sleep(1900)]); el.remove();
  }
  st = { ...st, game: { ...st.game, red3: st.game.red3.map((x, i) => (i === t ? [...x, card] : x)) } }; render();
  $(`[data-zone="${t}"] .r3`)?.classList.add('pop'); await sleep(350);
}
function endSound(g, seat) { const t = seat < 0 ? 0 : seat & 1, d = g.result.teams[t].total - g.result.teams[1 - t].total; buzz([60, 60, 120]);
  if (g.phase === 'gameOver') return celebrate(seat < 0 ? null : g.winner === t, g, t);
  play(d >= 0 ? 'win' : 'lose'); }
// End of the whole game: a big banner over everything, about ten seconds of confetti and fireworks for a win (falling suits for a loss), its own music and vibration. A tap ends it.
function celebrate(win, g, t) {
  const lost = win === false, LONG = lost ? 9000 : 10500;
  play(lost ? 'defeat' : 'victory');
  // the vibration follows the music
  buzz(lost ? [300, 120, 300, 120, 300, 120, 800, 800, 200, 700, 200, 700, 300, 700, 500, 1200]
    : [90, 40, 90, 40, 90, 50, 700, 1100, ...Array(8).fill([180, 80, 80, 60, 80, 120, 180, 100]).flat(), 150, 60, 150, 60, 900]);
  const names = k => [0, 1, 2, 3].filter(i => (i & 1) === k).map(i => esc(N(i))).join(' ו');
  const w = g.winner, sc = `<b dir="ltr">${fmt(g.scores[t])}</b> : <b dir="ltr">${fmt(g.scores[1 - t])}</b>`;
  const el = document.createElement('div'); el.className = 'party ' + (lost ? 'lost' : 'won');
  el.innerHTML = `${lost ? '' : '<div class="rays"></div>'}<canvas></canvas><div class="pbox"><div class="big">${lost ? '🤝' : '🏆'}</div><h1>${win === true ? 'ניצחנו!' : lost ? 'הם ניצחו הפעם' : `${names(w)} ניצחו!`}</h1>
    <div class="sc">${win === null ? `<b dir="ltr">${fmt(g.scores[w])}</b> : <b dir="ltr">${fmt(g.scores[1 - w])}</b>` : sc}</div><div class="sub">${lost ? 'משחק טוב! המשחק הבא שלכם' : 'סוף המשחק'}</div></div>`;
  document.body.append(el);
  const cv = el.querySelector('canvas'), x = cv.getContext('2d'), D = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight; cv.width = W * D; cv.height = H * D; x.scale(D, D);
  const C = lost ? ['#8fa3c7', '#b7c3d9', '#6d7fa3', '#c9cfdb'] : ['#f2c14e', '#eb6834', '#2a78d6', '#1baf7a', '#e87ba4', '#ffffff', '#d3142f'];
  const any = () => C[Math.random() * C.length | 0], i4 = () => Math.random() * 4 | 0;
  let P = [];
  const add = (n, f) => { for (let i = 0; i < n; i++) P.push(f()); };
  const bit = () => ({ r: Math.random() * 6, vr: (Math.random() - .5) * .3, w: 6 + Math.random() * 6, h: 3 + Math.random() * 5, c: any(), wob: Math.random() * 6 });
  const cannons = n => { for (const side of [0, 1]) add(n, () => ({ ...bit(), x: side ? W + 10 : -10, y: H * .85, vx: (side ? -1 : 1) * (2 + Math.random() * 7), vy: -(9 + Math.random() * 9) })); };
  const rain = n => add(n, () => ({ ...bit(), x: Math.random() * W, y: -10 - Math.random() * 40, vx: (Math.random() - .5) * 2, vy: 1 + Math.random() * 2 }));
  const firework = () => { const fx0 = W * (.12 + Math.random() * .76), fy = H * (.08 + Math.random() * .42), c = any(), v = 3 + Math.random() * 3; add(44, () => { const a = Math.random() * 2 * Math.PI, s = v * (.45 + Math.random() * .6); return { spark: 1, x: fx0, y: fy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c, life: 1 }; }); };
  const suits = n => add(n, () => ({ k: '♠♥♦♣'[i4()], x: Math.random() * W, y: -20 - Math.random() * H * .3, vx: (Math.random() - .5) * .4, vy: .8 + Math.random() * 1.2, r: Math.random() * 6, vr: (Math.random() - .5) * .04, s: 16 + Math.random() * 14, c: C[i4()] }));
  // when what happens, in the order of the music
  const Q = lost ? [0, 1500, 3000, 4500, 6000].map(ms => [ms, () => suits(ms ? 30 : 70)])
    : [[0, () => cannons(90)], [1060, () => { rain(70); firework(); firework(); }], [2300, () => cannons(60)], [3900, () => cannons(50)], [5500, () => cannons(60)], [7100, () => cannons(50)], [8900, () => { cannons(100); rain(90); firework(); firework(); firework(); }],
      ...Array.from({ length: 11 }, (_, i) => [1700 + i * 650, firework]), ...Array.from({ length: 9 }, (_, i) => [1500 + i * 850, () => rain(22)])].sort((a, b) => a[0] - b[0]);
  let raf = 0, t0 = performance.now(), before = t0, next = 0;
  const step = now => {
    const age = now - t0, k = Math.min(3, Math.max(0, now - before) / 16.7); before = now; x.clearRect(0, 0, W, H);
    while (next < Q.length && Q[next][0] <= age) Q[next++][1]();
    P = P.filter(p => p.y < H + 30 && (p.life === undefined || p.life > 0));
    for (const p of P) {
      if (p.spark) { p.vx *= .965; p.vy = p.vy * .965 + .07 * k; p.x += p.vx * k; p.y += p.vy * k; p.life -= .014 * k; x.globalAlpha = Math.max(0, p.life); x.fillStyle = p.c; x.beginPath(); x.arc(p.x, p.y, 1.5 + 2 * Math.max(0, p.life), 0, 7); x.fill(); x.globalAlpha = 1; continue; }
      if (p.k) { p.x += p.vx * k; p.y += p.vy * k; p.r += p.vr * k; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.globalAlpha = .85; x.fillStyle = p.c; x.font = `${p.s}px serif`; x.fillText(p.k, 0, 0); x.restore(); continue; }
      p.vy = Math.min(p.vy + .25 * k, 3.2); p.vx *= .985; p.x += (p.vx + Math.sin(age / 200 + p.wob) * .6) * k; p.y += p.vy * k; p.r += p.vr * k;
      x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(age / 150 + p.wob))); x.restore();
    }
    if (age < LONG + 2600) raf = requestAnimationFrame(step); else x.clearRect(0, 0, W, H);
  };
  if (opt.anim) raf = requestAnimationFrame(step);
  const bye = () => { el.classList.add('out'); setTimeout(() => { cancelAnimationFrame(raf); el.remove(); }, 2600); };
  const tm = setTimeout(bye, LONG); el.onclick = () => { clearTimeout(tm); el.onclick = null; hush(); bye(); };
}
window.__party = celebrate; // for screenshots
const order = (cs, type) => cs.sort((a, b) => (type === 'seq' ? RANK[a] - RANK[b] : isWild(b) - isWild(a))); // wilds first = underneath; the card in full view is the set's rank
const seatEl = s => (s === st.seat ? $('.hand') : $(`[data-pl="${s}"]`));
function fly(from, to, url, dur, url2, delay = 0, corner) {
  if (!opt.anim || !from || !to) return Promise.resolve();
  const A = from.getBoundingClientRect(), B = to.getBoundingClientRect(), W = 44 * Z, H = 63 * Z;
  const c = r => [r.left + r.width / 2 - W / 2, r.top + r.height / 2 - H / 2], [x0, y0] = c(A);
  let [x1, y1] = c(B); if (corner && B.width > 120) { x1 = B.left + 10; y1 = B.top; } else if (B.height > 90) y1 = B.bottom - H;
  const e = document.createElement('canvas'); setArt(e, url); e.className = 'flyer'; fx.appendChild(e);
  const an = e.animate([{ transform: `translate(${x0}px,${y0}px) scale(.8)` }, { transform: `translate(${(x0 + x1) / 2}px,${(y0 + y1) / 2 - 18}px) scale(1.12)`, offset: .5 }, { transform: `translate(${x1}px,${y1}px) scale(1) rotate(${to.turn || 0}deg)` }], { duration: dur, delay, easing: 'ease-in-out', fill: 'both' });
  if (url2) setTimeout(() => setArt(e, url2), delay + dur / 2);
  return Promise.race([an.finished.catch(() => {}), sleep(dur + delay + 250)]).then(() => e.remove());
}
// ---------- private marks on own cards ----------
function loadMarks() { const k = `mk:${st.code}:${st.seat}`, g = st.game; if (marksKey !== k + g.round) { marksKey = k + g.round; try { const o = JSON.parse(store.get(k) || '{}'); marks = o.r === g.round ? o.m : {}; } catch { marks = {}; } }
  if (st.seat >= 0) for (const c in marks) if (!g.hand.includes(+c)) delete marks[c]; }
function toggleMark() {
  if (!sel.size) return toast('בוחרים קלפים ואז לוחצים על הסימון. רק לך זה נראה');
  const s = [...sel];
  if (s.every(c => c in marks)) s.forEach(c => delete marks[c]);
  else { const used = new Set(Object.values(marks)); let k = [0, 1, 2, 3].find(x => !used.has(x)) ?? 0; s.forEach(c => (marks[c] = k)); }
  store.set(`mk:${st.code}:${st.seat}`, JSON.stringify({ r: st.game.round, m: marks })); sel.clear(); render();
}
// ---------- rendering ----------
// The pile: wilds that were thrown into it lie sideways under the top card (one above the other), as at a real table
function pileFace(g) {
  if (g.pileTop < 0) return '<div class="pilew"><div class="face slot"></div></div>';
  // wilds lie sideways and peek out to the right; when a wild is on top it lies across the card under it, which stays readable
  const pc = g.pileCards || [g.pileTop], topWild = isWild(g.pileTop), under = topWild ? pc.findLast(c => !isWild(c)) : g.pileTop;
  const ws = pc.filter(isWild).slice(topWild ? -4 : -3), lay = topWild ? ws.slice(0, -1).slice(-3) : ws;
  // only wilds in the pile: they lie on one another, each one under is shifted up and not sideways
  const bare = under == null, side = (c, i, n) => `<div class="side" style="top:${bare ? 17 - 9 * (n - i) : 12 + (i - (n - 1) / 2) * 14}px">${face(c)}</div>`;
  return `<div class="pilew ${bare ? 'bare' : ws.length ? 'has-side' : ''}">${lay.map((c, i) => side(c, i, lay.length)).join('')}${under != null ? `<div class="up">${face(under)}</div>` : ''}${topWild ? `<div class="side across">${face(g.pileTop)}</div>` : ''}</div>`;
}
// Where a thrown card will lie. The pile moves aside for wilds (and a wild lies across), so lay it out with the new card and measure.
function pileSpot(card) {
  const cur = $('#pile .pilew'), box = $('#pile'); if (!cur) return box;
  const tmp = document.createElement('div'), g = st.game;
  tmp.innerHTML = pileFace({ ...g, pileTop: card, pileCards: [...g.pileCards, card] });
  const next = tmp.firstElementChild; cur.replaceWith(next);
  const rect = (next.querySelector('.across') || next.querySelector('.up') || next.querySelector('.side') || next).getBoundingClientRect();
  next.replaceWith(cur);
  return { getBoundingClientRect: () => rect, turn: isWild(card) && next.querySelector('.across') ? 90 : 0 };
}
function meldHtml(m, t, cls = '', attr = '') {
  const n = m.cards.length, w = E.countWild(m.cards), can = n >= 7, k = can ? (m.type === 'seq' ? 'rise' : w ? 'dirty' : 'clean') : '';
  const cs = order(m.cards.slice(), m.type), top = m.type === 'seq' ? cs[cs.length - 1] : cs.find(c => !isWild(c)) ?? cs[0];
  const rest = cs.filter(c => c !== top);
  const stack = can ? `<div class="stk closed" data-cl="${t}:${m.id}">${closed(m.cards, m.type, closedH(17))}${count(n)}</div>` : `<div class="stk">${cs.map(mc).join('')}${count(n)}</div>`;
  return `<div class="meld ${can ? 'can ' + k : ''} ${flash.has(t + ':' + m.id) ? 'flash' : ''} ${cls}" data-mid="${t}:${m.id}" ${attr}>${stack}${can ? badge(k) : ''}</div>`;
}
const mini = small;
function sorted(h) {
  const k = sortBy === 'rank' ? c => (isWild(c) ? 1000 - RANK[c] : RANK[c] * 10 + SUIT[c]) : c => (isWild(c) ? 1000 - RANK[c] : (E.isThree(c) ? -100 : 0) + [0, 1, 3, 2][SUIT[c]] * 20 + RANK[c]);
  return h.slice().sort((a, b) => k(a) - k(b) || a - b);
}
const N = s => st.seats[s]?.name ?? '';
// The history as players see it: no draws, and a meld that was taken back into the hand disappears along with its undo.
function visLog(log) {
  const out = [];
  for (const e of log) {
    if (e.t === 'draw') continue;
    if (e.t === 'undo') { while (out.length && out.at(-1).seat === e.seat && (out.at(-1).t === 'meld' || out.at(-1).t === 'canasta')) out.pop(); continue; }
    out.push(e);
  }
  return out;
}
function logHtml(e) {
  const t = st.seat < 0 ? 0 : st.seat & 1, c = e.seat == null || e.seat < 0 ? '' : (e.seat & 1) === t ? 'us-c' : 'them-c', n = `<b class="nm ${c}">${esc(N(e.seat))}</b> `;
  switch (e.t) {
    case 'take': return n + IC.take + ` ${e.num ?? ''} קלפים`;
    case 'meld': return n + IC.down + ' ' + e.cards.slice(0, 5).map(small).join('') + (e.cards.length > 5 ? '…' : '');
    case 'discard': return n + IC.trash + ' ' + small(e.card);
    case 'undo': return n + '↩ החזיר/ה את ההורדה ליד';
    case 'red3': return n + red3(1); case 'reshuffle': return 'הקופה עורבבה';
    case 'canasta': return n + { seq: 'קנסטה עולה!', clean: 'קנסטה אדומה!', dirty: 'קנסטה שחורה!' }[e.kind];
    case 'start': return n + 'בתור הפותח'; case 'end': return e.seat >= 0 ? n + 'יציאה!' : 'הסיבוב נגמר'; default: return '';
  }
}
let watching = false, pickSeat = null;
const isGuest = n => !n || n === 'אורח';
const needsName = () => st && (st.seat < 0 ? !watching : isGuest(st.seats[st.seat].name));
function render() { app.classList.remove('reviewing');
  if (!st) return picking ? renderPicker() : renderHome();
  if (needsName()) return renderArrive();
  if (!st.game) return renderLobby();
  renderGame();
}
function renderHome() {
  modal.innerHTML = '';
  app.innerHTML = `<div class="home"><div class="brand"><img src="/logo-cards.svg" alt="" class="logo"><div><h1>קנסטה</h1><div class="by">לפי חוקי הבית של משפחת שטרן</div></div></div><input id="nm" maxlength="14" placeholder="השם שלך" value="${esc(isGuest(name) ? '' : name)}"><button id="new">משחק חדש</button>${store.get('last') ? '<button class="sec" id="lastg">לחזור למשחק האחרון</button>' : ''}<div class="row2"><button class="ghost" id="rules">חוקי המשחק</button><button class="ghost" id="tut">סיור באפליקציה</button></div>${online ? '' : '<div>מתחבר…</div>'}<div class="credit"><img src="/us.jpg" alt="נדב וניצן בנפאל"><div><span>פותח ע״י נדב וניצן</span><small>נפאל 2026</small></div></div></div>`;
  $('#tut').onclick = () => showTutorial(0, true);
  if ($('#lastg')) $('#lastg').onclick = () => send({ t: 'mine', pins: pinned() }); // with several games open, the person chooses
  $('#new').onclick = () => { if (isGuest($('#nm').value.trim())) { $('#nm').focus(); return toast('קודם כותבים שם'); } name = $('#nm').value.trim(); store.set('name', name); send({ t: 'create', name }); };
  $('#rules').onclick = showRules;
}
// ---- "back to the last game": straight in with one open game, a list with several ----
let picking = null;
const list = k => { try { return JSON.parse(store.get(k) || '[]'); } catch { return []; } }, hidden = () => list('hidden'), pinned = () => list('pinned');
function openGame(c) { picking = null; send({ t: 'hello', pid, name, code: c }); } // the address follows once the table arrives
function openMine(m) {
  const games = m.games.filter(x => !hidden().includes(x.code)); // a game I removed stays removed
  if (!games.length) { store.set('last', ''); render(); return toast('אין משחקים פתוחים. משחק שהגיע ל-10,000 כבר הסתיים.'); } // a finished game is not offered again
  if (games.length < 2) return openGame(games[0].code);
  picking = { ...m, games, more: false, tallyOpen: false }; renderPicker();
}
function ago(t) {
  const d = new Date(t), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5), at = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  return days <= 0 ? `היום, ${at}` : days === 1 ? `אתמול, ${at}` : days < 14 ? `לפני ${days} ימים` : days < 21 ? 'לפני שבועיים' : `לפני ${Math.floor(days / 7)} שבועות`;
}
// Who played with whom against whom; computer players are one "computer".
const who = n => (n ? esc(n) : 'המחשב');
const vs = x => `עם ${who(x.partner)} נגד ${x.opp.length ? (x.opp.length === 2 ? x.opp.map(who).join(' ו') : `${who(x.opp[0])} והמחשב`) : 'המחשב'}`;
const tallyHtml = list => (list.length ? `<div class="tally"><b>המאזן שלי</b>${list.map(x => `<div><span>${vs(x)}</span><span>${x.wins === 1 ? 'ניצחון אחד' : `${x.wins} ניצחונות`} · ${x.losses === 1 ? 'הפסד אחד' : `${x.losses} הפסדים`}</span></div>`).join('')}</div>` : '');
// Pinned games first (a long press pins or unpins), then the latest five; the rest behind a button.
function renderPicker() {
  modal.innerHTML = '';
  const pins = pinned(), all = [...picking.games.filter(x => pins.includes(x.code)), ...picking.games.filter(x => !pins.includes(x.code))];
  const nPin = all.filter(x => pins.includes(x.code)).length, cut = Math.max(nPin + 5, 5), shown = picking.more ? all : all.slice(0, cut), rest = all.length - shown.length;
  const tally = picking.tally || [];
  app.innerHTML = `<div class="home picker"><div class="ptop"><h2>המשחקים הפתוחים</h2>${tally.length ? `<button class="ghost small" id="tallyb">${picking.tallyOpen ? 'להסתיר את המאזן' : '📊 המאזן שלי'}</button>` : ''}</div>
    ${picking.tallyOpen ? tallyHtml(tally) : ''}
    ${shown.map((x, i) => { const pin = pins.includes(x.code); return `<div class="game ${i ? '' : 'first'} ${pin ? 'pinned' : ''}" data-go="${x.code}" role="button" tabindex="0">
    <div><b>${pin ? '📌 ' : ''}${vs(x)}</b><button class="hide" data-hide="${x.code}" aria-label="למחוק מהרשימה">✕</button></div>
    <div><span><b class="us-c">אנחנו <bdi>${fmt(x.us)}</bdi></b> · <b class="them-c">הם <bdi>${fmt(x.them)}</bdi></b></span><span>סיבוב ${x.round}${x.myTurn ? ' · התור שלך' : ''}</span></div>
    <small>שוחק ${ago(x.last)}</small></div>`; }).join('')}
    ${rest ? `<button class="ghost" id="moreb">עוד ${rest} משחקים</button>` : ''}
    <div class="phint">לחיצה ארוכה על משחק מצמידה אותו למעלה (ושוב, מבטלת).</div><button class="ghost" id="homeb">חזרה</button></div>`;
  app.querySelectorAll('[data-go]').forEach(e => {
    let t = null, long = false; const stop = () => { clearTimeout(t); t = null; };
    e.onpointerdown = () => { long = false; stop(); t = setTimeout(() => { long = true; const c = e.dataset.go, p = pinned(), on = !p.includes(c);
      store.set('pinned', JSON.stringify(on ? [...p, c] : p.filter(x => x !== c))); if (opt.vib) navigator.vibrate?.(20); toast(on ? 'המשחק הוצמד למעלה 📌' : 'ההצמדה בוטלה'); renderPicker(); }, 550); };
    e.onpointerup = e.onpointercancel = e.onpointerleave = stop; e.oncontextmenu = ev => ev.preventDefault();
    e.onclick = () => { if (!long) openGame(e.dataset.go); };
  });
  app.querySelectorAll('[data-hide]').forEach(b => (b.onpointerdown = ev => ev.stopPropagation(), b.onclick = ev => { ev.stopPropagation();
    if (!confirm('למחוק את המשחק מהרשימה? הוא לא יחזור אליה.')) return;
    const c = b.dataset.hide; store.set('hidden', JSON.stringify([...hidden(), c].slice(-300))); store.set('pinned', JSON.stringify(pinned().filter(x => x !== c)));
    if (store.get('last') === c) store.set('last', ''); picking.games = picking.games.filter(x => x.code !== c); renderPicker(); }));
  if ($('#moreb')) $('#moreb').onclick = () => { picking.more = true; renderPicker(); };
  if ($('#tallyb')) $('#tallyb').onclick = () => { picking.tallyOpen = !picking.tallyOpen; renderPicker(); };
  $('#homeb').onclick = () => { picking = null; render(); };
}
// First screen after opening a link: who is here, what is your name, where do you sit.
function renderArrive() {
  const g = st.game, me = st.seat, free = i => st.seats[i].bot, back = i => !st.seats[i].bot && !st.seats[i].online;
  if (me < 0 && (pickSeat == null || !(free(pickSeat) || back(pickSeat)))) pickSeat = [2, 0, 1, 3].find(free) ?? [0, 1, 2, 3].find(back) ?? null;
  const list = st.seats.map((s, i) => `<button class="seat s${i} ${(i & 1) ? 'them' : 'us'} ${me < 0 && pickSeat === i ? 'picked' : ''}" data-pick="${i}" ${me < 0 && (free(i) || back(i)) ? '' : 'disabled'}><b>${s.bot ? '🤖 ' + esc(s.name) : esc(s.name)}</b><span>${i === me ? 'המקום שלך' : s.bot ? 'פנוי' : s.online ? 'מחובר/ת' : 'לא מחובר/ת'}</span></button>`).join('');
  const note = me >= 0 ? '' : pickSeat == null ? 'השולחן מלא. אפשר לצפות.' : back(pickSeat) ? `חוזרים למקום של ${esc(st.seats[pickSeat].name)} (אם זה המקום שלך)` : g ? 'המשחק כבר התחיל. לוקחים את המקום של המחשב.' : 'השותפים יושבים זה מול זה.';
  if (!$('#arrive')) { // build once, so typing is never interrupted
    modal.innerHTML = '';
    app.innerHTML = `<div class="home" id="arrive"><div class="brand"><img src="/logo-cards.svg" alt="" class="logo"><div><h1>קנסטה</h1><div class="by">לפי חוקי הבית של משפחת שטרן</div></div></div><b>מה השם שלך?</b><input id="nm" maxlength="14" autocomplete="off" placeholder="השם שלך" value="${esc(isGuest(name) ? '' : name)}"><b>מי בשולחן</b><div class="seats"></div><div id="note" style="font-size:13px"></div><button id="go">להיכנס</button><button class="ghost" id="watch">רק לצפות</button><div class="credit"><img src="/us.jpg" alt="נדב וניצן בנפאל"><div><span>פותח ע״י נדב וניצן</span><small>נפאל 2026</small></div></div></div>`;
    $('#nm').oninput = () => upd();
    $('#nm').onkeydown = e => { if (e.key === 'Enter' && !$('#go').disabled) $('#go').click(); };
    $('#go').onclick = () => { name = $('#nm').value.trim(); store.set('name', name);
      if (st.seat >= 0) send({ t: 'rename', name }); else send({ t: st.seats[pickSeat].bot ? 'sit' : 'claim', seat: pickSeat, name }); };
    $('#watch').onclick = () => { watching = true; render(); };
  }
  const upd = () => { $('#go').disabled = isGuest($('#nm').value.trim()) || (st.seat < 0 && pickSeat == null); };
  $('#arrive .seats').innerHTML = list; $('#note').textContent = ''; $('#note').innerHTML = note; $('#watch').style.display = me < 0 && g ? '' : 'none'; upd();
  app.querySelectorAll('[data-pick]').forEach(b => (b.onclick = () => { pickSeat = +b.dataset.pick; renderArrive(); }));
}
function renderLobby() {
  modal.innerHTML = '';
  const me = st.seat, myTeam = me < 0 ? 0 : me & 1;
  const old = $('#nm')?.value;
  app.innerHTML = `<div class="home"><h2>השולחן</h2>${me < 0 ? `<input id="nm" maxlength="14" placeholder="השם שלך" value="${esc(old ?? name)}">` : ''}
  <div class="seats">${st.seats.map((s, i) => `<div class="seat s${i} ${(i & 1) === myTeam ? 'us' : 'them'}">${s.bot ? `🤖 <span>${esc(s.name)}</span><button data-sit="${i}">לשבת כאן</button>` : `<b>${esc(s.name)}</b>${i === me ? '(אני)' : s.online ? 'מחובר/ת' : 'לא מחובר/ת'}`}</div>`).join('')}</div>
  <div style="font-size:13px">השותפים יושבים זה מול זה (אותו צבע). מקום שאף אחד לא תפס משוחק על ידי המחשב.</div>
  ${levelHtml()}<button class="sec" id="share">להזמין חברים לשולחן</button>
  ${me >= 0 ? '<button id="start">להתחיל!</button>' : ''}<button class="ghost" id="rules">החוקים</button></div>`;
  $('#rules').onclick = showRules;
  app.querySelectorAll('[data-sit]').forEach(b => (b.onclick = () => { if (me < 0) { name = $('#nm').value.trim() || 'אורח'; store.set('name', name); } send({ t: 'sit', seat: +b.dataset.sit, name }); }));
  $('#share').onclick = () => invite(st.code); bindLevel();
  if ($('#start')) $('#start').onclick = () => send({ t: 'start' });
}
// Playing over a hotspot: "localhost" is useless to a friend, so show this machine's address and a code to scan.
const localPage = () => /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
let inviteCode = null, inviteAt = 0;
function invite(gameCode) {
  if (!localPage()) return share(location.origin + '/g/' + gameCode);
  inviteCode = gameCode; send({ t: 'lan' });
}
async function showInvite(urls) {
  if (!inviteCode) return;
  if (!urls) return share(location.origin + '/g/' + inviteCode); // a server that does not listen to other phones
  // the address typed by hand, and the one this page was opened by, are good too
  const typed = store.get('lanIp'), own = /^(localhost|127\.)/.test(location.hostname) ? null : location.origin;
  const list = [...new Set([...urls, own, typed && `http://${typed}:${location.port || 80}`].filter(Boolean))];
  let box = $('#invite'); if (!box) { box = document.createElement('div'); box.id = 'invite'; document.body.append(box); }
  const bye = () => { box.remove(); inviteCode = null; };
  const url = list[inviteAt = inviteAt < list.length ? inviteAt : 0], full = url && `${url}/g/${inviteCode}`;
  box.innerHTML = `<div class="box"><h2>הזמנה לשולחן</h2>${full
    ? `<div>1. מתחברים לנקודה החמה של הטלפון הזה<br>2. סורקים עם המצלמה</div><canvas></canvas><div class="url">${esc(full)}</div>`
    : '<div>לא נמצאה כתובת. מדליקים נקודה חמה ולוחצים "לבדוק שוב".</div><div style="font-size:13px;margin:8px 0">או: בטלפון השני, בפרטי הרשת, כתוב "שער" (Gateway). אפשר להקליד אותו כאן:</div><input id="ip" inputmode="decimal" placeholder="192.168.43.1">'}
    <div class="btns">${list.length > 1 ? '<button id="other" class="ghost">לא נפתח? כתובת אחרת</button>' : ''}<button id="again" class="ghost">לבדוק שוב</button><button id="bye">סגירה</button></div></div>`;
  $('#bye').onclick = bye;
  $('#again').onclick = () => { const ip = $('#ip')?.value.trim(); if (/^\d+(\.\d+){3}$/.test(ip || '')) store.set('lanIp', ip); send({ t: 'lan' }); };
  if ($('#other')) $('#other').onclick = () => { inviteAt = (inviteAt + 1) % list.length; showInvite(urls); };
  if (!full) return;
  const cv = box.querySelector('canvas');
  try {
    const { qrcode } = await import('/qr.js'); const q = qrcode(0, 'M'); q.addData(full); q.make();
    const n = q.getModuleCount(), S = 8, M = 4; cv.width = cv.height = (n + 2 * M) * S; const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect((k + M) * S, (r + M) * S, S, S);
  } catch (e) { console.error(e); cv.remove(); }
}
async function share(url) { try { if (navigator.share) return await navigator.share({ title: 'קנסטה', text: 'בואו לשחק איתי קנסטה (לפי חוקי הבית של משפחת שטרן). נכנסים מהקישור:', url }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('הקישור הועתק'); } catch { toast(url); } }

const fits = (m, cards) => { if (m.type === 'seq' && m.cards.length + cards.length > 7) return false; const k = E.classify([...m.cards, ...cards]); return k && k.type === m.type; };
// Split a free selection into legal groups (e.g. KKK + 7 7 + a wild), or null.
function partition(cards, seedRank = -1) {
  if (E.classify(cards)) return [cards];
  if (cards.some(E.isThree)) return null;
  const w = cards.filter(isWild), by = {}; for (const c of cards) if (!isWild(c)) (by[RANK[c]] ??= []).push(c);
  const groups = [], rest = [];
  for (const r in by) (by[r].length >= 3 || +r === seedRank || (by[r].length === 2 && w.length) ? groups : rest).push(by[r]);
  const left = rest.flat(), runs = [];
  for (let s = 0; s < 4; s++) { const q = left.filter(c => SUIT[c] === s).sort((a, b) => RANK[a] - RANK[b]); if (q.length) { if (E.classify(q)?.type !== 'seq') return null; runs.push(q); } }
  const pairs = groups.filter(g => g.length === 2 && RANK[g[0]] !== seedRank);
  for (const g of [...pairs, ...groups]) if (w.length && (g.length === 2 || !pairs.includes(g)) && E.countWild(g) + 1 < g.length - E.countWild(g)) g.push(w.pop());
  while (w.length) { const g = groups.find(x => E.countWild(x) + 1 < x.length - E.countWild(x)); if (!g) return null; g.push(w.pop()); }
  const all = [...groups, ...runs];
  return all.length && all.every(g => RANK[g[0]] === seedRank || E.classify(g)) ? all : null;
}
// Would the engine accept this? Uses the very same rules code as the server.
function trial(kind, ops, skipMin = false) {
  const g = st.game, me = st.seat, melds = g.melds.map(x => x.slice());
  if (skipMin && !melds[me & 1].length) melds[me & 1] = [{ id: -1, type: 'seq', suit: 9, cards: [] }]; // pretend we are already open
  const t = { sim: true, log: [], phase: kind === 'take' ? 'draw' : 'play', turn: me, hands: [[], [], [], []], melds, scores: g.scores, nextMeld: 9000, known: [[], [], [], []], pile: g.pileCards.slice() };
  t.hands[me] = g.hand.slice();
  try { kind === 'take' ? E.takePile(t, me, ops) : E.meld(t, me, ops); return null; } catch (e) { if (e.rule) return e.message; throw e; }
}
const matches = () => { const top = st.game.pileTop, inSt = new Set(staged.filter(s => !s.pile).flatMap(s => s.cards)); return st.game.hand.filter(c => top >= 0 && RANK[c] === RANK[top] && !isWild(top) && !inSt.has(c)); };
function runFor(top) { // six or more from hand that complete a rising canasta
  const by = {}; for (const c of st.game.hand) if (SUIT[c] === SUIT[top] && !isWild(c) && !E.isThree(c)) by[RANK[c]] = c; by[RANK[top]] = top;
  let a = RANK[top], b = a; while (by[a - 1] !== undefined) a--; while (by[b + 1] !== undefined) b++;
  if (b - a < 6) return null; const out = []; a = Math.max(a, Math.min(RANK[top], b - 6)); b = a + 6; if (RANK[top] < a || RANK[top] > b) return null; for (let r = a; r <= b; r++) if (by[r] !== top) out.push(by[r]); return out;
}
function whyNoTake() { // null when taking the pile is possible
  const g = st.game, top = g.pileTop;
  if (!g.pileCount) return 'הקופה ריקה';
  if (E.isThree(top)) return '3 שחור חוסם את הקופה';
  if (isWild(top)) return 'ג׳וקר בראש הקופה חוסם אותה';
  const run = runFor(top); if (run && !trial('take', [{ cards: run }])) return null;
  const need = 2 + g.pileWild, m = g.hand.filter(c => RANK[c] === RANK[top]);
  if (m.length < need) return `צריך ${need} קלפים תואמים מהיד` + (g.pileWild ? ` (${g.pileWild} ג׳וקרים בקופה)` : '');
  const base = trial('take', [{ cards: m.slice(0, need) }], true); if (base) return base; // everything but the opening minimum
  if (!g.melds[st.seat & 1].length) { // the most a first meld with this pile can be worth (exact), against the minimum
    const min = E.RULES.minMeld(g.scores[st.seat & 1]), best = E.maxOpen(g.hand, top, need), v = best ? best.value : 0;
    if (v < min) return `להורדה ראשונה צריך ${min}, ועם הקלף העליון אפשר להגיע לכל היותר ל-${v}`;
  }
  return null;
}
const stagedVal = () => E.sumVal(staged.flatMap(s => s.cards)) + (staged.some(s => s.pile) ? E.VAL[st.game.pileTop] : 0);
const groupCards = s => (s.pile ? [st.game.pileTop, ...s.cards] : s.cards);

// ---- first visit: a short tutorial; fullscreen on the first touch; installing as an app ----
let installEv = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; });
const standalone = () => matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone;
addEventListener('pointerdown', () => { if (!navigator.webdriver && canFs() && !document.fullscreenElement && !standalone()) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); }, { once: true });
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const TUT = [
  ['🃏', 'ברוכים הבאים', 'משחק קנסטה לפי חוקי הבית של משפחת שטרן: בזוגות, כל אחד מהטלפון שלו, מול חברים או מול המחשב. חמש שניות של הסבר.'],
  ['📱', 'מסך מלא', () => (standalone() ? 'המשחק כבר פתוח כאפליקציה. מעולה.' : `הכי נוח לשחק כאפליקציה, על כל המסך. ${IOS ? 'באייפון: בספארי לוחצים על כפתור השיתוף (ריבוע עם חץ) ובוחרים "הוספה למסך הבית".' : installEv ? 'לוחצים "להתקין" למטה.' : 'בכרום: תפריט ⋮ ← "התקנת אפליקציה" או "הוספה למסך הבית".'} אחר כך פותחים מהאייקון שעל המסך.`)],
  ['🂠', 'מתחילים תור', 'מקישים על החפיסה כדי לשלוף קלף, או על הקופה כדי לקחת אותה. כשיש בחירה, בוחרים מהיד את הקלפים שהולכים עם הקלף העליון, ואז "לקחת ולרדת".'],
  ['⬇️', 'להוריד', 'בוחרים קלפים ביד ולוחצים "להוריד". אפשר להכין סדרות גם כשזה לא התור שלך. טעית? "↩ ביטול הורדה" עד שזורקים.'],
  ['🗑️', 'לזרוק', 'בוחרים קלף אחד ומקישים על הקופה (היא מסומנת במסגרת אדומה), או גוררים את הקלף אליה. זה מסיים את התור.'],
  ['☰', 'עוד בתפריט', 'רמת המחשב, המאמן שמעיר על זריקות ("רק כשחשוב" כברירת מחדל), ההרגלים שלך לאורך המשחקים, וצלילים ורטט. החוקים המלאים נמצאים במסך הבית.'],
];
// The tour: on the table it lights up what each step talks about and dims the rest; elsewhere it is a card in the middle.
const TOUR_SEL = [[], [], ['#stock', '#pile'], ['.hand', '.acts'], ['#pile', '.hand'], ['#menu']];
let tourAt = -1;
function showTutorial(i = 0, again = false) {
  tourAt = i; modal.innerHTML = '';
  const [art, title, text] = TUT[i], last = i === TUT.length - 1, body = typeof text === 'function' ? text() : text;
  let t = $('#tour'); if (!t) { t = document.createElement('div'); t.id = 'tour'; document.body.append(t); }
  t.innerHTML = `<svg class="dim"><defs><mask id="tmask"><rect width="100%" height="100%" fill="#fff"/><g class="holes"></g></mask></defs><rect width="100%" height="100%" fill="#000" fill-opacity=".62" mask="url(#tmask)"/><g class="rings"></g></svg>
    <div class="box tut"><div class="art">${art}</div><h2>${title}</h2><p>${body}</p>${i === 1 && installEv && !standalone() ? '<div class="btns"><button id="inst">להתקין</button></div>' : ''}${i === 1 && canFs() && !standalone() ? '<div class="btns"><button class="sec" id="fsn">למסך מלא עכשיו</button></div>' : ''}
    <div class="steps">${TUT.map((_, k) => (k === i ? '●' : '○')).join('')}</div><div class="btns"><button id="nxt">${last ? 'יאללה, לשחק' : 'הבא'}</button>${last ? '' : '<button class="ghost" id="skp">דלג</button>'}</div></div>`;
  const done = () => { store.set('tut', '1'); tourAt = -1; t.remove(); if (st?.game) render(); };
  t.querySelector('#nxt').onclick = () => (last ? done() : showTutorial(i + 1, again)); if (t.querySelector('#skp')) t.querySelector('#skp').onclick = done;
  if (t.querySelector('#inst')) t.querySelector('#inst').onclick = async () => { installEv.prompt(); await installEv.userChoice.catch(() => {}); installEv = null; showTutorial(i, again); };
  if (t.querySelector('#fsn')) t.querySelector('#fsn').onclick = () => fullscreen();
  placeTour();
}
function placeTour() {
  const t = $('#tour'); if (!t || tourAt < 0) return;
  const els = TOUR_SEL[tourAt].map(q => app.querySelector(q)).filter(e => e && e.offsetParent), box = t.querySelector('.box'), P = 5;
  const rs = els.map(e => e.getBoundingClientRect()), hole = r => `x="${r.left - P}" y="${r.top - P}" width="${r.width + 2 * P}" height="${r.height + 2 * P}" rx="12"`;
  t.querySelector('.holes').innerHTML = rs.map(r => `<rect ${hole(r)} fill="#000"/>`).join('');
  t.querySelector('.rings').innerHTML = rs.map(r => `<rect ${hole(r)} fill="none" stroke="#f2c14e" stroke-width="3"/>`).join('');
  // the card goes into the biggest free strip between the lit parts
  t.style.paddingTop = ''; t.classList.toggle('free', !!rs.length); if (!rs.length) return;
  let best = [0, 0], y = 0; for (const r of [...rs].sort((a, b) => a.top - b.top)) { if (r.top - P - y > best[1] - best[0]) best = [y, r.top - P]; y = Math.max(y, r.bottom + P); }
  if (innerHeight - y > best[1] - best[0]) best = [y, innerHeight];
  const h = box.getBoundingClientRect().height; t.style.paddingTop = Math.max(6, Math.min(innerHeight - h - 6, (best[0] + best[1] - h) / 2)) + 'px';
}
addEventListener('resize', () => placeTour());
function renderGame() {
  const g = st.game, me = st.seat, base = me < 0 ? 0 : me, team = base & 1, them = 1 - team;
  const isEnd = g.phase === 'roundEnd' || g.phase === 'gameOver', myTurn = me >= 0 && g.turn === me && !busy && !isEnd, drawP = myTurn && g.phase === 'draw', playP = myTurn && g.phase === 'play';
  const opened = g.melds[team].length > 0, min = E.RULES.minMeld(g.scores[team]);
  const inSt = new Set(staged.flatMap(s => s.cards)), hand = sorted(isEnd && me >= 0 && g.result ? g.result.hands[me] : g.hand).filter(c => !inSt.has(c)); // at the end of the round my leftover cards stay where they were
  const pileSt = staged.find(s => s.pile), noTake = drawP ? whyNoTake() : 'x', canTake = drawP && !noTake;
  const chip = i => { const s = st.seats[i], warn = !isEnd && g.counts[i] <= 3 && E.hasCanasta(g.melds[i & 1]); // can go out soon: the name gets a red frame
    return `<div class="pl ${g.turn === i ? 'turn' : ''} ${s.online ? '' : 'off'} ${warn ? 'warn' : ''}" ${warn ? 'title="יכול/ה לצאת בקרוב"' : ''} data-pl="${i}"><span class="n ${(i & 1) === team ? 'us-c' : 'them-c'}">${s.bot || s.auto ? '🤖' : ''}${esc(s.name)}</span> ${tiny()}${g.counts[i]}${s.online || s.auto ? '' : ' 💤'}</div>`; };
  const scrollTop = $('.scroll')?.scrollTop || 0;
  // During my play phase the hand keeps its layout (rows, cards per row, card size): laying cards down leaves gaps instead of reshuffling
  const fixKey = me >= 0 && g.turn === me && g.phase === 'play' && !isEnd ? g.round + ':' + g.turns + ':' + innerWidth + 'x' + innerHeight : null;
  if (fixKey !== handFix.key) handFix = { key: fixKey, n: hand.length, cw: 0 }; else handFix.n = Math.max(handFix.n, hand.length);
  const LN = fixKey ? handFix.n : hand.length;
  const W = Math.min(innerWidth / Z, 640) - 16, rows = LN <= 9 ? 1 : LN <= 22 ? 2 : 3, per = Math.ceil(LN / rows) || 1;
  const rowsHtml = []; for (let i = 0; i < hand.length; i += per) rowsHtml.push(`<div class="row">${hand.slice(i, i + per).map((c, k) => `<div class="card ${sel.has(c) ? 'sel' : ''} ${g.justDrawn.includes(c) ? 'new' : ''}" data-c="${c}" ${k ? 'style="margin-left:var(--ov)"' : ''}>${face(c)}${c in marks ? pin(marks[c]) : ''}</div>`).join('')}</div>`);
  const total = stagedVal(), full = staged.some(s => { const q = groupCards(s); return q.length === 7 && E.classify(q)?.type === 'seq'; });
  const ready = staged.length && !trial(pileSt ? 'take' : 'meld', stagedOps());
  const selA = [...sel], targets = me >= 0 && !isEnd && opened ? g.melds[team].filter(m => selA.length && fits(m, selA)).map(m => m.id) : [];
  const offTurn = !isEnd && !st.seats[g.turn]?.bot && !st.seats[g.turn]?.auto && !st.seats[g.turn]?.online && g.turn !== me;
  const pickN = pileSt ? pileSt.cards.filter(c => !isWild(c)).length : 0, needN = 2 + g.pileWild;
  const status = me < 0 ? 'צפייה בלבד' : drawP ? (pileSt ? (pickN < needN ? `בוחרים ${rk(RANK[g.pileTop])} מהיד (עוד ${needN - pickN}) ומקישים על הקופה` : opened ? 'אפשר להוסיף עוד, ואז "לקחת ולרדת"' : 'מוסיפים סדרות מהיד עד למינימום ואז לוקחים') : 'התור שלך: לקיחה מהחפיסה או מהקופה')
    : offTurn ? `התור של ${esc(N(g.turn))} 💤 <button id="autoT" class="mini">לתת למחשב לשחק</button>` : playP ? (opened ? 'התור שלך: הורדה (רשות) ואז זריקה' : `התור שלך · להורדה ראשונה ${min}`) : st.seats[g.turn]?.bot || st.seats[g.turn]?.auto ? `🤖 ${esc(N(g.turn))} חושב<span class="dots"></span>` : `התור של ${esc(N(g.turn))}`;
  const zone = (t, title, cls, empty) => `<div class="zone" data-zone="${t}"><h4><span class="r3">${red3(g.red3[t].length)}</span><span class="${cls}">${title}</span>${g.melds[t].length ? `<span class="pts">${fmt(tablePts(g.melds[t], g.red3[t].length))} על השולחן</span>` : `<span class="empty">${empty}</span>`}</h4>${g.melds[t].length ? `<div class="melds">${g.melds[t].map(m => meldHtml(m, t, t === team && targets.includes(m.id) ? 'target' : '', t === team ? `data-m="${m.id}"` : `data-info="${m.id}"`)).join('')}</div>` : ''}</div>`;
  app.innerHTML = `<div class="bar"><button id="menu">☰</button>${canFs() ? `<button id="fs" aria-label="מסך מלא">${IC.full}</button>` : ''}<div class="sc"><span class="us-c">אנחנו <b dir="ltr">${fmt(g.scores[team])}</b></span><span class="them-c">הם <b dir="ltr">${fmt(g.scores[them])}</b></span></div><span>סיבוב ${g.round}</span></div>
  ${online ? '' : '<div class="off-banner">אין חיבור, מנסה שוב…</div>'}
  <div class="players">${chip((base + 1) & 3)}${chip((base + 2) & 3)}${chip((base + 3) & 3)}</div>
  <div class="scroll">${isEnd && review ? `<div class="reveal"><b>${me >= 0 ? 'מה נשאר לאחרים ביד' : 'הקלפים שנשארו ביד'}</b>${[0, 1, 2, 3].filter(i => i !== me).map(i => `<div><span class="nm ${(i & 1) === team ? 'us-c' : 'them-c'}">${esc(N(i))}</span> <span class="rv">${sorted(g.result.hands[i]).map(small).join('') || '—'}</span></div>`).join('')}</div>` : ''}${zone(them, 'הם', 'them-c', `עוד לא ירדו (מינימום ${E.RULES.minMeld(g.scores[them])})`)}
  <div class="mid"><div class="stack ${drawP && !pileSt ? 'hot' : ''}" id="stock">${g.stock ? back() : '<div class="face slot"></div>'}<span>חפיסה ${g.stock}</span></div>
  <div class="pslot"><div class="stack ${canTake && !pileSt ? 'hot' : ''} ${playP && sel.size === 1 ? 'throw' : ''} ${pileSt ? 'chosen' : ''} ${g.pileWild ? 'wide' : ''}" id="pile">${pileFace(g)}<span>${playP && sel.size === 1 ? '⬇ לזרוק' : `קופה <b class="${g.pileCount >= 10 ? 'big' : ''}">${g.pileCount}</b>${g.pileWild ? ` · צריך ${2 + g.pileWild}` : ''}`}</span></div></div>
  ${st.helpers !== false ? `<button id="peek" ${g.pileCount ? '' : 'disabled'} aria-label="הצצה בקופה">${IC.eye}<span>הצצה</span></button>` : ''}
  <div class="log" ${st.helpers !== false ? 'id="logx"' : ''}>${visLog(g.log).slice(st.helpers !== false ? -4 : -1).reverse().map(e => `<div>${logHtml(e)}</div>`).join('')}</div></div>
  ${zone(team, 'אנחנו', 'us-c', `עוד לא ירדנו (מינימום ${min})`)}</div>
  ${staged.length ? `<div class="staged">${staged.map((s, i) => `<div class="sg ${s.pile ? 'pl-g' : ''}" data-st="${i}">${groupCards(s).map((c, k) => `<span data-sc="${c}" ${s.pile && !k ? 'class="fromp" title="הקלף העליון בקופה"' : ''}>${small(c)}</span>`).join('')}${s.pile && !E.classify(groupCards(s)) ? '?' : ''}</div>`).join('')}<b class="tot">${opened ? total + ' נק׳' : full ? 'עולה ✓' : `${total}/${min}${total < min ? ` (חסר ${min - total})` : ' ✓'}`}</b>${pileSt || playP ? `<button id="open" ${ready ? '' : 'disabled'}>${pileSt ? 'לקחת ולרדת' : opened ? 'להוריד הכול' : 'לרדת'}</button>` : ''}<button id="unst" class="ghost">✕</button></div>` : ''}
  ${me >= 0 && g.turns >= E.RULES.longTurns && !isEnd ? '<button id="replay" class="ghost">סיבוב ארוך? להתחיל אותו מחדש בלי ניקוד</button>' : ''}
  ${isEnd && review ? `<div class="revbar"><button id="back" class="sec">לסיכום הניקוד</button>${me >= 0 ? `<button id="nx2" ${iAmReady() ? 'disabled' : ''}>${nxLabel()}</button>` : ''}</div>` : `<div class="status ${myTurn ? 'me' : ''}">${status}</div>`}
  ${coachNote && !isEnd && !(me >= 0 && g.turn === me) && (coachNote.shown = true) ? `<div class="coach" id="coachN"><b>${coachNote.verdict === 'best' ? '👍' : '💡'} המאמן</b> ${coachText(coachNote)}<span class="x">✕</span></div>` : ''}
  <div class="hand">${(() => { const r = rowsHtml.slice(); if (fixKey) while (r.length < rows) r.push('<div class="row"><div class="card ghost"></div></div>'); return r.join(''); })() || '<div class="row" style="height:74px"></div>'}</div>
  <div class="acts"><button class="sm" id="sort" aria-label="סידור"><b>${sortBy === 'rank' ? '7' : '♥'}</b><i>${sortBy === 'rank' ? 'מספר' : 'צורה'}</i></button><button class="sm ${sel.size ? 'lit' : ''}" id="mark" aria-label="סימון אישי">${IC.pin}<i>סימון</i></button>
  ${drawP ? (sel.size ? `<button class="sec" id="bMeld">${IC.prep} להכין</button>` : '<span class="hint">מקישים על החפיסה כדי לשלוף קלף</span>')
      : me < 0 || isEnd ? '' : `${sel.size ? `<button class="sec" id="bMeld">${opened && playP ? IC.down + ' להוריד' : IC.prep + ' להכין'}${sel.size > 1 ? ` (${sel.size})` : ''}</button>` : ''}${playP && sel.size === 1 ? `<span class="hint">הקישו על הקופה כדי לזרוק ${small([...sel][0])}</span>` : ''}${playP && meldedNow(g, me) ? `<button class="ghost" id="bUndo">↩ ביטול הורדה</button>` : ''}${!sel.size ? `<span class="hint">${playP ? 'זורקים: קלף אחד ואז הקופה. מורידים: בוחרים קלפים' : 'אפשר לבחור קלפים ולהכין סדרות גם עכשיו'}</span>` : ''}`}</div>`;
  const sc = $('.scroll'); fitHand(sc, rows, per, W);
  if (tourAt >= 0) placeTour(); else if (!store.get('tut') && !navigator.webdriver && drawP && !modal.innerHTML) showTutorial(0); // first own turn on this device (not in automated tests)
  // Cascade spacing: as roomy as the screen allows. Closed canastas follow, so they stay as tall as six cards.
  for (const o of [17, 15, 13, 11.5, 10]) { sc.style.setProperty('--o', o + 'px'); sizeClosed(sc, g, o); if (sc.scrollHeight <= sc.clientHeight + 1) break; }
  sc.scrollTop = scrollTop;
  const on = (id, f) => { const e = $(id); if (e) e.onclick = f; };
  app.querySelectorAll('[data-c]').forEach(e => {
    const stop = () => {};
    e.onpointerdown = ev => { if (playP) { drag = { c: +e.dataset.c, x: ev.clientX, y: ev.clientY, el: e, ghost: null }; try { e.setPointerCapture(ev.pointerId); } catch {} } };
    e.onpointerup = e.onpointercancel = () => { stop(); if (drag && !drag.ghost) drag = null; }; e.onpointerleave = () => { if (!drag?.ghost) stop(); }; e.oncontextmenu = ev => ev.preventDefault();
    e.onpointermove = ev => { if (drag && drag.el === e) dragMove(ev, stop); };
    e.onclick = () => { if (isEnd || Date.now() - lpAt < 400) return; const c = +e.dataset.c; sel.has(c) ? sel.delete(c) : sel.add(c); render(); };
  });
  app.querySelectorAll('[data-m]').forEach(e => (e.onclick = () => { const id = +e.dataset.m; if (sel.size && !isEnd) { if (playP) return addTo(id); const tm = g.melds[team].find(m => m.id === id), pre = staged.find(s => s.to === id)?.cards ?? []; return fits(tm, [...pre, ...sel]) ? stageTo(id, [...sel]) : toast('הקלפים לא מתאימים לסדרה הזו'); } showMeld(g.melds[team].find(m => m.id === id)); }));
  app.querySelectorAll('[data-info]').forEach(e => (e.onclick = () => showMeld(g.melds[them].find(m => m.id === +e.dataset.info))));
  app.querySelectorAll('[data-st]').forEach(e => (e.onclick = () => { const s = staged[+e.dataset.st];
    if (sel.size && s.pile) return addToPile(s);
    if (sel.size) { const q = [...groupCards(s), ...sel], tm = s.to != null && g.melds[team].find(x => x.id === s.to); if (tm ? !fits(tm, q) : !E.classify(q)) return toast(E.whyNot(q)); s.cards.push(...sel); sel.clear(); } else staged.splice(+e.dataset.st, 1); render(); }));
  app.querySelectorAll('[data-pl]').forEach(e => (e.onclick = () => { const i = +e.dataset.pl, s = st.seats[i]; if (!s.bot && !s.online && !s.auto && confirm(`לתת למחשב לשחק במקום ${s.name}?`)) send({ t: 'auto', seat: i, on: true });
    else if (me < 0 && s.bot && confirm('לשבת במקום המחשב?')) { name = prompt('השם שלך', name) || name || 'אורח'; store.set('name', name); send({ t: 'sit', seat: i, name }); } }));
  on('#sort', () => { sortBy = sortBy === 'rank' ? 'suit' : 'rank'; store.set('sort', sortBy); render(); });
  on('#coachN', () => { coachNote = null; render(); });
  on('#autoT', () => send({ t: 'auto', seat: g.turn, on: true }));
  on('#peek', () => showPile()); on('#logx', showLog); on('#fs', fullscreen); on('#back', () => { review = false; seenEnd = null; render(); }); on('#nx2', () => send({ t: g.phase === 'gameOver' ? 'newGame' : 'next' }));
  on('#mark', toggleMark); on('#menu', showMenu);
  on('#replay', () => confirm('להתחיל את הסיבוב הזה מחדש? הנקודות שלו לא ייספרו.') && send({ t: 'restart' }));
  const doDraw = () => { if (!drawP) return; if (staged.some(s => s.pile)) return toast('קודם מבטלים את לקיחת הקופה (✕)'); sel.clear(); act({ type: 'draw' }); };
  on('#stock', doDraw);
  on('#bTake', () => { if (noTake) { play('error'); return toast(noTake); } if (!pileSt) takePile(); }); /* looks off, but a tap says why */ on('#pile', () => { if (playP && sel.size === 1) return throwCard([...sel][0]); if (!drawP) return; if (pileSt) { if (!sel.size) { staged = staged.filter(s => !s.pile); return render(); } return addToPile(pileSt); } if (noTake) { play('error'); return toast(noTake); } takePile(); });
  on('#bMeld', meldSelected); on('#bUndo', () => send({ t: 'undo' }));
  on('#open', () => act({ type: pileSt ? 'take' : 'meld', ops: stagedOps() })); on('#unst', () => { staged = []; render(); });
  if (me >= 0 && st.seats[me].auto && !busy) send({ t: 'auto', seat: me, on: false });
  app.classList.toggle('reviewing', isEnd && review);
  if (!busy) endModal();
}
const stagedOps = () => { const p = staged.find(s => s.pile); return [...(p ? [{ cards: p.cards }] : []), ...staged.filter(s => !s.pile).map(s => (s.to != null ? { to: s.to, cards: s.cards } : { cards: s.cards }))]; };
// A wild on a closed clean canasta turns 500 into 300: ask first.
const spoils = (m, cards) => m && m.type === 'set' && m.cards.length >= 7 && !m.cards.some(isWild) && cards.some(isWild) && !confirm('הג׳וקר יהפוך את הקנסטה האדומה לשחורה (500 ← 300, כלומר ‎-200). להמשיך?');
// Cards chosen to go with the top card of the pile: the same rank, or wilds.
function addToPile(s) {
  const top = st.game.pileTop, bad = [...sel].find(c => !isWild(c) && RANK[c] !== RANK[top]);
  if (bad !== undefined) { play('error'); return toast(`לקופה מוסיפים רק ${rk(RANK[top])} או ג׳וקרים`); }
  s.cards.push(...sel); sel.clear(); play('meld'); render();
}
// ---- throwing: a tap on the pile with one card chosen, or the button ----
function throwCard(c) { if (busy) return; sel.clear(); act({ type: 'discard', card: c }); }
function meldedNow(g, me) { // laid something down since drawing this turn (and not yet taken back)
  let i = g.log.length - 1, any = false;
  for (; i >= 0; i--) { const e = g.log[i]; if (e.seat !== me) continue; if (e.t === 'draw' || e.t === 'take' || e.t === 'undo') break; if (e.t === 'meld') any = true; }
  return any;
}
function dragMove(ev, stopPress) {
  const d = drag; if (!d.ghost) {
    if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 12) return;
    stopPress(); const r = d.el.getBoundingClientRect(); d.ghost = d.el.cloneNode(true); d.dx = d.x - r.left; d.dy = d.y - r.top;
    const src = d.el.querySelectorAll('canvas'); d.ghost.querySelectorAll('canvas').forEach((cv, i) => cv.getContext('2d').drawImage(src[i], 0, 0)); // the card art is painted, not copied by cloneNode
    Object.assign(d.ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: 60, pointerEvents: 'none', opacity: .9, transform: 'scale(1.08)' });
    document.body.appendChild(d.ghost); d.el.style.visibility = 'hidden'; $('#pile')?.classList.add('throw'); // the pile shows it is the place to throw
    d.el.onpointerup = d.el.onpointercancel = up => dragEnd(up);
  }
  d.ghost.style.left = ev.clientX - d.dx + 'px'; d.ghost.style.top = ev.clientY - d.dy + 'px';
  $('#pile')?.classList.toggle('over', overPile(ev));
}
const overPile = ev => { const r = $('#pile')?.getBoundingClientRect(); return r && ev.clientX > r.left - 14 && ev.clientX < r.right + 14 && ev.clientY > r.top - 14 && ev.clientY < r.bottom + 14; };
function dragEnd(ev) {
  const d = drag; drag = null; if (!d?.ghost) return; d.ghost.remove(); d.el.style.visibility = ''; lpAt = Date.now();
  if (overPile(ev)) throwCard(d.c); else render();
}
function addTo(id) { const m = st.game.melds[st.seat & 1].find(x => x.id === id), cards = [...sel]; if (!fits(m, cards)) return toast('הקלפים לא מתאימים לסדרה הזו'); if (spoils(m, cards)) return; act({ type: 'meld', ops: [{ to: id, cards }] }); }
function stage(groups) { // add groups to what is being prepared
  for (const cards of groups) {
    const k = E.classify(cards), same = staged.find(x => { if (x.to != null) return false; const q = groupCards(x); return k?.type === 'set' && q.filter(c => !isWild(c)).every(c => RANK[c] === k.rank); });
    if (same) { if (!E.classify([...groupCards(same), ...cards])) { toast('חייבים להיות פחות ג׳וקרים מקלפים רגילים'); continue; } same.cards.push(...cards); } else staged.push({ cards: cards.slice() });
  }
  sel.clear(); play('meld'); render();
}
// Bigger hand cards when the table leaves room for them.
// A closed canasta, its stacked edges and its label are exactly as tall as six cards in a cascade.
const closedH = o => 56 + 5 * o - 9 - 21;
function sizeClosed(sc, g, o) {
  const H = closedH(o);
  sc.querySelectorAll('[data-cl]').forEach(el => { const [t, id] = el.dataset.cl.split(':'), m = g.melds[+t].find(x => x.id === +id), cv = el.querySelector('canvas'); if (!m || !cv) return;
    cv.style.height = H + 'px'; setArt(cv, closedKey(m.cards, m.type, H)); });
}
function fitHand(sc, rows, per, W) {
  const hand = $('.hand'), set = cw => { if (handFix.key) handFix.cw = cw; const step = per > 1 ? Math.min(cw + 2, (W - cw) / (per - 1)) : 0; hand.style.setProperty('--cw', cw + 'px'); hand.style.setProperty('--ov', (step - cw).toFixed(1) + 'px'); };
  if (handFix.key && handFix.cw) return set(handFix.cw); // same size for the whole turn
  set(52); if (!rows || !sc.children.length) return;
  const kids = [...sc.children], used = kids.at(-1).getBoundingClientRect().bottom - kids[0].getBoundingClientRect().top + 10;
  const free = sc.clientHeight - used; let cw = 52;
  if (free > 24) cw = Math.min(76, 52 + (free - 12) / rows / 1.42);
  if (per > 1) cw = Math.min(cw, W / (1 + .62 * (per - 1))); // keep every corner readable
  set(Math.max(52, Math.floor(cw)));
}
let logWanted = false;
// What a side has earned on the table so far: cards, canasta bonuses and red threes.
const tablePts = (ms, r3) => ms.reduce((s, m) => s + E.sumVal(m.cards) + E.meldBonus(m), 0) + (r3 === 4 ? E.RULES.red3All : r3 * E.RULES.red3);
function showLog() { logWanted = true; send({ t: 'log' }); drawLog(st.game.log, true); }
function drawLog(list, loading) { // the whole round, newest first
  const items = visLog(list).filter(e => e.t !== 'start').slice().reverse();
  modal.innerHTML = `<div class="box"><h2>מה קרה בסיבוב</h2><div class="log full">${items.map(e => `<div>${logHtml(e)}</div>`).join('') || 'עוד לא קרה כלום'}${loading ? '<div style="opacity:.6">טוען את כל הסיבוב…</div>' : ''}</div><div class="btns"><button id="x">סגירה</button></div></div>`;
  close('#x');
}
function stageTo(id, cards) { if (spoils(st.game.melds[st.seat & 1].find(x => x.id === id), cards)) return; const s = staged.find(x => x.to === id); if (s) s.cards.push(...cards); else staged.push({ to: id, cards }); sel.clear(); play('meld'); render(); }
function meldSelected() {
  const g = st.game, team = st.seat & 1, cards = [...sel], opened = g.melds[team].length > 0;
  if (!opened || g.turn !== st.seat || g.phase !== 'play' || busy) { // prepare only
    const s = staged.find(x => x.to == null && E.classify([...groupCards(x), ...cards])); // e.g. a wild or one more card for a prepared group
    if (s && !E.classify(cards)) { s.cards.push(...cards); sel.clear(); return render(); }
    const on = g.melds[team].filter(m => fits(m, cards));
    if (!E.classify(cards) && on.length) { // goes onto something already on the table
      if (on.length > 1) return toast('מתאים לכמה סדרות, אפשר להקיש על הסדרה הרצויה');
      return stageTo(on[0].id, cards);
    }
    const ps = partition(cards); if (!ps) return toast(E.whyNot(cards));
    return stage(ps);
  }
  const fit = g.melds[team].filter(m => fits(m, cards));
  if (E.classify(cards)) return act({ type: 'meld', ops: [{ cards }] });
  if (fit.length === 1) return act({ type: 'meld', ops: [{ to: fit[0].id, cards }] });
  if (fit.length > 1) return toast('מתאים לכמה סדרות, אפשר להקיש על הסדרה הרצויה');
  const ps = partition(cards); if (ps) return act({ type: 'meld', ops: ps.map(c => ({ cards: c })) });
  toast(E.whyNot(cards));
}
function takePile() {
  const g = st.game, top = g.pileTop, team = st.seat & 1, opened = g.melds[team].length > 0, need = 2 + g.pileWild;
  const why = whyNoTake(); if (why) return toast(why);
  let cards = [...sel].filter(c => !isWild(c) && RANK[c] === RANK[top]), others = [...sel].filter(c => !cards.includes(c));
  const run = runFor(top);
  const stagePile = cs => { staged = [{ pile: true, cards: cs.slice() }, ...staged.filter(s => !s.pile)]; cs.forEach(c => sel.delete(c)); render(); }; // chosen, not taken yet
  if (sel.size >= 6 && E.classify([top, ...sel])?.type === 'seq') return stagePile([...sel]);
  const m = matches();
  if (cards.length < need) {
    if (m.length < need && run) return stagePile(run); // only the rising canasta can take it
    // a real choice (more matching cards than needed, wilds, or a run too): the person picks what goes with the top card
    if (m.length > need || run) { // a wild alone is no choice to make: the naturals are picked, a wild can be added with a tap
      const pick = [...sel].filter(c => isWild(c) || RANK[c] === RANK[top]);
      staged = [{ pile: true, cards: pick }, ...staged.filter(s => !s.pile)]; pick.forEach(c => sel.delete(c));
      toast(`בוחרים מהיד ${rk(RANK[top])} (לפחות ${need}) ומקישים על הקופה`); return render();
    }
    cards = m; // exactly the cards needed: nothing to choose
  }
  if (cards.length < need) return toast(`צריך ${need} קלפים תואמים מהיד`);
  let groups = [];
  if (others.length) {
    if (E.classify([top, ...cards, ...others])?.type === 'set') cards = [...cards, ...others];
    else { groups = partition(others); if (!groups) return toast('הקלפים הנוספים שנבחרו לא יוצרים סדרות'); }
  }
  if (run && !groups.length && !trial('take', [{ cards: run }]) && trial('take', [{ cards }])) return stagePile(run);
  staged = [{ pile: true, cards }, ...staged.filter(s => !s.pile)]; sel.clear();
  if (groups.length) stage(groups); else render();
}
function showMeld(m) { if (!m) return; modal.innerHTML = `<div class="box"><h2>${m.cards.length} קלפים</h2><div style="text-align:center;direction:ltr">${m.cards.slice().sort((a, b) => (isWild(a) ? 100 + (RANK[a] ? SUIT[a] : 9) : [0, 1, 3, 2][SUIT[a]] * 20 + RANK[a]) - (isWild(b) ? 100 + (RANK[b] ? SUIT[b] : 9) : [0, 1, 3, 2][SUIT[b]] * 20 + RANK[b])).map(mc).join(' ')}</div><div class="btns"><button id="x">סגירה</button></div></div>`; close('#x'); }
let pileSort = 'time';
function showPile() { // everything in the pile was thrown face up
  const g = st.game, c = g.pileCards.slice(), so = [0, 1, 3, 2];
  if (pileSort === 'rank') c.sort((a, b) => (isWild(a) ? 100 - RANK[a] : RANK[a]) - (isWild(b) ? 100 - RANK[b] : RANK[b]) || so[SUIT[a]] - so[SUIT[b]]);
  if (pileSort === 'suit') c.sort((a, b) => (isWild(a) ? 1000 : so[SUIT[a]] * 20) + RANK[a] - (isWild(b) ? 1000 : so[SUIT[b]] * 20) - RANK[b]);
  const tab = (k, l) => `<button data-ps="${k}" class="${pileSort === k ? '' : 'ghost'}">${l}</button>`;
  modal.innerHTML = `<div class="box"><h2>הקופה: ${c.length} קלפים</h2><div class="btns" style="margin:0 0 8px">${tab('time', 'לפי הזריקה')}${tab('suit', 'לפי צורה')}${tab('rank', 'לפי מספר')}</div><div class="pk" style="direction:ltr;text-align:center">${c.map(x => (x === g.pileTop ? `<span class="last">${mc(x)}<i>עליון</i></span>` : mc(x))).join('')}</div>${pileSort === 'time' ? '<div style="font-size:12px;text-align:center">האחרון שנזרק בסוף</div>' : ''}<div class="btns"><button id="x">סגירה</button></div></div>`;
  modal.querySelectorAll('[data-ps]').forEach(b => (b.onclick = () => { pileSort = b.dataset.ps; showPile(); })); close('#x');
}
const canFs = () => !!document.documentElement.requestFullscreen && !matchMedia('(display-mode: fullscreen)').matches || !!document.fullscreenElement;
async function fullscreen() { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { toast('הדפדפן לא מאפשר מסך מלא'); } }
function close(id) { $(id).onclick = () => { modal.innerHTML = ''; }; }
// ---- round end: everyone presses when ready; the score table ----
const iAmReady = () => (st.ready || []).includes(st.seat);
function nxLabel() {
  const g = st.game, over = g.phase === 'gameOver', r = st.ready || [];
  const wait = st.seats.map((s, i) => i).filter(i => !st.seats[i].bot && !st.seats[i].auto && st.seats[i].online && !r.includes(i));
  if (r.includes(st.seat)) return `מחכים ל${wait.map(i => esc(N(i))).join(' ול') || 'שאר השחקנים'}…`;
  const others = r.filter(i => i !== st.seat).map(i => esc(N(i)));
  return (over ? 'משחק חדש' : 'לסיבוב הבא') + (others.length ? ` (${others.join(', ')} ${others.length > 1 ? 'מוכנים' : 'מוכן'})` : '');
}
function endModal() {
  const g = st.game;
  if (g.phase !== 'roundEnd' && g.phase !== 'gameOver') { review = false; if (seenEnd) { modal.innerHTML = ''; seenEnd = null; } return; }
  if (review) return;
  const key = g.phase + g.round; if (seenEnd === key) { const b = $('#nx'); if (b) { b.innerHTML = nxLabel(); b.disabled = iAmReady(); } const o = $('#outv'); if (o) o.innerHTML = outLine(); return; } seenEnd = key;
  const t = st.seat < 0 ? 0 : st.seat & 1, A = g.result.teams[t], B = g.result.teams[1 - t];
  const row = (l, f) => `<tr><td>${l}</td><td dir="ltr">${f(A)}</td><td dir="ltr">${f(B)}</td></tr>`;
  const over = g.phase === 'gameOver';
  modal.innerHTML = `<div class="box"><h2>${over ? (g.winner === t ? '🏆 ניצחנו!' : 'הם ניצחו') : `סוף סיבוב ${g.round}`}</h2><div style="text-align:center">${g.result.out >= 0 ? `יציאה: ${esc(N(g.result.out))}` : 'הסיבוב נגמר בלי יציאה'}</div>
  <table><tr><th></th><th>אנחנו</th><th>הם</th></tr>${row('קנסטה עולה', x => x.seq)}${row('קנסטה אדומה', x => x.clean)}${row('קנסטה שחורה', x => x.dirty)}${row('בונוס קנסטות', x => fmt(x.bonus))}${row('קלפים על השולחן', x => fmt(x.table))}${row('3 אדומים', x => `${x.red3pts} (${x.red3})`)}${row('יציאה', x => x.out)}${row('קלפים ביד', x => fmt(-x.hand))}
  <tr class="tot"><td>הסיבוב</td><td dir="ltr">${fmt(A.total)}</td><td dir="ltr">${fmt(B.total)}</td></tr><tr class="tot"><td>סך הכול</td><td dir="ltr">${fmt(g.scores[t])}</td><td dir="ltr">${fmt(g.scores[1 - t])}</td></tr></table>
  ${[A, B].map((x, i) => (x.canasta ? '' : `<div>${i ? 'להם' : 'לנו'} אין קנסטה, ולכן הכול נספר במינוס.</div>`)).join('')}
  <div id="outv">${outLine()}</div>
  <div style="font-size:13px;margin-top:6px">${g.result.hands.map((h, i) => (h.length ? `<div><b>${esc(N(i))}:</b> ${sorted(h).map(mini).join('')}</div>` : '')).join('')}</div>
  <div class="btns"><button id="rv" class="ghost">לראות את הלוח</button>${st.seat >= 0 ? '<button id="cs" class="ghost">המאמן</button>' : ''}${st.seat >= 0 ? `<button id="nx" ${iAmReady() ? 'disabled' : ''}>${nxLabel()}</button>` : ''}</div></div>`;
  if ($('#cs')) $('#cs').onclick = showCoach;
  $('#rv').onclick = () => { review = true; modal.innerHTML = ''; render(); };
  if ($('#th')) $('#th').onclick = showThoughts;
  if ($('#nx')) $('#nx').onclick = () => send({ t: over ? 'newGame' : 'next' });
}
// Habits over all saved rounds: the numbers that cost the most points, with a goal for each.
function showHabits(m) {
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '—'), per = (a, n) => (n ? (a / n).toFixed(2) : '—'), per10 = (a, n) => (n ? ((10 * a) / n).toFixed(1) : '—');
  const R = [
    ['קופות גדולות (8+) שהבא אחריך לקח מיד אחרי זריקה שלך, ל-10 סיבובים', x => per10(x.fed, x.n) + (x.fedCards ? ` (${x.fedCards} קלפים)` : ''), 'פחות מ-1'],
    ['3 שחורים שנזרקו לקופה של 6 קלפים ומעלה', x => `${pct(x.b3big, x.b3)} (${x.b3big}/${x.b3})`, '30% ומעלה'],
    ['נתפסת עם ג׳וקר או 2 ביד כשהם יצאו', x => `${pct(x.caught, x.oppOut)} (${x.caught}/${x.oppOut})`, 'פחות מ-30%'],
    ['נקודות ביד כשהם יצאו, בממוצע', x => (x.oppOut ? Math.round(x.handPts / x.oppOut) : '—'), 'פחות מ-60'],
    ['לקיחות קופה לסיבוב', x => per(x.takes, x.n), '0.5 ומעלה'],
  ];
  modal.innerHTML = `<div class="box"><h2>ההרגלים שלי</h2>${m.all.n ? `<table class="hab"><tr><th></th><th>הכול (${m.all.n})</th><th>אחרונים (${m.recent.n})</th><th>יעד</th></tr>${R.map(([t, f, goal]) => `<tr><td>${t}</td><td>${f(m.all)}</td><td>${f(m.recent)}</td><td>${goal}</td></tr>`).join('')}</table><div style="font-size:12px;opacity:.8;margin-top:6px">מכל הסיבובים השמורים שבהם שיחקת. "אחרונים" הם 15 הסיבובים האחרונים, כדי לראות אם ההרגל משתפר.</div>` : '<div>עוד אין סיבובים שמורים שלך.</div>'}${tallyHtml(m.tally || [])}<div class="btns"><button id="x">סגירה</button></div></div>`;
  close('#x');
}
function showMenu() {
  const g = st.game, t = st.seat < 0 ? 0 : st.seat & 1, me = st.seat >= 0;
  const sw = (k, l) => `<button class="tog ${opt[k] ? 'on' : 'off'}" data-opt="${k}" aria-pressed="${!!opt[k]}" aria-label="${l}" title="${l}">${IC[k]}</button>`;
  const sel = (id, label, opts, cur, dis = '') => `<label class="mrow"><span>${label}</span><select id="${id}" ${dis}>${opts.map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
  modal.innerHTML = `<div class="box menu"><button class="mx" id="x" aria-label="סגירה">${IC.close}</button><h2>תפריט</h2>${g.history.length ? `<table><tr><th>סיבוב</th><th>אנחנו</th><th>הם</th></tr>${g.history.map((h, i) => `<tr><td>${i + 1}</td><td dir="ltr">${fmt(h.pts[t])}</td><td dir="ltr">${fmt(h.pts[1 - t])}</td></tr>`).join('')}</table>` : ''}
  ${levelHtml()}
  <div class="mrow2">${sel('cso', 'המאמן', Object.entries(COACH_LEVELS).map(([k, v]) => [k, v.name]), coachLvl)}${me ? `<button id="hb" class="mbtn">${IC.chart}ההרגלים שלי</button>` : ''}</div><div class="about">${COACH_LEVELS[coachLvl].about}</div>
  <div class="togs">${sw('sound', 'צלילים')}${sw('vib', 'רטט')}${sw('anim', 'הנפשות')}</div>
  <div class="btns"><button id="sh">קישור למשחק</button></div>
  <div class="btns"><button id="hm" class="ghost">מסך הבית</button></div></div>`;
  $('#cso').onchange = e => { coachLvl = e.target.value; store.set('coachLvl', coachLvl); send({ t: 'coach', off: coachLvl === 'off' }); if (coachLvl === 'off') coachNote = null; showMenu(); };
  bindLevel(); close('#x'); if ($('#hb')) $('#hb').onclick = () => send({ t: 'habits' }); $('#sh').onclick = () => { modal.innerHTML = ''; invite(st.code); };
  modal.querySelectorAll('[data-opt]').forEach(b => (b.onclick = () => { setOpt(b.dataset.opt, !opt[b.dataset.opt]); if (opt.sound) play('turn'); showMenu(); }));
  $('#hm').onclick = () => { send({ t: 'leave' }); st = null; code = null; seenEnd = null; watching = false; pickSeat = null; history.replaceState(null, '', '/'); modal.innerHTML = ''; render(); };
}
const LEVEL_LIST = [['easy', 'קל'], ['medium', 'בינוני'], ['daring', 'קשה ונועז'], ['hard', 'קשה'], ['expert', 'קשה מדי']];
const levelHtml = () => `<label class="mrow"><span>רמת המחשב</span><select id="lvl" ${st.seat < 0 ? 'disabled' : ''}>${LEVEL_LIST.map(([k, t]) => `<option value="${k}" ${st.level === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><div class="about">${{ easy: 'משחק חלש בכוונה. זיכרון אנושי.', medium: 'שיקול דעת טוב, בלי הדמיות. זיכרון אנושי.', hard: 'מריץ הדמיות לפני החלטות. זיכרון אנושי מעולה.', daring: 'רודף אחרי סיבובים ענקיים וקנסטות עולות, ומוותר על יציאות מהירות. חזק כמעט כמו קשה. זוכר כל קלף.', expert: 'מריץ הדמיות וזוכר כל קלף שנראה.' }[st.level] || ''}</div>` + `<label class="mrow"><span>הצצה בקופה ובהיסטוריה</span><select id="hlp" ${st.seat < 0 ? 'disabled' : ''}><option value="on" ${st.helpers !== false ? 'selected' : ''}>מותר</option><option value="off" ${st.helpers === false ? 'selected' : ''}>אסור</option></select></label>`;
const bindLevel = () => { const hp = $('#hlp'); if (hp) hp.onchange = () => send({ t: 'helpers', on: hp.value === 'on' }); const e = $('#lvl'); if (e) e.onchange = () => { send({ t: 'level', level: e.value }); st.level = e.value; if ($('#hm')) showMenu(); }; };
const actText = a => (a.type === 'draw' ? 'לקחת מהחפיסה' : a.type === 'take' ? 'לקחת קופה' : a.type === 'discard' ? 'לזרוק ' + mini(a.card) : 'להוריד ' + a.ops.map(o => o.cards.map(mini).join('')).join(' | '));
// The computer's reasons, in a few sentences: only the moments that mattered this round.
const RN = { 11: 'נסיכים', 12: 'מלכות', 13: 'מלכים', 14: 'אסים' }, rankName = r => RN[r] ?? `${r}`;
const SUITN = ['עלה', 'לב', 'יהלום', 'תלתן'];
const pts = n => (Math.abs(n) >= 1000 ? fmt(Math.round(n / 50) * 50) : Math.round(n / 10) * 10);
function sentence(x) {
  const n = `<b>${esc(N(x.seat))}</b>`, sim = (g, s) => (g >= 600 ? ` ${s.replace('בכ-# נקודות', 'בהרבה').replace('בערך # נקודות', 'הרבה נקודות').replace('בכ-#', 'בהרבה')}` : g >= 40 ? ` ${s.replace('#', pts(g))}` : ''), cs = a => `<span dir="ltr" class="cs">${a.map(small).join('')}</span>`;
  switch (x.k) {
    case 'take': return `${n} לקח את הקופה (${x.n} קלפים${x.w ? `, ${x.w === 1 ? 'כולל ג׳וקר' : `כולל ${x.w} ג׳וקרים`}` : ''}) עם ${rankName(RANK[x.top])} מהיד.${x.open ? ' זו הייתה גם ההורדה הראשונה של הזוג.' : ''}${sim(x.gain, 'בהדמיות של המשך הסיבוב, זה היה טוב מלשלוף מהחפיסה בכ-# נקודות.')}`;
    case 'skip': return `${n} יכול היה לקחת קופה של ${x.n} קלפים, ובחר לשלוף מהחפיסה.${x.oppMin <= 4 ? ` ליריב נשארו רק ${x.oppMin} קלפים, וקופה גדולה ביד נספרת במינוס אם הוא יוצא.` : ''}${sim(x.gain, 'בהדמיות, הלקיחה הייתה עולה לזוג בערך # נקודות.')}`;
    case 'out': return `${n} יצא וסיים את הסיבוב. ${!x.oppCan ? 'ליריבים עוד לא הייתה קנסטה, אז כל מה שהורידו נספר להם במינוס.' : x.opp >= 10 ? `ליריבים נשארו ${x.opp} קלפים ביד, שנספרים להם במינוס.` : 'סיום מוקדם שמר על היתרון.'}${x.mate >= 8 ? ` המחיר: לשותף נשארו ${x.mate} קלפים ביד.` : ''}`;
    case 'stay': return `${n} יכול היה לצאת, אבל המשיך לשחק.${sim(x.gain, 'ההדמיות העריכו שעוד סבב יוסיף לזוג בערך # נקודות.')}${x.mate >= 6 ? ` לשותף היו עוד ${x.mate} קלפים ביד.` : ''}`;
    case 'canasta': {
      const r = RANK[x.cards.find(c => !isWild(c))];
      if (x.kind === 'seq') return `${n} השלים קנסטה עולה ב${SUITN[SUIT[x.cards[0]]]} ${cs(x.cards)}. זה 1,500 נקודות.`;
      if (x.kind === 'clean') return `${n} סגר קנסטה אדומה של ${rankName(r)}, בלי ג׳וקרים. זה 500 נקודות.`;
      return `${n} סגר קנסטה שחורה של ${rankName(r)} בעזרת ${x.w === 1 ? 'ג׳וקר' : `${x.w} ג׳וקרים`}.${x.left >= x.need ? ` עוד היו בחוץ ${x.left} קלפי ${rankName(r)}, אבל 300 נקודות בטוחות עכשיו עדיפות על המתנה לקנסטה אדומה.` : ` לא נשארו מספיק ${rankName(r)} בחוץ לקנסטה אדומה.`}`;
    }
    case 'freeze': return `${n} זרק ${small(x.card)} כדי להקפיא קופה של ${x.n} קלפים. מעכשיו צריך ${x.need} קלפים זהים מהיד כדי לקחת אותה.`;
    case 'block': return `${n} זרק 3 שחור כדי ש${esc(N(x.next))} לא יוכל לקחת קופה של ${x.n} קלפים בתור הבא.`;
    case 'safe': return `${n} זרק ${small(x.card)} לקופה של ${x.n} קלפים, כי זה נראה לו הקלף הבטוח ביותר.${x.seen >= 3 ? ` כבר נראו ${x.seen} קלפי ${rankName(RANK[x.card])}, ` : ' '}הוא העריך את הסיכוי ש${esc(N(x.next))} מחזיק זוג כזה בכ-${Math.max(1, x.risk)}%.`;
    case 'hold': return `${n} יכול היה להוריד ${cs(x.cards)} ובחר להשאיר אותם ביד.${sim(x.gain, 'בהדמיות, להחזיק אותם היה טוב יותר בכ-# נקודות.')} יד מלאה שומרת זוגות ללקיחת קופה, ומסתירה מהיריבים מה כדאי לא לזרוק.`;
    case 'open': return `${n} פתח את הזוג עם ${x.val} נקודות (המינימום היה ${x.min}).`;
    default: return '';
  }
}
function showThoughts() {
  const seen = new Set(), all = (st.thoughts || []).filter(x => x.k).sort((a, b) => b.imp - a.imp).filter(x => { const key = x.seat + x.k; if (['hold', 'skip', 'safe', 'freeze', 'block'].includes(x.k)) { if (seen.has(key)) return false; seen.add(key); } return true; }), pick = all.slice().sort((a, b) => b.imp - a.imp).slice(0, 7).sort((a, b) => a.turn - b.turn);
  modal.innerHTML = `<div class="box"><h2>מה המחשב חשב</h2><div style="font-size:13px;margin-bottom:6px">הרגעים החשובים בסיבוב, לפי הסדר. ההערכות מבוססות על מה שהמחשב ראה ועל הדמיות של המשך המשחק.</div>${pick.map(x => `<p class="why">${sentence(x)}</p>`).join('') || '<p>בסיבוב הזה לא היו החלטות מעניינות.</p>'}<div class="btns"><button id="x">חזרה</button></div></div>`;
  $('#x').onclick = () => { seenEnd = null; modal.innerHTML = ''; endModal(); };
}
// ---------- the coach ----------
// Only clear cases: a real difference (at least 80 points a round) that is well above the noise of the simulations.
// How much the coach speaks up. A note always needs a concrete reason; the levels only change how big and how certain
// the difference must be (points per round, and how far above the noise of the simulations).
const COACH_LEVELS = {
  off: { name: 'כבוי', about: 'בלי הערות במהלך המשחק. הסיכום בסוף הסיבוב עדיין זמין.' },
  key: { name: 'רק כשחשוב', about: 'רק טעויות והצלחות גדולות (בערך 150 נקודות לסיבוב ומעלה).', min: 150, z: 2.500 },
  normal: { name: 'רגיל', about: 'הבדלים ברורים (בערך 80 נקודות לסיבוב ומעלה).', min: 80, z: 2 },
  chatty: { name: 'מפורט', about: 'מעיר הרבה: גם על הבדלים קטנים יותר (בערך 40 נקודות לסיבוב ומעלה).', min: 40, z: 1.500 },
};
const worth = (x, lvl = 'normal') => { const L = COACH_LEVELS[lvl === 'off' ? 'normal' : lvl] || COACH_LEVELS.normal; if (x?.kind === 'out') return lvl === 'chatty' || (x.gain >= L.min && x.gain > L.z * x.se); return !!(x && (x.why?.length || (x.after && x.verdict === 'worse')) && x.gain >= L.min && x.gain > L.z * x.se); };
const pct = p => Math.round(p * 100) + '%';
function moveName(a) {
  if (!a) return '';
  if (a.type === 'take') return 'לקחת את הקופה';
  if (a.type === 'draw') return 'למשוך מהחפיסה';
  if (a.type === 'meld') return 'לצאת';
  return 'לזרוק ' + small(a.card);
}
// Concrete reasons, worded the way a player thinks about the table. The simulations only decide whether to speak.
const RNAME = { 4: 'ארבע', 5: 'חמש', 6: 'שש', 7: 'שבע', 8: 'שמונה', 9: 'תשע', 10: 'עשר', 11: 'נסיכים', 12: 'מלכות', 13: 'מלכים', 14: 'אסים' };
const rk = r => (r >= 11 ? RNAME[r] : `קלפי ${r}`), rkThe = r => (r >= 11 ? 'ה' + RNAME[r] : `ה-${r}`), pairOf = r => (r >= 11 ? RNAME[r] : r);
function safeText(sf, who) {
  if (!sf) return '';
  return { black3: '3 שחור חוסם את הקופה לבא בתור', freeze: `ג׳וקר מקפיא את הקופה (אחריו צריך ${sf.need} קלפים זהים כדי לקחת)`,
    theyThrew: `${who} עצמו זרק ${rk(sf.rank)} לאחרונה, אז כנראה אין לו זוג`, theyPassed: `${who} ויתר על הקופה כשהיה בה ${rk(sf.rank)} למעלה`,
    seen: sf.out != null ? (sf.out ? `${rk(sf.rank)}: לכל היותר ${sf.out} בידיים של האחרים, אז קשה שיהיה לו זוג` : `אין עוד ${rk(sf.rank)} בידיים של אחרים`) : `כבר נראו ${sf.seen} מתוך 8 ${rk(sf.rank)}, אז קשה שיהיה לו זוג` }[sf.k] || '';
}
// ---- facts behind a verdict, in the words a player uses at the table ----
const cardsLeft = n => (n === 1 ? 'לאחד מהם נשאר קלף אחד' : `לאחד מהם נשארו ${n} קלפים`);
const ONE = { 11: 'נסיך', 12: 'מלכה', 13: 'מלך', 14: 'אס' }, one = r => (ONE[r] ? ONE[r] : `קלף ${r}`);
const roundsAgo = n => (n <= 1 ? 'בסבב הקודם' : `לפני ${n} סבבים`), throwsAgo = n => (n <= 1 ? 'בזריקה האחרונה שלו' : `לפני ${n} זריקות שלו`);
function riskFacts(f, who) { // why the next player may well hold a pair of this rank
  if (!f) return '';
  const o = [];
  if (f.known >= 2) o.push(`${who} לקח ${rk(f.r)} מהקופה ${roundsAgo(f.knownAgo)} והם עדיין אצלו`);
  else if (f.known === 1) o.push(`${who} לקח ${one(f.r)} מהקופה ${roundsAgo(f.knownAgo)} והוא עדיין אצלו, אז חסר לו רק עוד אחד`);
  if (!f.threwEver && f.known < 2 && (f.throws ?? 3) >= 3) o.push(`הוא לא זרק ${rk(f.r)} בכל הסיבוב`); // only once he has thrown a few times
  if (f.out >= 3 && f.known < 2) o.push(`בידיים של האחרים נשארו עד ${f.out} ${rk(f.r)}`);
  return o.slice(0, 2).join(', ו');
}
function safeFacts(f, sg, who) { // why the other card was less likely to give it away
  if (sg) return safeText(sg, who);
  if (!f) return '';
  if (f.threwAgo) return `${who} עצמו זרק ${rk(f.r)} ${throwsAgo(f.threwAgo)}`;
  if (f.passedAgo) return `${who} ויתר על הקופה ${roundsAgo(f.passedAgo)} כש${one(f.r)} היה למעלה`;
  if (f.out <= 2) return f.out ? `נשארו בחוץ רק ${f.out} ${rk(f.r)}` : `אין עוד ${rk(f.r)} בידיים של אחרים`;
  return '';
}
function roleText(r) {
  switch (r?.k) {
    case 'wild': return 'ג׳וקר, שיכול לסגור קנסטה'; case 'black3': return '3 שחור, שאי אפשר להוריד';
    case 'fitSet': return `מתאים לסדרת ${rkThe(r.r)} שלכם (${r.n} קלפים${r.n >= 5 ? ', קרובה לקנסטה' : ''})`;
    case 'fitSeq': return `ממשיך את הרצף שלכם על השולחן (${r.n} קלפים)`;
    case 'pair': return r.n >= 3 ? `חלק משלישיית ${rkThe(r.r)} ביד, שאפשר להוריד` : `חלק מזוג ${rkThe(r.r)} ביד`;
    case 'run': return `חלק מרצף פוטנציאלי ביד (עם ${r.near.map(small).join('')})`;
    case 'single': return 'קלף בודד שלא מתאים לשום דבר'; default: return '';
  }
}
function whyText(w, x) {
  const who = esc(N(w.who ?? x.next)), threw = x.verdict === 'best' ? 'טוב שלא זרקת' : 'זרקת';
  switch (w.k) {
    case 'knownPair': return `${who} לקח מהקופה ${w.f?.knownAgo ? roundsAgo(w.f.knownAgo) + ' ' : 'קודם '}${w.n === 2 ? 'שני' : w.n} ${rk(w.rank)} והם עדיין אצלו, ${x.verdict === 'best' ? `אז טוב שלא זרקת לו עוד אחד` : `אז קלף כזה נותן לו את הקופה (${w.pile} קלפים)`}.${w.safe && w.gc != null ? ` ${small(w.gc)} היה בטוח: ${safeText(w.safe, who)}.` : ''}`;
    case 'liveRank': return `הקופה גדולה (${w.pile} קלפים), ו${rk(w.rank)} עוד "חיים"${w.f && (w.f.known === 1 || !w.f.threwEver) ? ` (${riskFacts({ ...w.f, out: 0 }, who)})` : ''}: ${w.unseen != null ? `בידיים של האחרים יש עוד ${w.unseen}` : `נראו רק ${w.seen} מתוך 8`}, אז ייתכן של${who} יש זוג.${w.safe && w.gc != null ? ` ${small(w.gc)} היה בטוח יותר: ${safeText(w.safe, who)}.` : ''}`;
    case 'ownFit': return x.verdict === 'best' ? `טוב ששמרת את ${small(w.card)}: הוא מתאים ל${w.seq ? 'רצף' : 'סדרת ' + rkThe(w.rank)} שלכם על השולחן.` : `${small(w.card)} מתאים ל${w.seq ? 'רצף' : 'סדרת ' + rkThe(w.rank)} שלכם על השולחן. עדיף להוריד אותו ${w.seq ? 'אליו' : 'אליה'} ולזרוק קלף אחר.`;
    case 'brokePair': return `${x.verdict === 'best' ? 'טוב ששמרת את ' : 'זרקת אחד מ'}זוג ${rkThe(w.rank)}. זוג ביד הוא מה שמאפשר לקחת את הקופה כשמישהו זורק ${pairOf(w.rank)}.`;
    case 'wastedWild': return x.verdict === 'best' ? `טוב שלא זרקת ג׳וקר: הוא סוגר קנסטה, ולהקפיא בו קופה של ${w.pile} קלפים זה בזבוז.` : `ג׳וקר שווה הרבה: הוא סוגר קנסטה. להקפיא בו קופה של ${w.pile} קלפים זה בזבוז.`;
    case 'couldOut': return `יכולתם לצאת עכשיו${!w.oppCan ? ', ולהם עוד אין קנסטה, אז כל מה שהורידו היה נספר להם במינוס' : w.opp >= 10 ? `, ולהם ${w.opp} קלפים ביד שהיו נספרים במינוס` : ''}.`;
    case 'shouldTake': if (w.opens) return `${x.verdict === 'best' ? 'טוב שלקחת את הקופה' : 'כדאי היה לקחת את הקופה'}: איתה ${x.verdict === 'best' ? 'יכולתם' : 'הייתם יכולים'} לרדת כבר עכשיו (עד ${w.opens.value} נקודות, המינימום ${w.opens.min}).${w.n > 1 ? ` בקופה ${w.n} קלפים.` : ''}`;
      return `${x.verdict === 'best' ? 'טוב שלקחת את הקופה' : 'כדאי היה לקחת את הקופה'}: ${w.n === 1 ? 'קלף אחד' : w.n + ' קלפים'}${w.wild ? `, כולל ${w.wild === 1 ? 'ג׳וקר' : w.wild + ' ג׳וקרים'}` : ''}${w.useful ? `, ${w.useful} מהם מתאימים לקלפים שלכם` : ''}.`;
    case 'lateTake': return `${cardsLeft(w.oppMin)} ויש להם קנסטה. קופה של ${w.n} קלפים (${w.pts} נקודות) ביד הופכת למינוס אם הוא יוצא.`;
    case 'junkTake': return `בקופה היו ${w.n} קלפים שכמעט לא מתאימים לכם. הם רק מנפחים את היד.`;
    case 'missedCanasta': return `יכולתם לסגור עכשיו קנסטה${w.clean ? ' אדומה' : ''} של ${w.seq ? 'הרצף' : pairOf(w.rank)} (להוסיף ${w.cards.map(small).join('')}).${w.clean ? ' אדומה שווה 500. כשמחכים, היא נוטה להיסגר אחר כך עם ג׳וקר, ואז היא שחורה ושווה 300.' : ' כשמחכים, היא עלולה לא להיסגר לפני שהם יוצאים.'}`;
    case 'turnThrow': { const rf = riskFacts(w.fb, who), sf = safeFacts(w.fg, null, who);
      return `העיקר בתור הזה היה הזריקה, לא ההורדה: עדיף היה לזרוק ${small(w.better)} ולא ${small(w.card)}.${rf ? ` ${small(w.card)} מסוכן: ${rf}.` : ''}${sf ? ` ${small(w.better)} בטוח יותר: ${sf}.` : ''} ${w.meldPart <= 10 ? 'ההורדה עצמה כמעט לא שינתה.' : `ההורדה עצמה שינתה רק בערך ${pts(w.meldPart)} נקודות.`}`; }
    case 'meldedPairAway': return `השארת ביד פחות מזוג ${pairOf(w.rank)}. זוג ${pairOf(w.rank)} ביד הוא מה שמאפשר לקחת את הקופה כשמישהו זורק ${pairOf(w.rank)}.`;
    case 'heldTooMuch': return `${cardsLeft(w.oppMin)} ויש להם קנסטה. ${w.groups ? `${w.open ? `אפשר היה לרדת: ${w.groups.map(g => g.map(small).join('')).join(' + ')} = ${w.total} נקודות (המינימום ${w.min})` : `אפשר היה להוריד ${w.groups.map(g => g.map(small).join('')).join(' + ')}`}` : `השארתם ביד קלפים שאפשר היה להוריד (${w.cards.map(small).join('')})`}, ואם הם יוצאים הם נספרים לכם במינוס, בערך ${w.pts} נקודות.`;
    case 'safeThrow': if (x.after) return `${small(w.card)} נראה בטוח (${safeText(w.safe, who)}), אבל הפעם ${who} לקח איתו את הקופה. גם מהלך טוב לא תמיד מצליח.`;
      return `${small(w.card)} היה בטוח: ${safeText(w.safe, who)}.${w.risky != null ? ` ${small(w.risky)} היה עלול לתת ל${who} קופה של ${w.pile} קלפים.` : ''}`;
    case 'simTake': {
      const rf = riskFacts(w.fb, who), sf = safeFacts(w.fg, w.sg, who), nums = `${who} לקח את הקופה (${w.pile} קלפים) ב-${w.a}% מההדמיות אחרי ${small(w.card)}, וב-${w.b}% אחרי ${small(w.gc)}`;
      if (!rf && !sf) return `בהדמיות של המשך הסיבוב, ${nums}.`;
      return `${rf ? `${small(w.card)} מסוכן: ${rf}.` : ''}${sf ? ` ${small(w.gc)} בטוח יותר: ${sf}.` : ''} (${nums}.)`;
    }
    case 'simCans': { const nums = `בהדמיות: ${(w.b / 100).toFixed(1)} קנסטות בממוצע כשזורקים ${small(w.gc)}, מול ${(w.a / 100).toFixed(1)} אחרי ${small(w.card)}`;
      return w.rb && w.rb.k !== 'single' ? `את ${small(w.card)} כדאי היה לשמור: הוא ${roleText(w.rb)}, ואילו ${small(w.gc)} הוא ${roleText(w.rg)}. (${nums}.)` : `${nums}.`; }
    case 'simOut': { const nums = `בהדמיות יצאתם ראשונים ב-${w.b}% כשזורקים ${small(w.gc)}, מול ${w.a}% אחרי ${small(w.card)}`;
      return w.db != null && w.db > w.dg ? `אחרי זריקת ${small(w.gc)} נשארים ביד ${w.dg} קלפים שלא מתאימים לשום דבר, ואחרי ${small(w.card)} נשארים ${w.db}${w.rb ? `, כי ${small(w.card)} ${roleText(w.rb)}` : ''}. כל קלף כזה מרחיק את היציאה. (${nums}.)` : `${nums}.`; }
    default: return '';
  }
}
const TIPS = {
  knownPair: 'לפני שזורקים לקופה גדולה, בודקים מה הבא בתור לקח מהקופה ומה הוא זרק לאחרונה. 3 שחור, או קלף שהוא עצמו זרק, הם הבטוחים.',
  brokePair: 'זוג טבעי ביד הוא הכרטיס לקופה. שומרים זוג, במיוחד כשהקופה גדלה.', ownFit: 'קלף שמתאים לסדרה שלכם על השולחן מורידים, לא זורקים.',
  wastedWild: 'ג׳וקרים שומרים לסגירת קנסטה. מקפיאים רק קופה גדולה.', couldOut: 'יש קנסטה ויד קטנה? יוצאים לפני שהם מתקרבים.',
  shouldTake: 'קופה עם הרבה קלפים שמתאימים לכם, או עם ג׳וקרים, לוקחים.', lateTake: 'כשהיריב עומד לצאת, לא מנפחים את היד בקופה.',
  missedCanasta: 'אפשר לסגור קנסטה עכשיו? סוגרים, במיוחד אדומה.', heldTooMuch: 'כשליריב נשארו מעט קלפים, מורידים כל מה שאפשר.' };
TIPS.liveRank = TIPS.knownPair; TIPS.safeThrow = TIPS.knownPair; TIPS.meldedPairAway = TIPS.brokePair; TIPS.junkTake = TIPS.lateTake; TIPS.simTake = TIPS.knownPair; TIPS.turnThrow = TIPS.knownPair;
const LESSON = { brokePair: 'pair', meldedPairAway: 'pair', knownPair: 'feed', liveRank: 'feed', simTake: 'feed', turnThrow: 'feed' };
function saidThisRound(code, round, set) {
  const k = `said:${code}:${round}`;
  if (set) { try { sessionStorage.setItem(k, JSON.stringify([...set])); } catch {} return set; }
  try { return new Set(JSON.parse(sessionStorage.getItem(k) || '[]')); } catch { return new Set(); }
}
// A rule of thumb the third time the same kind of mistake is shown to this player in this game.
function withTip(x, code) {
  if (x.verdict !== 'worse') return x;
  let n = {}; try { n = JSON.parse(sessionStorage.getItem('tips:' + code) || '{}'); } catch {}
  let tipK; const done = new Set();
  for (const { k } of x.why || []) { const l = LESSON[k] || k; if (done.has(l)) continue; done.add(l); n[l] = (n[l] || 0) + 1; if (n[l] === 3 && TIPS[k] && !tipK) tipK = k; }
  try { sessionStorage.setItem('tips:' + code, JSON.stringify(n)); } catch {}
  return tipK ? { ...x, tipK } : x;
}
const tipLine = x => (x.tipK && TIPS[x.tipK] ? `<div class="tip">📌 פעם שלישית במשחק. כלל אצבע: ${TIPS[x.tipK]}</div>` : '');
// The gain is the expected difference in this round's result; near the end of the game it is mostly about winning it.
const ptsText = x => (Math.max(...(st.game?.scores || [0])) >= 8000 ? 'משפר את הסיכוי לנצח במשחק' : x.gain >= 600 ? 'בהרבה נקודות' : `בערך ${Math.round(x.gain / 10) * 10} נקודות בסיבוב הזה`);
// Going out or playing on: always with the verdict and by how much, also when it is close.
// The moves of a way to go out, in words: "להוריד Q♠Q♣Q♦, להוסיף 4♦ לסדרת ה-4, ולזרוק Q♠".
function lineText(acts, seat) {
  const t = seat & 1, ms = st.game?.melds?.[t] || [], parts = [];
  for (const x of acts) if (x.type === 'meld') for (const op of x.ops) {
    const m = op.to != null ? ms.find(y => y.id === op.to) : null, cs = `<span dir="ltr" class="cs">${op.cards.map(small).join('')}</span>`;
    parts.push(op.to == null ? `להוריד ${cs}` : `להוסיף ${cs} ${m ? (m.type === 'seq' ? 'לרצף' : `לסדרת ${rkThe(m.rank)}`) : 'לסדרה שעל השולחן'}`);
  }
  const d = acts.at(-1); parts.push(`ולזרוק ${small(d.card)}`);
  return parts.join(', ');
}
const CLOSE = c => (c?.seq ? 'קנסטה עולה (1,500)' : c?.clean ? 'קנסטה אדומה (500)' : c?.dirty ? 'קנסטה שחורה (300)' : '');
// Going out or playing on: always with the verdict and by how much, also when it is close.
// Near 10,000 the chance of ending the game in this round says more than points.
function outText(x) {
  const w = x.why?.find(y => y.k === 'outCall') || {}, bo = x.why?.find(y => y.k === 'betterOut');
  const facts = [w.oppCan ? '' : 'להם עוד לא הייתה קנסטה', w.opp ? `ביד שלהם ${w.opp} קלפים` : '', w.mate > 1 ? `לשותף ${w.mate}` : w.mate === 1 ? 'לשותף קלף אחד' : ''].filter(Boolean).join(', ');
  const tail = facts ? ` (${facts})` : '';
  const boText = bo ? `${bo.went ? 'היה אפשר לצאת טוב יותר' : 'הדרך הטובה לצאת'}: ${lineText(bo.acts, x.seat)}.${CLOSE(bo.closes) ? ` ככה נסגרת גם ${CLOSE(bo.closes)}` : ''}${bo.went ? `${CLOSE(bo.closes) ? ', ' : ' זה שווה '}${pts(bo.pts)} נקודות יותר.` : '.'}${bo.went && bo.winAlt >= 50 && bo.winMine < 50 ? ' <b>וזה היה מסיים את המשחק בניצחון כבר עכשיו!</b>' : ''}` : '';
  if (x.how) return `נכון היה לצאת, אבל ${boText}`; // went out rightly, in a weaker way
  const winTalk = w.winGo != null && Math.abs(w.winGo - w.winStay) >= 10;
  const close = x.gain < 30 || x.gain < 2 * x.se, n = Math.round(x.gain / 10) * 10;
  const better = x.went === (x.verdict === 'best') ? 'לצאת' : 'להמשיך';
  const amount = winTalk ? `הסיכוי לסגור את המשחק כבר בסיבוב הזה: ${w.winGo}% כשיוצאים, ${w.winStay}% כשממשיכים.` : '';
  const head = winTalk ? (x.went ? (x.verdict === 'best' ? 'טוב שיצאת.' : 'לדעתי לא היה כדאי לצאת עדיין.') : (x.verdict === 'best' ? 'טוב שלא יצאת.' : 'היה כדאי לצאת.')) + ' ' + amount
    : close ? `${x.went ? 'יצאת' : 'נשארת'}, וזה כמעט אותו דבר: לדעתי ${better} היה טוב יותר רק בערך ${n} נקודות, בתוך טעות ההדמיות.`
    : x.went ? (x.verdict === 'best' ? `טוב שיצאת: זה היה עדיף על להמשיך בערך ${n} נקודות.` : `לדעתי לא היה כדאי לצאת עדיין: להמשיך היה שווה בערך ${n} נקודות יותר.`)
    : (x.verdict === 'best' ? `טוב שלא יצאת: להמשיך היה עדיף בערך ${n} נקודות.` : `היה כדאי לצאת: בערך ${n} נקודות יותר מלהמשיך.`);
  return `${head}${tail}${bo ? ' ' + (bo.went ? 'וגם אם כבר יוצאים: ' + boText.replace('היה אפשר לצאת טוב יותר: ', '') : boText) : ''}`;
}
function outLine() { // shown with the round's score: the coach's call on my last chance to go out
  if (st.seat < 0 || coachLvl === 'off') return '';
  const x = (st.coach || []).filter(x => x.kind === 'out' && x.seat === st.seat && worth(x, coachLvl)).sort((a, b) => a.turn - b.turn).at(-1);
  if (x) return `<div class="km${x.verdict === 'best' ? ' good' : ''}"><b>🚪 המאמן על היציאה</b><p class="why">${outText(x)}</p></div>`;
  return coachLvl === 'chatty' && st.game.result.out === st.seat ? '<div style="font-size:12px;opacity:.7">המאמן עוד בודק אם היה כדאי לצאת…</div>' : '';
}
function coachText(x) {
  if (x.kind === 'out') return outText(x);
  if (x.kind === 'turn') return `בתור הזה: ${(x.why || []).map(w => whyText(w, x)).join(' ')}${x.after && x.why?.some(w => w.k === 'turnThrow') ? ` ואכן, אחרי שזרקת ${small(x.why.find(w => w.k === 'turnThrow').card)}, ${esc(N(x.after.who))} לקח את הקופה (${x.after.n} קלפים).` : ''} (${ptsText(x)})${tipLine(x)}`;
  const pts = ptsText(x);
  const fed = x.after && x.kind === 'discard' && x.verdict === 'worse' ? `ואכן, אחרי שזרקת ${small(x.mine.a.card)}, ${esc(N(x.after.who))} לקח את הקופה (${x.after.n} קלפים).` : '';
  const why = [...(x.why || []).map(w => whyText(w, x)), fed].filter(Boolean).join(' ');
  if (x.verdict === 'best') return `מהלך טוב (${pts} יותר מ${moveName(x.best.a)}). ${why}${tipLine(x)}`;
  return `${moveName(x.best.a)} היה עדיף על ${moveName(x.mine.a)} (${pts}). ${why}${tipLine(x)}`;
}
// The table at a key moment: hand (thrown card in red, the better one in green), both sides' melds, the pile.
function board(sn) {
  if (!sn) return '';
  const chip = m => `<span class="kc ${m.n >= 7 ? (m.t === 'seq' ? 'rise' : m.w ? 'dirty' : 'clean') : ''}">${m.t === 'seq' ? `${rn(m.lo)}–${rn(m.hi)}${SYM[m.s]}` : rn(m.r)}${m.t === 'seq' ? '' : `×${m.n}`}${m.w ? `<i>(${m.w} ג׳)</i>` : ''}</span>`;
  const hand = sorted(sn.hand).map(c => `<span class="${c === sn.thrown ? 'kt' : c === sn.better ? 'kg' : ''}">${small(c)}</span>`).join('');
  return `<div class="kb"><div><b>אתם:</b> ${sn.us.map(chip).join('') || '—'}</div><div><b>הם:</b> ${sn.them.map(chip).join('') || '—'}</div>
    <div><b>קופה:</b> ${sn.top >= 0 ? small(sn.top) : '—'} (${sn.pile} קלפים)</div><div class="kh" dir="ltr">${hand}</div></div>`;
}
const when = x => (x.pile != null ? `כשבקופה היו ${x.pile} קלפים` : `תור ${x.turn}`);
function showCoach() { // end of round: the key mistake and the best move per player, then the other clear notes
  const list = (st.coach || []).filter(x => worth(x, coachLvl)), people = [...new Set(list.map(x => x.seat))];
  const part = s => {
    const one = xs => xs.filter((x, i) => xs.findIndex(y => y.turn === x.turn) === i); // the throw and the whole turn can both speak of one turn: keep the bigger
    const outs = list.filter(x => x.seat === s && x.kind === 'out').sort((a, b) => a.turn - b.turn);
    const mine = list.filter(x => x.seat === s && x.kind !== 'out'), bad = one(mine.filter(x => x.verdict === 'worse').sort((a, b) => b.gain - a.gain)), good = mine.filter(x => x.verdict === 'best').sort((a, b) => b.gain - a.gain);
    const key = bad[0], win = good[0], rest = bad.slice(1, 3);
    return `<h3 style="margin:10px 0 4px">${esc(N(s))}</h3>
      ${outs.length ? `<div class="km"><b>🚪 יציאה</b>${outs.map(x => `<p class="why"><i>תור ${x.turn}:</i> ${outText(x)}</p>`).join('')}</div>` : ''}
      ${key ? `<div class="km"><b>💡 רגע המפתח</b> <i>(${when(key)})</i><p class="why">${coachText(key)}</p>${board(key.snap)}${key.snap?.usFull ? `<button class="ghost kbtn" data-kb="${key.id}">לראות את הלוח ברגע הזה</button>` : ''}</div>` : ''}
      ${win ? `<div class="km good"><b>👍 ההצלחה הגדולה</b> <i>(${when(win)})</i><p class="why">${coachText(win)}</p>${board(win.snap)}${win.snap?.usFull ? `<button class="ghost kbtn" data-kb="${win.id}">לראות את הלוח ברגע הזה</button>` : ''}</div>` : ''}
      ${rest.map(x => `<p class="why">💡 <i>${when(x)}:</i> ${coachText(x)}</p>`).join('')}`;
  };
  const g = st.game, t = st.seat < 0 ? 0 : st.seat & 1, res = g.result, they = res && res.out >= 0 && (res.out & 1) !== t;
  const left = they ? [t, t + 2].filter(i => res.hands[i].length).map(i => `${esc(N(i))}: ${res.hands[i].length} קלפים (${E.sumVal(res.hands[i])} נקודות)${res.hands[i].some(isWild) ? ', כולל ג׳וקר' : ''}`) : [];
  const handNote = they && res.teams[t].hand >= 100 ? `<div class="km"><b>📋 הסיבוב</b><p class="why">הם יצאו כשנשארו לכם ביד ${left.join('; ')}. כל זה נספר במינוס${res.teams[t].canasta ? '' : ', וגם מה שעל השולחן, כי עוד לא הייתה לכם קנסטה'}. כשליריב נשארים מעט קלפים, מורידים כל מה שאפשר ומשתמשים בג׳וקרים לסגירת קנסטה.</p></div>` : '';
  modal.innerHTML = `<div class="box"><h2>המאמן</h2>${handNote}<div style="font-size:13px">רק החלטות עם הבדל ברור וסיבה שאפשר ללמוד ממנה. ההשוואה מבוססת על מאות הדמיות של המשך הסיבוב, עם מה שהשחקן ראה באותו רגע.</div>${people.map(part).join('') || (handNote ? '' : '<p>לא היו החלטות עם הבדל ברור.</p>')}<div class="btns"><button id="x">חזרה</button></div></div>`;
  $('#x').onclick = () => { seenEnd = null; modal.innerHTML = ''; endModal(); };
  modal.querySelectorAll('[data-kb]').forEach(b => (b.onclick = () => showMoment(list.find(x => x.id === +b.dataset.kb))));
}
// The whole table as it was at that decision: both sides' melds, the pile, and the hand (thrown card red, better one green).
function showMoment(x) {
  const sn = x?.snap; if (!sn?.usFull) return;
  const t = sn.seat & 1, zone = (ms, who, cls, r3) => `<div class="zone" style="background:#14532d;color:#fff"><h4><span class="r3">${red3(r3)}</span><span class="${cls}">${who}</span></h4><div class="melds">${ms.map(m => meldHtml(m, 9)).join('') || '<span class="empty">—</span>'}</div></div>`;
  const hand = sorted(sn.hand).map(c => `<span class="mh ${c === sn.thrown ? 'kt' : c === sn.better ? 'kg' : ''}">${mc(c)}</span>`).join('');
  modal.innerHTML = `<div class="box"><h2>הלוח בתור ${x.turn}</h2><p class="why" style="margin-top:0">${coachText(x)}</p>
    ${zone(sn.themFull, 'הם', 'them-c', sn.red3?.[1] || 0)}
    <div style="display:flex;gap:10px;align-items:center;justify-content:center;margin:6px 0;direction:ltr">${sn.top >= 0 ? mc(sn.top) : ''}<span style="direction:rtl">קופה: ${sn.pile} קלפים</span></div>
    ${zone(sn.usFull, 'אנחנו', 'us-c', sn.red3?.[0] || 0)}
    <div style="margin-top:6px"><b>היד של ${esc(N(x.seat))}:</b></div><div class="mhand" dir="ltr">${hand}</div>
    <div style="font-size:12px;opacity:.75">באדום: הקלף שנזרק. בירוק: מה שהיה עדיף.</div>
    <div class="btns"><button id="bk">חזרה לסיכום</button></div></div>`;
  modal.querySelector('.box').style.setProperty('--o', '12px');
  $('#bk').onclick = showCoach;
}
function showRules() {
  modal.innerHTML = `<div class="box"><h2>חוקי הבית</h2><ul>
  <li>שתי חפיסות ו-2 ג׳וקרים (106 קלפים). כל שחקן מקבל 14 קלפים, והפותח 15 (ולא לוקח קלף בתור הראשון).</li>
  <li><b>ג׳וקרים:</b> ג׳וקר 50, קלף 2 ואס שווים 20. K עד 8 שווים 10, 7 עד 4 שווים 5.</li>
  <li><b>סדרה:</b> 3 קלפים ומעלה מאותו ערך. תמיד פחות ג׳וקרים מקלפים רגילים. 3 לא נכנס לשום סדרה.</li>
  <li><b>רצף עולה:</b> 3 קלפים ומעלה ברצף מאותה צורה, מ-4 עד A, בלי ג׳וקרים. אי אפשר לחבר שני רצפים. קנסטה עולה היא בדיוק 7 קלפים, ואי אפשר להוסיף לה.</li>
  <li><b>קנסטה</b> = 7 ומעלה: אדומה (בלי ג׳וקרים) 500, שחורה (עם ג׳וקרים) 300, עולה 1,500.</li>
  <li><b>הורדה ראשונה:</b> 50 (עד 1,495, גם במינוס), 90 (עד 2,995), 120 (עד 4,995), 150 (מ-5,000). קנסטה עולה שלמה מותרת תמיד.</li>
  <li><b>לקיחת קופה:</b> שני קלפים תואמים מהיד. כל ג׳וקר בקופה מוסיף עוד קלף תואם. 3 שחור או ג׳וקר בראש חוסמים. לרצף: רק אם הקלף משלים מהיד קנסטה עולה.</li>
  <li><b>יציאה:</b> צריך קנסטה וחייבים לזרוק קלף אחרון. 300 נקודות.</li>
  <li><b>בלי קנסטה:</b> השולחן, היד וה-3 האדומים במינוס.</li>
  <li><b>הצצה והיסטוריה:</b> אפשר לכבות בתפריט, ואז רואים רק את הקלף העליון ואת המהלך האחרון.</li>
  <li><b>המחשב:</b> רואה רק מה שכל שחקן רואה. עד "קשה" הוא זוכר כמו שחקן טוב מאוד: בעיקר קלפים שחשובים לו, ושוכח עם הזמן. ב"קשה מדי" הוא זוכר כל קלף שנראה.</li>
  <li><b>3 אדום:</b> 100 (ארבעה: 800). נגמרה החפיסה: מערבבים את הקופה. מנצחים ב-10,000.</li></ul>
  <b>איך משחקים כאן:</b> מקישים על קלפים כדי לבחור, ואז על הכפתור. אפשר להכין סדרות בכל רגע, גם כשזה לא התור שלך, ולראות כמה חסר. בהורדה הראשונה מכינים כמה סדרות ואז "לרדת". לרדת עם הקופה: לוחצים על הקופה, מוסיפים סדרות מהיד עד למינימום, ואז "לקחת ולרדת". סימן הפח הוא זריקה, והשולחן הוא הורדה. כפתור הסיכה מסמן קלפים בצבע, ורק לך זה נראה.<div class="btns"><button id="x">סגירה</button></div></div>`;
  close('#x');
}
document.addEventListener('fullscreenchange', () => st?.game && render());
// Tablets and big screens: scale the whole phone layout up to fill the screen (a little tighter in landscape; the table scrolls).
let Z = 1;
function setZoom() { Z = Math.max(1, Math.min(2.6, Math.min(innerWidth / 400, innerHeight / (innerWidth > innerHeight * 1.2 ? 640 : 760)))); Z = Math.round(Z * 20) / 20; document.documentElement.style.setProperty('--z', Z); }
setZoom();
addEventListener('resize', () => { setZoom(); if (st?.game) render(); });
connect(); render();
window.__st = () => st; window.__ui = () => ({ busy, staged, marks, sounds: soundLog, note: coachNote && { id: coachNote.id, kind: coachNote.kind, shown: coachNote.shown } });
