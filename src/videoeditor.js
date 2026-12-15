// Video editor: main track with transitions, B-roll / overlay track, text in your own fonts, music,
// keyframes, colour looks (LUTs) and effects, speed & speed curves (with or without pitch change),
// on-device captions, social formats, danger-zone guides, and single or multi-platform bundle export.
import { $, toast, dialog, esc, promptDlg } from './ui.js';
import { exportFile, pickFile, pickFiles, listProjects, saveProject, loadProject, desktop } from './storage.js';
import { envelopeOf, speechCurve, curveAt, fadeGain, waveformUrl } from './audio.js';
import { newCut, applyCut, newFocus, applyFocus } from './cutout.js';
import { drawScript } from './mathscript.js';
import { drawHud } from './hud.js';
import { openMedia, isVideo, isAudio, isImage, VIDEO_ACCEPT, AUDIO_ACCEPT } from './importer.js';
import { sanitizeSvg, svgToCanvas, svgPrompt, SVG_IDEAS } from './svg.js';
import { makeZip, canvasToBlob, blobToBytes } from './files.js';
import { PLATFORMS, ZONES, DPI, QUALITY_MULT, drawSafeZone, reframe, pngWithDpi, platformChecklist, specsReadme, mimeFor } from './socials.js';
import { LOOKS, EFFECTS, ADJUST, newGrade, isNeutral, applyPreset, applyGrade, lookOptions, parseCube, gradingAvailable } from './grade.js';
import { CAPTION_MODELS, LANGS, CAPTION_STYLES, modelStatus, removeModel, loadModel, decodeAudio, transcribe, wordsToCues, drawCaption, toSrt, toVtt, toTxt, parseSubs } from './captions.js';

const SYSTEM_FONTS = ['system-ui', 'Arial', 'Georgia', 'Impact', 'Courier New', 'Trebuchet MS', 'Verdana', 'Times New Roman'];
const PRESET_FONTS = ['CD-Roboto', 'CD-Merriweather', 'CD-BebasNeue', 'CD-Pacifico', 'CD-Lobster', 'CD-FiraMono'];
const CUSTOM_SIZES = [['1920x1080', 'Custom 16:9'], ['1080x1920', 'Custom 9:16'], ['1080x1080', 'Custom 1:1'], ['1080x1350', 'Custom 4:5'], ['1440x1080', 'Custom 4:3'], ['2560x1080', 'Custom 21:9'], ['1000x1500', 'Custom 2:3']];
const TEXT_ANIMS = { none: 'None', fade: 'Fade', pop: 'Pop', slide: 'Slide up', type: 'Typewriter' };
export const TRANSITIONS = {
  cut: 'Cut (none)', crossfade: 'Crossfade', fadeblack: 'Fade through black', fadewhite: 'Fade through white (flash)',
  slideleft: 'Slide in from right', slideright: 'Slide in from left', slideup: 'Slide in from bottom', slidedown: 'Slide in from top',
  pushleft: 'Push left', pushright: 'Push right', pushup: 'Push up', pushdown: 'Push down',
  wipeleft: 'Wipe left', wiperight: 'Wipe right', wipeup: 'Wipe up', wipedown: 'Wipe down',
  zoomin: 'Zoom in', zoomout: 'Zoom out', iris: 'Circle reveal (iris)', blur: 'Blur dissolve', spin: 'Spin', glitch: 'Glitch',
};
export const CURVES = {
  constant: { label: 'Constant', pts: [[0, 1], [1, 1]] }, rampup: { label: 'Ramp up (slow → fast)', pts: [[0, 0.5], [1, 2]] },
  rampdown: { label: 'Ramp down (fast → slow)', pts: [[0, 2], [1, 0.5]] }, montage: { label: 'Montage (slow → fast → slow)', pts: [[0, 0.5], [0.5, 2.2], [1, 0.5]] },
  hero: { label: 'Hero (fast → slow-mo → fast)', pts: [[0, 2.2], [0.4, 0.3], [0.6, 0.3], [1, 2.2]] }, bullet: { label: 'Bullet time', pts: [[0, 1], [0.35, 0.15], [0.75, 0.15], [1, 1]] },
  flash: { label: 'Flash in / flash out', pts: [[0, 3], [0.2, 1], [0.8, 1], [1, 3]] }, custom: { label: 'Custom (drag the points)', pts: null },
};
const T0 = { x: 0, y: 0, s: 1, r: 0, o: 1 };

const V = { w: 1920, h: 1080, platform: 'yt', guide: 'youtube', clips: [], overlays: [], texts: [], music: null, t: 0, playing: false, sel: null, customFonts: [], recording: false, swatches: [],
  grade: newGrade(), lookTarget: 'video', myLooks: [], cues: [], showCaps: true,
  cap: { style: 'social', font: 'CD-BebasNeue', sizeMul: 1, pos: null, color: '', hl: '', upper: null, words: 0, model: 'fast', lang: 'auto' } };
Object.assign(V, { name: 'Untitled video', saved: false, dirty: false, audios: [], order: ['main'], hide: [], bg: '#000000', zoom: 1, offline: false, quiet: false, peaking: false,
  frame: { x: 0, y: 0, s: 1, r: 0, crop: 'none', round: 0, border: 0, borderColor: '#ffffff' } });
/** Lets the companion modules (saving, kits, AI control…) work on the same project. */
export const VE = { V, extra: {}, onChange: null };
let cv, cx, getAnim = null, getDesignedFont = null, audioCtx = null, recDest = null, raf = 0, lastTs = 0, onFrame = null;
const newId = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

// ---------------------------------------------------------------- speed curves (timeline time ↔ media time)
function curveVal(pts, u) { for (let i = 1; i < pts.length; i++) if (u <= pts[i][0]) { const [u0, v0] = pts[i - 1], [u1, v1] = pts[i]; return v0 + (v1 - v0) * ((u - u0) / Math.max(1e-6, u1 - u0)); } return pts[pts.length - 1][1]; }
function buildMap(it) { const N = 200, cum = new Float32Array(N + 1); for (let i = 1; i <= N; i++) cum[i] = cum[i - 1] + curveVal(it.curve, (i - 0.5) / N) / N; it._map = { cum, mean: cum[N] }; }
const len = (it) => { if (it.full) return Math.max(0.05, total() - it.start); if (!it._map) buildMap(it); return Math.max(0.05, (it.out - it.in) / (it.speed * it._map.mean)); };
function mediaAt(it, local) {
  if (!it._map) buildMap(it);
  const u = clamp(local / len(it), 0, 1) * 200, i = Math.floor(u), f = u - i, c = it._map.cum;
  return it.in + (it.out - it.in) * ((i >= 200 ? c[200] : c[i] + (c[i + 1] - c[i]) * f) / it._map.mean);
}
function localFromMedia(it, m) {
  if (!it._map) buildMap(it);
  const target = ((m - it.in) / (it.out - it.in)) * it._map.mean, c = it._map.cum;
  let lo = 0, hi = 200; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (c[mid] < target) lo = mid; else hi = mid; }
  return ((lo + clamp((target - c[lo]) / Math.max(1e-9, c[hi] - c[lo]), 0, 1)) / 200) * len(it);
}
const rateAt = (it, local) => clamp(it.speed * curveVal(it.curve, clamp(local / len(it), 0, 1)), 0.0625, 16);
const total = () => V.clips.reduce((s, c) => s + len(c), 0);
const clipStart = (i) => V.clips.slice(0, i).reduce((s, c) => s + len(c), 0);

