// Arrival screen: name first, see who plays, pick a seat, reclaim a seat, fix a guest name. Usage: node join.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8479, URL = 'http://127.0.0.1:' + PORT;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/cjoin-');
  const game = E.newGame(0); game.turn = 0;
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({
    aaaaa: { code: 'aaaaa', seats: [{ pid: 'p-nadav', name: 'נדב' }, {}, { pid: 'p-nitsan', name: 'אורח' }, {}], game, last: Date.now(), level: 'medium' } }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '300', SAME: '600', BUDGET: '50' }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const errs = [];
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  const page = async (pid, url, saved) => { const c = await b.newContext({ viewport: { width: 390, height: 690 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await c.addInitScript(([p, n]) => { if (!localStorage.getItem('pid')) { localStorage.setItem('pid', p); if (n) localStorage.setItem('name', n); } }, [pid, saved]);
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.stack)); await p.goto(url); return p; };
  const st = p => p.evaluate(() => { const s = window.__st(); return { seat: s.seat, names: s.seats.map(x => x.name), game: !!s.game }; });
  try {
    // 1. Nitsan's exact case: seated as "guest", same phone
    let p = await page('p-nitsan', URL + '/g/aaaaa', 'אורח'); await p.waitForSelector('#arrive'); await p.waitForTimeout(200);
    ok((await p.textContent('#arrive')).includes('נדב'), 'arrival shows the current players'); ok(await p.$('#go[disabled]'), 'cannot enter without a name');
    await p.fill('#nm', 'ניצן'); await p.screenshot({ path: OUT + '/arrive-guest.png' }); await p.click('#go'); await p.waitForSelector('.hand .card');
    ok((await st(p)).names[2] === 'ניצן' && (await st(p)).seat === 2, 'guest renamed in place ' + (await st(p)).names);
    await p.reload(); await p.waitForSelector('.hand .card'); ok(!(await p.$('#arrive')), 'no question on the next visit');
    await p.click('#menu'); await p.click('#nmv'); await p.fill('#rn', 'ניצנית'); await p.click('#rs'); await p.waitForTimeout(400); ok((await st(p)).names[2] === 'ניצנית', 'rename from the menu');
    // 2. the same person from another browser while the first is closed
    await p.context().close(); await new Promise(r => setTimeout(r, 500));
    p = await page('p-other-browser', URL + '/g/aaaaa'); await p.waitForSelector('#arrive'); await p.waitForTimeout(200); await p.fill('#nm', 'ניצן');
    ok(await p.$('[data-pick="2"]:not([disabled])'), 'an offline seat can be taken back'); await p.click('[data-pick="2"]'); await p.waitForTimeout(80); await p.screenshot({ path: OUT + '/arrive-claim.png' });
    ok((await p.inputValue('#nm')) === 'ניצן', 'typing is kept when a seat is picked'); await p.click('#go'); await p.waitForSelector('.hand .card'); ok((await st(p)).seat === 2, 'seat reclaimed, hand visible');
    // 3. a stranger cannot take a connected seat
    const q = await page('p-third', URL + '/g/aaaaa'); await q.waitForSelector('#arrive'); await q.waitForTimeout(200); ok(await q.$('[data-pick="2"][disabled]'), 'connected seat is locked');
    await q.fill('#nm', 'שלישי'); await q.click('[data-pick="1"]'); await q.click('#go'); await q.waitForSelector('.hand .card'); ok((await st(q)).seat === 1, 'joined a computer seat mid-game');
    const w = await page('p-watch', URL + '/g/aaaaa'); await w.waitForSelector('#watch'); await w.click('#watch'); await w.waitForSelector('.status'); ok((await st(w)).seat === -1 && !(await w.$('.hand .card')), 'watching shows no hand');
    // 4. a fresh table: create needs a name, friend arrives before the start
    const a = await page('p-a', URL); await a.waitForSelector('#new'); await a.waitForFunction(() => !document.body.innerText.includes('מתחבר')); await a.click('#new'); await a.waitForTimeout(200); ok(!(await a.$('#share')), 'no table without a name');
    await a.fill('#nm', 'נדב'); await a.click('#new'); await a.waitForSelector('#share');
    const f = await page('p-f', a.url()); await f.waitForSelector('#arrive'); await f.fill('#nm', 'ניצן'); await f.click('#go'); await f.waitForSelector('#start'); ok((await st(f)).seat === 2, 'partner seat is the default');
    await f.screenshot({ path: OUT + '/lobby2.png' });
    ok(!errs.length, 'no page errors ' + errs.join('\n'));
  } catch (e) { fail++; console.log('FAIL', e.message.slice(0, 400)); }
  await b.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
