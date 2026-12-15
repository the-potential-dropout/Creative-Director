// Where projects are saved ("Save") and where exports go ("Export" always goes to Downloads).
//
// Website:  a folder on your computer you choose once (File System Access API, Chrome / Edge / Opera),
//           remembered between visits. Fallback: this browser's storage (IndexedDB).
// Android:  any folder you choose, including a microSD card (Android's folder picker; permission is kept),
//           or the app's built-in folder (Documents/Creative Director) until you choose one.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const isNative = Capacitor.isNativePlatform();
export const desktop = typeof window !== 'undefined' && window.cdDesktop ? window.cdDesktop : null;
export const APP_DIR = 'Creative Director';
const FolderAccess = registerPlugin('FolderAccess');
const SUB = { anim: 'Animations', font: 'Fonts', palette: 'Palettes', look: 'Looks', video: 'Videos', brand: 'Brand Kits', math: 'Math', hud: 'Overlays' };
const EXT = { anim: '.cdanim', font: '.cdfont', palette: '.json', look: '.cdlook', video: '.cdvideo', brand: '.cdbrand', math: '.cdmath', hud: '.cdhud' };
const CFG_KEY = 'cd-storage';

export const canPickWebFolder = !isNative && typeof window !== 'undefined' && 'showDirectoryPicker' in window;

function cfg() { try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch { return {}; } }
function setCfg(c) { try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch { /* ignore */ } }

// ---------------------------------------------------------------- IndexedDB (browser storage + remembered folder handle)
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('creative-director', 3);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('projects')) r.result.createObjectStore('projects');
      if (!r.result.objectStoreNames.contains('handles')) r.result.createObjectStore('handles');
      if (!r.result.objectStoreNames.contains('media')) r.result.createObjectStore('media');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
  });
}

const safe = (name) => String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'Untitled';

// ---------------------------------------------------------------- web folder (File System Access)
let webDir = null;
async function getWebDir(prompt = false) {
  if (webDir) {
    if ((await webDir.queryPermission({ mode: 'readwrite' })) === 'granted') return webDir;
    if (prompt && (await webDir.requestPermission({ mode: 'readwrite' })) === 'granted') return webDir;
    return null;
  }
  const h = await idb('handles', 'readonly', (s) => s.get('root')).catch(() => null);
  if (!h) return null;
  webDir = h;
  return getWebDir(prompt);
}
async function webSub(kind, create = true) {
  const root = await getWebDir(true);
  if (!root) throw new Error('Permission to your Creative Director folder is needed. Open Storage and choose the folder again.');
  return root.getDirectoryHandle(SUB[kind], { create });
}

// ---------------------------------------------------------------- Android
let nativeDir = null;
async function nativeAppDir() {
  if (nativeDir) return nativeDir;
  try {
    await Filesystem.requestPermissions().catch(() => {});
    await Filesystem.writeFile({ path: `${APP_DIR}/.probe`, directory: Directory.Documents, data: 'ok', encoding: Encoding.UTF8, recursive: true });
    nativeDir = Directory.Documents;
  } catch { nativeDir = Directory.Data; }
  return nativeDir;
}
const androidFolder = () => (isNative && cfg().type === 'android-folder' && cfg().uri ? cfg().uri : null);

// ---------------------------------------------------------------- public API: where are we saving?
export function storageMode() {
  const c = cfg();
  if (desktop) return 'desktop';
  if (isNative) return androidFolder() ? 'android-folder' : 'android-app';
  return c.type === 'web-folder' && canPickWebFolder ? 'web-folder' : 'browser';
}
export async function storageLocation() {
  const m = storageMode(), c = cfg();
  if (m === 'desktop') return (await desktop.fs.info()).folder;
  if (m === 'android-folder') return c.name || 'your chosen folder';
  if (m === 'android-app') return (await nativeAppDir()) === Directory.Documents ? `Documents/${APP_DIR}` : 'app storage';
  if (m === 'web-folder') return `the folder "${c.name || APP_DIR}" on your computer`;
  return "this browser's storage";
}

