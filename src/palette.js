// Mood palettes: extract vibe-first colours from images, shift the mood, check contrast, export,
// and share saved palettes with the animation studio.
import { $, $$, toast, esc } from './ui.js';
import { exportFile, pickFile, saveDataFile } from './storage.js';
import { loadImage, canvasToBlob } from './files.js';

// ---------- colour maths
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const toHex = (rgb) => '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export const fromHex = (h) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s * 100, l * 100];
}
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
const adjust = (rgb, { h = 0, s = 0, l = 0 }) => { const [H, S, L] = rgbToHsl(rgb); return hslToRgb(H + h, S + s, L + l); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lum = (rgb) => { const c = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export function colorName(rgb) {
  const [h, s, l] = rgbToHsl(rgb);
  if (l < 10) return 'Ink black'; if (l > 94) return 'Paper white';
  if (s < 10) return l < 40 ? 'Charcoal' : l < 70 ? 'Stone grey' : 'Mist grey';
  const hues = [[15, 'Red'], [40, 'Orange'], [62, 'Gold'], [85, 'Lime'], [150, 'Green'], [185, 'Teal'], [210, 'Sky'], [250, 'Blue'], [285, 'Violet'], [330, 'Magenta'], [360, 'Red']];
  const base = hues.find(([m]) => h < m)[1];
  const tone = l < 30 ? 'Deep ' : l > 72 ? 'Pale ' : s < 35 ? 'Dusty ' : s > 75 ? 'Vivid ' : '';
  return tone + base;
}
function rng(seed) { let t = seed >>> 0; return () => { t += 0x6d2b79f5; let x = Math.imul(t ^ (t >>> 15), 1 | t); x ^= x + Math.imul(x ^ (x >>> 7), 61 | x); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

function kmeans(px, k, iters, rand) {
  if (!px.length) return [];
  let c = Array.from({ length: k }, () => px[Math.floor(rand() * px.length)].slice());
  let counts = [];
  for (let it = 0; it < iters; it++) {
    const sum = c.map(() => [0, 0, 0]); counts = c.map(() => 0);
    for (const p of px) { let bi = 0, bd = Infinity; for (let i = 0; i < c.length; i++) { const d = dist(p, c[i]); if (d < bd) { bd = d; bi = i; } } sum[bi][0] += p[0]; sum[bi][1] += p[1]; sum[bi][2] += p[2]; counts[bi]++; }
    c = c.map((cc, i) => (counts[i] ? sum[i].map((v) => v / counts[i]) : px[Math.floor(rand() * px.length)].slice()));
  }
  return c.map((rgb, i) => ({ rgb, count: counts[i] || 0 }));
}
function score(cl, mode) {
  const [, s, l] = rgbToHsl(cl.rgb); const sat = s / 100, light = l / 100, bal = 1 - Math.abs(light - 0.52);
  if (mode === 'vibrant') { let v = cl.count * (0.45 + sat * 1.55 + bal * 0.25); if (sat < 0.14) v *= 0.3; if (light < 0.1 || light > 0.92) v *= 0.65; return v; }
  if (mode === 'muted') { let v = cl.count * (0.55 + (1 - sat) * 1.25 + bal * 0.28); if (sat > 0.72) v *= 0.42; return v; }
  let v = cl.count * (0.95 + sat * 0.18 + bal * 0.12); if (light < 0.06 || light > 0.96) v *= 0.75; return v;
}

/** Extract `n` colours from an image in the given mode. locked: array of rgb|null to keep. */
export function extractPalette(img, { n = 5, mode = 'dominant', seed = 1337, randomize = false, locked = [] } = {}) {
  const c = document.createElement('canvas'), s = 160 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
  c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * s)); c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * s));
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data, px = [];
  for (let i = 0; i < d.length; i += 8) if (d[i + 3] > 128) px.push([d[i], d[i + 1], d[i + 2]]);
  const rand = rng(seed);
  const pool = kmeans(px, 18, 10, rand).map((cl) => ({ ...cl, score: score(cl, mode) })).sort((a, b) => b.score - a.score)
    .filter((cl, i, arr) => arr.slice(0, i).every((o) => dist(o.rgb, cl.rgb) > 24));
  const out = [], chosen = locked.filter(Boolean).map((r) => ({ rgb: r }));
  const used = new Set();
  for (let i = 0; i < n; i++) {
    if (locked[i]) { out.push(locked[i]); continue; }
    const cands = pool.map((p, j) => {
      if (used.has(j)) return null;
      const md = chosen.length ? Math.min(...chosen.map((q) => dist(q.rgb, p.rgb))) : 100;
      return { j, p, w: p.score * (0.75 + Math.min(1.45, md / 34)) };
    }).filter(Boolean).sort((a, b) => b.w - a.w);
    let pick = cands[0];
    if (randomize && cands.length) { const top = cands.slice(0, 8), tot = top.reduce((a, q) => a + q.w, 0); let t = rand() * tot; pick = top.find((q) => (t -= q.w) <= 0) || top[0]; }
    if (pick) { used.add(pick.j); chosen.push(pick.p); out.push(pick.p.rgb); }
    else out.push(adjust(out[0] || [128, 128, 128], { h: i * 24, l: (i - 2) * 8 }));
  }
  return out;
}

