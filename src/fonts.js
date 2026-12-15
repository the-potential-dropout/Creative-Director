// Font designer: start from an open-source preset or a blank font, reshape every glyph at once,
// edit points, draw outlines by hand, and export OTF + WOFF + CSS in a ready-to-share package.
import { parse, Font, Glyph, Path } from 'opentype.js';
import { $, $$, toast, dialog, confirmDlg, promptDlg, esc, timeAgo } from './ui.js';
import { listProjects, saveProject, loadProject, deleteProject, exportFile, pickFile, storageLocation, isNative } from './storage.js';
import { makeZip, sfntToWoff } from './files.js';
import { finishFont, autoKern } from './sfnt.js';

export const PRESETS = [
  { id: 'Roboto', label: 'Roboto', kind: 'Sans serif', subsets: ['latin-ext', 'greek', 'math', 'symbols'] },
  { id: 'Merriweather', label: 'Merriweather', kind: 'Serif', subsets: ['latin-ext'] },
  { id: 'BebasNeue', label: 'Bebas Neue', kind: 'Display caps', subsets: ['latin-ext'] },
  { id: 'Pacifico', label: 'Pacifico', kind: 'Script', subsets: ['latin-ext'] },
  { id: 'Lobster', label: 'Lobster', kind: 'Bold script', subsets: ['latin-ext'] },
  { id: 'FiraMono', label: 'Fira Mono', kind: 'Monospace', subsets: ['latin-ext', 'greek', 'symbols2'] },
];
export const GROUPS = [
  { id: 'upper', label: 'Uppercase', chars: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] },
  { id: 'lower', label: 'Lowercase', chars: [...'abcdefghijklmnopqrstuvwxyz'] },
  { id: 'num', label: 'Numbers', chars: [...'0123456789¹²³½¼¾'] },
  { id: 'punct', label: 'Punctuation', chars: [...'.,:;!?¡¿\'"()[]{}/\\|&@#*…·•§¶†‡_'] },
  { id: 'dash', label: 'Dashes & quotes', chars: [...'-–—‘’‚“”„‹›«»′″'] },
  { id: 'sym', label: 'Symbols & currency', chars: [...'$€£¢¥¤%‰+−×÷=≠±<>≤≥~^`©®™°µ¬¦'] },
  { id: 'marks', label: 'Accent marks', chars: [...'´¨ˆ˜˚¸ˇ¯˘˙˝˛'] },
  { id: 'accented', label: 'Accented letters', chars: [...'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿıŒœŠšŽžŸĞğŞşİŁłĆćŃńŚśŹźŻżĄąĘęČčĎďĚěŇňŘřŤťŮůŐőŰűĀāĒēĪīŌōŪū'] },
  { id: 'greek', label: 'Greek', chars: [...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρσςτυφχψωΆΈΉΊΌΎΏάέήίόύώϊϋΪΫϑϕϖϵ'] },
  { id: 'math', label: 'Math', chars: [...'+−×÷±∓·∗∘√∛∜∑∏∐∫∬∭∮∂∇∆∞∝′″‴=≠≈≅≡≢∼≃<>≤≥≪≫≺≻∣∤∥⊥∠∡∈∉∋⊂⊃⊆⊇⊄∪∩∅∖ℕℤℚℝℂℙℵ∀∃∄¬∧∨⊕⊗⊙⇒⇐⇔→←↔↑↓↦∴∵⊢⊨⊤⌈⌉⌊⌋⟨⟩‰‱ℏℓ℘ℑℜ∎°⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞'] },
];
const BASE_CHARS = [...new Set(GROUPS.flatMap((g) => g.chars))];
let CHARSET = [...BASE_CHARS]; // plus any custom characters the user adds (F.extra)
// Combining mark (from Unicode decomposition) -> the spacing accent glyph used to build it
const MARKS = { '\u0300': '`', '\u0301': '´', '\u0302': 'ˆ', '\u0303': '˜', '\u0304': '¯', '\u0306': '˘', '\u0307': '˙', '\u0308': '¨',
  '\u030A': '˚', '\u030B': '˝', '\u030C': 'ˇ', '\u0327': '¸', '\u0328': '˛' };
const OFL_URL = 'https://openfontlicense.org';
const T0 = { sx: 1, sy: 1, weight: 0, slant: 0, bend: 0, wave: 0, taper: 0, track: 0, rand: 0, seed: 1 };
const SLIDERS = ['sx', 'sy', 'weight', 'slant', 'bend', 'wave', 'taper', 'track', 'rand'];

const F = {
  name: 'Untitled font', family: 'My Font', designer: '', license: 'OFL-1.1', source: null,
  asc: 800, desc: -200, capH: 700, xH: 500, spaceAdv: 250,
  glyphs: {}, extra: [], kern: {}, t: { ...T0 },
  cur: 'A', tool: 'select', view: { s: 0.4, ox: 0, oy: 0, fitted: false },
  undo: [], redo: [], dirty: false, saved: false, sel: null,
};
const presetCache = {}; // id -> parsed opentype font
let cv, cx, stage;

// ---------------------------------------------------------------- geometry
const node = (x, y) => ({ x, y, hi: null, ho: null });
const clone = (o) => JSON.parse(JSON.stringify(o));

function englishName(font, key) {
  try {
    if (font.getEnglishName) { const v = font.getEnglishName(key); if (v) return v; }
    const n = font.names || {};
    for (const table of [n, n.windows, n.unicode, n.macintosh]) if (table && table[key]) return table[key].en || Object.values(table[key])[0];
  } catch { /* ignore */ }
  return '';
}

function commandsToContours(cmds) {
  const contours = []; let cur = null;
  for (const c of cmds) {
    if (c.type === 'M') { cur = [node(c.x, c.y)]; contours.push(cur); }
    else if (!cur) continue;
    else if (c.type === 'L') cur.push(node(c.x, c.y));
    else if (c.type === 'C') { const p = cur[cur.length - 1]; p.ho = { x: c.x1, y: c.y1 }; const n = node(c.x, c.y); n.hi = { x: c.x2, y: c.y2 }; cur.push(n); }
    else if (c.type === 'Q') {
      const p = cur[cur.length - 1];
      p.ho = { x: p.x + (2 / 3) * (c.x1 - p.x), y: p.y + (2 / 3) * (c.y1 - p.y) };
      const n = node(c.x, c.y); n.hi = { x: c.x + (2 / 3) * (c.x1 - c.x), y: c.y + (2 / 3) * (c.y1 - c.y) }; cur.push(n);
    } else if (c.type === 'Z') {
      if (cur.length > 1) {
        const a = cur[0], b = cur[cur.length - 1];
        if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01) { a.hi = b.hi; cur.pop(); }
      }
      cur = null;
    }
  }
  return contours.filter((c) => c.length >= 2);
}

