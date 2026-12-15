// "Pixel Art" tab: turn any picture (or a batch of pictures) into pixel art and export it.
import { $, $$, toast, esc } from './ui.js';
import { exportFile, pickFile } from './storage.js';
import { makeZip, canvasToBlob, blobToBytes, loadImage } from './files.js';
import { PIXEL_PRESETS, PALETTES, pixelate, upscale, suggestDensity, paletteIndices, indexedPng } from './pixel.js';

const P = { items: [], cur: -1, result: null, preset: 'suggested' };
let onSendToAnimation = null;

export function initPixelTab(sendToAnimation) {
  onSendToAnimation = sendToAnimation;
  $('#px-presets').innerHTML = PIXEL_PRESETS.map((p) => `<button class="preset-btn" data-p="${p.id}">${esc(p.label)}</button>`).join('');
  $('#px-palette').innerHTML = Object.entries(PALETTES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  $('#px-presets').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) applyPreset(b.dataset.p); });
  ['#px-density', '#px-colors', '#px-palette', '#px-dither', '#px-outline', '#px-outline-c', '#px-trim', '#px-scale', '#px-bgfill'].forEach((s) =>
    $(s).addEventListener('input', () => { if (s !== '#px-scale') markCustom(); syncLabels(); schedule(); }));
  $('#panel-pixel').addEventListener('click', (e) => { const b = e.target.closest('[data-px]'); if (b) act(b.dataset.px); });
  $('#px-list').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) select(+b.dataset.i); });
  const drop = $('#px-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
  applyPreset('suggested');
}

function opts() {
  const item = P.items[P.cur];
  let density = +$('#px-density').value;
  if (P.preset === 'suggested' && item) density = suggestDensity(item.img.naturalWidth, item.img.naturalHeight);
  return {
    density, colors: +$('#px-colors').value, palette: $('#px-palette').value, dither: $('#px-dither').value,
    outline: $('#px-outline').checked, outlineColor: $('#px-outline-c').value, trim: $('#px-trim').checked, scale: +$('#px-scale').value,
  };
}
function syncLabels() {
  $('#px-density-v').textContent = P.preset === 'suggested' ? 'auto' : $('#px-density').value + ' px';
  $('#px-scale-v').textContent = $('#px-scale').value + '×';
  const fixed = $('#px-palette').value !== 'adaptive';
  $('#px-colors').disabled = fixed;
}
function markCustom() { P.preset = 'custom'; $$('#px-presets [data-p]').forEach((b) => b.setAttribute('aria-pressed', 'false')); }
function applyPreset(id) {
  const p = PIXEL_PRESETS.find((x) => x.id === id); if (!p) return;
  P.preset = id;
  $$('#px-presets [data-p]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === id)));
  if (p.density) $('#px-density').value = p.density;
  $('#px-colors').value = String(p.colors); $('#px-palette').value = p.palette; $('#px-dither').value = p.dither;
  $('#px-outline').checked = !!p.outline; $('#px-trim').checked = !!p.trim; $('#px-scale').value = p.scale;
  syncLabels(); schedule();
}

async function addFiles(files) {
  const imgs = files.filter((f) => f && f.type.startsWith('image/'));
  if (!imgs.length) return toast('Choose image files (PNG, JPG, WebP, GIF…).');
  for (const f of imgs) {
    try { const url = URL.createObjectURL(f); const img = await loadImage(url); P.items.push({ name: f.name.replace(/\.\w+$/, ''), img, url }); }
    catch { toast('Could not read ' + f.name); }
  }
  renderList(); select(P.items.length - imgs.length);
}
function renderList() {
  $('#px-list').innerHTML = P.items.map((it, i) => `<button class="px-item" data-i="${i}" aria-pressed="${i === P.cur}">${esc(it.name)}</button>`).join('') ||
    '<p class="hint">No images yet.</p>';
  $('#px-count').textContent = P.items.length ? `${P.items.length} image${P.items.length > 1 ? 's' : ''}` : '';
}
function select(i) {
  P.cur = i; renderList();
  const it = P.items[i]; if (!it) return;
  const o = $('#px-orig'); o.width = it.img.naturalWidth; o.height = it.img.naturalHeight;
  o.getContext('2d').drawImage(it.img, 0, 0);
  syncLabels(); schedule();
}

let timer = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(render, 120); }
function render() {
  const it = P.items[P.cur]; if (!it) return;
  const o = opts();
  let src = it.img;
  if ($('#px-bgfill').checked) { const c = document.createElement('canvas'); c.width = it.img.naturalWidth; c.height = it.img.naturalHeight; const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(it.img, 0, 0); src = c; }
  const r = pixelate(src, o);
  P.result = r;
  const out = $('#px-out');
  const big = upscale(r.canvas, r.canvas.width * o.scale, r.canvas.height * o.scale);
  out.width = big.width; out.height = big.height; out.getContext('2d').drawImage(big, 0, 0);
  const { palette } = paletteIndices(r.canvas);
  $('#px-info').textContent = `Grid ${r.canvas.width} × ${r.canvas.height} px · ${palette.length} colours · export ${big.width} × ${big.height}`;
}

