// Frame-by-frame animation studio: real-feel brushes, layers, onion skin, fills, selections, backgrounds,
// pixel-art look, and exports for video, GIF, frames (raster or vector), web code and sprite sheets.
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { $, $$, toast, dialog, confirmDlg, promptDlg, esc, timeAgo } from './ui.js';
import { listProjects, saveProject, loadProject, deleteProject, exportFile, pickFile, pickFiles, storageLocation, isNative } from './storage.js';
import { makeZip, canvasToBlob, blobToBytes, loadImage } from './files.js';
import { BRUSHES, ERASERS, getStamp, stamp } from './brushes.js';
import { PIXEL_PRESETS, pixelate, upscale, buildPalette } from './pixel.js';
import { savedPalettes } from './palette.js';
import { vectorizeCanvas } from './vectorize.js';
import { PLATFORMS, ZONES, DPI, QUALITY_MULT, drawSafeZone, reframe, pngWithDpi, platformChecklist, specsReadme, mimeFor } from './socials.js';
import { fastEncode, progressBox } from './encode.js';
import { envelopeOf, mixdown } from './audio.js';
import { openMedia, AUDIO_ACCEPT } from './importer.js';
import { newGrade, isNeutral, applyPreset, applyGrade, lookOptions } from './grade.js';

const DEFAULT_SWATCHES = ['#1b1b1f', '#ffffff', '#7a7a85', '#e63946', '#ff7a59', '#ffb347', '#ffd23f', '#8ac926',
  '#2a9d8f', '#1982c4', '#4361ee', '#6a4c93', '#c77dff', '#ff70a6', '#8d5524', '#f1c27d'];
const MAX_UNDO = 60;
const FPS_PRESETS = [6, 8, 10, 12, 15, 24, 25, 30, 48, 50, 60];

const A = {
  name: '', w: 1280, h: 720, fps: 12, transparent: false, grid: false,
  bgs: { type: 'color', c1: '#ffffff', c2: '#a0c4ff', angle: 135, kind: 'linear', img: null, fit: 'cover', pixel: false },
  layers: [], layer: 0, frames: [], cur: 0,
  tool: 'brush', brush: 'pen', eraser: 'hard', color: '#1b1b1f', size: 6, opacity: 1, smooth: 0.4, penOnly: false,
  dyn: { pSize: true, pOpa: true, speed: 'thin', sim: true, taper: true, tilt: true },
  fillMode: 'solid', fill2: '#ffffff', fillSample: 'all', gap: 2, fillBehind: false, tol: 32,
  onion: true, onionOp: 0.3, onionBefore: 1, onionAfter: 0, onionTint: true, loop: true,
  pixelLook: '', swatches: DEFAULT_SWATCHES.slice(), paletteName: 'Default',
  zoom: 1, panX: 0, panY: 0, playing: false, dirty: false, undo: [], redo: [], saved: false, clip: null,
};

let view, vctx, stage, wrap, strokeC, sctx, tintC, tctx, snapC, compC, bgC, bgImgEl = null;
const mkCanvas = (w = A.w, h = A.h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
const cloneCanvas = (c) => { const n = mkCanvas(c.width, c.height); n.getContext('2d').drawImage(c, 0, 0); return n; };
const newFrame = () => ({ layers: A.layers.map(() => mkCanvas()), hold: 1, thumb: null });
const curFrame = () => A.frames[A.cur];
const curCanvas = () => curFrame().layers[A.layer];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- setup
export function initAnimator() {
  view = $('#anim-view'); stage = $('#anim-stage'); wrap = $('#anim-wrap');
  vctx = view.getContext('2d');
  // brush lists
  $('#q-brush').innerHTML = BRUSHES.map((b) => `<option value="${b.id}">${b.icon} ${esc(b.label)}</option>`).join('');
  $('#a-brush').innerHTML = $('#q-brush').innerHTML;
  $('#q-brush').addEventListener('change', (e) => setBrush(e.target.value));
  $('#a-brush').addEventListener('change', (e) => setBrush(e.target.value));
  $('#a-eraser').addEventListener('change', (e) => (A.eraser = e.target.value));
  $('#a-fps-q').innerHTML = FPS_PRESETS.map((f) => `<option value="${f}">${f} fps</option>`).join('');
  $('#a-fps-q').addEventListener('change', (e) => setFps(+e.target.value));
  $('#a-palette').addEventListener('change', (e) => choosePalette(e.target.value));
  $('#a-swatches').addEventListener('click', (e) => { const c = e.target.dataset.c; if (c) setColor(c); });
  $('#q-swatches').addEventListener('click', (e) => { const c = e.target.dataset.c; if (c) setColor(c); });

  bindRange('#a-size', (v) => setSize(v, 'props'), (v) => v);
  bindRange('#a-opacity', (v) => (A.opacity = v / 100), (v) => v + '%');
  bindRange('#a-smooth', (v) => (A.smooth = v / 100), (v) => v + '%');
  bindRange('#a-tol', (v) => (A.tol = v), (v) => v);
  bindRange('#a-gap', (v) => (A.gap = v), (v) => (v ? v + ' px' : 'off'));
  bindRange('#a-onion-b', (v) => { A.onionBefore = v; render(); }, (v) => v);
  bindRange('#a-onion-a', (v) => { A.onionAfter = v; render(); }, (v) => v);
  bindRange('#a-onion-op', (v) => { A.onionOp = v / 100; render(); }, (v) => v + '%');
  bindRange('#a-fps', (v) => setFps(v, true), (v) => v);
  bindRange('#a-lop', (v) => { if (A.layers[A.layer]) { A.layers[A.layer].opacity = v / 100; render(); refreshThumbs(true); } }, (v) => v + '%');
  bindRange('#a-bg-angle', (v) => { A.bgs.angle = v; bgChanged(); }, (v) => v + '°');
  const chk = (id, fn) => $(id).addEventListener('change', (e) => fn(e.target.checked));
  chk('#a-dyn-psize', (v) => (A.dyn.pSize = v)); chk('#a-dyn-popa', (v) => (A.dyn.pOpa = v)); chk('#a-dyn-sim', (v) => (A.dyn.sim = v));
  chk('#a-dyn-taper', (v) => (A.dyn.taper = v)); chk('#a-dyn-tilt', (v) => (A.dyn.tilt = v));
  $('#a-dyn-speed').addEventListener('change', (e) => (A.dyn.speed = e.target.value));
  chk('#a-penonly', (v) => (A.penOnly = v)); chk('#a-onion-tint', (v) => { A.onionTint = v; render(); });
  chk('#a-loop', (v) => (A.loop = v)); chk('#a-grid', (v) => { A.grid = v; render(); });
  chk('#a-fill-behind', (v) => (A.fillBehind = v));
  $('#a-guide').innerHTML = Object.entries(ZONES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  $('#a-guide').addEventListener('change', (e) => { A.guide = e.target.value; render(); });
  $('#a-fill-mode').addEventListener('change', (e) => (A.fillMode = e.target.value));
  $('#a-fill-sample').addEventListener('change', (e) => (A.fillSample = e.target.value));
  $('#a-fill2').addEventListener('input', (e) => (A.fill2 = e.target.value));
  $('#a-color').addEventListener('input', (e) => setColor(e.target.value));
  $('#q-color').addEventListener('input', (e) => setColor(e.target.value));
  $('#q-size').addEventListener('input', (e) => setSize(+e.target.value, 'quick'));
  // background
  $('#a-bg-type').addEventListener('change', (e) => { A.bgs.type = e.target.value; syncBgControls(); bgChanged(); });
  $('#a-bg').addEventListener('input', (e) => { A.bgs.c1 = e.target.value; bgChanged(); });
  $('#a-bg2').addEventListener('input', (e) => { A.bgs.c2 = e.target.value; bgChanged(); });
  $('#a-bg-kind').addEventListener('change', (e) => { A.bgs.kind = e.target.value; bgChanged(); });
  $('#a-bg-fit').addEventListener('change', (e) => { A.bgs.fit = e.target.value; bgChanged(); });
  chk('#a-bg-pixel', (v) => { A.bgs.pixel = v; bgChanged(); });
  chk('#a-transparent', (v) => { A.transparent = v; markDirty(); });
  $('#a-pixel-look').innerHTML = '<option value="">Off</option>' + PIXEL_PRESETS.filter((p) => p.id !== 'trim').map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('');
  $('#a-pixel-look').addEventListener('change', (e) => { A.pixelLook = e.target.value; markDirty(); render(); });

  $$('#panel-anim [data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('#panel-anim').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) action(b.dataset.a); });
  setupTimeline(); setupLayersPanel(); setupPointer();
  new ResizeObserver(() => { if (!A._fitted || !A._moved) fit(); else applyView(); }).observe(stage);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') spaceDown = false; });
  setInterval(() => { if (A.dirty && A.saved && !A.playing) save(true); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.hidden && A.dirty && A.saved) save(true); });
  refreshPaletteList(); renderSwatches(); setColor(A.color); setBrush('pen');
  newProject({ name: 'Untitled animation', w: 1280, h: 720, fps: 12 });
}

function bindRange(sel, set, fmt) {
  const el = $(sel), v = $(sel + '-v');
  const f = () => { set(+el.value); if (v) v.textContent = fmt(+el.value); };
  el.addEventListener('input', f); f();
}
function setColor(c) {
  A.color = c; $('#a-color').value = c; $('#q-color').value = c;
  if (A.tool === 'eraser' || A.tool === 'picker') setTool('brush');
}
function setSize(v, from) {
  A.size = v;
  if (from !== 'props') { $('#a-size').value = v; $('#a-size-v').textContent = v; }
  if (from !== 'quick') $('#q-size').value = v;
  $('#q-size-v').textContent = v;
}
function setBrush(id) {
  const b = BRUSHES.find((x) => x.id === id) || BRUSHES[0];
  A.brush = b.id; $('#q-brush').value = b.id; $('#a-brush').value = b.id;
  const op = Math.round((b.opacity ?? 1) * 100); $('#a-opacity').value = op; $('#a-opacity-v').textContent = op + '%'; A.opacity = op / 100;
  if (A.tool !== 'brush') setTool('brush');
}
function setFps(v, fromSlider = false) {
  A.fps = clamp(v | 0, 1, 60);
  if (!fromSlider) { $('#a-fps').value = A.fps; $('#a-fps-v').textContent = A.fps; }
  const q = $('#a-fps-q'); if (![...q.options].some((o) => +o.value === A.fps)) q.insertAdjacentHTML('beforeend', `<option value="${A.fps}">${A.fps} fps</option>`);
  q.value = String(A.fps); markDirty(); updateCount();
}
function renderSwatches() {
  const html = A.swatches.map((c) => `<button style="background:${esc(c)}" data-c="${esc(c)}" aria-label="Colour ${esc(c)}" title="${esc(c)}"></button>`).join('');
  $('#a-swatches').innerHTML = html;
  $('#q-swatches').innerHTML = A.swatches.slice(0, 10).map((c) => `<button style="background:${esc(c)}" data-c="${esc(c)}" aria-label="Colour ${esc(c)}"></button>`).join('');
}
export function refreshPaletteList() {
  const all = savedPalettes();
  $('#a-palette').innerHTML = '<option value="__default">Default colours</option>' + all.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('');
  const idx = all.findIndex((p) => p.name === A.paletteName);
  $('#a-palette').value = idx >= 0 ? String(idx) : '__default';
}
function choosePalette(v) {
  if (v === '__default') { A.swatches = DEFAULT_SWATCHES.slice(); A.paletteName = 'Default'; }
  else { const p = savedPalettes()[+v]; if (p) { A.swatches = p.colors.slice(); A.paletteName = p.name; } }
  renderSwatches();
}
/** Called from the Colors tab. */
export function usePalette(colors, name) {
  A.swatches = colors.slice(); A.paletteName = name; refreshPaletteList(); renderSwatches(); setColor(colors[0]);
}

function syncControls() {
  $('#a-fps').value = A.fps; $('#a-fps-v').textContent = A.fps; setFps(A.fps, true); A.dirty = false;
  $('#a-transparent').checked = A.transparent; $('#a-loop').checked = A.loop;
  $('#a-canvas-info').textContent = `Canvas ${A.w} × ${A.h} px (${ratioLabel(A.w, A.h)})`;
  $('#a-onion').setAttribute('aria-pressed', String(A.onion));
  $('#a-pixel-look').value = A.pixelLook || '';
  syncBgControls();
}
function ratioLabel(w, h) { const g = (a, b) => (b ? g(b, a % b) : a); const d = g(w, h); return `${w / d}:${h / d}`; }
function syncBgControls() {
  const b = A.bgs;
  $('#a-bg-type').value = b.type; $('#a-bg').value = b.c1; $('#a-bg2').value = b.c2; $('#a-bg-kind').value = b.kind;
  $('#a-bg-angle').value = b.angle; $('#a-bg-angle-v').textContent = b.angle + '°'; $('#a-bg-fit').value = b.fit; $('#a-bg-pixel').checked = !!b.pixel;
  $$('#anim-props [data-bg]').forEach((el) => (el.hidden = !el.dataset.bg.split(' ').includes(b.type)));
}

function setTool(t) {
  if (A.tool === 'select' && t !== 'select' && t !== 'lasso') commitFloat(true);
  if ((A.tool === 'lasso' || A.tool === 'select') && t !== 'select' && t !== 'lasso') { sel = null; }
  A.tool = t;
  $$('#panel-anim [data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
  stage.style.cursor = t === 'hand' ? 'grab' : t === 'picker' ? 'copy' : t === 'select' || t === 'lasso' ? 'default' : 'crosshair';
  updateSelbar(); render();
}
function markDirty() { A.dirty = true; updateName(); }
function updateName() { $('#anim-name').textContent = A.name + (A.dirty ? ' •' : ''); }

// ---------------------------------------------------------------- background
function bgChanged() { buildBg(); markDirty(); render(); refreshThumbs(true); }
function buildBg() {
  bgC = mkCanvas(); const x = bgC.getContext('2d'), b = A.bgs, W = A.w, H = A.h;
  if (b.type === 'none') return;
  if (b.type === 'color') { x.fillStyle = b.c1; x.fillRect(0, 0, W, H); }
  else if (b.type === 'gradient') {
    let g;
    if (b.kind === 'radial') g = x.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    else { const a = (b.angle - 90) * Math.PI / 180, r = Math.hypot(W, H) / 2; g = x.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); }
    g.addColorStop(0, b.c1); g.addColorStop(1, b.c2); x.fillStyle = g; x.fillRect(0, 0, W, H);
  } else if (b.type === 'image') {
    x.fillStyle = b.c1; x.fillRect(0, 0, W, H);
    if (bgImgEl) {
      const iw = bgImgEl.naturalWidth, ih = bgImgEl.naturalHeight;
      if (b.fit === 'stretch') x.drawImage(bgImgEl, 0, 0, W, H);
      else { const s = b.fit === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih); x.drawImage(bgImgEl, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s); }
    }
  }
  if (b.pixel && b.type !== 'none') {
    const p = PIXEL_PRESETS.find((q) => q.id === (A.pixelLook || 'pico8')) || PIXEL_PRESETS[1];
    const r = pixelate(bgC, { ...p, density: p.density || 160 });
    x.clearRect(0, 0, W, H); x.imageSmoothingEnabled = false; x.drawImage(r.canvas, 0, 0, W, H);
  }
}
function paintBg(ctx, w = A.w, h = A.h) {
  if (ctx === vctx && A.underC) { ctx.drawImage(A.underC, 0, 0, w, h); if (A.bgs.type === 'none') return; ctx.globalAlpha = 0.6; ctx.drawImage(bgC, 0, 0, w, h); ctx.globalAlpha = 1; return; }
  if (A.bgs.type === 'none') {
    // checkerboard in the editor only
    if (ctx === vctx) { const s = 16; for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) { ctx.fillStyle = ((x + y) / s) % 2 ? '#e8e8ee' : '#ffffff'; ctx.fillRect(x, y, s, s); } }
    return;
  }
  ctx.drawImage(bgC, 0, 0, w, h);
}

