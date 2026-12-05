// Windows shell for Unibuild CAD. It shows the built web app from inside the install, so it works with no network.
// The app is served on a private app:// address (not file://) so its links, storage and database behave exactly as on the web.
//
// Updates: when the device is online, the shell fetches the newest build of the app from the published site into the user's data
// folder in the background. The next start (or "Update now") shows it. The installed copy stays as the fallback, so there is no
// need to uninstall or reinstall to get new versions. Only a change to this file itself needs a new setup.
const { app, BrowserWindow, protocol, net, shell, Menu, ipcMain } = require('electron');
const path = require('path'), { pathToFileURL } = require('url'), fs = require('fs');

const SITE = 'https://agally2023.github.io/UnibuildCAD2026/ota/';
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const bundled = path.join(__dirname, 'app');
const otaDir = () => path.join(app.getPath('userData'), 'ota');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const verOf = dir => readJson(path.join(dir, 'version.json')) || { build: '', built: '1970-01-01' };

// the folder the app is shown from: the newest of the installed copy and any downloaded copy
function pickRoot() {
  let best = bundled, v = verOf(bundled);
  const cur = readJson(path.join(otaDir(), 'current.json'));
  if (cur && fs.existsSync(path.join(cur.dir, 'index.html'))) { const o = verOf(cur.dir); if (o.built > v.built) { best = cur.dir; v = o; } }
  return best;
}
let root = bundled, pending = null, win = null, busy = false;

function createWindow() {
  win = new BrowserWindow({ width: 1366, height: 860, minWidth: 900, minHeight: 600, backgroundColor: '#1f2428', title: 'Unibuild CAD', icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, preload: path.join(__dirname, 'preload.js') } });
  win.webContents.setUserAgent(win.webContents.getUserAgent() + ' UnibuildDesktop');
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  void win.loadURL('app://unibuild/');
}

async function get(url, ms = 45000) {   // slow or patchy mobile data: three tries, each with its own time limit
  let last;
  for (let a = 0; a < 3; a++) {
    try { const r = await net.fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(url + ' ' + r.status); return r; }
    catch (e) { last = e; await new Promise(res => setTimeout(res, 1500 * (a + 1))); }
  }
  throw last;
}

// Looks for a newer build and downloads it whole into a temporary folder, then moves it into place. A half download is never used.
async function check() {
  if (busy) return { state: 'busy' }; busy = true;
  try {
    if (!net.isOnline()) return { state: 'offline' };
    const remote = await (await get(SITE + 'version.json?t=' + Date.now())).json();
    const mine = verOf(root);
    if (!remote.build || remote.build === mine.build || (remote.built && mine.built && remote.built <= mine.built)) return { state: 'current', remote: remote.build };   // never go back to an older build
    if (pending && pending.build === remote.build) return { state: 'ready', remote: remote.build };
    const files = await (await get(SITE + 'files.json?t=' + Date.now())).json();
    const dest = path.join(otaDir(), remote.build), tmp = dest + '.part';
    fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(dest, { recursive: true, force: true });
    let i = 0;
    const worker = async () => { while (i < files.length) { const f = files[i++]; const out = path.join(tmp, f); if (!path.normalize(out).startsWith(tmp)) throw new Error('bad path'); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, Buffer.from(await (await get(SITE + f.split('/').map(encodeURIComponent).join('/'), 60000)).arrayBuffer())); } };
    await Promise.all(Array.from({ length: 4 }, worker));
    fs.writeFileSync(path.join(tmp, 'version.json'), JSON.stringify(remote));
    if (!fs.existsSync(path.join(tmp, 'index.html'))) throw new Error('incomplete');
    fs.renameSync(tmp, dest);
    fs.writeFileSync(path.join(otaDir(), 'current.json'), JSON.stringify({ dir: dest, build: remote.build }));   // used from the next start
    pending = { build: remote.build, dir: dest };
    for (const d of fs.readdirSync(otaDir())) { const p = path.join(otaDir(), d); if (p !== dest && p !== root && fs.statSync(p).isDirectory()) fs.rmSync(p, { recursive: true, force: true }); }
    win?.webContents.send('ub-ready', remote.build);
    return { state: 'ready', remote: remote.build };
  } catch (e) { return { state: 'error', message: String(e && e.message || e) }; } finally { busy = false; }
}

app.whenReady().then(() => {
  root = pickRoot();
  protocol.handle('app', req => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    let file = path.normalize(path.join(root, p));
    if (!file.startsWith(root)) return new Response('Not found', { status: 404 });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');   // every screen is a route inside index.html
    return net.fetch(pathToFileURL(file).toString());
  });
  ipcMain.handle('ub-check', () => process.windowsStore ? { state: 'current' } : check());   // the Microsoft Store updates this build itself
  ipcMain.handle('ub-apply', () => { if (pending) { root = pending.dir; pending = null; } win?.webContents.reloadIgnoringCache(); return true; });
  Menu.setApplicationMenu(null);
  createWindow();
  setTimeout(() => { void check(); }, 6000);
  setInterval(() => { void check(); }, 20 * 60 * 1000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