function glyphFromOT(font, ch) {
  const g = font.charToGlyph(ch);
  if (!g || g.index === 0) return null;
  const s = 1000 / font.unitsPerEm;
  const p = g.getPath(0, 0, font.unitsPerEm);
  const cmds = p.commands.map((c) => {
    const o = { type: c.type };
    for (const k of ['x', 'y', 'x1', 'y1', 'x2', 'y2']) if (c[k] !== undefined) o[k] = (k[0] === 'y' ? -c[k] : c[k]) * s;
    return o;
  });
  return { adv: Math.round((g.advanceWidth || 0) * s), contours: roundContours(commandsToContours(cmds)) };
}
function roundContours(cs) {
  const r = (p) => p && { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
  return cs.map((c) => c.map((n) => ({ x: r(n).x, y: r(n).y, hi: r(n.hi), ho: r(n.ho) })));
}

function contourArea(c) {
  let a = 0; const pts = [];
  c.forEach((n) => { if (n.hi) pts.push(n.hi); pts.push(n); if (n.ho) pts.push(n.ho); });
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
  return a / 2;
}
function reverseContour(c) { return c.slice().reverse().map((n) => ({ x: n.x, y: n.y, hi: n.ho, ho: n.hi })); }
function outerSign(contours) {
  let best = 0, sign = 1;
  for (const c of contours) { const a = contourArea(c); if (Math.abs(a) > best) { best = Math.abs(a); sign = Math.sign(a) || 1; } }
  return sign;
}

const norm = (x, y) => { const l = Math.hypot(x, y); return l > 1e-9 ? { x: x / l, y: y / l } : { x: 0, y: 0 }; };
// Flatten a contour into a dense polyline, remembering which points are sharp corners.
function flatten(c) {
  const n = c.length, out = [];
  const bez = (a, b, cc, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * cc + t * t * t * d; };
  for (let i = 0; i < n; i++) {
    const a = c[i], b = c[(i + 1) % n], p = c[(i - 1 + n) % n];
    // A point is smooth when the curve passes through it without changing direction
    const inP = a.hi || (p.ho ? p.ho : p), outP = a.ho || (b.hi ? b.hi : b);
    const tin = norm(a.x - inP.x, a.y - inP.y), tout = norm(outP.x - a.x, outP.y - a.y);
    const corner = !(a.hi || a.ho || p.ho || b.hi) || tin.x * tout.x + tin.y * tout.y < 0.94;
    out.push({ x: a.x, y: a.y, corner });
    if (a.ho || b.hi) {
      const c1 = a.ho || a, c2 = b.hi || b;
      const len = Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(b.x - c2.x, b.y - c2.y);
      const steps = Math.max(4, Math.min(32, Math.ceil(len / 12)));
      for (let k = 1; k < steps; k++) { const t = k / steps; out.push({ x: bez(a.x, c1.x, c2.x, b.x, t), y: bez(a.y, c1.y, c2.y, b.y, t), corner: false }); }
    }
  }
  return out.filter((q, i) => { const r = out[(i + 1) % out.length]; return out.length < 3 || Math.hypot(q.x - r.x, q.y - r.y) > 0.05; });
}
// Closed-polyline simplification that always keeps corners
function simplifyClosed(pts, eps) {
  if (pts.length < 8) return pts;
  let start = pts.findIndex((p) => p.corner); if (start < 0) start = 0;
  const ring = [...pts.slice(start), ...pts.slice(0, start), pts[start]];
  const res = [];
  let a = 0;
  for (let i = 1; i < ring.length; i++) {
    if (ring[i].corner || i === ring.length - 1) { const part = rdp(ring.slice(a, i + 1), eps); res.push(...part.slice(0, -1)); a = i; }
  }
  return res.length >= 3 ? res : pts;
}
function polyToSmoothContour(pts) {
  const n = pts.length;
  return pts.map((p, i) => {
    const nd = node(p.x, p.y);
    if (!p.corner && n > 2) {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
      const dA = Math.hypot(p.x - a.x, p.y - a.y), dB = Math.hypot(b.x - p.x, b.y - p.y);
      const t = norm(b.x - a.x, b.y - a.y);
      nd.hi = { x: p.x - t.x * dA / 3, y: p.y - t.y * dA / 3 }; nd.ho = { x: p.x + t.x * dB / 3, y: p.y + t.y * dB / 3 };
    }
    return nd;
  });
}
function offsetContours(contours, d) {
  if (!d) return contours;
  const sgn = outerSign(contours); // +1: filled side is on the left of travel
  return contours.map((c) => {
    const pts = flatten(c), n = pts.length;
    if (n < 3) return c;
    const off = pts.map((p, i) => {
      const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
      const tin = norm(p.x - prev.x, p.y - prev.y), tout = norm(next.x - p.x, next.y - p.y);
      let t = norm(tin.x + tout.x, tin.y + tout.y);
      if (!t.x && !t.y) t = tout;
      const cos = tin.x * t.x + tin.y * t.y;
      const k = d / Math.max(0.35, cos); // miter, limited for very sharp corners
      const nx = sgn > 0 ? t.y : -t.y, ny = sgn > 0 ? -t.x : t.x; // outward normal
      return { x: p.x + nx * k, y: p.y + ny * k, corner: p.corner };
    });
    return polyToSmoothContour(simplifyClosed(off, 0.8));
  });
}

function isIdentity(t) { return SLIDERS.every((k) => Math.abs(t[k] - T0[k]) < 1e-6); }

// Deterministic per-character randomness, so the same seed always gives the same font
function rng(seed, ch) {
  let h = (seed * 2654435761) ^ ch.codePointAt(0) * 40503;
  return () => { h |= 0; h = (h + 0x6d2b79f5) | 0; let x = Math.imul(h ^ (h >>> 15), 1 | h); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
function randomParams(t, ch) {
  if (!t.rand || !ch) return null;
  const r = rng(t.seed | 0, ch), A = t.rand, TAU = Math.PI * 2;
  const f = () => TAU / (220 + r() * 480);
  const rot = (r() - 0.5) * A * 0.12 * Math.PI / 180;
  return { amp: A * 0.55, f1: f(), f2: f(), f3: f(), f4: f(), p1: r() * TAU, p2: r() * TAU, p3: r() * TAU, p4: r() * TAU,
    cos: Math.cos(rot), sin: Math.sin(rot), s: 1 + (r() - 0.5) * A / 700, shift: (r() - 0.5) * A * 0.35 };
}

/** Apply the whole-font style to one glyph. Returns a new {adv, contours}. */
function styled(g, t = F.t, ch = null) {
  if (!g) return null;
  if (isIdentity(t)) return g;
  const w = t.weight;
  let cs = w ? offsetContours(g.contours, w) : g.contours;
  const adv0 = g.adv + 2 * w;
  const c = adv0 / 2 || 1;
  const capH = F.capH || 700;
  const tan = Math.tan((t.slant * Math.PI) / 180);
  const R = randomParams(t, ch);
  const F1 = (x, y) => {
    x += w;
    if (R) {
      const dx = R.amp * (Math.sin(x * R.f1 + R.p1) + Math.sin(y * R.f2 + R.p2)) / 2;
      const dy = R.amp * (Math.sin(x * R.f3 + R.p3) + Math.sin(y * R.f4 + R.p4)) / 2;
      const ox = x + dx - c, oy = y + dy - capH / 2;
      x = c + (ox * R.cos - oy * R.sin) * R.s; y = capH / 2 + (ox * R.sin + oy * R.cos) * R.s + R.shift;
    }
    if (t.taper) x = c + (x - c) * (1 - (t.taper / 100) * (y / capH));
    if (t.wave) x += t.wave * Math.sin((2 * Math.PI * y) / capH);
    if (t.bend) { const u = (x - c) / c; y += t.bend * (1 - Math.min(4, u * u)); }
    x *= t.sx; y *= t.sy;
    x += y * tan;
    return { x, y };
  };
  const mp = (q) => q && F1(q.x, q.y);
  cs = cs.map((con) => con.map((p) => { const a = F1(p.x, p.y); return { x: a.x, y: a.y, hi: mp(p.hi), ho: mp(p.ho) }; }));
  return { adv: Math.max(0, adv0 * t.sx + t.track), contours: cs };
}

function tracePath(ctx, contours, map) {
  for (const c of contours) {
    const n = c.length; if (n < 2) continue;
    const p0 = map(c[0].x, c[0].y); ctx.moveTo(p0[0], p0[1]);
    for (let i = 0; i < n; i++) {
      const a = c[i], b = c[(i + 1) % n];
      const bb = map(b.x, b.y);
      if (a.ho || b.hi) {
        const c1 = map((a.ho || a).x, (a.ho || a).y), c2 = map((b.hi || b).x, (b.hi || b).y);
        ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], bb[0], bb[1]);
      } else ctx.lineTo(bb[0], bb[1]);
    }
    ctx.closePath();
  }
}

function otPath(contours) {
  const p = new Path();
  const R = (v) => Math.round(v);
  for (const c of contours) {
    const n = c.length; if (n < 2) continue;
    p.moveTo(R(c[0].x), R(c[0].y));
    for (let i = 0; i < n; i++) {
      const a = c[i], b = c[(i + 1) % n];
      if (a.ho || b.hi) { const c1 = a.ho || a, c2 = b.hi || b; p.curveTo(R(c1.x), R(c1.y), R(c2.x), R(c2.y), R(b.x), R(b.y)); }
      else if (i < n - 1) p.lineTo(R(b.x), R(b.y));
    }
    p.close();
  }
  return p;
}

// Ramer–Douglas–Peucker
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const A = pts[a], B = pts[b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i].x - dx * pts[i].y + B.x * A.y - B.y * A.x) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function polyToContour(pts, smooth) {
  const n = pts.length;
  return pts.map((p, i) => {
    const nd = node(p.x, p.y);
    if (smooth && n > 2) {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
      const tx = (b.x - a.x) / 6, ty = (b.y - a.y) / 6;
      nd.hi = { x: p.x - tx, y: p.y - ty }; nd.ho = { x: p.x + tx, y: p.y + ty };
    }
    return nd;
  });
}
function strokeOutline(pts, width) {
  const r = width / 2, L = [], Rr = [];
  const n = pts.length;
  if (n === 1) { const c = []; for (let k = 0; k < 12; k++) c.push({ x: pts[0].x + r * Math.cos((k / 12) * 2 * Math.PI), y: pts[0].y + r * Math.sin((k / 12) * 2 * Math.PI) }); return c; }
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const t = norm(b.x - a.x, b.y - a.y);
    L.push({ x: pts[i].x - t.y * r, y: pts[i].y + t.x * r });
    Rr.push({ x: pts[i].x + t.y * r, y: pts[i].y - t.x * r });
  }
  const cap = (p, from) => { const out = []; for (let k = 1; k < 6; k++) { const ang = from + (k / 6) * Math.PI; out.push({ x: p.x + r * Math.cos(ang), y: p.y + r * Math.sin(ang) }); } return out; };
  const tEnd = norm(pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y);
  const tStart = norm(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const angEnd = Math.atan2(tEnd.x, -tEnd.y);   // direction of the left normal at the end
  const angStart = Math.atan2(-tStart.x, tStart.y);
  return [...L, ...cap(pts[n - 1], angEnd), ...Rr.reverse(), ...cap(pts[0], angStart)];
}

