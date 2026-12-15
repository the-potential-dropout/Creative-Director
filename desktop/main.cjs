// Creative Director desktop app (Electron).
// - Serves the built web app from dist/ over a private app:// scheme.
// - Saves projects into a real folder (default: Documents/Creative Director), changeable by the user.
// - Exports go straight into Downloads/Creative Director.
// - Optional AI assistant: local models (Ollama, LM Studio) or the Claude Code, Codex and Gemini command-line tools
//   installed on this computer. Prompts are passed on standard input, never through a shell command line.
// - Heavy work runs in the native engine (engine.cjs). Files are used where they are, on any drive (files.cjs).
// - Off until turned on: control by AI apps (control.cjs) and a phone or tablet as drawing pad (pad.cjs).
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, session, safeStorage, systemPreferences } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const engine = require('./engine.cjs'), files = require('./files.cjs'), agent = require('./agent.cjs');
const { create: createControl } = require('./control.cjs'), { create: createPad } = require('./pad.cjs');

if (process.env.CD_PROFILE) app.setPath('userData', process.env.CD_PROFILE); // a separate profile, used by the automatic tests

const DIST = path.join(__dirname, '..', 'dist');
const SUBS = ['Animations', 'Fonts', 'Palettes', 'Looks', 'Videos', 'Brand Kits', 'Math', 'Overlays'];
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const writeSettings = (s) => { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); };
const defaultFolder = () => path.join(app.getPath('documents'), 'Creative Director');
const folder = () => readSettings().folder || defaultFolder();
function ensureFolder(f = folder()) { for (const s of SUBS) fs.mkdirSync(path.join(f, s), { recursive: true }); return f; }
const safeName = (n) => path.basename(String(n || '')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);
const safeSub = (s) => { if (!SUBS.includes(s)) throw new Error('Invalid folder'); return s; };

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

let win;
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };
if (!process.env.CD_PROFILE && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600, backgroundColor: '#14121a', title: 'Creative Director',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  win.removeMenu();
  win.loadURL('app://local/index.html');
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) control.reload(); });
  // Without this, a window with unsaved work would just refuse to close
  win.webContents.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Keep working', 'Close without saving'], defaultId: 0, cancelId: 0, title: 'Creative Director', message: 'You have unsaved changes.', detail: 'Press Keep working to go back and save them.' }); if (r === 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url) || url.startsWith('mailto:')) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname); if (!p || p === '/') p = '/index.html';
    const file = path.normalize(path.join(DIST, p));
    if (!file.startsWith(DIST)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  // Exports: straight into Downloads/Creative Director, no dialog.
  session.defaultSession.on('will-download', (_e, item) => {
    const dir = path.join(app.getPath('downloads'), 'Creative Director'); fs.mkdirSync(dir, { recursive: true });
    let name = safeName(item.getFilename()) || 'export', target = path.join(dir, name), i = 1;
    while (fs.existsSync(target)) { const ext = path.extname(name); target = path.join(dir, `${path.basename(name, ext)} (${i++})${ext}`); }
    item.setSavePath(target);
  });
  // Clipboard and full screen are allowed. The camera and microphone are asked for, the first time they're used. Everything else is refused.
  const simple = ['clipboard-sanitized-write', 'clipboard-read', 'fullscreen'], ours = (u) => String(u || '').startsWith('app://local');
  session.defaultSession.setPermissionCheckHandler((_wc, perm, origin) => simple.includes(perm) || (perm === 'media' && ours(origin)));
  session.defaultSession.setPermissionRequestHandler(async (wc, perm, cb, d) => {
    if (simple.includes(perm)) return cb(true); if (perm !== 'media' || !ours(wc.getURL())) return cb(false);
    const need = (d.mediaTypes || []).map((t) => (t === 'video' ? 'camera' : 'microphone')), allowed = readSettings().devices || []; if (!need.length) return cb(false);
    if (!need.every((n) => allowed.includes(n))) {
      const q = await dialog.showMessageBox(win, { type: 'question', buttons: ['Allow', 'Don\'t allow'], defaultId: 0, cancelId: 1, title: 'Creative Director', message: `Allow Creative Director to use your ${need.join(' and ')}?`, detail: 'It is only used while you record. Recordings stay on this computer.' });
      if (q.response) return cb(false); writeSettings({ ...readSettings(), devices: [...new Set([...allowed, ...need])] });
    }
    if (process.platform === 'darwin') for (const n of need) if (!(await systemPreferences.askForMediaAccess(n))) return cb(false);
    cb(true);
  });
  ensureFolder();
  createWindow();
  if (readSettings().control) control.start().catch((e) => console.error('AI control:', e.message));
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => { engine.stop(); engine.cleanTemp(); pad.stop(); });

const { mediaDir } = files.register({ ipcMain, dialog, win: () => win, folder: ensureFolder, readSettings, writeSettings });
engine.register({ app, ipcMain, mediaDir });
const control = createControl({ app, page: () => win.webContents, enginePath: engine.enginePath, readSettings, writeSettings });
const pad = createPad({ onMessage: (m) => send('pad:message', m), onChange: (s) => send('pad:status', s) });