// ---------------------------------------------------------------- setup
export function initVideoEditor({ getAnimation, getFont }) {
  getAnim = getAnimation; getDesignedFont = getFont;
  cv = $('#ve-canvas'); cx = cv.getContext('2d');
  $('#ve-format').innerHTML = PLATFORMS.map((p) => `<option value="${p.id}">${esc(p.label)} · ${p.w}×${p.h}</option>`).join('') + CUSTOM_SIZES.map(([v, l]) => `<option value="${v}">${l} · ${v.replace('x', '×')}</option>`).join('') + '<option value="custom">Custom size…</option>';
  $('#ve-format').addEventListener('change', (e) => setFormat(e.target.value));
  $('#ve-guide').innerHTML = Object.entries(ZONES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  $('#ve-guide').addEventListener('change', (e) => { V.guide = e.target.value; draw(); });
  $('#vt-anim').innerHTML = Object.entries(TEXT_ANIMS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('#vi-trans-type').innerHTML = Object.entries(TRANSITIONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('#vi-curve').innerHTML = Object.entries(CURVES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('#cap-model').innerHTML = CAPTION_MODELS.map((m) => `<option value="${m.id}">${m.label}</option>`).join('');
  $('#cap-lang').innerHTML = LANGS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  $('#cap-style').innerHTML = Object.entries(CAPTION_STYLES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('#cap-style').value = V.cap.style;
  buildLookPanel();
  $('#panel-video').addEventListener('click', (e) => { const b = e.target.closest('[data-ve]'); if (b) act(b.dataset.ve, b); });
  $('#ve-seek').addEventListener('input', (e) => { pause(); V.t = (+e.target.value / 1000) * total(); draw(true); });
  bindItemControls(); bindCaptionControls(); setupCanvasDrag(); setupCurveEditor();
  setupTimelineDrag(); setFormat('yt'); refreshFonts(); renderTracks(); draw(); refreshModelStatus(); refreshMyLooks();
}
export function onVideoShown() { refreshFonts(); refreshMyLooks(); draw(true); }

async function setFormat(v) {
  let w, h; const p = PLATFORMS.find((x) => x.id === v);
  if (p) { w = p.w; h = p.h; V.platform = p.id; V.guide = p.zone; }
  else if (v === 'custom') {
    const s = await promptDlg('Custom size', 'Width × height, for example 1200x1600', `${V.w}x${V.h}`);
    const m = s && /^(\d{2,4})\s*[x×*]\s*(\d{2,4})$/i.exec(s.trim()); if (!m) { $('#ve-format').value = V.platform || '1920x1080'; return; }
    w = clamp(+m[1], 64, 4096); h = clamp(+m[2], 64, 4096); V.platform = null;
  } else { [w, h] = v.split('x').map(Number); V.platform = null; }
  V.w = w; V.h = h; cv.width = w; cv.height = h; $('#ve-guide').value = V.guide;
  VE.onChange && VE.onChange();
  $('#ve-format-note').textContent = `${w} × ${h}. ${p ? p.note : 'Custom size.'}`;
  draw(true);
}
function fontOptions() {
  const d = getDesignedFont && getDesignedFont(), opts = [];
  if (d) opts.push(`<option value="${esc(d.css)}">★ Your font: ${esc(d.label)}</option>`);
  V.customFonts.forEach((f) => opts.push(`<option value="${esc(f.css)}">★ ${esc(f.label)}</option>`));
  PRESET_FONTS.forEach((f) => opts.push(`<option value="${f}">${f.replace('CD-', '')}</option>`));
  SYSTEM_FONTS.forEach((f) => opts.push(`<option value="${f}">${f}</option>`));
  return opts.join('');
}
function refreshFonts() { for (const id of ['#vt-font', '#cap-font']) { const sel = $(id), cur = sel.value; sel.innerHTML = fontOptions(); sel.value = cur || (id === '#cap-font' ? V.cap.font : ''); if (!sel.value) sel.selectedIndex = 0; } }

// ---------------------------------------------------------------- media & audio
function ensureAudio() { if (audioCtx) return; try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); recDest = audioCtx.createMediaStreamDestination(); } catch { audioCtx = null; } }
function routeAudio(el) {
  ensureAudio(); if (!audioCtx || el._gain) return;
  try { const src = audioCtx.createMediaElementSource(el), g = audioCtx.createGain(); src.connect(g); g.connect(audioCtx.destination); g.connect(recDest); el._gain = g; } catch { /* no audio routing */ }
}
const sounding = (c) => c.kind === 'video' || c.kind === 'audio';
const setVol = (el, v) => { if (V.quiet) v = 0; if (el._gain) el._gain.gain.value = v; else { el.muted = v === 0; el.volume = clamp(v, 0, 1); } };
export const musicGain = (t) => { const m = V.music; return m ? m.volume * fadeGain(t, total(), m.fadeIn || 0, m.fadeOut || 0) * (1 - ((m.duck ?? 70) / 100) * curveAt(V._speech, t)) : 0; };
/** Volumes right now: clip level, fades, and music that steps back while someone speaks. */
function applyVolumes() {
  const L = locate(V.t);
  [...V.clips, ...V.overlays, ...V.audios].forEach((c) => {
    if (!sounding(c)) return; const main = V.clips.indexOf(c); if (main >= 0 && (!L || V.clips[L.i].el === c.el) && (!L || L.i !== main)) return; // shared element: only the piece being played decides
    const local = main >= 0 ? V.t - clipStart(main) : V.t - c.start; setVol(c.el, c.muted ? 0 : c.volume * fadeGain(local, len(c), c.fadeIn, c.fadeOut));
    c.el.preservesPitch = c.keepPitch; c.el.webkitPreservesPitch = c.keepPitch; c.el.mozPreservesPitch = c.keepPitch;
  });
  if (V.music) setVol(V.music.el, musicGain(V.t));
}
async function listenForSpeech() { // loudness of everything except the music, for ducking
  const parts = []; V.clips.forEach((c, i) => { if (c.kind === 'video' && !c.muted) parts.push({ c, start: clipStart(i) }); }); [...V.overlays, ...V.audios].forEach((c) => { if (sounding(c) && !c.muted) parts.push({ c, start: c.start }); });
  V._speech = speechCurve(await Promise.all(parts.map(async ({ c, start }) => ({ env: await envelopeOf(c.file), start, len: len(c), map: (t) => mediaAt(c, t) }))), total()); return V._speech;
}
function newItem(kind, name, extra) {
  return { id: newId(), kind, name, in: 0, volume: 1, muted: kind !== 'video', fit: 'cover', speed: 1, curve: CURVES.constant.pts.map((p) => p.slice()), curveId: 'constant',
    keepPitch: true, fadeIn: 0, fadeOut: 0, cut: newCut(), focus: newFocus(), file: null, grade: newGrade(), trans: { type: 'cut', dur: 0.6 }, base: { ...T0 }, keys: [], start: 0, blend: 'source-over', ...extra };
}
export async function mediaFromFile(f) {
  if (isImage(f)) { const url = URL.createObjectURL(f), el = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This picture format is not supported.')); i.src = url; }); return newItem('image', f.name, { el, url, file: f, dur: 600, out: 3 }); }
  if (isAudio(f) && !isVideo(f)) { const m = await openMedia(f, 'audio'); return newItem('audio', f.name, { ...m, dur: m.el.duration, out: m.el.duration, muted: false }); }
  const m = await openMedia(f, 'video'); return newItem('video', f.name, { ...m, dur: m.el.duration, out: m.el.duration });
}
async function addMedia(files, overlay = false) {
  for (const f of files) {
    try {
      const it = await mediaFromFile(f); if (!it) continue;
      if (it.kind === 'audio') { it.start = V.t; V.audios.push(it); V.sel = { type: 'aud', i: V.audios.length - 1 }; continue; }
      if (overlay) { it.start = V.t; it.muted = true; V.overlays.push(it); V.sel = { type: 'ov', i: V.overlays.length - 1 }; }
      else { V.clips.push(it); V.sel = { type: 'clip', i: V.clips.length - 1 }; }
      captureEnd(it);
    } catch (e) { if (e.message !== 'cancelled') toast(`${f.name}: ${e.message || 'could not be opened'}`, 6000); }
  }
  renderTracks(); syncPanel(); draw(true);
}
/** A still of the clip's last frame, for the transition into the next clip. One reader is shared per file. */
async function captureEnd(it, now = false) {
  if (it.kind === 'image') { it.endFrame = it.el; return; }
  if (it.kind === 'anim') { it.endFrame = animFrameAt(it, it.out - 0.001); return; }
  if (it.kind !== 'video') return; const want = Math.max(0, it.out - 0.05); if (it.endFrame && it._endAt === want) return;
  if (!now) { it.endFrame = null; const i = V.clips.indexOf(it), nx = V.clips[i + 1]; if (i >= 0 && (!nx || nx.trans.type === 'cut')) return; }
  const src = it.el; src._cap = (src._cap || Promise.resolve()).then(async () => {
    try {
      if (!src._capEl) { src._capEl = document.createElement('video'); src._capEl.src = it.file ? URL.createObjectURL(it.file) : it.url; src._capEl.muted = true; src._capEl.preload = 'auto'; await new Promise((ok, no) => { src._capEl.onloadeddata = ok; src._capEl.onerror = no; }); }
      const v = src._capEl; await new Promise((ok) => { v.onseeked = ok; v.currentTime = want; setTimeout(ok, 2500); });
      const c = document.createElement('canvas'); c.width = v.videoWidth || 2; c.height = v.videoHeight || 2; c.getContext('2d').drawImage(v, 0, 0); it.endFrame = c; it._endAt = want;
    } catch { /* the transition starts from black */ }
  }); return src._cap;
}
function animFrameAt(c, t) { let acc = 0; if (c.loop) t %= c.holds.reduce((a, h) => a + h, 0) / c.fps; for (let i = 0; i < c.frames.length; i++) { acc += c.holds[i] / c.fps; if (t < acc) return c.frames[i]; } return c.frames[c.frames.length - 1]; }

// ---------------------------------------------------------------- selection & panels
const listOf = (t) => (t === 'clip' ? V.clips : t === 'ov' ? V.overlays : t === 'aud' ? V.audios : V.texts);
const selItem = () => (V.sel ? listOf(V.sel.type)[V.sel.i] || null : null);
const selLocal = () => { const it = selItem(); if (!it) return 0; return V.sel.type === 'clip' ? V.t - clipStart(V.sel.i) : V.t - it.start; };

function bindItemControls() {
  const on = (id, fn, ev = 'input') => $(id).addEventListener(ev, (e) => { const it = selItem(); if (!it) return; fn(it, e.target.type === 'checkbox' ? e.target.checked : e.target.value); renderTracks(); draw(true); });
  on('#vi-in', (it, v) => { it.in = clamp(+v, 0, it.dur - 0.05); if (it.out <= it.in) it.out = Math.min(it.dur, it.in + 0.1); it._map = null; captureEnd(it); });
  on('#vi-out', (it, v) => { it.out = clamp(+v, it.in + 0.05, it.dur); it._map = null; captureEnd(it); });
  on('#vi-fit', (it, v) => (it.fit = v), 'change');
  on('#vi-vol', (it, v) => { it.volume = +v / 100; applyVolumes(); });
  on('#vi-mute', (it, v) => { it.muted = v; applyVolumes(); }, 'change');
  on('#vi-speed', (it, v) => { it.speed = clamp(+v, 0.25, 4); it._map = null; $('#vi-speed-v').textContent = it.speed.toFixed(2) + '×'; drawCurveEditor(); });
  on('#vi-curve', (it, v) => { it.curveId = v; if (CURVES[v].pts) it.curve = CURVES[v].pts.map((p) => p.slice()); else if (it.curve.length < 4) it.curve = [[0, 1], [0.33, 1], [0.66, 1], [1, 1]]; it._map = null; drawCurveEditor(); }, 'change');
  on('#vi-pitch', (it, v) => { it.keepPitch = v; applyVolumes(); }, 'change');
  on('#vi-trans-type', (it, v) => (it.trans.type = v), 'change');
  on('#vi-trans-dur', (it, v) => (it.trans.dur = clamp(+v, 0.1, 3)));
  on('#vi-start', (it, v) => (it.start = Math.max(0, +v)));
  on('#vi-blend', (it, v) => (it.blend = v), 'change');
  for (const k of ['x', 'y', 's', 'r', 'o']) on('#vk-' + k, (it, v) => setTransformValue(it, k, +v));
  const tp = (id, key, f = (v) => v) => on(id, (t, v) => (t[key] = f(v)));
  tp('#vt-text', 'text'); tp('#vt-font', 'font'); tp('#vt-size', 'size', Number); tp('#vt-color', 'color'); tp('#vt-stroke', 'stroke'); tp('#vt-strokew', 'strokeW', Number);
  tp('#vt-shadow', 'shadow'); tp('#vt-box', 'box'); tp('#vt-boxc', 'boxColor'); tp('#vt-align', 'align'); tp('#vt-end', 'end', Number); tp('#vt-anim', 'anim');
  $('#vt-start').addEventListener('input', (e) => { const t = selItem(); if (!t || V.sel.type !== 'text') return; t.start = Math.max(0, +e.target.value); t.end = Math.max(t.end, t.start + 0.2); renderTracks(); draw(); });
  $('#ve-music-vol').addEventListener('input', (e) => { if (V.music) { V.music.volume = +e.target.value / 100; applyVolumes(); } });
}
function setTransformValue(it, k, v) {
  const val = k === 'x' || k === 'y' || k === 's' || k === 'o' ? v / 100 : v;
  if (!it.keys.length) { it.base[k] = val; return; }
  const local = selLocal(); let key = it.keys.find((q) => Math.abs(q.t - local) < 0.05);
  if (!key) { key = { t: local, ...evalT(it, local) }; it.keys.push(key); it.keys.sort((a, b) => a.t - b.t); }
  key[k] = val;
}
const pickT = (k) => ({ x: k.x, y: k.y, s: k.s, r: k.r, o: k.o });
function evalT(it, local) {
  const K = it.keys;
  if (!K || !K.length) return { ...it.base };
  if (local <= K[0].t) return pickT(K[0]);
  if (local >= K[K.length - 1].t) return pickT(K[K.length - 1]);
  for (let i = 1; i < K.length; i++) if (local <= K[i].t) { const a = K[i - 1], b = K[i], u = ease((local - a.t) / Math.max(1e-6, b.t - a.t)); const o = {}; for (const k of ['x', 'y', 's', 'r', 'o']) o[k] = a[k] + (b[k] - a[k]) * u; return o; }
  return { ...it.base };
}
function syncPanel() {
  const it = selItem(), type = V.sel && V.sel.type;
  $('#ve-item').hidden = !it;
  if (it) {
    const show = (id, on) => ($(id).hidden = !on), aud = type === 'aud', media = type === 'clip' || type === 'ov' || aud;
    show('#vi-media', media); show('#vi-speedbox', media && it.kind !== 'image' && !it.math && !it.hud); show('#vi-transbox', type === 'clip' && V.sel.i > 0);
    show('#vi-ovbox', type === 'ov'); show('#vi-textbox', type === 'text'); show('#vi-audio', media && sounding(it)); show('#vi-motion', !aud); $('#vi-fit').closest('label').hidden = aud; show('#vi-trim', !it.full && !it.math && !it.hud);
    $('#vi-title').textContent = type === 'text' ? 'Text' : (aud ? 'Sound: ' : type === 'ov' ? 'B-roll / overlay: ' : 'Clip: ') + (it.name || '');
    if (media) {
      $('#vi-in').max = $('#vi-out').max = it.dur.toFixed(2); $('#vi-in').value = it.in.toFixed(2); $('#vi-out').value = it.out.toFixed(2);
      $('#vi-fit').value = it.fit; $('#vi-vol').value = Math.round(it.volume * 100); $('#vi-mute').checked = it.muted;
      $('#vi-speed').value = it.speed; $('#vi-speed-v').textContent = it.speed.toFixed(2) + '×'; $('#vi-curve').value = it.curveId; $('#vi-pitch').checked = it.keepPitch;
      $('#vi-trans-type').value = it.trans.type; $('#vi-trans-dur').value = it.trans.dur; $('#vi-start').value = it.start.toFixed(2); $('#vi-blend').value = it.blend;
      drawCurveEditor();
    }
    if (type === 'text') {
      const set = (id, v) => { const el = $(id); if (el.type === 'checkbox') el.checked = !!v; else el.value = v; };
      set('#vt-text', it.text); set('#vt-font', it.font); set('#vt-size', it.size); set('#vt-color', it.color); set('#vt-stroke', it.stroke); set('#vt-strokew', it.strokeW);
      set('#vt-shadow', it.shadow); set('#vt-box', it.box); set('#vt-boxc', it.boxColor); set('#vt-align', it.align); set('#vt-start', it.start.toFixed(2)); set('#vt-end', it.end.toFixed(2)); set('#vt-anim', it.anim);
      $('#vt-swatches').innerHTML = V.swatches.map((c) => `<button style="background:${esc(c)}" data-vsw="${esc(c)}" aria-label="Text colour ${esc(c)}"></button>`).join('');
    }
    syncTransformSliders();
  }
  VE.extra.panel && VE.extra.panel(it, type);
  const canClip = !!(it && (type === 'clip' || type === 'ov'));
  $('#lk-target').querySelector('option[value="item"]').disabled = !canClip;
  if (!canClip && V.lookTarget === 'item') V.lookTarget = 'video';
  $('#lk-target').value = V.lookTarget; syncLookPanel();
}
function syncTransformSliders() {
  const it = selItem(); if (!it) return;
  const T = evalT(it, selLocal());
  $('#vk-x').value = Math.round(T.x * 100); $('#vk-y').value = Math.round(T.y * 100); $('#vk-s').value = Math.round(T.s * 100); $('#vk-r').value = Math.round(T.r); $('#vk-o').value = Math.round(T.o * 100);
  $('#vk-count').textContent = it.keys.length ? `${it.keys.length} keyframe${it.keys.length > 1 ? 's' : ''}. Changing a slider sets a keyframe at the playhead.` : 'No keyframes: sliders change the whole item. Press "Add keyframe" to animate.';
}

// ---------------------------------------------------------------- look & effects panel
const lookGrade = () => (V.lookTarget === 'item' && selItem() && V.sel.type !== 'text' && V.sel.type !== 'aud' ? selItem().grade : V.grade);
function buildLookPanel() {
  $('#lk-adjust').innerHTML = ADJUST.map(([k, l, a, b]) => `<label class="row col">${l} <span class="val" id="lk-${k}-v"></span><input type="range" id="lk-${k}" min="${a}" max="${b}" value="0"></label>`).join('');
  $('#lk-effects').innerHTML = EFFECTS.map(([k, l]) => `<label class="row col">${l} <span class="val" id="lk-${k}-v"></span><input type="range" id="lk-${k}" min="0" max="100" value="0"></label>`).join('');
  for (const [k] of [...ADJUST, ...EFFECTS, ['amount']]) $('#lk-' + k).addEventListener('input', (e) => { lookGrade()[k] = +e.target.value; $('#lk-' + k + '-v').textContent = e.target.value; draw(true); });
  $('#lk-preset').addEventListener('change', async (e) => {
    const v = e.target.value, g = lookGrade();
    let ng;
    if (v.startsWith('my:')) { const s = V.myLooks.find((x) => x.name === v.slice(3)); ng = s ? { ...newGrade(), ...s.grade } : newGrade(); }
    else ng = applyPreset(g, v);
    if (V.lookTarget === 'item' && selItem()) selItem().grade = ng; else V.grade = ng;
    syncLookPanel(); draw(true);
    if (!gradingAvailable()) toast('Colour looks need WebGL, which this device or browser does not provide.', 6000);
  });
  $('#lk-target').addEventListener('change', (e) => { V.lookTarget = e.target.value; syncLookPanel(); });
  $('#lk-duoA').addEventListener('input', (e) => { lookGrade().duoA = e.target.value; draw(true); });
  $('#lk-duoB').addEventListener('input', (e) => { lookGrade().duoB = e.target.value; draw(true); });
}
function syncLookPanel() {
  const g = lookGrade();
  $('#lk-preset').innerHTML = lookOptions(V.myLooks);
  $('#lk-preset').value = g.preset && (LOOKS[g.preset] || g.preset.startsWith('my:')) ? g.preset : 'none';
  for (const [k] of [...ADJUST, ...EFFECTS, ['amount']]) { $('#lk-' + k).value = g[k]; $('#lk-' + k + '-v').textContent = g[k]; }
  $('#lk-duoA').value = g.duoA; $('#lk-duoB').value = g.duoB;
  $('#lk-desc').textContent = (LOOKS[g.preset]?.desc || '') + (g.lut ? ` · LUT: ${g.lut.name}` : '');
}
async function refreshMyLooks() {
  try {
    const items = await listProjects('look');
    V.myLooks = [];
    for (const it of items.slice(0, 80)) { try { const d = await loadProject('look', it.name); if (d && d.grade) V.myLooks.push({ name: it.name, grade: d.grade }); } catch { /* skip */ } }
  } catch { /* storage unavailable */ }
  syncLookPanel();
}

// ---------------------------------------------------------------- speed curve editor
let curveDrag = -1;
function setupCurveEditor() {
  const c = $('#vi-curve-ed');
  const pt = (e) => { const r = c.getBoundingClientRect(); return { u: clamp((e.clientX - r.left) / r.width, 0, 1), v: clamp(4 - ((e.clientY - r.top) / r.height) * 4, 0.1, 4) }; };
  c.addEventListener('pointerdown', (e) => {
    const it = selItem(); if (!it || !it.curve) return;
    const p = pt(e), sp = it.speed; let best = -1, bd = 0.1;
    it.curve.forEach((q, i) => { const d = Math.hypot(q[0] - p.u, (q[1] * sp - p.v) / 4); if (d < bd) { bd = d; best = i; } });
    if (best < 0) { const np = [p.u, p.v / sp]; it.curve.push(np); it.curve.sort((a, b) => a[0] - b[0]); best = it.curve.indexOf(np); }
    curveDrag = best; it.curveId = 'custom'; $('#vi-curve').value = 'custom'; try { c.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  c.addEventListener('pointermove', (e) => {
    const it = selItem(); if (curveDrag < 0 || !it) return;
    const p = pt(e), q = it.curve[curveDrag], n = it.curve.length;
    q[1] = +(p.v / it.speed).toFixed(3);
    if (curveDrag > 0 && curveDrag < n - 1) q[0] = clamp(p.u, it.curve[curveDrag - 1][0] + 0.02, it.curve[curveDrag + 1][0] - 0.02);
    it._map = null; drawCurveEditor(); renderTracks(); draw(true);
  });
  c.addEventListener('pointerup', () => (curveDrag = -1));
  c.addEventListener('dblclick', (e) => { const it = selItem(); if (!it) return; const p = pt(e); const i = it.curve.findIndex((q, j) => j > 0 && j < it.curve.length - 1 && Math.abs(q[0] - p.u) < 0.04); if (i > 0) { it.curve.splice(i, 1); it._map = null; drawCurveEditor(); } });
}
function drawCurveEditor() {
  const c = $('#vi-curve-ed'), x = c.getContext('2d'), it = selItem(), W = c.width, H = c.height;
  x.fillStyle = '#0d0c12'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#352f44'; x.lineWidth = 1;
  for (let v = 1; v < 4; v++) { const y = H - (v / 4) * H; x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); x.fillStyle = '#6d6585'; x.font = '10px system-ui'; x.fillText(v + '×', 3, y - 2); }
  if (!it || !it.curve) return;
  x.strokeStyle = '#ff7a59'; x.lineWidth = 2; x.beginPath();
  for (let i = 0; i <= 100; i++) { const u = i / 100, v = curveVal(it.curve, u) * it.speed; const px = u * W, py = H - (clamp(v, 0, 4) / 4) * H; i ? x.lineTo(px, py) : x.moveTo(px, py); }
  x.stroke();
  it.curve.forEach((q) => { x.fillStyle = '#fff'; x.beginPath(); x.arc(q[0] * W, H - (clamp(q[1] * it.speed, 0, 4) / 4) * H, 5, 0, 7); x.fill(); });
}

// ---------------------------------------------------------------- timeline UI
const keyMarks = (it, L) => (it.keys || []).map((k) => `<i class="kf" style="left:${clamp((k.t / L) * 100, 0, 100)}%"></i>`).join('');
const span = () => Math.max(total(), 1, ...V.overlays.filter((o) => !o.full).map((o) => o.start + len(o)), ...V.audios.map((o) => o.start + len(o)), ...V.texts.map((t) => t.end), V.clips.length ? 0 : 10);
function wave(c) { // waveform picture, redrawn only when the cut or speed changes
  if (!sounding(c) || !c.file) return ''; const key = [c.in, c.out, c.speed, JSON.stringify(c.curve)].join(); if (c._wk !== key) { c._wk = key; envelopeOf(c.file).then((env) => { c._wf = env ? waveformUrl(env, (u) => mediaAt(c, u * len(c))) : ''; if (c._wf) document.querySelectorAll(`[data-wid="${c.id}"]`).forEach((e) => (e.style.backgroundImage = `url(${c._wf})`)); }); } return c._wf ? `background-image:url(${c._wf});` : '';
}
function renderTracks() {
  const T = span(), isSel = (type, i) => V.sel?.type === type && V.sel.i === i, pos = (start, l) => `left:${(start / T) * 100}%;width:${Math.max(0.4, (l / T) * 100)}%`, grip = '<b class="grip l"></b><b class="grip r"></b>';
  const icon = (c) => (c.credit ? '🎞' : { video: '🎬', image: '🖼', anim: '✏️', math: '∑', hud: '📹', audio: '🎙' }[c.kind]), tags = (c) => `${c.speed !== 1 || c.curveId !== 'constant' ? ' ⏩' : ''}${!isNeutral(c.grade) ? ' 🎨' : ''}${c.cut.mode !== 'none' ? ' ✂' : ''}${c.focus.mode !== 'off' ? ' 🎯' : ''}`;
  const btn = (c, i, type, cls, label, start, l) => `<button class="${cls}" data-ve="${type}" data-i="${i}" data-wid="${c.id}" aria-pressed="${isSel(type, i)}" style="${sounding(c) ? wave(c) : ''}${pos(start, l)}" title="${esc(c.name || c.text || '')}">${grip}<span>${label}</span>${keyMarks(c, l)}</button>`;
  let at = 0; $('#ve-clips').innerHTML = V.clips.map((c, i) => { const l = len(c), h = btn(c, i, 'clip', `ve-clip ${c.kind}${c.placeholder ? ' ph' : ''}`, `${icon(c)} ${esc(c.name)} <small>${l.toFixed(1)}s${tags(c)}</small>`, at, l) + (i ? `<button class="ve-trans" data-ve="trans" data-i="${i}" style="left:${(at / T) * 100}%" title="Transition: ${esc(TRANSITIONS[c.trans.type])}" aria-label="Transition into clip ${i + 1}: ${esc(TRANSITIONS[c.trans.type])}">${c.trans.type === 'cut' ? '│' : '⇄'}</button>` : ''); at += l; return h; }).join('') || '<span class="hint">Add videos, pictures or your animation.</span>';
  $('#ve-ovs').innerHTML = V.overlays.map((o, i) => btn(o, i, 'ov', `ve-ov ${o.kind}`, `${icon(o)} ${esc(o.name)}${tags(o)}`, o.start, len(o))).join('') || '<span class="hint">Overlays: B-roll, drawings, maths, 3D, picture-in-picture.</span>';
  $('#ve-texts').innerHTML = V.texts.map((t, i) => btn(t, i, 'text', 've-text', `T ${esc(t.text.slice(0, 20))}`, t.start, t.end - t.start)).join('') || '<span class="hint">Titles.</span>';
  $('#ve-captrack').innerHTML = V.cues.length ? V.cues.map((c) => `<i class="cue" style="${pos(c.start, c.end - c.start)}" title="${esc(c.text)}"></i>`).join('') : '<span class="hint">No captions.</span>';
  $('#ve-auds').innerHTML = V.audios.map((o, i) => btn(o, i, 'aud', 've-aud', `${icon(o)} ${esc(o.name)}`, o.start, len(o))).join('') || '<span class="hint">Voice-over and sounds.</span>';
  $('#ve-musictrack').innerHTML = V.music ? `<span class="ve-music">🎵 ${esc(V.music.name)}</span>` : '<span class="hint">No music.</span>';
  rowHeights(); clock(); VE.extra.layers && VE.extra.layers(); VE.onChange && VE.onChange();
}
/** Overlapping overlays and titles get their own lines, so none hides another. */
function rowHeights() { for (const [id, list] of [['#ve-ovs', V.overlays], ['#ve-texts', V.texts], ['#ve-auds', V.audios]]) { const ends = [], el = $(id), L = (o) => (o.kind === 'text' ? o.end - o.start : len(o)); list.map((o, i) => [o, i]).sort((a, b) => a[0].start - b[0].start).forEach(([o, i]) => { let r = ends.findIndex((e) => e <= o.start + 0.01); if (r < 0) r = ends.push(0) - 1; ends[r] = o.start + L(o); const b = el.querySelector(`[data-i="${i}"]`); if (b) { b.style.top = r * 30 + 2 + 'px'; b.style.height = '27px'; } }); el.style.height = Math.max(1, ends.length) * 30 + 2 + 'px'; } }
function clock() {
  const T = span(); $('#ve-time').textContent = `${fmt(V.t)} / ${fmt(total())}`; if (total()) $('#ve-seek').value = Math.round((V.t / total()) * 1000);
  const h = $('#ve-head'), box = $('#ve-tracks'); h.style.left = `calc(var(--vl) + (100% - var(--vl)) * ${V.t / T})`;
  if (V.playing && V.zoom > 1) { const x = h.offsetLeft; if (x < box.scrollLeft + 60 || x > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = x - 100; }
}
export function setZoom(z) { V.zoom = clamp(z, 1, 40); const box = $('#ve-tracks'), h = $('#ve-head'); box.style.setProperty('--vz', V.zoom); $('#ve-zoom').value = Math.round(Math.log2(V.zoom) * 100); box.scrollLeft = h.offsetLeft - box.clientWidth / 2; }
/** Drag clips to reorder, drag overlays, titles and sounds in time, drag edges to trim, click empty space to move the playhead. */
function setupTimelineDrag() {
  const box = $('#ve-tracks'); let d = null;
  const secs = (e) => { const r = $('#ve-clips').getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * span(); };
  const snap = (t, me) => { const px = $('#ve-clips').getBoundingClientRect().width / span(), pts = [0, V.t, total()]; V.clips.forEach((_, i) => pts.push(clipStart(i))); [...V.overlays, ...V.audios].forEach((o) => o !== me && pts.push(o.start, o.start + len(o))); V.texts.forEach((o) => o !== me && pts.push(o.start, o.end)); const n = pts.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a)); return Math.abs(n - t) * px < 7 ? n : t; };
  box.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button[data-ve]'); if (e.button) return;
    if (!b) { if (e.target.closest('.ve-row')) { pause(); V.t = clamp(secs(e), 0, Math.max(0, total() - 0.01)); draw(true); syncTransformSliders(); d = { seek: true }; box.setPointerCapture(e.pointerId); } return; }
    const type = b.dataset.ve; if (type === 'trans') return; const it = listOf(type)[+b.dataset.i]; if (!it) return; const g = e.target.closest('.grip');
    d = { b, type, i: +b.dataset.i, it, x: e.clientX, t0: secs(e), edge: g ? (g.classList.contains('l') ? 'l' : 'r') : '', start: it.start, end: it.end, in: it.in, out: it.out, len: it.kind === 'text' ? it.end - it.start : len(it), id: e.pointerId, live: false };
  });
  box.addEventListener('pointermove', (e) => {
    if (!d) return; if (d.seek) { V.t = clamp(secs(e), 0, Math.max(0, total() - 0.01)); return draw(true); }
    if (!d.live) { if (Math.abs(e.clientX - d.x) < 5) return; d.live = true; box.setPointerCapture(d.id); d.b.classList.add('drag'); pause(); }
    const dt = secs(e) - d.t0, it = d.it;
    if (d.edge && !it.full) {
      if (it.kind === 'text') { if (d.edge === 'l') it.start = clamp(snap(d.start + dt, it), 0, it.end - 0.2); else it.end = Math.max(it.start + 0.2, snap(d.end + dt, it)); }
      else { const k = (d.out - d.in) / d.len; it._map = null; if (d.edge === 'r') { const t = d.type === 'clip' ? dt : snap(d.start + d.len + dt, it) - d.start - d.len; it.out = clamp(d.out + t * k, it.in + 0.05, it.dur); } else { const t = d.type === 'clip' ? dt : snap(d.start + dt, it) - d.start; if (it.kind === 'image' || it.math || it.hud || it.loop) { if (d.type !== 'clip') it.start = clamp(d.start + t, 0, d.start + d.len - 0.1); it.out = Math.max(0.1, d.out - t); } else { it.in = clamp(d.in + t * k, 0, it.out - 0.05); if (d.type !== 'clip') it.start = Math.max(0, d.start + (it.in - d.in) / k); } } }
      d.b.style.width = ((it.kind === 'text' ? it.end - it.start : len(it)) / span()) * 100 + '%'; if (d.type !== 'clip') d.b.style.left = (it.start / span()) * 100 + '%';
    } else if (d.type === 'clip') { // reorder
      d.b.style.transform = `translateX(${e.clientX - d.x}px)`; const t = secs(e); let to = V.clips.length - 1, acc = 0; for (let i = 0; i < V.clips.length; i++) { const l = len(V.clips[i]); if (t < acc + l / 2 + (i >= d.i ? l / 2 : 0)) { to = i; break; } acc += l; } d.to = to;
      box.querySelectorAll('.ve-clip').forEach((c) => c.classList.toggle('drop', +c.dataset.i === to && to !== d.i));
    } else if (!it.full) { const a = snap(d.start + dt, it), b2 = snap(d.start + dt + d.len, it) - d.len, st = Math.max(0, Math.abs(a - d.start - dt) > 1e-6 ? a : b2); if (it.kind === 'text') it.end = st + d.len; it.start = st; d.b.style.left = (st / span()) * 100 + '%'; }
    draw(true);
  });
  const up = () => { const q = d; d = null; if (!q || q.seek || !q.live) return; if (q.type === 'clip' && !q.edge && q.to !== undefined && q.to !== q.i) { const [c] = V.clips.splice(q.i, 1); V.clips.splice(q.to, 0, c); V.sel = { type: 'clip', i: q.to }; } else V.sel = { type: q.type, i: q.i }; if (q.edge && q.it.kind !== 'text') captureEnd(q.it); box.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); }, { capture: true, once: true }); setTimeout(() => {}, 0); renderTracks(); syncPanel(); draw(true); };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(V.zoom * (e.deltaY < 0 ? 1.25 : 0.8)); } }, { passive: false });
}

