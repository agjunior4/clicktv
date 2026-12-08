// Ponte segura entre a interface e o processo principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('native', {
  xtream: (req) => ipcRenderer.invoke('xtream:call', req),
  storeAll: () => ipcRenderer.invoke('store:all'),
  storeSet: (key, value) => ipcRenderer.invoke('store:set', key, value),
  info: () => ipcRenderer.invoke('app:info'),
  log: (line) => ipcRenderer.invoke('app:log', line),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  setFullscreen: (on) => ipcRenderer.invoke('win:fullscreen', on),
  onFullscreen: (cb) => ipcRenderer.on('win:fullscreen', (_e, on) => cb(on)),
});
