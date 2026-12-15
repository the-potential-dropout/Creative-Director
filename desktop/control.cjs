// Lets AI apps and scripts use Creative Director. Off until someone turns it on.
// - Listens on this computer only (127.0.0.1) and needs a private key that is kept in the user's own home folder.
// - The same tools are offered four ways: MCP over standard input/output (through the engine program), MCP over HTTP,
//   a plain web API, and the engine's command line.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const DIR = path.join(os.homedir(), '.creative-director'), FILE = path.join(DIR, 'control.json'), LIST = path.join(DIR, 'tools.json');
const NOTE = 'Creative Director is a video editor, animation, font, 3D and maths studio running on this computer. Start with get_state. Use look_at_media to see footage before choosing parts of it, add things with the add_ and import_ tools, and call preview often to look at your work and fix what is wrong. Call help for the maths and diagram language, and list_options for valid looks, transitions, fonts and formats. Files are given as full paths on this computer. Save with save_project and finish with export_video.';
const write = (f, o) => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(o, null, 2), { mode: 0o600 }); };
const same = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

function create({ app, page, enginePath, readSettings, writeSettings }) {
  let server = null, port = 0, token = '', tools = [], next = 1, ready = false; const waiting = new Map();
  /** Ask the page to run a tool. Resolves to {content:[…], isError?} */
  async function call(name, args, timeout = 60 * 60e3) {
    const t0 = Date.now(); while (!ready) { if (Date.now() - t0 > 30000) throw new Error('The app is still starting.'); await new Promise((r) => setTimeout(r, 150)); }
    if (!tools.some((t) => t.name === name)) return { content: [{ type: 'text', text: `There is no tool called "${name}". Use tools/list to see them.` }], isError: true };
    const id = next++; return new Promise((ok) => { const timer = setTimeout(() => { waiting.delete(id); ok({ content: [{ type: 'text', text: 'That took too long and was abandoned.' }], isError: true }); }, timeout); waiting.set(id, (r) => { clearTimeout(timer); ok(r); }); page().send('control:call', id, name, args || {}); });
  }
  async function rpc(m) {
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    switch (m.method) {
      case 'initialize': return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'creative-director', title: 'Creative Director', version: app.getVersion() }, instructions: NOTE });
      case 'ping': return ok({}); case 'tools/list': return ok({ tools }); case 'tools/call': return ok(await call(m.params && m.params.name, m.params && m.params.arguments)); case 'resources/list': return ok({ resources: [] }); case 'prompts/list': return ok({ prompts: [] });
      default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } };
    }
  }
  function handle(req, res) {
    const send = (code, o) => { const b = o === undefined ? '' : JSON.stringify(o); res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b), Connection: 'close' }); res.end(b); };
    // Web pages can't use this, even ones that trick the browser into calling this computer
    if (req.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return send(403, { error: 'Not allowed from a web page.' });
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!auth || !same(auth[1], token)) return send(401, { error: 'The private key is missing or wrong.' });
    const url = req.url.split('?')[0];
    if (req.method === 'GET') { if (url === '/v1/ready') return ready ? send(200, { ready: true }) : send(503, { error: 'closed' }); if (url === '/v1/tools') return send(200, { tools }); return send(url === '/mcp' ? 405 : 404, { error: 'Not found' }); }
    if (req.method !== 'POST') return send(405, { error: 'Not allowed' });
    const bits = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > 40e6) { send(413, { error: 'Too big' }); req.destroy(); } else bits.push(d); });
    req.on('end', async () => {
      let b; try { b = JSON.parse(Buffer.concat(bits).toString('utf8') || '{}'); } catch { return send(400, { error: 'Send JSON.' }); }
      try {
        if (url === '/v1/call') return send(200, await call(b.name, b.arguments)); const one = /^\/v1\/tools\/([a-z0-9_]+)$/.exec(url); if (one) return send(200, await call(one[1], b));
        if (url === '/mcp') { if (Array.isArray(b)) { const r = (await Promise.all(b.filter((m) => m.id !== undefined).map(rpc))); return r.length ? send(200, r) : send(202); } return b.id === undefined ? send(202) : send(200, await rpc(b)); } send(404, { error: 'Not found' });
      } catch (e) { send(500, { error: String((e && e.message) || e) }); }
    });
  }
  async function start() {
    if (server) return status(); const s = readSettings(); token = s.controlKey || crypto.randomBytes(24).toString('base64url'); server = http.createServer(handle); server.requestTimeout = 0; server.timeout = 0;
    const listen = (p) => new Promise((ok, no) => { server.once('error', no); server.listen(p, '127.0.0.1', () => { server.removeListener('error', no); ok(); }); }); try { await listen(s.controlPort || 47615); } catch { await listen(0); }
    port = server.address().port; writeSettings({ ...readSettings(), control: true, controlKey: token, controlPort: port }); publish(); return status();
  }
  function publish() { if (!server) return; write(FILE, { port, token, exe: process.execPath, args: app.isPackaged ? [] : [path.join(__dirname, '..')] }); write(LIST, { tools }); }
  async function stop(forget) { if (server) { const s = server; server = null; s.close(); s.closeAllConnections && s.closeAllConnections(); } try { fs.rmSync(FILE, { force: true }); fs.rmSync(LIST, { force: true }); } catch { /* ignore */ } const s = readSettings(); s.control = false; if (forget) delete s.controlKey; writeSettings(s); return status(); }
  const status = () => ({ on: !!server, port, token: server ? token : '', engine: enginePath(app), tools: tools.length });
  return { start, stop, status, call, setTools: (t) => { tools = t; ready = true; publish(); }, tools: () => tools, reply: (id, r) => { const f = waiting.get(id); if (f) { waiting.delete(id); f(r); } }, reload: () => { ready = false; } };
}
module.exports = { create, NOTE, FILE };
