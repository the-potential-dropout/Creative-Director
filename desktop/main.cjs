// Creative Director desktop app (Electron).
// - Serves the built web app from dist/ over a private app:// scheme.
// - Saves projects into a real folder (default: Documents/Creative Director), changeable by the user.
// - Exports go straight into Downloads/Creative Director.
// - Optional AI assistant: local models (Ollama, LM Studio) or the Claude Code, Codex and Gemini command-line tools
//   installed on this computer. Prompts are passed on standard input, never through a shell command line.
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const DIST = path.join(__dirname, '..', 'dist');
const SUBS = ['Animations', 'Fonts', 'Palettes', 'Looks'];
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
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600, backgroundColor: '#14121a', title: 'Creative Director',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.removeMenu();
  win.loadURL('app://local/index.html');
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
  // Allow clipboard/fullscreen only; deny other permissions (camera, mic, location, notifications…).
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['clipboard-sanitized-write', 'clipboard-read', 'fullscreen'].includes(perm)));
  ensureFolder();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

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
