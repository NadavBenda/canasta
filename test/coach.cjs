// The coach: a risky throw onto a big pile gets a plain-language note after the move,
// and the end of the round lists the costly decisions. Usage: node coach.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8483, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2;
(async () => {
  const E = await import('../public/engine.js'), DATA = fs.mkdtempSync('/tmp/ccoach-');
  // seat 0 (a person) is to throw; the pile is big; the next player (a bot) is known to hold two kings
  const g = E.newGame(0); g.turn = 0; g.phase = 'play';
  const myHand = [id(13, 0), id(3, 0), id(5, 2), id(6, 1), id(9, 3), id(10, 0), id(4, 2)];
  const kings = [id(13, 1), id(13, 2)];
  const pile = [id(7, 0), id(8, 1), id(9, 2), id(10, 3), id(11, 0), id(12, 1), id(6, 2), id(7, 3), id(8, 0, 1), id(9, 1, 1), id(10, 2, 1), id(11, 3, 1), id(5, 0, 1), id(4, 1, 1), id(6, 3, 1)];
  const melds0 = [{ id: 900, type: 'set', rank: 14, cards: [id(14, 0), id(14, 1), id(14, 2), id(14, 3), id(14, 0, 1), id(14, 1, 1), id(14, 2, 1)] }];
  const melds1 = [{ id: 901, type: 'set', rank: 12, cards: [id(12, 0), id(12, 2), id(12, 3)] }];
  const used = new Set([...myHand, ...kings, ...pile, ...melds0[0].cards, ...melds1[0].cards]);
  const rest = [...Array(E.DECK).keys()].filter(c => !used.has(c) && !E.isRed3(c));
  g.hands = [myHand, [...kings, ...rest.splice(0, 8)], rest.splice(0, 10), rest.splice(0, 10)]; g.stock = rest;
  g.pile = pile; g.melds = [melds0, melds1]; g.known = [[], kings.slice(), [], []]; g.red3 = [[], []];
  // a finished round with two saved coach notes, to check the summary screen
  const done = E.newGame(0); done.hands[0] = [id(5, 3)]; done.melds[0] = melds0.map(m => ({ ...m, cards: m.cards.slice() })); done.turn = 0; done.phase = 'play'; E.discard(done, 0, id(5, 3));
  const note = (seat, verdict, gain) => ({ id: seat * 10 + gain, seat, turn: 7, round: done.round, kind: 'discard', samples: 300, gain, se: 20, verdict, pile: 14, next: 1,
    snap: { seat, turn: 7, red3: [1, 0], usFull: [{ id: 1, type: 'set', rank: 14, cards: [0, 1, 2, 3].flatMap(q => [id(14, q), id(14, q, 1)]).slice(0, 7) }], themFull: [{ id: 2, type: 'set', rank: 12, cards: [id(12, 0), id(12, 1), id(12, 2)] }, { id: 3, type: 'seq', suit: 1, cards: [5, 6, 7, 8, 9].map(r => id(r, 1, 1)) }], hand: [id(13, 0), id(3, 0), id(5, 2), id(6, 1), id(9, 3)], us: [{ t: 'set', r: 14, n: 7, w: 0 }], them: [{ t: 'set', r: 12, n: 3, w: 0 }, { t: 'seq', s: 1, lo: 5, hi: 9, n: 5, w: 0 }], top: id(7, 0), pile: 14, counts: [5, 10, 10, 10], thrown: id(13, 0), better: verdict === 'worse' ? id(3, 0) : null },
    tip: verdict === 'worse' ? 'knownPair' : undefined,
    why: verdict === 'worse' ? [{ k: 'knownPair', rank: 13, n: 2, who: 1, pile: 14, safe: { k: 'black3' }, gc: id(3, 0) }] : [{ k: 'safeThrow', safe: { k: 'seen', rank: 13, seen: 5 }, card: id(13, 0), risky: id(5, 2), pile: 14, who: 1 }],
    mine: { a: { type: 'discard', card: id(13, 0) }, st: { took: 0.42, pile: 15, clean: 0, dirty: 0.3, seq: 0, weOut: 0.3, oppOut: 0.7, caught: 0.1, hand: 120 } },
    best: { a: { type: 'discard', card: id(3, 0) }, st: { took: 0.02, pile: 15, clean: 0, dirty: 0.35, seq: 0, weOut: 0.4, oppOut: 0.6, caught: 0.08, hand: 100 } } });
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({
    aaaaa: { code: 'aaaaa', seats: [{ pid: 'tester', name: 'נדב' }, {}, { pid: 'nitsan', name: 'ניצן' }, {}], game: g, last: Date.now(), level: 'medium' },
    bbbbb: { code: 'bbbbb', seats: [{ pid: 'tester', name: 'נדב' }, {}, { pid: 'nitsan', name: 'ניצן' }, {}], game: done, last: Date.now(), level: 'medium', coach: [note(0, 'worse', 380), note(2, 'best', 150)] } }));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '1500', SAME: '1500', COACH: '2500' }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 1200));
  const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
  try {
    const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await c.addInitScript(() => { localStorage.setItem('pid', 'tester'); localStorage.setItem('coachLvl', 'chatty'); localStorage.setItem('throwMode', 'button'); });
    const p = await c.newPage(); await p.goto('http://127.0.0.1:' + PORT + '/g/aaaaa'); await p.waitForSelector('.hand .card'); await p.waitForTimeout(400);
    await p.click('[data-c="' + id(13, 0) + '"]', { position: { x: 6, y: 8 } }); await p.click('#bDisc');
    const shown = await p.waitForSelector('#coachN', { timeout: 9000 }).then(() => true, () => false);
    const text = shown ? await p.textContent('#coachN') : '';
    console.log('     note:', text.replace(/\s+/g, ' ').trim());
    ok(shown && /עדיף/.test(text), 'after a throw that feeds a big pile, the coach says what was better');
    ok(/לקח קודם מהערמה/.test(text), 'and gives the concrete reason: the next player took two of that rank from the pile earlier');
    await p.waitForSelector('#coachN:has-text("ואכן")', { timeout: 8000 }).catch(() => {}); const text2 = await p.$('#coachN') ? await p.textContent('#coachN') : ''; console.log('     later:', text2.replace(/\s+/g, ' ').trim()); ok(/ואכן/.test(text2), 'once he really takes the pile, the note says so');
    await p.screenshot({ path: OUT + '/coach-note.png' });
    await p.click('#coachN'); await p.waitForTimeout(150); ok(!(await p.$('#coachN')), 'tap hides the note');
    const q = await c.newPage(); await q.goto('http://127.0.0.1:' + PORT + '/g/bbbbb'); await q.waitForSelector('#cs', { timeout: 5000 });
    await q.click('#cs'); await q.waitForTimeout(150); const sum = await q.textContent('.box');
    ok(/נדב/.test(sum) && /ניצן/.test(sum) && /💡/.test(sum) && /👍/.test(sum), 'end of round: costly decision and a good one, per player');
    await q.screenshot({ path: OUT + '/coach-summary.png' });
    await q.click('.kbtn'); await q.waitForTimeout(200); ok(await q.$('.mhand .kt'), 'the table at that moment, with the thrown card marked'); await q.screenshot({ path: OUT + '/coach-moment.png' }); await q.click('#bk'); await q.waitForTimeout(100); ok(await q.$('.kbtn'), 'back to the summary');
  } catch (e) { fail++; console.log('FAIL', e.message.slice(0, 300)); }
  await b.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
