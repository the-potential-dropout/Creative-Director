// Stamp-based brush engine: each brush is a small textured "tip" placed along the stroke,
// with size and opacity driven by pen pressure, tilt, speed and taper.

export const BRUSHES = [
  { id: 'pen', label: 'Ink pen', icon: '🖋', shape: 'round', hard: 0.92, spacing: 0.05, flow: 1, build: false, pSize: 0.9, pOpa: 0, minSize: 0.12 },
  { id: 'pencil', label: 'Pencil', icon: '✏️', shape: 'grain', hard: 0.75, spacing: 0.14, flow: 0.45, build: true, pSize: 0.35, pOpa: 1, minSize: 0.5, tilt: true, sizeMul: 0.55 },
  { id: 'brush', label: 'Paint brush', icon: '🖌', shape: 'bristle', hard: 0.7, spacing: 0.04, flow: 0.9, build: false, pSize: 1, pOpa: 0.25, minSize: 0.04 },
  { id: 'marker', label: 'Marker', icon: '🖍', shape: 'chisel', aspect: 0.4, angle: -35, hard: 0.9, spacing: 0.04, flow: 1, build: false, pSize: 0.15, pOpa: 0, minSize: 0.7, blend: 'multiply' },
  { id: 'calligraphy', label: 'Calligraphy', icon: '✒️', shape: 'flat', aspect: 0.16, angle: 40, hard: 1, spacing: 0.025, flow: 1, build: false, pSize: 0.6, pOpa: 0, minSize: 0.3 },
  { id: 'airbrush', label: 'Airbrush', icon: '💨', shape: 'soft', hard: 0, spacing: 0.07, flow: 0.07, build: true, pSize: 0.3, pOpa: 1, minSize: 0.6, sizeMul: 3 },
  { id: 'charcoal', label: 'Charcoal', icon: '⬛', shape: 'grain', coarse: true, hard: 0.45, spacing: 0.1, flow: 0.65, build: true, pSize: 0.5, pOpa: 0.7, minSize: 0.4, tilt: true },
  { id: 'highlighter', label: 'Highlighter', icon: '🟨', shape: 'chisel', aspect: 0.55, angle: 0, hard: 1, spacing: 0.03, flow: 1, build: false, pSize: 0, pOpa: 0, minSize: 1, blend: 'multiply', opacity: 0.45, sizeMul: 2.2 },
];
export const ERASERS = {
  hard: { id: 'hard', label: 'Hard eraser', shape: 'round', hard: 0.95, spacing: 0.05, flow: 1, pSize: 0.6, pOpa: 0, minSize: 0.3 },
  soft: { id: 'soft', label: 'Soft eraser', shape: 'soft', hard: 0, spacing: 0.06, flow: 0.25, pSize: 0.3, pOpa: 1, minSize: 0.6, sizeMul: 1.6 },
};

const STAMP = 96;
const cache = new Map();

function noise(size, coarse) {
  const n = document.createElement('canvas');
  const g = coarse ? Math.max(8, size / 6) : size;
  n.width = n.height = g;
  const x = n.getContext('2d'), img = x.createImageData(g, g);
  for (let i = 0; i < img.data.length; i += 4) { const v = Math.random(); img.data[i + 3] = v < 0.18 ? 0 : 255 * (0.35 + 0.65 * v); }
  x.putImageData(img, 0, 0);
  return n;
}

/** Brush tip in the given colour (cached). */
export function getStamp(b, color) {
  const key = b.id + '|' + b.shape + '|' + color;
  if (cache.has(key)) return cache.get(key);
  if (cache.size > 64) cache.clear();
  const c = document.createElement('canvas'); c.width = c.height = STAMP;
  const x = c.getContext('2d'), r = STAMP / 2;
  const radial = (hard) => {
    const g = x.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, color); g.addColorStop(Math.min(0.99, Math.max(0, hard)), color); g.addColorStop(1, color + '00');
    return g;
  };
  if (b.shape === 'round') { x.fillStyle = radial(b.hard); x.beginPath(); x.arc(r, r, r, 0, Math.PI * 2); x.fill(); }
  else if (b.shape === 'soft') {
    const g = x.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, color); g.addColorStop(0.35, color + 'aa'); g.addColorStop(1, color + '00');
    x.fillStyle = g; x.fillRect(0, 0, STAMP, STAMP);
  } else if (b.shape === 'grain' || b.shape === 'bristle') {
    x.fillStyle = radial(b.hard); x.beginPath(); x.arc(r, r, r, 0, Math.PI * 2); x.fill();
    x.globalCompositeOperation = 'destination-in';
    if (b.shape === 'bristle') {
      // streaky bristles
      const s = document.createElement('canvas'); s.width = s.height = STAMP; const sx = s.getContext('2d');
      for (let i = 0; i < 26; i++) { sx.fillStyle = `rgba(0,0,0,${0.45 + Math.random() * 0.55})`; const y = Math.random() * STAMP; sx.fillRect(0, y, STAMP, 2 + Math.random() * 5); }
      sx.fillStyle = 'rgba(0,0,0,.55)'; sx.fillRect(0, 0, STAMP, STAMP);
      x.drawImage(s, 0, 0);
    } else x.drawImage(noise(STAMP, b.coarse), 0, 0, STAMP, STAMP);
    x.globalCompositeOperation = 'source-over';
  } else { // chisel / flat nib: an ellipse squashed by aspect
    x.fillStyle = radial(b.hard);
    x.beginPath(); x.ellipse(r, r, r, Math.max(2, r * (b.aspect || 0.3)), 0, 0, Math.PI * 2); x.fill();
  }
  cache.set(key, c);
  return c;
}

/** Place one stamp. */
export function stamp(ctx, b, tip, x, y, size, alpha) {
  if (size < 0.3 || alpha <= 0.002) return;
  ctx.globalAlpha = Math.min(1, alpha);
  let ang = 0;
  if (b.shape === 'chisel' || b.shape === 'flat') ang = ((b.angle || 0) * Math.PI) / 180;
  else if (b.shape === 'grain' || b.shape === 'soft') ang = Math.random() * Math.PI * 2;
  if (ang) { ctx.translate(x, y); ctx.rotate(ang); ctx.drawImage(tip, -size / 2, -size / 2, size, size); ctx.setTransform(1, 0, 0, 1, 0, 0); }
  else ctx.drawImage(tip, x - size / 2, y - size / 2, size, size);
}