// ---------------------------------------------------------------- project
function newProject({ name, w, h, fps }) {
  stop(); sel = null; float = null; setSound(null);
  Object.assign(A, { name, w, h, fps, transparent: false, frames: [], cur: 0, undo: [], redo: [], dirty: false, saved: false,
    layers: [{ name: 'Line art', visible: true, opacity: 1 }], layer: 0,
    bgs: { type: 'color', c1: '#ffffff', c2: '#a0c4ff', angle: 135, kind: 'linear', img: null, fit: 'cover', pixel: false } });
  bgImgEl = null;
  view.width = w; view.height = h;
  strokeC = mkCanvas(); sctx = strokeC.getContext('2d');
  tintC = mkCanvas(); tctx = tintC.getContext('2d');
  snapC = mkCanvas(); compC = mkCanvas(); buildBg();
  A.frames.push(newFrame());
  A._fitted = false; fit();
  syncControls(); rebuildTimeline(); rebuildLayers(); render(); updateName(); updateSelbar();
}

/** The project with its sound included. */
async function serializeFull() {
  const p = serialize(), s = A.sound;
  if (s) { s.data ||= await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(f.error); f.readAsDataURL(s.file); }); p.sound = { name: s.name, offset: s.offset, volume: s.volume, data: s.data }; }
  return p;
}
function serialize() {
  return {
    app: 'creative-director', kind: 'anim', version: 3, name: A.name, width: A.w, height: A.h, fps: A.fps,
    transparent: A.transparent, loop: A.loop, layers: A.layers, bgs: A.bgs, pixelLook: A.pixelLook, swatches: A.swatches, paletteName: A.paletteName,
    frames: A.frames.map((f) => ({ hold: f.hold, layers: f.layers.map((c) => c.toDataURL('image/png')) })),
  };
}
async function deserialize(p) {
  if (!p || p.kind !== 'anim' || !Array.isArray(p.frames)) throw new Error('This is not a Creative Director animation file.');
  const w = clamp(p.width | 0, 16, 4096), h = clamp(p.height | 0, 16, 4096);
  newProject({ name: String(p.name || 'Animation').slice(0, 80), w, h, fps: clamp(p.fps | 0 || 12, 1, 60) });
  A.transparent = !!p.transparent; A.loop = p.loop !== false;
  const hexOk = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
  if (p.bgs && typeof p.bgs === 'object') {
    const b = p.bgs;
    A.bgs = { type: ['color', 'gradient', 'image', 'none'].includes(b.type) ? b.type : 'color', c1: hexOk(b.c1, '#ffffff'), c2: hexOk(b.c2, '#a0c4ff'),
      angle: clamp(+b.angle || 0, 0, 360), kind: b.kind === 'radial' ? 'radial' : 'linear', img: typeof b.img === 'string' && b.img.startsWith('data:image/') ? b.img : null,
      fit: ['cover', 'contain', 'stretch'].includes(b.fit) ? b.fit : 'cover', pixel: !!b.pixel };
  } else A.bgs.c1 = hexOk(p.bg, '#ffffff');
  if (A.bgs.img) { try { bgImgEl = await loadImage(A.bgs.img); } catch { bgImgEl = null; } }
  A.pixelLook = PIXEL_PRESETS.some((x) => x.id === p.pixelLook) ? p.pixelLook : '';
  if (Array.isArray(p.swatches)) { A.swatches = p.swatches.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 32); A.paletteName = String(p.paletteName || 'Project'); renderSwatches(); }
  const meta = Array.isArray(p.layers) && p.layers.length ? p.layers.slice(0, 20) : [{ name: 'Layer 1' }];
  A.layers = meta.map((l, i) => ({ name: String(l.name || `Layer ${i + 1}`).slice(0, 40), visible: l.visible !== false, opacity: l.opacity === 0 ? 0 : clamp(+l.opacity || 1, 0, 1) }));
  A.frames = [];
  for (const fr of p.frames.slice(0, 2000)) {
    const f = newFrame();
    f.hold = clamp(fr.hold | 0 || 1, 1, 24);
    const srcs = Array.isArray(fr.layers) ? fr.layers : [fr.png];
    for (let i = 0; i < A.layers.length; i++) {
      const src = srcs[i];
      if (typeof src === 'string' && src.startsWith('data:image/')) f.layers[i].getContext('2d').drawImage(await loadImage(src), 0, 0);
    }
    A.frames.push(f);
  }
  if (!A.frames.length) A.frames.push(newFrame());
  if (p.sound && typeof p.sound.data === 'string' && p.sound.data.startsWith('data:')) {
    try { const b = await (await fetch(p.sound.data)).blob(); await loadSound(new File([b], String(p.sound.name || 'Sound').slice(0, 120), { type: b.type }), +p.sound.offset || 0, Number.isFinite(+p.sound.volume) ? clamp(+p.sound.volume, 0, 1) : 1); }
    catch (e) { toast('The sound in this animation could not be loaded: ' + e.message, 6000); }
  }
  buildBg(); syncControls(); rebuildTimeline(); rebuildLayers(); render(); updateName();
}

async function save(silent = false, forceName = false) {
  commitFloat(true);
  if (!A.saved || forceName) {
    const n = await promptDlg(forceName ? 'Save a copy' : 'Save animation', 'Name', A.name);
    if (!n) return;
    A.name = n;
  }
  try {
    A.name = await saveProject('anim', A.name, await serializeFull());
    A.saved = true; A.dirty = false; updateName();
    if (!silent) toast(`Saved "${A.name}" to ${await storageLocation()}`);
  } catch (e) {
    toast('Could not save: ' + (e.message || e) + (isNative ? '' : '. Try "Export project" to download a copy.'), 6000);
  }
}

async function openDialog() {
  const items = await listProjects('anim');
  const where = await storageLocation();
  const html = `<h2>Open animation</h2><p class="hint">Saved in ${esc(where)}.${isNative ? '' : ' Browser storage can be cleared by your browser; use "Export project" to keep a file copy.'}</p>
    <div class="list">${items.length ? items.map((p) => `<div class="item"><span class="name">${esc(p.name)}</span><small>${timeAgo(p.updated)}</small>
      <button class="btn sm primary" data-open="${esc(p.name)}">Open</button><button class="btn sm" data-del="${esc(p.name)}" aria-label="Delete ${esc(p.name)}">Delete</button></div>`).join('')
      : '<p class="hint">No saved animations yet.</p>'}</div>`;
  const r = await dialog(html, [{ label: 'Close', value: null }], {
    onOpen: (b, finish) => b.addEventListener('click', (e) => {
      const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
      if (o) finish({ open: o.dataset.open });
      if (d) finish({ del: d.dataset.del });
    }),
  });
  if (r.value?.open) {
    if (A.dirty && !(await confirmDlg('Unsaved changes', 'Open another animation and lose unsaved changes?', 'Open'))) return;
    try { await deserialize(await loadProject('anim', r.value.open)); A.saved = true; A.dirty = false; updateName(); toast('Opened ' + A.name); }
    catch (e) { toast('Could not open: ' + e.message, 6000); }
  } else if (r.value?.del) {
    if (await confirmDlg('Delete animation', `Delete "${r.value.del}" permanently? This can't be undone.`, 'Delete')) {
      await deleteProject('anim', r.value.del); toast('Deleted'); openDialog();
    }
  }
}

