// Pixel-art engine: downscale to a pixel grid, limit/match colours (adaptive or retro palettes),
// dither, outline, trim, and upscale with crisp nearest-neighbour pixels. Works on single images and whole animations.
import { quantize } from 'gifenc';

const hex = (s) => s.match(/../g).map((h) => parseInt(h, 16));
export const PALETTES = {
  adaptive: { label: 'Adaptive (best colours for the image)', colors: null },
  gameboy: { label: 'Game Boy (4 greens)', colors: ['0f380f', '306230', '8bac0f', '9bbc0f'].map(hex) },
  pico8: { label: 'PICO-8 style (16)', colors: ['000000', '1d2b53', '7e2553', '008751', 'ab5236', '5f574f', 'c2c3c7', 'fff1e8', 'ff004d', 'ffa300', 'ffec27', '00e436', '29adff', '83769c', 'ff77a8', 'ffccaa'].map(hex) },
  nes: { label: 'NES style (24)', colors: ['000000', 'fcfcfc', 'bcbcbc', '7c7c7c', 'a4e4fc', '3cbcfc', '0078f8', '0000fc', 'b8b8f8', '6888fc', '0058f8', '0000bc', 'd8b8f8', '9878f8', '6844fc', 'f8b8f8', 'f878f8', 'd800cc', 'f8a4c0', 'f85898', 'e40058', 'f0d0b0', 'f87858', 'f83800'].map(hex) },
  cga: { label: 'CGA (4)', colors: ['000000', '55ffff', 'ff55ff', 'ffffff'].map(hex) },
  sepia: { label: 'Sepia (8)', colors: ['2b1d0e', '4a3520', '6b4f33', '8c6a48', 'ad8760', 'c9a77d', 'e0c9a2', 'f5ead4'].map(hex) },
  gray: { label: 'Grayscale (8)', colors: [0, 36, 73, 109, 146, 182, 219, 255].map((v) => [v, v, v]) },
  onebit: { label: '1-bit (black & white)', colors: [[0, 0, 0], [255, 255, 255]] },
};

export const PIXEL_PRESETS = [
  { id: 'suggested', label: 'Suggested (auto)', density: 0, colors: 0, palette: 'adaptive', dither: 'none', scale: 10 },
  { id: 'rpg', label: 'RPG sprite', density: 64, colors: 16, palette: 'adaptive', dither: 'none', scale: 12 },
  { id: 'trim', label: 'Trim sprites', density: 64, colors: 16, palette: 'adaptive', dither: 'none', trim: true, scale: 12 },
  { id: 'retro8', label: 'Sprite 8c + dither', density: 64, colors: 8, palette: 'adaptive', dither: 'fs', scale: 12 },
  { id: 'indexed', label: 'Indexed 256c', density: 96, colors: 256, palette: 'adaptive', dither: 'none', scale: 8 },
  { id: 'icon', label: 'UI icon (32px)', density: 32, colors: 32, palette: 'adaptive', dither: 'none', scale: 20 },
  { id: 'gameboy', label: 'Game Boy', density: 120, colors: 4, palette: 'gameboy', dither: 'bayer', scale: 6 },
  { id: 'pico8', label: 'PICO-8 style', density: 128, colors: 16, palette: 'pico8', dither: 'none', scale: 6 },
  { id: 'nes', label: 'NES style', density: 160, colors: 24, palette: 'nes', dither: 'bayer', scale: 5 },
  { id: 'hd', label: 'HD pixel (soft)', density: 240, colors: 64, palette: 'adaptive', dither: 'none', scale: 4 },
  { id: 'chunky', label: 'Chunky mosaic', density: 40, colors: 0, palette: 'adaptive', dither: 'none', scale: 16 },
  { id: 'onebit', label: '1-bit', density: 160, colors: 2, palette: 'onebit', dither: 'fs', scale: 5 },
  { id: 'outline', label: 'Outlined sprite', density: 64, colors: 16, palette: 'adaptive', dither: 'none', outline: true, scale: 12 },
];

export function suggestDensity(w, h) {
  const L = Math.max(w, h);
  if (L >= 3000) return 192; if (L >= 2200) return 160; if (L >= 1500) return 128; if (L >= 1000) return 96;
  if (L >= 700) return 80; if (L >= 450) return 64; if (L >= 280) return 48; if (L >= 180) return 40;
  return Math.max(16, Math.round(L));
}
export function gridSize(w, h, density) {
  const s = density / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);