async function act(a) {
  const it = P.items[P.cur], o = opts(), base = it ? it.name.replace(/[^\w\- ]+/g, '') || 'pixel' : 'pixel';
  if (a === 'add') { const f = await pickFile('image/*'); if (f) addFiles([f]); return; }
  if (a === 'clear') { P.items.forEach((x) => URL.revokeObjectURL(x.url)); P.items = []; P.cur = -1; P.result = null; renderList(); $('#px-out').width = $('#px-orig').width = 1; $('#px-info').textContent = ''; return; }
  if (!it || !P.result) return toast('Add an image first.');
  const small = P.result.canvas;
  try {
    if (a === 'png') return toast(await exportFile(`${base}-pixel-${o.scale}x.png`, await canvasToBlob(upscale(small, small.width * o.scale, small.height * o.scale)), 'image/png'));
    if (a === 'png1') return toast(await exportFile(`${base}-pixel-1x.png`, await canvasToBlob(small), 'image/png'));
    if (a === 'jpg') {
      const c = document.createElement('canvas'); c.width = small.width * o.scale; c.height = small.height * o.scale;
      const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingEnabled = false; x.drawImage(small, 0, 0, c.width, c.height);
      return toast(await exportFile(`${base}-pixel.jpg`, await canvasToBlob(c, 'image/jpeg', 0.92), 'image/jpeg'));
    }
    if (a === 'json') { const { palette, indices } = paletteIndices(small); return toast(await exportFile(`${base}-pixel.json`, JSON.stringify({ version: 1, grid: { width: small.width, height: small.height }, palette, pixels: indices, meta: { source: it.name, settings: o } }), 'application/json')); }
    if (a === 'indexed') { const png = await indexedPng(small); if (!png) return toast('More than 256 colours: limit colours to export an indexed PNG.'); return toast(await exportFile(`${base}-indexed.png`, new Blob([png], { type: 'image/png' }), 'image/png')); }
    if (a === 'palette') { const { palette } = paletteIndices(small); return toast(await exportFile(`${base}-palette-${palette.length}c.json`, JSON.stringify({ palette }), 'application/json')); }
    if (a === 'toanim') { onSendToAnimation && onSendToAnimation(upscale(small, small.width * o.scale, small.height * o.scale)); return; }
    if (a === 'batch') {
      toast('Converting all images…', 8000);
      const files = [];
      for (const x of P.items) {
        const r = pixelate(x.img, { ...o, density: P.preset === 'suggested' ? suggestDensity(x.img.naturalWidth, x.img.naturalHeight) : o.density });
        const n = x.name.replace(/[^\w\- ]+/g, '') || 'image';
        files.push({ name: `${n}-1x.png`, data: await blobToBytes(await canvasToBlob(r.canvas)) });
        files.push({ name: `${n}-${o.scale}x.png`, data: await blobToBytes(await canvasToBlob(upscale(r.canvas, r.canvas.width * o.scale, r.canvas.height * o.scale))) });
        const pi = paletteIndices(r.canvas);
        files.push({ name: `${n}.json`, data: JSON.stringify({ version: 1, grid: { width: r.canvas.width, height: r.canvas.height }, palette: pi.palette, pixels: pi.indices }) });
      }
      return toast(await exportFile('pixel-art-batch.zip', makeZip(files), 'application/zip'));
    }
  } catch (e) { toast('Export failed: ' + (e.message || e), 6000); }
}

// ---------------------------------------------------------------- connections to other tools
export async function receivePixelImage(canvas, name = 'From another tool') {
  const img = new Image(); img.src = canvas.toDataURL('image/png');
  await new Promise((r) => (img.onload = r));
  P.items.push({ name, img, url: img.src }); renderList(); select(P.items.length - 1);
}
export function usePixelPalette(colors, name) {
  PALETTES.custom = { label: `From Colors: ${name}`, colors: colors.map((h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }) };
  $('#px-palette').innerHTML = Object.entries(PALETTES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  $('#px-palette').value = 'custom'; markCustom(); syncLabels(); schedule();
}
export function getPixelResult() { const o = opts(); return P.result ? upscale(P.result.canvas, P.result.canvas.width * o.scale, P.result.canvas.height * o.scale) : null; }
