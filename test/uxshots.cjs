// Screenshots of every screen for a UI/UX pass. Usage: node uxshots.cjs OUTDIR [port]
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = +(process.argv[3] || 8490);
(async () => {
  const DATA = fs.mkdtempSync('/tmp/uxshots-');
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '300', SAME: '300', BUDGET: '60', COACH: '0' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await c.newPage(), shot = async n => { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${n}.png` }); };
  await p.goto('http://127.0.0.1:' + PORT); await p.waitForTimeout(900); await shot('1-home');
  await p.click('#tut'); await shot('1b-tutorial1'); await p.click('#nxt'); await shot('1c-tutorial2'); await p.click('#nxt'); await p.click('#nxt'); await shot('1d-tutorial4'); await p.click('#skp');
  await p.fill('#nm', 'נדב'); await p.click('#new'); await p.waitForTimeout(900); await shot('2-lobby');
  await p.click('#start').catch(() => {}); await p.waitForSelector('.hand .card'); await p.waitForTimeout(1500); await shot('3-table');
  await p.click('#menu'); await shot('4-menu'); await p.evaluate(() => document.querySelector('#modal .box').scrollTop = 9999); await shot('4b-menu-bottom');
  await p.click('#rl').catch(() => {}); await shot('5-rules'); await p.evaluate(() => { document.getElementById('modal').innerHTML = ''; });
  // a guest arriving through a shared link
  const c2 = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), p2 = await c2.newPage();
  const code = await p.evaluate(() => location.pathname.split('/').pop()); await p2.goto('http://127.0.0.1:' + PORT + '/g/' + code); await p2.waitForTimeout(1200); await p2.screenshot({ path: `${OUT}/6-arrive.png` });
  await b.close(); srv.kill(); process.exit(0);
})();