// ---------------------------------------------------------------- drawing
function drawMedia(ctx, it, src, local, extra = {}) {
  if (!src) return;
  const iw = src.videoWidth || src.naturalWidth || src.width, ih = src.videoHeight || src.naturalHeight || src.height; if (!iw || !ih) return;
  const gw = Math.min(iw, 1920), gh = Math.max(1, Math.round((ih * gw) / iw));
  if (it.focus.mode !== 'off' || (V.peaking && V.sel && selItem() === it && !V.recording)) src = applyFocus(src, it, gw, gh, V.peaking && !V.recording);
  if (it.cut.mode !== 'none') src = applyCut(src, it.cut, gw, gh);
  if (!isNeutral(it.grade)) src = applyGrade(src, it.grade, gw, gh, V.t);
  const T = evalT(it, local);
  let dw = V.w, dh = V.h;
  if (it.fit !== 'stretch') { const s = it.fit === 'cover' ? Math.max(V.w / iw, V.h / ih) : Math.min(V.w / iw, V.h / ih); dw = iw * s; dh = ih * s; }
  ctx.save();
  ctx.globalAlpha *= T.o * (extra.alpha ?? 1);
  if (it.blend && it.blend !== 'source-over') ctx.globalCompositeOperation = it.blend;
  if (extra.blur) ctx.filter = `blur(${extra.blur}px)`;
  ctx.translate(V.w / 2 + T.x * V.w + (extra.dx || 0), V.h / 2 + T.y * V.h + (extra.dy || 0));
  ctx.rotate(((T.r + (extra.rot || 0)) * Math.PI) / 180); ctx.scale(T.s * (extra.k || 1), T.s * (extra.k || 1));
  ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}
