// Finishes a font file: adds kerning (a GPOS table) and the flags that tell apps which file is bold or italic.
const tag = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
const sum = (u8) => { let s = 0; const n = Math.ceil(u8.length / 4) * 4; for (let i = 0; i < n; i += 4) s = (s + (((u8[i] || 0) << 24) | ((u8[i + 1] || 0) << 16) | ((u8[i + 2] || 0) << 8) | (u8[i + 3] || 0))) >>> 0; return s; };

/** Kerning for pairs of glyph numbers: [[left, right, units]…] */
function gpos(pairs) {
  const by = new Map(); for (const [l, r, v] of pairs) { if (!by.has(l)) by.set(l, []); by.get(l).push([r, Math.round(v)]); }
  const lefts = [...by.keys()].sort((a, b) => a - b), groups = []; let size = Infinity; // each group stays small enough for 16-bit offsets
  for (const l of lefts) { const n = 2 + by.get(l).length * 4 + 4; if (size + n > 40000) { groups.push([]); size = 14; } groups[groups.length - 1].push(l); size += n; }
  const subs = groups.map((g) => {
    const head = 10 + g.length * 2, sets = g.map((l) => by.get(l).sort((a, b) => a[0] - b[0])), cov = 4 + g.length * 2, b = new DataView(new ArrayBuffer(head + cov + sets.reduce((s, p) => s + 2 + p.length * 4, 0)));
    b.setUint16(0, 1); b.setUint16(2, head); b.setUint16(4, 4); b.setUint16(6, 0); b.setUint16(8, g.length); b.setUint16(head, 1); b.setUint16(head + 2, g.length); g.forEach((l, i) => b.setUint16(head + 4 + i * 2, l));
    let o = head + cov; sets.forEach((p, i) => { b.setUint16(10 + i * 2, o); b.setUint16(o, p.length); o += 2; for (const [r, v] of p) { b.setUint16(o, r); b.setInt16(o + 2, v); o += 4; } }); return new Uint8Array(b.buffer);
  });
  // extension lookups (type 9) use 32-bit offsets, so any amount of kerning fits
  const scripts = ['DFLT', 'cyrl', 'grek', 'latn'], sl = 2 + scripts.length * 6, lang = 4 + 8, fl = 10 + sl + scripts.length * lang, ll = fl + 2 + 6 + 6, lk = 4 + 6 + subs.length * 2, ext = ll + lk, data = ext + subs.length * 8;
  const out = new Uint8Array(data + subs.reduce((s, x) => s + x.length + (x.length % 2), 0)), d = new DataView(out.buffer), put = (o, t) => { for (let i = 0; i < 4; i++) d.setUint8(o + i, t.charCodeAt(i)); };
  d.setUint32(0, 0x10000); d.setUint16(4, 10); d.setUint16(6, fl); d.setUint16(8, ll); d.setUint16(10, scripts.length);
  scripts.forEach((s, i) => { const o = 12 + i * 6, at = sl + i * lang; put(o, s); d.setUint16(o + 4, at); const p = 10 + at; d.setUint16(p, 4); d.setUint16(p + 2, 0); d.setUint16(p + 4, 0); d.setUint16(p + 6, 0xffff); d.setUint16(p + 8, 1); d.setUint16(p + 10, 0); });
  d.setUint16(fl, 1); put(fl + 2, 'kern'); d.setUint16(fl + 6, 8); d.setUint16(fl + 8, 0); d.setUint16(fl + 10, 1); d.setUint16(fl + 12, 0);
  d.setUint16(ll, 1); d.setUint16(ll + 2, 4); const L = ll + 4; d.setUint16(L, 9); d.setUint16(L + 2, 0); d.setUint16(L + 4, subs.length); let at = data;
  subs.forEach((s, i) => { const e = ext + i * 8; d.setUint16(L + 6 + i * 2, e - L); d.setUint16(e, 1); d.setUint16(e + 2, 2); d.setUint32(e + 4, at - e); out.set(s, at); at += s.length + (s.length % 2); }); return out;
}

