// The menu and the board at the end of a round. Usage: node uxmenu.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8494, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/uxm-');
  const mk = end => { const g = E.newGame(0); g.turn = 0; g.phase = 'draw'; g.red3 = [[], []]; g.known = [[], [], [], []]; g.justDrawn = [];
    const melds = [[{ id: 900, type: 'set', rank: 13, cards: [id(13, 0), id(13, 1), id(13, 2)] }], [{ id: 902, type: 'set', rank: 5, cards: [id(5, 0), id(5, 1), id(5, 2)] }]];
    const hand = [id(4, 0), id(6, 1), id(7, 2), id(8, 3), id(10, 0), id(11, 1), id(12, 2), id(14, 3)];
    const used = new Set([...hand, ...melds.flat().flatMap(m => m.cards)]), rest = [...Array(E.DECK).keys()].filter(c => !used.has(c) && !E.isRed3(c));
    g.hands = [hand, rest.splice(0, 9), rest.splice(0, 5), rest.splice(0, 7)]; g.melds = melds; g.history = [{ out: 1, pts: [730, 1515], scores: [730, 1515] }];
    if (end) { g.stock = []; g.pile = []; E.act(g, 0, { type: 'draw' }); } else { g.stock = rest; g.pile = [rest.pop()]; }
    return g; };
  const room = (code, g) => ({ code, seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: g, last: Date.now(), level: 'hard' });
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({ aaaaa: room('aaaaa', mk(false)), bbbbb: room('bbbbb', mk(true)) }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '60000', COACH: '0' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await c.addInitScript(() => { localStorage.setItem('pid', 'tester'); localStorage.setItem('tut', '1'); }); const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:' + PORT + '/g/aaaaa'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(500);
  await p.click('#menu'); await p.waitForTimeout(300); await p.click('[data-opt="vib"]'); await p.waitForTimeout(200); await p.screenshot({ path: OUT + '/menu.png' });
  await p.click('#x'); await p.waitForTimeout(200); const closed = !(await p.$('.box.menu'));
  await p.goto('http://127.0.0.1:' + PORT + '/g/bbbbb'); await p.waitForTimeout(1200); await p.screenshot({ path: OUT + '/end-modal.png' });
  await p.click('#rv'); await p.waitForTimeout(500); await p.screenshot({ path: OUT + '/end-board.png' });
  const hand = await p.$$eval('.hand .card', e => e.length), rev = await p.$$eval('.reveal > div', e => e.length);
  console.log(JSON.stringify({ closed, hand, rev, errs }));
  await b.close(); srv.kill(); process.exit(0);
})();