function mathFrame(it, local) {
  if (!it._c) return null; const c = (it._mc ||= document.createElement('canvas')); if (c.width !== V.w || c.height !== V.h) { c.width = V.w; c.height = V.h; }
  const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); drawScript(x, c.width, c.height, { c: it._c, style: it.math.style, times: it.math.times }, Math.min(local, it.out - 0.001)); return c;
}
function hudFrame(it, local) {
  const c = (it._mc ||= document.createElement('canvas')); if (c.width !== V.w || c.height !== V.h) { c.width = V.w; c.height = V.h; }
  const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); it._boxes = drawHud(x, c.width, c.height, it.hud, Math.max(0, local), len(it)); return c;
}
const srcOf = (it, local) => (it.hud ? hudFrame(it, local) : it.kind === 'math' ? mathFrame(it, local) : V.offline && it.kind === 'video' ? it._frame : it.kind === 'anim' ? animFrameAt(it, mediaAt(it, local)) : it.el);
function drawTransition(prev, cur, curLocal, p) {
  const W = V.w, H = V.h, type = cur.trans.type, prevSrc = prev.endFrame || null, prevLocal = len(prev);
  const P = (ex) => drawMedia(cx, prev, prevSrc, prevLocal, ex), C = (ex) => drawMedia(cx, cur, srcOf(cur, curLocal), curLocal, ex);
  const clip = (fn, d) => { cx.save(); cx.beginPath(); fn(); cx.clip(); d(); cx.restore(); };
  switch (type) {
    case 'crossfade': P(); C({ alpha: p }); break;
    case 'fadeblack': case 'fadewhite': { const col = type === 'fadeblack' ? '0,0,0' : '255,255,255'; if (p < 0.5) { P(); cx.fillStyle = `rgba(${col},${p * 2})`; } else { C(); cx.fillStyle = `rgba(${col},${(1 - p) * 2})`; } cx.fillRect(0, 0, W, H); break; }
    case 'slideleft': P(); C({ dx: (1 - p) * W }); break;
    case 'slideright': P(); C({ dx: -(1 - p) * W }); break;
    case 'slideup': P(); C({ dy: (1 - p) * H }); break;
    case 'slidedown': P(); C({ dy: -(1 - p) * H }); break;
    case 'pushleft': P({ dx: -p * W }); C({ dx: (1 - p) * W }); break;
    case 'pushright': P({ dx: p * W }); C({ dx: -(1 - p) * W }); break;
    case 'pushup': P({ dy: -p * H }); C({ dy: (1 - p) * H }); break;
    case 'pushdown': P({ dy: p * H }); C({ dy: -(1 - p) * H }); break;
    case 'wipeleft': P(); clip(() => cx.rect(W * (1 - p), 0, W * p, H), C); break;
    case 'wiperight': P(); clip(() => cx.rect(0, 0, W * p, H), C); break;
    case 'wipeup': P(); clip(() => cx.rect(0, H * (1 - p), W, H * p), C); break;
    case 'wipedown': P(); clip(() => cx.rect(0, 0, W, H * p), C); break;
    case 'zoomin': P({ k: 1 + p * 1.5, alpha: 1 - p }); C({ k: 0.6 + 0.4 * p, alpha: p }); break;
    case 'zoomout': P({ k: 1 - p * 0.6, alpha: 1 - p }); C({ k: 1.6 - 0.6 * p, alpha: p }); break;
    case 'iris': P(); clip(() => cx.arc(W / 2, H / 2, (p * Math.hypot(W, H)) / 2, 0, Math.PI * 2), C); break;
    case 'blur': P({ blur: p * 30 }); C({ blur: (1 - p) * 30, alpha: p }); break;
    case 'spin': P({ rot: p * 180, k: Math.max(0.01, 1 - p), alpha: 1 - p * 0.5 }); C({ rot: (1 - p) * -180, k: Math.max(0.01, p), alpha: p }); break;
    case 'glitch': {
      (p < 0.5 ? P : C)();
      for (let i = 0; i < 10; i++) { if (Math.random() > 0.6) continue; const y = Math.random() * H, h = Math.random() * H * 0.08, dx = (Math.random() - 0.5) * W * 0.15 * (1 - Math.abs(p - 0.5) * 2); clip(() => cx.rect(0, y, W, h), () => (p < 0.5 ? C : P)({ dx })); }
      break;
    }
    default: C();
  }
}
function locate(t) { let acc = 0; for (let i = 0; i < V.clips.length; i++) { const L = len(V.clips[i]); if (t < acc + L || i === V.clips.length - 1) return { i, local: clamp(t - acc, 0, L) }; acc += L; } return null; }
function textBox(t) {
  cx.font = `${t.size}px "${t.font}", ${t.font}, system-ui`;
  const lines = t.text.split('\n'), w = Math.max(1, ...lines.map((l) => cx.measureText(l).width)), h = lines.length * t.size * 1.15;
  const x = t.x * V.w, y = t.y * V.h, left = t.align === 'left' ? x : t.align === 'right' ? x - w : x - w / 2;
  return { w, h, x, y, left, top: y - h / 2 };
}
function drawText(t, now) {
  if (now < t.start || now > t.end || !t.text) return;
  const live = V.playing || V.recording, anow = live ? now : Math.max(now, Math.min(t.end - 0.41, t.start + 0.41));
  const k = Math.min(1, (anow - t.start) / 0.4), out = Math.min(1, (t.end - anow) / 0.4);
  let alpha = 1, scale = 1, dy = 0, text = t.text;
  if (t.anim === 'fade') alpha = Math.min(k, out);
  if (t.anim === 'pop') { scale = k < 1 ? 0.6 + 0.5 * Math.sin(k * Math.PI * 0.75) : 1; alpha = Math.min(1, k * 2, out); }
  if (t.anim === 'slide') { dy = (1 - k) * t.size; alpha = Math.min(k, out); }
  if (t.anim === 'type' && live) text = t.text.slice(0, Math.ceil(t.text.length * Math.min(1, (now - t.start) / Math.max(0.3, (t.end - t.start) * 0.5))));
  const T = evalT(t, now - t.start), b = textBox(t);
  cx.save(); cx.globalAlpha = alpha * T.o;
  cx.translate(b.x + T.x * V.w, b.y + T.y * V.h + dy); cx.rotate((T.r * Math.PI) / 180); cx.scale(scale * T.s, scale * T.s); cx.translate(-b.x, -b.y);
  cx.font = `${t.size}px "${t.font}", ${t.font}, system-ui`; cx.textAlign = t.align; cx.textBaseline = 'middle';
  if (t.box) { cx.fillStyle = t.boxColor; const pad = t.size * 0.3; cx.fillRect(b.left - pad, b.top - pad * 0.6, b.w + pad * 2, b.h + pad * 1.2); }
  text.split('\n').forEach((l, i) => {
    const y = b.top + t.size * 1.15 * (i + 0.5);
    if (t.shadow) { cx.shadowColor = 'rgba(0,0,0,.55)'; cx.shadowBlur = t.size * 0.15; cx.shadowOffsetY = t.size * 0.05; }
    if (t.strokeW > 0) { cx.lineJoin = 'round'; cx.lineWidth = t.strokeW; cx.strokeStyle = t.stroke; cx.strokeText(l, b.x, y); }
    cx.shadowColor = 'transparent'; cx.fillStyle = t.color; cx.fillText(l, b.x, y);
  });
  if (!live && V.sel?.type === 'text' && V.texts[V.sel.i] === t) { cx.setLineDash([12, 8]); cx.lineWidth = 3; cx.strokeStyle = '#ff7a59'; cx.strokeRect(b.left - 12, b.top - 12, b.w + 24, b.h + 24); }
  cx.restore();
}
function capSettings() { const c = V.cap, st = CAPTION_STYLES[c.style]; return { style: c.style, font: c.font, sizeMul: c.sizeMul, pos: c.pos ?? st.pos, color: c.color || st.color, hl: c.hl || st.hl, upper: c.upper ?? st.upper }; }
/** Layers from bottom to top. New overlays go above the video and below the titles. */
export function layerOrder() {
  const ids = ['main', ...V.overlays.map((o) => 'ov:' + o.id), ...V.texts.map((t) => 'tx:' + t.id)]; V.order = V.order.filter((k) => ids.includes(k));
  for (const k of ids) if (!V.order.includes(k)) { if (k.startsWith('tx:')) V.order.push(k); else { let i = V.order.length; while (i > 0 && V.order[i - 1].startsWith('tx:')) i--; V.order.splice(i, 0, k); } } return V.order;
}
let mainC = null;
function drawMain(L, seek) {
  const c = V.clips[L.i]; if (c.kind === 'video' && seek && !V.playing && !V.offline) seekEl(c.el, mediaAt(c, L.local));
  if (L.i > 0 && c.trans.type !== 'cut' && L.local < c.trans.dur) { if (V.clips[L.i - 1].kind === 'video' && !V.clips[L.i - 1].endFrame && !V.offline) captureEnd(V.clips[L.i - 1], true); drawTransition(V.clips[L.i - 1], c, L.local, ease(L.local / c.trans.dur)); } else drawMedia(cx, c, srcOf(c, L.local), L.local);
  if (c.placeholder && !V.recording) { cx.save(); cx.font = `600 ${Math.min(V.w, V.h) / 20}px system-ui`; cx.textAlign = 'center'; cx.fillStyle = 'rgba(255,255,255,.85)'; cx.fillText(c.missing ? `Missing: ${c.name}` : `${c.name}: select it, then Replace media`, V.w / 2, V.h * 0.94); cx.restore(); }
}
/** The main video can sit inside a smaller, cropped or rounded frame. */
export function frameRect() { const f = V.frame, [a, b] = f.crop === 'none' ? [V.w, V.h] : f.crop.split(':').map(Number), k = Math.min(V.w / a, V.h / b); return [a * k, b * k]; }
function drawMainFramed(L, seek) {
  const f = V.frame; if (f.s === 1 && !f.x && !f.y && !f.r && f.crop === 'none' && !f.round && !f.border) return drawMain(L, seek);
  mainC ||= document.createElement('canvas'); if (mainC.width !== V.w || mainC.height !== V.h) { mainC.width = V.w; mainC.height = V.h; } const back = cx; cx = mainC.getContext('2d'); cx.clearRect(0, 0, V.w, V.h); try { drawMain(L, seek); } finally { cx = back; }
  const [w, h] = frameRect(), rr = (f.round / 100) * Math.min(w, h) * 0.5; cx.save(); cx.translate(V.w / 2 + (f.x / 100) * V.w, V.h / 2 + (f.y / 100) * V.h); cx.rotate((f.r * Math.PI) / 180); cx.scale(f.s, f.s); cx.beginPath(); cx.roundRect(-w / 2, -h / 2, w, h, rr);
  cx.save(); cx.clip(); cx.drawImage(mainC, -V.w / 2, -V.h / 2); cx.restore(); if (f.border) { cx.lineWidth = f.border; cx.strokeStyle = f.borderColor; cx.stroke(); } cx.restore();
}
function draw(seek = false) {
  cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; cx.filter = 'none';
  cx.fillStyle = V.bg; cx.fillRect(0, 0, V.w, V.h); const L = locate(V.t), order = layerOrder(), lastPic = order.reduce((a, k, i) => (k.startsWith('tx:') ? a : i), 0);
  order.forEach((k, i) => {
    if (!V.hide.includes(k)) {
      if (k === 'main') { if (L) drawMainFramed(L, seek); else if (!V.overlays.length) { cx.fillStyle = '#6d6585'; cx.font = `${V.h / 18}px system-ui`; cx.textAlign = 'center'; cx.fillText('Add clips to start editing', V.w / 2, V.h / 2); } }
      else if (k.startsWith('tx:')) drawText(V.texts.find((t) => 'tx:' + t.id === k), V.t);
      else if (k !== V._skip) { const o = V.overlays.find((q) => 'ov:' + q.id === k), local = V.t - o.start; if (local >= 0 && local <= len(o)) { if (o.kind === 'video' && seek && !V.playing && !V.offline) seekEl(o.el, mediaAt(o, local)); drawMedia(cx, o, srcOf(o, local), local); } }
    }
    if (i === lastPic && !isNeutral(V.grade)) { const g = applyGrade(cv, V.grade, V.w, V.h, V.t); if (g !== cv) { cx.globalCompositeOperation = 'copy'; cx.drawImage(g, 0, 0); cx.globalCompositeOperation = 'source-over'; } }
  });
  if (V.showCaps && V.cues.length) drawCaption(cx, V.w, V.h, V.cues, V.t, capSettings());
  if (V.offline) return; if (!V.recording && V.guide !== 'off') drawSafeZone(cx, V.w, V.h, V.guide, Math.max(2, V.w / 600)); if (!V.recording && !V.playing && VE.extra.guides) VE.extra.guides(cx);
  clock(); if (onFrame) onFrame();
}
function seekEl(el, t) { if (Math.abs(el.currentTime - t) > 0.04) { el.currentTime = t; el.onseeked = () => { el.onseeked = null; if (!V.playing) draw(); }; } }

