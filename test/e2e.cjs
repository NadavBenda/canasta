// Two phones + two bots, driven by the real UI with a simple player.
const { chromium } = require('playwright');
(async () => {
  const URL = process.argv[2] || 'http://127.0.0.1:8474', OUT = process.argv[3] || '/tmp', ROUNDS = +(process.argv[4] || 2);
  const b = await chromium.launch(); const errs = [], toasts = {};
  const mk = async () => { const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'he-IL' }); await c.addInitScript(() => localStorage.setItem('throwMode', 'button')); const p = await c.newPage();
    p.on('pageerror', e => errs.push(e.stack)); p.on('console', m => m.type() === 'error' && errs.push(m.text())); return p; };
  const A = await mk(), B = await mk();
  await A.goto(URL); await A.fill('#nm', 'נדב'); await A.waitForFunction(() => !document.body.innerText.includes('מתחבר')); await A.click('#new'); await A.waitForSelector('#share'); await A.screenshot({ path: OUT + '/lobby.png' });
  await B.goto(A.url()); await B.waitForSelector('#arrive'); await B.fill('#nm', 'חברה'); await B.click('#go'); await A.waitForTimeout(400);
  await A.click('#start'); await A.waitForSelector('.hand .card'); await A.screenshot({ path: OUT + '/start.png' });
  const calm = async p => { await p.waitForTimeout(120); for (let i = 0; i < 100 && await p.evaluate(() => window.__ui().busy); i++) await p.waitForTimeout(60); };
  const state = p => p.evaluate(() => window.__st());
  const plan = p => p.evaluate(async () => { const E = await import('/engine.js'), g = window.__st().game, me = window.__st().seat, t = me & 1;
    const by = {}; for (const c of g.hand) if (!E.isWild(c) && !E.isThree(c)) (by[E.RANK[c]] ??= []).push(c);
    const open = g.melds[t].length > 0, groups = [], w = g.hand.filter(E.isWild);
    for (const r in by) { if (by[r].length >= 3) groups.push(by[r]); else if (by[r].length === 2 && w.length && !open) groups.push([...by[r], w.pop()]); else if (open && g.melds[t].some(m => m.type === 'set' && m.rank == r)) groups.push(by[r]); }
    const sing = g.hand.filter(c => !E.isWild(c)).sort((a, b) => (by[E.RANK[a]]?.length || 0) - (by[E.RANK[b]]?.length || 0));
    return { open, groups, val: groups.flat().reduce((s, c) => s + E.VAL[c], 0), min: E.RULES.minMeld(g.scores[t]), disc: sing[0] ?? g.hand[0], n: g.hand.length }; });
  let acts = 0, rounds = 0, last = Date.now(), shot = 0;
  while (rounds < ROUNDS && Date.now() - last < 60000) {
    let did = false;
    for (const p of [A, B]) {
      const s = await state(p); if (!s?.game || await p.evaluate(() => window.__ui().busy)) continue; const g = s.game;
      if (g.phase === 'roundEnd' || g.phase === 'gameOver') { if (p !== A) continue; await A.waitForSelector('#nx'); await A.screenshot({ path: OUT + '/end.png' });
        if (await A.$('#th')) { await A.click('#th'); await A.screenshot({ path: OUT + '/thoughts.png' }); await A.click('#x'); }
        rounds++; console.log('round', rounds, g.result.teams.map(t => t.total), g.scores); await A.click('#nx'); did = true; await A.waitForTimeout(400); continue; }
      if (g.turn !== s.seat) continue; did = true; acts++;
      const tap = async id => p.click(`[data-c="${id}"]`, { position: { x: 8, y: 12 }, timeout: 3000 });
      if (g.phase === 'draw') {
        const key = g.turns; if (await p.$('#bTake:not(.off)')) await p.click('#bTake').catch(() => {}); if (await p.$('#open:not([disabled])')) await p.click('#open'); else if (await p.$('#unst')) await p.click('#unst'); await calm(p); await calm(p);
        if ((await state(p)).game.phase === 'draw') { const t = await p.textContent('#toast'); toasts[t] = (toasts[t] || 0) + 1; await p.click('#bDraw'); } else toasts.TOOK = (toasts.TOOK || 0) + 1;
        await calm(p);
      } else {
        const q = await plan(p);
        if (q.groups.length && (q.open || q.val >= q.min)) for (const gr of q.groups) {
          const n = (await state(p)).game.hand.length; if (n - gr.length < 2) continue;
          for (const c of gr) await tap(c); await p.click('#bMeld', { timeout: 2000 }).catch(() => {}); await calm(p);
          if (shot++ === 2) await p.screenshot({ path: OUT + '/stage.png' });
          for (const c of await p.$$eval('.card.sel', e => e.map(x => x.dataset.c))) await tap(c);
        }
        if (await p.$('#open:not([disabled])')) { await p.click('#open'); await calm(p); }
        await calm(p); if (await p.$('[data-st]')) { while (await p.$('[data-st]')) await p.click('[data-st]'); }
        await calm(p); const d = (await plan(p)).disc; await tap(d); if (acts % 20 === 7) await p.screenshot({ path: OUT + '/play.png' });
        await p.click('#bDisc', { timeout: 2000 }).catch(e => console.log('disc', e.message.slice(0, 80))); await calm(p);
        if ((await state(p)).game.turn === s.seat && (await state(p)).game.phase === 'play') console.log('stuck?', await p.textContent('#toast'), q.n);
      }
    }
    if (did) last = Date.now(); else await A.waitForTimeout(120);
  }
  // reconnect keeps the seat
  await B.reload(); await B.waitForFunction(() => window.__st()?.game); console.log('rejoin seat', (await state(B)).seat, 'rounds', rounds, 'acts', acts, toasts, 'errors', errs);
  await b.close(); process.exit(errs.length || rounds < ROUNDS ? 1 : 0);
})();
