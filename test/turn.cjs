// Steady layout during a turn, the pile with a single choice, and bots laying down one group at a time.
// Usage: node turn.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8488, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/cturn-');
  const make = (code, o) => {
    const g = E.newGame(0); g.turn = o.turn ?? 0; g.phase = o.phase || 'draw'; g.red3 = [[], []]; g.known = [[], [], [], []]; g.justDrawn = [];
    g.hands[o.seat ?? 0] = o.hand; g.melds = o.melds || [[], []]; g.pile = o.pile || [id(7, 0)];
    const used = new Set([...o.hand, ...g.melds.flat().flatMap(m => m.cards), ...g.pile]), rest = [...Array(E.DECK).keys()].filter(c => !used.has(c) && !E.isRed3(c));
    for (const k of [0, 1, 2, 3]) if (k !== (o.seat ?? 0)) g.hands[k] = rest.splice(0, 11); g.stock = rest.slice(0, o.stock ?? rest.length);
    return { code, seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: g, last: Date.now(), level: 'medium' };
  };
  const ace = { id: 900, type: 'set', rank: 14, cards: [id(14, 0), id(14, 1), id(14, 2)] }, aceT = { id: 901, type: 'set', rank: 14, cards: [id(14, 0, 1), id(14, 1, 1), id(14, 2, 1)] };
  const rooms = {
    // my turn, opened: three kings and three nines to lay down, many cards
    aaaaa: make('aaaaa', { hand: [id(13, 0), id(13, 1), id(13, 2), id(9, 0), id(9, 1), id(9, 2), id(4, 0), id(5, 1), id(6, 2), id(8, 3), id(10, 1), id(11, 2), id(12, 3)], melds: [[ace], []] }),
    // opened, exactly two sixes for the six on top, no wilds: nothing to choose
    bbbbb: make('bbbbb', { hand: [id(6, 1), id(6, 2), id(9, 0), id(4, 0), id(10, 3), id(12, 1)], pile: [id(8, 0), id(6, 0, 1)], melds: [[ace], []] }),
    // a computer player (seat 1, already opened) holding two sets, few cards left in the stock
    ccccc: make('ccccc', { seat: 1, turn: 1, hand: [id(5, 0), id(5, 1), id(5, 2), id(9, 0, 1), id(9, 1, 1), id(9, 2, 1), id(13, 3)], melds: [[], [aceT]], stock: 12 }),
  };
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify(rooms));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '600', SAME: '600', COACH: '0' }, stdio: ['ignore', 'inherit', 'inherit'] });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const errs = []; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  const page = async code => { const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await c.addInitScript(() => { localStorage.setItem('pid', 'tester'); localStorage.setItem('coachLvl', 'off'); });
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('http://127.0.0.1:' + PORT + '/g/' + code); await p.waitForSelector('.hand .card'); await p.waitForTimeout(400); return p; };
  const box = async (p, s) => { const e = await p.$(s); const r = e && await e.boundingBox(); return r ? { y: Math.round(r.y), h: Math.round(r.height) } : null; };
  const tap = async (p, cs) => { for (const c of cs) await p.click(`[data-c="${c}"]`, { position: { x: 6, y: 8 } }); };
  try {
    let p = await page('aaaaa'); await p.click('#bDraw'); await p.waitForTimeout(900);
    const a0 = await box(p, '.acts'), h0 = await box(p, '.hand'), c0 = (await box(p, '.hand .card')).h;
    await tap(p, [id(13, 0)]); const a1 = await box(p, '.acts'); await tap(p, [id(13, 1)]); const a2 = await box(p, '.acts');
    ok(a0.h === a1.h && a1.h === a2.h, `buttons keep one height while choosing cards: ${a0.h}, ${a1.h}, ${a2.h}`);
    await tap(p, [id(13, 2)]); await p.click('#bMeld'); await p.waitForTimeout(900);
    const h1 = await box(p, '.hand'), c1 = (await box(p, '.hand .card')).h;
    ok(h0.y === h1.y && h0.h === h1.h && c0 === c1, `the hand keeps its place and size after laying down: ${JSON.stringify(h0)} ${c0} → ${JSON.stringify(h1)} ${c1}`);
    await p.screenshot({ path: OUT + '/turn-after-meld.png' });

    p = await page('bbbbb'); ok(!(await p.$('#bTake')), 'no separate "pile" button');
    await p.click('#pile'); await p.waitForTimeout(300);
    const s = await p.evaluate(() => ({ staged: window.__ui().staged, phase: window.__st().game.phase }));
    ok(s.staged.length === 1 && s.staged[0].pile && s.staged[0].cards.length === 2 && s.phase === 'draw', 'only one way to take it: the two sixes are chosen, nothing taken yet ' + JSON.stringify(s));
    console.log('     open button:', await p.$eval('#open', e => e.disabled + ' ' + e.textContent).catch(() => 'missing'), '| status:', await p.textContent('.status'));
    await p.click('#open'); await p.waitForTimeout(900); console.log('     toast:', await p.textContent('#toast'));
    ok(await p.waitForFunction(() => window.__st().game.phase === 'play', null, { timeout: 6000 }).then(() => true, () => false), 'and confirming takes it');

    p = await page('ccccc'); await p.waitForTimeout(6000);
    const melds = await p.evaluate(() => window.__st().game.log.filter(e => e.t === 'meld' && e.seat === 1).map(e => e.ops.length));
    ok(melds.length >= 2 && melds.every(n => n === 1), 'a computer player lays down one group at a time: ' + JSON.stringify(melds));
    ok(!errs.length, 'no page errors ' + errs.join(' | '));
  } catch (e) { console.log('FAIL', e.message); fail++; }
  await b.close(); srv.kill(); console.log(fail ? fail + ' failed' : 'all ok'); process.exit(fail ? 1 : 0);
})();
