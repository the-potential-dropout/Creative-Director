// Math scripts: LaTeX formulas, derivations, text and physics diagrams compiled to vector shapes, then animated.
// A script is split into "bits" by blank lines. Rows of an aligned derivation and "step" lines in a diagram
// are separate bits too, but keep their shared alignment. Sizes below are in units of 1/100 em.

export const MATH_FONTS = { newcm: 'Computer Modern (classic LaTeX)', stix2: 'STIX (Times style)', pagella: 'Pagella (Palatino style)', fira: 'Fira (modern sans)' };
export const ANIMS = { write: 'Write by hand', type: 'Symbol by symbol', pop: 'Pop in, one symbol at a time', fade: 'Fade', rise: 'Rise up', wipe: 'Wipe across', zoom: 'Zoom in', blur: 'Focus in', none: 'Appear instantly' };
export const TRANS = { fade: 'Fade out', morph: 'Morph into the next bit', up: 'Slide up and away', shrink: 'Shrink away', wipe: 'Wipe away', cut: 'Cut' };
export const BOXES = { none: 'No border', solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted', double: 'Double', sketch: 'Hand-drawn', under: 'Underline', marker: 'Highlighter', panel: 'Filled panel', corners: 'Corner marks' };
export const SHADOWS = { none: 'No shadow', soft: 'Soft shadow', hard: 'Hard shadow', glow: 'Glow' };
export const PLANS = { build: 'Build up (keep everything)', one: 'One at a time', two: 'Keep the last 2', three: 'Keep the last 3', all: 'All at once' };
export const newStyle = () => ({ font: 'newcm', textFont: 'CD-Roboto', size: 8, color: '#ffffff', textColor: '', accent: '#ffb347', outline: 0, outlineColor: '#000000', box: 'none', boxColor: '#ffb347', boxWidth: 4, boxFill: '#14121a', boxFillOp: 80, radius: 18, pad: 26, shadow: 'soft', shadowColor: '#000000', align: 'center', valign: 'middle', gap: 55 });

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2), outQ = (u) => 1 - (1 - u) * (1 - u);

// ---------------------------------------------------------------- LaTeX (one hidden frame per math font)
const frames = new Map();
function engine(font) {
  if (!frames.has(font)) frames.set(font, new Promise((res, rej) => {
    const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.title = 'Math engine'; f.style.cssText = 'position:fixed;left:-6000px;top:0;width:5000px;height:3000px;border:0;visibility:hidden';
    const base = new URL('./mathjax/', document.baseURI).href;
    const bad = (m) => { frames.delete(font); f.remove(); rej(new Error(m)); }, timer = setTimeout(() => bad('The math engine took too long to start.'), 45000);
    // A real page of this site, so the offline copy is used when there is no connection
    f.src = new URL('./math.html', document.baseURI).href; f.onload = () => { f.onload = null; const w = f.contentWindow, d = f.contentDocument;
    // The settings must be created inside the frame, or the engine ignores them and looks for fonts online.
    const exts = ['physics', 'mhchem', 'cancel', 'mathtools', 'units', 'upgreek', 'braket', 'bbox', 'enclose'], cfg = {
      loader: { paths: { mathjax: base.replace(/\/$/, ''), fonts: base + 'fonts' }, load: exts.map((e) => '[tex]/' + e) }, tex: { packages: { '[+]': exts } },
      output: { font: 'mathjax-' + font, fontPath: base + 'fonts/%%FONT%%-font' }, svg: { fontCache: 'none' }, startup: { typeset: false },
      options: { enableMenu: false, enableEnrichment: false, enableComplexity: false, enableSpeech: false, enableBraille: false, enableExplorer: false, enableAssistiveMml: false, menuOptions: { settings: { enrich: false, speech: false, braille: false, assistiveMml: false } } },
    };
    const c = d.createElement('script'); c.textContent = `MathJax = ${JSON.stringify(cfg)}; MathJax.tex.formatError = (j, e) => { throw e; };`; d.head.appendChild(c);
    const s = d.createElement('script'); s.src = base + 'tex-svg-nofont.js'; s.onerror = () => bad('The math engine could not be loaded.');
    s.onload = () => w.MathJax.startup.promise.then(() => { clearTimeout(timer); res({ w, d }); }, (e) => bad(String(e.message || e))); d.head.appendChild(s); };
    document.body.appendChild(f);
  }));
  return frames.get(font);
}
const INHERIT = 'rgb(1, 2, 3)';
/** Compile LaTeX to shapes. Returns {w, h, base, rows: [[shape…]…]}; rows has one entry unless the math is a table. */
async function tex(src, display, font) {
  const { w, d } = await engine(font); let node;
  try { node = await w.MathJax.tex2svgPromise(src, { display, em: 100, ex: 45, containerWidth: 100000 }); } catch (e) { throw new Error(e.message || String(e)); }
  const svg = node.querySelector('svg'), bad = svg && svg.querySelector('[data-mjx-error]'); if (!svg) throw new Error('Nothing to draw.'); if (bad) throw new Error(bad.getAttribute('data-mjx-error'));
  const host = d.createElement('div'); host.style.cssText = `position:absolute;left:0;top:0;font-size:100px;line-height:1;white-space:nowrap;color:${INHERIT}`;
  const vb = svg.viewBox.baseVal, W = vb.width / 10, H = vb.height / 10; svg.style.cssText = `width:${W}px;height:${H}px;overflow:visible;vertical-align:top`; svg.removeAttribute('width'); svg.removeAttribute('height'); host.appendChild(svg); d.body.appendChild(host);
  try {
    const inv = svg.getScreenCTM().inverse(), k = W / vb.width, top = [...svg.querySelectorAll('[data-mml-node="mtable"]')].find((t) => !t.parentElement.closest('[data-mml-node="mtable"]')), trs = display && top ? [...top.querySelectorAll('[data-mml-node="mtr"],[data-mml-node="mlabeledtr"]')].filter((r) => r.parentElement.closest('[data-mml-node="mtable"]') === top) : [];
    const only = trs.length > 1 && top.closest('[data-mml-node="math"]') && ![...svg.querySelectorAll('path')].some((p) => !top.contains(p)), rows = only ? trs.map(() => []) : [[]];
    for (const el of svg.querySelectorAll('path, rect, line, text, polygon, ellipse')) {
      const tag = el.tagName.toLowerCase(), m0 = inv.multiply(el.getScreenCTM()), m = [m0.a * k, m0.b * k, m0.c * k, m0.d * k, (m0.e - vb.x) * k, (m0.f - vb.y) * k]; if (![...m].every(Number.isFinite)) continue;
      const cs = w.getComputedStyle(el), col = (v) => (v === INHERIT ? null : v), at = (n) => +el.getAttribute(n) || 0, g = { m, c: col(cs.fill) }; let bb; try { bb = el.getBBox(); } catch { continue; }
      if (tag === 'path') { const p = el.getAttribute('d'); if (!p) continue; Object.assign(g, { k: 'p', d: p, L: el.getTotalLength() }); }
      else if (tag === 'rect') { if (!at('width') || !at('height') || cs.fill === 'none' && cs.stroke === 'none') continue; const r = `M${at('x')} ${at('y')}h${at('width')}v${at('height')}h${-at('width')}z`; Object.assign(g, { k: 'p', d: r, L: 2 * (at('width') + at('height')) }); if (cs.fill === 'none') Object.assign(g, { k: 's', lw: parseFloat(cs.strokeWidth) || 60, c: col(cs.stroke) }); }
      else if (tag === 'text') { Object.assign(g, { k: 't', s: el.textContent, size: parseFloat(cs.fontSize) || 1000, x: 0, y: 0, font: 'serif' }); }
      else { const pts = tag === 'line' ? `M${at('x1')} ${at('y1')}L${at('x2')} ${at('y2')}` : tag === 'polygon' ? 'M' + el.getAttribute('points') + 'z' : `M${at('cx') - at('rx')} ${at('cy')}a${at('rx')} ${at('ry')} 0 1 0 ${2 * at('rx')} 0a${at('rx')} ${at('ry')} 0 1 0 ${-2 * at('rx')} 0`; Object.assign(g, { k: 's', d: pts, L: el.getTotalLength(), lw: parseFloat(cs.strokeWidth) || 60, c: col(cs.stroke) }); }
      const xs = [bb.x, bb.x + bb.width], ys = [bb.y, bb.y + bb.height], px = [], py = []; for (const x of xs) for (const y of ys) { px.push(m[0] * x + m[2] * y + m[4]); py.push(m[1] * x + m[3] * y + m[5]); }
      g.b = [Math.min(...px), Math.min(...py), Math.max(...px), Math.max(...py)]; if (g.d) g.P = new Path2D(g.d);
      rows[only ? Math.max(0, trs.findIndex((r) => r.contains(el))) : 0].push(g);
    }
    return { w: W, h: H, base: -vb.y * k, rows: rows.filter((r) => r.length) };
  } finally { host.remove(); }
}
const shift = (g, x, y) => ({ ...g, m: g.m ? [g.m[0], g.m[1], g.m[2], g.m[3], g.m[4] + x, g.m[5] + y] : [1, 0, 0, 1, x, y], b: [g.b[0] + x, g.b[1] + y, g.b[2] + x, g.b[3] + y] });
const bounds = (gs) => gs.reduce((a, g) => [Math.min(a[0], g.b[0]), Math.min(a[1], g.b[1]), Math.max(a[2], g.b[2]), Math.max(a[3], g.b[3])], [Infinity, Infinity, -Infinity, -Infinity]);

