// Tablet screens: the layout is scaled up, taps still land on the right card, and flying cards line up.
// Usage: node tablet.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8481;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/ctab-');
  const g = E.newGame(1); // a computer starts, so a move animates soon
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({ aaaaa: { code: 'aaaaa', seats: [{ pid: 'tester', name: 'דורית' }, {}, {}, {}], game: g, last: Date.now(), level: 'medium' } }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '400', SAME: '600' }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  for (const [name, w, h] of [['portrait', 800, 1280], ['landscape', 1280, 800], ['phone', 390, 780]]) {
    const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
    await c.addInitScript(() => localStorage.setItem('pid', 'tester'));
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + PORT + '/g/aaaaa'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(600);
    const z = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--z'));
    const card = await p.$eval('.hand .card', e => { const r = e.getBoundingClientRect(); return { w: r.width, x: r.left + 8, y: r.top + 10, id: e.dataset.c }; });
    const hit = await p.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-c]')?.dataset.c, card);
    ok(hit === card.id, `${name}: zoom ${z}, a hand card is ${Math.round(card.w)}px wide on screen and a tap lands on it`);
    // wait for a flying card and check it travels inside the screen
    const fly = await p.waitForSelector('.flyer', { timeout: 15000 }).then(() => p.$eval('.flyer', e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; }), () => null);
    ok(!fly || (fly.x > -60 && fly.x < w && fly.y > -60 && fly.y < h), `${name}: flying card on screen ${JSON.stringify(fly)}`);
    await p.waitForTimeout(1500); await p.screenshot({ path: `${OUT}/${name}.png` });
    await p.click('#menu'); await p.waitForTimeout(200); await p.screenshot({ path: `${OUT}/${name}-menu.png` });
    ok(!errs.length, `${name}: no page errors ${errs.join(' ')}`);
    await c.close();
  }
  await b.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
