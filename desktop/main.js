// Windows shell for Unibuild CAD. It shows the built web app from inside the install, so there is no network use at all.
// The app is served on a private app:// address (not file://) so its links, storage and database behave exactly as on the web.
const { app, BrowserWindow, protocol, net, shell, Menu } = require('electron');
const path = require('path'), { pathToFileURL } = require('url'), fs = require('fs');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const root = path.join(__dirname, 'app');

function createWindow() {
  const win = new BrowserWindow({ width: 1366, height: 860, minWidth: 900, minHeight: 600, backgroundColor: '#1f2428', title: 'Unibuild CAD', icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false } });
  win.webContents.setUserAgent(win.webContents.getUserAgent() + ' UnibuildDesktop');
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  void win.loadURL('app://unibuild/');
}

app.whenReady().then(() => {
  protocol.handle('app', req => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    let file = path.normalize(path.join(root, p));
    if (!file.startsWith(root)) return new Response('Not found', { status: 404 });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');   // every screen is a route inside index.html
    return net.fetch(pathToFileURL(file).toString());
  });
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