export const VIBES = [
  { id: 'cozy', label: 'Cozy', prompt: 'warmer muted slightly darker cozy' },
  { id: 'luxury', label: 'Luxury', prompt: 'luxury muted lighter editorial' },
  { id: 'cyberpunk', label: 'Cyberpunk', prompt: 'cyberpunk vibrant cooler darker' },
  { id: 'minimal', label: 'Minimal', prompt: 'minimal muted lighter clean' },
  { id: 'playful', label: 'Playful', prompt: 'warmer vibrant lighter' },
  { id: 'retro', label: 'Retro', prompt: 'warmer muted retro' },
  { id: 'pastel', label: 'Pastel', prompt: 'pastel lighter muted' },
  { id: 'noir', label: 'Noir', prompt: 'darker muted noir' },
];
export function shiftPalette(pal, prompt, locks = []) {
  const p = prompt.toLowerCase();
  return pal.map((rgb, i) => {
    if (locks[i]) return rgb;
    let h = 0, s = 0, l = 0;
    if (p.includes('warm')) h += 14; if (p.includes('cool')) h -= 14;
    if (p.includes('vibrant')) s += 18; if (p.includes('muted')) s -= 18;
    if (p.includes('light')) l += 10; if (p.includes('dark')) l -= 10;
    if (p.includes('luxury')) { s -= 6; l += 4; h += i % 2 ? -6 : 8; }
    if (p.includes('cyberpunk')) return i % 2 === 0 ? hslToRgb(185 + i * 8, 78, 52 + i * 2) : hslToRgb(315 - i * 7, 82, 54 - i * 2);
    if (p.includes('cozy')) { h += 10; s -= 6; l -= 4; }
    if (p.includes('minimal')) { s -= 24; l += 8; }
    if (p.includes('playful')) { s += 14; l += 6; h += i * 9; }
    if (p.includes('editorial')) { s += i % 2 ? -6 : 6; l += i < 2 ? 8 : -8; }
    if (p.includes('clean')) { s -= 8; l += 6; }
    if (p.includes('retro')) { s -= 10; h += 6; }
    if (p.includes('pastel')) { const [H] = rgbToHsl(rgb); return hslToRgb(H, 55, 82); }
    if (p.includes('noir')) { s -= 30; l -= 8; }
    return adjust(rgb, { h, s, l });
  });
}
export function harmonies(rgb) {
  const [h, s, l] = rgbToHsl(rgb);
  return [
    { label: 'Complementary', colors: [rgb, hslToRgb(h + 180, s, l)] },
    { label: 'Analogous', colors: [hslToRgb(h - 28, s, l), rgb, hslToRgb(h + 28, s, l)] },
    { label: 'Triadic', colors: [hslToRgb(h - 120, s, l), rgb, hslToRgb(h + 120, s, l)] },
    { label: 'Shades', colors: [hslToRgb(h, s, l - 24), hslToRgb(h, s, l - 12), rgb, hslToRgb(h, s, l + 12), hslToRgb(h, s, l + 24)] },
  ];
}
export function mood(pal) {
  const hsl = pal.map(rgbToHsl), sat = hsl.reduce((a, c) => a + c[1], 0) / hsl.length, light = hsl.reduce((a, c) => a + c[2], 0) / hsl.length;
  const warm = hsl.filter((c) => c[0] < 90 || c[0] > 300).length, cool = hsl.filter((c) => c[0] >= 140 && c[0] <= 280).length;
  let best = 0; for (const a of pal) for (const b of pal) best = Math.max(best, contrast(a, b));
  return [warm > cool + 1 ? 'warm' : cool > warm + 1 ? 'cool' : 'balanced', sat > 62 ? 'vibrant' : sat > 36 ? 'balanced' : 'muted',
    light > 70 ? 'airy' : light < 34 ? 'moody' : 'grounded', best >= 8 ? 'high-contrast' : best >= 4.5 ? 'readable' : 'soft-contrast'];
}

