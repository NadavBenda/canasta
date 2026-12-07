// Forced dark mode (like Samsung Internet): server on PORT with DATA prepared by this script. Usage: node dark.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8478, id = (r, s, d = 0) => (r === 0 ? 104 + s : d * 52 + s * 13 + r - 2);
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/cdark-'), g = E.newGame(0);
  const hand = [id(6, 0), id(6, 1), id(13, 0), id(13, 2), id(0, 2), id(2, 0), id(9, 0)], pile = [id(5, 0), id(6, 0, 1)];
  const melds = [[{ id: 1, type: 'set', rank: 12, cards: [id(12, 0), id(12, 1), id(12, 2), id(12, 3), id(12, 0, 1), id(12, 1, 1), id(12, 2, 1)] },
    { id: 2, type: 'set', rank: 14, cards: [id(14, 0), id(14, 1), id(14, 2), id(14, 3), id(14, 0, 1), id(0, 0), id(2, 1)] },
    { id: 3, type: 'seq', suit: 1, cards: [5, 6, 7, 8, 9, 10, 11].map(r => id(r, 1, 1)) }], [{ id: 4, type: 'set', rank: 8, cards: [id(8, 3), id(8, 1), id(0, 1)] }]];
  Object.assign(g, { turn: 0, phase: 'draw', turns: 5, pile, melds, red3: [[id(3, 1)], [id(3, 2)]], known: [[], [], [], []], justDrawn: [] });
  const used = new Set([...hand, ...pile, ...melds.flat().flatMap(m => m.cards)]), rest = [...Array(108).keys()].filter(c => !used.has(c) && !E.isRed3(c));
  g.hands = [hand, rest.splice(0, 8), rest.splice(0, 8), rest.splice(0, 8)]; g.stock = rest;
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({ aaaaa: { code: 'aaaaa', seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: g, last: Date.now() } }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 1200));
  try {
    for (const meta of [true, false]) { // with our hint, and as if the browser ignored it
      const b = await chromium.launch({ args: ['--force-dark-mode', '--enable-features=WebContentsForceDark', '--blink-settings=forceDarkModeEnabled=true'] });
      const c = await b.newContext({ viewport: { width: 390, height: 690 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
      await c.addInitScript(() => localStorage.setItem('pid', 'tester'));
      const p = await c.newPage();
      if (!meta) await p.addInitScript(() => new MutationObserver(() => document.querySelector('meta[name="color-scheme"]')?.remove()).observe(document, { childList: true, subtree: true }));
      await p.goto('http://127.0.0.1:' + PORT + '/g/aaaaa'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(800);
      await p.screenshot({ path: OUT + (meta ? '/hint.png' : '/ignored.png') });
      await p.click('[data-info]'); await p.waitForTimeout(200); await p.screenshot({ path: OUT + (meta ? '/hint-box.png' : '/ignored-box.png') });
      await b.close();
    }
  } finally { srv.kill(); }
  process.exit(0);
})();