// ---------------------------------------------------------------- text with $inline math$
const mctx = document.createElement('canvas').getContext('2d');
async function textLine(line, o) {
  const out = []; let x = 0; const { size = 100, bold = false, color = null } = o, css = `${bold ? '700 ' : ''}${size}px "${o.textFont}", system-ui`; mctx.font = css;
  for (const part of line.split(/(?<!\\)(\$[^$]+?(?<!\\)\$)/)) {
    if (!part) continue;
    if (part.length > 2 && part[0] === '$' && part.endsWith('$')) { const t = await tex(part.slice(1, -1), false, o.font), k = size / 100; for (const g of t.rows.flat()) { const s = { ...g, m: g.m.map((v) => v * k), b: g.b.map((v) => v * k) }; out.push(shift(s, x, -t.base * k)); } x += t.w * k; continue; }
    const s = part.replace(/\\([$#%&_])/g, '$1'); mctx.font = css;
    for (let i = 0; i < s.length; i++) { const ch = s[i], at = x + mctx.measureText(s.slice(0, i)).width, w = mctx.measureText(ch).width; if (ch.trim()) out.push({ k: 't', s: ch, size, bold, font: o.textFont, text: true, c: color, m: [1, 0, 0, 1, at, 0], b: [at, -size * 0.74, at + w, size * 0.2] }); }
    x += mctx.measureText(s).width;
  }
  return { gs: out, w: x };
}
async function textBlock(lines, o) { const all = []; let y = 0, W = 0; const L = []; for (const l of lines) { const t = await textLine(l, o); L.push(t); W = Math.max(W, t.w); } const lh = (o.size || 100) * 1.35; for (const t of L) { const dx = o.align === 'left' ? 0 : o.align === 'right' ? W - t.w : (W - t.w) / 2; t.gs.forEach((g) => all.push(shift(g, dx, y))); y += lh; } return all; }

// ---------------------------------------------------------------- diagrams
const COLORS = { red: '#ff5d5d', orange: '#ff9f43', yellow: '#ffd23f', green: '#4ade80', teal: '#2dd4bf', blue: '#5aa9ff', purple: '#b48cff', pink: '#ff7ac6', white: '#ffffff', black: '#111111', grey: '#9aa0ad', gray: '#9aa0ad' };
/** A tiny formula reader for plots: numbers, x, + - * / ^, brackets and common functions. */
export function formula(src) {
  const F = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, sign: Math.sign }, C = { pi: Math.PI, e: Math.E };
  const tk = src.replace(/\*\*/g, '^').match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z]+|[-+*/^()]/gi) || []; let i = 0;
  const expr = () => { let a = term(); while (tk[i] === '+' || tk[i] === '-') { const o = tk[i++], l = a, r = term(); a = o === '+' ? (x) => l(x) + r(x) : (x) => l(x) - r(x); } return a; };
  const term = () => { let a = unary(); for (;;) { const t = tk[i]; if (t === '*' || t === '/') { i++; const l = a, r = unary(); a = t === '*' ? (x) => l(x) * r(x) : (x) => l(x) / r(x); } else if (t && /^[\da-z(.]/i.test(t)) { const l = a, r = power(); a = (x) => l(x) * r(x); } else return a; } };
  const unary = () => { if (tk[i] === '-') { i++; const a = unary(); return (x) => -a(x); } if (tk[i] === '+') i++; return power(); };
  const power = () => { const a = atom(); if (tk[i] === '^') { i++; const b = unary(); return (x) => Math.pow(a(x), b(x)); } return a; };
  const atom = () => { const t = tk[i++]; if (t === undefined) throw new Error('The formula ends too early.'); if (t === '(') { const a = expr(); if (tk[i++] !== ')') throw new Error('A bracket is missing.'); return a; } if (/^[\d.]/.test(t)) { const n = parseFloat(t); return () => n; } const n = t.toLowerCase(); if (n === 'x' || n === 't') return (x) => x; if (n in C) return () => C[n]; if (F[n]) { const a = tk[i] === '(' ? atom() : power(); return (x) => F[n](a(x)); } throw new Error(`Don't know "${t}" in the formula.`); };
  const f = expr(); if (i < tk.length) throw new Error(`Unexpected "${tk[i]}" in the formula.`); return f;
}
const U = 125; // one diagram unit, in 1/100 em
async function diagram(lines, o) {
  const steps = [[]], push = (d, s = {}) => { const el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', d); const nums = d.match(/-?\d*\.?\d+(?:e-?\d+)?/g); if (!nums) return; const L = el.getTotalLength(), n = Math.max(1, Math.min(200, Math.ceil(L / 6))), b = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i <= n; i++) { const p = el.getPointAtLength((L * i) / n); b[0] = Math.min(b[0], p.x); b[1] = Math.min(b[1], p.y); b[2] = Math.max(b[2], p.x); b[3] = Math.max(b[3], p.y); } steps[steps.length - 1].push({ k: 's', d, P: new Path2D(d), L, lw: s.width || 4, c: s.color || null, fill: s.fill || null, dash: s.dash || null, m: [1, 0, 0, 1, 0, 0], b }); };
  const X = (v) => +(v * U).toFixed(2), Y = (v) => +(-v * U).toFixed(2), P = (x, y) => `${X(x)} ${Y(y)}`;
  const head = (x1, y1, x2, y2, s) => { const a = Math.atan2(y2 - y1, x2 - x1), r = 0.3 * Math.min(1.6, Math.max(1, (s.width || 4) / 4)), q = (t) => P(x2 - r * Math.cos(a + t), y2 - r * Math.sin(a + t)); push(`M${P(x2, y2)}L${q(0.42)}L${q(-0.42)}z`, { color: s.color, fill: s.color || 'inherit', width: 1.5 }); };
  const along = (x1, y1, x2, y2, pts) => { const L = Math.hypot(x2 - x1, y2 - y1) || 1, c = (x2 - x1) / L, n = (y2 - y1) / L; return pts.map(([u, v], i) => `${i ? 'L' : 'M'}${P(x1 + c * u * L - n * v, y1 + n * u * L + c * v)}`).join(''); };
  const label = async (str, x, y, s, size = 70) => { const t = await textLine(str.trim(), { ...o, size, color: s.color || null }); const b = t.gs.length ? bounds(t.gs) : [0, 0, 0, 0]; t.gs.forEach((g) => steps[steps.length - 1].push(shift({ ...g, c: g.c || s.color || null }, X(x) - (b[0] + b[2]) / 2, Y(y) - (b[1] + b[3]) / 2))); };
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n].trim(); if (!raw || raw.startsWith('%')) continue; if (/^step\b/i.test(raw)) { if (steps[steps.length - 1].length) steps.push([]); continue; }
    try {
      let body = raw, lab = ''; const cut = raw.indexOf(' : '); if (cut >= 0) { body = raw.slice(0, cut); lab = raw.slice(cut + 3); }
      const s = {}; body = body.replace(/\s(color|fill|width|dash)(?:=(\S+))?(?=\s|$)/gi, (_, k, v) => { k = k.toLowerCase(); s[k] = k === 'width' ? +v * 4 || 4 : k === 'dash' ? [14, 10] : COLORS[v] || v || true; return ''; }).trim();
      if (s.fill && s.fill !== true && /^#[0-9a-f]{6}$/i.test(s.fill)) s.fill += '66'; if (s.fill === true) s.fill = (s.color || '#8899bb').slice(0, 7) + '44';
      const cmd = body.split(/\s+/)[0].toLowerCase(), rest = body.slice(cmd.length).trim(), a = cmd === 'plot' || cmd === 'label' || cmd === 'text' ? [] : rest.split(/[\s,]+/).filter(Boolean).map(Number), need = (k) => { if (a.length < k || a.slice(0, k).some((v) => !Number.isFinite(v))) throw new Error(`"${cmd}" needs ${k} numbers`); };
      const side = async (x1, y1, x2, y2, off = 0.42, at = 0.5) => { if (lab) { const L = Math.hypot(x2 - x1, y2 - y1) || 1; await label(lab, x1 + (x2 - x1) * at - ((y2 - y1) / L) * off, y1 + (y2 - y1) * at + ((x2 - x1) / L) * off, s); } };
      switch (cmd) {
        case 'line': case 'wire': case 'rope': need(4); push(`M${P(a[0], a[1])}L${P(a[2], a[3])}`, s); await side(...a); break;
        case 'arrow': case 'vector': case 'force': { need(4); const L = Math.hypot(a[2] - a[0], a[3] - a[1]) || 1, k = Math.max(0, 1 - 0.2 / L), w = { ...s, width: s.width || (cmd === 'force' ? 7 : 5) }; push(`M${P(a[0], a[1])}L${P(a[0] + (a[2] - a[0]) * k, a[1] + (a[3] - a[1]) * k)}`, w); head(...a, w); if (lab) await label(lab, a[2] + ((a[2] - a[0]) / L) * 0.5, a[3] + ((a[3] - a[1]) / L) * 0.5, s); break; }
        case 'box': case 'block': need(4); push(`M${P(a[0], a[1])}h${X(a[2])}v${-X(a[3])}h${-X(a[2])}z`, { ...s, fill: s.fill || (cmd === 'block' ? (s.color || '#8899bb').slice(0, 7) + '33' : null) }); if (lab) await label(lab, a[0] + a[2] / 2, a[1] + a[3] / 2, s); break;
        case 'circle': case 'ball': { need(3); const r = X(a[2]); push(`M${X(a[0]) - r} ${Y(a[1])}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`, { ...s, fill: s.fill || (cmd === 'ball' ? s.color || '#8899bb' : null) }); if (lab) await label(lab, a[0], cmd === 'ball' ? a[1] - a[2] - 0.4 : a[1], s); break; }
        case 'dot': { need(2); const r = 6; push(`M${X(a[0]) - r} ${Y(a[1])}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`, { ...s, fill: s.color || 'inherit' }); if (lab) await label(lab, a[0] + 0.35, a[1] + 0.35, s); break; }
        case 'arc': case 'angle': { need(5); const pts = []; for (let i = 0; i <= 40; i++) { const t = ((a[3] + ((a[4] - a[3]) * i) / 40) * Math.PI) / 180; pts.push(`${i ? 'L' : 'M'}${P(a[0] + a[2] * Math.cos(t), a[1] + a[2] * Math.sin(t))}`); } push(pts.join(''), s); if (lab) { const t = ((a[3] + a[4]) * Math.PI) / 360; await label(lab, a[0] + (a[2] + 0.38) * Math.cos(t), a[1] + (a[2] + 0.38) * Math.sin(t), s); } break; }
        case 'curve': case 'poly': { need(4); const q = []; for (let i = 0; i + 1 < a.length; i += 2) q.push([a[i], a[i + 1]]); if (cmd === 'poly') push(q.map((p, i) => `${i ? 'L' : 'M'}${P(...p)}`).join('') + 'z', s); else { let dd = `M${P(...q[0])}`; for (let i = 0; i < q.length - 1; i++) { const p0 = q[i - 1] || q[i], p1 = q[i], p2 = q[i + 1], p3 = q[i + 2] || p2; dd += `C${P(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)} ${P(p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)} ${P(...p2)}`; } push(dd, s); } if (lab) await label(lab, q[q.length - 1][0] + 0.4, q[q.length - 1][1] + 0.3, s); break; }
        case 'axes': { need(4); const w = { color: s.color || '#c9ccd6', width: 3.5 }; push(`M${P(a[0], 0)}L${P(a[1] - 0.15, 0)}`, w); head(a[0], 0, a[1], 0, w); push(`M${P(0, a[2])}L${P(0, a[3] - 0.15)}`, w); head(0, a[2], 0, a[3], w); const [lx = '$x$', ly = '$y$'] = lab ? lab.split('|') : []; await label(lx, a[1] + 0.35, -0.1, w, 64); await label(ly, 0.05, a[3] + 0.4, w, 64); break; }
        case 'plot': { const m = /^(.+?)\s+from\s+(\S+)\s+to\s+(\S+)(?:\s+scale\s+(\S+)\s+(\S+))?$/i.exec(rest); if (!m) throw new Error('write it as: plot sin(x) from 0 to 6'); const f = formula(m[1]), x0 = formula(m[2])(0), x1 = formula(m[3])(0), sx = +m[4] || 1, sy = +m[5] || 1; let dd = '', pen = false, lastP = [x0, 0]; for (let i = 0; i <= 240; i++) { const x = x0 + ((x1 - x0) * i) / 240, y = f(x) * sy; if (!Number.isFinite(y) || Math.abs(y) > 40) { pen = false; continue; } dd += `${pen ? 'L' : 'M'}${P(x * sx, y)}`; pen = true; lastP = [x * sx, y]; } push(dd, { ...s, width: s.width || 6, color: s.color || '#5aa9ff' }); if (lab) await label(lab, lastP[0] + 0.3, lastP[1] + 0.4, { color: s.color || '#5aa9ff' }); break; }
        case 'spring': { need(4); const q = [[0, 0], [0.12, 0]], k = 8; for (let i = 0; i < k * 2; i++) q.push([0.12 + (0.76 * (i + 0.5)) / (k * 2), i % 2 ? -0.22 : 0.22]); q.push([0.88, 0], [1, 0]); push(along(...a, q), s); await side(...a, 0.55); break; }
        case 'resistor': { need(4); const q = [[0, 0], [0.25, 0]]; for (let i = 0; i < 6; i++) q.push([0.25 + (0.5 * (i + 0.5)) / 6, i % 2 ? -0.2 : 0.2]); q.push([0.75, 0], [1, 0]); push(along(...a, q), s); await side(...a, 0.55); break; }
        case 'inductor': { need(4); const q = [[0, 0], [0.2, 0]]; for (let i = 0; i <= 80; i++) { const t = i / 80; q.push([0.2 + 0.6 * t, 0.24 * Math.abs(Math.sin(t * Math.PI * 4))]); } q.push([0.8, 0], [1, 0]); push(along(...a, q), s); await side(...a, 0.6); break; }
        case 'capacitor': case 'battery': { need(4); push(along(...a, [[0, 0], [0.46, 0]]), s); push(along(...a, [[0.54, 0], [1, 0]]), s); push(along(...a, [[0.46, -0.38], [0.46, 0.38]]), { ...s, width: 5 }); const h = cmd === 'battery' ? 0.2 : 0.38; push(along(...a, [[0.54, -h], [0.54, h]]), { ...s, width: cmd === 'battery' ? 9 : 5 }); await side(...a, 0.7); break; }
        case 'ground': case 'wall': { need(4); push(`M${P(a[0], a[1])}L${P(a[2], a[3])}`, { ...s, width: 5 }); const L = Math.hypot(a[2] - a[0], a[3] - a[1]), k = Math.max(2, Math.round(L / 0.35)), q = []; for (let i = 0; i <= k; i++) q.push(along(...a, [[i / k, 0], [i / k - 0.25 / L, -0.28]])); push(q.join(''), { ...s, width: 2.5 }); break; }
        case 'label': case 'text': { const m = /^(-?[\d.]+)[\s,]+(-?[\d.]+)\s*(.*)$/.exec(raw.slice(cmd.length).trim().replace(/\bcolor=\S+/, '')); if (!m) throw new Error('write it as: label 1 2 $x_0$'); await label(m[3].replace(/^:\s*/, ''), +m[1], +m[2], s, 80); break; }
        default: throw new Error(`Don't know the diagram word "${cmd}"`);
      }
    } catch (e) { throw new Error(`${e.message} (diagram line "${raw.slice(0, 40)}")`); }
  }
  return steps.filter((x) => x.length);
}

// ---------------------------------------------------------------- compile a whole script
const ENV = /\\begin\{(align|aligned|gather|gathered|eqnarray|split|alignat|multline|flalign)\*?\}/;
/** Returns {bits: [{id, label, kind, block, gs, b}], blocks: [{kind, b}], errors: [{bit, message}]} */
export async function compile(script, style) {
  const bits = [], blocks = [], errors = [], o = { font: style.font, textFont: style.textFont, align: style.align };
  await document.fonts.load(`100px "${style.textFont}"`).catch(() => {});
  const chunks = []; let cur = []; // blank lines split bits, except inside \begin…\end
  for (const l of String(script).replace(/\r/g, '').split('\n')) { const t = cur.join('\n'), open = (t.match(/\\begin\{/g) || []).length > (t.match(/\\end\{/g) || []).length; if (!l.trim() && !open) { if (cur.length) chunks.push(cur); cur = []; } else if (l.trim() && !/^\s*%/.test(l)) cur.push(l); } if (cur.length) chunks.push(cur);
  for (const lines of chunks.slice(0, 200)) {
    const raw = lines.join('\n').trim(), block = blocks.length; let kind = 'math', rows = [], labels = [];
    try {
      if (/^diagram\b/i.test(raw)) { kind = 'diagram'; rows = await diagram(lines.slice(1), o); labels = rows.map((_, i) => `Diagram${rows.length > 1 ? ' step ' + (i + 1) : ''}`); }
      else if (/^#+\s/.test(raw)) { kind = 'title'; const big = raw.startsWith('##') ? 120 : 150; rows = [await textBlock(lines.map((l) => l.replace(/^\s*#+\s*/, '')), { ...o, size: big, bold: true })]; }
      else {
        const disp = /^(\$\$[\s\S]*\$\$|\\\[[\s\S]*\\\])$/.test(raw), bare = raw.replace(/^\$\$|\$\$$/g, '').replace(/^\\\[|\\\]$/g, '').trim();
        const text = !disp && !ENV.test(raw) && (raw.startsWith('>') || /(?<!\\)\$[^$]/.test(raw) || (!/[\\^_=<>+]/.test(raw) && /[a-z]{3,}/i.test(raw)));
        if (text) { kind = 'text'; rows = [await textBlock(lines.map((l) => l.replace(/^\s*>\s?/, '')), { ...o, size: 90 })]; }
        else { const src = ENV.test(bare) || !/(?<!\\)\\\\/.test(bare) || /\\begin\{/.test(bare) ? bare : bare.includes('&') ? `\\begin{aligned}${bare}\\end{aligned}` : `\\begin{gathered}${bare}\\end{gathered}`; const t = await tex(src.replace(/\\begin\{(align|gather|eqnarray|alignat|flalign)\}/g, '\\begin{$1*}').replace(/\\end\{(align|gather|eqnarray|alignat|flalign)\}/g, '\\end{$1*}'), true, style.font); rows = t.rows; if (rows.length > 1) labels = bare.replace(/\\(begin|end)\{[^}]*\}/g, '').split(/\\\\/).map((s) => s.replace(/&/g, '').trim()); }
      }
      rows = rows.filter((r) => r.length); if (!rows.length) continue;
      blocks.push({ kind, b: bounds(rows.flat()) }); rows.forEach((gs, i) => bits.push({ id: `${block}.${i}`, label: (labels[i] || raw).replace(/\s+/g, ' ').slice(0, 70), kind, block, gs, b: bounds(gs) }));
    } catch (e) { errors.push({ text: raw.slice(0, 60), message: e.message || String(e) }); }
  }
  return { bits, blocks, errors };
}
/** Timing for every bit. Keeps per-bit choices (animation, colour…) already made in `old`. */
export function plan(bits, mode = 'build', secs = 2.5, old = []) {
  const keep = { one: 1, two: 2, three: 3 }[mode] || Infinity, end = mode === 'all' ? Math.max(3, secs * 2) : bits.length * secs + 1.5;
  return bits.map((b, i) => ({ anim: 'write', trans: mode === 'one' ? 'morph' : 'fade', dur: Math.min(1.4, secs * 0.6), color: '', box: '', ...(old[i] || {}), start: mode === 'all' ? 0 : +(i * secs).toFixed(2), end: +(i + keep < bits.length ? (i + keep) * secs : end).toFixed(2) }));
}
export const scriptLength = (times) => Math.max(0.5, ...times.map((t) => t.end));

// ---------------------------------------------------------------- drawing
function shape(ctx, g, color, o = {}) {
  ctx.save(); if (g.m) ctx.transform(...g.m); const col = g.c || color, p = o.p ?? 1;
  if (g.k === 't') {
    ctx.font = `${g.bold ? '700 ' : ''}${g.size}px "${g.font}", system-ui`; ctx.textBaseline = 'alphabetic'; if (o.line) { ctx.lineJoin = 'round'; ctx.lineWidth = o.line * 2; ctx.strokeStyle = o.lineColor; ctx.strokeText(g.s, 0, 0); }
    if (p < 1 && o.pen) { ctx.strokeStyle = col; ctx.lineWidth = g.size * 0.018; const L = g.size * 5; ctx.setLineDash([L * Math.min(1, p / 0.7), L]); ctx.strokeText(g.s, 0, 0); ctx.globalAlpha *= clamp((p - 0.55) / 0.45, 0, 1); } ctx.fillStyle = col; ctx.fillText(g.s, 0, 0);
  } else if (g.k === 's') {
    if (g.fill) { ctx.save(); ctx.globalAlpha *= p; ctx.fillStyle = g.fill === 'inherit' ? col : g.fill; ctx.fill(g.P); ctx.restore(); }
    ctx.lineCap = ctx.lineJoin = 'round'; if (p < 1 && o.pen) ctx.setLineDash([g.L * p, g.L + 10]); else if (g.dash) ctx.setLineDash(g.dash);
    if (o.line) { ctx.strokeStyle = o.lineColor; ctx.lineWidth = g.lw + o.line * 2; ctx.stroke(g.P); } ctx.strokeStyle = col; ctx.lineWidth = g.lw; ctx.stroke(g.P);
  } else {
    const sc = Math.sqrt(Math.abs(g.m[0] * g.m[3] - g.m[1] * g.m[2])) || 1; if (o.line) { ctx.lineJoin = 'round'; ctx.lineWidth = (o.line * 2) / sc; ctx.strokeStyle = o.lineColor; ctx.stroke(g.P); }
    if (p < 1 && o.pen) { ctx.strokeStyle = col; ctx.lineWidth = 1.8 / sc; ctx.setLineDash([g.L * Math.min(1, p / 0.7), g.L]); ctx.stroke(g.P); ctx.globalAlpha *= clamp((p - 0.5) / 0.5, 0, 1); } ctx.fillStyle = col; ctx.fill(g.P);
  }
  ctx.restore();
}
const colOf = (g, S, tm) => (g.text ? tm.color || S.textColor || S.color : tm.color || S.color);
function drawBit(ctx, bit, S, tm, p, outP) {
  const gs = bit.gs, n = gs.length, [x0, y0, x1, y1] = bit.b, w = x1 - x0, h = y1 - y0, o = { line: S.outline, lineColor: S.outlineColor }, a = tm.anim; ctx.save();
  if (outP > 0) { const q = ease(outP); if (tm.trans === 'up') ctx.translate(0, -h * 0.8 * q - 40 * q); if (tm.trans === 'shrink') { ctx.translate((x0 + x1) / 2, (y0 + y1) / 2); ctx.scale(1 - 0.9 * q, 1 - 0.9 * q); ctx.translate(-(x0 + x1) / 2, -(y0 + y1) / 2); } if (tm.trans === 'wipe') { ctx.beginPath(); ctx.rect(x0 - 40 + (w + 80) * q, y0 - 60, w + 80, h + 120); ctx.clip(); } else ctx.globalAlpha *= 1 - q; }
  if (p < 1) {
    const e = outQ(p);
    if (a === 'fade') ctx.globalAlpha *= e; if (a === 'rise') { ctx.globalAlpha *= e; ctx.translate(0, (1 - e) * 60); } if (a === 'blur') { ctx.globalAlpha *= e; ctx.filter = `blur(${(1 - e) * 14}px)`; }
    if (a === 'zoom') { ctx.globalAlpha *= e; const k = 0.5 + 0.5 * e; ctx.translate((x0 + x1) / 2, (y0 + y1) / 2); ctx.scale(k, k); ctx.translate(-(x0 + x1) / 2, -(y0 + y1) / 2); } if (a === 'wipe') { ctx.beginPath(); ctx.rect(x0 - 40, y0 - 60, (w + 80) * e, h + 120); ctx.clip(); }
  }
  const each = a === 'write' || a === 'type' || a === 'pop', span = a === 'type' ? 0.001 : Math.min(1, Math.max(0.12, 3.2 / n)); // several symbols overlap while being written
  for (let i = 0; i < n; i++) {
    const g = gs[i]; let q = 1; if (each && p < 1) { const s0 = n > 1 ? (i / (n - 1)) * (1 - span) : 0; q = clamp((p - s0) / span, 0, 1); if (q <= 0) continue; }
    if (a === 'pop' && q < 1) { const k = q < 0.7 ? (q / 0.7) * 1.2 : 1.2 - ((q - 0.7) / 0.3) * 0.2, cx = (g.b[0] + g.b[2]) / 2, cy = (g.b[1] + g.b[3]) / 2; ctx.save(); ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy); shape(ctx, g, colOf(g, S, tm), o); ctx.restore(); } else shape(ctx, g, colOf(g, S, tm), { ...o, p: q, pen: a === 'write' });
  }
  ctx.restore();
}
/** Symbols of bit A travel to the matching symbols of bit B; the rest fade. */
function drawMorph(ctx, A, B, S, ta, tb, pa, pb, u) {
  const e = ease(u), used = new Set(), key = (g) => g.d || g.s, o = { line: S.outline, lineColor: S.outlineColor };
  const pool = new Map(); A.gs.forEach((g, i) => { const k = key(g); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(i); });
  for (const g of B.gs) {
    const l = pool.get(key(g)), i = l && l.length ? l.shift() : -1;
    if (i < 0) { ctx.save(); ctx.globalAlpha *= clamp(u * 2 - 1, 0, 1); ctx.translate(pb[0], pb[1]); shape(ctx, g, colOf(g, S, tb), o); ctx.restore(); continue; }
    used.add(i); const a = A.gs[i], mx = (p, q) => p + (q - p) * e, am = a.m || [1, 0, 0, 1, 0, 0], bm = g.m || [1, 0, 0, 1, 0, 0], m = am.map((v, k) => mx(v + (k === 4 ? pa[0] : k === 5 ? pa[1] : 0), bm[k] + (k === 4 ? pb[0] : k === 5 ? pb[1] : 0)));
    const arc = Math.sin(e * Math.PI) * Math.min(40, Math.abs(m[4] - am[4] - pa[0]) * 0.12); shape(ctx, { ...g, m: [m[0], m[1], m[2], m[3], m[4], m[5] - arc] }, colOf(g, S, e < 0.5 ? ta : tb), o);
  }
  A.gs.forEach((g, i) => { if (used.has(i)) return; ctx.save(); ctx.globalAlpha *= clamp(1 - u * 2, 0, 1); ctx.translate(pa[0], pa[1]); shape(ctx, g, colOf(g, S, ta), o); ctx.restore(); });
}
function border(ctx, b, S, type, p, color) {
  if (!type || type === 'none') return; const pd = S.pad, x = b[0] - pd, y = b[1] - pd, w = (b[2] - b[0] + pd * 2) * 1, h = b[3] - b[1] + pd * 2, r = Math.min(S.radius, w / 2, h / 2), lw = S.boxWidth; ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = ctx.lineJoin = 'round'; ctx.globalAlpha *= Math.min(1, p * 1.5);
  const rr = (d = 0) => { ctx.beginPath(); ctx.roundRect(x + d, y + d, w - d * 2, h - d * 2, Math.max(0, r - d)); };
  if (type === 'marker') { ctx.globalAlpha *= 0.45; ctx.fillStyle = color; ctx.beginPath(); const hy = y + h * 0.18, hh = h * 0.66, e = x + w * p; ctx.moveTo(x - 6, hy + 5); ctx.lineTo(e + 8, hy - 3); ctx.lineTo(e, hy + hh); ctx.lineTo(x + 5, hy + hh + 4); ctx.fill(); }
  else if (type === 'under') { ctx.beginPath(); ctx.moveTo(x + pd * 0.6, y + h - pd * 0.35); ctx.lineTo(x + pd * 0.6 + (w - pd * 1.2) * p, y + h - pd * 0.35); ctx.stroke(); }
  else if (type === 'sketch') { for (let k = 0; k < 2; k++) { const j = (i) => Math.sin(i * 12.9 + k * 7.1) * 5, L = 2 * (w + h); ctx.setLineDash([L * p * 1.1, L * 2]); ctx.beginPath(); ctx.moveTo(x + j(1), y + j(2)); ctx.quadraticCurveTo(x + w / 2, y + j(3) * 1.6, x + w + j(4), y + j(5)); ctx.quadraticCurveTo(x + w + j(6) * 1.4, y + h / 2, x + w + j(7), y + h + j(8)); ctx.quadraticCurveTo(x + w / 2, y + h + j(9) * 1.6, x + j(10), y + h + j(11)); ctx.quadraticCurveTo(x + j(12) * 1.4, y + h / 2, x + j(1), y + j(2)); ctx.stroke(); } }
  else if (type === 'corners') { const q = Math.min(w, h) * 0.28 * p; for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) { ctx.beginPath(); ctx.moveTo(cx + sx * q, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * q); ctx.stroke(); } }
  else {
    if (type === 'panel') { ctx.save(); ctx.globalAlpha *= S.boxFillOp / 100; ctx.fillStyle = S.boxFill; rr(); ctx.fill(); ctx.restore(); if (!lw) { ctx.restore(); return; } }
    if (type === 'dashed') ctx.setLineDash([lw * 4, lw * 3]); else if (type === 'dotted') ctx.setLineDash([0.1, lw * 2.4]); else if (p < 1) { const L = 2 * (w + h); ctx.setLineDash([L * p, L]); } if (lw) { rr(); ctx.stroke(); if (type === 'double') { rr(lw * 2.4); ctx.stroke(); } }
  }
  ctx.restore();
}

const layers = new Map(); // reusable drawing surfaces, one per canvas size
/** Draw the script at time t into ctx (W×H). M = {c: compiled, style, times}. Transparent where there is nothing. */
export function drawScript(ctx, W, H, M, t) {
  const { bits, blocks } = M.c, S = M.style, T = M.times; if (!bits.length) return;
  const k = (Math.min(W, H) * S.size) / 10000, TR = 0.55, vis = (i, at) => T[i] && at >= T[i].start - 1e-6 && at < T[i].end - 1e-6;
  // which bits are on screen before and after the latest change, so everything glides to its new place
  let ev = -Infinity; for (const m of T) { if (m.start <= t && m.start > ev) ev = m.start; if (m.end <= t && m.end > ev) ev = m.end; }
  const now = bits.map((_, i) => vis(i, t)), was = bits.map((_, i) => (ev > 0 ? vis(i, ev - 0.001) : false)), u = clamp((t - ev) / TR, 0, 1), e = ease(u);
  const place = (on) => {
    const groups = []; bits.forEach((b, i) => { if (!on[i]) return; const g = groups.find((x) => x.block === b.block), bb = blocks[b.block].kind === 'diagram' ? blocks[b.block].b : b.b; if (g) g.b = [Math.min(g.b[0], bb[0]), Math.min(g.b[1], bb[1]), Math.max(g.b[2], bb[2]), Math.max(g.b[3], bb[3])]; else groups.push({ block: b.block, b: bb.slice() }); });
    const hs = groups.reduce((a, g) => a + g.b[3] - g.b[1], 0) + S.gap * Math.max(0, groups.length - 1), vw = W / k, vh = H / k, m = 60, pos = {}; const fitK = Math.min(1, (vh - m * 2) / Math.max(1, hs), ...groups.map((g) => (vw - m * 2) / Math.max(1, g.b[2] - g.b[0])));
    let y = S.valign === 'top' ? m / fitK : S.valign === 'bottom' ? vh / fitK - m / fitK - hs : (vh / fitK - hs) / 2; for (const g of groups) { const w = g.b[2] - g.b[0]; pos[g.block] = [(S.align === 'left' ? m / fitK : S.align === 'right' ? vw / fitK - m / fitK - w : (vw / fitK - w) / 2) - g.b[0], y - g.b[1]]; y += g.b[3] - g.b[1] + S.gap; } return { pos, fitK, any: groups.length > 0 };
  };
  const P1 = place(now), P0 = place(was), fitK = P0.any && P1.any ? P0.fitK + (P1.fitK - P0.fitK) * e : P1.any ? P1.fitK : P0.fitK;
  const at = (bl) => { const a = P0.pos[bl], b = P1.pos[bl]; return a && b ? [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e] : b || a || [0, 0]; };
  const id = W + 'x' + H; if (!layers.has(id)) { if (layers.size > 4) layers.clear(); const c = document.createElement('canvas'); c.width = W; c.height = H; layers.set(id, c); } const lc = layers.get(id), x = lc.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.scale(k * fitK, k * fitK);
  // the frame around everything
  const boxAll = (P) => { let b = null; for (const q in P.pos) { const on = P === P1 ? now : was; bits.forEach((bt, i) => { if (bt.block !== +q || !on[i]) return; const bb = blocks[+q].kind === 'diagram' ? blocks[+q].b : bt.b, p = P.pos[q], r = [bb[0] + p[0], bb[1] + p[1], bb[2] + p[0], bb[3] + p[1]]; b = b ? [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])] : r; }); } return b; };
  if (S.box !== 'none') { const a = boxAll(P0), b = boxAll(P1), r = a && b ? a.map((v, i) => v + (b[i] - v) * e) : b || a; if (r) { x.save(); if (!b) x.globalAlpha = 1 - e; border(x, r, S, S.box, a ? 1 : e, S.boxColor); x.restore(); } }
  const morphed = new Set();
  if (u < 1) bits.forEach((b, i) => { // a bit that leaves exactly when another arrives can turn into it
    if (!now[i] || was[i]) return; const j = bits.findIndex((_, q) => was[q] && !now[q] && T[q].trans === 'morph' && !morphed.has(q)); if (j < 0) return; morphed.add(j); morphed.add(i); drawMorph(x, bits[j], b, S, T[j], T[i], P0.pos[bits[j].block], P1.pos[b.block], u);
  });
  bits.forEach((b, i) => {
    const m = T[i]; if (!m || morphed.has(i)) return; const leaving = !now[i] && was[i] && u < 1 && m.trans !== 'cut'; if (!now[i] && !leaving) return;
    const fromMorph = now[i] && bits.some((_, q) => q !== i && T[q].trans === 'morph' && Math.abs(T[q].end - m.start) < 0.002), p = m.anim === 'none' || fromMorph ? 1 : clamp((t - m.start) / Math.max(0.05, m.dur), 0, 1), pos = at(b.block); x.save(); x.translate(pos[0], pos[1]);
    if (m.box && m.box !== 'none') { x.save(); if (leaving) x.globalAlpha *= 1 - e; border(x, b.b, { ...S, pad: S.pad * 0.7 }, m.box, clamp((t - m.start - m.dur * 0.6) / 0.5, 0, 1), m.boxColor || S.boxColor); x.restore(); } drawBit(x, b, S, m, p, leaving ? u : 0); x.restore();
  });
  ctx.save(); const s = Math.min(W, H) / 1080;
  if (S.shadow !== 'none') { ctx.shadowColor = S.shadow === 'glow' && S.shadowColor === '#000000' ? S.color : S.shadowColor; ctx.shadowBlur = S.shadow === 'hard' ? 0 : (S.shadow === 'glow' ? 26 : 14) * s; ctx.shadowOffsetX = S.shadow === 'hard' ? 6 * s : 0; ctx.shadowOffsetY = S.shadow === 'hard' ? 6 * s : S.shadow === 'soft' ? 4 * s : 0; if (S.shadow === 'glow') ctx.drawImage(lc, 0, 0); }
  ctx.drawImage(lc, 0, 0); ctx.restore();
}

