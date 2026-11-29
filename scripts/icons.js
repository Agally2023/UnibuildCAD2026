// Draws the PNG icons from assets/brand/icon.svg (run once; the PNGs are committed): node scripts/icons.js
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const svg = fs.readFileSync(path.join(__dirname, '../assets/brand/icon.svg'), 'utf8');
const out = (f) => path.join(__dirname, '..', f);
(async () => {
  const b = await chromium.launch(); const pg = await b.newPage();
  const draw = async (size, file, pad = 0, round = true) => {
    await pg.setViewportSize({ width: size, height: size });
    const inner = round ? svg : svg.replace('rx="104"', 'rx="0"');
    await pg.setContent(`<body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center"><div style="width:${size - pad * 2}px;height:${size - pad * 2}px">${inner.replace('<svg ', '<svg width="100%" height="100%" ')}</div></div>`);
    fs.mkdirSync(path.dirname(out(file)), { recursive: true });
    await pg.screenshot({ path: out(file), omitBackground: true });
  };
  await draw(192, 'assets/pwa/icon-192.png'); await draw(512, 'assets/pwa/icon-512.png'); await draw(512, 'assets/pwa/icon-maskable-512.png', 56, false);
  await draw(1024, 'desktop/build/icon.png');
  for (const [d, n] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) { await draw(n, `android-res/mipmap-${d}/ic_launcher.png`); await draw(n, `android-res/mipmap-${d}/ic_launcher_round.png`); }
  await b.close();
})();