const SIZES = [
  ['1280x720', '16:9 HD 1280 × 720'], ['1920x1080', '16:9 Full HD 1920 × 1080'], ['3840x2160', '16:9 4K 3840 × 2160'],
  ['1080x1920', '9:16 Reels / TikTok / Shorts 1080 × 1920'], ['720x1280', '9:16 light 720 × 1280'], ['1080x1080', '1:1 Square 1080 × 1080'],
  ['1080x1350', '4:5 Portrait post 1080 × 1350'], ['1440x1080', '4:3 Classic 1440 × 1080'], ['2560x1080', '21:9 Cinematic 2560 × 1080'],
  ['1500x500', '3:1 Banner 1500 × 500'], ['800x600', '4:3 Small 800 × 600'], ['512x512', '1:1 Sticker / emote 512 × 512'], ['320x180', '16:9 Pixel art 320 × 180'],
];
const sizeOptions = () => SIZES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('') + '<option value="custom">Custom…</option>';
function wireSize(b) {
  b.querySelector('#n-size').addEventListener('change', (e) => {
    if (e.target.value === 'custom') return;
    const [w, h] = e.target.value.split('x'); b.querySelector('#n-w').value = w; b.querySelector('#n-h').value = h;
  });
}
async function newDialog() {
  if (A.dirty && !(await confirmDlg('Unsaved changes', 'Start a new animation and lose unsaved changes?', 'New'))) return;
  const r = await dialog(`<h2>New animation</h2>
    <label class="field">Name <input type="text" id="n-name" value="Untitled animation" maxlength="80"></label>
    <label class="field">Size and aspect ratio <select id="n-size">${sizeOptions()}</select></label>
    <div class="grid2"><label class="field">Width <input type="number" id="n-w" value="1280" min="16" max="4096"></label>
    <label class="field">Height <input type="number" id="n-h" value="720" min="16" max="4096"></label></div>
    <label class="field">Frames per second <select id="n-fps">${FPS_PRESETS.map((f) => `<option ${f === 12 ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
    <p class="hint">Tip: 12 fps is classic hand-drawn animation ("on twos" at 24). Big canvases with many frames and layers use a lot of memory on phones.</p>`,
    [{ label: 'Cancel', value: false }, { label: 'Create', value: true, primary: true }], { onOpen: wireSize });
  if (r.value !== true) return;
  const g = (id) => r.el.querySelector(id).value;
  newProject({ name: g('#n-name').trim() || 'Untitled animation', w: clampInt(g('#n-w'), 16, 4096, 1280), h: clampInt(g('#n-h'), 16, 4096, 720), fps: clampInt(g('#n-fps'), 1, 60, 12) });
}
const clampInt = (v, a, b, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? clamp(n, a, b) : d; };

async function resizeDialog() {
  commitFloat(true);
  const r = await dialog(`<h2>Canvas size &amp; aspect ratio</h2>
    <label class="field">Preset <select id="n-size">${sizeOptions()}</select></label>
    <div class="grid2"><label class="field">Width <input type="number" id="n-w" value="${A.w}" min="16" max="4096"></label>
    <label class="field">Height <input type="number" id="n-h" value="${A.h}" min="16" max="4096"></label></div>
    <label class="field">Existing drawings <select id="n-mode">
      <option value="fit">Scale to fit (keep proportions)</option><option value="fill">Scale to fill (crop edges)</option>
      <option value="stretch">Stretch</option><option value="center">Keep size, centre (crop or add space)</option></select></label>
    <p class="hint">This changes every frame and layer and clears the undo history.</p>`,
    [{ label: 'Cancel', value: false }, { label: 'Resize', value: true, primary: true }], { onOpen: (b) => { b.querySelector('#n-size').value = 'custom'; wireSize(b); } });
  if (r.value !== true) return;
  const W = clampInt(r.el.querySelector('#n-w').value, 16, 4096, A.w), H = clampInt(r.el.querySelector('#n-h').value, 16, 4096, A.h), mode = r.el.querySelector('#n-mode').value;
  const ow = A.w, oh = A.h;
  let dx = 0, dy = 0, dw = W, dh = H;
  if (mode === 'fit' || mode === 'fill') { const s = mode === 'fit' ? Math.min(W / ow, H / oh) : Math.max(W / ow, H / oh); dw = ow * s; dh = oh * s; dx = (W - dw) / 2; dy = (H - dh) / 2; }
  else if (mode === 'center') { dw = ow; dh = oh; dx = (W - ow) / 2; dy = (H - oh) / 2; }
  A.w = W; A.h = H;
  for (const f of A.frames) f.layers = f.layers.map((c) => { const n = mkCanvas(W, H); n.getContext('2d').drawImage(c, dx, dy, dw, dh); return n; }), f.thumb = null;
  view.width = W; view.height = H;
  strokeC = mkCanvas(); sctx = strokeC.getContext('2d'); tintC = mkCanvas(); tctx = tintC.getContext('2d'); snapC = mkCanvas(); compC = mkCanvas();
  A.undo = []; A.redo = []; buildBg(); A._fitted = false; fit(); syncControls(); rebuildTimeline(); rebuildLayers(); render(); markDirty();
  toast(`Canvas is now ${W} × ${H}`);
}

// ---------------------------------------------------------------- view / render
function fit() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  A.zoom = Math.min((r.width - 24) / A.w, (r.height - 70) / A.h);
  A.panX = (r.width - A.w * A.zoom) / 2; A.panY = 54 + (r.height - 60 - A.h * A.zoom) / 2;
  A._fitted = true; A._moved = false; applyView();
}
function applyView() {
  wrap.style.transform = `translate(${A.panX}px, ${A.panY}px) scale(${A.zoom})`;
  $('#anim-zoom').textContent = Math.round(A.zoom * 100) + '%';
}
function zoomAt(f, cx, cy) {
  const r = stage.getBoundingClientRect();
  if (cx == null) { cx = r.width / 2; cy = r.height / 2; }
  const nz = clamp(A.zoom * f, 0.05, 16);
  A.panX = cx - (cx - A.panX) * (nz / A.zoom); A.panY = cy - (cy - A.panY) * (nz / A.zoom);
  A.zoom = nz; A._moved = true; applyView();
}

function drawLayers(ctx, f, w = A.w, h = A.h) {
  A.layers.forEach((l, i) => {
    if (!l.visible || !f.layers[i]) return;
    ctx.globalAlpha = l.opacity; ctx.drawImage(f.layers[i], 0, 0, w, h);
  });
  ctx.globalAlpha = 1;
}
function compositeOf(f) { const x = compC.getContext('2d'); x.clearRect(0, 0, A.w, A.h); drawLayers(x, f); return compC; }
function drawOnion(f, color, alpha) {
  const src = compositeOf(f);
  if (A.onionTint) {
    tctx.globalCompositeOperation = 'copy'; tctx.drawImage(src, 0, 0);
    tctx.globalCompositeOperation = 'source-in'; tctx.fillStyle = color; tctx.fillRect(0, 0, A.w, A.h);
    tctx.globalCompositeOperation = 'source-over';
    vctx.globalAlpha = alpha; vctx.drawImage(tintC, 0, 0);
  } else { vctx.globalAlpha = alpha; vctx.drawImage(src, 0, 0); }
  vctx.globalAlpha = 1;
}

function render() {
  if (!vctx || !A.frames.length) return;
  vctx.globalCompositeOperation = 'source-over'; vctx.globalAlpha = 1;
  vctx.clearRect(0, 0, A.w, A.h); paintBg(vctx);
  if (A.onion && !A.playing) {
    for (let k = Math.max(A.onionBefore, A.onionAfter); k >= 1; k--) {
      const a = A.onionOp * Math.pow(0.6, k - 1);
      if (k <= A.onionBefore && A.frames[A.cur - k]) drawOnion(A.frames[A.cur - k], '#e63946', a);
      if (k <= A.onionAfter && A.frames[A.cur + k]) drawOnion(A.frames[A.cur + k], '#1982c4', a);
    }
  }
  const f = curFrame();
  A.layers.forEach((l, i) => {
    if (!l.visible) return;
    vctx.globalAlpha = l.opacity; vctx.drawImage(f.layers[i], 0, 0);
    if (i === A.layer) {
      if (stroke && stroke.kind !== 'erase') {
        vctx.globalAlpha = l.opacity * A.opacity; vctx.globalCompositeOperation = stroke.b?.blend || 'source-over';
        vctx.drawImage(strokeC, 0, 0); vctx.globalCompositeOperation = 'source-over';
      }
      if (float) { vctx.globalAlpha = l.opacity; vctx.drawImage(float.c, float.x, float.y); }
    }
  });
  vctx.globalAlpha = 1;
  if (A.pixelLook && !stroke && !float) {
    const p = PIXEL_PRESETS.find((q) => q.id === A.pixelLook);
    if (p) { const r = pixelate(view, { ...p, density: p.density || 160, trim: false }); vctx.imageSmoothingEnabled = false; vctx.drawImage(r.canvas, 0, 0, A.w, A.h); vctx.imageSmoothingEnabled = true; }
  }
  if (A.grid && !A.playing) drawGrid();
  if (A.guide && A.guide !== 'off' && !A.playing) drawSafeZone(vctx, A.w, A.h, A.guide, Math.max(1.5, 2 / A.zoom));
  if ((A.tool === 'select' || A.tool === 'lasso') && (sel || float)) drawSelOutline();
  if (lasso && lasso.pts.length > 1) {
    vctx.save(); vctx.lineWidth = 1.5 / A.zoom; vctx.setLineDash([6 / A.zoom, 4 / A.zoom]); vctx.strokeStyle = '#000';
    vctx.beginPath(); lasso.pts.forEach((p, i) => (i ? vctx.lineTo(p.x, p.y) : vctx.moveTo(p.x, p.y)));
    if (lasso.fill) { vctx.closePath(); vctx.globalAlpha = 0.35; vctx.fillStyle = A.color; vctx.fill(); vctx.globalAlpha = 1; }
    vctx.stroke(); vctx.restore();
  }
}
function drawSelOutline() {
  vctx.save(); vctx.lineWidth = 1.5 / A.zoom; vctx.setLineDash([6 / A.zoom, 4 / A.zoom]);
  const path = () => {
    vctx.beginPath();
    if (float) { vctx.rect(float.x, float.y, float.c.width, float.c.height); return; }
    if (sel.path) sel.path.forEach((p, i) => (i ? vctx.lineTo(p.x, p.y) : vctx.moveTo(p.x, p.y))), vctx.closePath();
    else vctx.rect(sel.x, sel.y, sel.w, sel.h);
  };
  vctx.strokeStyle = '#000'; path(); vctx.stroke();
  vctx.strokeStyle = '#fff'; vctx.lineDashOffset = 6 / A.zoom; path(); vctx.stroke(); vctx.restore();
}
function drawGrid() {
  vctx.save(); vctx.strokeStyle = 'rgba(80,120,255,.3)'; vctx.lineWidth = 1 / A.zoom;
  for (let i = 1; i < 3; i++) { vctx.beginPath(); vctx.moveTo((A.w * i) / 3, 0); vctx.lineTo((A.w * i) / 3, A.h); vctx.moveTo(0, (A.h * i) / 3); vctx.lineTo(A.w, (A.h * i) / 3); vctx.stroke(); }
  vctx.strokeStyle = 'rgba(255,80,80,.3)'; vctx.strokeRect(A.w * 0.05, A.h * 0.05, A.w * 0.9, A.h * 0.9);
  vctx.restore();
}

// ---------------------------------------------------------------- timeline (carousel)
function rebuildTimeline() {
  const box = $('#a-frames');
  box.innerHTML = '';
  A.frames.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'frame'; b.dataset.i = i; b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === A.cur)); b.setAttribute('aria-label', `Frame ${i + 1}${f.hold > 1 ? ', held ' + f.hold : ''}`);
    if (!f.thumb) f.thumb = mkCanvas(Math.max(40, Math.round(156 * (A.w / A.h))), 156);
    b.appendChild(f.thumb);
    const num = document.createElement('span'); num.className = 'num'; num.textContent = i + 1; b.appendChild(num);
    if (f.hold > 1) { const t = document.createElement('span'); t.className = 'holdtag'; t.textContent = '×' + f.hold; b.appendChild(t); }
    if (A.sound) { const w = document.createElement('canvas'); w.className = 'wav'; w.width = 120; w.height = 26; b.appendChild(w); }
    box.appendChild(b);
    drawThumb(f);
  });
  drawWaves();
  const add = document.createElement('button');
  add.className = 'frame-add'; add.dataset.a = 'appendframe'; add.title = 'Add a frame at the end'; add.setAttribute('aria-label', 'Add a frame at the end'); add.textContent = '+';
  box.appendChild(add);
  updateCount();
}
function updateCount() {
  if (!A.frames.length) return;
  $('#a-hold').textContent = curFrame().hold;
  const total = A.frames.reduce((s, f) => s + f.hold, 0);
  $('#a-frame-count').textContent = `Frame ${A.cur + 1} / ${A.frames.length} · ${(total / A.fps).toFixed(2)} s`;
}
function drawThumb(f) { const t = f.thumb, c = t.getContext('2d'); c.clearRect(0, 0, t.width, t.height); if (A.bgs.type !== 'none') c.drawImage(bgC, 0, 0, t.width, t.height); else { c.fillStyle = '#fff'; c.fillRect(0, 0, t.width, t.height); } drawLayers(c, f, t.width, t.height); }
let thumbPending = false;
function refreshThumbs(all = false) {
  if (thumbPending) return;
  thumbPending = true;
  requestAnimationFrame(() => { thumbPending = false; if (all) A.frames.forEach(drawThumb); else if (curFrame()) drawThumb(curFrame()); refreshLayerThumbs(); });
}
function goTo(i) {
  commitFloat(true); sel = null; updateSelbar();
  A.cur = clamp(i, 0, A.frames.length - 1);
  $$('#a-frames .frame').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.i === A.cur)));
  const el = $(`#a-frames .frame[data-i="${A.cur}"]`);
  el && el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  updateCount(); refreshUnder(); render(); refreshLayerThumbs(); scrub();
}
function setupTimeline() {
  const box = $('#a-frames');
  let pd = null;
  box.addEventListener('pointerdown', (e) => {
    const f = e.target.closest('.frame'); if (!f) return;
    pd = { i: +f.dataset.i, x: e.clientX, y: e.clientY, id: e.pointerId, dragging: false, el: f, type: e.pointerType, timer: 0 };
    if (e.pointerType === 'touch') pd.timer = setTimeout(() => { if (pd) { startDrag(); navigator.vibrate && navigator.vibrate(15); } }, 380);
  });
  const startDrag = () => { pd.dragging = true; pd.el.classList.add('dragging'); try { box.setPointerCapture(pd.id); } catch { /* ignore */ } box.style.touchAction = 'none'; };
  box.addEventListener('pointermove', (e) => {
    if (!pd || e.pointerId !== pd.id) return;
    const dx = e.clientX - pd.x;
    if (!pd.dragging) {
      if (pd.type === 'touch') { if (Math.abs(dx) > 8 || Math.abs(e.clientY - pd.y) > 8) { clearTimeout(pd.timer); pd = null; } return; }
      if (Math.abs(dx) > 8) startDrag(); else return;
    }
    e.preventDefault();
    $$('#a-frames .frame').forEach((b) => b.classList.remove('drop-before', 'drop-after'));
    const t = dropTarget(e.clientX); if (t) t.el.classList.add(t.after ? 'drop-after' : 'drop-before');
    const r = box.getBoundingClientRect();
    if (e.clientX < r.left + 40) box.scrollLeft -= 12; else if (e.clientX > r.right - 40) box.scrollLeft += 12;
  });
  const end = (e) => {
    if (!pd || e.pointerId !== pd.id) return;
    clearTimeout(pd.timer);
    const p = pd; pd = null; box.style.touchAction = '';
    $$('#a-frames .frame').forEach((b) => b.classList.remove('drop-before', 'drop-after', 'dragging'));
    if (!p.dragging) { if (e.type === 'pointerup') { stop(); goTo(p.i); } return; }
    const t = dropTarget(e.clientX); if (!t) return;
    let to = +t.el.dataset.i + (t.after ? 1 : 0);
    if (to > p.i) to--;
    if (to === p.i) return;
    frameOp(() => { const [m] = A.frames.splice(p.i, 1); A.frames.splice(to, 0, m); A.cur = to; });
  };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  box.addEventListener('contextmenu', (e) => { if (e.target.closest('.frame')) e.preventDefault(); });
}
function dropTarget(x) {
  const els = $$('#a-frames .frame');
  for (const el of els) { const r = el.getBoundingClientRect(); if (x < r.right) return { el, after: x > r.left + r.width / 2 }; }
  return els.length ? { el: els[els.length - 1], after: true } : null;
}

// ---------------------------------------------------------------- layers panel
function setupLayersPanel() {
  const box = $('#a-layers');
  box.addEventListener('click', (e) => {
    const row = e.target.closest('.layer'); if (!row) return;
    const i = +row.dataset.i;
    if (e.target.closest('.eye')) { A.layers[i].visible = !A.layers[i].visible; markDirty(); rebuildLayers(); render(); refreshThumbs(true); return; }
    if (i !== A.layer) { commitFloat(true); sel = null; A.layer = i; rebuildLayers(); render(); }
  });
  box.addEventListener('change', (e) => {
    const inp = e.target.closest('.lname'); if (!inp) return;
    const i = +inp.closest('.layer').dataset.i; A.layers[i].name = inp.value.slice(0, 40) || `Layer ${i + 1}`; markDirty();
  });
}
function rebuildLayers() {
  const box = $('#a-layers'); box.innerHTML = '';
  for (let i = A.layers.length - 1; i >= 0; i--) {
    const l = A.layers[i];
    const row = document.createElement('div');
    row.className = 'layer'; row.dataset.i = i; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(i === A.layer));
    const eye = document.createElement('button'); eye.className = 'eye'; eye.textContent = '👁'; eye.setAttribute('aria-pressed', String(l.visible));
    eye.setAttribute('aria-label', (l.visible ? 'Hide ' : 'Show ') + l.name);
    const th = mkCanvas(88, Math.max(20, Math.round(88 * A.h / A.w)));
    const name = document.createElement('input'); name.className = 'lname'; name.value = l.name; name.setAttribute('aria-label', 'Layer name');
    row.append(eye, th, name); box.appendChild(row);
  }
  $('#a-lop').value = Math.round((A.layers[A.layer]?.opacity ?? 1) * 100); $('#a-lop-v').textContent = $('#a-lop').value + '%';
  $('#q-layer').textContent = A.layers[A.layer]?.name || '';
  refreshLayerThumbs();
}
function refreshLayerThumbs() {
  $$('#a-layers .layer').forEach((row) => {
    const c = row.querySelector('canvas'), i = +row.dataset.i, x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    if (curFrame() && curFrame().layers[i]) x.drawImage(curFrame().layers[i], 0, 0, c.width, c.height);
  });
}

// ---------------------------------------------------------------- undo
function pushUndo(entry) { A.undo.push(entry); if (A.undo.length > MAX_UNDO) A.undo.shift(); A.redo = []; markDirty(); updateUndoButtons(); }
function updateUndoButtons() { $$('[data-a="undo"]').forEach((b) => (b.disabled = !A.undo.length && !float)); $$('[data-a="redo"]').forEach((b) => (b.disabled = !A.redo.length)); }
function structSnapshot() { return { type: 'struct', frames: A.frames.map((f) => ({ f, hold: f.hold, layers: f.layers.slice() })), meta: A.layers.map((l) => ({ ...l })), cur: A.cur, layer: A.layer }; }
function applyEntry(e, to) {
  if (e.type === 'px') {
    const ctx = e.c.getContext('2d');
    const now = ctx.getImageData(e.x, e.y, e.w, e.h);
    ctx.putImageData(e.data, e.x, e.y);
    to.push({ ...e, data: now });
    const fi = A.frames.indexOf(e.frame); if (fi >= 0) A.cur = fi;
    const li = e.frame.layers.indexOf(e.c); if (li >= 0) A.layer = li;
  } else {
    const now = structSnapshot();
    A.frames = e.frames.map((x) => { x.f.hold = x.hold; x.f.layers = x.layers; return x.f; });
    A.layers = e.meta; A.cur = Math.min(e.cur, A.frames.length - 1); A.layer = Math.min(e.layer, A.layers.length - 1);
    to.push(now);
  }
  sel = null; float = null; updateSelbar();
  rebuildTimeline(); rebuildLayers(); render(); markDirty(); updateUndoButtons();
}
function undo() { if (float) { cancelFloat(); return; } const e = A.undo.pop(); if (e) applyEntry(e, A.redo); else toast('Nothing to undo'); }
function redo() { const e = A.redo.pop(); if (e) applyEntry(e, A.undo); else toast('Nothing to redo'); }
function frameOp(fn) { commitFloat(true); const s = structSnapshot(); fn(); pushUndo(s); sel = null; updateSelbar(); rebuildTimeline(); rebuildLayers(); render(); }
function snapLayer(c = curCanvas()) { const x = snapC.getContext('2d'); x.clearRect(0, 0, A.w, A.h); x.drawImage(c, 0, 0); }
function commitFull(c = curCanvas()) { pushUndo({ type: 'px', frame: curFrame(), c, x: 0, y: 0, w: A.w, h: A.h, data: snapC.getContext('2d').getImageData(0, 0, A.w, A.h) }); }

// ---------------------------------------------------------------- selection
let sel = null;   // {x,y,w,h, path?}
let float = null; // {c, x, y, lifted, layer, frame}
let lasso = null; // {pts, fill, id}
function updateSelbar() {
  const show = A.tool === 'select' || A.tool === 'lasso';
  $('#selbar').hidden = !show;
  if (!show) return;
  const has = !!(sel || float);
  ['selcopy', 'selcut', 'selfliph', 'selflipv', 'seldelete', 'selfill'].forEach((a) => ($(`#selbar [data-a="${a}"]`).disabled = !has));
  $('#selbar [data-a="selpaste"]').disabled = !(A.clip && A.clip.kind === 'region');
}
const normRect = (r) => {
  const x = Math.round(Math.max(0, Math.min(r.x, r.x + r.w))), y = Math.round(Math.max(0, Math.min(r.y, r.y + r.h)));
  const x2 = Math.round(Math.min(A.w, Math.max(r.x, r.x + r.w))), y2 = Math.round(Math.min(A.h, Math.max(r.y, r.y + r.h)));
  return { x, y, w: x2 - x, h: y2 - y };
};
function selClip(ctx, ox = 0, oy = 0) {
  ctx.beginPath();
  if (sel.path) { sel.path.forEach((p, i) => (i ? ctx.lineTo(p.x - ox, p.y - oy) : ctx.moveTo(p.x - ox, p.y - oy))); ctx.closePath(); }
  else { const r = normRect(sel); ctx.rect(r.x - ox, r.y - oy, r.w, r.h); }
  ctx.clip();
}
const inSel = (p) => {
  if (!sel) return false;
  if (sel.path) { const x = vctx; x.save(); x.beginPath(); sel.path.forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y))); x.closePath(); const r = x.isPointInPath(p.x * (view.width / A.w), p.y); x.restore(); return r; }
  const r = normRect(sel); return p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h;
};
function liftSelection() {
  if (float || !sel) return;
  const r = normRect(sel); if (r.w < 1 || r.h < 1) return;
  snapLayer();
  const c = mkCanvas(r.w, r.h), cx = c.getContext('2d');
  cx.save(); selClip(cx, r.x, r.y); cx.drawImage(curCanvas(), -r.x, -r.y); cx.restore();
  const lc = curCanvas().getContext('2d'); lc.save(); selClip(lc); lc.clearRect(r.x, r.y, r.w, r.h); lc.restore();
  float = { c, x: r.x, y: r.y, lifted: true, layer: A.layer, frame: curFrame() };
  sel = null;
}
function commitFloat(clearSel = false) {
  if (!float) return;
  const f = float; float = null;
  const c = f.frame.layers[f.layer];
  if (!f.lifted) snapLayer(c);
  c.getContext('2d').drawImage(f.c, f.x, f.y);
  pushUndo({ type: 'px', frame: f.frame, c, x: 0, y: 0, w: A.w, h: A.h, data: snapC.getContext('2d').getImageData(0, 0, A.w, A.h) });
  sel = clearSel ? null : { x: f.x, y: f.y, w: f.c.width, h: f.c.height };
  refreshThumbs(); updateSelbar(); render();
}
function cancelFloat() {
  if (!float) return;
  if (float.lifted) { const c = float.frame.layers[float.layer]; const x = c.getContext('2d'); x.clearRect(0, 0, A.w, A.h); x.drawImage(snapC, 0, 0); }
  float = null; sel = null; updateSelbar(); render(); updateUndoButtons();
}
function selectionCanvas() {
  if (float) return float.c;
  if (!sel) return null;
  const r = normRect(sel); if (r.w < 1 || r.h < 1) return null;
  const c = mkCanvas(r.w, r.h), x = c.getContext('2d'); x.save(); selClip(x, r.x, r.y); x.drawImage(curCanvas(), -r.x, -r.y); x.restore(); c._x = r.x; c._y = r.y;
  return c;
}
function flipFloat(h) {
  if (!float) liftSelection(); if (!float) return;
  const n = mkCanvas(float.c.width, float.c.height), x = n.getContext('2d');
  x.translate(h ? n.width : 0, h ? 0 : n.height); x.scale(h ? -1 : 1, h ? 1 : -1); x.drawImage(float.c, 0, 0);
  float.c = n; render();
}