// ---------------------------------------------------------------- setup
export function initFonts() {
  cv = $('#f-canvas'); cx = cv.getContext('2d'); stage = $('#f-stage');
  $('#f-presets').innerHTML = PRESETS.map((p) =>
    `<button data-preset="${p.id}" style="font-family:'CD-${p.id}'">${esc(p.label)}<small>${esc(p.kind)}</small></button>`).join('') +
    `<button data-preset="blank">Blank<small>Draw from scratch</small></button>`;
  // Show presets in their own typeface
  PRESETS.forEach((p) => {
    const ff = new FontFace('CD-' + p.id, `url(./fonts/${p.id}.woff)`);
    ff.load().then((f) => document.fonts.add(f)).catch(() => {});
  });
  $('#f-presets').addEventListener('click', (e) => { const b = e.target.closest('[data-preset]'); if (b) choosePreset(b.dataset.preset); });
  $('#panel-font').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) action(b.dataset.f); });
  $$('#panel-font [data-ftool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.ftool)));
  $('#f-grid').addEventListener('click', (e) => { const b = e.target.closest('.gcell'); if (b) selectGlyph(b.dataset.ch); });

  const tmap = { sx: [(v) => v / 100, (v) => v + '%'], sy: [(v) => v / 100, (v) => v + '%'], weight: [(v) => v, (v) => (v > 0 ? '+' : '') + v],
    slant: [(v) => v, (v) => v + '°'], bend: [(v) => v, (v) => v], wave: [(v) => v, (v) => v], taper: [(v) => v, (v) => v + '%'], track: [(v) => v, (v) => v],
    rand: [(v) => v, (v) => (v ? v + '%' : 'off')] };
  for (const [k, [toVal, fmt]] of Object.entries(tmap)) {
    const el = $('#t-' + k);
    el.addEventListener('input', () => { F.t[k] = toVal(+el.value); $('#t-' + k + '-v').textContent = fmt(+el.value); onStyleChanged(); });
    el._fmt = fmt; el._from = (v) => (k === 'sx' || k === 'sy' ? Math.round(v * 100) : v);
  }
  $('#f-family').addEventListener('input', (e) => { F.family = e.target.value; markDirty(); });
  $('#f-designer').addEventListener('input', (e) => { F.designer = e.target.value; markDirty(); });
  $('#f-license').addEventListener('change', (e) => { F.license = e.target.value; markDirty(); syncLicense(); });
  $('#f-adv').addEventListener('change', (e) => {
    const g = F.glyphs[F.cur]; if (!g) return;
    pushUndo(); g.adv = Math.max(0, Math.min(3000, +e.target.value || 0)); afterEdit();
  });
  $('#f-preview-text').addEventListener('input', renderPreviewText);
  $('#f-preview-size').addEventListener('input', renderPreviewText);
  $('#f-group').addEventListener('change', () => { buildGrid(); const first = $('#f-grid .gcell'); if (first && !cellsFor(F.cur).length) selectGlyph(first.dataset.ch); else selectGlyph(F.cur); });
  $('#f-addchar').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); action('addchar'); } });

  setupPointer();
  new ResizeObserver(() => { sizeCanvas(); if (!F.view.fitted) fitView(); draw(); }).observe(stage);
  window.addEventListener('keydown', onKey);
  setInterval(() => { if (F.dirty && F.saved) save(true); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.hidden && F.dirty && F.saved) save(true); });

  $('#f-kpair').addEventListener('input', syncKern);
  const setK = (v) => { const p = kernPair(); if (!p) return; v = Math.max(-300, Math.min(300, Math.round(+v || 0))); if (v) F.kern[p] = v; else delete F.kern[p]; markDirty(); syncKern(); schedulePreview(); };
  $('#f-kval').addEventListener('input', (e) => setK(e.target.value)); $('#f-knum').addEventListener('change', (e) => setK(e.target.value));
  $('#f-klist').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { $('#f-kpair').value = b.dataset.k; syncKern(); } });
  loadPreset('Roboto', true);
}
// ---------------------------------------------------------------- kerning
const kernPair = () => { const p = [...$('#f-kpair').value]; return p.length === 2 ? p.join('') : ''; };
function syncKern() {
  const p = kernPair(), v = (p && F.kern[p]) || 0; $('#f-kval').value = v; $('#f-knum').value = v; $('#f-kval').disabled = $('#f-knum').disabled = !p; const all = Object.entries(F.kern).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  $('#f-klist').innerHTML = all.slice(0, 60).map(([k, n]) => `<button class="btn sm" data-k="${esc(k)}" aria-pressed="${k === p}">${esc(k)} <small>${n}</small></button>`).join('') + (all.length > 60 ? `<span class="hint">and ${all.length - 60} more</span>` : ''); drawKern();
}
/** The chosen pair, large, with its spacing. */
function drawKern() {
  const c = $('#f-kcv'), x = c.getContext('2d'), p = [...$('#f-kpair').value].slice(0, 2); x.clearRect(0, 0, c.width, c.height); if (p.length < 2) return; const a = styled(F.glyphs[p[0]], F.t, p[0]), b = styled(F.glyphs[p[1]], F.t, p[1]); if (!a || !b) return;
  const k = (F.kern[p.join('')] || 0) * F.t.sx, w = a.adv + b.adv + k, s = Math.min((c.width * 0.86) / Math.max(1, w), c.height / ((F.asc - F.desc) * F.t.sy * 1.05)), ox = (c.width - w * s) / 2, oy = c.height * 0.5 + ((F.asc + F.desc) * F.t.sy * s) / 2; x.fillStyle = '#f1eef8';
  [[a, 0], [b, a.adv + k]].forEach(([g, dx]) => { x.beginPath(); tracePath(x, g.contours, (px, py) => [ox + (px + dx) * s, oy - py * s]); x.fill('nonzero'); }); x.strokeStyle = '#ff7a5999'; x.beginPath(); x.moveTo(ox + a.adv * s, 4); x.lineTo(ox + a.adv * s, c.height - 4); x.stroke();
}
function runAutoKern() {
  const shapes = {}; for (const ch of Object.keys(F.glyphs)) { const g = F.glyphs[ch]; if (g?.contours.length) { const q = styled(g, F.t, ch); shapes[ch] = { adv: q.adv, polys: q.contours.map((c) => flatten(c).map((n) => (Array.isArray(n) ? n : [n.x, n.y]))) }; } }
  const k = autoKern(shapes, { capH: F.capH * F.t.sy }); for (const p in k) k[p] = Math.round(k[p] / F.t.sx); F.kern = k; markDirty(); syncKern(); schedulePreview(); return Object.keys(k).length;
}

