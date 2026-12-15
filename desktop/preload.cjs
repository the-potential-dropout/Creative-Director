// Exposes a small, fixed API to the app page. No Node access leaks into the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cdDesktop', {
  platform: process.platform,
  fs: {
    info: () => ipcRenderer.invoke('fs:info'),
    choose: () => ipcRenderer.invoke('fs:choose'),
    reset: () => ipcRenderer.invoke('fs:reset'),
    open: () => ipcRenderer.invoke('fs:open'),
    list: (sub, ext) => ipcRenderer.invoke('fs:list', sub, ext),
    read: (sub, name) => ipcRenderer.invoke('fs:read', sub, name),
    write: (sub, name, text) => ipcRenderer.invoke('fs:write', sub, name, text),
    remove: (sub, name) => ipcRenderer.invoke('fs:delete', sub, name),
  },
  ai: {
    detect: () => ipcRenderer.invoke('ai:detect'),
    run: (req) => ipcRenderer.invoke('ai:run', req),
  },
});