// ---------------------------------------------------------------- playback
let curIdx = -1;
function startClip(i, local) {
  V.clips.forEach((c, j) => { if (j !== i && c.kind === 'video' && c.el !== V.clips[i].el && !c.el.paused) c.el.pause(); });
  curIdx = i; const c = V.clips[i];
  if (c.kind === 'video') { routeAudio(c.el); const at = mediaAt(c, local); if (Math.abs(c.el.currentTime - at) > 0.03) c.el.currentTime = at; c.el.playbackRate = rateAt(c, local); c.el.play().catch(() => {}); }
}
function syncOverlays() {
  [...V.overlays, ...V.audios].forEach((o) => {
    if (!sounding(o)) return;
    const local = V.t - o.start, active = local >= 0 && local <= len(o);
    if (!active) { if (!o.el.paused) o.el.pause(); return; }
    routeAudio(o.el); const m = mediaAt(o, local);
    o.el.playbackRate = rateAt(o, local);
    if (o.el.paused) { o.el.currentTime = m; o.el.play().catch(() => {}); } else if (Math.abs(o.el.currentTime - m) > 0.3) o.el.currentTime = m;
  });
}
function play(onEnd) {
  if (!V.clips.length) return toast('Add a clip first.');
  if (V.t >= total() - 0.05) V.t = 0;
  ensureAudio(); audioCtx && audioCtx.resume();
  V.playing = true; $('#ve-play').textContent = '⏸';
  const L = locate(V.t); startClip(L.i, L.local); applyVolumes();
  if (V.music && (V.music.duck ?? 70) > 0) listenForSpeech().catch(() => {}); else V._speech = null;
  if (V.music) { routeAudio(V.music.el); V.music.el.loop = true; applyVolumes(); V.music.el.currentTime = V.t % (V.music.el.duration || 1e9); V.music.el.play().catch(() => {}); }
  lastTs = performance.now();
  const step = (ts) => {
    if (!V.playing) return;
    const c = V.clips[curIdx], start = clipStart(curIdx);
    if (c.kind === 'video' && c.el.seeking) { lastTs = ts; raf = requestAnimationFrame(step); return; } // jumping to the next piece of the same file
    if (c.kind === 'video') { const local = localFromMedia(c, Math.max(c.in, c.el.currentTime)); V.t = start + local; c.el.playbackRate = rateAt(c, local); }
    else V.t += (ts - lastTs) / 1000;
    lastTs = ts;
    if (V.t - start >= len(c) - 0.02 || (c.kind === 'video' && !c.el.seeking && (c.el.ended || c.el.currentTime >= c.out - 0.01))) {
      if (curIdx + 1 < V.clips.length) { V.t = start + len(c); startClip(curIdx + 1, 0); }
      else { V.t = total(); pause(); draw(); onEnd && onEnd(); return; }
    }
    syncOverlays(); applyVolumes(); draw();
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
function pause() {
  V.playing = false; cancelAnimationFrame(raf); $('#ve-play').textContent = '▶';
  [...V.clips, ...V.overlays, ...V.audios].forEach((c) => sounding(c) && c.el.pause()); VE.extra.paused && VE.extra.paused(); if (V.music) V.music.el.pause();
}

// ---------------------------------------------------------------- canvas drag
function setupCanvasDrag() {
  let drag = null;
  const toC = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * (V.w / r.width), y: (e.clientY - r.top) * (V.h / r.height) }; };
  cv.addEventListener('pointerdown', (e) => {
    const p = toC(e), own = VE.extra.grab && VE.extra.grab(p); if (own) { pause(); drag = { kind: 'own', own }; try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ } return; }
    for (let i = V.texts.length - 1; i >= 0; i--) {
      const t = V.texts[i]; if (V.t < t.start || V.t > t.end) continue; const b = textBox(t);
      if (p.x >= b.left - 20 && p.x <= b.left + b.w + 20 && p.y >= b.top - 20 && p.y <= b.top + b.h + 20) { select({ type: 'text', i }); drag = { kind: 'text', t, dx: p.x - t.x * V.w, dy: p.y - t.y * V.h }; break; }
    }
    if (!drag && V.sel && V.sel.type === 'ov') { const o = V.overlays[V.sel.i]; const T = evalT(o, V.t - o.start); drag = { kind: 'ov', o, sx: p.x, sy: p.y, x0: T.x, y0: T.y }; }
    if (drag) try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return; const p = toC(e); if (drag.kind === 'own') return drag.own.move(p);
    if (drag.kind === 'text') { drag.t.x = clamp((p.x - drag.dx) / V.w, 0, 1); drag.t.y = clamp((p.y - drag.dy) / V.h, 0, 1); }
    else { setTransformValue(drag.o, 'x', (drag.x0 + (p.x - drag.sx) / V.w) * 100); setTransformValue(drag.o, 'y', (drag.y0 + (p.y - drag.sy) / V.h) * 100); syncTransformSliders(); }
    draw(true);
  });
  cv.addEventListener('pointerup', () => { if (drag?.kind === 'own') drag.own.up(); else if (drag) renderTracks(); drag = null; });
}
function select(sel) { pause(); V.sel = sel; if (sel && sel.type !== 'text') V.lookTarget = V.lookTarget === 'item' ? 'item' : V.lookTarget; renderTracks(); syncPanel(); draw(true); }