function setTool(t) {
  F.tool = t;
  $$('#panel-font [data-ftool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ftool === t)));
  F.sel = null; draw();
}
function markDirty() { F.dirty = true; $('#font-name-label').textContent = `${F.name} · ${F.family}${F.dirty ? ' •' : ''}`; }
function syncLabels() {
  $('#f-family').value = F.family; $('#f-designer').value = F.designer;
  for (const k of SLIDERS) { const el = $('#t-' + k); el.value = el._from(F.t[k]); $('#t-' + k + '-v').textContent = el._fmt(+el.value); }
  syncLicense();
  $('#font-name-label').textContent = `${F.name} · ${F.family}${F.dirty ? ' •' : ''}`;
}
function syncLicense() {
  const derived = !!F.source;
  const sel = $('#f-license');
  if (derived && F.source.license === 'OFL-1.1') { F.license = 'OFL-1.1'; sel.value = 'OFL-1.1'; sel.disabled = true; }
  else { sel.disabled = false; sel.value = F.license; }
  $('#f-license-hint').textContent = derived
    ? (F.source.license === 'OFL-1.1'
      ? `Based on ${F.source.name}. The SIL Open Font License requires your font to stay under the same license (free to use, including commercially, and free to share), keep the original copyright notice, and use a different name.`
      : `Based on a font file you imported (${F.source.name}). Make sure its license lets you modify and share it.`)
    : 'You drew this font from scratch, so you choose its license.';
}

// ---------------------------------------------------------------- loading presets
/** A preset is one main file plus extra script subsets (accents, Greek, math). Returns an array of parsed fonts. */
async function getPresetFont(id) {
  if (presetCache[id]) return presetCache[id];
  const p = PRESETS.find((x) => x.id === id);
  const files = [`${id}.woff`, ...(p.subsets || []).map((s) => `${id}-${s}.woff`)];
  const fonts = [];
  for (const f of files) {
    try { const r = await fetch(`./fonts/${f}`); if (r.ok) fonts.push(parse(await r.arrayBuffer())); } catch { /* skip a missing subset */ }
  }
  if (!fonts.length) throw new Error('Preset font missing');
  presetCache[id] = fonts;
  return fonts;
}
function glyphFromAny(fonts, ch) { for (const f of fonts) { const g = glyphFromOT(f, ch); if (g) return g; } return null; }

async function choosePreset(id) {
  if (F.dirty && !(await confirmDlg('Replace this font?', 'Start over from this preset? Unsaved changes to the current font will be lost.', 'Start over'))) return;
  if (id === 'blank') return newBlank();
  await loadPreset(id);
}

function fromOpentype(fonts, source) {
  const font = fonts[0];
  const s = 1000 / font.unitsPerEm;
  F.glyphs = {}; F.extra = []; F.kern = {}; CHARSET = [...BASE_CHARS];
  for (const ch of CHARSET) { const g = glyphFromAny(fonts, ch); if (g) F.glyphs[ch] = g; }
  const sp = font.charToGlyph(' ');
  F.spaceAdv = Math.round((sp && sp.index ? sp.advanceWidth : font.unitsPerEm / 4) * s);
  F.asc = Math.round((font.ascender || font.unitsPerEm * 0.8) * s);
  F.desc = Math.round((font.descender || -font.unitsPerEm * 0.2) * s);
  const os2 = font.tables && font.tables.os2;
  F.capH = Math.round((os2 && os2.sCapHeight ? os2.sCapHeight * s : bboxTop('H') || 700));
  F.xH = Math.round((os2 && os2.sxHeight ? os2.sxHeight * s : bboxTop('x') || 500));
  F.source = source;
  F.t = { ...T0 }; F.undo = []; F.redo = []; F.sel = null;
  F.cur = F.glyphs.A ? 'A' : Object.keys(F.glyphs)[0] || 'A';
}
function bboxTop(ch) { const g = F.glyphs[ch]; if (!g) return 0; let m = 0; g.contours.forEach((c) => c.forEach((n) => (m = Math.max(m, n.y)))); return m; }

async function loadPreset(id, initial = false) {
  try {
    const fonts = await getPresetFont(id);
    const p = PRESETS.find((x) => x.id === id);
    fromOpentype(fonts, { id, name: p.label, license: 'OFL-1.1', copyright: englishName(fonts[0], 'copyright') });
    F.family = 'Custom ' + p.kind.split(' ')[0] + ' ' + Math.floor(100 + Math.random() * 900);
    F.name = 'Untitled font'; F.saved = false; F.dirty = !initial;
    afterLoad();
    if (!initial) toast(`Loaded ${p.label}. Give your font its own name in Font details.`);
  } catch (e) { toast('Could not load preset: ' + e.message, 6000); }
}

function newBlank() {
  F.glyphs = {}; F.extra = []; F.kern = {}; CHARSET = [...BASE_CHARS];
  for (const ch of CHARSET) F.glyphs[ch] = { adv: 600, contours: [] };
  Object.assign(F, { asc: 800, desc: -200, capH: 700, xH: 500, spaceAdv: 250, source: null, license: 'OFL-1.1', t: { ...T0 },
    undo: [], redo: [], sel: null, cur: 'A', family: 'My Hand Font', name: 'Untitled font', saved: false, dirty: false });
  afterLoad();
  setTool('draw');
  toast('Blank font: draw each character with "Draw outline" or "Brush stroke".');
}

function afterLoad() {
  syncLabels(); syncKern(); buildGrid(); F.view.fitted = false; sizeCanvas(); fitView(); selectGlyph(F.cur); schedulePreview();
}

// ---------------------------------------------------------------- grid
function buildGrid() {
  const grid = $('#f-grid'); grid.innerHTML = '';
  const want = $('#f-group').value;
  const groups = [...GROUPS, { id: 'custom', label: 'Your added characters', chars: F.extra }].filter((g) => (want === 'all' || g.id === want) && g.chars.length);
  for (const grp of groups) {
    const h = document.createElement('div'); h.className = 'ghead'; h.textContent = grp.label; grid.appendChild(h);
    for (const ch of grp.chars) addCell(grid, ch);
  }
}
function addCell(grid, ch) {
  {
    const b = document.createElement('button');
    b.className = 'gcell'; b.dataset.ch = ch; b.setAttribute('role', 'option');
    b.setAttribute('aria-label', `Character ${ch}`); b.setAttribute('aria-selected', String(ch === F.cur));
    const c = document.createElement('canvas'); c.width = 88; c.height = 88;
    b.appendChild(c);
    const lab = document.createElement('span'); lab.className = 'ch'; lab.textContent = ch; b.appendChild(lab);
    grid.appendChild(b);
    drawCell(ch);
  }
}
function cellsFor(ch) { return $$(`#f-grid .gcell[data-ch="${CSS.escape(ch)}"]`); }
function drawCell(ch) { cellsFor(ch).forEach((b) => drawCellInto(b, ch)); }
function drawCellInto(b, ch) {
  const c = b.querySelector('canvas'), x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  const g = styled(F.glyphs[ch], F.t, ch);
  const empty = !g || !g.contours.length;
  b.classList.toggle('empty', empty);
  if (empty) { x.fillStyle = '#6d6585'; x.font = '40px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, 44, 46); return; }
  const span = F.asc - F.desc + 100, s = 72 / span;
  const ox = 44 - (g.adv * s) / 2, oy = 8 + (F.asc + 50) * s;
  x.fillStyle = '#f1eef8'; x.beginPath();
  tracePath(x, g.contours, (px, py) => [ox + px * s, oy - py * s]); x.fill('nonzero');
}
let cellsTimer = 0;
function redrawAllCells() { clearTimeout(cellsTimer); cellsTimer = setTimeout(() => CHARSET.forEach(drawCell), 120); }

function selectGlyph(ch) {
  F.cur = ch; F.sel = null;
  if (!F.glyphs[ch]) F.glyphs[ch] = { adv: 600, contours: [] };
  $$('#f-grid .gcell').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ch === ch)));
  const sel = cellsFor(ch)[0]; sel && sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('#f-current').textContent = `Editing “${ch}”  (U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`;
  $('#f-adv').value = F.glyphs[ch].adv;
  fitView(); draw();
}

// ---------------------------------------------------------------- editor view
let dpr = 1;
function sizeCanvas() {
  dpr = window.devicePixelRatio || 1;
  const r = stage.getBoundingClientRect();
  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
}
function fitView() {
  const r = stage.getBoundingClientRect(); if (!r.width) return;
  const g = F.glyphs[F.cur] || { adv: 600 };
  const s = Math.min((r.height * 0.82) / (F.asc - F.desc + 80), (r.width * 0.82) / (Math.max(g.adv, 300) + 80));
  F.view = { s, ox: (r.width - g.adv * s) / 2, oy: r.height * 0.09 + (F.asc + 40) * s, fitted: true };
}
const toScreen = (x, y) => [F.view.ox + x * F.view.s, F.view.oy - y * F.view.s];
const toUnits = (sx, sy) => ({ x: (sx - F.view.ox) / F.view.s, y: (F.view.oy - sy) / F.view.s });

function draw() {
  if (!cx) return;
  const W = cv.width / dpr, H = cv.height / dpr;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.fillStyle = '#0d0c12'; cx.fillRect(0, 0, W, H);
  const g = F.glyphs[F.cur]; if (!g) return;
  // guides
  const guide = (y, label, color) => {
    const [, sy] = toScreen(0, y);
    cx.strokeStyle = color; cx.lineWidth = 1; cx.setLineDash([4, 4]); cx.beginPath(); cx.moveTo(0, sy); cx.lineTo(W, sy); cx.stroke(); cx.setLineDash([]);
    cx.fillStyle = color; cx.font = '11px system-ui'; cx.fillText(label, 6, sy - 3);
  };
  guide(F.asc, 'ascender', '#4b4560'); guide(F.capH, 'cap height', '#5d5675'); guide(F.xH, 'x-height', '#5d5675');
  guide(0, 'baseline', '#8a83a3'); guide(F.desc, 'descender', '#4b4560');
  const [x0] = toScreen(0, 0), [x1] = toScreen(g.adv, 0);
  cx.strokeStyle = '#ff7a5966'; cx.beginPath(); cx.moveTo(x0, 0); cx.lineTo(x0, H); cx.moveTo(x1, 0); cx.lineTo(x1, H); cx.stroke();

  // styled preview (if whole-font style is active)
  if (!isIdentity(F.t)) {
    const sg = styled(g, F.t, F.cur);
    cx.fillStyle = '#ff7a5926'; cx.strokeStyle = '#ff7a59aa'; cx.lineWidth = 1.2;
    cx.beginPath(); tracePath(cx, sg.contours, toScreen); cx.fill('nonzero'); cx.stroke();
  }
  // base glyph
  cx.fillStyle = isIdentity(F.t) ? '#f1eef8' : '#f1eef8cc';
  cx.beginPath(); tracePath(cx, g.contours, toScreen); cx.fill('nonzero');

  // live drawing
  if (live && live.pts.length > 1) {
    cx.strokeStyle = $('#f-cut').checked ? '#ff5d73' : '#8fd3ff'; cx.lineWidth = live.kind === 'stroke' ? +$('#f-strokew').value * F.view.s : 2;
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    cx.beginPath(); live.pts.forEach((p, i) => { const [sx, sy] = toScreen(p.x, p.y); i ? cx.lineTo(sx, sy) : cx.moveTo(sx, sy); });
    if (live.kind === 'draw') cx.closePath();
    cx.stroke();
  }
  // points
  if (F.tool === 'select') {
    cx.lineWidth = 1;
    g.contours.forEach((c, ci) => c.forEach((n, ni) => {
      const [ax, ay] = toScreen(n.x, n.y);
      for (const h of ['hi', 'ho']) if (n[h]) {
        const [hx, hy] = toScreen(n[h].x, n[h].y);
        cx.strokeStyle = '#8fd3ff88'; cx.beginPath(); cx.moveTo(ax, ay); cx.lineTo(hx, hy); cx.stroke();
        cx.fillStyle = '#8fd3ff'; cx.beginPath(); cx.arc(hx, hy, 3.5, 0, Math.PI * 2); cx.fill();
      }
      const selected = F.sel && F.sel.ci === ci && F.sel.ni === ni;
      cx.fillStyle = selected ? '#ff7a59' : ni === 0 ? '#ffd23f' : '#ffffff';
      cx.strokeStyle = '#14121a'; cx.beginPath(); cx.rect(ax - 4.5, ay - 4.5, 9, 9); cx.fill(); cx.stroke();
    }));
  }
}

