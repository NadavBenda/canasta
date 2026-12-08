// Deterministic UI check: first meld through the pile, in every click order. Usage: node open.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8477;
const id = (r, s, d = 0) => (r === 0 ? 104 + s : d * 52 + s * 13 + r - 2);
(async () => {
  const E = await import('../public/engine.js');
  const DATA = fs.mkdtempSync('/tmp/copen-');
  const make = (code, o) => {
    const g = E.newGame(0); g.turn = 0; g.phase = 'draw'; g.turns = o.turns || 5; g.red3 = [[], []]; g.scores = o.scores || [0, 0];
    g.hands[0] = o.hand; g.pile = o.pile; g.known = [[], [], [], []]; g.justDrawn = []; g.melds = o.melds || [[], []];
    const used = new Set([...o.hand, ...o.pile, ...g.melds.flat().flatMap(m => m.cards)]);
    const rest = [...Array(108).keys()].filter(c => !used.has(c) && !E.isRed3(c));
    for (const k of [1, 2, 3]) g.hands[k] = rest.splice(0, 12); g.stock = rest;
    return { code, seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: g, last: Date.now(), level: 'medium' };
  };
  const pile = [id(5, 0), id(9, 2), id(6, 0, 1)];
  const hand = [id(6, 0), id(6, 1), id(13, 0), id(13, 1), id(13, 2), id(2, 0), id(9, 0), id(8, 3), id(10, 1), id(11, 2)]; // 6 6 | K K K | 2
  const rooms = {};
  for (const k of ['aaaaa', 'bbbbb', 'ccccc']) rooms[k] = make(k, { hand: hand.slice(), pile: pile.slice() });
  rooms.ddddd = make('ddddd', { hand: hand.slice(), pile: pile.slice(), scores: [3000, 0] }); // 120 needed: hopeless
  // 90 needed. Pairs of Q, J and 10 and a single 2: a rough count says 110, but one wild completes only one pair, so at most 70
  rooms.jjjjj = make('jjjjj', { hand: [id(9, 1), id(9, 0), id(12, 1), id(12, 0), id(11, 3), id(11, 2), id(10, 1), id(10, 3), id(2, 3), id(4, 0), id(6, 2), id(8, 3), id(13, 3)], pile: [id(5, 0), id(9, 2)], scores: [1600, 0] });
  // already opened, three sixes in hand: the person decides how many go with the top card
  rooms.kkkkk = make('kkkkk', { hand: [id(6, 0), id(6, 1), id(6, 2), id(9, 0), id(8, 3), id(10, 1), id(11, 2), id(13, 1)], pile: pile.slice(), melds: [[{ id: 900, type: 'set', rank: 14, cards: [id(14, 0), id(14, 1), id(14, 2)] }], []] });
  rooms.eeeee = make('eeeee', { hand: hand.slice(), pile: [id(6, 0, 1), id(3, 0)] }); // black three on top
  rooms.fffff = make('fffff', { hand: hand.slice(), pile: [id(2, 1), id(6, 0, 1)] }); // a wild inside: three needed, two held
  rooms.ggggg = make('ggggg', { hand: hand.slice(), pile: pile.slice(), turns: 60, melds: [[{ id: 900, type: 'set', rank: 12, cards: [0, 1, 2, 3].flatMap(s => [id(12, s), id(12, s, 1)]).slice(0, 7) }, { id: 901, type: 'set', rank: 4, cards: [id(4, 0), id(4, 1), id(4, 2)] }, { id: 902, type: 'seq', suit: 1, cards: [5, 6, 7, 8, 9, 10, 11].map(r => id(r, 1, 1)) }], []] });
  rooms.hhhhh = make('hhhhh', { hand: hand.slice(), pile: pile.slice() }); rooms.hhhhh.game.turn = 2; rooms.hhhhh.seats[2] = { pid: 'someone', name: 'ניצן' };
  {
    const r = make('iiiii', { hand: [id(13, 0)], pile: pile.slice(), melds: [[{ id: 900, type: 'set', rank: 12, cards: [0, 1, 2, 3].flatMap(s => [id(12, s), id(12, s, 1)]).slice(0, 7) }], []] });
    r.game.phase = 'play'; E.discard(r.game, 0, id(13, 0)); r.game.result.hands[0] = [id(14, 0)]; rooms.iiiii = r;
  }
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify(rooms));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '300', BUDGET: '50' }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const errs = [];
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  const page = async code => { const c = await b.newContext({ viewport: { width: 390, height: 690 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); await c.addInitScript(() => localStorage.setItem('pid', 'tester'));
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.stack)); p.on('dialog', d => d.accept()); await p.goto('http://127.0.0.1:' + PORT + '/g/' + code); await p.waitForSelector('.hand'); await p.waitForTimeout(400); return p; };
  const tap = async (p, cs) => { for (const c of cs) await p.click('[data-c="' + c + '"]', { position: { x: 6, y: 8 } }); };
  const mine = p => p.evaluate(() => { const g = window.__st().game; return { melds: g.melds[0].map(m => m.cards.length), phase: g.phase, turn: g.turn, n: g.hand.length, pile: g.pileCount }; });
  const K = [id(13, 0), id(13, 1), id(13, 2)], W = id(2, 0);
  const en = async (p, s) => !!(await p.$(s + ':not([disabled]):not(.off)'));

  let p = await page('aaaaa'); // pile first, then cards
  ok(await en(p, '#bTake'), 'take enabled although pair+top alone is only 15');
  await p.click('#pile'); await p.waitForTimeout(300); ok(await p.$('.stack.chosen'), 'pile is marked after pressing it first');
  ok(!(await en(p, '#open')), 'confirm disabled before choosing'); ok(/בוחרים/.test(await p.textContent('.status')), 'asks which cards go with the top card: ' + await p.textContent('.status'));
  await tap(p, [id(6, 0), id(6, 1)]); await p.click('#pile'); await p.waitForTimeout(120);
  ok((await p.textContent('.tot')).trim().startsWith('15/50'), 'the chosen pair joins the top card: ' + await p.textContent('.tot')); await p.screenshot({ path: OUT + '/open1.png' });
  await tap(p, [...K, W]); await p.click('#bMeld'); await p.waitForTimeout(100);
  ok((await p.textContent('.tot')).trim().startsWith('65/50'), 'total counts the extra group: ' + (await p.textContent('.tot')));
  await p.screenshot({ path: OUT + '/open2.png' }); await p.click('#open'); await p.waitForTimeout(3500);
  let s = await mine(p); ok(s.melds.join() === '3,4' && s.phase === 'play' && s.n === 6, 'took and opened ' + JSON.stringify(s));

  p = await page('bbbbb'); // everything selected together, pile last
  await tap(p, [id(6, 0), id(6, 1), ...K, W]); await p.click('#bTake'); await p.waitForTimeout(150);
  ok(await en(p, '#open'), 'all selected then pile: ready ' + (await p.textContent('.tot'))); await p.click('#open'); await p.waitForTimeout(3500);
  s = await mine(p); ok(s.melds.length === 2 && s.phase === 'play', 'opened ' + JSON.stringify(s));

  p = await page('ccccc'); // group prepared first, then pile; then cancel and draw
  await tap(p, K); await p.click('#bMeld'); await p.waitForTimeout(80); ok((await p.textContent('.tot')).includes('30/50 (חסר 20)'), 'preparing before drawing shows what is missing: ' + await p.textContent('.tot')); await p.click('#pile'); await p.waitForTimeout(80); await tap(p, [id(6, 0), id(6, 1)]); await p.click('#pile'); await p.waitForTimeout(100);
  ok((await p.textContent('.tot')).trim().startsWith('45/50'), 'prepared group + pile = 45'); ok(!(await en(p, '#open')), 'not enough yet');
  await tap(p, [W]); await p.click('[data-st="1"]'); await p.waitForTimeout(100); ok(await en(p, '#open'), 'adding a wild to a prepared group: ' + (await p.textContent('.tot')));
  await p.click('#unst'); await p.click('#bDraw'); await p.waitForTimeout(1500); s = await mine(p); ok(s.phase === 'play' && s.melds.length === 0, 'cancel and draw ' + JSON.stringify(s));

  p = await page('ddddd'); ok(!(await en(p, '#bTake')), 'take disabled when 120 is unreachable'); await p.click('#pile'); await p.waitForTimeout(100); console.log('     reason:', await p.textContent('#toast'));
  p = await page('kkkkk'); await p.click('#pile'); await p.waitForTimeout(200);
  ok(await p.$('.stack.chosen') && (await mine(p)).melds.length === 1, 'with a choice, tapping the pile does not take it yet');
  await tap(p, [id(6, 0), id(6, 1)]); await p.click('#pile'); await p.waitForTimeout(150); ok(await en(p, '#open'), 'two chosen: ready'); await p.click('#open'); await p.waitForTimeout(2500);
  const kh = await p.evaluate(() => window.__st().game.hand); ok(kh.includes(id(6, 2)) && !kh.includes(id(6, 0)), 'took with two sixes, the third stayed in hand');
  p = await page('jjjjj'); ok(!(await en(p, '#bTake')), 'take off when the exact best first meld (70) is below 90');
  await p.click('#bTake', { force: true }); await p.waitForTimeout(150); const why = await p.textContent('#toast'); ok(/90/.test(why) && /70/.test(why), 'tapping it says the most you can reach: ' + why);
  p = await page('eeeee'); ok(!(await en(p, '#bTake')), 'take disabled on black three');
  p = await page('fffff'); ok(!(await en(p, '#bTake')), 'take disabled with a wild in the pile and only a pair');
  p = await page('ggggg'); ok(await en(p, '#bTake'), 'opened team: take enabled'); ok((await p.$$('.badge')).length === 2, 'closed canastas carry a badge'); const tops = await p.$$eval('[data-zone="0"] .meld', e => e.map(x => [x.querySelectorAll('.mc').length, Math.round(x.querySelector('.stk').getBoundingClientRect().top), Math.round(x.querySelector('.stk').getBoundingClientRect().height)]));
  console.log('     stacks [cards, top, height]', JSON.stringify(tops)); ok(new Set(tops.map(t => t[1])).size === 1 && tops[0][2] === tops[2][2], 'closed canastas fold into one fixed-size card, keep their place, all tops aligned');
  await p.click('#peek'); await p.waitForTimeout(80); ok((await p.$$('.pk .mc')).length === 3, 'peek shows the whole pile'); await p.click('[data-ps="suit"]'); await p.screenshot({ path: OUT + '/peek.png' }); await p.click('#x');
  ok(await p.$('#fs'), 'full screen button');
  ok(await p.$('#replay'), 'long round button'); await p.screenshot({ path: OUT + '/canastas.png' });
  await tap(p, [id(13, 0)]); await p.click('#mark'); await p.waitForTimeout(80); ok(await p.$('.pin'), 'mark shown'); await p.reload(); await p.waitForSelector('.hand .card'); await p.waitForTimeout(300); ok(await p.$('.pin'), 'mark survives reload');
  await tap(p, [id(13, 0)]); await p.click('#mark'); await p.waitForTimeout(80); ok(!(await p.$('.pin')), 'mark removed');
  await p.click('#menu'); await p.waitForTimeout(80); await p.screenshot({ path: OUT + '/menu.png' }); await p.click('[data-opt="sound"]'); ok(await p.evaluate(() => localStorage.getItem('sound') === '0'), 'mute is remembered'); await p.click('#x');
  await p.click('#replay'); await p.waitForTimeout(700); s = await p.evaluate(() => ({ t: window.__st().game.turns, sc: window.__st().game.scores, r: window.__st().game.round })); ok(s.t < 46 && s.r === 1 && s.sc.join() === '0,0', 'replay restarts unscored ' + JSON.stringify(s));
  p = await page('hhhhh'); await tap(p, K); await p.click('#bMeld'); await p.waitForTimeout(80); ok((await p.textContent('.tot')).includes('30/50'), 'prepare while another player is on turn'); ok(!(await p.$('#open')), 'no commit button out of turn'); await p.screenshot({ path: OUT + '/prep-offturn.png' });
  p = await page('iiiii'); await p.waitForSelector('#rv'); await p.screenshot({ path: OUT + '/end.png' }); await p.click('#rv'); await p.waitForTimeout(100);
  ok((await p.$$('.reveal .rv')).length === 4 && (await p.$$('.reveal .small')).length === 37, 'all hands revealed ' + (await p.$$('.reveal .small')).length); await p.screenshot({ path: OUT + '/reveal.png' });
  await p.click('#back'); await p.waitForTimeout(100); ok(await p.$('#rv'), 'back to the score'); await p.click('#nx');
  await p.waitForSelector('.r3fly', { timeout: 4000 }).then(async () => { await p.waitForTimeout(700); await p.screenshot({ path: OUT + '/red3.png' }); ok(true, 'red three animation at the deal'); }, () => console.log('     (no red three was dealt this time)'));
  ok(!errs.length, 'no page errors ' + errs.join('\n'));
  await b.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
