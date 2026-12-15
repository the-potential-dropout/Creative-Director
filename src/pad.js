// Phone or tablet as the drawing pad for the desktop app.
// Both sides turn the pairing code into encryption keys (PBKDF2, then AES-256-GCM), so nobody else on the network can read or draw.
import { registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import qrcode from 'qrcode-generator';
import { $, toast, dialog, esc } from './ui.js';
import { desktop, isNative } from './storage.js';

const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), to64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const clean = (c) => String(c).toUpperCase().replace(/[^0-9A-Z]/g, '');

// ---------------------------------------------------------------- the link (phone side)
/** io: {write(line), close(), onLine, onClose}. Resolves once the computer has accepted the code. */
export async function connectPad(io, code, name, onMessage, onEnd) {
  let keys = null, up = 0, down = 0, rx = Promise.resolve(), tx = Promise.resolve(), open = false, ok, no; const ready = new Promise((a, b) => { ok = a; no = b; }), iv = (n) => { const b = new Uint8Array(12); new DataView(b.buffer).setBigUint64(4, BigInt(n)); return b; };
  const timer = setTimeout(() => { no(new Error('The computer didn\'t answer.')); io.close(); }, 12000);
  const send = (o) => (tx = tx.then(async () => { const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(up++) }, keys.up, new TextEncoder().encode(JSON.stringify(o))); io.write(to64(new Uint8Array(c))); }).catch(() => {}));
  io.onClose = () => { clearTimeout(timer); if (!open) no(new Error('The computer refused the connection. Check the code, then try again.')); else { open = false; onEnd(); } };
  io.onLine = (l) => (rx = rx.then(async () => {
    if (!keys) { const h = JSON.parse(l); if (h.v !== 1) throw new Error('Update Creative Director on both devices.'); const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clean(code)), 'PBKDF2', false, ['deriveBits']), bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: un64(h.salt), iterations: 200000, hash: 'SHA-512' }, base, 512)), key = (a, u) => crypto.subtle.importKey('raw', a, 'AES-GCM', false, [u]); keys = { up: await key(bits.slice(0, 32), 'encrypt'), down: await key(bits.slice(32), 'decrypt') }; return send({ t: 'hello', name }); }
    const m = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv(down++) }, keys.down, un64(l)))); if (m.t === 'welcome') { open = true; clearTimeout(timer); return ok(); } onMessage(m);
  }).catch((e) => { no(e); io.close(); }));
  await ready; return { send, close: () => io.close() };
}

