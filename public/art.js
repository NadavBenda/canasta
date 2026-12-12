// Cards and badges are painted on <canvas>: browsers with a forced dark mode recolour CSS, text and even small
// images, which made black cards vanish. Canvas pixels are left alone.
import { RANK, SUIT, isWild } from '/engine.js';
export const SYM = ['♠', '♥', '♦', '♣'];
const NAMES = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const rn = r => NAMES[r] ?? String(r);
const cache = new Map(); // key -> { w, h, bmp, wait }
function img(key, w, h, body) {
  if (!cache.has(key)) {
    const a = { w, h, bmp: null, wait: [] }, i = new Image(); cache.set(key, a);
    i.onload = () => { const c = document.createElement('canvas'); c.width = w * 4; c.height = h * 4; c.getContext('2d').drawImage(i, 0, 0, w * 4, h * 4); a.bmp = c; URL.revokeObjectURL(i.src); a.wait.splice(0).forEach(f => f()); };
    i.src = URL.createObjectURL(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 4}" height="${h * 4}" font-family="Arial,Helvetica,sans-serif" font-weight="bold">${body}</svg>`], { type: 'image/svg+xml' }));
  }
  return key;
}
export function paint(el) {
  if (el.dataset.done === el.dataset.k) return; const a = cache.get(el.dataset.k); if (!a) return;
  const go = () => { el.width = a.w * 4; el.height = a.h * 4; el.getContext('2d').drawImage(a.bmp, 0, 0); el.dataset.done = el.dataset.k; };
  a.bmp ? go() : a.wait.push(go);
}
export const setArt = (el, key) => { el.dataset.k = key; paint(el); };
// Runs before the browser draws the frame, so freshly rendered cards never flicker.
new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('canvas[data-k]')) paint(n); n.querySelectorAll('canvas[data-k]').forEach(paint); } }).observe(document.body, { childList: true, subtree: true });
const tag = (u, cls) => `<canvas class="${cls}" data-k="${u}"></canvas>`;
const PATH = [
  'M12 1C9 6 2 9 2 15a5 5 0 0 0 8.3 3.7L9 23h6l-1.300-4.300A5 5 0 0 0 22 15C22 9 15 6 12 1z',
  'M12 22C6 17 1.500 13 1.500 8A5.500 5.500 0 0 1 12 5.500 5.500 5.500 0 0 1 22.500 8C22.500 13 18 17 12 22z',
  'M12 1l8.500 11L12 23 3.500 12z',
  'M12 1.500a5 5 0 0 1 4 8A5 5 0 1 1 14 18l1.500 5h-7L10 18a5 5 0 1 1-2-8.500 5 5 0 0 1 4-8z'];
const color = c => (RANK[c] === 0 ? '#7a1fa2' : SUIT[c] === 1 || SUIT[c] === 2 ? '#c8102e' : '#111');
// The joker is a jester's cap: three points with bells over a gold band.
const CAP = '<path d="M3 17C2 11 .5 8 1 5.500 4.500 7 7.500 11 9 15z" fill="#c8102e"/><path d="M8 15c.5-6 2.500-11 4-12.500 1.500 1.500 3.500 6.500 4 12.500z" fill="#7a1fa2"/><path d="M21 17c1-6 2.500-9 2-11.500-3.500 1.500-6.500 5.500-8 9.500z" fill="#1f7a3a"/>'
  + '<circle cx="1.200" cy="5" r="1.800" fill="#f0b400"/><circle cx="12" cy="2" r="1.800" fill="#f0b400"/><circle cx="22.800" cy="5" r="1.800" fill="#f0b400"/>'
  + '<path d="M2.500 16Q12 12.500 21.500 16L21 19.500Q12 16 3 19.500z" fill="#f0b400" stroke="#a87800" stroke-width=".5"/><path d="M6 18.300l1.600-1 1.600 1 1.600-1 1.600 1 1.600-1 1.600 1 1.600-1 1.600 1" stroke="#c8102e" stroke-width=".8" fill="none"/>';
