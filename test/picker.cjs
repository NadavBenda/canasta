// The "back to my games" list: pinned games first (long press), five latest, the rest behind a button, removed stays removed.
// Usage: node test/picker.cjs URL PID   (a server whose data has several open games of PID)
const { chromium } = require('playwright');
(async () => {
  const [, , URL = 'http://127.0.0.1:8475', PID] = process.argv;
  const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, locale: 'he-IL' });
  await c.addInitScript(pid => { if (!localStorage.getItem('pid')) { localStorage.setItem('pid', pid); localStorage.setItem('name', 'נדבי'); localStorage.setItem('last', 'x'); localStorage.setItem('tut', '1'); } }, PID);
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
  await p.goto(URL); await p.waitForTimeout(1200); await p.click('#lastg'); await p.waitForTimeout(800);
  ok((await p.$$('.game')).length === 5 && !!(await p.$('#moreb')), 'five games and a "more" button: ' + (await p.$$('.game')).length);
  const g = await p.$$('.game'), code = await g[3].getAttribute('data-go'), bx = await g[3].boundingBox();
  await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.mouse.down(); await p.waitForTimeout(800); await p.mouse.up(); await p.waitForTimeout(400);
  ok(!!(await p.$('.picker')) && (await p.$eval('.game', e => e.dataset.go)) === code && (await p.$eval('.game', e => e.classList.contains('pinned'))), 'a long press pins the game to the top and stays on the list');
  ok((await p.$$('.game')).length === 6, 'pinned plus five latest');
  await p.click('#tallyb'); await p.waitForTimeout(200); ok(!!(await p.$('.tally')), 'the balance opens from the button at the top');
  await p.screenshot({ path: '/tmp/picker.png' });
  const gone = await p.$$eval('[data-hide]', es => es[2].dataset.hide);
  await p.click(`[data-hide="${gone}"]`); await p.waitForTimeout(300);
  await p.reload(); await p.waitForTimeout(1200); await p.click('#lastg'); await p.waitForTimeout(800); await p.click('#moreb').catch(() => {}); await p.waitForTimeout(200);
  ok(!(await p.$(`[data-go="${gone}"]`)), 'a removed game stays removed after reopening');
  ok((await p.$eval('.game', e => e.dataset.go)) === code, 'the pin is kept');
  ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close();
})();
