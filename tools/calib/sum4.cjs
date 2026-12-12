// Summary per (a, p): cost in points, and how the distribution of round scores moved (bold vs hard)
const fs = require('fs'), dir = __dirname + '/' + (process.argv[2] || 'out3'), T = [1000, 1500, 2000, 2500, 3000];
for (const f of fs.readdirSync(dir).filter(f => f.startsWith('c_')).sort()) {
  const R = fs.readFileSync(dir + '/' + f, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); if (!R.length) continue;
  const n = R.length, d = R.map(r => r.A - r.B), m = d.reduce((s, x) => s + x, 0) / n, se = Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / n / n);
  const pc = (k, t) => (100 * R.filter(r => r[k] >= t).length / n).toFixed(1), avg = k => (R.reduce((s, r) => s + r[k], 0) / n).toFixed(3);
  console.log(`a=${R[0].a} p=${R[0].p}: ${n} rounds | bold minus hard ${Math.round(m)} ± ${Math.round(se)}`);
  console.log('   rounds at or above ' + T.map(t => `${t}: ${pc('A', t)}% vs ${pc('B', t)}%`).join(' | '));
  console.log(`   negative: ${(100 * R.filter(r => r.A < 0).length / n).toFixed(1)}% vs ${(100 * R.filter(r => r.B < 0).length / n).toFixed(1)}% | rising canastas ${avg('As')} vs ${avg('Bs')} | red ${avg('Ac')} vs ${avg('Bc')} | went out ${(100 * R.filter(r => r.out === 1).length / n).toFixed(0)}% vs ${(100 * R.filter(r => r.out === 2).length / n).toFixed(0)}%`);
}