// ---------------------------------------------------------------- captions
function bindCaptionControls() {
  const set = (id, fn, ev = 'input') => $(id).addEventListener(ev, (e) => { fn(e.target.type === 'checkbox' ? e.target.checked : e.target.value); draw(); });
  set('#cap-style', (v) => { V.cap.style = v; V.cap.pos = null; V.cap.color = ''; V.cap.hl = ''; V.cap.upper = null; syncCapControls(); }, 'change');
  set('#cap-font', (v) => (V.cap.font = v), 'change');
  set('#cap-size', (v) => (V.cap.sizeMul = +v / 100));
  set('#cap-pos', (v) => (V.cap.pos = +v / 100));
  set('#cap-color', (v) => (V.cap.color = v));
  set('#cap-hl', (v) => (V.cap.hl = v));
  set('#cap-upper', (v) => (V.cap.upper = v), 'change');
  set('#cap-show', (v) => (V.showCaps = v), 'change');
  set('#cap-model', (v) => { V.cap.model = v; refreshModelStatus(); }, 'change');
  set('#cap-lang', (v) => (V.cap.lang = v), 'change');
  $('#cap-list').addEventListener('input', (e) => {
    const i = +e.target.dataset.cue; if (!Number.isFinite(i)) return; const c = V.cues[i];
    if (e.target.dataset.f === 'text') { const ws = e.target.value.trim().split(/\s+/).filter(Boolean), d = (c.end - c.start) / Math.max(1, ws.length); c.text = ws.join(' '); c.words = ws.map((w, k) => ({ w, s: c.start + k * d, e: c.start + (k + 1) * d })); }
    else { c[e.target.dataset.f] = +e.target.value; c.words.forEach((w, k) => { const d = (c.end - c.start) / c.words.length; w.s = c.start + k * d; w.e = w.s + d; }); }
    renderTracks(); draw();
  });
  syncCapControls();
}
function syncCapControls() {
  const s = capSettings();
  $('#cap-style').value = V.cap.style; $('#cap-size').value = Math.round(V.cap.sizeMul * 100); $('#cap-pos').value = Math.round(s.pos * 100);
  $('#cap-color').value = s.color.startsWith('#') ? s.color : '#ffffff'; $('#cap-hl').value = (s.hl || '#ffe14d').startsWith('#') ? s.hl || '#ffe14d' : '#ffe14d'; $('#cap-upper').checked = !!s.upper;
}
function renderCueList() {
  $('#cap-list').innerHTML = V.cues.map((c, i) => `<div class="cue-row"><input type="number" step="0.1" data-cue="${i}" data-f="start" value="${c.start.toFixed(2)}" aria-label="Start"><input type="number" step="0.1" data-cue="${i}" data-f="end" value="${c.end.toFixed(2)}" aria-label="End"><input type="text" data-cue="${i}" data-f="text" value="${esc(c.text)}" aria-label="Caption text"></div>`).join('') || '<p class="hint">No captions yet.</p>';
}
async function refreshModelStatus() {
  const m = CAPTION_MODELS.find((x) => x.id === V.cap.model), st = await modelStatus(V.cap.model);
  $('#cap-status').textContent = `${m.note} ${st.downloaded ? '✅ Downloaded and ready (works offline).' : '⬇ Not downloaded yet.'}`;
}
async function generateCaptions() {
  const clips = V.clips.filter((c) => c.kind === 'video' && !c.muted);
  if (!clips.length) return toast('Add a video clip with sound first.');
  const prog = $('#cap-progress'); prog.hidden = false; prog.value = 0;
  try {
    toast('Preparing the caption model…', 4000);
    await loadModel(V.cap.model, (p) => { prog.value = Math.round(p * 100); });
    refreshModelStatus();
    const all = [];
    for (const c of clips) {
      const i = V.clips.indexOf(c), start = clipStart(i);
      toast(`Listening to "${c.name}"…`, 60000);
      const samples = await decodeAudio(c.url, c.in, c.out);
      const words = await transcribe(V.cap.model, samples, V.cap.lang);
      words.forEach((w) => all.push({ w: w.w, s: start + localFromMedia(c, c.in + w.s), e: start + localFromMedia(c, Math.min(c.out, c.in + w.e)) }));
    }
    const st = CAPTION_STYLES[V.cap.style];
    V.cues = wordsToCues(all.filter((w) => w.w && !/^\[.*\]$/.test(w.w)), V.cap.words || st.words);
    renderCueList(); renderTracks(); draw();
    toast(`Made ${V.cues.length} captions. Check and fix any words in the list.`, 6000);
  } catch (e) { toast('Captioning failed: ' + (e.message || e), 8000); }
  prog.hidden = true;
}

// ---------------------------------------------------------------- export
async function exportDialog() {
  if (!V.clips.length) return toast('Add a clip first.');
  if (typeof MediaRecorder === 'undefined') return toast('This device cannot record video.');
  const cur = V.platform || '';
  const r = await dialog(`<h2>Export</h2>
    <label class="field">What to export <select id="vx-mode">
      <option value="single">This video (${V.w} × ${V.h})</option>
      <option value="bundle">Bundle for several socials (one ZIP)</option>
      <option value="still">Still image of the current frame (PNG)</option></select></label>
    <div class="grid2">
      <label class="field">Quality <select id="vx-q"><option value="low">Low (small file)</option><option value="medium">Medium</option><option value="high" selected>High (recommended)</option><option value="max">Maximum</option></select></label>
      <label class="field">Format <select id="vx-f"><option value="mp4">MP4 (best for socials)</option><option value="webm">WebM</option></select></label>
    </div>
    <label class="field" data-vx="single bundle">How <select id="vx-how"><option value="fast">Fast and exact: every frame drawn (recommended)</option><option value="live">Record while it plays (fallback)</option></select></label>
    <div data-vx="bundle" hidden>
      <p class="hint">Tick every platform you post to. All versions are made in one pass.</p>
      ${platformChecklist(cur ? [cur] : ['yt', 'tiktok', 'reels'])}
      <label class="field">Fit to other shapes <select id="vx-reframe"><option value="blur">Fit with blurred background (recommended)</option><option value="fill">Crop to fill</option><option value="fit">Letterbox (black bars)</option></select></label>
      <label class="row"><input type="checkbox" id="vx-covers" checked> Also make a cover image for each platform (from the current frame)</label>
      <label class="row"><input type="checkbox" id="vx-srt" checked> Include captions as .srt and .vtt files</label>
    </div>
    <label class="field" data-vx="still bundle">Image DPI <select id="vx-dpi">${DPI.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
    <p class="hint" id="vx-note"></p>`,
    [{ label: 'Cancel', value: false }, { label: 'Export', value: true, primary: true }], {
      onOpen: (b) => {
        const upd = () => {
          const m = b.querySelector('#vx-mode').value; b.querySelectorAll('[data-vx]').forEach((el) => (el.hidden = !el.dataset.vx.split(' ').includes(m)));
          const p = PLATFORMS.find((x) => x.id === V.platform);
          b.querySelector('#vx-note').textContent = m === 'single' ? `${p ? `${p.label}: ${p.note}` : 'Custom size.'} Length ${fmt(total())}. Keep this screen open while it exports.` : m === 'bundle' ? 'Each platform gets its recommended size, frame rate and bitrate. A README with the specs is included.' : '';
        };
        b.querySelector('#vx-mode').addEventListener('change', upd); upd();
      },
    });
  if (r.value !== true) return;
  const g = (s) => r.el.querySelector(s).value;
  const mode = g('#vx-mode'), q = g('#vx-q'), fmtPref = g('#vx-f'), dpi = +g('#vx-dpi');
  const prevSel = V.sel;
  if (mode === 'still') { V.sel = null; V.recording = true; draw(true); const bytes = pngWithDpi(await blobToBytes(await canvasToBlob(cv)), dpi); V.recording = false; V.sel = prevSel; draw(); return toast(await exportFile(`frame-${V.w}x${V.h}-${dpi}dpi.png`, new Blob([bytes], { type: 'image/png' }), 'image/png')); }
  const ids = mode === 'bundle' ? [...r.el.querySelectorAll('input[name="plat"]:checked')].map((i) => i.value) : [];
  if (mode === 'bundle' && !ids.length) return toast('Tick at least one platform.');
  const pp = PLATFORMS.find((x) => x.id === V.platform);
  const targets = mode === 'bundle'
    ? ids.map((id) => { const p = PLATFORMS.find((x) => x.id === id); return { id, w: p.w, h: p.h, fps: p.fps, bps: p.mbps * 1e6 * QUALITY_MULT[q] }; })
    : [{ id: 'video', w: V.w, h: V.h, fps: pp ? pp.fps : 30, bps: (pp ? pp.mbps : 8 * (V.w * V.h) / (1920 * 1080)) * 1e6 * QUALITY_MULT[q] }];
  const reframeMode = mode === 'bundle' ? g('#vx-reframe') : 'fit';
  const mime = mimeFor(fmtPref); if (!mime) return toast('This device cannot record video.');
  if (g('#vx-how') !== 'fast' && fmtPref === 'mp4' && !mime.startsWith('video/mp4')) toast('MP4 recording is not supported here, so the files will be WebM.', 4000);
  const files = [];
  V.sel = null; V.recording = true; draw(true);
  if (mode === 'bundle' && r.el.querySelector('#vx-covers').checked) {
    for (const t of targets) { const c = document.createElement('canvas'); c.width = t.w; c.height = t.h; reframe(c.getContext('2d'), cv, t.w, t.h, reframeMode); files.push({ name: `${t.id}/${t.id}-cover-${t.w}x${t.h}.png`, data: pngWithDpi(await blobToBytes(await canvasToBlob(c)), dpi) }); }
  }
  if (mode === 'bundle' && r.el.querySelector('#vx-srt').checked && V.cues.length) { files.push({ name: 'captions.srt', data: toSrt(V.cues) }); files.push({ name: 'captions.vtt', data: toVtt(V.cues) }); }
  const pack = async (blobs, type, ext) => {
    if (mode === 'single') return toast(await exportFile(`${V.name.replace(/[^\w -]+/g, '').trim() || 'video'}-${V.w}x${V.h}.${ext}`, blobs[0], type), 6000);
    for (let i = 0; i < targets.length; i++) files.push({ name: `${targets[i].id}/${targets[i].id}-${targets[i].w}x${targets[i].h}.${ext}`, data: await blobToBytes(blobs[i]) });
    files.push({ name: 'README.md', data: specsReadme(ids, `Cover images: ${dpi} DPI PNG. Reframing: ${reframeMode}.\n`) }); toast(await exportFile(`social-bundle-${Date.now()}.zip`, makeZip(files), 'application/zip'), 6000);
  };
  if (g('#vx-how') === 'fast') {
    let o = null; try { o = await VE.extra.fastExport(targets, fmtPref, reframeMode); } catch (e) { console.warn(e); toast('Fast export stopped: ' + (e.message || e) + '. Recording it instead…', 5000); } finally { V.recording = false; V.sel = prevSel; draw(true); }
    if (o && o.cancelled) return toast('Export cancelled.'); if (o) return pack(o.blobs, o.type, o.ext); V.sel = null; V.recording = true;
  }
  ensureAudio(); [...V.clips, ...V.overlays, ...V.audios].forEach((c) => sounding(c) && routeAudio(c.el)); if (V.music) routeAudio(V.music.el);
  const recs = targets.map((t) => {
    const c = document.createElement('canvas'); c.width = t.w; c.height = t.h;
    const stream = c.captureStream(t.fps);
    if (recDest) recDest.stream.getAudioTracks().forEach((a) => stream.addTrack(a.clone()));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(t.bps) }), chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    return { t, c, x: c.getContext('2d'), rec, chunks, done: new Promise((res) => (rec.onstop = res)) };
  });
  onFrame = () => recs.forEach((R) => { if (R.t.w === V.w && R.t.h === V.h) R.x.drawImage(cv, 0, 0); else reframe(R.x, cv, R.t.w, R.t.h, reframeMode); });
  pause(); V.t = 0; draw(true);
  await new Promise((res) => setTimeout(res, 400));
  recs.forEach((R) => R.rec.start(250));
  toast(`Recording${recs.length > 1 ? ' ' + recs.length + ' versions' : ''}… keep this screen open (${fmt(total())})`, total() * 1000 + 3000);
  await new Promise((res) => play(res));
  await new Promise((res) => setTimeout(res, 300));
  recs.forEach((R) => R.rec.stop()); await Promise.all(recs.map((R) => R.done));
  onFrame = null; V.recording = false; V.sel = prevSel; draw();
  const type = mime.split(';')[0], ext = type === 'video/mp4' ? 'mp4' : 'webm';
  return pack(recs.map((R) => new Blob(R.chunks, { type })), type, ext);
}