// ---------------------------------------------------------------- drawing input
let stroke = null, spaceDown = false;
const touches = new Map();
let pinch = null, panDrag = null, selDrag = null;

function toCanvas(e) { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) * (A.w / r.width), y: (e.clientY - r.top) * (A.h / r.height) }; }
function layerHidden() { const l = A.layers[A.layer]; if (!l.visible) { toast(`"${l.name}" is hidden. Show it to draw on it.`); return true; } return false; }

function setupPointer() {
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
    else { A.panX -= e.deltaX; A.panY -= e.deltaY; applyView(); }
  }, { passive: false });
}

function onDown(e) {
  if (e.target.closest('.quickbar, .selbar, .zoombar')) return;
  if (A.playing) stop();
  try { stage.setPointerCapture(e.pointerId); } catch { /* synthetic or finished pointer */ }
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { cancelStroke(); selDrag = null; lasso = null; startPinch(); return; }
    if (A.penOnly) { panDrag = { x: e.clientX, y: e.clientY, px: A.panX, py: A.panY }; return; }
  }
  if (A.tool === 'hand' || spaceDown || e.button === 1) { panDrag = { x: e.clientX, y: e.clientY, px: A.panX, py: A.panY }; stage.style.cursor = 'grabbing'; return; }
  if (e.button === 2) return;
  const p = toCanvas(e);
  if (A.tool === 'picker') { pick(p); return; }
  if (A.tool === 'select' || A.tool === 'lasso') {
    if (float && p.x >= float.x && p.y >= float.y && p.x <= float.x + float.c.width && p.y <= float.y + float.c.height) { selDrag = { mode: 'move', last: p, id: e.pointerId }; return; }
    if (sel && inSel(p)) { liftSelection(); selDrag = { mode: 'move', last: p, id: e.pointerId }; render(); return; }
    commitFloat(true); sel = null;
    if (A.tool === 'lasso') { lasso = { pts: [p], fill: false, id: e.pointerId }; }
    else { sel = { x: p.x, y: p.y, w: 0, h: 0 }; selDrag = { mode: 'new', start: p, id: e.pointerId }; }
    updateSelbar(); render(); return;
  }
  if (layerHidden()) return;
  if (A.tool === 'fill') { floodFill(curCanvas(), p); return; }
  if (A.tool === 'lassofill') { lasso = { pts: [p], fill: true, id: e.pointerId }; render(); return; }
  snapLayer();
  const kind = A.tool === 'eraser' ? 'erase' : ['line', 'rect', 'ellipse'].includes(A.tool) ? 'shape' : 'paint';
  const b = kind === 'erase' ? ERASERS[A.eraser] : BRUSHES.find((x) => x.id === A.brush);
  const realPressure = e.pointerType === 'pen' || (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1);
  stroke = { kind, b, tip: getStamp(b, kind === 'erase' ? '#000000' : A.color), start: p, last: p, sm: { ...p }, c: curCanvas(), frame: curFrame(),
    bbox: { x0: p.x, y0: p.y, x1: p.x, y1: p.y }, pid: e.pointerId, carry: 0, len: 0, speed: 0, t: e.timeStamp, real: realPressure, lastPr: pressureOf(e, 0), lastSize: A.size };
  sctx.clearRect(0, 0, A.w, A.h);
  if (kind !== 'shape') place(p, stroke.lastPr, e);
  render();
}

function onMove(e) {
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) { updatePinch(); return; }
  }
  if (panDrag) { A.panX = panDrag.px + e.clientX - panDrag.x; A.panY = panDrag.py + e.clientY - panDrag.y; A._moved = true; applyView(); return; }
  if (lasso && e.pointerId === lasso.id) { const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; for (const ev of evs.length ? evs : [e]) lasso.pts.push(toCanvas(ev)); render(); return; }
  if (selDrag && e.pointerId === selDrag.id) {
    const p = toCanvas(e);
    if (selDrag.mode === 'new') { sel.w = p.x - selDrag.start.x; sel.h = p.y - selDrag.start.y; }
    else if (float) { const dx = Math.round(p.x - selDrag.last.x), dy = Math.round(p.y - selDrag.last.y); float.x += dx; float.y += dy; selDrag.last = { x: selDrag.last.x + dx, y: selDrag.last.y + dy }; }
    render(); return;
  }
  if (!stroke || e.pointerId !== stroke.pid) return;
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of (evs.length ? evs : [e])) {
    const p = toCanvas(ev);
    grow(p, stroke.lastSize);
    if (stroke.kind === 'shape') { drawShape(stroke.start, p, ev.shiftKey); stroke.last = p; continue; }
    const k = 1 - A.smooth * 0.85;
    stroke.sm.x += (p.x - stroke.sm.x) * k; stroke.sm.y += (p.y - stroke.sm.y) * k;
    strokeTo({ ...stroke.sm }, ev);
  }
  render();
}

function onUp(e) {
  if (e.pointerType === 'touch') { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; }
  if (panDrag) { panDrag = null; setTool(A.tool); return; }
  if (lasso && e.pointerId === lasso.id) { finishLasso(); return; }
  if (selDrag && e.pointerId === selDrag.id) {
    if (selDrag.mode === 'new') { const r = normRect(sel); sel = r.w > 2 && r.h > 2 ? r : null; }
    selDrag = null; updateSelbar(); render(); return;
  }
  if (!stroke || e.pointerId !== stroke.pid) return;
  const s = stroke; stroke = null;
  if (s.kind !== 'erase') {
    const ctx = s.c.getContext('2d');
    ctx.globalAlpha = A.opacity; ctx.globalCompositeOperation = s.b?.blend && s.kind === 'paint' ? s.b.blend : 'source-over';
    ctx.drawImage(strokeC, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, A.w, A.h);
  }
  commitPx(s);
  render(); refreshThumbs();
}

function finishLasso() {
  const l = lasso; lasso = null;
  if (l.pts.length < 3) { render(); return; }
  const xs = l.pts.map((p) => p.x), ys = l.pts.map((p) => p.y);
  const bb = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  if (!l.fill) { sel = { ...normRect(bb), path: l.pts }; updateSelbar(); render(); return; }
  snapLayer();
  sctx.clearRect(0, 0, A.w, A.h);
  sctx.beginPath(); l.pts.forEach((p, i) => (i ? sctx.lineTo(p.x, p.y) : sctx.moveTo(p.x, p.y))); sctx.closePath();
  sctx.fillStyle = fillStyleFor(sctx, bb); sctx.fill();
  const ctx = curCanvas().getContext('2d');
  ctx.globalAlpha = A.opacity; ctx.globalCompositeOperation = A.fillBehind ? 'destination-over' : 'source-over';
  ctx.drawImage(strokeC, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  sctx.clearRect(0, 0, A.w, A.h);
  commitFull(); render(); refreshThumbs();
}
function fillStyleFor(ctx, bb) {
  if (A.fillMode === 'solid') return A.color;
  const g = A.fillMode === 'radial'
    ? ctx.createRadialGradient(bb.x + bb.w / 2, bb.y + bb.h / 2, 0, bb.x + bb.w / 2, bb.y + bb.h / 2, Math.max(bb.w, bb.h) / 2 || 1)
    : ctx.createLinearGradient(bb.x, bb.y, bb.x, bb.y + bb.h || bb.y + 1);
  g.addColorStop(0, A.color); g.addColorStop(1, A.fill2); return g;
}

function cancelStroke() {
  if (!stroke) return;
  if (stroke.kind === 'erase') { const c = stroke.c.getContext('2d'); c.clearRect(0, 0, A.w, A.h); c.drawImage(snapC, 0, 0); }
  sctx.clearRect(0, 0, A.w, A.h); stroke = null; render();
}
function commitPx(s) {
  const bb = s.bbox, pad = A.size * 3 + 4;
  const x = Math.max(0, Math.floor(bb.x0 - pad)), y = Math.max(0, Math.floor(bb.y0 - pad));
  const w = Math.min(A.w, Math.ceil(bb.x1 + pad)) - x, h = Math.min(A.h, Math.ceil(bb.y1 + pad)) - y;
  if (w <= 0 || h <= 0) return;
  pushUndo({ type: 'px', frame: s.frame, c: s.c, x, y, w, h, data: snapC.getContext('2d').getImageData(x, y, w, h) });
}
function grow(p, r) { const b = stroke.bbox; b.x0 = Math.min(b.x0, p.x - r); b.y0 = Math.min(b.y0, p.y - r); b.x1 = Math.max(b.x1, p.x + r); b.y1 = Math.max(b.y1, p.y + r); }

// ---------------------------------------------------------------- brush engine (pressure, speed, tilt, taper)
function pressureOf(e, speed) {
  if (stroke ? stroke.real : (e.pointerType === 'pen')) return e.pressure > 0 ? e.pressure : 0.5;
  if (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1) return e.pressure;
  if (A.dyn.sim) return clamp(1.1 - speed * 0.35, 0.3, 1); // slow = heavier, like a real pen
  return 1;
}
function tiltOf(e) {
  if (!e) return 0;
  if (typeof e.altitudeAngle === 'number' && e.pointerType === 'pen') return clamp(1 - e.altitudeAngle / (Math.PI / 2), 0, 1);
  if (e.tiltX || e.tiltY) return clamp(Math.max(Math.abs(e.tiltX || 0), Math.abs(e.tiltY || 0)) / 90, 0, 1);
  return 0;
}
function dynamics(pr, e) {
  const b = stroke.b, base = A.size * (b.sizeMul || 1);
  let size = base, alpha = b.flow;
  if (A.dyn.pSize && b.pSize) size *= 1 - (1 - pr) * b.pSize * (1 - (b.minSize ?? 0.2));
  if (A.dyn.pOpa && b.pOpa) alpha *= 1 - (1 - pr) * b.pOpa * 0.85;
  const f = clamp(stroke.speed / 3, 0, 1);
  if (A.dyn.speed === 'thin') size *= 1 - 0.5 * f; else if (A.dyn.speed === 'bold') size *= 1 + 0.7 * f;
  if (A.dyn.taper) { const L = base * 3; if (stroke.len < L) size *= 0.3 + 0.7 * (stroke.len / L); }
  if (A.dyn.tilt && b.tilt) { const k = tiltOf(e); size *= 1 + 2.2 * k; alpha *= 1 - 0.55 * k; }
  return { size: Math.max(0.5, size), alpha };
}
function place(p, pr, e) {
  const { size, alpha } = dynamics(pr, e);
  stroke.lastSize = size;
  const ctx = stroke.kind === 'erase' ? stroke.c.getContext('2d') : sctx;
  if (stroke.kind === 'erase') ctx.globalCompositeOperation = 'destination-out';
  stamp(ctx, stroke.b, stroke.tip, p.x, p.y, size, alpha);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}
function strokeTo(p, e) {
  const s = stroke, a = s.last, d = Math.hypot(p.x - a.x, p.y - a.y);
  const dt = Math.max(1, e.timeStamp - s.t); s.t = e.timeStamp;
  s.speed = s.speed * 0.7 + ((d * A.zoom) / dt) * 0.3;
  const pr = pressureOf(e, s.speed);
  if (d < 0.01) return;
  let travelled = 0;
  while (true) {
    const spacing = Math.max(0.4, s.b.spacing * s.lastSize);
    const need = spacing - s.carry;
    if (travelled + need > d) { s.carry += d - travelled; break; }
    travelled += need; s.carry = 0;
    const t = travelled / d;
    s.len += need;
    place({ x: a.x + (p.x - a.x) * t, y: a.y + (p.y - a.y) * t }, s.lastPr + (pr - s.lastPr) * t, e);
  }
  s.lastPr = pr; s.last = p;
}
function drawShape(a, b, constrain) {
  sctx.clearRect(0, 0, A.w, A.h);
  sctx.strokeStyle = A.color; sctx.lineWidth = A.size; sctx.lineCap = 'round'; sctx.lineJoin = 'round';
  let w = b.x - a.x, h = b.y - a.y;
  if (constrain && A.tool !== 'line') { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
  sctx.beginPath();
  if (A.tool === 'line') {
    if (constrain) { const ang = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4); const L = Math.hypot(w, h); w = Math.cos(ang) * L; h = Math.sin(ang) * L; }
    sctx.moveTo(a.x, a.y); sctx.lineTo(a.x + w, a.y + h);
  } else if (A.tool === 'rect') sctx.rect(a.x, a.y, w, h);
  else sctx.ellipse(a.x + w / 2, a.y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
  sctx.stroke();
  grow({ x: a.x + w, y: a.y + h }, A.size);
}
function pick(p) {
  const was = A.onion; A.onion = false; render(); A.onion = was;
  const d = vctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
  const hex = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  setColor(hex); toast('Picked ' + hex); setTool('brush');
}

// ---------------------------------------------------------------- flood fill with border detection & gap closing
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function floodFill(canvas, p) {
  const x0 = Math.floor(p.x), y0 = Math.floor(p.y), W = A.w, H = A.h;
  if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  const before = new Uint8ClampedArray(d);
  // borders come from this layer, or from everything visible (line art on another layer)
  const src = A.fillSample === 'all' ? compositeOf(curFrame()).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data : d;
  const i0 = (y0 * W + x0) * 4, t = [src[i0], src[i0 + 1], src[i0 + 2], src[i0 + 3]], tol = A.tol;
  const open = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { const o = i * 4; open[i] = Math.abs(src[o] - t[0]) <= tol && Math.abs(src[o + 1] - t[1]) <= tol && Math.abs(src[o + 2] - t[2]) <= tol && Math.abs(src[o + 3] - t[3]) <= tol ? 1 : 0; }
  // gap closing: thicken the borders so small gaps in sketchy lines don't leak
  const g = A.gap;
  let passable = open;
  if (g > 0) {
    passable = open.slice();
    const tmp = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { let run = 0; for (let x = 0; x < W; x++) { run = open[y * W + x] ? run + 1 : 0; tmp[y * W + x] = run; } }
    // horizontal + vertical erosion of the open area by g pixels
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!open[i]) continue;
      let ok = true;
      for (let k = 1; k <= g && ok; k++) { if ((x - k >= 0 && !open[i - k]) || (x + k < W && !open[i + k]) || (y - k >= 0 && !open[i - k * W]) || (y + k < H && !open[i + k * W])) ok = false; }
      passable[i] = ok ? 1 : 0;
    }
    if (!passable[y0 * W + x0]) passable = open;
  }
  const mask = new Uint8Array(W * H);
  const stack = [y0 * W + x0];
  let x1 = W, y1 = H, x2 = 0, y2 = 0;
  while (stack.length) {
    const i = stack.pop(); if (mask[i] || !passable[i]) continue;
    mask[i] = 1; const x = i % W, y = (i / W) | 0;
    if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y;
    if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1); if (y > 0) stack.push(i - W); if (y < H - 1) stack.push(i + W);
  }
  // grow back into the open area (undo the gap erosion) and one pixel under anti-aliased edges
  const grow1 = (m, allow) => {
    const out = m.slice();
    for (let y = Math.max(0, y1 - 1); y <= Math.min(H - 1, y2 + 1); y++) for (let x = Math.max(0, x1 - 1); x <= Math.min(W - 1, x2 + 1); x++) {
      const i = y * W + x; if (m[i] || !allow(i)) continue;
      if ((x > 0 && m[i - 1]) || (x < W - 1 && m[i + 1]) || (y > 0 && m[i - W]) || (y < H - 1 && m[i + W])) { out[i] = 2; if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
    }
    return out;
  };
  let m = mask;
  for (let k = 0; k < g; k++) m = grow1(m, (i) => open[i]);
  const edge = grow1(m, () => true);
  if (x2 < x1) return;
  const [r1, g1, b1] = hexToRgb(A.color), [r2, g2, b2] = hexToRgb(A.fill2), fa = A.opacity;
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rad = Math.max(1, Math.hypot(x2 - x1, y2 - y1) / 2);
  const colorAt = (x, y) => {
    if (A.fillMode === 'solid') return [r1, g1, b1];
    const tt = A.fillMode === 'radial' ? clamp(Math.hypot(x - cx, y - cy) / rad, 0, 1) : clamp((y - y1) / Math.max(1, y2 - y1), 0, 1);
    return [r1 + (r2 - r1) * tt, g1 + (g2 - g1) * tt, b1 + (b2 - b1) * tt];
  };
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) {
    const i = y * W + x, o = i * 4;
    if (!edge[i]) continue;
    const [r, gg, b] = colorAt(x, y);
    const under = A.fillBehind || edge[i] === 2 && !m[i] || (A.fillSample === 'all' && d[o + 3] > 0 && !open[i]);
    const ea = d[o + 3] / 255;
    if (!under && m[i]) { // replace (with fill opacity over what was there)
      const outA = fa + ea * (1 - fa);
      d[o] = (r * fa + d[o] * ea * (1 - fa)) / outA; d[o + 1] = (gg * fa + d[o + 1] * ea * (1 - fa)) / outA; d[o + 2] = (b * fa + d[o + 2] * ea * (1 - fa)) / outA; d[o + 3] = outA * 255;
    } else { // paint underneath existing pixels (behind line art)
      const outA = ea + fa * (1 - ea); if (outA <= 0) continue;
      d[o] = (d[o] * ea + r * fa * (1 - ea)) / outA; d[o + 1] = (d[o + 1] * ea + gg * fa * (1 - ea)) / outA; d[o + 2] = (d[o + 2] * ea + b * fa * (1 - ea)) / outA; d[o + 3] = outA * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const bx = Math.max(0, x1 - 2), by = Math.max(0, y1 - 2), bw = Math.min(W, x2 + 3) - bx, bh = Math.min(H, y2 + 3) - by;
  const sub = new ImageData(bw, bh);
  for (let r = 0; r < bh; r++) sub.data.set(before.subarray(((by + r) * W + bx) * 4, ((by + r) * W + bx + bw) * 4), r * bw * 4);
  pushUndo({ type: 'px', frame: curFrame(), c: canvas, x: bx, y: by, w: bw, h: bh, data: sub });
  render(); refreshThumbs();
}

function startPinch() {
  const [a, b] = [...touches.values()]; const r = stage.getBoundingClientRect();
  pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top, z: A.zoom, px: A.panX, py: A.panY };
}
function updatePinch() {
  const [a, b] = [...touches.values()]; const r = stage.getBoundingClientRect();
  const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
  const nz = clamp(pinch.z * d / pinch.d, 0.05, 16);
  A.panX = cx - (pinch.cx - pinch.px) * (nz / pinch.z); A.panY = cy - (pinch.cy - pinch.py) * (nz / pinch.z);
  A.zoom = nz; A._moved = true; applyView();
}

