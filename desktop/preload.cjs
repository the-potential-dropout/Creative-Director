// Exposes a small, fixed API to the app page. No Node access leaks into the page.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const ask = (ch) => (...a) => ipcRenderer.invoke(ch, ...a), on = (ch) => (fn) => { const h = (_e, ...a) => fn(...a); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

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
  files: { pathOf: (f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } }, grant: ask('files:grant'), exists: ask('files:exists'), list: ask('files:list'), begin: ask('media:begin'), write: ask('media:write'), end: ask('media:end'), exportOpen: ask('export:open'), exportWrite: ask('export:write'), show: ask('export:show') },
  project: { choose: ask('proj:choose'), pick: ask('proj:pick'), save: ask('proj:save'), open: ask('proj:open'), recent: ask('proj:recent'), forget: ask('proj:forget'), onProgress: on('proj:progress') },
  engine: { info: ask('engine:info'), envelope: ask('engine:envelope'), mix: ask('engine:mix'), convert: ask('engine:convert'), cancel: ask('engine:cancel'), onProgress: on('engine:progress') },
  pad: { start: ask('pad:start'), stop: ask('pad:stop'), status: ask('pad:status'), send: (o) => ipcRenderer.send('pad:send', o), onMessage: on('pad:message'), onStatus: on('pad:status') },
  control: { tools: (t) => ipcRenderer.send('control:tools', t), onCall: on('control:call'), reply: (id, r) => ipcRenderer.send('control:reply', id, r), status: ask('control:status'), start: ask('control:start'), stop: ask('control:stop'), connect: ask('control:connect') },
  agent: { providers: ask('agent:providers'), key: ask('agent:key'), models: ask('agent:models'), run: ask('agent:run'), stop: ask('agent:stop'), onEvent: on('agent:event') },
  ai: {
    detect: () => ipcRenderer.invoke('ai:detect'),
    run: (req) => ipcRenderer.invoke('ai:run', req),
  },
});