// ---------- saved palettes (shared with the animation studio)
const KEY = 'cd-palettes';
export function savedPalettes() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }
export function savePalette(name, colors) {
  const all = savedPalettes().filter((p) => p.name !== name);
  all.unshift({ name, colors, at: Date.now() });
  try { localStorage.setItem(KEY, JSON.stringify(all.slice(0, 60))); } catch { /* storage full */ }
  saveDataFile('saved-palettes.json', JSON.stringify(all.slice(0, 60), null, 1));
}

// ---------- Colors tab
const S = { img: null, name: 'palette', pal: [], locks: [], sel: 0, mode: 'dominant', n: 5, seed: 1337 };
let onUse = null;

export function initPaletteTab(useInAnimation) {
  onUse = useInAnimation;
  $('#pl-vibes').innerHTML = VIBES.map((v) => `<button class="btn sm" data-vibe="${v.id}">${esc(v.label)}</button>`).join('');
  $('#panel-color').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pl]'); if (b) act(b.dataset.pl);
    const v = e.target.closest('[data-vibe]'); if (v) { S.pal = shiftPalette(S.pal, VIBES.find((x) => x.id === v.dataset.vibe).prompt, S.locks); render(); }
    const sw = e.target.closest('[data-sw]'); if (sw) { S.sel = +sw.dataset.sw; render(); }
    const lk = e.target.closest('[data-lock]'); if (lk) { const i = +lk.dataset.lock; S.locks[i] = !S.locks[i]; render(); }
    const hc = e.target.closest('[data-hex]'); if (hc && !S.locks[S.sel]) { S.pal[S.sel] = fromHex(hc.dataset.hex); render(); }
  });
  $('#pl-mode').addEventListener('change', (e) => { S.mode = e.target.value; extract(); });
  $('#pl-n').addEventListener('change', (e) => { S.n = +e.target.value; S.locks = []; extract(); });
  $('#pl-edit').addEventListener('input', (e) => { if (!S.pal.length) return; S.pal[S.sel] = fromHex(e.target.value); render(); });
  $('#pl-prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); act('prompt'); } });
  const drop = $('#pl-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) loadFile(f); });
  window.addEventListener('paste', (e) => {
    if ($('#panel-color').hidden) return;
    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) loadFile(f);
  });
  renderSaved();
}
async function loadFile(f) {
  try { const url = URL.createObjectURL(f); S.img = await loadImage(url); S.name = f.name.replace(/\.\w+$/, ''); S.locks = []; }
  catch { return toast('Could not read that image.'); }
  const c = $('#pl-img'); c.width = S.img.naturalWidth; c.height = S.img.naturalHeight; c.getContext('2d').drawImage(S.img, 0, 0);
  extract();
}
function extract(randomize = false) {
  if (!S.img) return;
  S.seed = randomize ? Math.floor(Math.random() * 1e9) : S.seed;
  S.pal = extractPalette(S.img, { n: S.n, mode: S.mode, seed: S.seed, randomize, locked: S.pal.map((c, i) => (S.locks[i] ? c : null)) });
  S.sel = Math.min(S.sel, S.pal.length - 1); render();
}
function render() {
  const box = $('#pl-swatches');
  if (!S.pal.length) { box.innerHTML = '<p class="hint">Add an image to extract its palette, or pick colours by hand with "Start empty".</p>'; $('#pl-details').innerHTML = ''; return; }
  box.innerHTML = S.pal.map((c, i) => {
    const hx = toHex(c), dark = lum(c) < 0.4;
    return `<div class="swatch ${i === S.sel ? 'sel' : ''}" style="background:${hx};color:${dark ? '#fff' : '#111'}">
      <button class="sw-main" data-sw="${i}" aria-label="Select ${esc(colorName(c))} ${hx}"><strong>${hx.toUpperCase()}</strong><small>${esc(colorName(c))}</small></button>
      <button class="sw-lock" data-lock="${i}" aria-pressed="${!!S.locks[i]}" aria-label="${S.locks[i] ? 'Unlock' : 'Lock'} this colour">${S.locks[i] ? '🔒' : '🔓'}</button></div>`;
  }).join('');
  const cur = S.pal[S.sel]; $('#pl-edit').value = toHex(cur);
  const pairs = []; S.pal.forEach((a, i) => S.pal.forEach((b, j) => { if (j > i) pairs.push({ a, b, r: contrast(a, b) }); }));
  pairs.sort((x, y) => y.r - x.r);
  const best = pairs[0];
  const level = (r) => (r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : 'fail');
  $('#pl-details').innerHTML = `
    <h3>Mood</h3><p>${mood(S.pal).map((t) => `<span class="tag">${t}</span>`).join(' ')}</p>
    <h3>Harmonies for ${toHex(cur).toUpperCase()}</h3>
    ${harmonies(cur).map((h) => `<div class="harm"><span>${h.label}</span>${h.colors.map((c) => `<button class="chip" data-hex="${toHex(c)}" style="background:${toHex(c)}" title="Use ${toHex(c)}" aria-label="Use ${toHex(c)}"></button>`).join('')}</div>`).join('')}
    <h3>Best text pair (WCAG)</h3>
    ${best ? `<div class="pair" style="background:${toHex(best.a)};color:${toHex(best.b)}">Aa Readable text · ${best.r.toFixed(2)}:1 · ${level(best.r)}</div>` : ''}
    <h3>Gradient</h3><div class="grad" style="background:linear-gradient(135deg, ${S.pal.map(toHex).join(', ')})"></div>`;
}
function renderSaved() {
  const all = savedPalettes();
  $('#pl-saved').innerHTML = all.length ? all.map((p, i) => `<div class="saved"><span>${esc(p.name)}</span><span class="strip">${p.colors.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</span>
    <button class="btn sm" data-pl="load:${i}">Edit</button></div>`).join('') : '<p class="hint">Saved palettes appear here and in the animation studio\'s colour panel.</p>';
}
const tokens = () => S.pal.map((c, i) => ({ name: `color-${i + 1}`, hex: toHex(c).toUpperCase(), rgb: c.map(Math.round), label: colorName(c) }));