// ---------------------------------------------------------------- phone side: screen
const Tcp = registerPlugin('PadLink');
async function nativeIo(host, port) {
  const io = { write: (l) => Tcp.write({ line: l }).catch(() => io.close()), close: () => Tcp.close().catch(() => {}), onLine: null, onClose: null }, subs = [await Tcp.addListener('line', (e) => io.onLine && io.onLine(e.line)), await Tcp.addListener('closed', () => { subs.forEach((s) => s.remove()); io.onClose && io.onClose(); })];
  // hold early lines until the link is listening
  const early = []; io.onLine = (l) => early.push(l); try { await Tcp.connect({ host, port }); } catch (e) { subs.forEach((s) => s.remove()); if (e.code === 'NETWORK_DENIED') throw new Error('Creative Director needs permission to find devices on your network. Allow it in this device\'s app settings, then try again.'); throw new Error('Couldn\'t reach the computer. Both devices need to be on the same Wi-Fi, and the computer\'s firewall has to allow Creative Director.'); }
  setTimeout(() => { const f = io.onLine; early.splice(0).forEach((l) => f(l)); }); return io;
}
export async function padDialog(prefill = {}) {
  let last = {}; try { last = JSON.parse(localStorage.getItem('cd-pad')) || {}; } catch { /* first time */ } const p = { ...last, ...prefill };
  const r = await dialog(`<h2>✍ Use this device as a drawing pad</h2><ol><li>Connect both devices to the same Wi-Fi.</li><li>In Creative Director on your computer, press <strong>Drawing pad</strong> and turn it on.</li><li>Scan the code there with this device's camera app, or type it here.</li></ol><label class="field">Computer's address <input type="text" id="pd-h" inputmode="decimal" placeholder="192.168.1.20:50123" value="${esc(p.host ? `${p.host}:${p.port}` : '')}"></label><label class="field">Code <input type="text" id="pd-c" autocapitalize="characters" autocomplete="off" placeholder="ABCD-EFGH-JKMN" value="${esc(prefill.code || '')}"></label>`, [{ label: 'Cancel', value: false }, { label: 'Connect', value: true, primary: true }]);
  if (!r.value) return; const [host, port] = r.el.querySelector('#pd-h').value.trim().split(':'), code = r.el.querySelector('#pd-c').value; if (!/^[\w.-]+$/.test(host) || !(+port > 0 && +port < 65536)) return toast('Type the address as shown on the computer, for example 192.168.1.20:50123.', 6000); if (clean(code).length !== 12) return toast('The code has 12 characters.', 5000);
  toast('Connecting…', 15000); try { const io = await nativeIo(host, +port); await startPad(io, code); localStorage.setItem('cd-pad', JSON.stringify({ host, port: +port })); toast('Connected.'); } catch (e) { toast(e.message || String(e), 8000); }
}
const TOOLS = [['brush', '🖌', 'Brush'], ['eraser', '⌫', 'Eraser'], ['fill', '🪣', 'Fill'], ['lassofill', '✍', 'Lasso fill'], ['select', '⬚', 'Select'], ['hand', '✋', 'Pan']], ACTS = [['undo', '↶'], ['redo', '↷'], ['prev', '◀'], ['next', '▶'], ['addframe', '+ Frame'], ['play', '⏯'], ['onion', '🧅']];
/** The full-screen pad. Draws your line at once, then shows the computer's real result. */
export async function startPad(io, code) {
  let link = null; const el = document.createElement('div'); el.className = 'pad'; el.innerHTML = `<div class="pad-bar"><button class="btn sm" data-x>✕</button>${TOOLS.map(([id, i, l]) => `<button class="btn sm" data-tool="${id}" aria-label="${l}" title="${l}">${i}</button>`).join('')}<input type="color" id="pad-col" aria-label="Colour" value="#1b1b1f"><input type="range" id="pad-size" min="1" max="120" value="6" aria-label="Brush size"><span class="sep"></span>${ACTS.map(([id, l]) => `<button class="btn sm" data-act="${id}" aria-label="${id}">${l}</button>`).join('')}</div><div class="pad-stage"><canvas id="pad-c"></canvas><canvas id="pad-i"></canvas><p class="pad-msg">Open Animate, Video, 3D or Fonts on your computer.</p></div>`;
  const c = el.querySelector('#pad-c'), ink = el.querySelector('#pad-i'), x = c.getContext('2d'), ix = ink.getContext('2d'), st = el.querySelector('.pad-stage'); let info = { w: 16, h: 9, tab: '' }, drawing = null, buf = [], flush = 0, strokes = 0;
  const layout = () => { const k = Math.min(st.clientWidth / info.w, st.clientHeight / info.h), w = info.w * k, h = info.h * k; for (const q of [c, ink]) { q.style.width = w + 'px'; q.style.height = h + 'px'; q.style.left = (st.clientWidth - w) / 2 + 'px'; q.style.top = (st.clientHeight - h) / 2 + 'px'; } const d = devicePixelRatio || 1; if (ink.width !== Math.round(w * d)) { ink.width = Math.round(w * d); ink.height = Math.round(h * d); } };
  const onMessage = async (m) => {
    if (m.t === 'view') { info = m; el.querySelector('#pad-col').value = m.color || '#1b1b1f'; el.querySelector('#pad-size').value = m.size || 6; el.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === m.tool))); el.classList.toggle('anim', m.tab === 'anim'); layout(); }
    if (m.t === 'img') { const im = await createImageBitmap(new Blob([un64(m.d)], { type: 'image/jpeg' })); c.width = im.width; c.height = im.height; x.drawImage(im, 0, 0); el.querySelector('.pad-msg').hidden = true; link.send({ t: 'ack' }); if (!drawing && m.n >= strokes) ix.clearRect(0, 0, ink.width, ink.height); }
  };
  link = await connectPad(io, code, navigator.userAgentData?.model || (/Android[^;]*; ([^;)]+)/.exec(navigator.userAgent) || [])[1] || 'Tablet', onMessage, () => { el.remove(); removeEventListener('resize', layout); toast('The drawing pad was disconnected.'); }); document.body.appendChild(el); layout(); addEventListener('resize', layout);
  const pt = (e) => { const r = c.getBoundingClientRect(); return [+((e.clientX - r.left) / r.width).toFixed(5), +((e.clientY - r.top) / r.height).toFixed(5), +(e.pressure || 0).toFixed(3), e.tiltX || 0, e.tiltY || 0]; }, push = (k, e, l) => { buf.push([k, e.pointerId, e.pointerType === 'pen' ? 1 : e.pointerType === 'touch' ? 2 : 0, e.button < 0 ? 0 : e.button, l]); if (!flush) flush = requestAnimationFrame(() => { flush = 0; link.send({ t: 'p', e: buf }); buf = []; }); };
  st.addEventListener('pointerdown', (e) => { e.preventDefault(); try { st.setPointerCapture(e.pointerId); } catch { /* gone */ } drawing = { id: e.pointerId, p: pt(e) }; strokes++; push('d', e, [pt(e)]); }); st.addEventListener('pointermove', (e) => {
    if (!e.buttons && e.pointerType !== 'touch') return; const l = (e.getCoalescedEvents?.() || [e]).map(pt); if (!l.length) l.push(pt(e)); push('m', e, l); if (drawing && drawing.id === e.pointerId && info.tab === 'anim' && info.tool === 'brush') { ix.strokeStyle = info.color || '#000'; ix.lineCap = 'round'; for (const q of l) { ix.lineWidth = Math.max(1, ((info.size || 6) / info.w) * ink.width * (0.3 + 0.7 * (q[2] || 0.5))); ix.beginPath(); ix.moveTo(drawing.p[0] * ink.width, drawing.p[1] * ink.height); ix.lineTo(q[0] * ink.width, q[1] * ink.height); ix.stroke(); drawing.p = q; } }
  }); for (const [ev, k] of [['pointerup', 'u'], ['pointercancel', 'c']]) st.addEventListener(ev, (e) => { if (drawing?.id === e.pointerId) drawing = null; push(k, e, [pt(e)]); });
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-tool],[data-act],[data-x]'); if (!b) return; if (b.dataset.x !== undefined) return link.close(); link.send(b.dataset.tool ? { t: 'tool', v: b.dataset.tool } : { t: 'act', v: b.dataset.act }); }); el.querySelector('#pad-col').addEventListener('input', (e) => link.send({ t: 'color', v: e.target.value })); el.querySelector('#pad-size').addEventListener('input', (e) => link.send({ t: 'size', v: +e.target.value })); return el;
}

