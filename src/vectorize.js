// Turns a raster frame into SVG paths: reduce to a few colours, trace each colour's pixel edges, then simplify and smooth.
import { quantize, applyPalette } from 'gifenc';

function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const A = pts[a], B = pts[b], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + B[0] * A[1] - B[1] * A[0]) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Trace the boundary loops of a binary mask (1 = inside). Returns arrays of [x,y] vertices on pixel corners. */
function traceMask(mask, W, H) {
  const W1 = W + 1;
  const next = new Map(); // vertex key -> list of next vertex keys (directed edges, inside on the right in screen coords)
  const add = (x1, y1, x2, y2) => { const k = y1 * W1 + x1; const v = y2 * W1 + x2; const l = next.get(k); if (l) l.push(v); else next.set(k, [v]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mask[y * W + x]) continue;
    if (y === 0 || !mask[(y - 1) * W + x]) add(x, y, x + 1, y);
    if (x === W - 1 || !mask[y * W + x + 1]) add(x + 1, y, x + 1, y + 1);
    if (y === H - 1 || !mask[(y + 1) * W + x]) add(x + 1, y + 1, x, y + 1);
    if (x === 0 || !mask[y * W + x - 1]) add(x, y + 1, x, y);
  }
  const loops = [];
  for (const [start] of next) {
    let l = next.get(start);
    while (l && l.length) {
      const loop = []; let k = start, guard = 0;
      do {
        loop.push([k % W1, Math.floor(k / W1)]);
        const lst = next.get(k); if (!lst || !lst.length) break;
        const v = lst.pop(); if (!lst.length) next.delete(k);
        k = v;
      } while (k !== start && ++guard < 4e6);
      if (loop.length > 2) loops.push(loop);
      l = next.get(start);
    }
  }
  return loops;
}

function loopToPath(loop, eps, scale) {
  const pts = rdp([...loop, loop[0]], eps).slice(0, -1);
  if (pts.length < 3) return '';
  const f = (v) => +(v * scale).toFixed(1);
  // smooth with quadratic curves through edge midpoints
  const n = pts.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let m = mid(pts[n - 1], pts[0]);
  let d = `M${f(m[0])} ${f(m[1])}`;
  for (let i = 0; i < n; i++) { const p = pts[i], q = mid(p, pts[(i + 1) % n]); d += `Q${f(p[0])} ${f(p[1])} ${f(q[0])} ${f(q[1])}`; }
  return d + 'Z';
}

/**
 * Vectorize a canvas. Returns SVG markup for the inner content (paths only) plus the colours used.
 * colors: 2–32, detail: 0.25–1 (fraction of resolution used for tracing).
 */
export function vectorizeCanvas(canvas, { colors = 12, detail = 0.5 } = {}) {
  const W = Math.max(8, Math.round(canvas.width * detail)), H = Math.max(8, Math.round(canvas.height * detail));
  const t = document.createElement('canvas'); t.width = W; t.height = H;
  const tx = t.getContext('2d', { willReadFrequently: true }); tx.drawImage(canvas, 0, 0, W, H);
  const { data } = tx.getImageData(0, 0, W, H);
  const palette = quantize(data, colors, { format: 'rgba4444', oneBitAlpha: true });
  const index = applyPalette(data, palette, 'rgba4444');
  const counts = new Array(palette.length).fill(0);
  for (let i = 0; i < index.length; i++) counts[index[i]]++;
  const order = palette.map((p, i) => i).filter((i) => palette[i][3] > 0 && counts[i] > 0).sort((a, b) => counts[b] - counts[a]);
  const scale = canvas.width / W;
  let out = '';
  const mask = new Uint8Array(W * H);
  for (const k of order) {
    for (let i = 0; i < index.length; i++) mask[i] = index[i] === k ? 1 : 0;
    const d = traceMask(mask, W, H).map((l) => loopToPath(l, 0.9, scale)).join('');
    if (!d) continue;
    const [r, g, b] = palette[k];
    out += `<path fill="rgb(${r},${g},${b})" fill-rule="evenodd" d="${d}"/>`;
  }
  return out;
}