// ---------------------------------------------------------------- playback
let playT = 0, playAcc = 0, raf = 0;
function play() {
  if (A.playing) return stop();
  commitFloat(true);
  A.playing = true; $('#a-play').textContent = '⏸'; $('#a-play').setAttribute('aria-label', 'Pause');
  playT = performance.now(); playAcc = 0;
  const tick = (t) => {
    if (!A.playing) return;
    playAcc += t - playT; playT = t;
    const dur = (curFrame().hold * 1000) / A.fps;
    if (playAcc >= dur) {
      playAcc -= dur;
      if (A.cur + 1 >= A.frames.length) { if (!A.loop) { stop(); return; } A.cur = 0; startSound(); } else A.cur++;
      if (A.sound && !A.sound.el.paused && Math.abs(A.sound.el.currentTime - A.sound.offset - timeOf(A.cur)) > 0.15) startSound();
      refreshUnder();
      $$('#a-frames .frame').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.i === A.cur)));
      updateCount(); render();
    }
    raf = requestAnimationFrame(tick);
  };
  render(); startSound(); raf = requestAnimationFrame(tick);
}
function stop() {
  if (!A.playing) return;
  A.playing = false; if (A.sound) A.sound.el.pause(); cancelAnimationFrame(raf);
  $('#a-play').textContent = '▶'; $('#a-play').setAttribute('aria-label', 'Play');
  goTo(A.cur);
}

// ---------------------------------------------------------------- export
/** Renders frames for export, optionally in a pixel-art style that shares one palette across the whole video. */
function makeRenderer(scale, transparent, pixelId, grade = null) {
  const R0 = makeRenderer0(scale, transparent, pixelId);
  if (!grade || isNeutral(grade)) return R0;
  return { W: R0.W, H: R0.H, frame(f) { const c = R0.frame(f), g = applyGrade(c, grade, R0.W, R0.H, Math.random() * 100); const o = mkCanvas(R0.W, R0.H); o.getContext('2d').drawImage(g, 0, 0); return o; } };
}
function makeRenderer0(scale, transparent, pixelId) {
  const W = Math.max(2, Math.round(A.w * scale)), H = Math.max(2, Math.round(A.h * scale));
  const full = (f, tr) => { const c = mkCanvas(), x = c.getContext('2d'); if (!tr) paintBg(x); drawLayers(x, f); return c; };
  let px = null;
  if (pixelId) {
    const p = PIXEL_PRESETS.find((q) => q.id === pixelId);
    const o = { ...p, density: p.density || 160, trim: false };
    o.sharedPalette = buildPalette(A.frames.map((f) => full(f, transparent)), o);
    px = o;
  }
  return {
    W, H,
    frame(f) {
      const c = full(f, transparent);
      if (px) return upscale(pixelate(c, px).canvas, W, H);
      if (W === A.w && H === A.h) return c;
      const o = mkCanvas(W, H), x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, W, H); return o;
    },
  };
}
const QUALITY = { low: 2_000_000, medium: 5_000_000, high: 10_000_000, max: 20_000_000 };

async function exportDialog() {
  stop(); commitFloat(true);
  const canVideo = typeof MediaRecorder !== 'undefined' && !!view.captureStream;
  const r = await dialog(`<h2>Export</h2>
    <label class="field">What to export <select id="x-fmt">
      ${canVideo ? '<option value="video">Video (MP4 or WebM)</option>' : ''}
      <option value="gif">Animated GIF</option>
      <option value="frames">Frames (images or vectors, ZIP)</option>
      <option value="svganim">Animated SVG (vector, one file for websites)</option>
      <option value="embed">Website embed code (HTML + JS player, ZIP)</option>
      <option value="css">Sprite sheet + CSS animation (ZIP)</option>
      <option value="sheet">Sprite sheet grid (PNG)</option>
      <option value="png">This frame only (PNG)</option>
      ${canVideo ? '<option value="social">Bundle for socials (videos + covers, ZIP)</option>' : ''}</select></label>
    <div data-x="social" hidden>
      ${platformChecklist(['tiktok', 'reels', 'yt'])}
      <label class="field">Fit to other shapes <select id="x-reframe"><option value="blur">Fit with blurred background (recommended)</option><option value="fill">Crop to fill</option><option value="fit">Letterbox</option></select></label>
    </div>
    <label class="field">Colour look <select id="x-look">${lookOptions()}</select></label>
    <label class="field" data-x="dpi">Image DPI <select id="x-dpi">${DPI.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
    <div class="grid2">
      <label class="field">Size <select id="x-scale"><option value="2">200%</option><option value="1.5">150%</option><option value="1" selected>100% (${A.w} × ${A.h})</option><option value="0.75">75%</option><option value="0.5">50%</option><option value="0.25">25%</option></select></label>
      <label class="field">Pixel-art style (all frames) <select id="x-pixel"><option value="">None</option>${PIXEL_PRESETS.filter((p) => p.id !== 'trim').map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</select></label>
    </div>
    <div class="grid2" data-x="video">
      <label class="field">Video quality <select id="x-q"><option value="low">Low (small file)</option><option value="medium">Medium</option><option value="high" selected>High</option><option value="max">Maximum</option></select></label>
      <label class="field">Video format <select id="x-vf"><option value="mp4">MP4 (best for editors, if supported)</option><option value="webm">WebM</option></select></label>
    </div>
    <div class="grid2" data-x="frames">
      <label class="field">Frame format <select id="x-ff"><option value="png">PNG (picture, transparency)</option><option value="jpg">JPG (small)</option><option value="webp">WebP (small, transparency)</option><option value="svg">SVG (vectorized)</option></select></label>
      <label class="field">Repeat held frames <select id="x-hold"><option value="1">Yes (one file per beat)</option><option value="0">No (one file per drawing)</option></select></label>
    </div>
    <div class="grid2" data-x="vector">
      <label class="field">Vector colours <select id="x-vc"><option>4</option><option>8</option><option selected>12</option><option>16</option><option>24</option><option>32</option></select></label>
      <label class="field">Vector detail <select id="x-vd"><option value="0.25">Low (smallest)</option><option value="0.5" selected>Medium</option><option value="0.75">High</option><option value="1">Maximum</option></select></label>
    </div>
    <label class="row"><input type="checkbox" id="x-tr" ${A.transparent ? 'checked' : ''}> Transparent background (GIF, PNG, WebP, SVG, web exports)</label>
    <p class="hint">Animation speed: ${A.fps} fps (change it in the timeline). ⚠ If your animation flashes quickly, add a photosensitivity warning when you share it.</p>`,
    [{ label: 'Cancel', value: false }, { label: 'Export', value: true, primary: true }], {
      onOpen: (b) => {
        const upd = () => {
          const f = b.querySelector('#x-fmt').value, ff = b.querySelector('#x-ff').value;
          b.querySelector('[data-x="video"]').hidden = f !== 'video' && f !== 'social';
          b.querySelector('[data-x="social"]').hidden = f !== 'social';
          b.querySelector('[data-x="dpi"]').hidden = !['png', 'sheet', 'frames', 'social', 'css'].includes(f);
          b.querySelector('[data-x="frames"]').hidden = f !== 'frames';
          b.querySelector('[data-x="vector"]').hidden = !(f === 'svganim' || (f === 'frames' && ff === 'svg'));
        };
        b.querySelector('#x-fmt').addEventListener('change', upd); b.querySelector('#x-ff').addEventListener('change', upd); upd();
      },
    });
  if (r.value !== true) return;
  const g = (s) => r.el.querySelector(s).value;
  const o = { fmt: g('#x-fmt'), scale: +g('#x-scale'), pixel: g('#x-pixel'), q: g('#x-q'), vf: g('#x-vf'), ff: g('#x-ff'), hold: g('#x-hold') === '1',
    vc: +g('#x-vc'), vd: +g('#x-vd'), tr: r.el.querySelector('#x-tr').checked, dpi: +g('#x-dpi'), reframe: g('#x-reframe'),
    plats: [...r.el.querySelectorAll('input[name="plat"]:checked')].map((i) => i.value) };
  const lookId = g('#x-look'), grade = lookId === 'none' ? null : applyPreset(newGrade(), lookId);
  const base = A.name.replace(/[^\w\- ]+/g, '').trim() || 'animation';
  try {
    toast('Preparing…', 4000);
    const R = makeRenderer(o.scale, o.tr && o.fmt !== 'video' && o.fmt !== 'social' && !grade, o.pixel, grade);
    if (o.fmt === 'social') await exportSocial(base, R, o);
    else if (o.fmt === 'png') toast(await exportFile(`${base}_frame${A.cur + 1}_${o.dpi}dpi.png`, new Blob([pngWithDpi(await blobToBytes(await canvasToBlob(R.frame(curFrame()))), o.dpi)], { type: 'image/png' }), 'image/png'));
    else if (o.fmt === 'video') await exportVideo(base, R, o);
    else if (o.fmt === 'gif') await exportGif(base, R, o.tr);
    else if (o.fmt === 'frames') await exportFrames(base, R, o);
    else if (o.fmt === 'svganim') await exportSvgAnim(base, R, o);
    else if (o.fmt === 'embed') await exportEmbed(base, R, o);
    else if (o.fmt === 'css') await exportCss(base, R, o);
    else if (o.fmt === 'sheet') await exportSheet(base, R);
    else toast(await exportFile(`${base}_frame${A.cur + 1}.png`, await canvasToBlob(R.frame(curFrame())), 'image/png'));
  } catch (e) { toast('Export failed: ' + (e.message || e), 7000); }
}
const tick = () => new Promise((r) => setTimeout(r));