/** Let the user choose the save folder. Returns a description, or null if cancelled. */
export async function chooseFolder() {
  if (desktop) return desktop.fs.choose();
  if (isNative) {
    const r = await FolderAccess.pickFolder();
    if (!r || !r.uri) return null;
    setCfg({ type: 'android-folder', uri: r.uri, name: r.name || 'chosen folder' });
    return r.name;
  }
  if (!canPickWebFolder) throw new Error('This browser cannot save into a folder. Use Chrome or Edge on a computer, or keep using browser storage and "Export project".');
  const h = await window.showDirectoryPicker({ id: 'creative-director', mode: 'readwrite', startIn: 'documents' });
  if ((await h.requestPermission({ mode: 'readwrite' })) !== 'granted') return null;
  await idb('handles', 'readwrite', (s) => s.put(h, 'root'));
  webDir = h;
  for (const k of Object.keys(SUB)) await h.getDirectoryHandle(SUB[k], { create: true });
  setCfg({ type: 'web-folder', name: h.name });
  return h.name;
}
export async function useBuiltInStorage() {
  if (desktop) { await desktop.fs.reset(); return; }
  setCfg({ type: isNative ? 'android-app' : 'browser' });
  webDir = null;
  if (!isNative) await idb('handles', 'readwrite', (s) => s.delete('root')).catch(() => {});
}
/** On the website: ask again for permission to the remembered folder (browsers ask once per visit). */
export async function reconnectFolder() { return !!(await getWebDir(true)); }
export async function folderNeedsPermission() {
  if (storageMode() !== 'web-folder') return false;
  return !(await getWebDir(false));
}

// ---------------------------------------------------------------- projects
export async function listProjects(kind) {
  const m = storageMode(), ext = EXT[kind];
  try {
    if (m === 'desktop') return (await desktop.fs.list(SUB[kind], ext)).map((f) => ({ name: f.name.slice(0, -ext.length), updated: f.mtime })).sort((a, b) => b.updated - a.updated);
    if (m === 'web-folder') {
      const dir = await webSub(kind), out = [];
      for await (const [name, h] of dir.entries()) if (h.kind === 'file' && name.endsWith(ext)) { const f = await h.getFile(); out.push({ name: name.slice(0, -ext.length), updated: f.lastModified }); }
      return out.sort((a, b) => b.updated - a.updated);
    }
    if (m === 'android-folder') {
      const r = await FolderAccess.list({ uri: androidFolder(), dir: SUB[kind] });
      return (r.files || []).filter((f) => f.name.endsWith(ext)).map((f) => ({ name: f.name.slice(0, -ext.length), updated: f.mtime || 0 })).sort((a, b) => b.updated - a.updated);
    }
    if (m === 'android-app') {
      const r = await Filesystem.readdir({ path: `${APP_DIR}/${SUB[kind]}`, directory: await nativeAppDir() });
      return r.files.filter((f) => f.name.endsWith(ext)).map((f) => ({ name: f.name.slice(0, -ext.length), updated: Number(f.mtime) || 0 })).sort((a, b) => b.updated - a.updated);
    }
    const keys = await idb('projects', 'readonly', (s) => s.getAllKeys());
    const out = [];
    for (const k of keys || []) {
      if (!String(k).startsWith(kind + '/')) continue;
      const v = await idb('projects', 'readonly', (s) => s.get(k));
      out.push({ name: k.slice(kind.length + 1), updated: v?.updated || 0 });
    }
    return out.sort((a, b) => b.updated - a.updated);
  } catch (e) {
    if (m === 'web-folder' || m === 'android-folder') throw e;
    return [];
  }
}

export async function saveProject(kind, name, data) {
  name = safe(name);
  const rec = { ...data, updated: Date.now() }, text = JSON.stringify(rec), file = name + EXT[kind], m = storageMode();
  if (m === 'desktop') { await desktop.fs.write(SUB[kind], file, text); return name; }
  if (m === 'web-folder') {
    const dir = await webSub(kind), fh = await dir.getFileHandle(file, { create: true }), w = await fh.createWritable();
    await w.write(text); await w.close(); return name;
  }
  if (m === 'android-folder') { await FolderAccess.writeFile({ uri: androidFolder(), path: `${SUB[kind]}/${file}`, data: text, encoding: 'utf8' }); return name; }
  if (m === 'android-app') {
    await Filesystem.writeFile({ path: `${APP_DIR}/${SUB[kind]}/${file}`, directory: await nativeAppDir(), data: text, encoding: Encoding.UTF8, recursive: true });
    return name;
  }
  await idb('projects', 'readwrite', (s) => s.put(rec, `${kind}/${name}`));
  return name;
}

