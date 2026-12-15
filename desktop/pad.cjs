// Lets a phone or tablet on the same network be the drawing pad for this computer. Off until someone turns it on.
// Every connection is encrypted (AES-256-GCM) with keys made from a one-time pairing code shown on this screen.
// Wire format: one base64 line per message. First line from here: {"v":1,"salt":…}. After that everything is encrypted.
const net = require('node:net');
const os = require('node:os');
const crypto = require('node:crypto');

const ABC = '23456789ABCDEFGHJKMNPQRSTVWXYZ', MAX = 3e6;
const newCode = () => Array.from({ length: 12 }, () => ABC[crypto.randomInt(ABC.length)]).join('');
const clean = (c) => String(c).toUpperCase().replace(/[^0-9A-Z]/g, '');
const keys = (code, salt) => new Promise((ok, no) => crypto.pbkdf2(clean(code), salt, 200000, 64, 'sha512', (e, k) => (e ? no(e) : ok([k.subarray(0, 32), k.subarray(32)]))));
/** One direction of the conversation. The counter makes every message unique and stops old ones being replayed. */
function box(key) {
  let n = 0n; const iv = () => { const b = Buffer.alloc(12); b.writeBigUInt64BE(n++, 4); return b; };
  return {
    seal(text) { const c = crypto.createCipheriv('aes-256-gcm', key, iv()), a = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([a, c.getAuthTag()]).toString('base64'); },
    open(line) { const b = Buffer.from(line, 'base64'); if (b.length < 17) throw new Error('short'); const d = crypto.createDecipheriv('aes-256-gcm', key, iv()); d.setAuthTag(b.subarray(b.length - 16)); return Buffer.concat([d.update(b.subarray(0, b.length - 16)), d.final()]).toString('utf8'); },
  };
}
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([name, l]) => (l || []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, ip: a.address, virtual: /virtual|vethernet|vmware|docker|wsl|tailscale|zerotier|hamachi|vpn|tun|tap|utun|bridge/i.test(name) || a.address.startsWith('169.254.') }))).sort((a, b) => a.virtual - b.virtual || !b.ip.startsWith('192.168.') - !a.ip.startsWith('192.168.'));

function create({ onMessage, onChange }) {
  let server = null, port = 0, code = '', peer = null, bad = 0; const socks = new Set();
  const status = () => ({ on: !!server, port, code: server ? code : '', ips: addresses().map((a) => a.ip), device: peer ? peer.name : '' });
  const changed = () => onChange(status());
  function accept(s) {
    if (peer || socks.size > 4) return s.destroy(); socks.add(s); s.setNoDelay(true); const salt = crypto.randomBytes(16), ready = keys(code, salt); let buf = '', io = null, chain = Promise.resolve();
    const quiet = setTimeout(() => !io && s.destroy(), 15000); s.write(JSON.stringify({ v: 1, salt: salt.toString('base64') }) + '\n'); s.setEncoding('latin1');
    const line = async (l) => {
      const [up, down] = await ready; if (s.destroyed) return;
      if (!io) {
        const inn = box(up); let m; try { m = JSON.parse(inn.open(l)); } catch { s.destroy(); if (++bad >= 5) { bad = 0; code = newCode(); changed(); } return; } // too many wrong codes: make a new one
        if (peer) return s.destroy(); bad = 0; io = { inn, out: box(down) }; peer = { name: String(m.name || 'Device').slice(0, 40), send: (o) => !s.destroyed && s.write(io.out.seal(JSON.stringify(o)) + '\n') }; peer.sock = s; peer.send({ t: 'welcome' }); changed(); onMessage({ t: 'hello', name: peer.name }); return;
      }
      try { onMessage(JSON.parse(io.inn.open(l))); } catch { s.destroy(); }
    };
    s.on('data', (d) => { buf += d; if (buf.length > MAX) return s.destroy(); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); chain = chain.then(() => line(l)).catch(() => s.destroy()); } });
    s.on('error', () => {}); s.on('close', () => { clearTimeout(quiet); socks.delete(s); if (peer && peer.sock === s) { peer = null; onMessage({ t: 'bye' }); changed(); } });
  }
  return {
    status,
    async start() { if (server) return status(); code = newCode(); bad = 0; server = net.createServer(accept); await new Promise((ok, no) => { server.once('error', no); server.listen(0, '0.0.0.0', ok); }); port = server.address().port; return status(); },
    stop() { for (const s of socks) s.destroy(); if (server) server.close(); server = null; peer = null; code = ''; return status(); },
    send: (o) => peer && peer.send(o),
  };
}
module.exports = { create, box, keys, clean };
