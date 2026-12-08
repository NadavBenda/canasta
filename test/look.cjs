// One human against the real UI; takes screenshots. Usage: node look.cjs URL OUTDIR [dark]
const { chromium } = require('playwright');
(async () => {
  const URL = process.argv[2], OUT = process.argv[3], dark = process.argv[4] === 'dark';
  const b = await chromium.launch(dark ? { args: ['--enable-features=WebContentsForceDark'] } : {});
  const c = await b.newContext({ viewport: { width: 390, height: 690 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: dark ? 'dark' : 'light' }); await c.addInitScript(() => localStorage.setItem('throwMode', 'button'));
  const p = await c.newPage(), errs = [];
  if (dark) await p.route(URL + '/', async r => { // check the fallback: no color-scheme hint
    const x = await r.fetch(); const t = await x.text();
    await r.fulfill({ response: x, body: t.replace('name="color-scheme"', 'name="x"') });
  });
  p.on('pageerror', e => errs.push(e.stack));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  const shot = n => p.screenshot({ path: OUT + '/' + n + '.png' });
  const tap = async id => p.click('[data-c="' + id + '"]', { position: { x: 6, y: 8 } });
  const enabled = async s => !!(await p.$(s + ':not([disabled])'));
  const clear = async () => { for (const i of await p.$$eval('.card.sel', e => e.map(x => x.dataset.c))) await tap(i); };
  await p.goto(URL);
  await p.waitForFunction(() => !document.body.innerText.includes('מתחבר'));
  await p.fill('#nm', 'נדב'); await p.click('#new'); await p.waitForSelector('#start'); await p.click('#start');
  await p.waitForSelector('.hand .card');
  let a = 0, marked = false; const t0 = Date.now();
  while (Date.now() - t0 < 80000) {
    const s = await p.evaluate(() => ({ g: window.__st().game, busy: window.__ui().busy }));
    const g = s.g;
    if (g.phase === 'roundEnd' || g.phase === 'gameOver') break;
    if (s.busy || g.turn !== 0) {
      if (a < 6 && await p.$('.flyer, .meld.flash')) await shot('anim' + a++);
      await p.waitForTimeout(50); continue;
    }
    if (g.phase === 'draw') {
      if (await enabled('#bTake')) {
        await p.click('#bTake'); await p.waitForTimeout(150); await shot('take');
        if (await enabled('#open')) await p.click('#open');
        else if (await p.$('#unst')) { await p.click('#unst'); await p.click('#bDraw'); }
      } else await p.click('#bDraw');
      await p.waitForTimeout(700); continue;
    }
    const plan = await p.evaluate(async () => {
      const E = await import('/engine.js'), g = window.__st().game, by = {}, cs = [];
      for (const c of g.hand) if (!E.isWild(c) && !E.isThree(c)) (by[E.RANK[c]] ??= []).push(c);
      const open = g.melds[0].length > 0;
      for (const r in by) if (by[r].length >= 3 || (open && g.melds[0].some(m => m.type === 'set' && m.rank == r))) cs.push(...by[r]);
      return { cs, n: g.hand.length, d: g.hand.filter(c => !E.isWild(c) && !cs.includes(c))[0] ?? g.hand[0] };
    });
    if (plan.cs.length && plan.n - plan.cs.length > 2) {
      for (const x of plan.cs) await tap(x);
      await p.click('#bMeld'); await p.waitForTimeout(150);
      if (await p.$('#open')) { await shot('stage'); if (await enabled('#open')) await p.click('#open'); else await p.click('#unst'); }
      await p.waitForTimeout(2500); await clear();
    }
    if (!marked) {
      const ids = await p.$$eval('.hand .card', e => e.slice(0, 2).map(x => x.dataset.c));
      for (const i of ids) await tap(i);
      await p.click('#mark'); marked = true;
    }
    if (await p.$('[data-c="' + plan.d + '"]')) await tap(plan.d);
    await shot('play');
    if (await enabled('#bDisc')) await p.click('#bDisc');
    await p.waitForTimeout(400);
  }
  await p.waitForTimeout(3000);
  const sounds = await p.evaluate(() => window.__ui().sounds.reduce((o, x) => ((o[x] = (o[x] || 0) + 1), o), {}));
  console.log('errors', errs, 'sounds', JSON.stringify(sounds));
  await shot('end'); await b.close();
})();