// ---------------------------------------------------------------- editing
function pushUndo(all = false) {
  F.undo.push(all ? { all: true, glyphs: clone(F.glyphs), t: { ...F.t } } : { ch: F.cur, g: clone(F.glyphs[F.cur]) });
  if (F.undo.length > 60) F.undo.shift();
  F.redo = []; markDirty();
}
function restore(e, to) {
  if (e.all) { to.push({ all: true, glyphs: clone(F.glyphs), t: { ...F.t } }); F.glyphs = e.glyphs; F.t = e.t; syncLabels(); redrawAllCells(); selectGlyph(F.cur); }
  else { to.push({ ch: e.ch, g: clone(F.glyphs[e.ch]) }); F.glyphs[e.ch] = e.g; drawCell(e.ch); selectGlyph(e.ch); }
  markDirty(); schedulePreview();
}
const undo = () => { const e = F.undo.pop(); e ? restore(e, F.redo) : toast('Nothing to undo'); };
const redo = () => { const e = F.redo.pop(); e ? restore(e, F.undo) : toast('Nothing to redo'); };
function afterEdit() { drawCell(F.cur); draw(); schedulePreview(); $('#f-adv').value = F.glyphs[F.cur].adv; }
function onStyleChanged() { markDirty(); draw(); redrawAllCells(); schedulePreview(); }

let live = null, drag = null, panDrag = null, pinch = null;
const touches = new Map();
function local(e) { const r = stage.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }

function hitTest(sx, sy) {
  const g = F.glyphs[F.cur]; let best = null, bd = 14;
  g.contours.forEach((c, ci) => c.forEach((n, ni) => {
    for (const h of ['hi', 'ho']) if (n[h]) { const [hx, hy] = toScreen(n[h].x, n[h].y); const d = Math.hypot(hx - sx, hy - sy); if (d < bd) { bd = d; best = { ci, ni, part: h }; } }
    const [ax, ay] = toScreen(n.x, n.y); const d = Math.hypot(ax - sx, ay - sy); if (d < bd + 2) { bd = d; best = { ci, ni, part: 'a' }; }
  }));
  return best;
}
function contourAt(sx, sy) {
  const g = F.glyphs[F.cur];
  for (let ci = g.contours.length - 1; ci >= 0; ci--) {
    const p = new Path2D(); const tmp = { moveTo: (x, y) => p.moveTo(x, y), lineTo: (x, y) => p.lineTo(x, y), bezierCurveTo: (...a) => p.bezierCurveTo(...a), closePath: () => p.closePath() };
    tracePath(tmp, [g.contours[ci]], toScreen);
    if (cx.isPointInPath(p, sx * dpr, sy * dpr) || cx.isPointInStroke(p, sx * dpr, sy * dpr)) return ci;
  }
  return -1;
}

function setupPointer() {
  stage.addEventListener('pointerdown', (e) => {
    try { stage.setPointerCapture(e.pointerId); } catch { /* synthetic or finished pointer */ }
    const { sx, sy } = local(e);
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) { live = null; drag = null; const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, v: { ...F.view } }; draw(); return; }
    }
    if (F.tool === 'hand' || e.button === 1) { panDrag = { x: e.clientX, y: e.clientY, ox: F.view.ox, oy: F.view.oy }; return; }
    const u = toUnits(sx, sy);
    if (F.tool === 'select') {
      const h = hitTest(sx, sy);
      if (h) { pushUndo(); F.sel = { ci: h.ci, ni: h.ni }; drag = { ...h, last: u }; draw(); return; }
      const ci = contourAt(sx, sy);
      if (ci >= 0) { pushUndo(); F.sel = null; drag = { ci, part: 'contour', last: u }; return; }
      F.sel = null; draw(); return;
    }
    if (F.tool === 'delete') {
      const ci = contourAt(sx, sy);
      if (ci >= 0) { pushUndo(); F.glyphs[F.cur].contours.splice(ci, 1); afterEdit(); } else toast('Tap inside a shape to delete it');
      return;
    }
    if (F.tool === 'draw' || F.tool === 'stroke') live = { kind: F.tool, pts: [u], id: e.pointerId };
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) {
        const [a, b] = [...touches.values()]; const r = stage.getBoundingClientRect();
        const d = Math.hypot(a.x - b.x, a.y - b.y), k = d / pinch.d;
        const pcx = pinch.cx - r.left, pcy = pinch.cy - r.top, ncx = (a.x + b.x) / 2 - r.left, ncy = (a.y + b.y) / 2 - r.top;
        F.view.s = pinch.v.s * k; F.view.ox = ncx - (pcx - pinch.v.ox) * k; F.view.oy = ncy - (pcy - pinch.v.oy) * k; draw(); return;
      }
    }
    if (panDrag) { F.view.ox = panDrag.ox + e.clientX - panDrag.x; F.view.oy = panDrag.oy + e.clientY - panDrag.y; draw(); return; }
    const { sx, sy } = local(e); const u = toUnits(sx, sy);
    if (drag) {
      const g = F.glyphs[F.cur], dx = u.x - drag.last.x, dy = u.y - drag.last.y; drag.last = u;
      const mv = (p) => { if (p) { p.x += dx; p.y += dy; } };
      if (drag.part === 'contour') g.contours[drag.ci].forEach((n) => { mv(n); mv(n.hi); mv(n.ho); });
      else {
        const n = g.contours[drag.ci][drag.ni];
        if (drag.part === 'a') { mv(n); mv(n.hi); mv(n.ho); }
        else {
          mv(n[drag.part]);
          // keep smooth points smooth: mirror the opposite handle direction (keeping its length)
          const other = drag.part === 'hi' ? 'ho' : 'hi';
          if (n[other] && !e.altKey) {
            const v = norm(n.x - n[drag.part].x, n.y - n[drag.part].y), L = Math.hypot(n[other].x - n.x, n[other].y - n.y);
            n[other] = { x: n.x + v.x * L, y: n.y + v.y * L };
          }
        }
      }
      draw(); return;
    }
    if (live && e.pointerId === live.id) {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of evs.length ? evs : [e]) { const q = local(ev); live.pts.push(toUnits(q.sx, q.sy)); }
      draw();
    }
  });
  const up = (e) => {
    if (e.pointerType === 'touch') { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; }
    if (panDrag) { panDrag = null; return; }
    if (drag) { drag = null; afterEdit(); return; }
    if (live && e.pointerId === live.id) { finishLive(); }
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', (e) => { live = null; up(e); draw(); });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault(); const { sx, sy } = local(e);
    if (e.ctrlKey || e.metaKey) { const k = Math.exp(-e.deltaY * 0.0025); F.view.ox = sx - (sx - F.view.ox) * k; F.view.oy = sy - (sy - F.view.oy) * k; F.view.s *= k; }
    else { F.view.ox -= e.deltaX; F.view.oy -= e.deltaY; }
    draw();
  }, { passive: false });
}

function finishLive() {
  const l = live; live = null;
  const g = F.glyphs[F.cur];
  const eps = 2.2 / F.view.s;
  let pts = rdp(l.pts, eps);
  let contourPts;
  if (l.kind === 'draw') {
    if (pts.length < 3) { draw(); return; }
    if (Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < eps * 3) pts.pop();
    contourPts = pts;
  } else {
    const w = +$('#f-strokew').value;
    contourPts = rdp(strokeOutline(rdp(l.pts, eps * 1.5), w), eps);
  }
  const smooth = $('#f-smoothdraw').checked;
  let c = polyToContour(contourPts, smooth);
  const outer = g.contours.length ? outerSign(g.contours) : 1;
  const want = $('#f-cut').checked ? -outer : outer;
  if (Math.sign(contourArea(c)) !== want) c = reverseContour(c);
  pushUndo();
  g.contours.push(roundContours([c])[0]);
  if (!g.adv || g.adv < 50) g.adv = 600;
  afterEdit();
}