function nearest(r, g, b, pal) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < pal.length; i++) {
    const p = pal[i], dr = r - p[0], dg = g - p[1], db = b - p[2];
    const d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

/** Build one palette from one or many canvases (shared palette = no colour flicker across video frames). */
export function buildPalette(sources, opts) {
  if (opts.palette && opts.palette !== 'adaptive') return PALETTES[opts.palette].colors;
  if (!opts.colors) return null;
  const parts = [];
  const step = Math.max(1, Math.ceil(sources.length / 24));
  for (let i = 0; i < sources.length; i += step) {
    const s = sources[i], g = gridSize(s.width, s.height, Math.min(128, opts.density || 96));
    const c = document.createElement('canvas'); c.width = g.w; c.height = g.h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(s, 0, 0, g.w, g.h);
    parts.push(x.getImageData(0, 0, g.w, g.h).data);
  }
  const all = new Uint8ClampedArray(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return quantize(all, Math.max(2, Math.min(256, opts.colors)), { format: 'rgb444' }).map((p) => p.slice(0, 3));
}

/**
 * Convert a canvas/image to pixel art at grid resolution.
 * opts: {density, colors, palette, dither:'none'|'fs'|'bayer', outline, outlineColor, trim, sharedPalette}
 * Returns {canvas (grid size), palette}.
 */
export function pixelate(src, opts) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const density = opts.density || suggestDensity(sw, sh);
  const g = gridSize(sw, sh, density);
  const c = document.createElement('canvas'); c.width = g.w; c.height = g.h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, g.w, g.h);
  const img = x.getImageData(0, 0, g.w, g.h), d = img.data;
  for (let i = 3; i < d.length; i += 4) d[i] = d[i] < 128 ? 0 : 255; // crisp alpha
  const pal = opts.sharedPalette || buildPalette([c], { ...opts, density });
  if (pal) {
    const W = g.w, H = g.h;
    if (opts.dither === 'fs') {
      const f = new Float32Array(W * H * 3);
      for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { f[j] = d[i]; f[j + 1] = d[i + 1]; f[j + 2] = d[i + 2]; }
      for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
        const i = y * W + xx, j = i * 3;
        if (!d[i * 4 + 3]) continue;
        const k = nearest(f[j], f[j + 1], f[j + 2], pal), p = pal[k];
        const er = f[j] - p[0], eg = f[j + 1] - p[1], eb = f[j + 2] - p[2];
        d[i * 4] = p[0]; d[i * 4 + 1] = p[1]; d[i * 4 + 2] = p[2];
        const push = (dx, dy, w) => { const X = xx + dx, Y = y + dy; if (X < 0 || X >= W || Y >= H) return; const q = (Y * W + X) * 3; f[q] += er * w; f[q + 1] += eg * w; f[q + 2] += eb * w; };
        push(1, 0, 7 / 16); push(-1, 1, 3 / 16); push(0, 1, 5 / 16); push(1, 1, 1 / 16);
      }
    } else {
      const spread = opts.dither === 'bayer' ? (255 / Math.sqrt(Math.max(2, pal.length))) * 0.55 : 0;
      for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
        const i = (y * W + xx) * 4; if (!d[i + 3]) continue;
        const t = spread ? BAYER[(y & 3) * 4 + (xx & 3)] * spread : 0;
        const p = pal[nearest(d[i] + t, d[i + 1] + t, d[i + 2] + t, pal)];
        d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2];
      }
    }
  }
  if (opts.outline) {
    const oc = hexToRgb(opts.outlineColor || '#14121a'), W = g.w, H = g.h, a = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) a[i] = d[i * 4 + 3] ? 1 : 0;
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const i = y * W + xx; if (a[i]) continue;
      if ((xx > 0 && a[i - 1]) || (xx < W - 1 && a[i + 1]) || (y > 0 && a[i - W]) || (y < H - 1 && a[i + W])) {
        d[i * 4] = oc[0]; d[i * 4 + 1] = oc[1]; d[i * 4 + 2] = oc[2]; d[i * 4 + 3] = 255;
      }
    }
  }
  x.putImageData(img, 0, 0);
  let out = c;
  if (opts.trim) {
    let x0 = g.w, y0 = g.h, x1 = -1, y1 = -1;
    for (let y = 0; y < g.h; y++) for (let xx = 0; xx < g.w; xx++) if (d[(y * g.w + xx) * 4 + 3]) { x0 = Math.min(x0, xx); x1 = Math.max(x1, xx); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 >= 0) { out = document.createElement('canvas'); out.width = x1 - x0 + 1; out.height = y1 - y0 + 1; out.getContext('2d').drawImage(c, -x0, -y0); }
  }
  return { canvas: out, palette: pal, density };
}

/** Scale up with hard pixel edges. */
export function upscale(small, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(small, 0, 0, w, h);
  return c;
}

export function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

/** Palette + indices for game engines. */
export function paletteIndices(canvas) {
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  const map = new Map(), palette = [], indices = new Array(canvas.width * canvas.height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const k = (data[i] << 24 | data[i + 1] << 16 | data[i + 2] << 8 | data[i + 3]) >>> 0;
    let idx = map.get(k);
    if (idx === undefined) { idx = palette.length; map.set(k, idx); palette.push([data[i], data[i + 1], data[i + 2], data[i + 3]]); }
    indices[p] = idx;
  }
  return { palette, indices };
}

/** Real palette-mode PNG (colour type 3). Returns Uint8Array, or null if more than 256 colours. */
export async function indexedPng(canvas) {
  const { palette, indices } = paletteIndices(canvas);
  if (palette.length > 256) return null;
  const W = canvas.width, H = canvas.height;
  const raw = new Uint8Array((W + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (W + 1)] = 0; for (let x = 0; x < W; x++) raw[y * (W + 1) + 1 + x] = indices[y * W + x]; }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
    dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8); dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length))); return out;
  };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer);
  hv.setUint32(0, W); hv.setUint32(4, H); ihdr[8] = 8; ihdr[9] = 3;
  const plte = new Uint8Array(palette.length * 3); palette.forEach((p, i) => plte.set(p.slice(0, 3), i * 3));
  const trns = new Uint8Array(palette.map((p) => p[3]));
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte)];
  if (palette.some((p) => p[3] < 255)) parts.push(chunk('tRNS', trns));
  parts.push(chunk('IDAT', z), chunk('IEND', new Uint8Array()));
  const total = parts.reduce((n, p) => n + p.length, 0), png = new Uint8Array(total);
  let o = 0; for (const p of parts) { png.set(p, o); o += p.length; }
  return png;
}