export async function loadProject(kind, name) {
  const file = name + EXT[kind], m = storageMode();
  if (m === 'desktop') return JSON.parse(await desktop.fs.read(SUB[kind], file));
  if (m === 'web-folder') return JSON.parse(await (await (await (await webSub(kind)).getFileHandle(file)).getFile()).text());
  if (m === 'android-folder') return JSON.parse((await FolderAccess.readFile({ uri: androidFolder(), path: `${SUB[kind]}/${file}` })).data);
  if (m === 'android-app') return JSON.parse((await Filesystem.readFile({ path: `${APP_DIR}/${SUB[kind]}/${file}`, directory: await nativeAppDir(), encoding: Encoding.UTF8 })).data);
  return idb('projects', 'readonly', (s) => s.get(`${kind}/${name}`));
}

export async function deleteProject(kind, name) {
  const file = name + EXT[kind], m = storageMode();
  if (m === 'desktop') return desktop.fs.remove(SUB[kind], file);
  if (m === 'web-folder') return (await webSub(kind)).removeEntry(file);
  if (m === 'android-folder') return FolderAccess.deleteFile({ uri: androidFolder(), path: `${SUB[kind]}/${file}` });
  if (m === 'android-app') return Filesystem.deleteFile({ path: `${APP_DIR}/${SUB[kind]}/${file}`, directory: await nativeAppDir() });
  return idb('projects', 'readwrite', (s) => s.delete(`${kind}/${name}`));
}

/** Mirror small data (e.g. saved palettes) into the chosen folder, when there is one. Best effort. */
export async function saveDataFile(name, text) {
  try {
    const m = storageMode();
    if (m === 'desktop') { await desktop.fs.write(SUB.palette, name, text); return; }
    if (m === 'web-folder') { const d = await webSub('palette'), fh = await d.getFileHandle(name, { create: true }), w = await fh.createWritable(); await w.write(text); await w.close(); }
    else if (m === 'android-folder') await FolderAccess.writeFile({ uri: androidFolder(), path: `${SUB.palette}/${name}`, data: text, encoding: 'utf8' });
    else if (m === 'android-app') await Filesystem.writeFile({ path: `${APP_DIR}/${SUB.palette}/${name}`, directory: await nativeAppDir(), data: text, encoding: Encoding.UTF8, recursive: true });
  } catch { /* the copy in this app is still kept */ }
}

// ---------------------------------------------------------------- exports → Downloads
function blobToBase64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}
/** Save an exported file into Downloads. Returns a short message saying where it went. */
export async function exportFile(filename, data, mime = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  filename = safe(filename);
  if (!isNative) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return `Downloaded ${filename}`;
  }
  const b64 = await blobToBase64(blob);
  try {
    const r = await FolderAccess.saveToDownloads({ name: filename, data: b64, mime: blob.type || mime });
    return `Saved to Downloads${r && r.path ? ' (' + r.path + ')' : ''}: ${filename}`;
  } catch {
    const w = await Filesystem.writeFile({ path: filename, directory: Directory.Cache, data: b64, recursive: true });
    await Share.share({ title: filename, url: w.uri, dialogTitle: 'Save or share ' + filename }).catch(() => {});
    return `Shared ${filename}`;
  }
}

/** Ask the user to pick a file. Resolves to a File, or null. */
export function pickFile(accept) {
  return new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept || ''; i.style.display = 'none';
    i.onchange = () => { res(i.files?.[0] || null); i.remove(); };
    i.addEventListener('cancel', () => { res(null); i.remove(); });
    document.body.appendChild(i); i.click();
  });
}
/** Ask the user to pick several files. Resolves to an array (possibly empty). */
export function pickFiles(accept) {
  return new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept || ''; i.multiple = true; i.style.display = 'none';
    i.onchange = () => { res([...(i.files || [])]); i.remove(); };
    i.addEventListener('cancel', () => { res([]); i.remove(); });
    document.body.appendChild(i); i.click();
  });
}