// ---------------------------------------------------------------- actions
const copyParts = (c) => ({ grade: { ...c.grade }, base: { ...c.base }, cut: { ...c.cut }, focus: { ...c.focus }, curve: c.curve ? c.curve.map((p) => p.slice()) : undefined });
export async function setMusic(f, volume) { const m = await openMedia(f, 'audio'); if (V.music) V.music.el.pause(); if (volume !== undefined) $('#ve-music-vol').value = volume * 100; V.music = { el: m.el, file: m.file, name: f.name, volume: +$('#ve-music-vol').value / 100, duck: 70, fadeIn: 0.5, fadeOut: 1.5 }; VE.extra.music && VE.extra.music(); renderTracks(); }
async function act(a, btn) {
  const it = selItem();
  switch (a) {
    case 'add': return addMedia(await pickFiles(VIDEO_ACCEPT + ',image/*,audio/*'));
    case 'addbroll': return addMedia(await pickFiles(VIDEO_ACCEPT + ',image/*'), true);
    case 'addanim': case 'addanimov': {
      const an = getAnim && getAnim(); if (!an || !an.frames.length) return toast('Your animation is empty.');
      const d = an.holds.reduce((s, h) => s + h, 0) / an.fps;
      const item = newItem('anim', an.name, { frames: an.frames, holds: an.holds, fps: an.fps, proj: an.proj, dur: d, out: d, fit: 'contain' });
      if (an.audio) VE.extra.addAnimSound(an.audio, a === 'addanimov' ? V.t : total());
      captureEnd(item);
      if (a === 'addanimov') { item.start = V.t; V.overlays.push(item); V.sel = { type: 'ov', i: V.overlays.length - 1 }; }
      else { V.clips.push(item); V.sel = { type: 'clip', i: V.clips.length - 1 }; }
      renderTracks(); syncPanel(); draw(true); return toast('Animation added.');
    }
    case 'music': { const f = await pickFile(AUDIO_ACCEPT); if (f) await setMusic(f); return; }
    case 'nomusic': if (V.music) { V.music.el.pause(); V.music = null; renderTracks(); } return;
    case 'clip': select({ type: 'clip', i: +btn.dataset.i }); V.t = clipStart(+btn.dataset.i) + 0.001; return draw(true);
    case 'trans': select({ type: 'clip', i: +btn.dataset.i }); V.t = clipStart(+btn.dataset.i); draw(true); $('#vi-transbox').scrollIntoView({ block: 'nearest' }); return;
    case 'aud': select({ type: 'aud', i: +btn.dataset.i }); return;
    case 'ov': { const i = +btn.dataset.i, o = V.overlays[i]; select({ type: 'ov', i }); if (V.t < o.start || V.t > o.start + len(o)) V.t = o.start; return draw(true); }
    case 'text': { const i = +btn.dataset.i, t = V.texts[i]; select({ type: 'text', i }); if (V.t < t.start || V.t > t.end) V.t = t.start; return draw(true); }
    case 'play': return V.playing ? pause() : play();
    case 'start': pause(); V.t = 0; renderTracks(); return draw(true);
    case 'addtext': {
      const d = getDesignedFont && getDesignedFont(), start = V.t;
      V.texts.push(newItem('text', 'Text', { text: 'Your title', font: d ? d.css : 'CD-BebasNeue', size: Math.round(Math.min(V.w, V.h) / 9), color: '#ffffff', stroke: '#000000', strokeW: Math.round(Math.min(V.w, V.h) / 160),
        shadow: true, box: false, boxColor: '#000000', align: 'center', x: 0.5, y: V.h > V.w ? 0.4 : 0.82, start, end: start + 3, anim: 'pop' }));
      select({ type: 'text', i: V.texts.length - 1 }); refreshFonts(); $('#vt-font').value = V.texts[V.texts.length - 1].font; $('#vt-text').focus(); return;
    }
    case 'loadfont': {
      const f = await pickFile('.otf,.ttf,.woff,.woff2,font/otf,font/ttf,font/woff,font/woff2'); if (!f) return;
      try { const fam = 'VE-' + newId(); const ff = new FontFace(fam, await f.arrayBuffer()); await ff.load(); document.fonts.add(ff); V.customFonts.push({ css: fam, label: f.name.replace(/\.\w+$/, ''), buf: await f.arrayBuffer() }); refreshFonts(); toast('Font loaded: pick it from the font lists.'); }
      catch { toast('Could not load that font file.'); }
      return;
    }
    case 'left': case 'right': {
      if (!V.sel || V.sel.type !== 'clip') return; const i = V.sel.i, j = a === 'left' ? i - 1 : i + 1; if (j < 0 || j >= V.clips.length) return;
      [V.clips[i], V.clips[j]] = [V.clips[j], V.clips[i]]; V.sel.i = j; renderTracks(); syncPanel(); return draw(true);
    }
    case 'split': {
      const L = locate(V.t); if (!L) return; const c = V.clips[L.i], at = mediaAt(c, L.local);
      if (at - c.in < 0.1 || c.out - at < 0.1) return toast('Move the playhead inside a clip to split it.');
      const copy = { ...c, id: newId(), in: at, gain: null, _map: null, _capEl: null, keys: [], trans: { type: 'cut', dur: 0.6 }, endFrame: null, ...copyParts(c), fadeIn: 0 };
      c.fadeOut = 0; c.out = at; c._map = null; captureEnd(c); captureEnd(copy); V.clips.splice(L.i + 1, 0, copy); V.sel = { type: 'clip', i: L.i + 1 }; renderTracks(); syncPanel(); return toast('Clip split');
    }
    case 'delitem': {
      if (!V.sel) return; const list = listOf(V.sel.type);
      const x = list[V.sel.i]; if (x && sounding(x)) x.el.pause(); list.splice(V.sel.i, 1); V.sel = null; V.t = Math.min(V.t, total()); renderTracks(); syncPanel(); return draw(true);
    }
    case 'dupitem': {
      if (!it) return; const list = listOf(V.sel.type);
      const copy = { ...it, id: newId(), gain: null, _map: null, _capEl: null, keys: it.keys.map((k) => ({ ...k })), ...copyParts(it), _mc: null };
      if (sounding(it) && V.sel.type !== 'clip') copy.el = (await openMedia(it.file, it.kind)).el; if (it.math) copy.math = structuredClone(it.math); if (it.hud) copy.hud = structuredClone(it.hud);
      list.splice(V.sel.i + 1, 0, copy); renderTracks(); return;
    }
    case 'startnow': if (it && V.sel.type !== 'clip') { const d = V.sel.type === 'text' ? it.end - it.start : 0; it.start = V.t; if (V.sel.type === 'text') it.end = V.t + d; syncPanel(); renderTracks(); draw(true); } return;
    case 'fullbroll': if (it) { it.base = { ...T0 }; it.keys = []; it.fit = 'cover'; syncPanel(); draw(true); } return;
    case 'pip-tr': case 'pip-br': case 'pip-bl': case 'pip-tl': if (it) { it.base = { x: a.endsWith('r') ? 0.3 : -0.3, y: a.includes('-t') ? -0.3 : 0.3, s: 0.33, r: 0, o: 1 }; it.keys = []; it.fit = 'contain'; syncPanel(); draw(true); } return;
    case 'keyadd': if (it) { const local = selLocal(); it.keys = it.keys.filter((k) => Math.abs(k.t - local) > 0.05); it.keys.push({ t: local, ...evalT(it, local) }); it.keys.sort((x, y) => x.t - y.t); syncTransformSliders(); renderTracks(); } return;
    case 'keydel': if (it) { const local = selLocal(), n = it.keys.length; it.keys = it.keys.filter((k) => Math.abs(k.t - local) > 0.1); if (n === it.keys.length) toast('Move the playhead onto a keyframe (◆) to delete it.'); syncTransformSliders(); renderTracks(); draw(true); } return;
    case 'keyclear': if (it) { it.keys = []; syncTransformSliders(); renderTracks(); draw(true); } return;
    case 'keyprev': case 'keynext': if (it && it.keys.length) {
      const local = selLocal(), base = V.t - local;
      const k = a === 'keynext' ? it.keys.find((q) => q.t > local + 0.05) : [...it.keys].reverse().find((q) => q.t < local - 0.05);
      if (k) { V.t = base + k.t; syncTransformSliders(); draw(true); }
    } return;
    case 'kb-in': case 'kb-out': case 'kb-pan': case 'kb-pop': if (it) {
      const L2 = V.sel.type === 'text' ? it.end - it.start : len(it), b = it.base;
      if (a === 'kb-in') it.keys = [{ t: 0, ...b }, { t: L2, ...b, s: b.s * 1.25 }];
      if (a === 'kb-out') it.keys = [{ t: 0, ...b, s: b.s * 1.25 }, { t: L2, ...b }];
      if (a === 'kb-pan') it.keys = [{ t: 0, ...b, x: b.x - 0.08, s: b.s * 1.15 }, { t: L2, ...b, x: b.x + 0.08, s: b.s * 1.15 }];
      if (a === 'kb-pop') it.keys = [{ t: 0, ...b, s: b.s * 0.2, o: 0 }, { t: Math.min(0.35, L2), ...b, s: b.s * 1.08, o: 1 }, { t: Math.min(0.5, L2), ...b }];
      syncTransformSliders(); renderTracks(); draw(true);
    } return;
    // looks
    case 'lookreset': { const g = newGrade(); if (V.lookTarget === 'item' && selItem()) selItem().grade = g; else V.grade = g; syncLookPanel(); renderTracks(); return draw(true); }
    case 'lookcube': {
      const f = await pickFile('.cube'); if (!f) return;
      try { const l = parseCube(await f.text()); lookGrade().lut = { ...l, name: f.name.replace(/\.cube$/i, '') }; syncLookPanel(); draw(true); toast('LUT applied. Save it as one of "My looks" to reuse it.'); }
      catch (e) { toast('Could not read that LUT: ' + e.message, 6000); }
      return;
    }
    case 'looksave': {
      const name = await promptDlg('Save this look', 'Name', LOOKS[lookGrade().preset]?.label || 'My look'); if (!name) return;
      try { await saveProject('look', name, { app: 'creative-director', kind: 'look', version: 1, grade: lookGrade() }); await refreshMyLooks(); toast(`Saved "${name}" to My looks.`); } catch (e) { toast('Could not save: ' + e.message, 6000); }
      return;
    }
    case 'lookexport': return toast(await exportFile(`${(LOOKS[lookGrade().preset]?.label || 'look').replace(/[^\w -]+/g, '')}.cdlook`, JSON.stringify({ app: 'creative-director', kind: 'look', version: 1, grade: lookGrade() }), 'application/json'));
    case 'lookimport': {
      const f = await pickFile('.cdlook,application/json'); if (!f) return;
      try { const d = JSON.parse(await f.text()); if (d.kind !== 'look' || !d.grade) throw new Error('Not a Creative Director look file.'); const name = f.name.replace(/\.cdlook$/i, ''); await saveProject('look', name, d); await refreshMyLooks(); toast(`Imported "${name}" into My looks.`); }
      catch (e) { toast('Could not import: ' + e.message, 6000); }
      return;
    }
    // captions
    case 'capgen': return generateCaptions();
    case 'capdownload': { const prog = $('#cap-progress'); prog.hidden = false; try { await loadModel(V.cap.model, (p) => (prog.value = Math.round(p * 100))); toast('Caption package ready. It works offline from now on.'); } catch (e) { toast('Download failed: ' + (e.message || e), 6000); } prog.hidden = true; return refreshModelStatus(); }
    case 'capremove': await removeModel(V.cap.model); toast('Caption package removed from this device.'); return refreshModelStatus();
    case 'capclear': V.cues = []; renderCueList(); renderTracks(); return draw();
    case 'capsrt': if (!V.cues.length) return toast('No captions yet.'); return toast(await exportFile('captions.srt', toSrt(V.cues), 'application/x-subrip'));
    case 'capvtt': if (!V.cues.length) return toast('No captions yet.'); return toast(await exportFile('captions.vtt', toVtt(V.cues), 'text/vtt'));
    case 'captxt': if (!V.cues.length) return toast('No captions yet.'); return toast(await exportFile('transcript.txt', toTxt(V.cues), 'text/plain'));
    case 'capimport': { const f = await pickFile('.srt,.vtt,text/vtt'); if (!f) return; V.cues = parseSubs(await f.text()); renderCueList(); renderTracks(); draw(); return toast(`Imported ${V.cues.length} captions.`); }
    case 'vector': return vectorDialog();
    default: return VE.extra.act && VE.extra.act(a, btn, it);
    case 'export': return exportDialog();
  }
}