async function act(a) {
  if (a.startsWith('load:')) { const p = savedPalettes()[+a.slice(5)]; if (p) { S.pal = p.colors.map(fromHex); S.name = p.name; S.locks = []; S.sel = 0; render(); } return; }
  if (a === 'add') { const f = await pickFile('image/*'); if (f) loadFile(f); return; }
  if (a === 'empty') { S.pal = ['#1b1b1f', '#e63946', '#ffb347', '#2a9d8f', '#f1eef8'].map(fromHex); S.locks = []; S.name = 'my palette'; render(); return; }
  if (!S.pal.length) return toast('Add an image first.');
  const name = (S.name || 'palette').replace(/[^\w\- ]+/g, '') || 'palette';
  switch (a) {
    case 'reextract': return extract(false);
    case 'shuffle': return extract(true);
    case 'unlock': S.locks = []; return render();
    case 'addcolor': if (S.pal.length < 12) { S.pal.push(adjust(S.pal[S.sel], { h: 30 })); render(); } return;
    case 'removecolor': if (S.pal.length > 2) { S.pal.splice(S.sel, 1); S.locks.splice(S.sel, 1); S.sel = Math.max(0, S.sel - 1); render(); } return;
    case 'prompt': { const p = $('#pl-prompt').value.trim(); if (!p) return toast('Type a tweak like "warmer", "muted" or "luxury".'); S.pal = shiftPalette(S.pal, p, S.locks); return render(); }
    case 'save': savePalette(name, S.pal.map(toHex)); renderSaved(); return toast(`Saved "${name}". It's now in the animation colour panel.`);
    case 'use': savePalette(name, S.pal.map(toHex)); renderSaved(); onUse && onUse(S.pal.map(toHex), name); return;
    case 'copy': try { await navigator.clipboard.writeText(S.pal.map(toHex).join(', ')); toast('Copied HEX codes'); } catch { toast(S.pal.map(toHex).join(', '), 8000); } return;
    case 'json': return toast(await exportFile(`${name}-palette.json`, JSON.stringify({ name, mode: S.mode, mood: mood(S.pal), colors: tokens() }, null, 2), 'application/json'));
    case 'css': return toast(await exportFile(`${name}-tokens.css`, `:root {\n${tokens().map((t) => `  --${t.name}: ${t.hex}; /* ${t.label} */`).join('\n')}\n}\n`, 'text/css'));
    case 'tailwind': return toast(await exportFile(`${name}-tailwind.js`, `// tailwind.config.js → theme.extend.colors\nmodule.exports = { theme: { extend: { colors: { palette: {\n${tokens().map((t, i) => `  ${(i + 1) * 100}: '${t.hex}',`).join('\n')}\n} } } } };\n`, 'text/javascript'));
    case 'gpl': return toast(await exportFile(`${name}.gpl`, `GIMP Palette\nName: ${name}\nColumns: ${S.pal.length}\n#\n${S.pal.map((c) => `${c.map((v) => String(Math.round(v)).padStart(3)).join(' ')}\t${toHex(c)}`).join('\n')}\n`, 'text/plain'));
    case 'md': {
      const md = `## Colour palette: ${name}\nMood: ${mood(S.pal).join(', ')}\n\n| Token | HEX | Name |\n|---|---|---|\n${tokens().map((t) => `| ${t.name} | ${t.hex} | ${t.label} |`).join('\n')}\n\nUse these colours consistently for backgrounds, text and accents. Keep text contrast at WCAG AA (4.5:1) or better.\n`;
      try { await navigator.clipboard.writeText(md); toast('Copied for AI (Markdown)'); } catch { toast(await exportFile(`${name}-for-ai.md`, md, 'text/markdown')); }
      return;
    }
    case 'svg': {
      const w = 120 * S.pal.length;
      return toast(await exportFile(`${name}-strip.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="160" viewBox="0 0 ${w} 160">${S.pal.map((c, i) => `<rect x="${i * 120}" width="120" height="120" fill="${toHex(c)}"/><text x="${i * 120 + 8}" y="145" font-family="sans-serif" font-size="14">${toHex(c).toUpperCase()}</text>`).join('')}</svg>`, 'image/svg+xml'));
    }
    case 'png': {
      const c = document.createElement('canvas'); c.width = 1200; c.height = 630; const x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, 1200, 630);
      const w = 1200 / S.pal.length;
      S.pal.forEach((col, i) => { x.fillStyle = toHex(col); x.fillRect(i * w, 0, w, 500); x.fillStyle = '#111'; x.font = 'bold 26px sans-serif'; x.fillText(toHex(col).toUpperCase(), i * w + 16, 545); x.font = '18px sans-serif'; x.fillText(colorName(col), i * w + 16, 575); });
      return toast(await exportFile(`${name}-card.png`, await canvasToBlob(c), 'image/png'));
    }
  }
}

// ---------------------------------------------------------------- connections to other tools
export function paletteFromCanvas(canvas, name = 'From another tool') {
  const img = new Image(); img.src = canvas.toDataURL('image/png');
  img.onload = () => { S.img = img; S.name = name; S.locks = []; const c = $('#pl-img'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); extract(); };
}
export function currentPalette() { return S.pal.length ? { colors: S.pal.map(toHex), name: S.name || 'palette' } : null; }
