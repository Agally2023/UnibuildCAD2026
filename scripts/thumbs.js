// Draws the template preview pictures once, in a headless browser, and stores them in assets/thumbs.json.
// The app then shows them at once instead of building every template on first visit. Re-run after changing a template:
//   npm run build:web && node scripts/thumbs.js      (serves dist on :8099)
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(process.argv[2] || 'dist'), out = path.join(__dirname, '../assets/thumbs.json');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
const srv = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, 'index.html'); r.setHeader('Content-Type', T[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); }).listen(8099);
// PNG previews are about 55 KB each; the same picture as WebP is a few KB
async function shrink(pg, data) {
  return pg.evaluate(async d => { const o = {}; for (const [k, v] of Object.entries(d)) { if (v[0] !== 'I') { o[k] = v; continue; } const img = new Image(); img.src = v.slice(1); await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); o[k] = 'I' + c.toDataURL('image/webp', 0.82); } return o; }, data);
}
if (process.argv[3] === 'shrink') (async () => { const b = await chromium.launch(); const pg = await b.newPage(); fs.writeFileSync(out, JSON.stringify(await shrink(pg, JSON.parse(fs.readFileSync(out, 'utf8'))))); console.log('shrunk to', Math.round(fs.statSync(out).size / 1024), 'KB'); await b.close(); srv.close(); })(); else
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] }); const pg = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const count = () => pg.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ucad:thumb2:')).length);
  await pg.goto('http://localhost:8099/'); await pg.waitForSelector('[data-testid="start-mech"]');
  for (const ws of ['mech', 'veh']) {
    await pg.goto('http://localhost:8099/'); await pg.waitForSelector(`[data-testid="start-${ws}"]`); await pg.click(`[data-testid="new-${ws === 'veh' ? 'veh' : 'mech'}"]`);
    let last = -1, same = 0; while (same < 8) { await pg.waitForTimeout(5000); const n = await count(); same = n === last ? same + 1 : 0; last = n; console.log(ws, n); }
  }
  const data = await pg.evaluate(() => { const o = {}; for (const k of Object.keys(localStorage)) if (k.startsWith('ucad:thumb2:')) o[k.slice('ucad:thumb2:'.length)] = localStorage.getItem(k); return o; });
  fs.writeFileSync(out, JSON.stringify(await shrink(pg, data))); console.log('saved', Object.keys(data).length, 'previews,', Math.round(fs.statSync(out).size / 1024), 'KB'); await b.close(); srv.close();
})();
