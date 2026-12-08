import fs from 'node:fs';
const F = JSON.parse(fs.readFileSync('/tmp/exp/fitpool.json')), C = {};
for (const f of fs.readdirSync('/tmp/exp').filter(f => f.startsWith('curves-'))) { const o = JSON.parse(fs.readFileSync('/tmp/exp/' + f)); const k = Object.keys(o.recall)[0]; C[k] = { recall: o.recall[k], falseRate: o.falseRate[k], roc: o.roc[k], budgets: o.budgets }; }
const MS = 0.61, secs = C.none.budgets.map(b => b * MS / 1000);
const S = [ // fixed order: identity follows the method
  { k: 'none', name: 'בלי סינון (היום). הופדינג וברנשטיין יוצאים זהים', short: 'בלי סינון', col: 'var(--s1)' },
  { k: 'z=1', name: 'סינון, חסם נורמלי z=1', short: 'z=1', col: 'var(--s2)' },
  { k: 'z=1.5', name: 'סינון, חסם נורמלי z=1.5', short: 'z=1.5', col: 'var(--s3)' },
  { k: 'z=2', name: 'סינון, חסם נורמלי z=2', short: 'z=2', col: 'var(--s4)' },
  { k: 'z=3', name: 'סינון, חסם נורמלי z=3', short: 'z=3', col: 'var(--s5)' },
];
const W = 720, H = 400, m = { l: 64, r: 120, t: 24, b: 52 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
const fmt = (x, d = 0) => x.toFixed(d);
function axes(xs, ys, xl, yl, xfmt, yfmt) {
  const X = v => m.l + (v - xs[0]) / (xs[1] - xs[0]) * iw, Y = v => m.t + ih - (v - ys[0]) / (ys[1] - ys[0]) * ih;
  let g = '';
  for (const t of ys[2]) g += `<line x1="${m.l}" x2="${m.l + iw}" y1="${Y(t)}" y2="${Y(t)}" class="grid"/><text x="${m.l - 8}" y="${Y(t) + 4}" class="tick" text-anchor="end">${yfmt(t)}</text>`;
  for (const t of xs[2]) g += `<text x="${X(t)}" y="${m.t + ih + 18}" class="tick" text-anchor="middle">${xfmt(t)}</text>`;
  g += `<line x1="${m.l}" x2="${m.l + iw}" y1="${m.t + ih}" y2="${m.t + ih}" class="axis"/>`;
  g += `<text x="${m.l + iw / 2}" y="${H - 10}" class="lab" text-anchor="middle">${xl}</text><text x="16" y="${m.t + ih / 2}" class="lab" text-anchor="middle" transform="rotate(-90 16 ${m.t + ih / 2})">${yl}</text>`;
  return { X, Y, g };
}
const legend = items => `<div class="legend">${items.map(s => `<span><i style="background:${s.col}"></i>${s.name}</span>`).join('')}</div>`;
// 1. distribution of the paired difference
function chart1() {
  const { edges, hist } = F, lo = Math.log10(2e-8), hi = Math.log10(5e-3);
  const a = axes([-6000, 6000, [-6000, -4000, -2000, 0, 2000, 4000, 6000]], [lo, hi, [-7, -6, -5, -4, -3]], 'ההפרש בנקודות בסוף הסיבוב: המהלך הטוב פחות מהלך אחר, על אותה חלוקה', 'צפיפות (סולם לוגריתמי)', v => v.toLocaleString('en'), v => `10^${v}`);
  const Y = v => a.Y(Math.max(lo, Math.log10(Math.max(v, 1e-12))));
  let bars = '';
  hist.forEach((h, i) => { if (!h) return; const x0 = a.X(edges[i]) + 1, x1 = a.X(edges[i + 1]) - 1; bars += `<rect x="${x0}" y="${Y(h)}" width="${Math.max(1, x1 - x0)}" height="${m.t + ih - Y(h)}" rx="1" class="bar"><title>${edges[i]} עד ${edges[i + 1]}: ${(h * 100).toExponential(1)}% לנקודה</title></rect>`; });
  const nz = 1 - F.zeros, nd = (x, mu, s) => Math.exp(-0.5 * ((x - mu) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
  const lg = x => { const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lg(1 - x); x -= 1; let s = c[0]; const t = x + g + 0.5; for (let i = 1; i < 9; i++) s += c[i] / (x + i); return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(s); };
  const td = x => Math.exp(lg((F.t.nu + 1) / 2) - lg(F.t.nu / 2) - 0.5 * Math.log(F.t.nu * Math.PI * F.t.s ** 2) - (F.t.nu + 1) / 2 * Math.log(1 + ((x - F.t.m) / F.t.s) ** 2 / F.t.nu));
  const W100 = 100, binAvg = f => x => { let s = 0; for (let k = 0; k < 20; k++) s += f(x - W100 / 2 + (k + 0.5) * W100 / 20); return s / 20; }; // average over a bin, as the histogram does
  const curves = [
    { name: `נורמלית אחת (סטיית תקן ${Math.round(F.sd)})`, col: 'var(--s2)', f: binAvg(x => nz * nd(x, F.mean, F.sd)) },
    { name: `t של סטודנט (ν=${F.t.nu})`, col: 'var(--s3)', f: binAvg(x => nz * td(x)) },
    { name: `תערובת: ${Math.round(100 * F.mix.w)}% צרה (σ=${Math.round(F.mix.s1)}) ו-${Math.round(100 * (1 - F.mix.w))}% רחבה (σ=${Math.round(F.mix.s2)})`, col: 'var(--s1)', f: binAvg(x => nz * (F.mix.w * nd(x, F.mix.c, F.mix.s1) + (1 - F.mix.w) * nd(x, F.mix.c, F.mix.s2))) },
  ];
  let lines = '';
  for (const c of curves) { const pts = []; for (let x = -5950; x <= 5950; x += 100) pts.push(`${a.X(x)},${Y(c.f(x))}`); lines += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c.col}" stroke-width="2" stroke-linejoin="round"><title>${c.name}</title></polyline>`; }
  const zx = a.X(0), zy = Y(hist[60]);
  const ann = `<text x="${zx + 10}" y="${zy + 4}" class="ann">← ${Math.round(100 * F.zeros)}% מהחלוקות: הפרש 0 בדיוק</text>`;
  return `<h2>1. איך מתפלג ההפרש בין שני מהלכים על אותה חלוקה</h2><p class="sub">${F.n.toLocaleString('en')} זוגות (75 רגעי זריקה × כל המהלכים × 2,000 חלוקות). העמודות הן הנתונים, והקווים הם שלוש התפלגויות שהותאמו. ${(100 * F.outside).toFixed(1)}% מחוץ לטווח שמוצג.</p>
  ${legend([{ name: 'הנתונים', col: '#b9b7ae' }, ...curves])}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="היסטוגרמה של ההפרש עם התפלגויות מותאמות">${a.g}${bars}${lines}${ann}</svg>
  <table><tr><th>התפלגות</th><th>log-likelihood לנקודה (גבוה יותר = מתאים יותר)</th></tr><tr><td>נורמלית</td><td>${fmt(F.ll.normal, 3)}</td></tr><tr><td>t של סטודנט</td><td>${fmt(F.ll.t, 3)}</td></tr><tr><td>תערובת שתי נורמליות</td><td>${fmt(F.ll.mix, 3)}</td></tr></table>`;
}
// 2. bad throws caught vs thinking time
function chart2() {
  const a = axes([0, 6.5, [0, 1, 2, 3, 4, 5, 6]], [0, 0.85, [0, .2, .4, .6, .8]], 'זמן חשיבה של המאמן לפני שזרקת (שניות)', 'זריקות גרועות שהמאמן העיר עליהן', v => v, v => Math.round(v * 100) + '%');
  let g = ''; const ends = [];
  for (const s of S) {
    const r = C[s.k].recall, pts = secs.map((t, i) => [a.X(t), a.Y(r[i])]);
    g += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${s.col}" stroke-width="2" stroke-linejoin="round"/>`;
    pts.forEach((p, i) => (g += `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${s.col}" stroke="var(--surface)" stroke-width="2"><title>${s.name}: ${fmt(secs[i], 1)} שנ׳ → ${Math.round(100 * r[i])}% נתפסו, ${fmt(100 * C[s.k].falseRate[i], 1)}% אזעקות שווא</title></circle>`));
    ends.push({ y: pts[pts.length - 1][1], x: pts[pts.length - 1][0], t: s.short });
  }
  ends.sort((p, q) => p.y - q.y); for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14); // labels never overlap
  for (const e of ends) g += `<text x="${e.x + 10}" y="${e.y + 4}" class="dl">${e.t}</text>`;
  const rows = S.map(s => `<tr><td>${s.short}</td>${C[s.k].recall.map((r, i) => `<td>${Math.round(100 * r)}% <small>(${fmt(100 * C[s.k].falseRate[i], 1)}%)</small></td>`).join('')}</tr>`).join('');
  return `<h2>2. כמה זריקות גרועות המאמן תופס, לפי זמן החשיבה</h2><p class="sub">"גרועה": גרועה ב-150 נקודות ומעלה מהטובה, לפי 1,000 חלוקות נפרדות שהמאמן לא ראה. כלל ההערה: רווח 80 ומעלה, ובטוח פי 2 מהרעש (רמה "רגיל"). בטבלה, בסוגריים: אזעקות שווא (הערה על זריקה שגרועה בפחות מ-40).</p>
  ${legend(S)}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="שיעור תפיסה מול זמן חשיבה">${a.g}${g}</svg>
  <table><tr><th>חסם</th>${secs.map(t => `<th>${fmt(t, 1)} שנ׳</th>`).join('')}</tr>${rows}</table>`;
}
// 3. ROC at ~2 s
function chart3() {
  const a = axes([0, 0.5, [0, .1, .2, .3, .4, .5]], [0, 1, [0, .2, .4, .6, .8, 1]], 'אזעקות שווא: הערה על זריקה שגרועה בפחות מ-40 נקודות', 'זריקות גרועות שנתפסו', v => Math.round(v * 100) + '%', v => Math.round(v * 100) + '%');
  let g = '';
  for (const s of S) {
    const r = C[s.k].roc.slice().sort((x, y) => x.fpr - y.fpr), pts = r.map(p => [a.X(Math.min(p.fpr, 0.5)), a.Y(p.tpr), p]);
    g += `<polyline points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="${s.col}" stroke-width="2" stroke-linejoin="round"/>`;
    pts.forEach(p => (g += `<circle cx="${p[0]}" cy="${p[1]}" r="${p[2].zc === 2 ? 6 : 3.5}" fill="${s.col}" stroke="var(--surface)" stroke-width="2"><title>${s.name}, סף הערה z>${p[2].zc}: ${Math.round(100 * p[2].tpr)}% נתפסו, ${fmt(100 * p[2].fpr, 1)}% אזעקות שווא</title></circle>`));
  }
  return `<h2>3. עקומת ROC, בזמן חשיבה של כ-2 שניות</h2><p class="sub">כל נקודה היא סף אחר להערה (כמה פעמים הרעש צריך להיות קטן מהרווח). הנקודה הגדולה בכל קו היא הסף שהמאמן משתמש בו היום (פי 2). ככל שהקו גבוה ושמאלי יותר, כך טוב יותר.</p>
  ${legend(S)}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="עקומות ROC">${a.g}${g}</svg>`;
}
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>המאמן: התפלגות, זמן חשיבה ו-ROC</title><style>
.viz-root{color-scheme:light;--surface:#fcfcfb;--text-primary:#0b0b0b;--text-secondary:#52514e;--grid:#e6e4de;--s1:#2a78d6;--s2:#eb6834;--s3:#1baf7a;--s4:#eda100;--s5:#e87ba4}
@media (prefers-color-scheme:dark){.viz-root{color-scheme:dark;--surface:#1a1a19;--text-primary:#f0efec;--text-secondary:#c3c2b7;--grid:#34332f;--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#c98500;--s5:#d55181}}
body{margin:0;background:var(--surface);font-family:Arial,Helvetica,sans-serif}.viz-root{background:var(--surface);color:var(--text-primary);padding:18px 22px;max-width:760px}
h1{font-size:22px;margin:0 0 6px}h2{font-size:17px;margin:26px 0 4px}.sub{color:var(--text-secondary);font-size:13px;margin:0 0 8px;line-height:1.45}
svg{width:100%;height:auto;direction:ltr}.grid{stroke:var(--grid);stroke-width:1}.axis{stroke:var(--text-secondary);stroke-width:1}.tick{fill:var(--text-secondary);font-size:11px}.lab{fill:var(--text-secondary);font-size:12px}
.dl{fill:var(--text-primary);font-size:12px;font-weight:700}.ann{fill:var(--text-primary);font-size:12px}.bar{fill:#b9b7ae}
.legend{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:12px;color:var(--text-secondary);margin:4px 0}.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-inline-end:5px;vertical-align:-2px}
table{border-collapse:collapse;font-size:12px;margin-top:6px;color:var(--text-secondary)}td,th{border-bottom:1px solid var(--grid);padding:3px 7px;text-align:center}th{color:var(--text-primary)}small{opacity:.75}
</style></head><body><div class="viz-root"><h1>המאמן: מה מלמדות 1.5 מיליון הדמיות</h1><p class="sub">75 רגעי זריקה ממשחקים מדומים. בכל אחד שוחקה כל זריקה אפשרית על 2,000 חלוקות של הקלפים הנסתרים, עד סוף הסיבוב. הדמיה אחת אורכת כ-0.6 אלפיות שנייה. מעבירים את העכבר על נקודה כדי לראות את המספרים.</p>
${chart1()}${chart2()}${chart3()}</div></body></html>`;
fs.writeFileSync('./coach-race.html', html); console.log('ok');
