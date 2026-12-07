// Protocol test: 1..4 humans (scripted) at one table, plus a seat left and taken over by the computer.
import WebSocket from 'ws'; import * as E from '../public/engine.js'; import { decide } from '../bot.js';
const PORT = process.argv[2];
const open = (pid, code) => new Promise(r => { const ws = new WebSocket('ws://127.0.0.1:' + PORT), c = { ws, pid, st: null, errs: [] };
  ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', pid, name: pid, code })); r(c); });
  ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'state') { c.st = m; c.on?.(); } if (m.t === 'err') c.errs.push(m.m); }); });
const send = (c, m) => c.ws.send(JSON.stringify(m)), wait = async f => { const t = Date.now(); while (!f()) { if (Date.now() - t > 40000) throw new Error('timeout ' + f); await new Promise(r => setTimeout(r, 20)); } };
let bad = 0;
for (const n of [1, 2, 3, 4]) {
  const cs = [await open('h0' + n)]; send(cs[0], { t: 'create', name: 'h0' }); await wait(() => cs[0].st);
  send(cs[0], { t: 'level', level: 'medium' });
  for (let i = 1; i < n; i++) { const c = await open('h' + i + n, cs[0].st.code); await wait(() => c.st); send(c, { t: 'sit', seat: [0, 2, 1, 3][i], name: 'h' + i }); cs.push(c); await wait(() => c.st.seat >= 0); }
  // a client can never see another hand
  const play = c => { const g = c.st.game; if (!g || g.turn !== c.st.seat || c.dead) return; if (g.phase !== 'draw' && g.phase !== 'play') return;
    const v = { ...g, pile: g.pileTop < 0 ? [] : [...Array(Math.max(0, g.pileWild)).fill(104), g.pileTop], known: [[], [], [], []], passed: [[], [], [], []], discards: [[], [], [], []] };
    send(c, { t: 'act', a: decide(v) }); };
  for (const c of cs) c.on = () => { if (JSON.stringify(c.st).match(/"(hands|stock":\[|known|passed)"/) && c.st.game?.phase !== 'roundEnd' && c.st.game?.phase !== 'gameOver') { bad++; console.log('LEAK'); } play(c); };
  send(cs[0], { t: 'start' });
  await wait(() => cs[0].st.game?.phase === 'roundEnd'); console.log(n, 'humans: round ok', cs[0].st.game.result.teams.map(t => t.total), 'errs', cs.flatMap(c => c.errs));
  bad += cs.flatMap(c => c.errs).length;
  if (n === 4) { cs[1].dead = true; cs[1].ws.close(); await new Promise(r => setTimeout(r, 200)); send(cs[0], { t: 'auto', seat: 2, on: true }); send(cs[0], { t: 'next' });
    await wait(() => cs[0].st.game?.round === 2 && cs[0].st.game.phase === 'roundEnd'); console.log('takeover ok'); }
  send(cs[0], { t: 'restart' }); for (const c of cs) c.ws.close();
}
process.exit(bad ? 1 : 0);
