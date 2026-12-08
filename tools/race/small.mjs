import fs from 'node:fs';
const mean = a => a.reduce((s, x) => s + x, 0) / a.length; const cnt = new Map(); let tot = 0, small = 0, mult5 = 0;
const ratio = [];
for (const f of ['big1.jsonl', 'big2.jsonl', 'big3.jsonl']) for (const l of fs.readFileSync('/tmp/exp/' + f, 'utf8').split('\n')) {
  if (!l.trim()) continue; const p = JSON.parse(l), xs = p.xs.filter(r => r.every(x => x != null)), n = p.cands.length;
  const mu = [...Array(n).keys()].map(i => mean(xs.map(r => r[i]))), b = mu.indexOf(Math.max(...mu));
  const sd = i => { const m = mu[i]; return Math.sqrt(mean(xs.map(r => (r[i] - m) ** 2))); };
  for (let i = 0; i < n; i++) if (i !== b) {
    const d = xs.map(r => r[b] - r[i]);
    for (const x of d) { tot++; if (Math.abs(x) <= 100) { small++; cnt.set(x, (cnt.get(x) || 0) + 1); if (x % 5 === 0) mult5++; } }
    // the wide part: differences beyond 200 points. If the two lines were independent, their spread would be sqrt(sd_b^2 + sd_i^2)
    const wide = d.filter(x => Math.abs(x) > 200), mw = mean(wide), sw = Math.sqrt(mean(wide.map(x => (x - mw) ** 2)));
    if (wide.length > 200) ratio.push(sw / Math.sqrt(sd(b) ** 2 + sd(i) ** 2));
  }
}
const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
console.log(`all differences ${tot}; within ±100 points: ${(100 * small / tot).toFixed(1)}%, of them multiples of 5: ${(100 * mult5 / small).toFixed(2)}%`);
console.log('most common small differences:', top.map(([x, c]) => `${x}:${(100 * c / tot).toFixed(2)}%`).join('  '));
ratio.sort((a, b) => a - b); console.log(`wide part spread / spread expected for two independent games: median ${ratio[ratio.length >> 1].toFixed(2)} [10%-90%: ${ratio[Math.floor(ratio.length * .1)].toFixed(2)}..${ratio[Math.floor(ratio.length * .9)].toFixed(2)}]`);
