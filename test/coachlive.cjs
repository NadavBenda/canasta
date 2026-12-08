// A real solo game where the person plays badly on purpose (breaks pairs, never takes the pile).
// Records every time a coach note is on screen. Usage: node coachlive.cjs OUTDIR [level]
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], LVL = process.argv[3] || 'normal', PORT = 8484, think = +(process.argv[4] || 4000);
(async () => {
  const DATA = fs.mkdtempSync('/tmp/clive-');
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '500', SAME: '500', BUDGET: '200' }, stdio: ['ignore', 'inherit', 'inherit'] });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await c.addInitScript(l => { localStorage.setItem('coachLvl', l); localStorage.setItem('name', 'נדב'); localStorage.setItem('throwMode', 'button'); }, LVL);
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:' + PORT); await p.waitForFunction(() => !document.body.innerText.includes('מתחבר'));
  await p.fill('#nm', 'נדב'); await p.click('#new'); await p.waitForSelector('#start'); await p.click('#start'); await p.waitForSelector('.hand .card');
  const seen = []; let lastText = '', turns = 0; const t0 = Date.now();
  while (Date.now() - t0 < 150000) {
    const s = await p.evaluate(() => ({ g: window.__st().game, busy: window.__ui().busy, coach: (window.__st().coach || []).length }));
    const note = await p.$('#coachN');
    if (note) { const t = (await note.textContent()).replace(/\s+/g, ' ').trim(); if (t !== lastText) { lastText = t; seen.push(t); await p.screenshot({ path: `${OUT}/note${seen.length}.png` }); } }
    const g = s.g; if (g.phase === 'roundEnd' || g.phase === 'gameOver') break;
    if (s.busy || g.turn !== 0) { await p.waitForTimeout(150); continue; }
    if (g.phase === 'draw') { await p.click('#bDraw'); await p.waitForTimeout(400); continue; }
    // throw one card of a pair if there is one (a bad habit), else the highest card
    const id = await p.evaluate(async () => { const E = await import('/engine.js'), h = window.__st().game.hand, by = {};
      for (const c of h) if (!E.isWild(c) && !E.isThree(c)) (by[E.RANK[c]] ??= []).push(c);
      const pair = Object.values(by).find(x => x.length === 2); return pair ? pair[0] : h.slice().sort((a, b) => E.VAL[b] - E.VAL[a])[0]; });
    await p.waitForTimeout(think); // a person thinks before throwing
    await p.click(`[data-c="${id}"]`, { position: { x: 6, y: 8 } }); await p.click('#bDisc'); turns++;
    const t1 = Date.now(); const n = await p.waitForSelector('#coachN', { timeout: 2500 }).then(() => Date.now() - t1, () => null);
    if (n != null) console.log('   note on screen', n, 'ms after the throw');
  }
  const st = await p.evaluate(() => (window.__st().coach || []).map(x => `${x.kind} ${x.verdict} ${x.gain}±${x.se} [${(x.why || []).map(w => w.k)}]`));
  console.log('my turns', turns, '| coach entries the phone got:', st.length); st.forEach(x => console.log('   ', x));
  console.log('notes shown on screen:', seen.length); seen.forEach(x => console.log('   ', x.slice(0, 160)));
  console.log('page errors', errs);
  await b.close(); srv.kill(); process.exit(0);
})();