export const aiPrompt = (what) => `Write a script for an animated math overlay about: ${what}

Use this format exactly:
- Separate every step with a blank line. Each step appears on screen on its own.
- "# Title" makes a heading. A plain sentence (with $inline math$ allowed) makes a line of text. Keep sentences under 8 words.
- Any other step is display LaTeX without $$ signs, for example: F = ma
- For derivations, use \\begin{align*} ... \\end{align*} with & before each = sign. Every row appears in turn.
- Use \\color{#ff9f43}{...} to highlight a term. You may use the amsmath, physics, mhchem, cancel and mathtools packages.
- For a diagram, start the step with the word "diagram", then one command per line. Coordinates are x right and y up, about -5 to 5. Commands: line, arrow, force x1 y1 x2 y2 · box, block x y width height (x y is the bottom-left corner) · circle, ball x y radius · dot x y · arc, angle x y radius startDegrees endDegrees · axes xmin xmax ymin ymax · plot sin(x) from 0 to 6 · curve x1 y1 x2 y2 x3 y3 · poly x1 y1 x2 y2 x3 y3 · spring, resistor, inductor, capacitor, battery, ground x1 y1 x2 y2 · label x y $text$. Options: color=red, fill, dash, width=2. Add a label with " : $F_g$" at the end of a line. A line with only "step" starts the next part of the drawing.
- Make sure the math and physics are correct. Return ONLY the script, with no explanation and no code fences.`;