const pic = (c, x, y, s) => (RANK[c] === 0 ? `<g transform="translate(${x} ${y}) scale(${s / 24})">${CAP}</g>`
  : `<path d="${PATH[SUIT[c]]}" fill="${color(c)}" transform="translate(${x} ${y}) scale(${s / 24})"/>`);
const vword = (x, y) => [...'JOKER'].map((ch, i) => `<text x="${x}" y="${y + i * 7.200}" font-size="7.500" text-anchor="middle" fill="#7a1fa2">${ch}</text>`).join('');
export const capIcon = () => tag(img('cap', 20, 20, `<g transform="translate(0 0) scale(${20 / 24})">${CAP}</g>`), 'capi');
const kind = c => (RANK[c] === 0 ? 'J' : RANK[c] + '_' + SUIT[c]);
const bg = c => (RANK[c] === 0 ? '#efe3ff' : isWild(c) ? '#fff0b8' : '#fff');
export const cardUrl = c => img('f' + kind(c), 52, 74, `<rect x=".5" y=".5" width="51" height="73" rx="7" fill="${bg(c)}" stroke="#777"/>` + (RANK[c] === 0
  ? vword(6, 10) + pic(c, 11, 16, 36) + `<text x="27" y="68" font-size="11" text-anchor="middle" fill="#7a1fa2">ג׳וקר</text>`
  : `<text x="4" y="19" font-size="19" ${RANK[c] === 10 ? 'textLength="20" lengthAdjust="spacingAndGlyphs"' : ''} fill="${color(c)}">${rn(RANK[c])}</text>` + pic(c, 4, 23, 14) + pic(c, 22, 42, 26)));
// Table card: the top strip shows rank+suit side by side so a cascade stays readable.
const mcUrl = c => img('m' + kind(c), 42, 56, `<rect x=".5" y=".5" width="41" height="55" rx="5" fill="${bg(c)}" stroke="#666"/>` + (RANK[c] === 0
  ? pic(c, 2, 2, 13) + `<text x="39" y="12" font-size="9.500" text-anchor="end" fill="#7a1fa2">ג׳וקר</text>` + pic(c, 8, 22, 26)
  : `<text x="3" y="14" font-size="15" fill="${color(c)}">${rn(RANK[c])}</text>` + pic(c, 26, 3, 12) + pic(c, 10, 25, 22)));
