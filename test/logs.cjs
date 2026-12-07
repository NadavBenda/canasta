// A long round: the history shows every move (not only the last few dozen), table points include red threes,
// and a rising canasta looks different from a meld you may add to. Usage: node logs.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8480;
(async () => {
  const E = await import('../public/engine.js'), { decide } = await import('../bot.js'), DATA = fs.mkdtempSync('/tmp/clogs-');
  let g;
  for (let tries = 0; ; tries++) { // a bot round that is long enough and leaves seat 0 on turn
    g = E.newGame(0);
    while ((g.phase === 'draw' || g.phase === 'play') && !(g.turns > 45 && g.turn === 0 && g.phase === 'draw')) E.act(g, g.turn, decide(E.view(g, g.turn)));
    if (g.phase === 'draw' && g.melds[0].length) break;
  }
  const id = (r, s, d = 0) => d * 52 + s * 13 + r - 2;
  const used = new Set([...g.hands.flat(), ...g.melds.flat().flatMap(m => m.cards), ...g.pile, ...g.red3.flat()]);
  const run = [4, 5, 6, 7, 8, 9, 10].map(r => id(r, 3, 1)).filter(c => !used.has(c));
  if (run.length === 7) { g.melds[0].push({ id: 999, type: 'seq', suit: 3, cards: run }); g.stock = g.stock.filter(c => !run.includes(c)); }
  const want = g.log.filter(e => e.t !== 'draw' && e.t !== 'start').length;
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({ aaaaa: { code: 'aaaaa', seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: g, last: Date.now(), level: 'medium' } }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  try {
    const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await c.addInitScript(() => localStorage.setItem('pid', 'tester'));
    const p = await c.newPage(); await p.goto('http://127.0.0.1:' + PORT + '/g/aaaaa'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(500);
    const r3 = g.red3[0].length, expect = g.melds[0].reduce((s, m) => s + E.sumVal(m.cards) + E.meldBonus(m), 0) + (r3 === 4 ? 800 : r3 * 100);
    const shown = await p.$eval('[data-zone="0"] .pts', e => e.textContent);
    ok(shown.replace(/[^\d]/g, '') === String(expect), `table points include ${r3} red threes: ${shown} (expected ${expect})`);
    // pick a card that fits one of our sets so it gets the "you can add here" glow
    const fitCard = g.hands[0].find(x => !E.isWild(x) && g.melds[0].some(m => m.type === 'set' && m.rank === E.RANK[x]));
    if (fitCard != null) await p.click('[data-c="' + fitCard + '"]', { position: { x: 6, y: 8 } });
    await p.waitForTimeout(200); await p.screenshot({ path: OUT + '/table.png' });
    await p.click('#logx'); await p.waitForTimeout(700);
    const rows = await p.$$eval('.log.full > div', e => e.filter(x => !x.textContent.includes('טוען')).length);
    ok(rows === want, `history shows the whole round: ${rows} of ${want} moves (the screen state carries only the last 40 events)`);
    await p.screenshot({ path: OUT + '/history.png' });
  } catch (e) { fail++; console.log('FAIL', e.message.slice(0, 300)); }
  await b.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
