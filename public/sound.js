// Small synthesised sounds; nothing to download.
let ctx = null; const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
export const opt = { sound: get('sound') !== '0', vib: get('vib') !== '0', anim: get('anim') !== '0' };
export const setOpt = (k, v) => { opt[k] = v; try { localStorage.setItem(k, v ? '1' : '0'); } catch {} };
export function unlock() { try { ctx ??= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch {} }
for (const e of ['pointerdown', 'touchend', 'keydown']) addEventListener(e, unlock, { passive: true });
function tone(f, at, dur, vol = .15, type = 'sine', to = f) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + .02);
}
function noise(at, dur, freq, vol = .2, q = 1, to = freq) {
  const t = ctx.currentTime + at, n = Math.max(1, ctx.sampleRate * dur | 0), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.value = vol; s.connect(f).connect(g).connect(ctx.destination); s.start(t);
}
const S = {
  draw: () => noise(0, .16, 1800, .35, .8, 4200),
  discard: () => { noise(0, .07, 900, .5); tone(170, 0, .09, .18, 'sine', 90); },
  meld: () => { noise(0, .05, 2600, .45); tone(520, .02, .1, .1, 'triangle'); },
  take: () => { // "ka-ching": drawer, ringing bell, then coins falling
    noise(0, .04, 1200, .6, .7); tone(190, 0, .08, .25, 'square', 120); noise(.09, .05, 2600, .5, 1);
    for (const at of [.16, .3]) for (const [f, v, d] of [[2217, .1, 1.1], [3322, .07, .9], [4435, .06, .8], [5920, .04, .6], [7040, .03, .5]]) tone(f, at, d, v, 'sine');
    for (let i = 0; i < 9; i++) { const at = .5 + i * .075 + Math.random() * .03, f = 4200 + Math.random() * 2600; tone(f, at, .09, .06, 'triangle'); tone(f * 1.51, at, .06, .035, 'sine'); }
  },
  turn: () => { tone(660, 0, .14, .14); tone(880, .11, .22, .14); },
  red3: () => [988, 1319, 1568, 1976].forEach((f, i) => tone(f, i * .09, .3, .13, 'triangle')),
  shuffle: () => { for (let i = 0; i < 9; i++) noise(i * .05, .05, 1500 + (i % 3) * 600, .25); },
  canasta: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .09, .28, .14, 'triangle')),
  rise: () => [523, 587, 659, 784, 880, 1047, 1319].forEach((f, i) => tone(f, i * .08, .35, .14, 'triangle')),
  win: () => [[523, 0], [659, .13], [784, .26], [1047, .39], [784, .39], [659, .39]].forEach(([f, a]) => tone(f, a, .5, .13, 'triangle')),
  lose: () => [[494, 0], [440, .18], [370, .36]].forEach(([f, a]) => tone(f, a, .4, .13, 'triangle')),
  final: () => [523, 523, 523, 698, 880, 784, 880, 1047].forEach((f, i) => tone(f, i * .14, .4, .14, 'triangle')),
  victory: () => { // fanfare, a big chord with a cymbal, then applause
    [[392, 0, .12], [392, .13, .12], [392, .26, .12], [523, .4, .5], [466, .62, .2], [523, .84, .2], [659, 1.06, .9]].forEach(([f, at, d]) => { tone(f, at, d, .12, 'sawtooth'); tone(f * 2, at, d, .05, 'triangle'); });
    for (const f of [523, 659, 784, 1047]) tone(f, 1.06, 1.4, .06, 'triangle');
    noise(1.06, 1.2, 6000, .25, .5, 3000);
    for (let i = 0; i < 70; i++) noise(1.3 + Math.random() * 2.2, .03, 1500 + Math.random() * 2500, .12 * (1 - i / 90), 1.5);
  },
  defeat: () => { // the sad trombone: wah, wah, wah, waaah
    [[392, 370, 0, .42], [370, 349, .48, .42], [349, 330, .96, .42]].forEach(([f, to, at, d]) => tone(f / 2, at, d, .16, 'sawtooth', to / 2));
    const t = ctx.currentTime + 1.46, o = ctx.createOscillator(), l = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = 155; l.frequency.value = 6; lg.gain.value = 5; l.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(.16, t + .02); g.gain.setValueAtTime(.16, t + 1); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    o.connect(g).connect(ctx.destination); o.start(t); l.start(t); o.stop(t + 1.7); l.stop(t + 1.7);
  },
  error: () => { tone(220, 0, .1, .1, 'square'); tone(180, .1, .12, .1, 'square'); },
};
export const log = []; // what was played lately (used by tests)
export function play(name) { log.push(name); if (log.length > 400) log.shift(); if (!opt.sound || !ctx || ctx.state !== 'running' || document.hidden) return; try { S[name]?.(); } catch {} }
export function buzz(p) { if (opt.vib && !document.hidden) try { navigator.vibrate?.(p); } catch {} }
