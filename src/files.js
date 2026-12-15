// File format helpers: ZIP (stored), WOFF 1.0 wrapper for OpenType fonts, data URL helpers.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();
const toBytes = (d) => (typeof d === 'string' ? enc.encode(d) : d instanceof Uint8Array ? d : new Uint8Array(d));

/** Build a ZIP archive (no compression). files: [{name, data: string|Uint8Array|ArrayBuffer}] → Blob */
export function makeZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = toBytes(f.data);
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

async function zlib(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(cs));
    return new Uint8Array(await out.arrayBuffer());
  } catch { return null; }
}

/** Convert an OpenType/TrueType (sfnt) ArrayBuffer into a WOFF 1.0 file (Uint8Array). */
export async function sfntToWoff(buf) {
  const src = new DataView(buf);
  const flavor = src.getUint32(0);
  const numTables = src.getUint16(4);
  const tables = [];
  for (let i = 0; i < numTables; i++) {
    const r = 12 + i * 16;
    tables.push({ tag: src.getUint32(r), checksum: src.getUint32(r + 4), offset: src.getUint32(r + 8), length: src.getUint32(r + 12) });
  }
  tables.sort((a, b) => a.tag - b.tag);
  let totalSfntSize = 12 + 16 * numTables;
  for (const t of tables) {
    t.orig = new Uint8Array(buf, t.offset, t.length);
    totalSfntSize += (t.length + 3) & ~3;
    const z = await zlib(t.orig);
    t.data = z && z.length < t.length ? z : t.orig;
  }
  let off = 44 + 20 * numTables;
  for (const t of tables) { t.woffOffset = off; off += (t.data.length + 3) & ~3; }
  const out = new Uint8Array(off);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x774f4646); dv.setUint32(4, flavor); dv.setUint32(8, off); dv.setUint16(12, numTables); dv.setUint16(14, 0);
  dv.setUint32(16, totalSfntSize); dv.setUint16(20, 1); dv.setUint16(22, 0);
  tables.forEach((t, i) => {
    const r = 44 + i * 20;
    dv.setUint32(r, t.tag); dv.setUint32(r + 4, t.woffOffset); dv.setUint32(r + 8, t.data.length);
    dv.setUint32(r + 12, t.length); dv.setUint32(r + 16, t.checksum);
    out.set(t.data, t.woffOffset);
  });
  return out;
}

export function canvasToBlob(c, type = 'image/png', q) {
  return new Promise((res) => c.toBlob(res, type, q));
}
export async function blobToBytes(b) { return new Uint8Array(await b.arrayBuffer()); }
export function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
export function readFileText(file) { return file.text(); }