/** One real-time playback records a video for every chosen platform, plus a cover image each. */
async function exportSocial(base, R, o) {
  if (!o.plats.length) throw new Error('Tick at least one platform.');
  const targets = o.plats.map((id) => PLATFORMS.find((p) => p.id === id)), files = [];
  const fast = await fastVideo(targets.map((t) => ({ w: t.w, h: t.h, fps: t.fps, bps: t.mbps * 1e6 * QUALITY_MULT[o.q], paint: (x, f) => reframe(x, f, t.w, t.h, o.reframe, A.bgs.c1) })), R, o.vf);
  if (fast?.cancelled) return toast('Export cancelled.');
  if (fast) {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i], c = mkCanvas(t.w, t.h); reframe(c.getContext('2d'), R.frame(curFrame()), t.w, t.h, o.reframe, A.bgs.c1);
      files.push({ name: `${t.id}/${t.id}-cover-${t.w}x${t.h}.png`, data: pngWithDpi(await blobToBytes(await canvasToBlob(c)), o.dpi) }, { name: `${t.id}/${base}-${t.id}-${t.w}x${t.h}.${fast.ext}`, data: await blobToBytes(fast.blobs[i]) });
    }
    files.push({ name: 'README.md', data: specsReadme(o.plats, `Animation: ${A.w}×${A.h} at ${A.fps} fps. Cover images: ${o.dpi} DPI PNG. Reframing: ${o.reframe}.\n`) });
    return toast(await exportFile(`${base}_social_bundle.zip`, makeZip(files), 'application/zip'));
  }
  const mime = mimeFor(o.vf); if (!mime) throw new Error('This device cannot record video.');
  const frames = A.frames.map((f) => R.frame(f));
  const recs = targets.map((t) => {
    const c = mkCanvas(t.w, t.h), x = c.getContext('2d'), stream = c.captureStream(t.fps);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(t.mbps * 1e6 * QUALITY_MULT[o.q]) }), chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    return { t, c, x, rec, chunks, done: new Promise((res) => (rec.onstop = res)) };
  });
  for (const Rr of recs) { reframe(Rr.x, frames[A.cur], Rr.t.w, Rr.t.h, o.reframe, A.bgs.c1); files.push({ name: `${Rr.t.id}/${Rr.t.id}-cover-${Rr.t.w}x${Rr.t.h}.png`, data: pngWithDpi(await blobToBytes(await canvasToBlob(Rr.c)), o.dpi) }); }
  const show = (fc) => recs.forEach((Rr) => reframe(Rr.x, fc, Rr.t.w, Rr.t.h, o.reframe, A.bgs.c1));
  show(frames[0]); recs.forEach((Rr) => Rr.rec.start(250));
  const total = A.frames.reduce((s, f) => s + f.hold, 0) / A.fps;
  toast(`Recording ${recs.length} versions (${total.toFixed(1)} s)… keep this screen open`, total * 1000 + 3000);
  for (let i = 0; i < frames.length; i++) { show(frames[i]); await new Promise((r) => setTimeout(r, (A.frames[i].hold * 1000) / A.fps)); }
  await new Promise((r) => setTimeout(r, 1000 / A.fps));
  recs.forEach((Rr) => Rr.rec.stop()); await Promise.all(recs.map((Rr) => Rr.done));
  const type = mime.split(';')[0], ext = type === 'video/mp4' ? 'mp4' : 'webm';
  for (const Rr of recs) files.push({ name: `${Rr.t.id}/${base}-${Rr.t.id}-${Rr.t.w}x${Rr.t.h}.${ext}`, data: await blobToBytes(new Blob(Rr.chunks, { type })) });
  files.push({ name: 'README.md', data: specsReadme(o.plats, `Animation: ${A.w}×${A.h} at ${A.fps} fps. Cover images: ${o.dpi} DPI PNG. Reframing: ${o.reframe}.\n`) });
  toast(await exportFile(`${base}_social_bundle.zip`, makeZip(files), 'application/zip'));
}

async function exportGif(base, R, tr) {
  toast('Making GIF…', 10000);
  const gif = GIFEncoder();
  for (let i = 0; i < A.frames.length; i++) {
    const f = A.frames[i], c = R.frame(f);
    const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const opts = { delay: Math.round((f.hold * 1000) / A.fps), repeat: A.loop ? 0 : -1 };
    if (tr) {
      const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true, clearAlpha: true });
      const index = applyPalette(data, palette, 'rgba4444'), ti = palette.findIndex((p) => p[3] === 0);
      gif.writeFrame(index, width, height, { ...opts, palette, transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: 2 });
    } else { const palette = quantize(data, 256); gif.writeFrame(applyPalette(data, palette), width, height, { ...opts, palette }); }
    if (i % 5 === 4) await tick();
  }
  gif.finish();
  toast(await exportFile(base + '.gif', new Blob([gif.bytes()], { type: 'image/gif' }), 'image/gif'));
}

/** Draws every frame exactly and adds the sound. Returns null when this device can't, so the recorder takes over. */
async function fastVideo(targets, R, pref, quiet = false) {
  const at = []; A.frames.forEach((f, i) => { for (let k = 0; k < f.hold; k++) at.push(i); });
  const duration = at.length / A.fps, pb = quiet ? { update: () => true, close() {} } : progressBox('Exporting your animation'), cache = new Map();
  try {
    const s = A.sound, audio = s ? await mixdown([{ blob: s.file, start: 0, len: Math.min(duration, s.dur - s.offset), map: (t) => s.offset + t, keepPitch: true, gain: () => s.volume }], null, duration) : null;
    return await fastEncode({ targets, pref, audio, duration, onProgress: (p) => pb.update(p), frame: (t) => {
      const i = at[Math.min(at.length - 1, Math.floor(t * A.fps + 1e-6))]; if (!cache.has(i)) { if (cache.size > 2) cache.clear(); cache.set(i, R.frame(A.frames[i])); } return cache.get(i);
    } });
  } catch (e) { console.warn('Fast export:', e); return null; } finally { pb.close(); }
}
async function exportVideo(base, R, o) {
  const fast = await fastVideo([{ w: Math.round(R.W / 2) * 2, h: Math.round(R.H / 2) * 2, fps: Math.max(A.fps, 24), bps: QUALITY[o.q] * Math.max(0.5, (R.W * R.H) / 2073600),
    paint: (x, f) => { x.fillStyle = '#000'; x.fillRect(0, 0, x.canvas.width, x.canvas.height); x.drawImage(f, 0, 0, x.canvas.width, x.canvas.height); } }], R, o.vf);
  if (fast?.cancelled) return toast('Export cancelled.');
  if (fast) return toast(await exportFile(`${base}.${fast.ext}`, fast.blobs[0], fast.type));
  if (A.sound) toast('This device can only record the picture. Use the Video tab to add the sound.', 6000);
  const mp4 = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/mp4'], webm = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = (o.vf === 'mp4' ? [...mp4, ...webm] : [...webm, ...mp4]).find((t) => MediaRecorder.isTypeSupported(t));
  if (!mime) throw new Error('This device cannot record video. Try GIF or PNG frames.');
  if (o.vf === 'mp4' && !mime.startsWith('video/mp4')) toast('MP4 recording is not supported here, so the video will be WebM.', 4000);
  const c = mkCanvas(Math.round(R.W / 2) * 2, Math.round(R.H / 2) * 2), x = c.getContext('2d');
  const stream = c.captureStream(Math.max(A.fps, 24));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: QUALITY[o.q] * Math.max(0.5, (c.width * c.height) / (1920 * 1080)) });
  const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  const frames = A.frames.map((f) => R.frame(f));
  const draw = (fc) => { x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.drawImage(fc, 0, 0, c.width, c.height); };
  draw(frames[0]); rec.start();
  const total = A.frames.reduce((s, f) => s + f.hold, 0) / A.fps;
  toast(`Recording video (${total.toFixed(1)} s)… keep this screen open`, total * 1000 + 3000);
  for (let i = 0; i < frames.length; i++) { draw(frames[i]); await new Promise((r) => setTimeout(r, (A.frames[i].hold * 1000) / A.fps)); }
  await new Promise((r) => setTimeout(r, 1000 / A.fps));
  rec.stop(); await done;
  const type = mime.split(';')[0];
  toast(await exportFile(`${base}.${type === 'video/mp4' ? 'mp4' : 'webm'}`, new Blob(chunks, { type }), type));
}

