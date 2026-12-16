// Review fixes: everyone presses "ready" for the next round, "where the points went", the warning when the
// other team can go out, a big pile count, long press, the red-canasta question, an offline player's turn,
// and the turn-your-phone screen. Usage: node round.cjs OUTDIR
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const OUT = process.argv[2], PORT = 8486, id = (r, s, d = 0) => d * 52 + s * 13 + r - 2, JK = 104;
(async () => {
  const E = await import('../public/engine.js'), { decide } = await import('../bot.js'), DATA = fs.mkdtempSync('/tmp/cround-');
  const two = [{ pid: 'tester', name: 'נדב' }, {}, { pid: 'nitsan', name: 'ניצן' }, {}];
  // A: a finished round (bots played it out) with two people at the table
  const done = E.newGame(0); while (done.phase === 'draw' || done.phase === 'play') E.act(done, done.turn, decide(E.view(done, done.turn)));
  // B: my turn to play; they have a canasta and one of them holds 3 cards; I have a red canasta, a joker and three 9s; the pile is big
  const b = E.newGame(0); b.turn = 0; b.phase = 'play';
  const red = { id: 900, type: 'set', rank: 14, cards: [id(14, 0), id(14, 1), id(14, 2), id(14, 3), id(14, 0, 1), id(14, 1, 1), id(14, 2, 1)] };
  const theirs = { id: 901, type: 'set', rank: 12, cards: [id(12, 0), id(12, 1), id(12, 2), id(12, 3), id(12, 0, 1), id(12, 1, 1), id(12, 2, 1)] };
  const mine = [JK, id(9, 0), id(9, 1), id(9, 2, 1), id(5, 0), id(6, 1), id(7, 2)];
  const pile = [id(4, 0), id(5, 1), id(6, 2), id(7, 3), id(8, 0), id(10, 1), id(11, 2), id(13, 3), id(4, 0, 1), id(5, 1, 1), id(6, 2, 1)];
  const used = new Set([...red.cards, ...theirs.cards, ...mine, ...pile]), rest = [...Array(E.DECK).keys()].filter(c => !used.has(c) && !E.isRed3(c));
  b.hands = [mine, rest.splice(0, 3), rest.splice(0, 10), rest.splice(0, 10)]; b.stock = rest; b.pile = pile; b.melds = [[red], [theirs]]; b.red3 = [[], []]; b.known = [[], [], [], []];
  // C: the turn of a person who is not connected
  const c = E.newGame(0); c.turn = 2; c.phase = 'draw';
  fs.writeFileSync(path.join(DATA, 'rooms.json'), JSON.stringify({
    aaaaa: { code: 'aaaaa', seats: two, game: done, last: Date.now(), level: 'medium' },
    bbbbb: { code: 'bbbbb', seats: [{ pid: 'tester', name: 'נדב' }, {}, {}, {}], game: b, last: Date.now(), level: 'medium' },
    ddddd: { code: 'ddddd', seats: [{ pid: 'tester', name: 'נדבי' }, {}, {}, {}], game: c, last: Date.now(), level: 'medium' },
    ccccc: { code: 'ccccc', seats: [{ pid: 'tester', name: 'נדב' }, {}, { pid: 'away', name: 'ניצן' }, {}], game: c, last: Date.now(), level: 'medium' } }));
  const ARCH = path.join(__dirname, '..', '..', 'canasta', 'data', 'archive.jsonl'); if (fs.existsSync(ARCH)) fs.copyFileSync(ARCH, path.join(DATA, 'archive.jsonl'));
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA, PACE: '400', SAME: '400', COACH: '0' }, stdio: ['ignore', 'inherit', 'inherit'] });
  await new Promise(r => setTimeout(r, 1200));
  const br = await chromium.launch(); let fail = 0; const ok = (x, m) => { console.log(x ? 'ok  ' : 'FAIL', m); if (!x) fail++; };
  const errs = [];
  const page = async (pidv, url, vp = { width: 390, height: 780 }) => {
    const cx = await br.newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await cx.addInitScript(([p]) => { localStorage.setItem('pid', p); localStorage.setItem('coachLvl', 'off'); }, [pidv]);
    const p = await cx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('http://127.0.0.1:' + PORT + url); return p;
  };
  try {
    // A: ready
    const p1 = await page('tester', '/g/aaaaa'), p2 = await page('nitsan', '/g/aaaaa');
    await p1.waitForSelector('#nx'); await p2.waitForSelector('#nx'); await p1.waitForTimeout(500);
    const story = await p1.textContent('.story').catch(() => '');
    console.log('     story:', story.replace(/\s+/g, ' ').trim());
    ok(/לאן הלכו הנקודות/.test(story) && /לקיחות ערימה/.test(story), 'end of round: where the points went');
    await p1.screenshot({ path: OUT + '/round-end.png' });
    await p1.click('#nx'); await p1.waitForTimeout(700);
    const l1 = await p1.textContent('#nx'), d1 = await p1.$eval('#nx', e => e.disabled), l2 = await p2.textContent('#nx');
    ok(/מחכים לניצן/.test(l1) && d1, 'after pressing: waiting for the partner: ' + l1);
    ok(/נדב מוכן/.test(l2), 'the partner sees who is ready, and the summary stays open: ' + l2);
    ok(await p1.evaluate(() => window.__st().game.phase) === 'roundEnd', 'the round has not started yet');
    await p2.click('#nx'); await p1.waitForSelector('.hand .card', { timeout: 8000 }); await p1.waitForTimeout(800);
    ok(await p1.evaluate(() => window.__st().game.phase !== 'roundEnd' && !document.querySelector('#nx')), 'both ready: the next round starts');
    // B: warnings, big pile, long press, red canasta
    const p3 = await page('tester', '/g/bbbbb'); await p3.waitForSelector('.hand .card'); await p3.waitForTimeout(600);
    const warn = await p3.$$eval('.pl.warn', es => es.map(e => e.textContent));
    ok(warn.length === 1 && /זיגי/.test(warn[0]) && !(await p3.$('.warn:not(.pl)')), 'the name of the one who can go out gets a red frame: ' + warn);
    ok(!/ערימה:/.test(await p3.textContent('.status')), 'no pile reason in the status line');
    ok(!!(await p3.$('#pile b.big')), 'a big pile count stands out');
    const box = await (await p3.$(`[data-c="${id(9, 0)}"]`)).boundingBox();
    await p3.mouse.move(box.x + 6, box.y + 10); await p3.mouse.down(); await p3.waitForTimeout(700); await p3.mouse.up(); await p3.waitForTimeout(500);
    const selN = await p3.$$eval('.hand .card.sel', es => es.length);
    ok(selN === 3, 'long press picks all three 9s: ' + selN);
    await p3.screenshot({ path: OUT + '/warn.png' });
    await p3.click(`[data-c="${id(9, 0)}"]`, { position: { x: 6, y: 8 } }); // clears one; clear the rest
    await p3.evaluate(() => 0); let s = await p3.$$eval('.hand .card.sel', es => es.map(e => +e.dataset.c)); for (const x of s) await p3.click(`[data-c="${x}"]`, { position: { x: 6, y: 8 } });
    await p3.click(`[data-c="${JK}"]`, { position: { x: 6, y: 8 } });
    let asked = ''; p3.once('dialog', d => { asked = d.message(); d.dismiss(); });
    await p3.click('[data-m="900"]'); await p3.waitForTimeout(800);
    const wild = await p3.evaluate(() => window.__st().game.melds[0][0].cards.filter(c => c >= 104 || c % 13 === 0).length);
    ok(/קנסטה האדומה/.test(asked) && wild === 0, 'a joker on the red canasta asks first, and "no" keeps it red: ' + asked.slice(0, 40));
    // C: offline partner's turn
    const p4 = await page('tester', '/g/ccccc'); await p4.waitForSelector('#autoT', { timeout: 6000 }).catch(() => null);
    ok(!!(await p4.$('#autoT')), 'the turn of someone who is away offers to let the computer play');
    await p4.click('#autoT'); await p4.waitForTimeout(900);
    ok(await p4.evaluate(() => window.__st().seats[2].auto), 'one tap: the computer plays for them');
    // phone on its side
    const p5 = await page('tester', '/g/ccccc', { width: 780, height: 360 }); await p5.waitForTimeout(800);
    ok(await p5.$eval('#turnPhone', e => getComputedStyle(e).display !== 'none'), 'a phone on its side asks to turn it');
    await p5.screenshot({ path: OUT + '/landscape.png' });
    const p6 = await page('tester', '/g/ccccc', { width: 1180, height: 820 }); await p6.waitForTimeout(500);
    ok(await p6.$eval('#turnPhone', e => getComputedStyle(e).display === 'none'), 'a tablet on its side plays normally');
    // habits from the saved rounds
    const p7 = await page('tester', '/g/ddddd'); await p7.waitForSelector('#menu'); await p7.click('#menu'); await p7.click('#hb'); await p7.waitForSelector('.hab', { timeout: 5000 }).catch(() => null);
    const hab = await p7.textContent('.hab').catch(() => ''); console.log('     habits:', hab.replace(/\s+/g, ' ').slice(0, 300));
    ok(/הכול \(\d+\)/.test(hab) && /3 שחורים/.test(hab), 'habits card from the saved rounds');
    await p7.screenshot({ path: OUT + '/habits.png' });
    ok(!errs.length, 'no page errors ' + errs.join(' | '));
  } catch (e) { console.log('FAIL', e.message); fail++; }
  await br.close(); srv.kill(); console.log(fail ? fail + ' failed' : 'all ok'); process.exit(fail ? 1 : 0);
})();