// ---------------------------------------------------------------- drawing pad
ipcMain.handle('pad:start', () => pad.start());
ipcMain.handle('pad:stop', () => pad.stop());
ipcMain.handle('pad:status', () => pad.status());
ipcMain.on('pad:send', (_e, o) => pad.send(o));

// ---------------------------------------------------------------- control by AI apps
ipcMain.on('control:tools', (_e, t) => control.setTools(t));
ipcMain.on('control:reply', (_e, id, r) => control.reply(id, r));
ipcMain.handle('control:status', () => control.status());
ipcMain.handle('control:start', () => control.start());
ipcMain.handle('control:stop', (_e, forget) => control.stop(!!forget));
/** Saves an export where an AI tool or the user asked, without replacing anything. */
ipcMain.handle('export:open', (_e, dir, name) => { const d = dir ? path.resolve(String(dir)) : path.join(app.getPath('downloads'), 'Creative Director'); fs.mkdirSync(d, { recursive: true }); const n = safeName(name) || 'export', ext = path.extname(n), b = path.basename(n, ext); if (!files.OPENABLE.test(n) && ext !== '.zip') throw new Error('That type of file can\'t be exported.'); let f = path.join(d, n), i = 1; while (fs.existsSync(f)) f = path.join(d, `${b} (${i++})${ext}`); fs.writeFileSync(f, ''); return f; });
ipcMain.handle('export:write', (_e, f, buf) => { if (!exporting.has(f) && fs.statSync(f).size) throw new Error('Bad request'); exporting.add(f); fs.appendFileSync(f, Buffer.from(buf)); });
const exporting = new Set();
ipcMain.handle('export:show', (_e, f) => shell.showItemInFolder(path.resolve(String(f))));

/** One-click setup for AI apps that are installed here. The page asks before calling this. */
ipcMain.handle('control:connect', async (_e, id) => {
  const bin = engine.enginePath(app); if (!bin) throw new Error('The engine is missing from this copy of the app.'); await control.start();
  if (id === 'claude-desktop') {
    const f = path.join(app.getPath('appData'), 'Claude', 'claude_desktop_config.json'); if (!fs.existsSync(path.dirname(f))) throw new Error('The Claude desktop app wasn\'t found on this computer.');
    let j = {}; if (fs.existsSync(f)) { const t = fs.readFileSync(f, 'utf8'); if (t.trim()) j = JSON.parse(t); fs.copyFileSync(f, f + '.backup'); } j.mcpServers = { ...j.mcpServers, 'creative-director': { command: bin, args: ['mcp'] } }; fs.writeFileSync(f, JSON.stringify(j, null, 2)); return 'Added. Quit and reopen the Claude desktop app.';
  }
  const q = process.platform === 'win32' ? `"${bin}"` : bin, how = { claude: ['mcp', 'add', '--scope', 'user', 'creative-director', '--', q, 'mcp'], codex: ['mcp', 'add', 'creative-director', '--', q, 'mcp'], gemini: ['mcp', 'add', '--scope', 'user', 'creative-director', q, 'mcp'] }[id]; if (!how) throw new Error('Unknown app');
  await runCli(CLIS[id].cmd, how, null, 30000); return `Added to ${CLIS[id].label}.`;
});

// ---------------------------------------------------------------- "Do it for me"
const keyOf = (p) => { const k = (readSettings().keys || {})[p]; if (!k) return ''; try { return safeStorage.decryptString(Buffer.from(k, 'base64')); } catch { return ''; } };
let working = null;
ipcMain.handle('agent:providers', async () => {
  const out = []; for (const [id, c] of Object.entries(CLIS)) if (await has(c.cmd)) out.push({ id, label: c.label, models: [], kind: 'app' });
  for (const id of ['ollama', 'lmstudio']) { try { out.push({ id, label: agent.APIS[id].label, models: (await agent.models(id, '')).filter((m) => !/embed/i.test(m)), kind: 'local' }); } catch { /* not running */ } }
  for (const id of ['anthropic', 'openai', 'gemini']) out.push({ id: id === 'gemini' ? 'gemini-api' : id, label: agent.APIS[id].label, models: agent.APIS[id].models, kind: 'key', hasKey: !!keyOf(id) }); return out;
});
ipcMain.handle('agent:key', (_e, p, key) => { p = p.replace('-api', ''); if (!agent.APIS[p] || !agent.APIS[p].key) throw new Error('Unknown service'); const s = readSettings(); s.keys = { ...s.keys }; if (!key) delete s.keys[p]; else { if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer can\'t store the key safely, so it was not saved.'); s.keys[p] = safeStorage.encryptString(String(key).trim()).toString('base64'); } writeSettings(s); return !!key; });
ipcMain.handle('agent:models', (_e, p) => { p = p.replace('-api', ''); return agent.models(p, keyOf(p)); });
ipcMain.handle('agent:stop', () => working && working.abort());
ipcMain.handle('agent:run', async (_e, o) => {
  if (working) throw new Error('An AI is already working. Stop it first.'); const isApi = o.provider.endsWith('-api') || ['anthropic', 'openai', 'ollama', 'lmstudio'].includes(o.provider), id = o.provider.replace('-api', ''), wasOn = control.status().on; working = new AbortController();
  const say = (kind, text, data) => send('agent:event', { kind, text: String(text || ''), data });
  try {
    if (!isApi) { const bin = engine.enginePath(app); if (!bin) throw new Error('The engine is missing from this copy of the app.'); await control.start(); await agent.run({ provider: id, goal: String(o.goal), engine: bin, temp: engine.TMP, say, signal: working.signal }); }
    else { const key = keyOf(id); if (agent.APIS[id].key && !key) throw new Error('Add your key for this service first.'); await agent.run({ provider: id, goal: String(o.goal), key, model: String(o.model || ''), tools: control.tools(), call: control.call, say, signal: working.signal, isApi: true }); }
    return true;
  } finally { working = null; if (!isApi && !wasOn) await control.stop(); }
});

