// Switching off peek + history; tapping a folded canasta shows its cards. Usage: node helpers.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8482, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/chelp-'), g = E.newGame(0);
  const can = [0, 1, 2, 3].flatMap(s => [id(12, s), id(12, s, 1)]).slice(0, 7);
  g.melds[0] = [{ id: 900, type: 'set', rank: 12, cards: can }]; g.turn = 2; g.phase = 'draw'; g.pile = [id(5, 0), id(9, 1)];
  const used = new Set([...can, ...g.pile]); g.hands = g.hands.map(h => h.filter(c => !used.has(c))); g.stock = g.stock.filter(c => !used.has(c));
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({ aaaaa: { code: 'aaaaa', seats: [{ pid: 'tester', name: 'דורית' }, {}, {}, {}], game: g, last: Date.now(), level: 'medium' } }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '60000' }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  try {
    const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await c.addInitScript(() => localStorage.setItem('pid', 'tester'));
    const p = await c.newPage(); await p.goto('http://127.0.0.1:' + PORT + '/g/aaaaa'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(400);
    await p.click('[data-m="900"]'); await p.waitForTimeout(150); ok((await p.$$('.box .mc')).length === 7, 'tapping a folded canasta shows its 7 cards'); await p.click('#x');
    ok(await p.$('#peek') && await p.$('#logx'), 'helpers on by default');
    await p.click('#menu'); await p.selectOption('#hlp', 'off'); await p.waitForTimeout(400); await p.click('#x'); await p.waitForTimeout(200);
    ok(!(await p.$('#peek')) && !(await p.$('#logx')) && (await p.$$('.log > div')).length <= 1, 'helpers off: no peek, no history, only the last move');
    await p.screenshot({ path: OUT + '/helpers-off.png' });
    await p.reload(); await p.waitForSelector('.hand .card'); await p.waitForTimeout(300); ok(!(await p.$('#peek')), 'the choice is kept by the table');
  } catch (e) { fail++; console.log('FAIL', e.message.slice(0, 300)); }
  await b.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
