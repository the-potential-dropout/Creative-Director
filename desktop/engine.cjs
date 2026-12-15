// Runs the native engine (Rust) beside the app: sound analysis, the export mixer and format conversion, on every processor core.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');

const SYS = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
const NAME = process.platform === 'win32' ? 'cd-engine.exe' : 'cd-engine';
/** Where the engine is, in the installed app or in a development copy. Empty when it hasn't been built. */
function enginePath(app) {
  const spots = app.isPackaged ? [path.join(process.resourcesPath, 'engine', NAME)] : [path.join(__dirname, '..', 'engine', 'bin', `${SYS}-${process.arch}`, NAME)];
  return spots.find((p) => fs.existsSync(p)) || '';
}

let child = null, next = 1; const jobs = new Map();
function start(app) {
  if (child) return child; const bin = enginePath(app); if (!bin) return null;
  child = spawn(bin, ['serve'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  readline.createInterface({ input: child.stdout }).on('line', (l) => {
    let m; try { m = JSON.parse(l); } catch { return; } const j = jobs.get(m.id); if (!j) return;
    if ('progress' in m) return j.onProgress && j.onProgress(m.progress); jobs.delete(m.id); if ('error' in m) j.no(new Error(m.error)); else j.ok(m.ok);
  });
  const gone = () => { child = null; for (const j of jobs.values()) j.no(new Error('The engine stopped.')); jobs.clear(); };
  child.on('error', gone); child.on('exit', gone); child.stdin.on('error', () => {}); return child;
}
/** Returns {id, done}. `done` resolves with the result. */
function run(app, op, data, onProgress) {
  const c = start(app), id = next++; if (!c) return { id, done: Promise.reject(new Error('no engine')) };
  const done = new Promise((ok, no) => jobs.set(id, { ok, no, onProgress })); c.stdin.write(JSON.stringify({ ...data, id, op }) + '\n'); return { id, done };
}
const cancel = (id) => child && child.stdin.write(JSON.stringify({ id, op: 'cancel' }) + '\n');
const stop = () => { if (child) { child.stdin.end(); child.kill(); child = null; } };

const TMP = path.join(os.tmpdir(), 'creative-director');
const temp = (ext) => { fs.mkdirSync(TMP, { recursive: true }); return path.join(TMP, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`); };
const cleanTemp = () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* in use */ } };

function register({ app, ipcMain, mediaDir }) {
  let info = null; const live = new Map(); // page's job number → engine job number
  ipcMain.handle('engine:info', async () => { if (!enginePath(app)) return null; info ||= run(app, 'info', {}).done.catch(() => null); return info; });
  ipcMain.handle('engine:cancel', (_e, key) => live.has(key) && cancel(live.get(key)));
  const go = async (e, key, op, data) => { const j = run(app, op, data, (p) => e.sender.isDestroyed() || e.sender.send('engine:progress', key, p)); live.set(key, j.id); try { return await j.done; } finally { live.delete(key); } };
  ipcMain.handle('engine:envelope', async (e, key, file) => {
    const out = temp('.bin'); try { const r = await go(e, key, 'envelope', { path: String(file), out }); if (!r) return null; const b = await fs.promises.readFile(out), a = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); return { rate: r.rate, dur: r.dur, rms: new Float32Array(a, 0, r.n), peak: new Float32Array(a, r.n * 4, r.n) }; } finally { fs.promises.rm(out, { force: true }).catch(() => {}); }
  });
  ipcMain.handle('engine:mix', async (e, key, mix) => { const out = temp('.pcm'); return (await go(e, key, 'mix', { mix: { ...mix, out } })) ? out : null; });
  ipcMain.handle('engine:convert', async (e, key, file, o) => {
    const dir = mediaDir(); fs.mkdirSync(dir, { recursive: true }); const base = path.basename(String(file)).replace(/\.\w+$/, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) + (o.height ? ' (quick copy)' : ''), ext = o.audio ? '.m4a' : '.mp4';
    let out = path.join(dir, base + ext), i = 2; while (fs.existsSync(out)) out = path.join(dir, `${base} ${i++}${ext}`); await go(e, key, 'convert', { path: String(file), audio: !!o.audio, height: o.height | 0, out }); return out;
  });
}
module.exports = { enginePath, register, stop, cleanTemp, TMP };