// ---------------------------------------------------------------- storage
ipcMain.handle('fs:info', () => ({ folder: ensureFolder(), isDefault: !readSettings().folder, downloads: path.join(app.getPath('downloads'), 'Creative Director') }));
ipcMain.handle('fs:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose your Creative Director folder', defaultPath: folder(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  writeSettings({ ...readSettings(), folder: r.filePaths[0] }); return ensureFolder(r.filePaths[0]);
});
ipcMain.handle('fs:reset', () => { const s = readSettings(); delete s.folder; writeSettings(s); return ensureFolder(); });
ipcMain.handle('fs:open', () => shell.openPath(ensureFolder()));
ipcMain.handle('fs:list', (_e, sub, ext) => {
  const dir = path.join(ensureFolder(), safeSub(sub));
  return fs.readdirSync(dir).filter((n) => n.endsWith(String(ext))).map((n) => ({ name: n, mtime: fs.statSync(path.join(dir, n)).mtimeMs }));
});
ipcMain.handle('fs:read', (_e, sub, name) => fs.readFileSync(path.join(ensureFolder(), safeSub(sub), safeName(name)), 'utf8'));
ipcMain.handle('fs:write', (_e, sub, name, text) => { fs.writeFileSync(path.join(ensureFolder(), safeSub(sub), safeName(name)), String(text)); return true; });
ipcMain.handle('fs:delete', (_e, sub, name) => { fs.rmSync(path.join(ensureFolder(), safeSub(sub), safeName(name)), { force: true }); return true; });

// ---------------------------------------------------------------- AI bridge
const CLIS = {
  claude: { label: 'Claude Code', cmd: 'claude', args: ['-p'] },
  codex: { label: 'Codex CLI', cmd: 'codex', args: ['exec', '-'] },
  gemini: { label: 'Gemini CLI', cmd: 'gemini', args: [] },
};
function runCli(cmd, args, input, timeoutMs = 240000) {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    // On Windows the CLIs may be .cmd or .exe, so the shell resolves them. The command and arguments are fixed
    // constants from this file; the user's prompt only ever goes to stdin.
    const child = spawn(cmd, args, { shell: isWin, windowsHide: true, env: process.env });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('The AI took too long to answer.')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); code === 0 || out.trim() ? resolve(out.trim()) : reject(new Error((err || `Exited with code ${code}`).slice(0, 500))); });
    if (input != null) { child.stdin.write(input); child.stdin.end(); }
  });
}
async function has(cmd) {
  try { await runCli(process.platform === 'win32' ? 'where' : 'which', [cmd], null, 5000); return true; } catch { return false; }
}
async function getJson(url, opts = {}, ms = 3000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { ...opts, signal: ctl.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { clearTimeout(t); }
}
ipcMain.handle('ai:detect', async () => {
  const out = [];
  try { const j = await getJson('http://127.0.0.1:11434/api/tags'); out.push({ id: 'ollama', label: 'Ollama (local)', models: (j.models || []).map((m) => m.name) }); } catch { /* not running */ }
  try { const j = await getJson('http://127.0.0.1:1234/v1/models'); out.push({ id: 'lmstudio', label: 'LM Studio (local)', models: (j.data || []).map((m) => m.id) }); } catch { /* not running */ }
  for (const [id, c] of Object.entries(CLIS)) if (await has(c.cmd)) out.push({ id, label: c.label, models: [] });
  return out;
});
ipcMain.handle('ai:run', async (_e, req) => {
  const prompt = String(req && req.prompt || '').slice(0, 60000), provider = String(req && req.provider || ''), model = String(req && req.model || '');
  if (!prompt) throw new Error('Empty prompt');
  if (provider === 'ollama') {
    const j = await getJson('http://127.0.0.1:11434/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, prompt, stream: false }) }, 300000);
    return j.response || '';
  }
  if (provider === 'lmstudio') {
    const j = await getJson('http://127.0.0.1:1234/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.7 }) }, 300000);
    return j.choices?.[0]?.message?.content || '';
  }
  const c = CLIS[provider]; if (!c) throw new Error('Unknown AI provider');
  return runCli(c.cmd, c.args, prompt);
});
