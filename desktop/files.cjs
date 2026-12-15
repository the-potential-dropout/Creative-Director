// Real files for the desktop app. Video projects point at media where it already is (any disk, including an external SSD),
// and can be saved anywhere. Nothing is copied into the app unless someone asks for it.
const fs = require('node:fs');
const path = require('node:path');

// What the page may open by path: media, pictures, fonts, 3D models, subtitles and this app's own files. Nothing else.
const OPENABLE = /\.(mp4|m4v|mov|qt|webm|mkv|avi|wmv|asf|flv|f4v|mpe?g|mpe|m2v|ts|mts|m2ts|vob|og[gvma]|3gpp?|3g2|mxf|divx|xvid|rm|rmvb|dv|y4m|hevc|h26[45]|av1|ivf|nut|amv|gif|mp3|wav|m4a|aac|flac|opus|wma|aiff?|amr|ac3|eac3|dts|caf|mka|ape|au|mp2|pcm|png|jpe?g|webp|avif|bmp|svg|ico|ttf|otf|woff2?|ste?p|ige?s|brep|stl|obj|mtl|gltf|glb|bin|fbx|3mf|ply|dae|3ds|amf|wrl|vrml|vtk|vtp|usdz|kmz|pcd|xyz|srt|vtt|cube|cdvideo|cdanim|cdfont|cdmath|cdbrand|cdlook|cdhud|tex|txt|json)$/i;
const KINDS = { video: '.cdvideo' };

/** Hands files on disk to the page as ordinary File objects. They are read in place, so size doesn't matter. */
let queue = Promise.resolve();
function grant(wc, inputId, paths) {
  queue = queue.catch(() => {}).then(async () => {
    const d = wc.debugger, mine = !d.isAttached(); if (mine) d.attach('1.3');
    try { const { root } = await d.sendCommand('DOM.getDocument', { depth: 0 }), { nodeId } = await d.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: `#${inputId}` }); if (!nodeId) throw new Error('The page is not ready.'); await d.sendCommand('DOM.setFileInputFiles', { files: paths, nodeId }); }
    finally { if (mine) d.detach(); }
  }); return queue;
}

/** Every media path a project mentions. */
function mediaPaths(json) { const s = new Set(); JSON.parse(json, (_k, v) => { if (typeof v === 'string' && v.startsWith('path:')) s.add(v.slice(5)); return v; }); return [...s]; }
const swap = (json, map) => JSON.stringify(JSON.parse(json, (_k, v) => (typeof v === 'string' && v.startsWith('path:') && map.has(v.slice(5)) ? 'path:' + map.get(v.slice(5)) : v)));
const sameDisk = (a, b) => path.parse(path.resolve(a)).root.toLowerCase() === path.parse(path.resolve(b)).root.toLowerCase();

function writeSafe(file, text) { const t = file + '.saving'; fs.writeFileSync(t, text); fs.renameSync(t, file); } // a full disk or pulled cable can't damage the last good save
async function saveProject(file, json, collect, onProgress) {
  const dir = path.dirname(file); if (!fs.existsSync(dir)) throw new Error('That folder isn\'t there. If it\'s on an external drive, reconnect the drive and save again.');
  let map = new Map();
  if (collect) {
    const media = path.join(dir, path.basename(file, path.extname(file)) + ' media'), list = mediaPaths(json); fs.mkdirSync(media, { recursive: true }); let n = 0;
    for (const p of list) {
      onProgress && onProgress(n++ / list.length); if (path.dirname(path.resolve(p)).toLowerCase() === media.toLowerCase() || !fs.existsSync(p)) continue;
      const size = fs.statSync(p).size, e = path.extname(p), b = path.basename(p, e); let to = path.join(media, b + e), i = 2; while (fs.existsSync(to) && fs.statSync(to).size !== size) to = path.join(media, `${b} ${i++}${e}`);
      if (!fs.existsSync(to)) { await fs.promises.copyFile(p, to + '.part'); fs.renameSync(to + '.part', to); } map.set(p, to);
    }
  }
  const out = JSON.parse(swap(json, map)); out.media = {}; // where each file is compared with the project, so the whole drive can be moved to another computer or letter
  for (const p of mediaPaths(JSON.stringify({ ...out, media: 0 }))) if (sameDisk(p, file)) out.media[p] = path.relative(dir, p).split(path.sep).join('/');
  writeSafe(file, JSON.stringify(out)); return { json: JSON.stringify(out), moved: Object.fromEntries(map) };
}
function openProject(file) {
  if (!fs.existsSync(file)) throw new Error('The project file isn\'t there. If it\'s on an external drive, connect the drive and try again.');
  const json = fs.readFileSync(file, 'utf8'), p = JSON.parse(json), map = new Map();
  for (const [abs, rel] of Object.entries(p.media || {})) { const here = path.resolve(path.dirname(file), rel); if (fs.existsSync(here)) map.set(abs, here); } return swap(json, map);
}