function svgDoc(inner, W, H) { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${A.w} ${A.h}" width="${W}" height="${H}">${inner}</svg>`; }
async function exportFrames(base, R, o) {
  const files = []; let n = 0;
  for (let i = 0; i < A.frames.length; i++) {
    const f = A.frames[i], c = R.frame(f);
    let data, ext = o.ff;
    if (o.ff === 'svg') { const full = mkCanvas(); full.getContext('2d').drawImage(c, 0, 0, A.w, A.h); data = svgDoc(vectorizeCanvas(full, { colors: o.vc, detail: o.vd }), R.W, R.H); }
    else if (o.ff === 'jpg') { const j = mkCanvas(c.width, c.height), x = j.getContext('2d'); x.fillStyle = A.bgs.c1 || '#fff'; x.fillRect(0, 0, j.width, j.height); x.drawImage(c, 0, 0); data = await blobToBytes(await canvasToBlob(j, 'image/jpeg', 0.92)); }
    else { data = await blobToBytes(await canvasToBlob(c, o.ff === 'webp' ? 'image/webp' : 'image/png', 0.92)); if (o.ff === 'png') data = pngWithDpi(data, o.dpi); }
    for (let k = 0; k < (o.hold ? f.hold : 1); k++) files.push({ name: `${base}_${String(++n).padStart(4, '0')}.${ext}`, data });
    if (i % 3 === 2) { toast(`Frame ${i + 1} / ${A.frames.length}…`, 2000); await tick(); }
  }
  files.push({ name: 'README.txt', data: `${n} frames at ${A.fps} fps${o.hold ? ' (held frames are repeated, so every file is one beat)' : ' (one file per drawing; see timing.json)'}.\nImport as an image sequence in your video editor and set the frame rate to ${A.fps}.\n` });
  files.push({ name: 'timing.json', data: JSON.stringify({ fps: A.fps, frames: A.frames.map((f, i) => ({ index: i + 1, hold: f.hold, ms: Math.round((f.hold * 1000) / A.fps) })) }, null, 1) });
  toast(await exportFile(`${base}_frames_${o.ff}.zip`, makeZip(files), 'application/zip'));
}

async function exportSvgAnim(base, R, o) {
  const total = A.frames.reduce((s, f) => s + f.hold, 0), dur = total / A.fps;
  let t = 0, css = '', groups = '';
  for (let i = 0; i < A.frames.length; i++) {
    const f = A.frames[i], s = (t / total) * 100, e = ((t + f.hold) / total) * 100; t += f.hold;
    const full = mkCanvas(); full.getContext('2d').drawImage(R.frame(f), 0, 0, A.w, A.h);
    groups += `<g class="f${i}">${vectorizeCanvas(full, { colors: o.vc, detail: o.vd })}</g>`;
    css += `.f${i}{animation:k${i} ${dur.toFixed(3)}s step-end ${A.loop ? 'infinite' : '1 forwards'}}@keyframes k${i}{0%{opacity:${i === 0 ? 1 : 0}}${s.toFixed(3)}%{opacity:1}${e.toFixed(3)}%{opacity:${i === A.frames.length - 1 && !A.loop ? 1 : 0}}100%{opacity:${i === A.frames.length - 1 && !A.loop ? 1 : 0}}}`;
    if (i % 3 === 2) { toast(`Vectorizing ${i + 1} / ${A.frames.length}…`, 2000); await tick(); }
  }
  const svg = svgDoc(`<style>${css}</style>${groups}`, R.W, R.H);
  toast(await exportFile(`${base}.svg`, new Blob([svg], { type: 'image/svg+xml' }), 'image/svg+xml'));
}

const PLAYER_JS = `/* Creative Director animation player. Usage: <canvas data-cd-anim="frames.json"></canvas> <script src="player.js"></script> */
(function(){function play(c){var src=c.getAttribute('data-cd-anim'),base=src.replace(/[^/]*$/,'');fetch(src).then(function(r){return r.json()}).then(function(m){
var imgs=m.frames.map(function(f){var i=new Image();i.src=base+f.file;return i}),x=c.getContext('2d'),i=0,last=0,acc=0;c.width=m.width;c.height=m.height;
var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
function step(t){if(!last)last=t;acc+=t-last;last=t;var d=m.frames[i].ms;if(acc>=d){acc-=d;i++;if(i>=imgs.length){if(!m.loop){i=imgs.length-1;draw();return}i=0}}draw();if(!reduce)requestAnimationFrame(step)}
function draw(){var im=imgs[i];if(im.complete){x.clearRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height)}}
imgs[0].onload=draw;requestAnimationFrame(step)})}document.querySelectorAll('canvas[data-cd-anim]').forEach(play)})();
`;
async function exportEmbed(base, R, o) {
  const files = [], frames = [];
  for (let i = 0; i < A.frames.length; i++) {
    const name = `frame_${String(i + 1).padStart(4, '0')}.webp`;
    files.push({ name: `${base}/${name}`, data: await blobToBytes(await canvasToBlob(R.frame(A.frames[i]), 'image/webp', 0.9)) });
    frames.push({ file: name, ms: Math.round((A.frames[i].hold * 1000) / A.fps) });
    if (i % 4 === 3) await tick();
  }
  files.push({ name: `${base}/frames.json`, data: JSON.stringify({ width: R.W, height: R.H, fps: A.fps, loop: A.loop, frames }) });
  files.push({ name: `${base}/player.js`, data: PLAYER_JS });
  files.push({ name: `${base}/embed.html`, data: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(A.name)}</title>
<style>canvas{max-width:100%;height:auto;display:block}</style></head><body>
<!-- Copy the next two lines into your page, and keep this folder next to it -->
<canvas data-cd-anim="frames.json" role="img" aria-label="${esc(A.name)}"></canvas>
<script src="player.js"></script>
</body></html>
` });
  files.push({ name: `${base}/README.txt`, data: `Put this folder on your website and copy the <canvas> and <script> lines from embed.html into your page.\nThe animation respects visitors' "reduce motion" setting.\nTo edit it later, also keep your .cdanim project file (Export project) and open it in Creative Director.\n` });
  toast(await exportFile(`${base}_web_embed.zip`, makeZip(files), 'application/zip'));
}

async function exportCss(base, R, o) {
  const seq = []; A.frames.forEach((f) => { for (let k = 0; k < f.hold; k++) seq.push(f); });
  let fw = R.W, fh = R.H;
  if (fw * seq.length > 16384) { const s = 16384 / (fw * seq.length); fw = Math.floor(fw * s); fh = Math.floor(fh * s); toast(`Frames scaled to ${fw} × ${fh} to fit one strip`, 4000); }
  const c = mkCanvas(fw * seq.length, fh), x = c.getContext('2d');
  const cache = new Map();
  seq.forEach((f, i) => { if (!cache.has(f)) cache.set(f, R.frame(f)); x.drawImage(cache.get(f), i * fw, 0, fw, fh); });
  const dur = (seq.length / A.fps).toFixed(3), cls = base.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'anim';
  const cssText = `.${cls} {\n  width: ${fw}px;\n  height: ${fh}px;\n  background: url("${cls}-sheet.png") 0 0 / ${seq.length * 100}% 100% no-repeat;\n  animation: ${cls}-play ${dur}s steps(${seq.length - 1}) ${A.loop ? 'infinite' : '1 forwards'};\n}\n@keyframes ${cls}-play { to { background-position: 100% 0; } }\n@media (prefers-reduced-motion: reduce) { .${cls} { animation: none; } }\n`;
  const files = [
    { name: `${cls}-sheet.png`, data: await blobToBytes(await canvasToBlob(c)) },
    { name: `${cls}.css`, data: cssText },
    { name: 'demo.html', data: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="${cls}.css"><title>${esc(A.name)}</title></head><body><div class="${cls}" role="img" aria-label="${esc(A.name)}"></div></body></html>\n` },
  ];
  toast(await exportFile(`${base}_css_sprite.zip`, makeZip(files), 'application/zip'));
}

async function exportSheet(base, R) {
  const n = A.frames.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  if (R.W * cols > 16384 || R.H * rows > 16384) throw new Error('Sprite sheet would be too large. Choose a smaller size.');
  const c = mkCanvas(R.W * cols, R.H * rows), x = c.getContext('2d');
  A.frames.forEach((f, i) => x.drawImage(R.frame(f), (i % cols) * R.W, Math.floor(i / cols) * R.H));
  toast(await exportFile(`${base}_sheet_${cols}x${rows}.png`, await canvasToBlob(c), 'image/png'));
}

// ---------------------------------------------------------------- clipboard
function copyFrame() { const f = curFrame(); A.clip = { kind: 'frame', layers: f.layers.map(cloneCanvas), hold: f.hold }; updateSelbar(); toast(`Frame ${A.cur + 1} copied`); }
function pasteFrame() {
  if (!A.clip || A.clip.kind !== 'frame') return toast('Copy a frame first');
  const clip = A.clip;
  frameOp(() => { const n = newFrame(); n.hold = clip.hold; n.layers = A.layers.map((_, i) => (clip.layers[i] ? cloneCanvas(clip.layers[i]) : mkCanvas())); A.frames.splice(A.cur + 1, 0, n); A.cur++; });
  toast('Frame pasted');
}
function copySelection(cut = false) {
  const c = selectionCanvas(); if (!c) return;
  A.clip = { kind: 'region', canvas: cloneCanvas(c), x: float ? float.x : c._x, y: float ? float.y : c._y };
  if (cut) { if (!float) liftSelection(); float = null; commitFull(); sel = null; refreshThumbs(); }
  updateSelbar(); render(); toast(cut ? 'Cut' : 'Copied');
}
function pasteRegion() {
  if (!A.clip || A.clip.kind !== 'region') return toast('Select and copy part of a drawing first');
  if (A.tool !== 'select' && A.tool !== 'lasso') setTool('select');
  commitFloat(true); snapLayer();
  float = { c: cloneCanvas(A.clip.canvas), x: A.clip.x, y: A.clip.y, lifted: true, layer: A.layer, frame: curFrame() };
  updateSelbar(); render(); toast('Pasted. Drag to place it, then tap Done.');
}

/** From the Pixel Art tab: use an image as the background or as a new frame. */
export async function receiveImage(canvas) {
  const r = await dialog('<h2>Use this image in your animation</h2><p>Add it as the background of every frame, or as a drawing on a new frame?</p>',
    [{ label: 'Cancel', value: null }, { label: 'New frame', value: 'frame' }, { label: 'Background', value: 'bg', primary: true }]);
  if (!r.value) return false;
  if (r.value === 'bg') {
    A.bgs.type = 'image'; A.bgs.img = canvas.toDataURL('image/png'); bgImgEl = await loadImage(A.bgs.img); syncBgControls(); bgChanged();
  } else {
    frameOp(() => {
      const n = newFrame(), s = Math.min(A.w / canvas.width, A.h / canvas.height), x = n.layers[A.layer].getContext('2d');
      x.imageSmoothingEnabled = false; x.drawImage(canvas, (A.w - canvas.width * s) / 2, (A.h - canvas.height * s) / 2, canvas.width * s, canvas.height * s);
      A.frames.splice(A.cur + 1, 0, n); A.cur++;
    });
  }
  return true;
}

// ---------------------------------------------------------------- actions
async function action(a) {
  const f = curFrame();
  if (A.session && ['new', 'open', 'save', 'saveas', 'import'].includes(a)) return toast('You\'re drawing on a video. Press Done (or Cancel) at the top first.', 5000);
  if (a === 'sound') return soundDialog();
  if (a === 'between') return betweenDialog();
  switch (a) {
    case 'new': return newDialog();
    case 'open': return openDialog();
    case 'save': return save(false);
    case 'saveas': return save(false, true);
    case 'resize': return resizeDialog();
    case 'exportproj': {
      commitFloat(true);
      return toast(await exportFile(A.name + '.cdanim', new Blob([JSON.stringify(await serializeFull())], { type: 'application/json' }), 'application/json'));
    }
    case 'import': {
      const file = await pickFile('.cdanim,.dsanim,application/json');
      if (!file) return;
      if (A.dirty && !(await confirmDlg('Unsaved changes', 'Open this file and lose unsaved changes?', 'Open'))) return;
      try { await deserialize(JSON.parse(await file.text())); A.saved = false; A.dirty = true; updateName(); toast('Imported ' + file.name); }
      catch (e) { toast('Could not import: ' + e.message, 6000); }
      return;
    }
    case 'importframes': {
      const files = (await pickFiles('image/*')).filter((x) => x.type.startsWith('image/')).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
      if (!files.length) return;
      const imgs = [];
      for (const fl of files) { try { const u = URL.createObjectURL(fl); imgs.push(await loadImage(u)); URL.revokeObjectURL(u); } catch { /* skip */ } }
      frameOp(() => {
        imgs.forEach((img) => {
          const n = newFrame(), s = Math.min(A.w / img.width, A.h / img.height), x = n.layers[A.layer].getContext('2d');
          x.drawImage(img, (A.w - img.width * s) / 2, (A.h - img.height * s) / 2, img.width * s, img.height * s);
          A.frames.splice(A.cur + 1, 0, n); A.cur++;
        });
      });
      return toast(`Added ${imgs.length} frames`);
    }
    case 'importimg': {
      const file = await pickFile('image/*');
      if (!file || layerHidden()) return;
      try {
        const url = URL.createObjectURL(file); const img = await loadImage(url); URL.revokeObjectURL(url);
        const s = Math.min(A.w / img.width, A.h / img.height, 1);
        const c = mkCanvas(Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s)));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        setTool('select'); snapLayer();
        float = { c, x: Math.round((A.w - c.width) / 2), y: Math.round((A.h - c.height) / 2), lifted: true, layer: A.layer, frame: f };
        updateSelbar(); render(); toast('Drag the image into place, then tap Done.');
      } catch { toast('Could not read that image.'); }
      return;
    }
    case 'bgimage': {
      const file = await pickFile('image/*'); if (!file) return;
      try {
        const url = URL.createObjectURL(file); const img = await loadImage(url); URL.revokeObjectURL(url);
        const s = Math.min(1, 2048 / Math.max(img.width, img.height)), c = mkCanvas(Math.round(img.width * s), Math.round(img.height * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        A.bgs.img = c.toDataURL('image/jpeg', 0.9); bgImgEl = await loadImage(A.bgs.img); A.bgs.type = 'image'; syncBgControls(); bgChanged();
      } catch { toast('Could not read that image.'); }
      return;
    }
    case 'clearframe': snapLayer(); curCanvas().getContext('2d').clearRect(0, 0, A.w, A.h); commitFull(); render(); refreshThumbs(); return;
    case 'fliph': return frameOp(() => { f.layers = f.layers.map((c) => { const n = mkCanvas(), x = n.getContext('2d'); x.translate(A.w, 0); x.scale(-1, 1); x.drawImage(c, 0, 0); return n; }); });
    case 'reverse': return frameOp(() => { A.frames.reverse(); A.cur = A.frames.length - 1 - A.cur; });
    case 'export': return exportDialog();
    case 'undo': return undo();
    case 'redo': return redo();
    case 'props': return $('#anim-props').classList.toggle('open');
    case 'zoomin': return zoomAt(1.25);
    case 'zoomout': return zoomAt(0.8);
    case 'zoomfit': return fit();
    case 'play': return play();
    case 'first': stop(); return goTo(0);
    case 'prev': stop(); return goTo((A.cur - 1 + A.frames.length) % A.frames.length);
    case 'next': stop(); return goTo((A.cur + 1) % A.frames.length);
    case 'onion': A.onion = !A.onion; $('#a-onion').setAttribute('aria-pressed', String(A.onion)); return render();
    case 'addframe': stop(); return frameOp(() => { A.frames.splice(A.cur + 1, 0, newFrame()); A.cur++; });
    case 'appendframe': stop(); frameOp(() => { A.frames.push(newFrame()); A.cur = A.frames.length - 1; }); return goTo(A.cur);
    case 'dupframe': stop(); frameOp(() => { const n = newFrame(); n.hold = f.hold; n.layers = f.layers.map(cloneCanvas); A.frames.splice(A.cur + 1, 0, n); A.cur++; }); return toast(`Frame duplicated (${A.cur + 1})`);
    case 'copyframe': return copyFrame();
    case 'pasteframe': stop(); return pasteFrame();
    case 'delframe':
      stop();
      if (A.frames.length === 1) return frameOp(() => { f.layers = A.layers.map(() => mkCanvas()); });
      return frameOp(() => { A.frames.splice(A.cur, 1); A.cur = Math.min(A.cur, A.frames.length - 1); });
    case 'holdup': if (f.hold < 24) frameOp(() => f.hold++); return;
    case 'holddown': if (f.hold > 1) frameOp(() => f.hold--); return;
    case 'layeradd':
      if (A.layers.length >= 20) return toast('Up to 20 layers');
      return frameOp(() => { const at = A.layer + 1; A.layers.splice(at, 0, { name: A.layers.length === 1 ? 'Colour' : `Layer ${A.layers.length + 1}`, visible: true, opacity: 1 }); A.frames.forEach((fr) => { fr.layers = fr.layers.slice(); fr.layers.splice(at, 0, mkCanvas()); }); A.layer = at; });
    case 'layerdel':
      if (A.layers.length === 1) return toast('An animation needs at least one layer');
      if (!(await confirmDlg('Delete layer', `Delete "${A.layers[A.layer].name}" from every frame? You can undo this.`, 'Delete'))) return;
      return frameOp(() => { A.layers.splice(A.layer, 1); A.frames.forEach((fr) => { fr.layers = fr.layers.slice(); fr.layers.splice(A.layer, 1); }); A.layer = Math.max(0, A.layer - 1); });
    case 'layerup': case 'layerdown': {
      const to = A.layer + (a === 'layerup' ? 1 : -1);
      if (to < 0 || to >= A.layers.length) return;
      return frameOp(() => { const sw = (arr) => { [arr[A.layer], arr[to]] = [arr[to], arr[A.layer]]; }; A.layers = A.layers.slice(); sw(A.layers); A.frames.forEach((fr) => { fr.layers = fr.layers.slice(); sw(fr.layers); }); A.layer = to; });
    }
    case 'selcopy': return copySelection(false);
    case 'selcut': return copySelection(true);
    case 'selpaste': return pasteRegion();
    case 'selfliph': return flipFloat(true);
    case 'selflipv': return flipFloat(false);
    case 'selfill': {
      if (float) commitFloat(false);
      if (!sel) return;
      snapLayer(); const x = curCanvas().getContext('2d'), rr = normRect(sel);
      x.save(); selClip(x); x.globalAlpha = A.opacity; x.globalCompositeOperation = A.fillBehind ? 'destination-over' : 'source-over'; x.fillStyle = fillStyleFor(x, rr); x.fillRect(rr.x, rr.y, rr.w, rr.h); x.restore();
      commitFull(); render(); refreshThumbs(); return;
    }
    case 'seldelete':
      if (float) { float = null; commitFull(); sel = null; }
      else if (sel) { snapLayer(); const x = curCanvas().getContext('2d'), rr = normRect(sel); x.save(); selClip(x); x.clearRect(rr.x, rr.y, rr.w, rr.h); x.restore(); commitFull(); sel = null; }
      updateSelbar(); render(); refreshThumbs(); return;
    case 'seldone': commitFloat(true); sel = null; updateSelbar(); return render();
  }
}

function onKey(e) {
  if ($('#panel-anim').hidden || $('#dlg').open) return;
  if (e.target.matches('input, select, textarea')) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
  if (mod && k === 'y') { e.preventDefault(); return redo(); }
  if (mod && k === 's') { e.preventDefault(); return save(false); }
  if (mod && k === 'd') { e.preventDefault(); return action('dupframe'); }
  if (mod && k === 'c') { e.preventDefault(); return sel || float ? copySelection(false) : copyFrame(); }
  if (mod && k === 'x') { e.preventDefault(); if (sel || float) copySelection(true); return; }
  if (mod && k === 'v') { e.preventDefault(); return A.clip && A.clip.kind === 'region' ? pasteRegion() : action('pasteframe'); }
  if (mod && k === 'a') { e.preventDefault(); setTool('select'); sel = { x: 0, y: 0, w: A.w, h: A.h }; updateSelbar(); return render(); }
  if (mod || e.altKey) return;
  if (e.code === 'Space') { spaceDown = true; e.preventDefault(); return; }
  if (e.key === 'Escape') { if (float) cancelFloat(); sel = null; lasso = null; updateSelbar(); return render(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return sel || float ? action('seldelete') : action('delframe'); }
  const tools = { b: 'brush', e: 'eraser', f: 'fill', g: 'lassofill', s: 'select', a: 'lasso', l: 'line', r: 'rect', o: 'ellipse', i: 'picker', h: 'hand' };
  if (tools[k]) return setTool(tools[k]);
  if (k === 'p') return setBrush('pencil');
  if (e.key === 'ArrowLeft') { e.preventDefault(); return action('prev'); }
  if (e.key === 'ArrowRight') { e.preventDefault(); return action('next'); }
  if (e.key === 'Home') { e.preventDefault(); return action('first'); }
  if (e.key === 'Enter') { e.preventDefault(); return action('play'); }
  if (k === 'n') return action('addframe');
  if (k === 'u') return action('onion');
  if (k === '[') setSize(Math.max(1, A.size - 2));
  if (k === ']') setSize(Math.min(120, A.size + 2));
}

export function onAnimShown() { refreshPaletteList(); requestAnimationFrame(() => { if (!A._fitted) fit(); }); }
export function animHasUnsaved() { return A.dirty; }

// ---------------------------------------------------------------- connections to other tools
/** Rendered frames (with background) for the video editor. */
export function getAnimationData() {
  commitFloat(true);
  const frames = A.frames.map((f) => { const c = mkCanvas(), x = c.getContext('2d'); paintBg(x); drawLayers(x, f); return c; });
  const s = A.sound, total = A.frames.reduce((n, f) => n + f.hold, 0) / A.fps;
  return { name: A.name, frames, holds: A.frames.map((f) => f.hold), fps: A.fps, proj: new Blob([JSON.stringify(serialize())], { type: 'application/json' }), audio: s ? { file: s.file, offset: s.offset, volume: s.volume, len: total } : null };
}
export function getCurrentFrameCanvas() { const c = mkCanvas(), x = c.getContext('2d'); paintBg(x); drawLayers(x, curFrame()); return c; }
export async function setBackgroundFromCanvas(canvas) {
  A.bgs.type = 'image'; A.bgs.img = canvas.toDataURL('image/jpeg', 0.92); bgImgEl = await loadImage(A.bgs.img); syncBgControls(); bgChanged();
}
/** Stamp text in a font (e.g. one designed in the Fonts tab) onto the current frame as a movable selection. */
export async function addTextToFrame(fontCss, fontLabel) {
  const r = await dialog(`<h2>Add text in ${esc(fontLabel)}</h2>
    <label class="field">Text <input type="text" id="tx-t" value="Hello" maxlength="200"></label>
    <label class="field">Size (px) <input type="number" id="tx-s" value="${Math.round(A.h / 6)}" min="8" max="1000"></label>
    <p class="hint">It uses your current colour (${esc(A.color)}). You can drag it into place afterwards.</p>`,
    [{ label: 'Cancel', value: false }, { label: 'Add', value: true, primary: true }]);
  if (r.value !== true) return false;
  const text = r.el.querySelector('#tx-t').value || ' ', size = clampInt(r.el.querySelector('#tx-s').value, 8, 1000, 96);
  await document.fonts.load(`${size}px "${fontCss}"`).catch(() => {});
  const m = mkCanvas(1, 1).getContext('2d'); m.font = `${size}px "${fontCss}", system-ui`;
  const w = Math.ceil(m.measureText(text).width) + size, h = Math.ceil(size * 1.5);
  const c = mkCanvas(w, h), x = c.getContext('2d');
  x.font = `${size}px "${fontCss}", system-ui`; x.fillStyle = A.color; x.textBaseline = 'middle'; x.fillText(text, size / 2, h / 2);
  if (layerHidden()) return false;
  setTool('select'); snapLayer();
  float = { c, x: Math.round((A.w - w) / 2), y: Math.round((A.h - h) / 2), lifted: true, layer: A.layer, frame: curFrame() };
  updateSelbar(); render(); toast('Drag the text into place, then tap Done.');
  return true;
}

// ---------------------------------------------------------------- sound to draw to
const timeOf = (i) => A.frames.slice(0, i).reduce((n, f) => n + f.hold, 0) / A.fps;
async function loadSound(file, offset = 0, volume = 1) {
  const m = await openMedia(file, 'audio');
  setSound({ file: m.file, name: file.name, el: m.el, url: m.url, dur: m.el.duration, offset: clamp(offset, 0, Math.max(0, m.el.duration - 0.05)), volume });
  A.sound.env = await envelopeOf(m.file); drawWaves();
}
function setSound(s) { if (A.sound) { A.sound.el.pause(); URL.revokeObjectURL(A.sound.url); } A.sound = s; if (s) s.el.volume = Math.min(1, s.volume); $('#a-sound').setAttribute('aria-pressed', String(!!s)); }
function startSound() { const s = A.sound; if (!s) return; const t = s.offset + timeOf(A.cur); if (t >= s.dur) return s.el.pause(); s.el.currentTime = t; s.el.play().catch(() => {}); }
let scrubT = 0;
/** Play the bit of sound under the current frame, so you can draw to it. */
function scrub() {
  const s = A.sound; if (!s || A.playing || A.noScrub) return; const t = s.offset + timeOf(A.cur); if (t >= s.dur) return;
  s.el.currentTime = t; s.el.play().catch(() => {}); clearTimeout(scrubT); scrubT = setTimeout(() => !A.playing && s.el.pause(), Math.max(90, (curFrame().hold * 1000) / A.fps));
}
function drawWaves() {
  const s = A.sound; if (!s || !s.env) return; let t = s.offset;
  A.frames.forEach((f, i) => {
    const c = $(`#a-frames .frame[data-i="${i}"] .wav`), d = f.hold / A.fps, t0 = t; t += d; if (!c) return; const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.fillStyle = '#ff7a59';
    for (let k = 0; k < c.width; k += 2) { const a = Math.floor((t0 + (d * k) / c.width) * s.env.rate), b = Math.max(a + 1, Math.floor((t0 + (d * (k + 2)) / c.width) * s.env.rate)); let p = 0; for (let j = a; j < b; j++) p = Math.max(p, s.env.peak[j] || 0); const h = Math.max(1, Math.sqrt(p) * c.height); x.fillRect(k, c.height - h, 1.4, h); }
  });
}
async function soundDialog() {
  stop();
  if (!A.sound) { const f = await pickFile(AUDIO_ACCEPT); if (!f) return; try { await loadSound(f); } catch (e) { if (e.message !== 'cancelled') toast('That sound could not be opened: ' + e.message, 6000); return; } rebuildTimeline(); markDirty(); }
  const s = A.sound, total = timeOf(A.frames.length), need = Math.ceil((s.dur - s.offset) * A.fps - total * A.fps);
  const r = await dialog(`<h2>Sound</h2><p><strong>${esc(s.name)}</strong> · ${s.dur.toFixed(1)} s. Your animation is ${total.toFixed(1)} s.</p>
    <label class="field">Start the sound from (seconds) <input type="number" id="so-o" min="0" max="${s.dur.toFixed(2)}" step="0.05" value="${s.offset}"></label>
    <label class="row col">Volume <input type="range" id="so-v" min="0" max="100" value="${Math.round(s.volume * 100)}"></label>
    <label class="row"><input type="checkbox" id="so-s" ${A.noScrub ? '' : 'checked'}> Play a bit of sound on each frame as I move through them</label>
    ${need > 0 ? `<label class="row"><input type="checkbox" id="so-m"> Add ${need} blank frames so the animation lasts as long as the sound</label>` : ''}`,
    [{ label: 'Remove sound', value: 'del' }, { label: 'Change sound…', value: 'swap' }, { label: 'OK', value: 'ok', primary: true }]);
  if (r.value === 'del') { setSound(null); markDirty(); return rebuildTimeline(); }
  if (r.value === 'swap') { const f = await pickFile(AUDIO_ACCEPT); if (f) { try { await loadSound(f); markDirty(); rebuildTimeline(); } catch (e) { toast(e.message, 6000); } } return; }
  if (r.value !== 'ok') return;
  s.offset = clamp(+r.el.querySelector('#so-o').value || 0, 0, s.dur); s.volume = r.el.querySelector('#so-v').value / 100; s.el.volume = s.volume; A.noScrub = !r.el.querySelector('#so-s').checked; markDirty();
  if (r.el.querySelector('#so-m')?.checked) {
    if (need > 1500 || need * A.w * A.h * A.layers.length * 4 > 3e9) toast('That many frames needs too much memory. Use a smaller canvas or a lower frame rate.', 7000);
    else frameOp(() => { for (let i = 0; i < need; i++) A.frames.push(newFrame()); });
  }
  drawWaves();
}

// ---------------------------------------------------------------- in-between frames
const EASE = {
  linear: ['Even', (u) => u], inout: ['Slow in and out', (u) => u * u * (3 - 2 * u)], in: ['Speed up', (u) => u * u], out: ['Slow down', (u) => 1 - (1 - u) * (1 - u)],
  back: ['Overshoot', (u) => { const c = 1.7; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); }],
  bounce: ['Bounce', (u) => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; }],
};
/** Centre, size and lean of a drawing, from its inked pixels. */
function measure(c) {
  const k = Math.min(1, 320 / Math.max(c.width, c.height)), w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k)), t = mkCanvas(w, h), x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data; let n = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 3; y < h; y++) for (let q = 0; q < w; q++, i += 4) if (d[i] > 24) { const a = d[i] / 255; n += a; sx += q * a; sy += y * a; if (q < x0) x0 = q; if (q > x1) x1 = q; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!n) return null;
  const mx = sx / n, my = sy / n; let a = 0, b = 0, m = 0;
  for (let y = y0; y <= y1; y++) for (let q = x0; q <= x1; q++) { const o = d[(y * w + q) * 4 + 3] / 255; if (o > 0.1) { a += (q - mx) ** 2 * o; b += (y - my) ** 2 * o; m += (q - mx) * (y - my) * o; } }
  const tr = a + b, df = Math.hypot(a - b, 2 * m);
  return { cx: (mx + 0.5) / k, cy: (my + 0.5) / k, size: Math.max(0.5, Math.sqrt(tr / n)) / k, ang: 0.5 * Math.atan2(2 * m, a - b), long: (tr + df) / Math.max(1e-6, tr - df) };
}
function placeAt(x, c, m, to) { x.save(); x.globalAlpha = to.o; x.translate(to.cx, to.cy); x.rotate(to.r); x.scale(to.s, to.s); x.translate(-m.cx, -m.cy); x.drawImage(c, 0, 0); x.restore(); }
export function makeBetweens(a, b, n, { ease = 'inout', style = 'crisp', rotate = true } = {}) {
  const fn = EASE[ease][1], out = [], pairs = A.layers.map((_, i) => {
    const ma = measure(a.layers[i]), mb = measure(b.layers[i]); let dr = 0;
    if (ma && mb && rotate && ma.long > 1.6 && mb.long > 1.6) { dr = mb.ang - ma.ang; while (dr > Math.PI / 2) dr -= Math.PI; while (dr < -Math.PI / 2) dr += Math.PI; }
    return { ma, mb, dr, k: ma && mb ? clamp(mb.size / ma.size, 0.05, 20) : 1 };
  });
  for (let j = 1; j <= n; j++) {
    const u = fn(j / (n + 1)), f = newFrame(), v = clamp(u, 0, 1);
    pairs.forEach(({ ma, mb, dr, k }, i) => {
      const x = f.layers[i].getContext('2d');
      if (ma && mb) {
        const cx = ma.cx + (mb.cx - ma.cx) * u, cy = ma.cy + (mb.cy - ma.cy) * u, oa = style === 'blend' ? 1 - v : u < 0.5 ? 1 : 0;
        if (oa > 0) placeAt(x, a.layers[i], ma, { cx, cy, r: dr * u, s: Math.pow(k, u), o: oa });
        if (oa < 1) { x.globalCompositeOperation = style === 'blend' ? 'lighter' : 'source-over'; placeAt(x, b.layers[i], mb, { cx, cy, r: dr * (u - 1), s: Math.pow(k, u - 1), o: 1 - oa }); x.globalCompositeOperation = 'source-over'; }
      } else if (ma) placeAt(x, a.layers[i], ma, { cx: ma.cx, cy: ma.cy, r: 0, s: 1, o: 1 - v });
      else if (mb) placeAt(x, b.layers[i], mb, { cx: mb.cx, cy: mb.cy, r: 0, s: 1, o: v });
    });
    out.push(f);
  }
  return out;
}
export function makeMoves(a, n, { ease = 'inout', x: dx = 0, y: dy = 0, scale = 100, rot = 0, fade = 100, layer = -1 } = {}) {
  const fn = EASE[ease][1], out = [], ms = a.layers.map(measure);
  for (let j = 1; j <= n; j++) {
    const u = fn(j / n), f = newFrame();
    a.layers.forEach((c, i) => { const m = ms[i]; if (!m) return; const q = layer < 0 || layer === i ? u : 0; placeAt(f.layers[i].getContext('2d'), c, m, { cx: m.cx + (dx / 100) * A.w * q, cy: m.cy + (dy / 100) * A.h * q, r: (rot * Math.PI * q) / 180, s: Math.max(0.01, 1 + (scale / 100 - 1) * q), o: clamp(1 + (fade / 100 - 1) * q, 0, 1) }); });
    out.push(f);
  }
  return out;
}
async function betweenDialog() {
  stop(); commitFloat(true); const nx = A.frames[A.cur + 1], has = !!nx && A.layers.some((_, i) => measure(nx.layers[i]));
  const num = (id, l, v, a, b) => `<label class="field">${l} <input type="number" id="${id}" value="${v}" min="${a}" max="${b}"></label>`;
  const r = await dialog(`<h2>Make in-between frames</h2><p>Draws the frames between two poses for you. Each one is a normal frame you can clean up by hand.</p>
    <label class="field">How <select id="bt-m">${has ? `<option value="match">Move from frame ${A.cur + 1} to frame ${A.cur + 2}</option>` : ''}<option value="move">Move this drawing by an amount I set</option></select></label>
    <div class="grid2">${num('bt-n', 'How many frames', 4, 1, 60)}<label class="field">Movement <select id="bt-e">${Object.entries(EASE).map(([k, v]) => `<option value="${k}"${k === 'inout' ? ' selected' : ''}>${v[0]}</option>`).join('')}</select></label></div>
    <div data-m="match"><label class="field">Look <select id="bt-s"><option value="crisp">Crisp lines (switches drawing halfway)</option><option value="blend">Soft blend</option></select></label><label class="row"><input type="checkbox" id="bt-r" checked> Match the lean of the drawing</label><p class="hint">Works layer by layer: position, size and lean. Put parts that move differently on their own layers.</p></div>
    <div data-m="move"><div class="grid2">${num('bt-x', 'Move right (% of width)', 30, -200, 200)}${num('bt-y', 'Move down (% of height)', 0, -200, 200)}${num('bt-k', 'End size (%)', 100, 1, 1000)}${num('bt-o', 'Turn (degrees)', 0, -3600, 3600)}${num('bt-f', 'End opacity (%)', 100, 0, 100)}<label class="field">Layers <select id="bt-l"><option value="-1">All layers</option>${A.layers.map((l, i) => `<option value="${i}">Only ${esc(l.name)}</option>`).join('')}</select></label></div></div>`,
    [{ label: 'Cancel', value: false }, { label: 'Make frames', value: true, primary: true }], { onOpen: (b) => { const m = b.querySelector('#bt-m'), up = () => b.querySelectorAll('[data-m]').forEach((e) => (e.hidden = e.dataset.m !== m.value)); m.addEventListener('change', up); up(); } });
  if (r.value !== true) return;
  const q = (i) => r.el.querySelector(i).value, n = clampInt(q('#bt-n'), 1, 60, 4), a = curFrame(), ease = q('#bt-e');
  const fr = q('#bt-m') === 'match' ? makeBetweens(a, nx, n, { ease, style: q('#bt-s'), rotate: r.el.querySelector('#bt-r').checked })
    : makeMoves(a, n, { ease, x: +q('#bt-x') || 0, y: +q('#bt-y') || 0, scale: +q('#bt-k') || 100, rot: +q('#bt-o') || 0, fade: +q('#bt-f'), layer: +q('#bt-l') });
  frameOp(() => A.frames.splice(A.cur + 1, 0, ...fr)); toast(`Added ${n} frame${n > 1 ? 's' : ''}. Press play to check the movement.`);
}

