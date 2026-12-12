import fs from 'node:fs';
const W = 720, H = 420, m = { l: 64, r: 150, t: 20, b: 52 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
const X0 = -1500, X1 = 3000, Y0 = -1500, Y1 = 12500;
const X = x => m.l + (x - X0) / (X1 - X0) * iw, Y = y => m.t + ih - (Math.min(Y1, Math.max(Y0, y)) - Y0) / (Y1 - Y0) * ih;
const pw = (a, p) => g => g + a * 1000 * Math.pow(Math.max(0, g) / 1000, p), ex = l => g => (Math.exp(l * g / 1000) - 1) * 1000 / l;
const S = [
  { name: 'לינארית: "קשה" (בלי נועזות)', short: 'לינארית', col: '#8a8880', dash: true, f: g => g },
  { name: 'מעריכית λ=0.6, הניסיון הראשון (מחיר 188 לסיבוב, ובלי יותר סיבובים גדולים)', short: 'מעריכית 0.6', col: 'var(--s5)', f: ex(0.6) },
  { name: 'α=0.5, p=1.5 (בלי מחיר, יותר סיבובים גדולים; מומלץ)', short: 'α0.5 p1.5', col: 'var(--s3)', f: pw(0.5, 1.5) },
  { name: 'α=1, p=1.5 (מחיר 83 לסיבוב)', short: 'α1 p1.5', col: 'var(--s1)', f: pw(1, 1.5) },
  { name: 'α=1, p=2 (מחיר 55 לסיבוב)', short: 'α1 p2', col: 'var(--s2)', f: pw(1, 2) },
];
let g = '';
for (let y = Y0; y <= Y1; y += 1500) g += `<line x1="${m.l}" x2="${m.l + iw}" y1="${Y(y)}" y2="${Y(y)}" class="grid"/><text x="${m.l - 8}" y="${Y(y) + 4}" class="tick" text-anchor="end">${y.toLocaleString('en')}</text>`;
for (let x = X0; x <= X1; x += 500) g += `<text x="${X(x)}" y="${m.t + ih + 18}" class="tick" text-anchor="middle">${x.toLocaleString('en')}</text>`;
g += `<line x1="${X(0)}" x2="${X(0)}" y1="${m.t}" y2="${m.t + ih}" class="axis"/><line x1="${m.l}" x2="${m.l + iw}" y1="${Y(0)}" y2="${Y(0)}" class="axis"/>`;
g += `<text x="${m.l + iw / 2}" y="${H - 8}" class="lab" text-anchor="middle">רווח בנקודות (g): כמה המהלך נותן יותר מהרגיל</text><text x="16" y="${m.t + ih / 2}" class="lab" text-anchor="middle" transform="rotate(-90 16 ${m.t + ih / 2})">הערך בעיני הבוט, u(g)</text>`;
const ends = [];
for (const s of S) { const pts = []; for (let x = X0; x <= X1; x += 25) pts.push(`${X(x)},${Y(s.f(x))}`);
  g += `<polyline points="${pts.join(' ')}" fill="none" stroke="${s.col}" stroke-width="2" ${s.dash ? 'stroke-dasharray="6 4"' : ''}/>`;
  const y = s.f(X1); ends.push({ y: Y(y), t: s.short, v: Math.round(y) });
  for (let x = -1000; x <= 3000; x += 500) g += `<circle cx="${X(x)}" cy="${Y(s.f(x))}" r="5" fill="transparent"><title>${s.name}: u(${x}) = ${Math.round(s.f(x)).toLocaleString('en')}</title></circle>`; }
ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);
for (const e of ends) g += `<text x="${m.l + iw + 8}" y="${e.y + 4}" class="dl">${e.t} (${e.v.toLocaleString('en')})</text>`;
const tbl = `<table><tr><th>g</th>${S.map(s => `<th>${s.short}</th>`).join('')}</tr>${[-1000, 0, 500, 1000, 2000, 3000].map(x => `<tr><td>${x.toLocaleString('en')}</td>${S.map(s => `<td>${Math.round(s.f(x)).toLocaleString('en')}</td>`).join('')}</tr>`).join('')}</table>`;
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>פונקציות התועלת של השאפתני</title><style>
.viz-root{color-scheme:light;--surface:#fcfcfb;--text-primary:#0b0b0b;--text-secondary:#52514e;--grid:#e6e4de;--s1:#2a78d6;--s2:#eb6834;--s3:#1baf7a;--s4:#eda100;--s5:#e87ba4}
@media (prefers-color-scheme:dark){.viz-root{color-scheme:dark;--surface:#1a1a19;--text-primary:#f0efec;--text-secondary:#c3c2b7;--grid:#34332f;--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#c98500;--s5:#d55181}}
body{margin:0;background:var(--surface)}.viz-root{font-family:Arial,Helvetica,sans-serif;background:var(--surface);color:var(--text-primary);padding:18px 22px;max-width:780px;margin:auto}
h1{font-size:20px;margin:0 0 4px}.sub{color:var(--text-secondary);font-size:13px;margin:0 0 8px;line-height:1.45}svg{width:100%;height:auto;direction:ltr}
.grid{stroke:var(--grid)}.axis{stroke:var(--text-secondary)}.tick{fill:var(--text-secondary);font-size:11px}.lab{fill:var(--text-secondary);font-size:12px}.dl{fill:var(--text-primary);font-size:11.5px;font-weight:700}
.legend{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--text-secondary);margin:6px 0}.legend i{display:inline-block;width:14px;height:3px;margin-inline-end:6px;vertical-align:3px}
table{border-collapse:collapse;font-size:12px;margin-top:8px;color:var(--text-secondary)}td,th{border-bottom:1px solid var(--grid);padding:3px 8px;text-align:center}th{color:var(--text-primary)}
</style></head><body><div class="viz-root"><h1>פונקציות התועלת שנבדקו ל"קשה ושאפתני"</h1><p class="sub">כמה שווה רווח של g נקודות בעיני הבוט. הקו המקווקו הוא "קשה" (u=g). המעריכית מתחת לאפס שטוחה מקו ישר: הפסד "כואב" לה פחות מערכו. פונקציות החזקה זהות לקו הישר בהפסדים, ומעליו ברווחים.</p>
<div class="legend">${S.map(s => `<span><i style="background:${s.col}"></i>${s.name}</span>`).join('')}</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="פונקציות תועלת">${g}</svg>${tbl}</div></body></html>`;
fs.writeFileSync('./bold-utility.html', html);
