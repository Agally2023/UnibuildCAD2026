// The small bridge the app uses to ask the Windows shell about updates.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ubShell', {
  kind: 'electron',
  check: () => ipcRenderer.invoke('ub-check'),
  apply: () => ipcRenderer.invoke('ub-apply'),
  onReady: cb => { ipcRenderer.on('ub-ready', (_e, v) => cb(v)); },
});