// ---------------------------------------------------------------- font building / export
function sanitizeFamily(s) { return String(s || '').replace(/[^A-Za-z0-9 \-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 31) || 'My Font'; }
function glyphName(ch) {
  if (/[A-Za-z]/.test(ch)) return ch;
  const names = { '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine' };
  const cp = ch.codePointAt(0);
  return names[ch] || (cp > 0xffff ? 'u' + cp.toString(16).toUpperCase() : 'uni' + cp.toString(16).toUpperCase().padStart(4, '0'));
}
function licenseStrings() {
  const year = new Date().getFullYear(), who = F.designer.trim() || 'the font designer';
  if (F.license === 'OFL-1.1') {
    const base = F.source && F.source.copyright ? F.source.copyright.trim().replace(/\.?$/, '.') + ' ' : '';
    return { copyright: `${base}Modifications copyright ${year} ${who}.`.trim(),
      license: 'This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org', licenseURL: OFL_URL };
  }
  return { copyright: `Copyright ${year} ${who}. All rights reserved.`, license: `Copyright ${year} ${who}. All rights reserved. Contact the designer for permission to use this font.`, licenseURL: '' };
}

/** The four files of a font family. Bold and italic are drawn from the regular letters. */
const STYLES = { Regular: {}, Bold: { bold: true }, Italic: { italic: true }, 'Bold Italic': { bold: true, italic: true } };
const styleFile = (n) => n.replace(' ', '');
function buildFont(styleName = 'Regular') {
  const S = STYLES[styleName], t = { ...F.t, weight: F.t.weight + (S.bold ? 26 : 0), slant: F.t.slant + (S.italic ? 11 : 0) }, gid = { ' ': 1 };
  const family = sanitizeFamily(F.family);
  const L = licenseStrings();
  const nd = new Path(); nd.moveTo(50, 0); nd.lineTo(450, 0); nd.lineTo(450, 700); nd.lineTo(50, 700); nd.close();
  nd.moveTo(100, 50); nd.lineTo(100, 650); nd.lineTo(400, 650); nd.lineTo(400, 50); nd.close();
  const glyphs = [new Glyph({ name: '.notdef', advanceWidth: 500, path: nd }),
    new Glyph({ name: 'space', unicode: 32, advanceWidth: Math.max(0, Math.round(F.spaceAdv * t.sx + t.track)), path: new Path() })];
  let maxY = F.asc, minY = F.desc;
  for (const ch of CHARSET) {
    const g = F.glyphs[ch];
    if (!g || !g.contours.length) continue;
    const sg = styled(g, t, ch); gid[ch] = glyphs.length;
    sg.contours.forEach((c) => c.forEach((n) => { maxY = Math.max(maxY, n.y); minY = Math.min(minY, n.y); }));
    glyphs.push(new Glyph({ name: glyphName(ch), unicode: ch.codePointAt(0), advanceWidth: Math.round(sg.adv), path: otPath(sg.contours) }));
  }
  if (glyphs.length <= 2) throw new Error('Your font has no drawn characters yet.');
  const asc = Math.round(Math.max(F.asc * F.t.sy, maxY)), desc = Math.round(Math.min(F.desc * F.t.sy, minY));
  const font = new Font({
    familyName: family, styleName, unitsPerEm: 1000, ascender: asc, descender: desc,
    designer: F.designer.trim() || undefined, manufacturer: F.designer.trim() || undefined,
    copyright: L.copyright, license: L.license, licenseURL: L.licenseURL || undefined,
    version: 'Version 1.000', description: 'Made with Creative Director', glyphs,
  });
  const pairs = Object.entries(F.kern).map(([p, v]) => { const [a, b] = [...p]; return [gid[a], gid[b], v * t.sx]; }).filter(([a, b, v]) => a && b && Math.round(v));
  return { font, family, buffer: finishFont(font.toArrayBuffer(), pairs, { ...S, angle: t.slant }) };
}

let previewFace = null, designedFace = null, designedBuffer = null, previewTimer = 0, previewN = 0;
function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 350); }
async function updatePreview() {
  try {
    const { buffer } = buildFont();
    const ff = new FontFace('DSPreview' + ++previewN, buffer);
    await ff.load(); document.fonts.add(ff);
    if (previewFace) document.fonts.delete(previewFace);
    previewFace = ff; renderPreviewText();
    // a stable name for other tools (video titles, animation text)
    const stable = new FontFace('CD-MyFont', buffer); await stable.load(); document.fonts.add(stable);
    if (designedFace) document.fonts.delete(designedFace);
    designedFace = stable; designedBuffer = buffer;
  } catch (e) {
    $('#f-preview').textContent = e.message; $('#f-preview').style.fontFamily = 'system-ui';
  }
}
function renderPreviewText() {
  const out = $('#f-preview');
  out.textContent = $('#f-preview-text').value;
  out.style.fontSize = $('#f-preview-size').value + 'px';
  if (previewFace) out.style.fontFamily = `"${previewFace.family}", system-ui`;
}

function checkName(family) {
  if (!F.source) return null;
  const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const src = flat(F.source.name || '');
  if (src && flat(family).includes(src)) return `Please choose a family name that doesn't include “${F.source.name}”. The original font's license reserves that name.`;
  return null;
}

async function exportPackage() {
  let built;
  try { built = buildFont(); } catch (e) { return toast(e.message, 6000); }
  const { family, buffer } = built;
  const bad = checkName(family);
  if (bad) { $('#font-props').classList.add('open'); $('#f-family').focus(); return toast(bad, 7000); }
  const r = await dialog(`<h2>Export “${esc(family)}”</h2>
    <label class="field">What to export <select id="e-what">
      <option value="zip">Font package (.zip): OTF + WOFF + CSS + guide + license</option>
      <option value="otf">Desktop font only (.otf)</option>
      <option value="woff">Web font only (.woff)</option></select></label>
    <div id="e-styles"><strong>Styles in the package</strong>${Object.keys(STYLES).map((n) => `<label class="row"><input type="checkbox" data-style="${n}" checked ${n === 'Regular' ? 'disabled' : ''}> ${n}</label>`).join('')}<p class="hint">Bold and italic are made from your letters, so apps show real bold and italic styles instead of faking them.</p></div>
    <p class="hint">The package works in video editors (Premiere Pro, DaVinci Resolve, Final Cut Pro, CapCut, After Effects), design tools (Canva, Figma), websites, and AI coding tools. A README explains how.</p>
    <p class="hint">By exporting, you confirm you have the right to use the starting font and that you'll follow its license and the <strong>Terms</strong>.</p>`,
    [{ label: 'Cancel', value: false }, { label: 'Export', value: true, primary: true }], { onOpen: (b) => b.querySelector('#e-what').addEventListener('change', (e) => (b.querySelector('#e-styles').hidden = e.target.value !== 'zip')) });
  if (r.value !== true) return;
  const what = r.el.querySelector('#e-what').value;
  const file = family.replace(/ /g, '');
  try {
    if (what === 'otf') return toast(await exportFile(`${file}-Regular.otf`, new Blob([buffer], { type: 'font/otf' }), 'font/otf'));
    const woff = await sfntToWoff(buffer);
    if (what === 'woff') return toast(await exportFile(`${file}-Regular.woff`, new Blob([woff], { type: 'font/woff' }), 'font/woff'));
    const files = await packageFiles([...r.el.querySelectorAll('[data-style]:checked')].map((i) => i.dataset.style));
    toast(await exportFile(`${file}-font-package.zip`, makeZip(files), 'application/zip'));
  } catch (e) { toast('Export failed: ' + (e.message || e), 6000); }
}

async function packageFiles(styles) {
  const family = sanitizeFamily(F.family), file = family.replace(/ /g, ''), files = [];
  for (const n of styles) { const b = buildFont(n).buffer; files.push({ name: `${file}/${file}-${styleFile(n)}.otf`, data: new Uint8Array(b) }, { name: `${file}/${file}-${styleFile(n)}.woff`, data: await sfntToWoff(b) }); await new Promise((ok) => setTimeout(ok)); }
  return [...files, { name: `${file}/${file}.css`, data: cssFor(family, file, styles) }, { name: `${file}/specimen.html`, data: specimenFor(family, file) }, { name: `${file}/README.md`, data: readmeFor(family, file, styles) }, { name: `${file}/LICENSE.txt`, data: await licenseFileText() }];
}
const cssFor = (family, file, styles) => `/* ${family}: drop this folder into your website and link this file. */
${styles.map((n) => `@font-face {
  font-family: "${family}";
  src: url("./${file}-${styleFile(n)}.woff") format("woff"),
       url("./${file}-${styleFile(n)}.otf") format("opentype");
  font-weight: ${STYLES[n].bold ? 700 : 400};
  font-style: ${STYLES[n].italic ? 'italic' : 'normal'};
  font-display: swap;
}`).join('\n')}

/* Example: use it for headings */
.${file.toLowerCase()} { font-family: "${family}", system-ui, sans-serif; font-kerning: normal; }
`;
const specimenFor = (family, file) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(family)} specimen</title><link rel="stylesheet" href="./${file}.css">
<style>body{font-family:system-ui;margin:40px;max-width:900px} .f{font-family:"${esc(family)}",system-ui} h1{font-size:64px;margin:0} p{font-size:28px}</style>
</head><body>
<h1 class="f">${esc(family)}</h1>
<p class="f">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 .,:;!?&amp;@#$%</p>
<p class="f" style="font-size:48px">The quick brown fox jumps over the lazy dog.</p>
<p class="f"><b>Bold</b> · <i>Italic</i> · <b><i>Bold italic</i></b></p>
</body></html>
`;
function readmeFor(family, file, styles) {
  const ofl = F.license === 'OFL-1.1';
  return `# ${family}

A font made with Creative Director${F.designer.trim() ? ' by ' + F.designer.trim() : ''}.

## What's in this folder