// ---------------------------------------------------------------- drawing over a video (opened from the Video tab)
let underN = 0;
async function refreshUnder() {
  const s = A.session; if (!s) return; const n = ++underN; if (A.playing && s.busy) return;
  s.busy = true; try { const c = await s.under(timeOf(A.cur)); if (n === underN && A.session === s) { A.underC = c; render(); } } catch (e) { console.warn(e); } finally { s.busy = false; }
}
/** Opens a drawing on top of footage. Your own animation is set aside and comes back afterwards. Resolves to frames, or null if cancelled. */
export async function drawOver({ proj, w, h, fps, paper, name, under }) {
  stop(); commitFloat(true); const keep = { ...A }, keepBg = bgImgEl; A.sound = null;
  const back = () => {
    stop(); setSound(null); float = null; sel = null; Object.assign(A, keep, { sound: null, session: null, underC: null, playing: false }); bgImgEl = keepBg; view.width = A.w; view.height = A.h;
    strokeC = mkCanvas(); sctx = strokeC.getContext('2d'); tintC = mkCanvas(); tctx = tintC.getContext('2d'); snapC = mkCanvas(); compC = mkCanvas(); buildBg(); A._fitted = false; fit(); syncControls(); A.dirty = keep.dirty;
    setColor(A.color); renderSwatches(); if (keep.sound) setSound(keep.sound); rebuildTimeline(); rebuildLayers(); render(); updateName(); updateSelbar(); $('#a-session').hidden = true;
  };
  try {
    if (proj) await deserialize(proj);
    else { newProject({ name, w, h, fps }); A.bgs.type = paper === 'white' || paper === 'black' ? 'color' : 'none'; if (paper === 'black') A.bgs.c1 = '#000000'; if (paper !== 'white') setColor('#ffffff'); syncBgControls(); buildBg(); rebuildTimeline(); }
  } catch (e) { back(); throw e; }
  A.name = 'Drawing on your video'; updateName(); $('#a-session').hidden = false;
  return new Promise((res) => {
    A.session = { under, busy: false, end: (ok) => { let out = null; if (ok) { stop(); out = getAnimationData(); } A.session = null; A.underC = null; back(); res(out); } };
    refreshUnder(); render();
  });
}
export const inDrawSession = () => !!A.session;
export function endDrawSession(ok) { if (A.session) A.session.end(ok); }
/** For AI control and automation: make, read and change the current animation. */
export const ANIM = { A, newProject, deserialize, serialize: serializeFull, save, newFrame, frameOp, goTo, play, stop, fastVideo, makeRenderer, loadSound, render, refreshThumbs, rebuildTimeline, rebuildLayers, setFps, syncBgControls, bgChanged, commitFloat };