/** buffer: a finished OTF. style: {bold, italic, angle}. Returns a new ArrayBuffer. */
export function finishFont(buffer, pairs = [], style = {}) {
  const d = new DataView(buffer), n = d.getUint16(4), T = new Map(); for (let i = 0; i < n; i++) { const o = 12 + i * 16; T.set(tag(d, o), new Uint8Array(buffer.slice(d.getUint32(o + 8), d.getUint32(o + 8) + d.getUint32(o + 12)))); }
  const view = (t) => new DataView(T.get(t).buffer);
  if (T.has('OS/2')) { const v = view('OS/2'); v.setUint16(4, style.bold ? 700 : 400); const keep = v.getUint16(62) & ~0b1100001; v.setUint16(62, keep | (style.italic ? 1 : 0) | (style.bold ? 32 : 0) | (!style.bold && !style.italic ? 64 : 0)); }
  if (T.has('head')) view('head').setUint16(44, (style.bold ? 1 : 0) | (style.italic ? 2 : 0));
  if (T.has('post')) view('post').setInt32(4, Math.round(-(style.angle || 0) * 65536));
  if (pairs.length) T.set('GPOS', gpos(pairs));
  view('head').setUint32(8, 0); const tags = [...T.keys()].sort(), k = Math.floor(Math.log2(tags.length)), total = 12 + tags.length * 16 + tags.reduce((s, t) => s + Math.ceil(T.get(t).length / 4) * 4, 0), out = new Uint8Array(total), o = new DataView(out.buffer);
  o.setUint32(0, d.getUint32(0)); o.setUint16(4, tags.length); o.setUint16(6, 16 << k); o.setUint16(8, k); o.setUint16(10, tags.length * 16 - (16 << k)); let at = 12 + tags.length * 16, head = 0;
  tags.forEach((t, i) => { const b = T.get(t), p = 12 + i * 16; for (let c = 0; c < 4; c++) o.setUint8(p + c, t.charCodeAt(c)); o.setUint32(p + 4, sum(b)); o.setUint32(p + 8, at); o.setUint32(p + 12, b.length); out.set(b, at); if (t === 'head') head = at; at += Math.ceil(b.length / 4) * 4; });
  o.setUint32(head + 8, (0xb1b0afba - sum(out)) >>> 0); return out.buffer;
}

/** Suggest kerning by comparing the white space between each pair with the space between plain letters. shapes: {ch: {adv, pts:[[x,y]…]}} (flattened outlines). */
export function autoKern(shapes, { capH = 700, strength = 1 } = {}) {
  const BANDS = 28, lo = -0.25 * capH, hi = 1.1 * capH, H = (hi - lo) / BANDS, prof = {};
  for (const [ch, g] of Object.entries(shapes)) {
    const L = new Float32Array(BANDS).fill(Infinity), R = new Float32Array(BANDS).fill(-Infinity); let any = false;
    for (const c of g.polys) for (let i = 0; i < c.length; i++) { const [x0, y0] = c[i], [x1, y1] = c[(i + 1) % c.length], n = Math.max(1, Math.ceil(Math.abs(y1 - y0) / (H / 2))); for (let k = 0; k <= n; k++) { const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n, b = Math.floor((y - lo) / H); if (b < 0 || b >= BANDS) continue; any = true; if (x < L[b]) L[b] = x; if (x > R[b]) R[b] = x; } }
    if (any) prof[ch] = { L, R, adv: g.adv };
  }
  const gap = (a, b) => { const g = []; let min = Infinity; for (let i = 0; i < BANDS; i++) { const l = prof[a].R[i], r = prof[b].L[i]; if (!Number.isFinite(l) && !Number.isFinite(r)) continue; const v = (Number.isFinite(l) ? prof[a].adv - l : capH * 0.3) + (Number.isFinite(r) ? r : capH * 0.3); g.push(v); if (Number.isFinite(l) && Number.isFinite(r)) min = Math.min(min, v); } const m = Math.min(...g), cap = m + capH * 0.22; return { area: g.reduce((s, v) => s + Math.min(v, cap), 0) / g.length, min: Number.isFinite(min) ? min : m }; };
  const ref = (p, d) => (prof[p[0]] && prof[p[1]] ? gap(p[0], p[1]) : d), U = ref('HH', null), Lw = ref('nn', U), out = {}; if (!U && !Lw) return out; const u = U || Lw, l = Lw || U, up = (c) => c !== c.toLowerCase();
  const A = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'].filter((c) => prof[c]), B = [...A, ...['.', ',', '-', '\'', '"', '’', '”', ':', ';'].filter((c) => prof[c])];
  const add = (a, b) => { const r = up(a) ? (up(b) || !/[a-z]/i.test(b) ? u : { area: (u.area + l.area) / 2, min: Math.min(u.min, l.min) }) : l, g = gap(a, b); let k = (r.area - g.area) * 0.42 * strength; k = Math.max(k, r.min * 0.5 - g.min); k = Math.max(-0.14 * capH, Math.min(0.08 * capH, k)); if (k > 0) k = g.min < r.min * 0.45 ? r.min * 0.45 - g.min : 0; k = Math.round(k / 5) * 5; if (Math.abs(k) >= 15) out[a + b] = k; };
  for (const a of A) for (const b of B) if (!(/[a-z]/.test(a) && up(b))) add(a, b); for (const a of ['.', ',', '-', '\'', '"', '‘', '“']) if (prof[a]) for (const b of A) add(a, b); return out;
}