export const mc = c => tag(mcUrl(c), 'mc');
// A closed canasta as one squared card: its rank on top, then one mark per card inside it:
// the suit of each natural card, a jester's cap for a joker, a small "2" for a two.
const SORDER = [3, 0, 2, 1]; // hearts, clubs, diamonds, spades
// H: the card's height, so that a closed canasta (with its label) stands as tall as six stacked cards.
export function closedKey(cards, type, H = 88) {
  const nat = cards.filter(c => !isWild(c)), wild = cards.filter(isWild).sort((a, b) => RANK[b] - RANK[a]); // twos first, big jokers last
  const marks = type === 'seq' ? [] : [...nat.slice().sort((a, b) => SORDER[SUIT[a]] - SORDER[SUIT[b]]), ...wild];
  H = Math.round(H); const key = 'c' + H + type + cards.length + ':' + (type === 'seq' ? kind(nat[0]) + RANK[nat[nat.length - 1]] : marks.map(kind).join(','));
  const lo = nat.length ? nat.reduce((a, c) => (RANK[c] < RANK[a] ? c : a)) : cards[0], hi = nat.length ? nat.reduce((a, c) => (RANK[c] > RANK[a] ? c : a)) : cards[0];
  let body;
  // One row per kind: hearts, clubs, diamonds, spades, twos, big jokers. The card always has room for all six rows,
  // so every closed canasta has the same height.
  if (type === 'seq') { const z = Math.min(34, H - 30); body = `<text x="21" y="19" font-size="15" text-anchor="middle" fill="${color(lo)}">${rn(RANK[lo])}–${rn(RANK[hi])}</text>` + pic(lo, 21 - z / 2, 24 + (H - 26 - z) / 2, z); }
  else {
    const kinds = [[1], [3], [2], [0], ['2'], ['J']].map(([k]) => marks.filter(c => (k === 'J' ? RANK[c] === 0 : k === '2' ? RANK[c] === 2 : !isWild(c) && SUIT[c] === k))).filter(r => r.length);
    body = `<text x="4" y="20" font-size="21" fill="${wild.length ? '#111' : '#c8102e'}">${rn(RANK[nat[0] ?? cards[0]])}</text>` + kinds.map((row, r) => {
      // each mark is a tiny card (card proportions) with its suit, its "2", or the jester's cap
      const rowH = (H - 26) / 6, gap = 2.200, n = row.length, ch0 = rowH - 1.800, cw = Math.min(ch0 * 0.700, (38 - (n - 1) * gap) / n), ch = cw / 0.700, w = n * cw + (n - 1) * gap, x0 = 21 - w / 2, y = 24 + r * rowH + (rowH - ch) / 2;
      return row.map((c, i) => { const x = x0 + i * (cw + gap), z = cw * .82, cx = x + (cw - z) / 2, cy = y + (ch - z) / 2;
        const face = RANK[c] === 2 ? `<text x="${x + cw / 2}" y="${y + ch * .76}" font-size="${ch * .78}" text-anchor="middle" fill="${color(c)}">2</text>` : pic(c, cx, cy, z);
        return `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="1.400" fill="${bg(c)}" stroke="#8a8a8a" stroke-width=".5"/>` + face; }).join('');
    }).join('');
  }
  return img(key, 42, H, `<rect x=".5" y=".5" width="41" height="${H - 1}" rx="5" fill="#fff" stroke="#666"/>` + body);
}
export const closed = (cards, type, H) => tag(closedKey(cards, type, H), 'mc');
// The top edge of a card tucked under a closed canasta: just its rank and suit (or the jester's cap).
export const edge = c => tag(img('e' + kind(c), 42, 11, `<rect x=".5" y=".5" width="41" height="14" rx="4" fill="${bg(c)}" stroke="#666"/>` + (RANK[c] === 0
  ? pic(c, 3, 1.5, 8.5) + `<text x="39" y="9" font-size="8" text-anchor="end" fill="#7a1fa2">ג׳וקר</text>`
  : `<text x="3" y="9.300" font-size="9.500" fill="${color(c)}">${rn(RANK[c])}</text>` + pic(c, 15, 1.800, 8))), 'edge');