export const EXAMPLES = {
  'Quadratic formula (derivation)': '# The quadratic formula\n\n\\begin{align*}\nax^2 + bx + c &= 0 \\\\\nx^2 + \\frac{b}{a}x &= -\\frac{c}{a} \\\\\n\\left(x + \\frac{b}{2a}\\right)^2 &= \\frac{b^2 - 4ac}{4a^2} \\\\\nx &= \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n\\end{align*}',
  'Newton on a ramp (diagram + maths)': '# Block on a ramp\n\ndiagram\npoly 0 0 6 0 6 3.46 fill color=grey\nangle 0 0 1.2 0 30 : $\\theta$\nstep\npoly 2.9 1.79 4.1 2.48 3.6 3.35 2.4 2.66 fill color=blue\nstep\nforce 3.25 2.57 3.25 0.4 color=red : $mg$\nforce 3.25 2.57 2.2 4.39 color=green : $N$\n\nma = mg\\sin\\theta\n\na = g\\sin\\theta',
  'Pythagoras': 'diagram\npoly 0 0 4 0 4 3 color=blue fill\nline 3.6 0 3.6 0.4\nline 3.6 0.4 4 0.4\nlabel 2 -0.5 $a$\nlabel 4.5 1.5 $b$\nlabel 1.7 1.9 $c$\n\na^2 + b^2 = c^2',
  'Mass on a spring': 'diagram\nwall 0 2 0 -0.6\nground 0 -0.6 7 -0.6\nspring 0 0.2 3.4 0.2 color=yellow : $k$\nblock 3.4 -0.6 1.6 1.6 color=teal : $m$\nstep\narrow 4.2 1.4 5.8 1.4 color=orange : $x$\n\nm\\ddot{x} = -kx\n\nx(t) = A\\cos(\\omega t + \\phi)\n\n\\omega = \\sqrt{\\frac{k}{m}}',
  'RC circuit': 'diagram\nbattery 0 0 0 3 : $V$\nwire 0 3 1 3\nresistor 1 3 4 3 color=orange : $R$\nwire 4 3 5 3\ncapacitor 5 3 5 0 color=blue : $C$\nwire 5 0 0 0\n\nV = IR + \\frac{Q}{C}\n\nQ(t) = CV\\left(1 - e^{-t/RC}\\right)',
  'Sine wave and its slope': 'diagram\naxes -0.5 7 -1.8 1.8 : $x$|$y$\nplot sin(x) from 0 to 2*pi color=blue : $\\sin x$\nstep\nplot cos(x) from 0 to 2*pi color=orange dash : $\\cos x$\n\n\\frac{d}{dx}\\sin x = \\cos x',
  "Maxwell's equations": "# Maxwell's equations\n\n\\begin{align*}\n\\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\\\\n\\nabla \\cdot \\mathbf{B} &= 0 \\\\\n\\nabla \\times \\mathbf{E} &= -\\frac{\\partial \\mathbf{B}}{\\partial t} \\\\\n\\nabla \\times \\mathbf{B} &= \\mu_0\\mathbf{J} + \\mu_0\\varepsilon_0\\frac{\\partial \\mathbf{E}}{\\partial t}\n\\end{align*}",
  'Chemistry': 'Burning methane\n\n\\ce{CH4 + 2O2 -> CO2 + 2H2O}',
};