function register({ ipcMain, dialog, win, folder, readSettings, writeSettings }) {
  const recent = (add, drop) => { const s = readSettings(); let l = (s.recent || []).filter((x) => x !== add && x !== drop); if (add) l = [add, ...l].slice(0, 20); writeSettings({ ...s, recent: l }); return l; };
  const isProject = (f) => { f = path.resolve(String(f)); if (path.extname(f).toLowerCase() !== KINDS.video) throw new Error('Video projects end in .cdvideo'); return f; };
  ipcMain.handle('files:grant', async (e, id, paths) => {
    if (!/^cd-in-\d+$/.test(id)) throw new Error('Bad request'); const list = (Array.isArray(paths) ? paths : []).map((p) => path.resolve(String(p)));
    for (const p of list) { if (!OPENABLE.test(p)) throw new Error(`This type of file can't be opened here: ${path.basename(p)}`); let st; try { st = fs.statSync(p); } catch { throw new Error(`File not found: ${p}`); } if (!st.isFile()) throw new Error(`Not a file: ${p}`); }
    await grant(e.sender, id, list); return true;
  });
  ipcMain.handle('files:exists', (_e, p) => fs.existsSync(String(p)));
  /** Lists media in a folder, for AI tools. Names and sizes only. */
  ipcMain.handle('files:list', (_e, dir) => { const d = path.resolve(String(dir)); return fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory() || OPENABLE.test(x.name)).slice(0, 500).map((x) => ({ name: x.name, path: path.join(d, x.name), folder: x.isDirectory(), bytes: x.isDirectory() ? undefined : fs.statSync(path.join(d, x.name)).size })); });
  // Recordings, pasted pictures and drawings have no file yet, so they are written beside your videos
  const mediaDir = () => path.join(folder(), 'Videos', 'Media'), open = new Map(); let n = 1;
  ipcMain.handle('media:begin', (_e, name) => { const d = mediaDir(); fs.mkdirSync(d, { recursive: true }); const safe = path.basename(String(name || 'media')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 100), e = path.extname(safe), b = path.basename(safe, e); if (e && !OPENABLE.test(safe)) throw new Error('This type of file can\'t be stored.'); let f = path.join(d, safe), i = 2; while (fs.existsSync(f)) f = path.join(d, `${b} ${i++}${e}`); open.set(n, { fd: fs.openSync(f, 'wx'), f }); return n++; });
  ipcMain.handle('media:write', (_e, id, buf) => { const o = open.get(id); if (!o) throw new Error('Bad request'); fs.writeSync(o.fd, Buffer.from(buf)); });
  ipcMain.handle('media:end', (_e, id) => { const o = open.get(id); if (!o) throw new Error('Bad request'); open.delete(id); fs.closeSync(o.fd); return o.f; });

  ipcMain.handle('proj:choose', async (_e, name) => { const r = await dialog.showSaveDialog(win(), { title: 'Save video project', defaultPath: path.join(readSettings().lastDir || path.join(folder(), 'Videos'), String(name).replace(/[\\/:*?"<>|]/g, '_') + '.cdvideo'), filters: [{ name: 'Creative Director video', extensions: ['cdvideo'] }], properties: ['createDirectory', 'showOverwriteConfirmation'] }); return r.canceled ? null : r.filePath; });
  ipcMain.handle('proj:pick', async () => { const r = await dialog.showOpenDialog(win(), { title: 'Open video project', defaultPath: readSettings().lastDir || path.join(folder(), 'Videos'), filters: [{ name: 'Creative Director video', extensions: ['cdvideo'] }], properties: ['openFile'] }); return r.canceled ? null : r.filePaths[0]; });
  ipcMain.handle('proj:save', async (e, file, json, collect) => { const f = isProject(file), r = await saveProject(f, String(json), !!collect, (p) => e.sender.isDestroyed() || e.sender.send('proj:progress', p)); recent(f); writeSettings({ ...readSettings(), lastDir: path.dirname(f) }); return r; });
  ipcMain.handle('proj:open', (_e, file) => { const f = isProject(file), j = openProject(f); recent(f); return { file: f, json: j }; });
  ipcMain.handle('proj:recent', () => (readSettings().recent || []).map((f) => { let t = 0; try { t = fs.statSync(f).mtimeMs; } catch { /* drive not connected */ } return { file: f, name: path.basename(f, '.cdvideo'), dir: path.dirname(f), updated: t }; }));
  ipcMain.handle('proj:forget', (_e, f) => { recent(null, String(f)); });
  return { mediaDir };
}
module.exports = { register, saveProject, openProject, mediaPaths, OPENABLE };