export const face = c => tag(cardUrl(c), 'face');
export const backUrl = () => img('back', 52, 74, `<rect x=".5" y=".5" width="51" height="73" rx="7" fill="#fff" stroke="#777"/><rect x="4" y="4" width="44" height="66" rx="4" fill="#1d4ed8"/><path d="M4 37L26 4l22 33-22 33z" fill="#4f7df3"/><path d="M15 37L26 20l11 17-11 17z" fill="#1d4ed8"/>`);
export const back = () => tag(backUrl(), 'face');
export const tiny = () => tag(backUrl(), 'tiny');
export const small = c => tag(img('s' + kind(c), 34, 20, `<rect x=".5" y=".5" width="33" height="19" rx="4" fill="${bg(c)}" stroke="#999"/>` + (RANK[c] === 0 ? pic(c, 10, 3, 14) : `<text x="${RANK[c] === 10 ? 2 : 5}" y="15" font-size="14" fill="${color(c)}">${rn(RANK[c])}</text>` + pic(c, 19, 4, 12))), 'small');
export const BADGE = { clean: ['אדומה', '#d3142f', '#fff'], dirty: ['שחורה', '#111', '#fff'], rise: ['עולה', '#f0b400', '#fff'] };
export const bigCard = c => tag(cardUrl(c), 'bigc');
const RAINBOW = '<defs><linearGradient id="rb" x1="0" x2="1"><stop offset="0" stop-color="#ff3b3b"/><stop offset=".25" stop-color="#e83fc8"/><stop offset=".5" stop-color="#8b4dff"/><stop offset=".75" stop-color="#2f6bff"/><stop offset="1" stop-color="#1fae55"/></linearGradient></defs>';
export const badge = k => tag(img('b' + k, 46, 16, `${k === 'rise' ? RAINBOW : ''}<rect x=".75" y=".75" width="44.500" height="14.500" rx="4" fill="${k === 'rise' ? 'url(#rb)' : BADGE[k][1]}" stroke="#fff" stroke-width="1.500"/><text x="23" y="12" font-size="11" text-anchor="middle" fill="${BADGE[k][2]}" ${k === 'rise' ? 'stroke="#0007" stroke-width=".8" paint-order="stroke"' : ''}>${BADGE[k][0]}</text>`), 'badge');
export const count = n => tag(img('n' + n, 18, 18, `<circle cx="9" cy="9" r="8.500" fill="#14532d" stroke="#fff"/><text x="9" y="13" font-size="11" text-anchor="middle" fill="#fff">${n}</text>`), 'cnt');
export const red3 = n => (n ? tag(img('r3' + n, 46, 20, `<rect x=".5" y=".5" width="45" height="19" rx="4" fill="#fff" stroke="#c8102e"/><text x="4" y="15" font-size="14" fill="#c8102e">3</text><path d="${PATH[1]}" fill="#c8102e" transform="translate(13 4) scale(.5)"/><text x="41" y="15" font-size="13" text-anchor="end" fill="#c8102e">×${n}</text>`), 'small') : '');
export const pin = k => tag(img('pin' + k, 16, 16, `<circle cx="8" cy="8" r="6.500" fill="${['#e6007a', '#0a84ff', '#12a150', '#ff7a00'][k]}" stroke="#fff" stroke-width="2"/>`), 'pin');
const svg = b => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round">${b}</svg>`;
export const IC = {
  table: svg('<path d="M2 8h20M4 8l-1 11M20 8l1 11M6 8V5h12v3"/>'),
  hand: svg('<path d="M7 12V6a1.600 1.600 0 0 1 3.200 0V4a1.600 1.600 0 0 1 3.200 0v1.500a1.600 1.600 0 0 1 3.200 0V8a1.600 1.600 0 0 1 3.200 0v6c0 5-3 8-7 8-3.500 0-5-1.500-7-5l-2.300-3.800a1.600 1.600 0 0 1 2.700-1.700z"/>'),
  down: svg('<path d="M12 3v11M7 9.500l5 5 5-5M4 17v3.500h16V17"/>'),
  eye: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  sound: svg('<path d="M4 9.500h3.500L12 5.500v13L7.500 14.500H4z"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>'),
  vib: svg('<rect x="8" y="4" width="8" height="16" rx="2"/><path d="M4.500 8v8M19.500 8v8M2 10v4M22 10v4"/>'),
  anim: svg('<path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800z"/><path d="M18.500 15.500l.8 2.200 2.200.8-2.200.8-.8 2.200-.8-2.200-2.200-.8 2.200-.8z"/>'),
  chart: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  full: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>'),
  prep: svg('<rect x="3" y="7" width="11" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v7M19 16v6M16 19h6"/>'),
  take: svg('<path d="M3 4h2l2.500 11h11L21 7H6"/><circle cx="9" cy="19.500" r="1.500"/><circle cx="17" cy="19.500" r="1.500"/>'),
  deck: svg('<rect x="6" y="3" width="13" height="17" rx="2"/><path d="M3 7v13a2 2 0 0 0 2 2h10"/>'),
  pin: svg('<path d="M12 21s-7-5.500-7-11a7 7 0 0 1 14 0c0 5.500-7 11-7 11z"/><circle cx="12" cy="10" r="2.500"/>'),
};
