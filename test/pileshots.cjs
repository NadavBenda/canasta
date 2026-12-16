// Screenshots: the pile with jokers in different states, the "thinking" row, and the round history.
// Usage: node pileshots.cjs OUTDIR [rooms.json with a real log to show]
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8491, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2, J1 = 104, J2 = 105;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/cpile-');
  let realLog = null, realSeats = null;
  if (process.argv[3]) { const r = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')); const k = Object.keys(r).sort((a, b) => (r[b].game?.log.filter(e => e.t === 'undo').length || 0) - (r[a].game?.log.filter(e => e.t === 'undo').length || 0) || (r[b].game?.log.length || 0) - (r[a].game?.log.length || 0))[0]; realLog = r[k].game.log; realSeats = r[k].seats; }
  const piles = {
    p0: [], p1: [J1], p2: [J1, J2], p3: [id(5, 0), id(9, 1), id(11, 2), id(6, 3), id(13, 0), J1], p4: [id(5, 0), id(9, 1), id(11, 2), id(6, 3), id(13, 0), J1, J2],
    p5: [id(5, 0), id(9, 1), id(11, 2), J1, id(7, 2), id(10, 1)], p6: [J1, J2, id(7, 2), id(10, 1)], p7: [id(5, 0), id(9, 1), J1, id(2, 3), id(8, 0), id(12, 1), id(4, 2)],
    p8: [J1, id(8, 0)], p9: [id(2, 1)], hot: null,
  };
  const make = (code, pile) => {
    const g = E.newGame(0); g.turn = 1; g.phase = 'draw'; g.red3 = [[], []]; g.known = [[], [], [], []]; g.justDrawn = [];
    const used = new Set(pile), rest = [...Array(E.DECK).keys()].filter(c => !used.has(c) && !E.isRed3(c));
    for (const k of [0, 1, 2, 3]) g.hands[k] = rest.splice(0, 11); g.stock = rest.slice(0, 55); g.pile = pile.slice();
    if (realLog && code === 'p3') g.log = realLog;
    return { code, seats: realSeats && code === 'p3' ? realSeats.map((s, i) => (i ? { ...s, pid: undefined, bot: true } : { pid: 'tester', name: s.name || 'נדב' })) : [{ pid: 'tester', name: 'נדב' }, { bot: true, name: 'זיגי' }, {}, { bot: true, name: 'ג׳וקי' }], game: g, last: Date.now(), level: 'easy' };
  };
  const rooms = {}; for (const [k, p] of Object.entries(piles)) if (p) rooms[k] = make(k, p);
  // undo check: a meld taken back must vanish from the history
  rooms.undo1 = make('undo1', [id(5, 0)]); rooms.undo1.game.log.push({ t: 'start', seat: 0, n: 1 }, { t: 'discard', seat: 0, card: id(6, 0), n: 2 }, { t: 'draw', seat: 1, n: 3 }, { t: 'meld', seat: 1, cards: [id(9, 0), id(9, 1), id(9, 2)], n: 4 }, { t: 'undo', seat: 1, n: 5 }, { t: 'discard', seat: 1, card: id(5, 0), n: 6 });
  rooms.hot = make('hot', [id(5, 0), id(7, 0), id(8, 0)]); { const g = rooms.hot.game; g.turn = 0; const h = g.hands[0], o = [id(8, 1), id(8, 2)]; for (const k of [1, 2, 3]) g.hands[k] = g.hands[k].filter(c => !o.includes(c)); g.stock = g.stock.filter(c => !o.includes(c)); g.hands[0] = [...h.filter(c => !o.includes(c)).slice(0, 9), ...o]; }
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify(rooms));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '600000', SAME: '600000', COACH: '0' }, stdio: ['ignore', 'inherit', 'inherit'] });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await c.addInitScript(() => { localStorage.setItem('pid', 'tester'); localStorage.setItem('coachLvl', 'off'); });
  const p = await c.newPage(); p.on('pageerror', e => { fail++; console.log('pageerror', e.message); });
  try {
    for (const k of Object.keys(piles)) {
      await p.goto('http://127.0.0.1:' + PORT + '/g/' + k); await p.waitForSelector('.hand .card'); await p.waitForTimeout(400);
      const box = await p.$eval('.mid', e => { const r = e.getBoundingClientRect(); return { x: 0, y: r.y - 4, width: 390, height: r.height + 8 }; });
      await p.screenshot({ path: `${OUT}/${k}.png`, clip: box });
      await p.evaluate(() => { document.querySelector('#pile').classList.add('hot'); document.querySelector('#stock').classList.add('hot'); }); await p.screenshot({ path: `${OUT}/${k}-frame.png`, clip: box });
    }
    await p.goto('http://127.0.0.1:' + PORT + '/g/p0'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(400);
    console.log('status height', await p.$eval('.status', e => e.getBoundingClientRect().height));
    await p.screenshot({ path: `${OUT}/full.png` });
    const gap = await p.evaluate(() => { const s = document.querySelector('#stock').getBoundingClientRect(), q = document.querySelector('#pile').getBoundingClientRect(); return q.left - s.right; });
    console.log('gap stock-pile', gap);
    await p.goto('http://127.0.0.1:' + PORT + '/g/undo1'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(400);
    const t = await p.$eval('.mid .log', e => e.innerText); ok(!t.includes('החזיר') && (await p.$$('.mid .log .card, .mid .log img, .mid .log canvas')).length <= 2, 'undone meld hidden in the short history: ' + JSON.stringify(t));
    await p.click('#logx'); await p.waitForTimeout(600); await p.screenshot({ path: `${OUT}/undo-history.png` });
    ok(!(await p.$eval('.box', e => e.innerText)).includes('החזיר'), 'undone meld hidden in the full history');
    if (realLog) {
      await p.goto('http://127.0.0.1:' + PORT + '/g/p3'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(400);
      await p.screenshot({ path: `${OUT}/history-short.png` });
      await p.click('#logx'); await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/history-full.png` });
    }
  } catch (e) { fail++; console.log('FAIL', e.message.slice(0, 300)); }
  await b.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