// ---------------------------------------------------------------- computer side
const STAGE = { anim: '#anim-view', video: '#ve-canvas', model: '#m3-canvas', font: '#f-canvas' };
const tab = () => document.querySelector('.tabs [aria-selected=true]')?.dataset.tab, stage = () => (STAGE[tab()] ? $(STAGE[tab()]) : null);
let on = false, free = true, lastSig = '', lastView = '', strokes = 0, timer = 0;
/** Turn the pad's pen into pen events on the canvas you have open. */
function replay(list) {
  const c = stage(); if (!c) return; const r = c.getBoundingClientRect();
  for (const [k, id, type, button, pts] of list) { if (k === 'd') strokes++; for (const [x, y, pr, tx, ty] of pts) c.dispatchEvent(new PointerEvent({ d: 'pointerdown', m: 'pointermove', u: 'pointerup', c: 'pointercancel' }[k], { bubbles: true, cancelable: true, composed: true, pointerId: 900 + (id % 50), pointerType: ['mouse', 'pen', 'touch'][type] || 'pen', isPrimary: true, button: k === 'm' ? -1 : button, buttons: k === 'u' || k === 'c' ? 0 : 1, clientX: r.left + x * r.width, clientY: r.top + y * r.height, pressure: k === 'u' ? 0 : pr || 0.5, tiltX: tx, tiltY: ty })); }
}
const small = document.createElement('canvas');
function tick() {
  if (!on) return; timer = setTimeout(tick, 70); const c = stage(); if (!c || !c.width) return; const t = tab(), view = { t: 'view', tab: t, w: c.width, h: c.height, color: $('#a-color').value, size: +$('#a-size').value, tool: document.querySelector('#panel-anim [data-tool][aria-pressed=true]')?.dataset.tool }, vs = JSON.stringify(view); if (vs !== lastView) { lastView = vs; desktop.pad.send(view); } if (!free) return;
  const k = Math.min(1, 1280 / Math.max(c.width, c.height)); small.width = Math.round(c.width * k); small.height = Math.round(c.height * k); const x = small.getContext('2d'); x.fillStyle = '#14121a'; x.fillRect(0, 0, small.width, small.height); x.drawImage(c, 0, 0, small.width, small.height); const d = small.toDataURL('image/jpeg', 0.72).split(',')[1]; if (d === lastSig) return; lastSig = d; free = false; desktop.pad.send({ t: 'img', d, n: strokes });
}
function receive(m) {
  if (m.t === 'hello') { on = true; free = true; lastSig = lastView = ''; strokes = 0; clearTimeout(timer); tick(); return toast(`${m.name} is connected as a drawing pad.`); } if (m.t === 'bye') { on = false; return toast('The drawing pad was disconnected.'); }
  if (m.t === 'ack') free = true; else if (m.t === 'p') replay(m.e); else if (m.t === 'tool' && /^[a-z]+$/.test(m.v)) $(`#panel-anim [data-tool="${m.v}"]`)?.click(); else if (m.t === 'act' && /^[a-z]+$/.test(m.v)) { const t = tab(); (t === 'video' ? $(`#panel-video [data-ve="${m.v}"]`) : t === 'font' ? $(`#panel-font [data-f="${m.v}"]`) : $(`#panel-anim [data-a="${m.v}"]`))?.click(); }
  else if (m.t === 'color' && /^#[0-9a-f]{6}$/i.test(m.v)) { const i = $('#a-color'); i.value = m.v; i.dispatchEvent(new Event('input')); } else if (m.t === 'size') { const i = $('#a-size'); i.value = +m.v || 6; i.dispatchEvent(new Event('input')); }
}
const pretty = (c) => c.replace(/(.{4})(?=.)/g, '$1-');
async function hostDialog() {
  const s = await desktop.pad.status(); if (!s.on) { const r = await dialog('<h2>✍ Drawing pad</h2><p>Draw on your phone or tablet and see it here, in Animate, Video, 3D and Fonts. Pen pressure and tilt work too.</p><p class="hint">You need the Creative Director Android app on the phone or tablet, on the same Wi-Fi. While this is on, this computer accepts connections from your network, protected by a one-time code. Your firewall may ask you to allow it.</p>', [{ label: 'Cancel', value: false }, { label: 'Turn on', value: true, primary: true }]); if (!r.value) return; try { await desktop.pad.start(); } catch (e) { return toast('Could not start: ' + e.message, 6000); } return hostDialog(); }
  const show = (st) => { const ip = st.ips[0] || '', q = qrcode(0, 'M'); q.addData(`creativedirector://pad?h=${ip}&p=${st.port}&c=${st.code}`); q.make(); return `<h2>✍ Drawing pad is on</h2>${st.device ? `<p><strong>${esc(st.device)}</strong> is connected.</p>` : `<p>Scan this with your phone or tablet's camera app:</p><div class="pad-qr">${q.createSvgTag({ cellSize: 5, margin: 3, scalable: true })}</div>`}<p>Or press <strong>Drawing pad</strong> in the Android app and type:</p><p class="pad-code">${esc(ip ? `${ip}:${st.port}` : 'This computer isn\'t on a network.')}</p><p class="pad-code">${pretty(st.code)}</p>${st.ips.length > 1 ? `<p class="hint">If that address doesn't work, try: ${st.ips.slice(1).map((i) => esc(`${i}:${st.port}`)).join(', ')}</p>` : ''}`; };
  let off; const r = await dialog(`<div id="pad-st">${show(s)}</div>`, [{ label: 'Turn off', value: 'off' }, { label: 'Done', value: null, primary: true }], { onOpen: (b, done) => { off = desktop.pad.onStatus((st) => { if (!st.on) return; if (st.device) return done(null); b.querySelector('#pad-st').innerHTML = show(st); }); } }); off(); if (r.value === 'off') { await desktop.pad.stop(); on = false; toast('Drawing pad turned off.'); }
}
export function initPad() {
  const b = $('#open-pad'); if (!desktop && !isNative) return b.remove(); b.addEventListener('click', () => (desktop ? hostDialog() : padDialog()));
  if (desktop) desktop.pad.onMessage(receive); else { const link = (u) => { try { const q = new URL(u); if (q.protocol !== 'creativedirector:') return; const g = (k) => q.searchParams.get(k) || ''; padDialog({ host: g('h'), port: +g('p'), code: pretty(clean(g('c'))) }); } catch { /* not ours */ } }; App.addListener('appUrlOpen', (e) => link(e.url)); App.getLaunchUrl().then((u) => u?.url && link(u.url)).catch(() => {}); }
}