| File | Use it for |
|---|---|
${styles.map((n) => `| \`${file}-${styleFile(n)}.otf\` | ${n}: installing on a computer, video editors, design apps |\n| \`${file}-${styleFile(n)}.woff\` | ${n}: websites |`).join('\n')}
| \`${file}.css\` | Ready-made CSS that loads the font on a website |
| \`specimen.html\` | Open in a browser to preview the font |
| \`LICENSE.txt\` | The font's license. Keep it with the font when you share it |

## Install it on a computer (for video editors and design apps)

- **Windows:** right-click \`${file}-Regular.otf\` and choose **Install** (or **Install for all users**). Restart your editor.
- **Mac:** double-click \`${file}-Regular.otf\`, then click **Install Font** in Font Book. Restart your editor.
- Install every \`.otf\` file in the folder to get all the styles.
- After installing, pick **${family}** in the font menu of Premiere Pro, After Effects, DaVinci Resolve, Final Cut Pro, CapCut (desktop), Photoshop, Illustrator, Word, and similar apps.
- **Canva / Figma / other web tools:** upload \`${file}-Regular.otf\` through their "upload font" option (Canva needs a plan that supports uploaded fonts).
- **Phones and tablets:** many editing apps have an "import font" option; choose the \`.otf\` file.

## Use it on a website

1. Copy this whole folder into your site, for example to \`/fonts/${file}/\`.
2. Add to your page's \`<head>\`: \`<link rel="stylesheet" href="/fonts/${file}/${file}.css">\`
3. Use it in CSS: \`font-family: "${family}", system-ui, sans-serif;\`

## Give it to an AI assistant or AI coding tool

Upload this folder (or the .zip) and say something like:

> Use the custom font "${family}" from the attached folder. Load it with the included ${file}.css (@font-face) and apply it to the headings. Keep ${file}-Regular.woff and ${file}-Regular.otf next to the CSS file, and keep LICENSE.txt with the font.

For AI video or image tools that can't load font files, render your text in a video editor or design app with the installed font instead.

## License

${ofl ? `This font is licensed under the SIL Open Font License 1.1 (see LICENSE.txt). You may use it, including commercially, and share it, as long as LICENSE.txt goes with it and you don't sell the font file on its own. ${F.source ? `It's based on ${F.source.name}, whose copyright notice is kept in LICENSE.txt.` : ''}` : `All rights reserved by the designer. See LICENSE.txt.`}

Creative Director (the app) is a separate product by The Potential Dropout. Its own license doesn't restrict the fonts you make with it.
`;
}
async function licenseFileText() {
  const L = licenseStrings();
  if (F.license !== 'OFL-1.1') return L.license + '\n';
  let ofl = '';
  try { ofl = await (await fetch(`./fonts/OFL-${F.source && F.source.id ? F.source.id : 'Roboto'}.txt`)).text(); } catch { /* offline fallback below */ }
  const idx = ofl.indexOf('This Font Software is licensed');
  const body = idx >= 0 ? ofl.slice(idx) : 'This Font Software is licensed under the SIL Open Font License, Version 1.1.\nhttps://openfontlicense.org\n';
  return `${L.copyright}\n\n${body}`;
}

// ---------------------------------------------------------------- accents
function bbox(contours) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  contours.forEach((c) => c.forEach((n) => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); }));
  return { x0, y0, x1, y1 };
}
function buildAccents(overwrite) {
  let count = 0;
  for (const ch of CHARSET) {
    const d = ch.normalize('NFD');
    if ([...d].length !== 2) continue;
    const [base0, mark] = [...d];
    const markCh = MARKS[mark];
    if (!markCh) continue;
    const cur = F.glyphs[ch];
    if (cur && cur.contours.length && !overwrite) continue;
    const base = base0 === 'i' && F.glyphs['ı'] && F.glyphs['ı'].contours.length ? 'ı' : base0;
    const bg = F.glyphs[base], mg = F.glyphs[markCh];
    if (!bg || !bg.contours.length || !mg || !mg.contours.length) continue;
    const bb = bbox(bg.contours), mb = bbox(mg.contours);
    let dx = (bb.x0 + bb.x1) / 2 - (mb.x0 + mb.x1) / 2, dy;
    if (mark === '\u0327') dy = 15 - mb.y1;                       // cedilla hangs from the baseline
    else if (mark === '\u0328') { dy = 20 - mb.y1; dx = bb.x1 - mb.x1 - 20; } // ogonek at bottom right
    else dy = bb.y1 + 45 - mb.y0;                                  // everything else sits above
    const moved = clone(mg.contours).map((c) => c.map((n) => {
      const mv = (q) => q && { x: q.x + dx, y: q.y + dy };
      return { x: n.x + dx, y: n.y + dy, hi: mv(n.hi), ho: mv(n.ho) };
    }));
    F.glyphs[ch] = { adv: bg.adv, contours: [...clone(bg.contours), ...moved] };
    count++;
  }
  return count;
}

// ---------------------------------------------------------------- project files
function serialize() {
  return { app: 'creative-director', kind: 'font', version: 1, name: F.name, family: F.family, designer: F.designer, license: F.license,
    source: F.source, extra: F.extra, asc: F.asc, desc: F.desc, capH: F.capH, xH: F.xH, spaceAdv: F.spaceAdv, t: F.t, kern: F.kern, glyphs: F.glyphs };
}
function deserialize(p) {
  if (!p || p.kind !== 'font' || typeof p.glyphs !== 'object') throw new Error('This is not a Creative Director font file.');
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const extra = (Array.isArray(p.extra) ? p.extra : []).filter((c) => typeof c === 'string' && [...c].length === 1 && !BASE_CHARS.includes(c)).slice(0, 500);
  CHARSET = [...BASE_CHARS, ...extra];
  const glyphs = {};
  for (const ch of CHARSET) {
    const g = p.glyphs[ch];
    if (!g || !Array.isArray(g.contours)) continue;
    const pt = (q) => (q && Number.isFinite(+q.x) && Number.isFinite(+q.y) ? { x: +q.x, y: +q.y } : null);
    glyphs[ch] = { adv: num(g.adv, 600), contours: g.contours.filter(Array.isArray).map((c) => c.map((n) => ({ ...pt(n), hi: pt(n.hi), ho: pt(n.ho) })).filter((n) => Number.isFinite(n.x))) };
  }
  const t = { ...T0 }; for (const k of Object.keys(T0)) t[k] = num(p.t?.[k], T0[k]);
  const src = p.source && typeof p.source === 'object' ? { id: PRESETS.some((x) => x.id === p.source.id) ? p.source.id : null, name: String(p.source.name || '').slice(0, 80),
    license: p.source.license === 'OFL-1.1' ? 'OFL-1.1' : 'unknown', copyright: String(p.source.copyright || '').slice(0, 500) } : null;
  const kern = {}; for (const [k, v] of Object.entries(p.kern && typeof p.kern === 'object' ? p.kern : {}).slice(0, 12000)) if ([...k].length === 2 && Number.isFinite(+v)) kern[k] = Math.max(-500, Math.min(500, Math.round(+v)));
  Object.assign(F, { kern, name: String(p.name || 'Font').slice(0, 80), family: String(p.family || 'My Font').slice(0, 40), designer: String(p.designer || '').slice(0, 80),
    license: p.license === 'ARR' ? 'ARR' : 'OFL-1.1', source: src, asc: num(p.asc, 800), desc: num(p.desc, -200), capH: num(p.capH, 700), xH: num(p.xH, 500),
    spaceAdv: num(p.spaceAdv, 250), t, glyphs, extra, undo: [], redo: [], sel: null, cur: 'A' });
  afterLoad();
}

async function save(silent = false, forceName = false) {
  if (!F.saved || forceName) {
    const n = await promptDlg(forceName ? 'Save a copy' : 'Save font project', 'Project name', F.name === 'Untitled font' ? F.family : F.name);
    if (!n) return;
    F.name = n;
  }
  try {
    F.name = await saveProject('font', F.name, serialize()); F.saved = true; F.dirty = false; markDirty(); F.dirty = false;
    $('#font-name-label').textContent = `${F.name} · ${F.family}`;
    if (!silent) toast(`Saved "${F.name}" to ${await storageLocation()}`);
  } catch (e) { toast('Could not save: ' + (e.message || e), 6000); }
}

async function openDialog() {
  const items = await listProjects('font');
  const where = await storageLocation();
  const r = await dialog(`<h2>Open font project</h2><p class="hint">Saved in ${esc(where)}.${isNative ? '' : ' Browser storage can be cleared by your browser; use "Export project" to keep a file copy.'}</p>
    <div class="list">${items.length ? items.map((p) => `<div class="item"><span class="name">${esc(p.name)}</span><small>${timeAgo(p.updated)}</small>
      <button class="btn sm primary" data-open="${esc(p.name)}">Open</button><button class="btn sm" data-del="${esc(p.name)}" aria-label="Delete ${esc(p.name)}">Delete</button></div>`).join('')
      : '<p class="hint">No saved font projects yet.</p>'}</div>`, [{ label: 'Close', value: null }], {
    onOpen: (b, finish) => b.addEventListener('click', (e) => {
      const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
      if (o) finish({ open: o.dataset.open }); if (d) finish({ del: d.dataset.del });
    }),
  });
  if (r.value?.open) {
    if (F.dirty && !(await confirmDlg('Unsaved changes', 'Open another font and lose unsaved changes?', 'Open'))) return;
    try { deserialize(await loadProject('font', r.value.open)); F.saved = true; F.dirty = false; syncLabels(); toast('Opened ' + F.name); }
    catch (e) { toast('Could not open: ' + e.message, 6000); }
  } else if (r.value?.del) {
    if (await confirmDlg('Delete font project', `Delete "${r.value.del}" permanently? This can't be undone.`, 'Delete')) { await deleteProject('font', r.value.del); toast('Deleted'); openDialog(); }
  }
}