// ---------------------------------------------------------------- connections to other tools
export function addImageClip(canvas, name = 'Picture') {
  const el = new Image(); el.src = canvas.toDataURL('image/png');
  const it = newItem('image', name, { el, url: el.src, dur: 600, out: 3, fit: 'contain' });
  V.clips.push(it); V.sel = { type: 'clip', i: V.clips.length - 1 }; captureEnd(it);
  el.onload = () => { renderTracks(); syncPanel(); draw(true); };
}
export function addAnimationClip() { return act('addanim'); }
export function setTextSwatches(colors) { V.swatches = colors.slice(); syncPanel(); }
export function getVideoFrameCanvas() { const c = document.createElement('canvas'); c.width = V.w; c.height = V.h; const s = V.sel; V.sel = null; V.recording = true; draw(); V.recording = false; c.getContext('2d').drawImage(cv, 0, 0); V.sel = s; draw(); return c; }
export async function addDesignedTitle() { await act('addtext'); }
export function getCaptions() { return V.cues; }
export function setCaptions(cues) { V.cues = cues; renderCueList(); renderTracks(); draw(); }
document.addEventListener('click', (e) => { const b = e.target.closest('[data-vsw]'); if (!b) return; const t = selItem(); if (t && V.sel.type === 'text') { t.color = b.dataset.vsw; $('#vt-color').value = t.color; draw(); } });
export function addTitleText(text) { act('addtext').then(() => { const t = V.texts[V.texts.length - 1]; if (t) { t.text = text; syncPanel(); renderTracks(); draw(); } }); }
export function setVideoLook(id) { if (!LOOKS[id]) return false; V.grade = applyPreset(V.grade, id); V.lookTarget = 'video'; syncLookPanel(); draw(true); return true; }

// ---------------------------------------------------------------- vector graphics (AI-designed or pasted SVG)
export async function addSvgOverlay(svgText, name = 'Vector graphic') {
  const safe = sanitizeSvg(svgText);
  const canvas = await svgToCanvas(safe, 2048);
  const it = newItem('image', name, { el: canvas, url: null, dur: 600, out: 4, fit: 'contain', start: V.t, muted: true });
  it.base = { x: 0, y: 0, s: 0.6, r: 0, o: 1 };
  captureEnd(it);
  V.overlays.push(it); V.sel = { type: 'ov', i: V.overlays.length - 1 };
  renderTracks(); syncPanel(); draw(true);
}
async function vectorDialog() {
  let providers = [];
  if (desktop) { try { providers = await desktop.ai.detect(); } catch { /* none */ } }
  const r = await dialog(`<h2>Vector graphic overlay</h2>
    <label class="field">Describe the graphic <textarea id="vg-desc" rows="3" placeholder="${esc(SVG_IDEAS[0])}"></textarea></label>
    <div class="btn-wrap" id="vg-ideas">${SVG_IDEAS.slice(1, 7).map((x) => `<button class="btn sm" data-idea="${esc(x)}">${esc(x.split(':')[0].slice(0, 34))}</button>`).join('')}</div>
    ${providers.length ? `<label class="field">Design it with <select id="vg-ai">${providers.map((p, i) => `<option value="${i}">${esc(p.label)}${p.models[0] ? ' · ' + esc(p.models[0]) : ''}</option>`).join('')}</select></label>`
      : `<p class="hint">${desktop ? 'No AI found on this computer (see the 🤖 AI button for setup). ' : ''}Copy the prompt into any AI chat (Claude, ChatGPT, Gemini…), then paste the SVG code it gives you below.</p>`}
    <div class="btn-wrap"><button class="btn sm" id="vg-copy">Copy prompt for any AI</button><button class="btn sm" id="vg-file">Import .svg file</button></div>
    <label class="field">…or paste SVG code <textarea id="vg-code" rows="5" placeholder="<svg …>…</svg>"></textarea></label>
    <div id="vg-preview" class="vg-preview" aria-live="polite"></div>
    <p class="hint">The graphic goes on the B-roll / overlay track at the playhead. Move, scale, keyframe and blend it like any overlay. Review AI designs before publishing.</p>`,
    [{ label: 'Cancel', value: null }, ...(providers.length ? [{ label: '✨ Generate with AI', value: 'ai' }] : []), { label: 'Add pasted SVG', value: 'paste', primary: true }], {
      onOpen: (b) => {
        const desc = () => b.querySelector('#vg-desc').value.trim() || SVG_IDEAS[0];
        b.querySelector('#vg-ideas').addEventListener('click', (e) => { const x = e.target.closest('[data-idea]'); if (x) b.querySelector('#vg-desc').value = x.dataset.idea; });
        b.querySelector('#vg-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(svgPrompt(desc(), V.w, V.h, V.swatches)); toast('Prompt copied. Paste it into your AI chat.'); } catch { toast('Could not copy.'); } });
        b.querySelector('#vg-file').addEventListener('click', async () => { const f = await pickFile('.svg,image/svg+xml'); if (f) { b.querySelector('#vg-code').value = await f.text(); preview(); } });
        const preview = async () => {
          const box = b.querySelector('#vg-preview'); box.textContent = '';
          try { const c = await svgToCanvas(sanitizeSvg(b.querySelector('#vg-code').value), 600); c.className = 'vg-canvas'; box.appendChild(c); } catch (e) { if (b.querySelector('#vg-code').value.trim()) box.textContent = e.message; }
        };
        b.querySelector('#vg-code').addEventListener('input', preview);
      },
    });
  if (!r.value) return;
  const description = r.el.querySelector('#vg-desc').value.trim() || SVG_IDEAS[0];
  try {
    if (r.value === 'paste') { const code = r.el.querySelector('#vg-code').value; if (!code.trim()) return toast('Paste SVG code or import an .svg file first.'); await addSvgOverlay(code, description.slice(0, 40)); return toast('Vector graphic added as an overlay.'); }
    const p = providers[+r.el.querySelector('#vg-ai').value];
    toast(`${p.label} is designing your graphic…`, 180000);
    const out = await desktop.ai.run({ provider: p.id, model: p.models[0] || '', prompt: svgPrompt(description, V.w, V.h, V.swatches) });
    const safe = sanitizeSvg(out), c = await svgToCanvas(safe, 600);
    const ok = await dialog('<h2>Use this design?</h2><div class="vg-preview" id="vg-ok"></div>', [{ label: 'Discard', value: false }, { label: 'Try again', value: 'again' }, { label: 'Add to video', value: true, primary: true }],
      { onOpen: (b) => { c.className = 'vg-canvas'; b.querySelector('#vg-ok').appendChild(c); } });
    if (ok.value === true) { await addSvgOverlay(safe, description.slice(0, 40)); toast('AI graphic added as an overlay.'); }
    else if (ok.value === 'again') return vectorDialog();
  } catch (e) { toast('Could not make the graphic: ' + (e.message || e), 8000); }
}
export function openVectorDialog() { return vectorDialog(); }

Object.assign(VE, { act, draw, play, pause, select, renderTracks, syncPanel, syncTransformSliders, newItem, addMedia, selItem, selLocal, listOf, len, total, clipStart, mediaAt, localFromMedia, locate, span, captureEnd, sounding, evalT, refreshFonts, fontOptions, setFormat, copyParts, capSettings, syncCapControls, renderCueList, syncLookPanel, drawText, textBox, listenForSpeech, generateCaptions, routeAudio, applyVolumes, clock, canvas: () => cv, context: () => cx });
export { fontOptions };
