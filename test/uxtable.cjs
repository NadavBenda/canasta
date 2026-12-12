// A table with wilds in the pile and in melds, for a look at the pile and the melds. Usage: node uxtable.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8493, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2, JK = 104;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/uxt-');
  const g = E.newGame(0); g.turn = 0; g.phase = 'play'; g.red3 = [[], []]; g.known = [[], [], [], []]; g.justDrawn = [];
  const melds = [[{ id: 900, type: 'set', rank: 13, cards: [id(13, 0), JK, id(13, 1), id(2, 0), id(13, 2)] }, { id: 901, type: 'set', rank: 9, cards: [id(9, 0), id(9, 1), id(2, 1), id(9, 2)] }], [{ id: 902, type: 'set', rank: 5, cards: [id(5, 0), id(5, 1), id(5, 2), id(2, 2, 1)] }]];
  const hand = [id(4, 0), id(6, 1), id(7, 2), id(8, 3), id(10, 0), id(11, 1), id(12, 2), id(14, 3)], pile = [id(6, 0), id(2, 3), id(8, 1), JK + 1, id(10, 2), id(7, 1)];
  const used = new Set([...hand, ...pile, ...melds.flat().flatMap(m => m.cards)]), rest = [...Array(E.DECK).keys()].filter(c => !used.has(c) && !E.isRed3(c));
  g.hands = [hand, rest.splice(0, 11), rest.splice(0, 11), rest.splice(0, 11)]; g.stock = rest; g.pile = pile; g.melds = melds;
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({ aaaaa: { code: 'aaaaa', seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: g, last: Date.now(), level: 'medium' } }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '60000', COACH: '0' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await c.addInitScript(() => localStorage.setItem('pid', 'tester')); const p = await c.newPage();
  await p.goto('http://127.0.0.1:' + PORT + '/g/aaaaa'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(800);
  await p.screenshot({ path: OUT + '/7-table-wilds.png' });
  await p.click(`[data-c="${id(4, 0)}"]`, { position: { x: 6, y: 8 } }); await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/8-throw-ready.png' });
  await b.close(); srv.kill(); process.exit(0);
})();