// ---------------------------------------------------------------- media library (video projects and brand kits)
// Desktop app: media is used from where it already is, on any drive. Recordings and pasted pictures become files beside your videos.
// Website with a chosen folder: a copy goes into that folder (Videos/Media), so the folder can live on an external drive.
// Otherwise: a copy is kept in this app's own storage on the device. Unused copies are removed by cleanMedia().
let inputs = 0;
/** Desktop: real files on disk as File objects, read in place. */
export async function openPaths(paths) {
  const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.hidden = true; i.id = 'cd-in-' + ++inputs; document.body.appendChild(i);
  try { await desktop.files.grant(i.id, paths); const f = [...i.files]; if (f.length !== paths.length) throw new Error('Some files could not be opened.'); return f; } finally { i.remove(); }
}
export const pathOf = (f) => (desktop && f instanceof File ? desktop.files.pathOf(f) : '');
/** Desktop: write a blob to disk in pieces and return its path. */
export async function writeToDisk(blob, name) { const id = await desktop.files.begin(name), N = 8e6; for (let p = 0; p < blob.size; p += N) await desktop.files.write(id, await blob.slice(p, p + N).arrayBuffer()); return desktop.files.end(id); }
const EXTS = { 'video/webm': 'webm', 'video/mp4': 'mp4', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'image/png': 'png', 'image/jpeg': 'jpg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'application/json': 'json' };
const fileName = (blob, name) => { const n = safe(name || 'media'); return /\.\w{2,5}$/.test(n) ? n : `${n}.${EXTS[(blob.type || '').split(';')[0]] || 'bin'}`; };
export async function putMedia(blob, name = '') {
  if (desktop) return 'path:' + (pathOf(blob) || (await writeToDisk(blob, fileName(blob, name))));
  const id = crypto.randomUUID();
  if (storageMode() === 'web-folder') { try { const d = await (await webSub('video')).getDirectoryHandle('Media', { create: true }), n = `${id.slice(0, 8)} ${fileName(blob, name)}`, w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(blob); await w.close(); return 'dir:' + n; } catch (e) { console.warn('Folder media:', e); } }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  await idb('media', 'readwrite', (s) => s.put({ blob, name, at: Date.now() }, id)); return id;
}
export async function getMedia(id) {
  if (!id) return null;
  if (id.startsWith('path:')) { if (!desktop) return null; try { return (await openPaths([id.slice(5)]))[0]; } catch { return null; } }
  if (id.startsWith('dir:')) { try { return await (await (await (await webSub('video', false)).getDirectoryHandle('Media')).getFileHandle(id.slice(4))).getFile(); } catch { return null; } }
  const r = await idb('media', 'readonly', (s) => s.get(id)).catch(() => null); return r && r.blob ? (r.blob instanceof File ? r.blob : new File([r.blob], r.name || 'media', { type: r.blob.type })) : null;
}
export const putDraft = (key, data) => idb('media', 'readwrite', (s) => s.put({ draft: data, at: Date.now() }, 'draft:' + key));
export const getDraft = (key) => idb('media', 'readonly', (s) => s.get('draft:' + key)).catch(() => null);
export const clearDraft = (key) => idb('media', 'readwrite', (s) => s.delete('draft:' + key)).catch(() => {});
/** Delete stored media that isn't in `used`. Anything added in the last day is kept, in case it's being edited elsewhere. */
export async function cleanMedia(used) {
  const keys = await idb('media', 'readonly', (s) => s.getAllKeys()); let n = 0;
  for (const k of keys) { if (String(k).startsWith('draft:') || used.has(k)) continue; const r = await idb('media', 'readonly', (s) => s.get(k)); if (!r || Date.now() - r.at > 864e5) { await idb('media', 'readwrite', (s) => s.delete(k)); n++; } }
  return n;
}
