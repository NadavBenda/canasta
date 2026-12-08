// The write-up page: what was done to the coach, with the evidence. Reads the experiment outputs in /tmp/exp.
import fs from 'node:fs';
const F = JSON.parse(fs.readFileSync('/tmp/exp/fitpool.json')), C = {};
for (const f of fs.readdirSync('/tmp/exp').filter(f => f.startsWith('curves-'))) { const o = JSON.parse(fs.readFileSync('/tmp/exp/' + f)); const k = Object.keys(o.recall)[0]; C[k] = { recall: o.recall[k], falseRate: o.falseRate[k], roc: o.roc[k], budgets: o.budgets }; }
const LD = k => JSON.parse(fs.readFileSync(`/tmp/exp/trunc-long${k}.json`)), U = LD('uniformfull'), TR = { times: U.times, series: { before: U.series.full } };
for (const k of ['full', '8', '16', '24', '32', '48']) TR.series[k] = LD(k).series[k];
const T1 = i => TR.times.indexOf(i), rr = (k, t) => TR.series[k].recall[T1(t)];
const MS = 0.61, secs = C.none.budgets.map(b => b * MS / 1000);
const W = 720, H = 360, m = { l: 60, r: 110, t: 18, b: 50 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
const pct = v => Math.round(v * 100) + '%';
function frame(xs, ys, xl, yl, xf, yf) {
  const X = v => m.l + (v - xs[0]) / (xs[1] - xs[0]) * iw, Y = v => m.t + ih - (v - ys[0]) / (ys[1] - ys[0]) * ih; let g = '';
  for (const t of ys[2]) g += `<line x1="${m.l}" x2="${m.l + iw}" y1="${Y(t)}" y2="${Y(t)}" class="grid"/><text x="${m.l - 8}" y="${Y(t) + 4}" class="tick" text-anchor="end">${yf(t)}</text>`;
  for (const t of xs[2]) g += `<text x="${X(t)}" y="${m.t + ih + 18}" class="tick" text-anchor="middle">${xf(t)}</text>`;
  g += `<line x1="${m.l}" x2="${m.l + iw}" y1="${m.t + ih}" y2="${m.t + ih}" class="axis"/><text x="${m.l + iw / 2}" y="${H - 8}" class="lab" text-anchor="middle">${xl}</text><text x="14" y="${m.t + ih / 2}" class="lab" text-anchor="middle" transform="rotate(-90 14 ${m.t + ih / 2})">${yl}</text>`;
  return { X, Y, g };
}
function lines(fr, series, tip) { // series: {name, short, col, pts:[[x,y,extra]]}
  let g = ''; const ends = [];
  for (const s of series) {
    const P = s.pts.map(([x, y, e]) => [fr.X(x), fr.Y(y), x, y, e]);
    g += `<polyline points="${P.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="${s.col}" stroke-width="2" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
    for (const p of P) g += `<circle cx="${p[0]}" cy="${p[1]}" r="${p[4]?.big ? 6 : 4}" fill="${s.col}" stroke="var(--surface)" stroke-width="2"><title>${tip(s, p[2], p[3], p[4])}</title></circle>`;
    const L = P[P.length - 1]; ends.push({ x: L[0], y: L[1], t: s.short });
  }
  ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
  for (const e of ends) g += `<text x="${e.x + 10}" y="${e.y + 4}" class="dl">${e.t}</text>`;
  return g;
}
const legend = items => `<div class="legend">${items.map(s => `<span><i style="background:${s.col}"></i>${s.name}</span>`).join('')}</div>`;
const svg = (body, label) => `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${body}</svg>`;
// numbers for the summary
const at = (k, t) => { const i = secs.findIndex(s => Math.abs(s - t) < 0.06); return C[k].recall[i]; };

// chart: catch rate vs time
function chartStages() {
  const fr = frame([0, 10.5, [0, 2, 4, 6, 8, 10]], [0, 1, [0, .2, .4, .6, .8, 1]], 'זמן החשיבה של המאמן (שניות)', 'טעויות שהמאמן תפס', v => v, pct);
  const S = [{ k: 'before', name: 'לפני: כל זריקה על כל חלוקה, עד סוף הסיבוב', short: 'לפני', col: 'var(--s1)' }, { k: 'full', name: 'שלב 1: מרוץ עם חסמי ביטחון', short: 'מרוץ', col: 'var(--s2)' }, { k: '24', name: 'שלב 2: מרוץ + עצירה אחרי 24 מהלכים והערכה נלמדת', short: 'מרוץ + הערכה', col: 'var(--s3)' }];
  return legend(S) + svg(fr.g + lines(fr, S.map(s => ({ ...s, pts: TR.times.map((t, j) => [t, TR.series[s.k].recall[j], { f: TR.series[s.k].falseRate[j], lim: TR.series[s.k].limited[j] }]).filter(p => p[2].lim < 0.5) })), (s, x, y, e) => `${s.name}: ${x} שנ׳ → ${pct(y)} נתפסו, ${(100 * e.f).toFixed(1)}% אזעקות שווא`), 'שלושת השלבים');
}
function chartRoc1() {
  const fr = frame([0, 0.3, [0, .1, .2, .3]], [0, 1, [0, .2, .4, .6, .8, 1]], 'אזעקות שווא (הערה על זריקה טובה)', 'טעויות שנתפסו', pct, pct);
  const S = [{ k: 'before', name: 'לפני', short: 'לפני', col: 'var(--s1)' }, { k: 'full', name: 'מרוץ', short: 'מרוץ', col: 'var(--s2)' }, { k: '24', name: 'מרוץ + הערכה', short: 'מרוץ + הערכה', col: 'var(--s3)' }];
  return legend(S) + svg(fr.g + lines(fr, S.map(s => ({ ...s, pts: TR.series[s.k].roc.slice().sort((a, b) => a.fpr - b.fpr).filter(p => p.fpr <= 0.3).map(p => [p.fpr, p.tpr, { big: p.zc === 2, zc: p.zc }]) })), (s, x, y, e) => `${s.name}, סף z>${e.zc}: ${pct(y)} נתפסו, ${(100 * x).toFixed(1)}% אזעקות שווא`), 'ROC בשנייה אחת');
}
function chartTime() {
  const fr = frame([0, 6.5, [0, 1, 2, 3, 4, 5, 6]], [0, 0.85, [0, .2, .4, .6, .8]], 'זמן החשיבה של המאמן (שניות)', 'טעויות שהמאמן תפס', v => v, pct);
  const S = [{ k: 'none', name: 'לפני: כל מהלך בכל חלוקה (גם חסמי הופדינג וברנשטיין לא פוסלים כלום)', short: 'לפני', col: 'var(--s1)' }, { k: 'z=1.5', name: 'אחרי: מרוץ עם חסם נורמלי z=1.5', short: 'אחרי', col: 'var(--s2)' }];
  return legend(S) + svg(frame([0, 6.5, [0, 1, 2, 3, 4, 5, 6]], [0, 0.85, [0, .2, .4, .6, .8]], 'זמן החשיבה של המאמן (שניות)', 'טעויות שהמאמן תפס', v => v, pct).g + lines(fr, S.map(s => ({ ...s, pts: secs.map((t, i) => [t, C[s.k].recall[i], { f: C[s.k].falseRate[i] }]) })), (s, x, y, e) => `${s.short}: ${x.toFixed(1)} שנ׳ → ${pct(y)} נתפסו, ${(100 * e.f).toFixed(1)}% אזעקות שווא`), 'שיעור תפיסה מול זמן');
}
function chartRoc() {
  const fr = frame([0, 0.45, [0, .1, .2, .3, .4]], [0, 1, [0, .2, .4, .6, .8, 1]], 'אזעקות שווא (הערה על זריקה טובה)', 'טעויות שנתפסו', pct, pct);
  const S = [{ k: 'none', name: 'לפני', short: 'לפני', col: 'var(--s1)' }, { k: 'z=1.5', name: 'אחרי', short: 'אחרי', col: 'var(--s2)' }];
  return legend(S) + svg(fr.g + lines(fr, S.map(s => ({ ...s, pts: C[s.k].roc.slice().sort((a, b) => a.fpr - b.fpr).filter(p => p.fpr <= 0.45).map(p => [p.fpr, p.tpr, { big: p.zc === 2, zc: p.zc }]) })), (s, x, y, e) => `${s.name}, סף z>${e.zc}: ${pct(y)} נתפסו, ${(100 * x).toFixed(1)}% אזעקות שווא`), 'ROC');
}
function chartDist() {
  const { edges, hist } = F, lo = Math.log10(2e-8), hi = Math.log10(5e-3);
  const fr = frame([-6000, 6000, [-6000, -3000, 0, 3000, 6000]], [lo, hi, [-7, -6, -5, -4, -3]], 'ההפרש בנקודות בסוף הסיבוב בין שתי זריקות, על אותה חלוקה', 'צפיפות (לוגריתמי)', v => v.toLocaleString('en'), v => `10^${v}`);
  const Y = v => fr.Y(Math.max(lo, Math.log10(Math.max(v, 1e-12)))); let g = '';
  hist.forEach((h, i) => { if (h) { const x0 = fr.X(edges[i]) + 1, x1 = fr.X(edges[i + 1]) - 1; g += `<rect x="${x0}" y="${Y(h)}" width="${Math.max(1, x1 - x0)}" height="${m.t + ih - Y(h)}" class="bar"><title>${edges[i]}..${edges[i + 1]}</title></rect>`; } });
  const nz = 1 - F.zeros, nd = (x, s) => Math.exp(-0.5 * (x / s) ** 2) / (s * Math.sqrt(2 * Math.PI)), avg = f => x => { let s = 0; for (let k = 0; k < 20; k++) s += f(x - 50 + (k + 0.5) * 5); return s / 20; };
  const cs = [{ name: `נורמלית אחת`, col: 'var(--s1)', f: avg(x => nz * nd(x - F.mean, F.sd)) }, { name: `תערובת: ${Math.round(100 * F.zeros)}% אפס בדיוק, ${Math.round(100 * nz * F.mix.w)}% הפרש קטן (σ≈${Math.round(F.mix.s1)}), ${Math.round(100 * nz * (1 - F.mix.w))}% משחק אחר (σ≈${Math.round(F.mix.s2)})`, col: 'var(--s2)', f: avg(x => nz * (F.mix.w * nd(x, F.mix.s1) + (1 - F.mix.w) * nd(x, F.mix.s2))) }];
  for (const c of cs) { const pts = []; for (let x = -5950; x <= 5950; x += 100) pts.push(`${fr.X(x)},${Y(c.f(x))}`); g += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c.col}" stroke-width="2"/>`; }
  return legend([{ name: 'נתונים', col: '#b9b7ae' }, ...cs]) + svg(fr.g + g, 'התפלגות ההפרש');
}
function chartTrunc() {
  if (!TR) return '<p class="sub">(התוצאות עוד בהרצה)</p>';
  const keys = ['full', '8', '16', '24', '32', '48'], cols = ['var(--s2)', 'var(--s1)', 'var(--s4)', 'var(--s3)', 'var(--s5)', 'var(--s7)'];
  const name = k => (k === 'full' ? 'עד סוף הסיבוב' : `עצירה אחרי ${k} מהלכים + הערכה${k === '24' ? ' (נבחר)' : ''}`), short = k => (k === 'full' ? 'מלא' : `${k}`);
  const fr = frame([0, 10.5, [0, 2, 4, 6, 8, 10]], [0, 1, [0, .2, .4, .6, .8, 1]], 'זמן החשיבה של המאמן (שניות)', 'טעויות שהמאמן תפס', v => v, pct);
  const S = keys.map((k, i) => ({ name: name(k), short: short(k), col: cols[i], pts: TR.times.map((t, j) => [t, TR.series[k].recall[j], { f: TR.series[k].falseRate[j], lim: TR.series[k].limited[j] }]).filter(p => p[2].lim < 0.5) }));
  return legend(S) + svg(fr.g + lines(fr, S, (s, x, y, e) => `${s.name}: ${x} שנ׳ → ${pct(y)} נתפסו, ${(100 * e.f).toFixed(1)}% אזעקות שווא`), 'השוואת הדמיות מקוצרות');
}
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>מאמן קנסטה: החלטות בזמן אמת מתוך הדמיות רועשות</title><style>
.viz-root{color-scheme:light;--surface:#fcfcfb;--text-primary:#0b0b0b;--text-secondary:#52514e;--grid:#e6e4de;--s1:#2a78d6;--s2:#eb6834;--s3:#1baf7a;--s4:#eda100;--s5:#e87ba4;--s6:#008300;--s7:#6250d6;--tile:#f1efea}
@media (prefers-color-scheme:dark){.viz-root{color-scheme:dark;--surface:#1a1a19;--text-primary:#f0efec;--text-secondary:#c3c2b7;--grid:#34332f;--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#c98500;--s5:#d55181;--s6:#0ca30c;--s7:#9085e9;--tile:#262624}}
body{margin:0;background:var(--surface)}.viz-root{font-family:Arial,Helvetica,sans-serif;background:var(--surface);color:var(--text-primary);padding:22px 26px;max-width:780px;margin:auto;line-height:1.55}
h1{font-size:25px;margin:0 0 4px}h2{font-size:18px;margin:28px 0 6px}p{margin:6px 0;font-size:14.5px}.sub{color:var(--text-secondary);font-size:13px}
.tiles{display:flex;gap:10px;flex-wrap:wrap;margin:16px 0}.tile{flex:1;min-width:150px;background:var(--tile);border-radius:12px;padding:12px 14px}.tile b{display:block;direction:ltr;text-align:right;unicode-bidi:isolate;font-size:26px;font-variant-numeric:tabular-nums}.tile span{font-size:12.5px;color:var(--text-secondary)}
svg{width:100%;height:auto;direction:ltr}.grid{stroke:var(--grid)}.axis{stroke:var(--text-secondary)}.tick{fill:var(--text-secondary);font-size:11px}.lab{fill:var(--text-secondary);font-size:12px}.dl{fill:var(--text-primary);font-size:12px;font-weight:700}.bar{fill:#b9b7ae}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:var(--text-secondary);margin:4px 0}.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-inline-end:5px;vertical-align:-2px}
ul{margin:4px 0;padding-inline-start:20px;font-size:14.5px}code{background:var(--tile);padding:0 4px;border-radius:4px}
</style></head><body><div class="viz-root">
<h1>מאמן קנסטה: החלטות בזמן אמת מתוך הדמיות רועשות</h1>
<p class="sub">משחק קנסטה לטלפון עם "מאמן" שמעיר לשחקן ברגע שהוא זורק קלף, אם הייתה זריקה טובה יותר ולמה. הדף מסכם איך שיפרתי את דיוק המאמן בעזרת חסמי ביטחון סטטיסטיים, ואיך מדדתי את השיפור.</p>
<div class="tiles"><div class="tile"><b>${pct(rr('before', 1))} → ${pct(rr('24', 1))}</b><span>טעויות שהמאמן תופס אחרי שנייה אחת של חשיבה</span></div><div class="tile"><b>${pct(rr('before', 0.5))} → ${pct(rr('24', 0.5))}</b><span>אחרי חצי שנייה</span></div><div class="tile"><b>≤ 2%</b><span>אזעקות שווא, כמו קודם</span></div><div class="tile"><b>~4M</b><span>הדמיות בניסויים</span></div></div>
<h2>בקצרה</h2><p>השיפור נעשה בשני שלבים, וכל אחד מהם נבדק מול "אמת" שהמאמן לא ראה. (1) <b>מרוץ עם חסמי ביטחון</b>: מפסיקים לבדוק זריקות שכבר ברור שהן גרועות. (2) <b>הדמיות מקוצרות עם פונקציית ערך נלמדת</b>: עוצרים כל הדמיה אחרי 24 מהלכים ומעריכים את המצב, במקום לשחק עד סוף הסיבוב. יחד, המאמן תופס פי 2.5 יותר טעויות בשנייה אחת, באותה רמה של אזעקות שווא.</p>
${chartStages()}<p class="sub">אותם 30 רגעי זריקה לכל שלוש השיטות. קו נגמר כשהשיטה היתה צריכה יותר חלוקות ממה שנשמר (5,000 לכל רגע); מהירות של כ-1,650 הדמיות מלאות בשנייה.</p>
<h2>הבעיה</h2>
<p>המאמן לא רואה את הקלפים של האחרים. לכן הוא מגריל אלפי חלוקות שמתאימות למה שהשחקן ראה, ובכל חלוקה משחק כל זריקה אפשרית עד סוף הסיבוב. הרעש עצום: ההפרש בין שתי זריקות על אותה חלוקה מתפזר עם סטיית תקן של כ-${Math.round(F.sd).toLocaleString('en')} נקודות, בעוד שטעות שכדאי להעיר עליה היא בסדר גודל של 80-150 נקודות. בשיטה הנאיבית צריך כ-600 חלוקות לכל קלף ביד, והזמן הוא רק שנייה-שתיים, בזמן שהשחקן חושב.</p>
<h2>הפתרון</h2>
<ul><li><b>השוואה מזווגת:</b> כל הזריקות משוחקות על אותן חלוקות, וההשוואה היא על ההפרש.</li>
<li><b>מרוץ עם חסמי ביטחון (successive elimination):</b> אחרי 30 חלוקות, כל 5 חלוקות, זריקה שגם החסם העליון של ההפרש שלה מהמובילה שלילי (ממוצע + z·σ/√n &lt; 0) מפסיקה להיבדק. הזמן מתרכז במהלכים הקרובים.</li>
<li><b>השלמה בדיעבד:</b> החלוקות נשמרות. אם השחקן זרק קלף שכבר נפסל, הקלף הזה לבד מורץ על כל החלוקות השמורות (עשיריות שנייה), ואז ניתנת הפסיקה.</li>
<li><b>מדידה חסרת הטיה:</b> מי שנבחר כמנצח מתוך הרבה מהלכים רועשים נראה טוב מהאמת (winner's curse). לכן חצי מהחלוקות בוחרות את המהלך הטוב, והחצי השני מודד בכמה הוא טוב יותר.</li></ul>
<h2>איך מדדתי</h2>
<p>75 רגעי זריקה ממשחקים מדומים. בכל אחד, כל זריקה שוחקה על 2,000 חלוקות. כל שיטה "ראתה" רק 1,000 חלוקות, ו"האמת" חושבה על 1,000 חלוקות אחרות. כך כל שיטה וכל זמן חשיבה נבדקים על אותם נתונים בדיוק, בלי להריץ מחדש. "טעות" היא זריקה גרועה ב-150 נקודות ומעלה מהטובה, ו"אזעקת שווא" היא הערה על זריקה שגרועה בפחות מ-40.</p>
<h2>שלב 1, לבד: מרוץ מול בדיקה של הכול</h2><p class="sub">ניסוי נפרד ורחב יותר: 75 רגעי זריקה × 2,000 חלוקות, הדמיות מלאות.</p>${chartTime()}
<p class="sub">חסמי הופדינג וברנשטיין תלויים בטווח הערכים (אלפי נקודות). לכן הם רחבים מדי ולא פוסלים אף מהלך: התוצאה שלהם זהה לקו "לפני". חסם נורמלי מתאים כאן כי ההפרש בנוי מחלקים נורמליים (ראו למטה), כך שהממוצע מתכנס מהר.</p>
<h2>למה הרעש נראה כך</h2>${chartDist()}
<p>ההפרש בין שתי זריקות הוא תערובת של שלושה מצבים, וכך הוא גם מתנהג במעקב אחרי כל מהלך במשחק:</p>
<ul><li><b>~21% אפס בדיוק:</b> המשחקים התחברו חזרה. למשל, X עכשיו ו-Y בתור הבא, במקום להפך.</li><li><b>~29% הפרש קטן (±5..±40):</b> אותו משחק, ורק הקלף שנשאר ביד שונה. 100% מההפרשים האלה הם כפולות של 5, כמו ערכי הקלפים.</li><li><b>~50% משחק אחר:</b> קלף עליון אחר משנה החלטה של מישהו, בחציון אחרי 8 מהלכים. מאותו רגע שני המשחקים בלתי תלויים: הפיזור הוא 0.98 מזה של שני משחקים נפרדים.</li></ul>
<h2>שלב 2: לעצור את ההדמיה מוקדם ולהעריך את המצב</h2>
<p>אם רוב הרעש נוצר אחרי שהמשחקים נפרדים, אפשר לעצור כל הדמיה אחרי H מהלכים ולהעריך את המצב במודל נלמד. המודל הוא רגרסיית ridge על 22 מאפייני שולחן: נקודות שכבר ירדו, קנסטות וכמעט-קנסטות, גודל ושווי הידיים, ג׳וקרים, הערמה, הקופה, מי בתור ועוד. הוא אומן על 76 אלף מצבים ממשחק עצמי. הדמיה קצרה זולה פי 2 בערך וגם פחות רועשת, אבל ההערכה מוטה. השאלה היא איפה נקודת האיזון.</p>${chartTrunc()}
<p class="sub">30 רגעי זריקה × 6,000 חלוקות. כל שיטה ראתה 5,000 חלוקות, והאמת חושבה בהדמיות מלאות על 1,000 חלוקות אחרות. עצירה מוקדמת מדי (8 מהלכים) נתקעת, כי ההטיה של ההערכה לא קטנה עם עוד דגימות. עצירה מאוחרת מדי (48 מהלכים) כמעט לא חוסכת זמן. 24 מהלכים היא נקודת האיזון.</p>
<h2>באותה כמות של אזעקות שווא (ROC, שנייה אחת)</h2>${chartRoc1()}
<p class="sub">כל נקודה היא סף אחר להערה, והנקודה הגדולה היא הסף שבשימוש. ב-3% אזעקות שווא נתפסות: ${(() => { const g = (k, f) => { const r = TR.series[k].roc.filter(p => p.fpr <= f).sort((a, b) => b.tpr - a.tpr)[0]; return r ? pct(r.tpr) : '—'; }; return `לפני ${g('before', 0.03)}, מרוץ ${g('full', 0.03)}, מרוץ + הערכה ${g('24', 0.03)}`; })()} מהטעויות.</p>
<h2>מה עוד שווה לציין</h2><ul><li>הכול רץ בזמן אמת על שרת ביתי, ב-worker נפרד, בזמן שהשחקן חושב. ההערה מגיעה פחות משנייה אחרי הזריקה.</li><li>הניסויים בנויים כך שכל שיטה וכל זמן חשיבה נבדקים על אותם נתונים שמורים, עם "אמת" נפרדת. זה מונע בחירה בדיעבד שנשענת על מזל.</li><li>חלק מהרעיונות (מרוץ לפי חסמים, השלמה בדיעבד) הגיעו מהמשתמש, ונבדקו ונמדדו לפני שנכנסו למשחק.</li></ul>
<p class="sub">הקוד והסקריפטים של הניסויים: <code>github.com/NadavBenda/canasta</code>, תיקייה <code>tools/race</code>.</p>
</div></body></html>`;
fs.writeFileSync('./coach-statistics.html', html); console.log('ok');
