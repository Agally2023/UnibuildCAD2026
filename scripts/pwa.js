// Runs after the web export: turns dist/ into an installable, offline-capable app.
// It adds the manifest and icons, links them from index.html, and writes sw.js that stores every file of the build on first visit.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const dist = path.resolve(process.argv[2] || 'dist');
const base = (process.env.EXPO_BASE_URL || '').replace(/\/$/, '');   // e.g. /UnibuildCAD2026 on GitHub Pages, empty elsewhere
fs.cpSync(path.join(__dirname, '../assets/pwa'), path.join(dist, 'pwa'), { recursive: true });
const manifest = {
  name: 'Unibuild CAD', short_name: 'Unibuild', description: 'Mechanical, construction and automotive CAD that works offline.',
  start_url: base + '/', scope: base + '/', display: 'standalone', background_color: '#1f2428', theme_color: '#1f2428',
  icons: [{ src: 'pwa/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'pwa/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: 'pwa/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
};
fs.writeFileSync(path.join(dist, 'manifest.webmanifest'), JSON.stringify(manifest, null, 1));
const idx = path.join(dist, 'index.html'); let html = fs.readFileSync(idx, 'utf8');
if (!html.includes('manifest.webmanifest')) html = html.replace('</head>', `<link rel="manifest" href="${base}/manifest.webmanifest"><link rel="icon" href="${base}/pwa/icon-192.png"><link rel="apple-touch-icon" href="${base}/pwa/icon-192.png"><meta name="theme-color" content="#1f2428"></head>`);
fs.writeFileSync(idx, html);
const files = []; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : files.push(path.relative(dist, p).split(path.sep).join('/')); } })(dist);
const list = files.filter(f => f !== 'sw.js');
fs.writeFileSync(path.join(dist, 'files.json'), JSON.stringify(files.filter(f => f !== 'sw.js' && f !== 'version.json' && f !== 'files.json')));   // what the Windows shell downloads for an update
const h = crypto.createHash('sha1'); for (const f of list) { h.update(f); h.update(fs.readFileSync(path.join(dist, f))); }
// the commit id when built in CI, so the web site, the Windows app and the Android app agree on what 'latest' means
const version = (process.env.GITHUB_SHA || h.digest('hex')).slice(0, 10);
fs.writeFileSync(path.join(dist, 'version.json'), JSON.stringify({ build: version, built: new Date().toISOString() }));
html = fs.readFileSync(idx, 'utf8').replace('</head>', `<meta name="unibuild-build" content="${version}"></head>`); fs.writeFileSync(idx, html);
fs.writeFileSync(path.join(dist, 'sw.js'), `// Unibuild offline worker. Build ${version}.
const CACHE = 'unibuild-${version}', FILES = ${JSON.stringify(list)};
const root = new URL('./', self.location.href);
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(new URL(f, root)).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('unibuild-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== self.location.origin) return;   // the cloud database and other sites are never cached here
  e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).catch(() => r.mode === 'navigate' ? caches.match(new URL('index.html', root)) : Response.error())));
});
`);
console.log(`PWA: ${list.length} files, build ${version}, base "${base}"`);
