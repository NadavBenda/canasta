const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(), p = await b.newPage();
  for (const n of [192, 512]) { await p.setViewportSize({ width: n, height: n });
    await p.setContent('<body style="margin:0"><svg width="' + n + '" height="' + n + '" viewBox="0 0 100 100"><rect width="100" height="100" fill="#14532d"/><g transform="rotate(-10 42 52)"><rect x="20" y="20" width="42" height="60" rx="6" fill="#fff" stroke="#333"/><path transform="translate(27 34) scale(1.2)" d="M12 22C6 17 1.5 13 1.5 8A5.500 5.500 0 0 1 12 5.500 5.500 5.500 0 0 1 22.500 8C22.500 13 18 17 12 22z" fill="#c8102e"/></g><g transform="rotate(10 60 52)"><rect x="42" y="22" width="42" height="60" rx="6" fill="#ead9ff" stroke="#333"/><path transform="translate(49 36) scale(1.2)" d="M12 1.500l3.200 7 7.600.8-5.700 5.100 1.600 7.500L12 18.100l-6.700 3.800 1.600-7.500L1.200 9.300l7.600-.8z" fill="#7a1fa2"/></g></svg>');
    await p.screenshot({ path: 'public/icon-' + n + '.png' }); }
  await b.close(); })();
