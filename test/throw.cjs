// Ways to throw (tap the pile, double tap, drag to the pile, the button) and taking back a meld before the throw.
// Usage: node throw.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8487, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/cthrow-');
  const opened = [{ id: 900, type: 'set', rank: 14, cards: [id(14, 0), id(14, 1), id(14, 2)] }];
  const make = (code, phase) => {
    const g = E.newGame(0); g.turn = 0; g.phase = phase; g.red3 = [[], []]; g.known = [[], [], [], []]; g.justDrawn = [];
    const hand = [id(13, 0), id(13, 1), id(13, 2), id(5, 0), id(6, 1), id(9, 2), id(10, 3), id(4, 0)];
    g.hands[0] = hand; g.melds = [opened.map(m => ({ ...m, cards: m.cards.slice() })), []]; g.pile = [id(7, 0)];
    const used = new Set([...hand, ...opened[0].cards, ...g.pile]), rest = [...Array(E.DECK).keys()].filter(c => !used.has(c) && !E.isRed3(c));
    for (const k of [1, 2, 3]) g.hands[k] = rest.splice(0, 11); g.stock = rest;
    return { code, seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: g, last: Date.now(), level: 'easy' };
  };
  const rooms = {}; for (const c of ['aaaaa', 'bbbbb', 'ccccc', 'ddddd']) rooms[c] = make(c, 'play'); rooms.eeeee = make('eeeee', 'draw');
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify(rooms));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '4000', SAME: '4000', COACH: '0' }, stdio: ['ignore', 'inherit', 'inherit'] });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const errs = []; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  const page = async (code, mode) => {
    const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await c.addInitScript(m => { localStorage.setItem('pid', 'tester'); localStorage.setItem('coachLvl', 'off'); if (m) localStorage.setItem('throwMode', m); }, mode);
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('http://127.0.0.1:' + PORT + '/g/' + code); await p.waitForSelector('.hand .card'); await p.waitForTimeout(500); return p;
  };
  const thrown = p => p.evaluate(() => window.__st().game.log.filter(e => e.t === 'discard' && e.seat === 0).map(e => e.card));
  const card = id(9, 2), at = (p, c) => p.$(`[data-c="${c}"]`);
  try {
    let p = await page('aaaaa'); // default: select, then tap the pile
    ok(!(await p.$('#bDisc')), 'no throw button by default');
    await p.click(`[data-c="${card}"]`, { position: { x: 6, y: 8 } }); await p.waitForTimeout(150);
    ok(await p.$('#pile.hot'), 'with one card chosen the pile lights up');
    await p.screenshot({ path: OUT + '/throw-pile.png' });
    await p.click('#pile'); await p.waitForTimeout(700); ok((await thrown(p)).includes(card), 'tap on the pile throws it');

    p = await page('bbbbb', 'double');
    await p.dblclick(`[data-c="${card}"]`, { position: { x: 6, y: 8 } }); await p.waitForTimeout(700); ok((await thrown(p)).includes(card), 'double tap throws');

    p = await page('ccccc', 'drag');
    const r = await (await at(p, card)).boundingBox(), q = await (await p.$('#pile')).boundingBox();
    await p.mouse.move(r.x + 8, r.y + 12); await p.mouse.down(); await p.mouse.move(r.x + 30, r.y - 20, { steps: 4 });
    await p.mouse.move(q.x + q.width / 2, q.y + q.height / 2, { steps: 12 }); await p.screenshot({ path: OUT + '/throw-drag.png' }); await p.mouse.up(); await p.waitForTimeout(700);
    ok((await thrown(p)).includes(card), 'dragging onto the pile throws');

    p = await page('ddddd', 'button');
    await p.click(`[data-c="${card}"]`, { position: { x: 6, y: 8 } }); await p.waitForTimeout(150); ok(!!(await p.$('#bDisc')), 'the button option still works'); await p.click('#bDisc'); await p.waitForTimeout(700);
    ok((await thrown(p)).includes(card), 'button throws');

    // take back a meld
    p = await page('eeeee'); await p.click('#bDraw'); await p.waitForTimeout(900);
    for (const c of [id(13, 0), id(13, 1), id(13, 2)]) await p.click(`[data-c="${c}"]`, { position: { x: 6, y: 8 } });
    await p.click('#bMeld'); await p.waitForTimeout(900);
    const melds1 = await p.evaluate(() => window.__st().game.melds[0].length); ok(melds1 === 2, 'laid down three kings');
    ok(!!(await p.$('#bUndo')), 'an undo button shows up'); await p.screenshot({ path: OUT + '/undo.png' });
    await p.click('#bUndo'); await p.waitForTimeout(900);
    const st = await p.evaluate(() => ({ m: window.__st().game.melds[0].length, h: window.__st().game.hand, phase: window.__st().game.phase }));
    ok(st.m === 1 && [id(13, 0), id(13, 1), id(13, 2)].every(c => st.h.includes(c)) && st.phase === 'play', 'undo: the kings are back in hand, still my turn');
    ok(!(await p.$('#bUndo')), 'nothing left to undo');
    await p.click(`[data-c="${card}"]`, { position: { x: 6, y: 8 } }); await p.click('#pile'); await p.waitForTimeout(700); ok((await thrown(p)).includes(card), 'and the turn goes on as usual');
    // the round still replays from its record with the undo in it
    const g = JSON.parse(fs.readFileSync(path.join(DATA, 'rooms.json'), 'utf8')).eeeee?.game;
    ok(!g || g.log.some(e => e.t === 'undo'), 'the undo is in the log');
    ok(!errs.length, 'no page errors ' + errs.join(' | '));
  } catch (e) { console.log('FAIL', e.message); fail++; }
  await b.close(); srv.kill(); console.log(fail ? fail + ' failed' : 'all ok'); process.exit(fail ? 1 : 0);
})();