async function action(a) {
  const g = F.glyphs[F.cur];
  switch (a) {
    case 'new': {
      if (F.dirty && !(await confirmDlg('Unsaved changes', 'Start a new font and lose unsaved changes?', 'New'))) return;
      const r = await dialog(`<h2>New font</h2><p>Start from an open-source preset (then stretch, bend and redraw it), or from a blank font you draw yourself.</p>
        <div class="presets" id="nf-presets">${PRESETS.map((p) => `<button data-p="${p.id}" style="font-family:'CD-${p.id}'">${esc(p.label)}<small>${esc(p.kind)}</small></button>`).join('')}
        <button data-p="blank">Blank<small>Draw from scratch</small></button></div>`, [{ label: 'Cancel', value: null }],
        { onOpen: (b, finish) => b.querySelector('#nf-presets').addEventListener('click', (e) => { const x = e.target.closest('[data-p]'); if (x) finish(x.dataset.p); }) });
      if (!r.value) return;
      F.dirty = false;
      if (r.value === 'blank') newBlank(); else { await loadPreset(r.value); F.dirty = false; syncLabels(); }
      return;
    }
    case 'open': return openDialog();
    case 'save': return save(false);
    case 'saveas': return save(false, true);
    case 'exportproj': return toast(await exportFile(F.name + '.cdfont', new Blob([JSON.stringify(serialize())], { type: 'application/json' }), 'application/json'));
    case 'importfont': {
      const file = await pickFile('.ttf,.otf,.woff,.cdfont,.dsfont,font/ttf,font/otf,font/woff,application/json');
      if (!file) return;
      if (F.dirty && !(await confirmDlg('Unsaved changes', 'Replace the current font and lose unsaved changes?', 'Replace'))) return;
      try {
        if (/\.(cd|ds)font$/i.test(file.name)) { deserialize(JSON.parse(await file.text())); F.saved = false; F.dirty = true; syncLabels(); return toast('Imported ' + file.name); }
        if (/\.woff2$/i.test(file.name)) throw new Error('WOFF2 files are not supported yet. Use a .ttf, .otf or .woff file.');
        const font = parse(await file.arrayBuffer());
        const fam = englishName(font, 'fontFamily') || file.name.replace(/\.\w+$/, '');
        const lic = englishName(font, 'license') || '';
        fromOpentype([font], { id: null, name: fam, license: /open font license|OFL/i.test(lic) ? 'OFL-1.1' : 'unknown', copyright: englishName(font, 'copyright') });
        F.family = 'Custom ' + Math.floor(100 + Math.random() * 900); F.name = 'Untitled font'; F.saved = false; F.dirty = true;
        afterLoad();
        await dialog(`<h2>Font imported</h2><p>Loaded <strong>${esc(fam)}</strong>. Only modify and share fonts whose license allows it (for example the SIL Open Font License). You're responsible for following the original font's license.</p>`);
      } catch (e) { toast('Could not read that font: ' + e.message, 7000); }
      return;
    }
    case 'export': return exportPackage();
    case 'autokern': { if (Object.keys(F.kern).length && !(await confirmDlg('Replace your kerning?', 'Automatic kerning replaces the spacing you have set for pairs.', 'Replace'))) return; const n = runAutoKern(); return toast(n ? `Adjusted ${n} pairs. Check them in the preview.` : 'The letters are already evenly spaced.'); }
    case 'clearkern': F.kern = {}; markDirty(); syncKern(); return schedulePreview();
    case 'undo': return undo();
    case 'redo': return redo();
    case 'props': return $('#font-props').classList.toggle('open');
    case 'zoomin': case 'zoomout': {
      const r = stage.getBoundingClientRect(), k = a === 'zoomin' ? 1.25 : 0.8, sx = r.width / 2, sy = r.height / 2;
      F.view.ox = sx - (sx - F.view.ox) * k; F.view.oy = sy - (sy - F.view.oy) * k; F.view.s *= k; return draw();
    }
    case 'zoomfit': fitView(); return draw();
    case 'delpoint': {
      if (!F.sel) return toast('Select a point first (Edit points tool)');
      pushUndo(); const c = g.contours[F.sel.ci]; c.splice(F.sel.ni, 1);
      if (c.length < 2) g.contours.splice(F.sel.ci, 1);
      F.sel = null; return afterEdit();
    }
    case 'cleanglyph':
      if (!g.contours.length) return;
      pushUndo(); g.contours = []; return afterEdit();
    case 'revertglyph': {
      if (!F.source || !F.source.id) return toast('This font was not started from a built-in preset.');
      const fonts = await getPresetFont(F.source.id); const orig = glyphFromAny(fonts, F.cur);
      if (!orig) return toast('The preset has no “' + F.cur + '”.');
      pushUndo(); F.glyphs[F.cur] = orig; return afterEdit();
    }
    case 'shuffle': {
      if (!F.t.rand) { F.t.rand = 30; }
      F.t.seed = 1 + Math.floor(Math.random() * 1e6); syncLabels(); onStyleChanged();
      return toast('New random variation. Press "Apply to all glyphs" to keep it and edit further.');
    }
    case 'addchar': {
      const raw = $('#f-addchar').value.trim();
      let ch = raw;
      const m = /^(?:U\+|0x)?([0-9a-f]{4,6})$/i.exec(raw);
      if (m && raw.length >= 4) ch = String.fromCodePoint(parseInt(m[1], 16));
      if ([...ch].length !== 1 || /[\s\p{C}]/u.test(ch)) return toast('Type one character (for example ∰ or ₿), or a code like U+2230.');
      if (!CHARSET.includes(ch)) { F.extra.push(ch); CHARSET.push(ch); markDirty(); }
      $('#f-addchar').value = '';
      if (!F.glyphs[ch] && F.source && F.source.id) { const g = glyphFromAny(await getPresetFont(F.source.id), ch); if (g) F.glyphs[ch] = g; }
      buildGrid(); selectGlyph(ch); schedulePreview();
      return toast(`Added “${ch}”. ${F.glyphs[ch] && F.glyphs[ch].contours.length ? 'The preset already had it.' : 'Draw it with the tools above.'}`);
    }
    case 'buildaccents': {
      const r = await dialog(`<h2>Build accented letters</h2><p>Combines each base letter with its accent mark (for example e + ´ = é, Α + ´ = Ά). Draw the base letters and the accent marks in <em>Accent marks</em> first.</p>
        <label class="row"><input type="checkbox" id="ba-over"> Also replace accented letters that are already drawn</label>`,
        [{ label: 'Cancel', value: false }, { label: 'Build', value: true, primary: true }]);
      if (r.value !== true) return;
      const over = r.el.querySelector('#ba-over').checked;
      pushUndo(true);
      const n = buildAccents(over);
      buildGrid(); selectGlyph(F.cur); schedulePreview();
      return toast(n ? `Built ${n} accented characters.` : 'Nothing to build: draw base letters and accent marks first (or tick "replace").', 6000);
    }
    case 'resetstyle': pushUndo(true); F.t = { ...T0 }; syncLabels(); return onStyleChanged();
    case 'bake': {
      if (isIdentity(F.t)) return toast('Nothing to apply: the style sliders are at their defaults.');
      pushUndo(true);
      for (const ch of Object.keys(F.glyphs)) { const s = styled(F.glyphs[ch], F.t, ch); F.glyphs[ch] = { adv: Math.round(s.adv), contours: roundContours(s.contours) }; }
      F.spaceAdv = Math.round(F.spaceAdv * F.t.sx + F.t.track);
      F.asc = Math.round(F.asc * F.t.sy); F.desc = Math.round(F.desc * F.t.sy); F.capH = Math.round(F.capH * F.t.sy); F.xH = Math.round(F.xH * F.t.sy);
      F.t = { ...T0 }; syncLabels(); onStyleChanged(); selectGlyph(F.cur);
      return toast('Style applied to every glyph. You can now edit the reshaped outlines.');
    }
  }
}

function onKey(e) {
  if ($('#panel-font').hidden || $('#dlg').open || e.target.matches('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); return redo(); }
  if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); return save(false); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'delete' || k === 'backspace') { if (F.sel) { e.preventDefault(); action('delpoint'); } return; }
  if (k === 'v') setTool('select');
}

export function onFontShown() { requestAnimationFrame(() => { sizeCanvas(); fitView(); draw(); }); }
export function fontHasUnsaved() { return F.dirty; }

/** The font being designed, as a loaded CSS font family (for the video editor and animation text). */
export function getDesignedFont() { return designedFace ? { css: 'CD-MyFont', label: sanitizeFamily(F.family), buffer: designedBuffer } : null; }

/** For AI control: make a font from a preset and style settings. */
export const FONT = { F, loadPreset, newBlank, deserialize, serialize, buildFont, packageFiles, runAutoKern, updatePreview, syncLabels, onStyleChanged, save, checkName, afterLoad, englishName };
