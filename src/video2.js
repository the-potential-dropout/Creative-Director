// Second half of the video editor: projects and autosave, undo, fast export, voice-over, silence removal, layers,
// draw-on-video, math overlays, green screen, focus, credits, brand kits and templates. Works through VE (videoeditor.js).
import { $, toast, dialog, esc, promptDlg, confirmDlg, timeAgo } from './ui.js';
import { pathOf, exportFile, pickFile, pickFiles, listProjects, saveProject, loadProject, deleteProject, storageLocation, putMedia, getMedia, putDraft, getDraft, clearDraft, cleanMedia, desktop, isNative } from './storage.js';
import { canvasToBlob } from './files.js';
import { VE, setZoom, musicGain, mediaFromFile, setMusic, fontOptions, layerOrder } from './videoeditor.js';
import { fastEncode, openFrames, progressBox } from './encode.js';
import { mixdown, fadeGain, envelopeOf, autoThreshold, speechSegments } from './audio.js';
import { newCut, loadPerson, newFocus, FOCUS, detectFocus } from './cutout.js';
import { reframe, PLATFORMS } from './socials.js';
import { openTakes } from './takes.js';
import { newGrade, applyPreset } from './grade.js';
import { openMedia, nativeConvert, loadMedia, VIDEO_ACCEPT, isVideo, isImage } from './importer.js';
import { TEMPLATES, placeholderCanvas } from './templates.js';
import { compile, plan, scriptLength, PLANS, ANIMS, TRANS, BOXES, newStyle } from './mathscript.js';
import { initHud, hudGallery } from './hudui.js';
import { cleanHud, hudReady } from './hud.js';
import { styleControls, fillStyle, readStyle, needsCompile, cleanStyle } from './mathtab.js';

const { V } = VE, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(typeof l === 'string' ? l : l.label)}</option>`).join('');
let hooks = {};
const all = () => [...V.clips, ...V.overlays, ...V.audios], redraw = (full = false) => { if (full) { VE.renderTracks(); VE.syncPanel(); } VE.draw(true); };

// ================================================================ setup
export function initVideo2(h) {
  hooks = h; Object.assign(VE.extra, { panel, layers: layersPanel, act, fastExport, addAnimSound, music: musicPanel, paused: () => {} });
  const bar = $('#panel-video .filebar');
  bar.insertAdjacentHTML('afterbegin', `<button class="btn" data-ve="vnew">New</button><button class="btn" data-ve="vopen">Open</button><button class="btn" data-ve="vsave">💾 Save</button><button class="btn" data-ve="undo" id="ve-undo" aria-label="Undo" title="Undo (Ctrl+Z)">↶</button><button class="btn" data-ve="redo" id="ve-redo" aria-label="Redo" title="Redo (Ctrl+Y)">↷</button><button class="btn" data-ve="templates">Templates</button><span class="sep"></span>`);
  bar.querySelector('[data-ve="vector"]').insertAdjacentHTML('afterend', '<button class="btn" data-ve="drawon">✏️ Draw on video</button><button class="btn" data-ve="effects">📹 Effects</button><button class="btn" data-ve="mathadd">∑ Math</button><button class="btn" data-ve="credits">🎞 Credits</button><button class="btn" data-ve="brand">Brand kit</button>');
  bar.querySelector('[data-ve="music"]').insertAdjacentHTML('afterend', '<button class="btn" data-ve="voice" id="ve-voice">🎙 Voice-over</button><button class="btn" data-ve="film">⏺ Camera</button>');
  bar.insertAdjacentHTML('beforeend', '<span class="proj-name" id="ve-name"></span>');
  const side = $('#panel-video .ve-side');
  $('#vi-extra').innerHTML = `
    <div id="vx-sound"><div class="grid2"><label class="field">Fade in (s) <input type="number" id="vx-fi" min="0" max="10" step="0.1" /></label><label class="field">Fade out (s) <input type="number" id="vx-fo" min="0" max="10" step="0.1" /></label></div>
      <div class="btn-wrap"><button class="btn sm" data-ve="silence">✂ Remove silences</button><button class="btn sm" data-ve="detach">Split off the sound</button></div></div>
    <div class="btn-wrap" id="vx-media"><button class="btn sm" data-ve="replace">Replace media</button><button class="btn sm" data-ve="proxy">⚡ Make a quick copy</button><button class="btn sm" data-ve="toov">Move to overlays</button><button class="btn sm" data-ve="tomain">Move to main track</button><button class="btn sm" data-ve="editdraw">✏️ Edit drawing</button></div>
    <label class="row" id="vx-looprow"><input type="checkbox" id="vx-loop" /> Loop the drawing</label>
    <details id="vx-mathbox"><summary>Math script</summary><textarea id="mx2-src" rows="6" spellcheck="false" aria-label="LaTeX script"></textarea><div class="mx-err" id="mx2-err"></div>
      <h4>What's on screen, and when</h4><label class="row col">Quick set <select id="mx2-plan"><option value="">Choose…</option>${opt(PLANS)}</select></label><label class="row col">Seconds per part <input type="number" id="mx2-secs" min="0.3" max="30" step="0.1" value="2.5" /></label>
      <div class="btn-wrap"><label class="row">Appear <select id="mx2-anim"><option value="">All parts…</option>${opt(ANIMS)}</select></label><label class="row">Leave <select id="mx2-trans"><option value="">All parts…</option>${opt(TRANS)}</select></label></div>
      <div id="mx2-bits" class="mx-bits"></div><h4>Style</h4><div id="mx2-style"></div></details>
    <details id="vx-focusbox"><summary>🎯 Focus</summary>
      <label class="row col">Keep in focus <select id="fx-mode">${opt(FOCUS)}</select></label><p class="hint" id="fx-hint"></p>
      ${[['blur', 'Blur', 0, 100], ['dim', 'Darken the rest', 0, 100], ['size', 'Focus area', 5, 120], ['soft', 'Edge softness', 0, 100]].map(([k, l, a, b]) => `<label class="row col">${l} <span class="val" id="fx-${k}-v"></span><input type="range" id="fx-${k}" min="${a}" max="${b}" /></label>`).join('')}
      <div class="btn-wrap"><button class="btn sm" data-ve="focusfind">Find the focus now</button><label class="row"><input type="checkbox" id="fx-peak" /> Show what's in focus (preview only)</label></div></details>
    <details id="vx-cutbox"><summary>Green screen &amp; background removal</summary>
      <label class="row col">Background <select id="ck-mode">${opt({ none: 'Keep it', chroma: 'Remove a colour (green screen)', person: 'Remove everything but the person' })}</select></label>
      <div id="ck-chroma"><label class="row">Colour <input type="color" id="ck-color" /></label><button class="btn sm" data-ve="ckpick">Pick it from the corner</button>${[['sim', 'Strength'], ['smooth', 'Edge softness'], ['spill', 'Remove colour spill']].map(([k, l]) => `<label class="row col">${l} <input type="range" id="ck-${k}" min="0" max="100" /></label>`).join('')}</div>
      <label class="row col" id="ck-fe">Edge softness <input type="range" id="ck-feather" min="0" max="100" /></label>
      <p class="hint">Put this clip on the Overlays track above the video or picture you want behind it. Person detection runs on your device and works best with one or two people facing the camera.</p></details>`;
  side.insertAdjacentHTML('afterbegin', `<details open id="ve-layerbox"><summary>Layers</summary><div id="ve-layers" class="layers" role="listbox" aria-label="Layers, top first"></div>
    <details><summary>Main video frame</summary><p class="hint">Shrink, crop or round the main video, for example to sit inside a drawing.</p>
      ${[['s', 'Size', 10, 200], ['x', 'Left / right', -60, 60], ['y', 'Up / down', -60, 60], ['r', 'Tilt', -45, 45], ['round', 'Round corners', 0, 100], ['border', 'Border', 0, 40]].map(([k, l, a, b]) => `<label class="row col">${l} <input type="range" id="mf-${k}" min="${a}" max="${b}" /></label>`).join('')}
      <label class="row col">Shape <select id="mf-crop">${opt({ none: 'Whole frame', '16:9': '16:9', '9:16': '9:16', '1:1': 'Square', '4:5': '4:5', '4:3': '4:3' })}</select></label>
      <div class="btn-wrap"><label class="row">Border <input type="color" id="mf-borderColor" /></label><label class="row">Background <input type="color" id="mf-bg" /></label><button class="btn sm" data-ve="framereset">Reset</button></div></details></details>`);
  $('#ve-music-vol').closest('details').querySelector('.btn').insertAdjacentHTML('beforebegin', '<label class="row col">Quieter while someone speaks <span class="val" id="mu-duck-v"></span><input type="range" id="mu-duck" min="0" max="100" value="70" /></label><div class="grid2"><label class="field">Fade in (s) <input type="number" id="mu-fi" min="0" max="20" step="0.5" /></label><label class="field">Fade out (s) <input type="number" id="mu-fo" min="0" max="20" step="0.5" /></label></div>');
  initHud({ touch }); bind(); sizer();
  VE.onChange = touch; $('#panel-video').addEventListener('input', touch); $('#panel-video').addEventListener('change', touch); VE.canvas().addEventListener('pointerup', touch);
  window.addEventListener('keydown', keys);
  window.addEventListener('paste', async (e) => {
    if ($('#panel-video').hidden || $('#dlg').open || e.target.matches('input, textarea')) return; const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); return VE.addMedia(f, f.every((x) => x.type.startsWith('image/')) && V.clips.length > 0); }
    const t = e.clipboardData?.getData('text') || ''; if (/^\s*\{/.test(t) && t.includes('"kind":"math"')) { e.preventDefault(); try { const p = JSON.parse(t); await addMath({ ...p, style: cleanStyle(p.style) }); } catch { toast('Could not read that script.'); } } else if (/\\[a-z]+|\$[^$]+\$/i.test(t)) { e.preventDefault(); await addMath({ script: t }); } else if (/<svg[\s\S]*<\/svg>/i.test(t)) { e.preventDefault(); VE.addSvg(t).catch((er) => toast(er.message)); }
  });
  base = snapshot(); sig = signature(); buttons(); musicPanel(); nameLabel(); framePanel();
  setInterval(autosave, 15000); document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(); });
}
function bind() {
  const on = (id, fn, ev = 'input') => $(id).addEventListener(ev, (e) => { const it = VE.selItem(); if (it) { fn(it, e.target.type === 'checkbox' ? e.target.checked : e.target.value); VE.draw(true); } });
  on('#vx-fi', (it, v) => { it.fadeIn = clamp(+v || 0, 0, 10); VE.applyVolumes(); }); on('#vx-fo', (it, v) => { it.fadeOut = clamp(+v || 0, 0, 10); VE.applyVolumes(); });
  on('#vx-loop', (it, v) => { it.loop = v; const n = it.holds.reduce((a, h) => a + h, 0) / it.fps; it.dur = v ? 3600 : n; if (!v) { it.in = 0; it.out = Math.min(it.out, n); } it._map = null; VE.renderTracks(); VE.syncPanel(); }, 'change');
  on('#fx-mode', async (it, v) => { it.focus.mode = v; it._foc = null; panel(it, V.sel.type); VE.renderTracks(); if (v === 'person') await needPerson(); }, 'change'); for (const k of ['blur', 'dim', 'size', 'soft']) on('#fx-' + k, (it, v) => { it.focus[k] = +v; $(`#fx-${k}-v`).textContent = v; });
  $('#fx-peak').addEventListener('change', (e) => { V.peaking = e.target.checked; VE.draw(true); });
  on('#ck-mode', async (it, v) => { it.cut.mode = v; panel(it, V.sel.type); VE.renderTracks(); if (v === 'person') await needPerson(); }, 'change'); for (const k of ['color', 'sim', 'smooth', 'spill', 'feather']) on('#ck-' + k, (it, v) => (it.cut[k] = k === 'color' ? v : +v));
  VE.canvas().addEventListener('click', (e) => { const it = VE.selItem(); if (!it || !it.focus || !['point', 'tilt'].includes(it.focus.mode)) return; const r = VE.canvas().getBoundingClientRect(); it.focus.x = ((e.clientX - r.left) / r.width) * 100; it.focus.y = ((e.clientY - r.top) / r.height) * 100; VE.draw(true); });
  const mu = (id, k, f = 1) => $(id).addEventListener('input', (e) => { if (V.music) V.music[k] = +e.target.value * f; if (k === 'duck') $('#mu-duck-v').textContent = e.target.value + '%'; VE.applyVolumes(); }); mu('#mu-duck', 'duck'); mu('#mu-fi', 'fadeIn'); mu('#mu-fo', 'fadeOut');
  for (const k of ['s', 'x', 'y', 'r', 'round', 'border', 'crop', 'borderColor']) $('#mf-' + k).addEventListener('input', (e) => { V.frame[k] = k === 's' ? e.target.value / 100 : e.target.type === 'range' ? +e.target.value : e.target.value; VE.draw(true); }); $('#mf-bg').addEventListener('input', (e) => { V.bg = e.target.value; VE.draw(true); });
  // math overlay
  let tm = 0; const again = (it) => { clearTimeout(tm); tm = setTimeout(() => recompile(it), 400); };
  on('#mx2-src', (it, v) => { it.math.script = v; again(it); }); on('#mx2-plan', (it, v) => { if (!v) return; it.math.times = plan(it._c.bits, v, +$('#mx2-secs').value || 2.5, it.math.times); if (v === 'one') it.math.times.forEach((t) => (t.trans = 'morph')); it._plan = v; $('#mx2-plan').value = ''; timesChanged(it, true); }, 'change');
  on('#mx2-secs', (it, v) => { it.math.times = plan(it._c.bits, it._plan || 'build', clamp(+v || 2.5, 0.3, 30), it.math.times); timesChanged(it, true); }, 'change');
  on('#mx2-anim', (it, v) => { if (v) it.math.times.forEach((t) => (t.anim = v)); $('#mx2-anim').value = ''; timesChanged(it, true); }, 'change'); on('#mx2-trans', (it, v) => { if (v) it.math.times.forEach((t) => (t.trans = v)); $('#mx2-trans').value = ''; timesChanged(it, true); }, 'change');
  $('#mx2-style').addEventListener('input', (e) => { const it = VE.selItem(); if (!it?.math) return; const k = readStyle(e, it.math.style); if (k) needsCompile(k) ? again(it) : VE.draw(true); });
  $('#mx2-bits').addEventListener('input', (e) => { const it = VE.selItem(), t = it?.math?.times[+e.target.dataset.b]; if (!t) return; const k = e.target.dataset.k; t[k] = e.target.type === 'number' ? Math.max(0, +e.target.value || 0) : e.target.value; if (k === 'start' && t.end <= t.start) t.end = t.start + 1; timesChanged(it, false); });
  $('#mx2-bits').addEventListener('click', (e) => { const it = VE.selItem(), b = e.target.closest('[data-now]'); if (!b || !it) return; const t = it.math.times[+b.dataset.b], at = Math.max(0, VE.selLocal()); if (b.dataset.now === 'start') { t.start = +at.toFixed(2); t.end = Math.max(t.end, t.start + 0.5); } else t.end = Math.max(t.start + 0.1, +at.toFixed(2)); timesChanged(it, true); });
  $('#ve-layers').addEventListener('click', (e) => {
    const b = e.target.closest('[data-l]'); if (!b) return; const k = b.closest('.layer').dataset.k, i = V.order.indexOf(k), a = b.dataset.l;
    if (a === 'eye') V.hide = V.hide.includes(k) ? V.hide.filter((x) => x !== k) : [...V.hide, k]; else if (a === 'up' && i < V.order.length - 1) [V.order[i], V.order[i + 1]] = [V.order[i + 1], V.order[i]]; else if (a === 'down' && i > 0) [V.order[i], V.order[i - 1]] = [V.order[i - 1], V.order[i]];
    else if (a === 'pick') { if (k === 'main') { if (V.clips.length) VE.select({ type: 'clip', i: VE.locate(V.t).i }); } else { const list = k.startsWith('ov:') ? V.overlays : V.texts; VE.act(k.startsWith('ov:') ? 'ov' : 'text', { dataset: { i: list.findIndex((o) => String(o.id) === k.slice(3)) } }); } } layersPanel(); touch(); VE.draw(true);
  });
}
async function needPerson() { try { toast('Getting person detection ready…', 20000); await loadPerson(); toast('Ready.', 1000); VE.draw(true); } catch (e) { console.warn(e); toast('Person detection can\'t run on this device.', 6000); } }
function keys(e) {
  if ($('#panel-video').hidden || $('#dlg').open || document.querySelector('.progress-dlg') || e.target.matches('textarea, select, input:not([type=range]):not([type=checkbox])')) return; const k = e.key.toLowerCase(), m = e.ctrlKey || e.metaKey, go = (a) => { e.preventDefault(); VE.act(a, {}); };
  if (m && k === 'z') return go(e.shiftKey ? 'redo' : 'undo'); if (m && k === 'y') return go('redo'); if (m && k === 's') return go('vsave'); if (m && k === 'd') return go('dupitem'); if (m) return;
  if (k === ' ' && !e.target.matches('button, summary')) return go('play'); if (k === 's') return go('split'); if (k === 'delete' || k === 'backspace') return go('delitem'); if (k === '+' || k === '=') return go('zoomin'); if (k === '-') return go('zoomout');
  if (k === 'arrowleft' || k === 'arrowright') { if (e.target.matches('input')) return; e.preventDefault(); VE.pause(); V.t = clamp(V.t + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30), 0, VE.total()); VE.syncTransformSliders(); VE.draw(true); }
}
/** Drag the bar above the timeline, or use the button, to make it taller or shorter. */
function sizer() {
  const s = $('#ve-sizer'), t = $('#ve-timeline'), set = (h) => { h = clamp(h, 96, innerHeight * 0.7); t.style.setProperty('--vh', h + 'px'); t.classList.remove('mini'); try { localStorage.setItem('cd-tl', h); } catch { /* ignore */ } }; let d = null; const saved = +localStorage.getItem('cd-tl'); if (saved) set(saved);
  s.addEventListener('pointerdown', (e) => { d = { y: e.clientY, h: $('#ve-tracks').offsetHeight }; s.setPointerCapture(e.pointerId); }); s.addEventListener('pointermove', (e) => d && set(d.h + d.y - e.clientY)); s.addEventListener('pointerup', () => (d = null)); s.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set($('#ve-tracks').offsetHeight + (e.key === 'ArrowUp' ? 30 : -30)); } });
  $('#ve-zoom').addEventListener('input', (e) => setZoom(Math.pow(2, e.target.value / 100)));
}

// ================================================================ panels
function panel(it, type) {
  if (!it) return; const show = (id, on) => ($(id).hidden = !on), pic = type === 'clip' || type === 'ov', snd = VE.sounding(it);
  show('#vx-sound', snd); show('#vx-media', pic || type === 'aud'); show('#vx-looprow', it.kind === 'anim'); show('#vx-mathbox', it.kind === 'math'); show('#vx-focusbox', pic && !it.math && !it.hud); show('#vx-cutbox', pic && !it.math && !it.hud);
  VE.extra.hudPanel(it);
  const b = (a) => $(`#vx-media [data-ve="${a}"]`); b('toov').hidden = type !== 'clip'; b('tomain').hidden = type !== 'ov' || !!it.full; b('editdraw').hidden = !(it.kind === 'anim' && it.proj); b('replace').hidden = it.kind === 'anim' || !!it.math || !!it.hud; b('proxy').hidden = !desktop || it.kind !== 'video' || !!it.proxyMid; $('#vx-sound [data-ve="silence"]').hidden = type === 'ov'; $('#vx-sound [data-ve="detach"]').hidden = it.kind !== 'video';
  if (snd) { $('#vx-fi').value = it.fadeIn; $('#vx-fo').value = it.fadeOut; } if (it.kind === 'anim') $('#vx-loop').checked = !!it.loop;
  if (pic) {
    const f = it.focus, c = it.cut; $('#fx-mode').value = f.mode; for (const k of ['blur', 'dim', 'size', 'soft']) { $('#fx-' + k).value = f[k]; $(`#fx-${k}-v`).textContent = f[k]; $('#fx-' + k).closest('label').hidden = f.mode === 'off' || (k === 'size' && f.mode === 'person'); } $('#fx-hint').textContent = { point: 'Click the preview to place the focus.', tilt: 'Click the preview to move the sharp band.', auto: 'Follows the sharpest part of the picture as it moves.', person: 'Works like portrait mode on a phone.' }[f.mode] || 'Draw the eye to one thing by softening everything else.';
    $('#ck-mode').value = c.mode; $('#ck-chroma').hidden = c.mode !== 'chroma'; $('#ck-fe').hidden = c.mode !== 'person'; for (const k of ['color', 'sim', 'smooth', 'spill', 'feather']) $('#ck-' + k).value = c[k];
  }
  if (it.math && document.activeElement !== $('#mx2-src')) { $('#vx-mathbox').open = true; $('#mx2-src').value = it.math.script; $('#mx2-style').innerHTML = styleControls(it.math.style, fontOptions()); fillStyle($('#mx2-style'), it.math.style); bitTable(it); }
}
function layersPanel() {
  const icon = (o) => ({ video: '🎬', image: '🖼', anim: '✏️', math: '∑', hud: '📹' }[o.kind] || '🖼'), sel = V.sel && V.sel.type === 'ov' ? 'ov:' + V.overlays[V.sel.i]?.id : V.sel?.type === 'text' ? 'tx:' + V.texts[V.sel.i]?.id : V.sel?.type === 'clip' ? 'main' : '';
  $('#ve-layers').innerHTML = [...layerOrder()].reverse().map((k) => { const o = k.startsWith('ov:') ? V.overlays.find((x) => 'ov:' + x.id === k) : V.texts.find((x) => 'tx:' + x.id === k), n = k === 'main' ? '🎞 Main video' : o.kind === 'text' ? 'T ' + o.text.slice(0, 24) : icon(o) + ' ' + o.name; return `<div class="layer" data-k="${k}" role="option" aria-selected="${k === sel}"><button class="eye" data-l="eye" aria-pressed="${!V.hide.includes(k)}" aria-label="Show or hide">👁</button><button class="lname" data-l="pick">${esc(n)}</button><button class="btn sm" data-l="up" aria-label="Move up">▲</button><button class="btn sm" data-l="down" aria-label="Move down">▼</button></div>`; }).join('');
}
function framePanel() { const f = V.frame; for (const k of ['x', 'y', 'r', 'round', 'border', 'crop', 'borderColor']) $('#mf-' + k).value = f[k]; $('#mf-s').value = f.s * 100; $('#mf-bg').value = V.bg; }
function musicPanel() { const m = V.music; $('#mu-duck').value = m?.duck ?? 70; $('#mu-duck-v').textContent = (m?.duck ?? 70) + '%'; $('#mu-fi').value = m?.fadeIn ?? 0.5; $('#mu-fo').value = m?.fadeOut ?? 1.5; if (m) $('#ve-music-vol').value = Math.round(m.volume * 100); }

// ================================================================ undo & redo
const deep = (it) => ({ ...it, ...(it.grade ? VE.copyParts(it) : {}), keys: (it.keys || []).map((k) => ({ ...k })), trans: { ...it.trans }, ...(it.math ? { math: structuredClone(it.math) } : {}), ...(it.hud ? { hud: structuredClone(it.hud), _mc: null } : {}) });
const PLAIN = ['w', 'h', 'platform', 'guide', 'bg', 'showCaps'];
function snapshot() { const s = { clips: V.clips.map(deep), overlays: V.overlays.map(deep), texts: V.texts.map(deep), audios: V.audios.map(deep), music: V.music && { ...V.music }, grade: { ...V.grade }, cues: structuredClone(V.cues), cap: { ...V.cap }, frame: { ...V.frame }, order: [...V.order], hide: [...V.hide] }; for (const k of PLAIN) s[k] = V[k]; return s; }
const SKIP = new Set(['el', 'file', 'frames', 'endFrame', 'url', 'proj']);
const signature = () => JSON.stringify([V.clips, V.overlays, V.texts, V.audios, V.music, V.grade, V.cues, V.cap, V.frame, V.order, V.hide, ...PLAIN.map((k) => V[k])], (k, v) => (SKIP.has(k) || k[0] === '_' ? undefined : v));
let base = null, sig = '', undoS = [], redoS = [], tm = 0, busy = false;
function touch() { if (busy) return; clearTimeout(tm); tm = setTimeout(checkpoint, 350); }
export function checkpoint() { clearTimeout(tm); const s = signature(); if (s === sig) return; undoS.push(base); if (undoS.length > 80) undoS.shift(); redoS = []; base = snapshot(); sig = s; V.dirty = true; V._draft = true; buttons(); nameLabel(); }
function buttons() { $('#ve-undo').disabled = !undoS.length; $('#ve-redo').disabled = !redoS.length; }
function step(from, to) {
  checkpoint(); const s = from.pop(); if (!s) return toast('Nothing more to ' + (from === undoS ? 'undo' : 'redo')); VE.pause(); to.push(base); restore(s); base = snapshot(); sig = signature(); V.dirty = true; V._draft = true; buttons(); nameLabel();
}
function restore(s) {
  busy = true; try { for (const k of ['clips', 'overlays', 'texts', 'audios']) V[k] = s[k].map(deep); Object.assign(V, { music: s.music && { ...s.music }, grade: { ...s.grade }, cues: structuredClone(s.cues), cap: { ...s.cap }, frame: { ...s.frame }, order: [...s.order], hide: [...s.hide] }); for (const k of PLAIN) V[k] = s[k];
    const c = VE.canvas(); if (c.width !== V.w || c.height !== V.h) { c.width = V.w; c.height = V.h; } $('#ve-format').value = V.platform || `${V.w}x${V.h}`; $('#ve-guide').value = V.guide; $('#cap-show').checked = V.showCaps; if (V.sel && !VE.listOf(V.sel.type)[V.sel.i]) V.sel = null; V.t = Math.min(V.t, VE.total()); V._speech = null;
    VE.renderCueList(); VE.syncCapControls(); $('#cap-font').value = V.cap.font; framePanel(); musicPanel(); redraw(true); } finally { busy = false; }
}

// ================================================================ saving
const nameLabel = () => ($('#ve-name').textContent = V.name + (V.dirty ? ' •' : ''));
export const videoHasUnsaved = () => V.dirty && (V.clips.length || V.overlays.length || V.texts.length);
const mids = new WeakMap(); // media already stored, so each file is only copied once
async function mid(blob, name) { if (!blob) return null; if (!mids.has(blob)) mids.set(blob, putMedia(blob, name).catch((e) => { mids.delete(blob); throw e; })); return mids.get(blob); }
const KEEP = ['kind', 'name', 'id', 'in', 'out', 'dur', 'volume', 'muted', 'fit', 'speed', 'curve', 'curveId', 'keepPitch', 'fadeIn', 'fadeOut', 'cut', 'focus', 'grade', 'trans', 'base', 'keys', 'start', 'end', 'blend', 'loop', 'full', 'proxyMid', 'placeholder', 'missing', 'credit', 'brand', 'text', 'font', 'size', 'color', 'stroke', 'strokeW', 'shadow', 'box', 'boxColor', 'align', 'x', 'y', 'anim', 'math', 'hud', 'holds', 'fps'];
async function pack(it) {
  const o = {}; for (const k of KEEP) if (it[k] !== undefined) o[k] = it[k];
  if (it._mid) o.mid = it._mid; else if (it.kind === 'anim') { if (!it.frames._pack) { const l = []; for (const f of it.frames) l.push(await canvasToBlob(f)); it.frames._pack = new Blob(l); it.frames._sizes = l.map((b) => b.size); } o.frames = await mid(it.frames._pack, `${it.name}.bin`); o.sizes = it.frames._sizes; if (it.proj) o.proj = await mid(it.proj, it.name); }
  else if (it.file) o.mid = await mid(it.file, it.file.name); else if (it.kind === 'image' && it.el) { const c = it.el instanceof HTMLCanvasElement ? it.el : Object.assign(document.createElement('canvas'), { width: it.el.naturalWidth, height: it.el.naturalHeight }); if (c !== it.el) c.getContext('2d').drawImage(it.el, 0, 0); it.file = new File([await canvasToBlob(c)], it.name + '.png', { type: 'image/png' }); o.mid = await mid(it.file, it.file.name); } return o;
}
async function usedFonts() { // fonts you made or loaded travel with the project
  const used = new Set([...V.texts.map((t) => t.font), V.cap.font, ...V.overlays.filter((o) => o.math).map((o) => o.math.style.textFont), ...V.overlays.filter((o) => o.hud).flatMap((o) => [o.hud.font, ...o.hud.elements.map((e) => e.font)])]), out = []; if (used.has('CD-MyFont')) { const f = hooks.designedFont(); if (f) { const n = 'VF-' + crypto.randomUUID().slice(0, 8); out.push({ css: n, from: 'CD-MyFont', label: f.label, mid: await mid(new Blob([f.buffer]), f.label) }); } }
  for (const f of V.customFonts) if (used.has(f.css) && f.buf) out.push({ css: f.css, label: f.label, mid: await mid((f._blob ||= new Blob([f.buf])), f.label) }); return out;
}
export async function serializeVideo() {
  const p = { app: 'creative-director', kind: 'video', version: 1, name: V.name, t: V.t }; for (const k of PLAIN) p[k] = V[k]; for (const k of ['clips', 'overlays', 'texts', 'audios']) { p[k] = []; for (const it of V[k]) p[k].push(await pack(it)); }
  Object.assign(p, { grade: V.grade, cues: V.cues, cap: V.cap, frame: V.frame, order: V.order, hide: V.hide, swatches: V.swatches, fonts: await usedFonts(), music: V.music ? { name: V.music.name, volume: V.music.volume, duck: V.music.duck, fadeIn: V.music.fadeIn, fadeOut: V.music.fadeOut, mid: await mid(V.music.file, V.music.name) } : null });
  const own = p.fonts.find((f) => f.from); let s = JSON.stringify(p); if (own) s = s.replaceAll('"CD-MyFont"', JSON.stringify(own.css)).replace(`"from":${JSON.stringify(own.css)},`, ''); return JSON.parse(s);
}
async function unpack(o, lost) {
  const it = { ...VE.newItem(o.kind, String(o.name || 'Clip').slice(0, 120), {}), ...structuredClone(o) }; delete it.mid; it.cut = { ...newCut(), ...o.cut }; it.focus = { ...newFocus(), ...o.focus }; it.grade = { ...newGrade(), ...o.grade }; it._map = null;
  if (o.kind === 'hud') { it.hud = cleanHud(o.hud); await hudReady(it.hud); return it; }
  if (o.kind === 'text') return it; if (o.kind === 'math') { it.math = { name: '', script: String(o.math?.script || ''), style: cleanStyle(o.math?.style), times: Array.isArray(o.math?.times) ? o.math.times : [] }; it._c = await compile(it.math.script, it.math.style); fixTimes(it); return it; }
  if (o.kind === 'anim') { it.frames = []; const b = await getMedia(o.frames); if (b) { let p = 0; for (const n of o.sizes || []) { const im = await createImageBitmap(b.slice(p, p + n, 'image/png')), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); it.frames.push(c); p += n; } it.frames._pack = b; it.frames._sizes = o.sizes; mids.set(b, Promise.resolve(o.frames)); } delete it.sizes; if (o.proj) { it.proj = await getMedia(o.proj); if (it.proj) mids.set(it.proj, Promise.resolve(o.proj)); } if (it.frames.length) return it; }
  else if (o.mid) { const f = await getMedia(o.mid); if (f) { mids.set(f, Promise.resolve(o.mid)); try { if (o.kind === 'image') { const m = await mediaFromFile(new File([f], f.name, { type: f.type || 'image/png' })); mids.set(m.file, Promise.resolve(o.mid)); Object.assign(it, { el: m.el, url: m.url, file: f }); } else { const shared = all2.get(o.mid); const m = shared && o.kind === 'video' && !o._own ? shared : await openMedia(f, o.kind === 'audio' ? 'audio' : 'video'); all2.set(o.mid, m); Object.assign(it, { el: m.el, url: m.url, file: f }); if (it.proxyMid) await useProxy(it, await getMedia(it.proxyMid)); } it.missing = false; return it; } catch (e) { console.warn(e); } } }
  // keep the gap in the timeline so nothing else moves, and let the person point to the file again
  lost.push(it); Object.assign(it, { _mid: o.mid, missing: true, placeholder: true, _kind: o.kind, kind: o.kind === 'audio' ? 'audio' : 'image', el: o.kind === 'audio' ? new Audio() : placeholderCanvas(V.w, V.h, ['#3a1f2a', '#1f1a2b']) }); return it;
}
let all2 = new Map();
export async function loadVideoProject(p) {
  if (!p || p.kind !== 'video' || !Array.isArray(p.clips)) throw new Error('This is not a Creative Director video project.'); VE.pause(); const lost = []; all2 = new Map(); busy = true;
  try {
    Object.assign(V, { w: clamp(p.w | 0, 64, 4096), h: clamp(p.h | 0, 64, 4096), platform: p.platform || null, guide: p.guide || 'off', bg: p.bg || '#000000', showCaps: p.showCaps !== false, sel: null });
    for (const f of p.fonts || []) { const b = await getMedia(f.mid); if (!b) continue; if (V.customFonts.some((x) => x.css === f.css)) continue; const buf = await b.arrayBuffer(), ff = new FontFace(f.css, buf); await ff.load(); document.fonts.add(ff); V.customFonts.push({ css: f.css, label: f.label, buf, _blob: b }); mids.set(b, Promise.resolve(f.mid)); }
    const load = async (l, own) => { const out = []; for (const o of l || []) out.push(await unpack(own ? { ...o, _own: true } : o, lost)); return out; }, clips = await load(p.clips), overlays = await load(p.overlays, true), texts = await load(p.texts), audios = await load(p.audios, true);
    let music = null; if (p.music) { const f = await getMedia(p.music.mid); if (f) { mids.set(f, Promise.resolve(p.music.mid)); const m = await openMedia(f, 'audio'); music = { ...p.music, el: m.el, file: f }; delete music.mid; } }
    VE.refreshFonts(); restore({ ...snapshot(), clips, overlays, texts, audios, music, grade: { ...newGrade(), ...p.grade }, cues: p.cues || [], cap: { ...V.cap, ...p.cap }, frame: { ...V.frame, ...p.frame }, order: p.order || ['main'], hide: p.hide || [] }); V.swatches = p.swatches || []; V.t = Math.min(+p.t || 0, VE.total()); if (all().some((x) => x.cut?.mode === 'person' || x.focus?.mode === 'person')) await needPerson(); VE.draw(true);
  } finally { busy = false; }
  undoS = []; redoS = []; base = snapshot(); sig = signature(); buttons(); V.name = p.name || 'Video'; nameLabel(); if (lost.length) await relink(lost);
}
async function relink(lost) {
  const r = await dialog(`<h2>Some files are missing</h2><p>Their media isn't stored on this device. Pick the original files to reconnect them, or carry on without them.</p><ul>${lost.map((i) => `<li>${esc(i.name)}</li>`).join('')}</ul>`, [{ label: 'Carry on without', value: false }, { label: 'Find files…', value: true, primary: true }]); if (!r.value) return;
  for (const f of await pickFiles(VIDEO_ACCEPT + ',image/*,audio/*')) for (const it of lost.filter((x) => x.missing && (x.name === f.name || lost.length === 1))) await swapMedia(it, f, true); redraw(true); const left = lost.filter((x) => x.missing).length; toast(left ? `${left} still missing. Select a clip and use Replace media.` : 'All files reconnected.');
}
export async function swapMedia(it, f, keepTrim = false) {
  const m = await mediaFromFile(f), L = VE.len(it), was = { in: it.in, out: it.out }; if (it.kind === 'audio' && m.kind === 'image') throw new Error('Choose a sound or video file.'); const aud = it.kind === 'audio';
  Object.assign(it, { kind: aud ? 'audio' : m.kind === 'audio' ? 'audio' : m.kind, el: m.el, url: m.url, file: m.file, dur: m.dur, name: f.name, missing: false, placeholder: false, proxyMid: '', endFrame: null, _mid: null, _map: null, _wk: null, _wf: '' }); if (aud && m.kind === 'video') it.el = (await openMedia(m.file, 'audio')).el;
  if (keepTrim && was.out <= m.dur + 0.1) { it.in = was.in; it.out = Math.min(was.out, m.dur); } else { it.in = 0; it.out = Math.min(m.dur, L); } if (m.kind === 'video') { it.muted = V.overlays.includes(it); it.fit = 'cover'; } VE.captureEnd(it);
}
let warned = false;
async function autosave() {
  if (V.offline || V.recording || V.playing || rec) return; checkpoint(); if (!V._draft) return;
  try {
    const p = await serializeVideo(); V._draft = false; await putDraft('video', { ...p, saved: V.saved, file: V.file || '' }); if (!V.saved || !V.dirty) return;
    if (desktop) { if (!V.file) return; try { await writeProject(V.file, p); warned = false; } catch (e) { if (!warned) toast(`Couldn't autosave to ${V.file}. ${cleanErr(e)} Your changes are kept on this computer meanwhile.`, 9000); warned = true; return; } } else await saveProject('video', V.name, p);
    V.dirty = false; nameLabel();
  } catch (e) { console.warn('Autosave:', e); }
}
const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/** Desktop: write the project file anywhere, optionally with copies of everything it uses beside it. */
async function writeProject(file, p) {
  const r = await desktop.project.save(file, JSON.stringify(p), !!V.collect); if (Object.keys(r.moved).length) for (const b of [...all().flatMap((x) => [x.file, x.proj, x.frames?._pack]), V.music?.file, ...V.customFonts.map((f) => f._blob)]) { const was = b && mids.has(b) ? await mids.get(b) : ''; if (was.startsWith('path:') && r.moved[was.slice(5)]) mids.set(b, Promise.resolve('path:' + r.moved[was.slice(5)])); }
}
const baseName = (f) => f.split(/[\\/]/).pop().replace(/\.cdvideo$/i, '');
/** Save without asking. Desktop: to a path, or the project's own file, or the usual folder. Returns where it went. */
export async function saveTo(file, collect) {
  checkpoint(); if (collect !== undefined) V.collect = collect; if (!desktop) { V.name = await saveProject('video', V.name, await serializeVideo()); V.saved = true; V.dirty = false; nameLabel(); return `${V.name} in ${await storageLocation()}`; }
  file ||= V.file || `${(await desktop.fs.info()).folder}/Videos/${V.name.replace(/[\\/:*?"<>|]/g, '_')}.cdvideo`; V.name = baseName(file); await writeProject(file, await serializeVideo()); V.file = file; V.saved = true; V.dirty = false; nameLabel(); return file;
}
export async function openFile(file) { const r = await desktop.project.open(file); await loadVideoProject(JSON.parse(r.json)); V.file = r.file; V.name = baseName(r.file); V.saved = true; V.dirty = false; nameLabel(); }
/** After a crash or an accidental close, offer the last state. */
export async function offerRecovery() {
  const d = await getDraft('video'); if (!d || !d.draft || !(d.draft.clips?.length || d.draft.overlays?.length || d.draft.texts?.length)) return; if (V.clips.length) return;
  const r = await dialog(`<h2>Pick up where you left off?</h2><p>"${esc(d.draft.name)}" was being edited ${timeAgo(d.at)}.</p>`, [{ label: 'Start fresh', value: false }, { label: 'Open it', value: true, primary: true }]); if (!r.value) return clearDraft('video');
  try { await loadVideoProject(d.draft); V.saved = !!d.draft.saved; V.file = d.draft.file || ''; V.dirty = true; nameLabel(); } catch (e) { toast('Could not reopen it: ' + e.message, 6000); }
}
async function save(as) {
  checkpoint(); try {
    if (desktop) {
      let file = as ? '' : V.file; if (!file) {
        file = await desktop.project.choose(V.name); if (!file) return;
        const r = await dialog(`<h2>Where should the footage live?</h2><p>The project will be saved as <code>${esc(file)}</code>.</p><label class="row"><input type="radio" name="sv" value="link" ${V.collect ? '' : 'checked'}> <span><strong>Leave my files where they are.</strong> Saves space. If they're on an external drive, connect it when you edit.</span></label><label class="row"><input type="radio" name="sv" value="copy" ${V.collect ? 'checked' : ''}> <span><strong>Copy everything next to the project.</strong> The folder works by itself, so you can move the drive to another computer.</span></label>`, [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true }]); if (!r.value) return; V.collect = r.el.querySelector('[name=sv]:checked').value === 'copy';
      }
      const pb = V.collect ? progressBox('Saving your project') : null, off = pb && desktop.project.onProgress((p) => pb.update(p)); try { if (!pb) toast('Saving…', 30000); await saveTo(file); } finally { off && off(); pb && pb.close(); } return toast(`Saved to ${V.file}`, 5000);
    }
    if (!V.saved || as) { const n = await promptDlg(as ? 'Save a copy' : 'Save video project', 'Name', V.name); if (!n) return; V.name = n; } toast('Saving…', 30000); toast('Saved ' + (await saveTo(null)));
  } catch (e) { toast('Could not save: ' + cleanErr(e), 8000); }
}
async function blank() { VE.pause(); V.music?.el.pause(); restore({ ...snapshot(), clips: [], overlays: [], texts: [], audios: [], music: null, grade: newGrade(), cues: [], frame: { x: 0, y: 0, s: 1, r: 0, crop: 'none', round: 0, border: 0, borderColor: '#ffffff' }, order: ['main'], hide: [], bg: '#000000' }); undoS = []; redoS = []; base = snapshot(); sig = signature(); Object.assign(V, { name: 'Untitled video', file: '', collect: false, saved: false, dirty: false, _draft: false, t: 0 }); buttons(); nameLabel(); await clearDraft('video'); }
export const newVideo = blank;
async function openDesktop() {
  const l = await desktop.project.recent(), r = await dialog(`<h2>Open a video project</h2><div class="list">${l.map((p, i) => `<div class="item"><span class="name">${esc(p.name)}<br><small class="hint">${esc(p.dir)}</small></span><small>${p.updated ? timeAgo(p.updated) : 'not connected'}</small><button class="btn sm primary" data-o="${i}" ${p.updated ? '' : 'disabled'}>Open</button><button class="btn sm" data-d="${i}">Remove from list</button></div>`).join('') || '<p class="hint">Projects you save or open appear here.</p>'}</div><p class="hint">Projects can be in any folder, including an external drive. "Not connected" means the drive or folder isn't there right now.</p>`, [{ label: 'Save a copy of this one…', value: { as: 1 } }, { label: 'Close', value: null }, { label: 'Browse…', value: { b: 1 }, primary: true }], { onOpen: (b, done) => b.addEventListener('click', (e) => { const o = e.target.closest('[data-o]'), d = e.target.closest('[data-d]'); if (o) done({ o: l[+o.dataset.o].file }); if (d) done({ d: l[+d.dataset.d].file }); }) });
  const v = r.value; if (!v) return; if (v.as) return save(true); if (v.d) { await desktop.project.forget(v.d); return openDesktop(); } const f = v.o || (await desktop.project.pick()); if (!f) return;
  if (videoHasUnsaved() && !(await confirmDlg('Unsaved changes', 'Open another project and lose unsaved changes?', 'Open'))) return; try { toast('Opening…', 30000); await openFile(f); toast('Opened ' + V.name); } catch (e) { toast('Could not open: ' + cleanErr(e), 8000); }
}
async function openDialog() {
  if (desktop) return openDesktop();
  let items; try { items = await listProjects('video'); } catch (e) { return toast(e.message, 6000); }
  const r = await dialog(`<h2>Open a video project</h2><p class="hint">Projects are saved in ${esc(await storageLocation())}. Copies of the clips stay on this device.</p><div class="list">${items.map((p) => `<div class="item"><span class="name">${esc(p.name)}</span><small>${timeAgo(p.updated)}</small><button class="btn sm primary" data-o="${esc(p.name)}">Open</button><button class="btn sm" data-d="${esc(p.name)}">Delete</button></div>`).join('') || '<p class="hint">No saved videos yet.</p>'}</div>`, [{ label: 'Save a copy of this one', value: { as: 1 } }, { label: 'Close', value: null }], { onOpen: (b, done) => b.addEventListener('click', (e) => { const o = e.target.closest('[data-o]'), d = e.target.closest('[data-d]'); if (o) done({ o: o.dataset.o }); if (d) done({ d: d.dataset.d }); }) });
  if (!r.value) return; if (r.value.as) return save(true);
  if (r.value.d) { if (await confirmDlg('Delete video project', `Delete "${r.value.d}" permanently? Finished videos you exported aren't affected.`, 'Delete')) { await deleteProject('video', r.value.d); tidy(); } return openDialog(); }
  if (videoHasUnsaved() && !(await confirmDlg('Unsaved changes', 'Open another project and lose unsaved changes?', 'Open'))) return;
  try { toast('Opening…', 30000); await loadVideoProject(await loadProject('video', r.value.o)); V.name = r.value.o; V.saved = true; V.dirty = false; nameLabel(); toast('Opened ' + V.name); } catch (e) { toast('Could not open: ' + e.message, 7000); }
}
/** Free the space used by media that no saved video, kit or credit needs any more. */
async function tidy() { try { const used = new Set(), eat = (o) => JSON.stringify(o, (k, v) => { if ((k === 'mid' || k === 'proj') && typeof v === 'string') used.add(v); if (k === 'frames' && typeof v === 'string') used.add(v); return v; }); for (const kind of ['video', 'brand']) for (const p of await listProjects(kind)) eat(await loadProject(kind, p.name)); eat(await serializeVideo()); eat((await getDraft('video'))?.draft || {}); await cleanMedia(used); } catch (e) { console.warn('Tidy:', e); } }

// ================================================================ quick copies of heavy footage (desktop)
async function useProxy(it, f) { if (!f) { it.proxyMid = ''; return; } const url = URL.createObjectURL(f); it.el = await loadMedia(url); it.url = url; mids.set(f, Promise.resolve(it.proxyMid || (it.proxyMid = 'path:' + pathOf(f)))); }
async function makeProxy(it) {
  if (!it || it.kind !== 'video') return; if (!(await desktop.engine.info())?.ffmpeg) return dialog('<h2>Quick copies need FFmpeg</h2><p>Install FFmpeg on this computer (it\'s free, from ffmpeg.org), then restart Creative Director. Quick copies make 4K and other heavy footage smooth to edit. Exports still use your original files.</p>');
  const pb = progressBox(`Making a quick copy of ${it.name}`); try { const f = await nativeConvert(it.file, { height: 720 }, (p) => pb.update(p)); for (const c of all()) if (c.file === it.file && c.kind === 'video') { c.proxyMid = ''; await useProxy(c, f); } redraw(true); toast('Done. Editing uses the quick copy; exporting uses your original.', 5000); } catch (e) { if (!pb.cancelled) toast('Could not make the copy: ' + cleanErr(e), 7000); } finally { pb.close(); }
}
/** The finished picture at a moment, as a canvas. */
export async function still(t, width = 960) {
  const k0 = V.t, rs = V.recording, sel = V.sel; await seekAll(t); V.sel = null; V.recording = true; V.t = t;
  try { VE.draw(); const c = document.createElement('canvas'), k = Math.min(1, width / V.w); c.width = Math.round(V.w * k); c.height = Math.round(V.h * k); c.getContext('2d').drawImage(VE.canvas(), 0, 0, c.width, c.height); return c; } finally { V.t = k0; V.recording = rs; V.sel = sel; VE.draw(true); }
}
async function seekAll(at, skip) {
  const els = [], L = VE.locate(at), add = (c, l) => { const m = VE.mediaAt(c, l); if (Math.abs(c.el.currentTime - m) > 0.02) els.push(new Promise((ok) => { c.el.addEventListener('seeked', ok, { once: true }); c.el.currentTime = m; setTimeout(ok, 3000); })); };
  if (L && V.clips[L.i].kind === 'video') add(V.clips[L.i], L.local); if (L && L.i && V.clips[L.i].trans.type !== 'cut') els.push(VE.captureEnd(V.clips[L.i - 1], true)); for (const v of V.overlays) if (v.kind === 'video' && v !== skip && at >= v.start && at <= v.start + VE.len(v)) add(v, at - v.start); await Promise.all(els);
}

// ================================================================ fast export
const soundParts = () => { const out = []; V.clips.forEach((c, i) => { if (c.kind === 'video' && !c.muted && c.volume > 0) out.push([c, VE.clipStart(i)]); }); for (const c of [...V.overlays, ...V.audios]) if (VE.sounding(c) && !c.missing && !c.muted && c.volume > 0) out.push([c, c.start]); return out.map(([c, start]) => { const L = VE.len(c); return { blob: c.file, start, len: L, map: (t) => VE.mediaAt(c, t), keepPitch: c.keepPitch, gain: (t) => c.volume * fadeGain(t, L, c.fadeIn, c.fadeOut) }; }); };
export async function fastExport(targets, pref, mode, quiet = false) {
  const dur = VE.total(), fps = Math.max(...targets.map((t) => t.fps)), n = Math.max(1, Math.round(dur * fps)), t0 = V.t, pb = quiet ? { update: () => true, label() {}, close() {} } : progressBox(targets.length > 1 ? `Exporting ${targets.length} videos` : 'Exporting your video'), readers = new Map();
  try {
    pb.label('Mixing the sound…'); if (V.music && (V.music.duck ?? 70) > 0) await VE.listenForSpeech(); else V._speech = null;
    const audio = await mixdown(soundParts(), V.music && { blob: V.music.file, gain: musicGain }, dur); if (pb.cancelled) return { cancelled: true };
    for (let i = 1; i < V.clips.length; i++) if (V.clips[i].trans.type !== 'cut') await VE.captureEnd(V.clips[i - 1], true); if (all().some((x) => x.cut?.mode === 'person' || x.focus?.mode === 'person')) await loadPerson(); all().forEach((x) => (x._foc = null));
    // which pictures each clip will need, so its file is read once, in order
    const times = new Map(), need = (c, t) => { if (!times.has(c)) times.set(c, []); times.get(c).push(t); }, ov = V.overlays.filter((o) => o.kind === 'video' && !V.hide.includes('ov:' + o.id));
    for (let i = 0; i < n; i++) { const t = i / fps, L = VE.locate(t); if (L && V.clips[L.i].kind === 'video') need(V.clips[L.i], VE.mediaAt(V.clips[L.i], L.local)); for (const o of ov) { const l = t - o.start; if (l >= 0 && l <= VE.len(o)) need(o, VE.mediaAt(o, l)); } }
    const pull = async (c) => {
      const list = times.get(c); let r = readers.get(c); if (!r) { r = await openFrames(c.file, list).catch(() => null); if (!r) { let k = 0; const el = (await openMedia(c.file, 'video')).el; el.muted = true; r = { async next() { const t = list[k++]; if (Math.abs(el.currentTime - t) > 0.004) await new Promise((ok) => { el.onseeked = ok; el.currentTime = t; setTimeout(ok, 4000); }); return el; }, async close() { el.removeAttribute('src'); el.load(); } }; } r.left = list.length; readers.set(c, r); }
      c._frame = await r.next(); if (--r.left <= 0) { const keep = c._frame; if (keep instanceof HTMLCanvasElement) { const k = document.createElement('canvas'); k.width = keep.width; k.height = keep.height; k.getContext('2d').drawImage(keep, 0, 0); c._frame = k; } await r.close(); }
    };
    V.offline = V.recording = true; const cv = VE.canvas(), bg = V.bg;
    const tg = targets.map((t) => ({ ...t, paint: (x, s) => (t.w === V.w && t.h === V.h ? x.drawImage(s, 0, 0) : reframe(x, s, x.canvas.width, x.canvas.height, mode, bg)) }));
    return await fastEncode({ targets: tg, pref, audio, duration: dur, onProgress: (p) => pb.update(p), frame: async (t) => { V.t = t; const L = VE.locate(t), jobs = []; if (L && V.clips[L.i].kind === 'video') jobs.push(pull(V.clips[L.i])); for (const o of ov) { const l = t - o.start; if (l >= 0 && l <= VE.len(o)) jobs.push(pull(o)); } await Promise.all(jobs); VE.draw(); return cv; } });
  } finally { for (const r of readers.values()) r.left > 0 && r.close().catch(() => {}); all().forEach((x) => { x._frame = undefined; x._foc = null; }); V.offline = V.recording = false; V.t = t0; pb.close(); VE.draw(true); }
}
/** Export without any dialogs (used by AI control). Returns a File. */
export async function exportDirect({ platform, quality = 1, pref = 'mp4' } = {}) { const p = PLATFORMS.find((x) => x.id === (platform || V.platform)), w = platform ? p.w : V.w, h = platform ? p.h : V.h, sel = V.sel; V.sel = null; try { const o = await fastExport([{ id: 'v', w, h, fps: p ? p.fps : 30, bps: (p ? p.mbps : (8 * w * h) / 2073600) * 1e6 * quality }], pref, 'blur'); if (!o) throw new Error('This device cannot make video files quickly. Export from the app window instead.'); if (o.cancelled) throw new Error('The export was cancelled in the app.'); return new File(o.blobs, `${V.name.replace(/[^\w -]+/g, '').trim() || 'video'}-${w}x${h}.${o.ext}`, { type: o.type }); } finally { V.sel = sel; } }

// ================================================================ voice-over & sound
let rec = null;
async function voice() {
  if (rec) return rec.stop(); let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { return toast('The microphone isn\'t available. Allow microphone access for Creative Director and try again.', 7000); }
  const r = await dialog('<h2>Record a voice-over</h2><p>Recording starts at the playhead while your video plays, so you can talk along. Press the button again, or let the video end, to stop.</p><label class="row"><input type="checkbox" id="vo-q" checked> Mute the video while recording (leave this on unless you use headphones)</label>', [{ label: 'Cancel', value: false }, { label: '⏺ Start recording', value: true, primary: true }]); if (!r.value) { stream.getTracks().forEach((t) => t.stop()); return; }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)), mr = new MediaRecorder(stream, type ? { mimeType: type } : {}), bits = [], at = V.clips.length && V.t < VE.total() - 0.1 ? V.t : V.clips.length ? 0 : V.t; V.t = at; V.quiet = r.el.querySelector('#vo-q').checked; mr.ondataavailable = (e) => e.data.size && bits.push(e.data);
  const b = $('#ve-voice'); b.textContent = '⏹ Stop recording'; b.classList.add('on');
  mr.onstop = async () => { V.quiet = false; rec = null; b.textContent = '🎙 Voice-over'; b.classList.remove('on'); stream.getTracks().forEach((t) => t.stop()); VE.pause(); try { const f = new File(bits, `Voice-over ${V.audios.length + 1}.${(mr.mimeType || '').includes('mp4') ? 'm4a' : 'webm'}`, { type: mr.mimeType || 'audio/webm' }), it = await mediaFromFile(f); it.start = at; it.fadeIn = 0.03; it.fadeOut = 0.05; V.audios.push(it); V.sel = { type: 'aud', i: V.audios.length - 1 }; redraw(true); toast('Voice-over added. Drag it on the Sound track to adjust the timing.'); } catch (e) { toast('The recording could not be read: ' + e.message, 6000); } };
  rec = { stop: () => mr.state !== 'inactive' && mr.stop() }; mr.start(250); if (V.clips.length) VE.play(() => rec && rec.stop());
}
export function addAnimSound(a, at) { mediaFromFile(a.file).then((it) => { it.start = at; it.in = clamp(a.offset || 0, 0, it.dur - 0.1); it.out = Math.min(it.dur, it.in + a.len); it.volume = a.volume ?? 1; V.audios.push(it); redraw(true); }).catch((e) => toast(e.message)); }
/** Cut a clip wherever nobody is speaking. */
export async function removeSilences(i, o = {}) {
  const c = V.clips[i]; if (!c || c.kind !== 'video') throw new Error('Select a video clip with sound first.'); const env = await envelopeOf(c.file); if (!env) throw new Error('That clip has no sound.'); if (c.curveId !== 'constant') throw new Error('Set the clip\'s speed curve to Constant first.');
  const segs = speechSegments(env, c.in, c.out, { threshold: o.threshold ?? autoThreshold(env, c.in, c.out), minSilence: o.minSilence ?? 0.5, pad: o.pad ?? 0.12 }); if (!segs.length) throw new Error('No speech was found at that level.');
  const parts = segs.map(([a, b], k) => ({ ...deep(c), id: crypto.randomUUID().slice(0, 8), in: a, out: b, _map: null, endFrame: null, keys: k ? [] : deep(c).keys, trans: k ? { type: 'cut', dur: 0.6 } : { ...c.trans }, fadeIn: k ? 0 : c.fadeIn, fadeOut: k === segs.length - 1 ? c.fadeOut : 0 })), before = VE.len(c); V.clips.splice(i, 1, ...parts); V.sel = { type: 'clip', i }; redraw(true); return { pieces: parts.length, saved: before - parts.reduce((a, p) => a + VE.len(p), 0) };
}
async function silenceDialog() {
  const it = VE.selItem(), i = V.clips.indexOf(it); if (i < 0) return toast('Select a clip on the main track first.'); toast('Listening to the clip…', 60000); const env = await envelopeOf(it.file); if (!env) return toast('That clip has no sound.'); toast('Ready.', 600); const au = autoThreshold(env, it.in, it.out);
  const r = await dialog(`<h2>Remove silences</h2><p>Cuts out the pauses. You can undo it, and each piece stays editable.</p><label class="row col">What counts as silence <span class="val" id="si-tv"></span><input type="range" id="si-t" min="-65" max="-10" value="${au}"></label><label class="row col">Shortest pause to cut <span class="val" id="si-mv"></span><input type="range" id="si-m" min="0.2" max="3" step="0.1" value="0.5"></label><label class="row col">Breathing room around speech <span class="val" id="si-pv"></span><input type="range" id="si-p" min="0" max="0.5" step="0.02" value="0.12"></label><p id="si-r" aria-live="polite"></p>`, [{ label: 'Cancel', value: false }, { label: 'Cut the silences', value: true, primary: true }], { onOpen: (b) => { const q = (s) => b.querySelector(s), up = () => { const t = +q('#si-t').value, m = +q('#si-m').value, p = +q('#si-p').value; q('#si-tv').textContent = t + ' dB'; q('#si-mv').textContent = m.toFixed(1) + ' s'; q('#si-pv').textContent = p.toFixed(2) + ' s'; const s = speechSegments(env, it.in, it.out, { threshold: t, minSilence: m, pad: p }), k = s.reduce((a, [x, y]) => a + y - x, 0); q('#si-r').innerHTML = s.length ? `<strong>Makes ${s.length} piece${s.length > 1 ? 's' : ''} and saves ${((it.out - it.in - k) / it.speed).toFixed(1)} s</strong>` : 'Nothing would be left. Move the first slider left.'; }; b.addEventListener('input', up); up(); } });
  if (!r.value) return; const q = (s) => +r.el.querySelector(s).value; try { const o = await removeSilences(i, { threshold: q('#si-t'), minSilence: q('#si-m'), pad: q('#si-p') }); toast(`Cut into ${o.pieces} pieces, ${o.saved.toFixed(1)} s shorter.`); } catch (e) { toast(e.message, 6000); }
}

// ================================================================ math overlays
function fixTimes(it) { const n = it._c.bits.length, T = it.math.times; if (T.length !== n) it.math.times = plan(it._c.bits, it._plan || 'build', 2.5, T).map((d, i) => (T[i] && i < T.length - 1 ? T[i] : d)); it.in = 0; it.dur = 3600; it.out = Math.max(0.5, it.out && it._kept ? it.out : scriptLength(it.math.times)); it._map = null; }
export async function addMath({ script, style, times, name = '', mode, secs = 2.5, start }) { const it = VE.newItem('math', name || 'Math', { muted: true, start: start ?? V.t, fit: 'stretch', math: { name, script: String(script), style: { ...newStyle(), ...style }, times: times || [] } }); it._c = await compile(it.math.script, it.math.style); if (!it._c.bits.length) throw new Error(it._c.errors[0]?.message || 'The script is empty.'); it._plan = mode; if (mode) it.math.times = plan(it._c.bits, mode, secs); it.name = name || it._c.bits[0].label.slice(0, 30); fixTimes(it); V.overlays.push(it); V.sel = { type: 'ov', i: V.overlays.length - 1 }; redraw(true); return { item: it, errors: it._c.errors }; }
export async function recompileMath(it) { it._c = await compile(it.math.script, it.math.style); fixTimes(it); it.out = scriptLength(it.math.times); }
async function recompile(it) { it._c = await compile(it.math.script, it.math.style); fixTimes(it); it.out = scriptLength(it.math.times); $('#mx2-err').innerHTML = it._c.errors.map((e) => `<p>${esc(e.message)}</p>`).join(''); bitTable(it); VE.renderTracks(); VE.draw(true); }
function timesChanged(it, table) { it.out = scriptLength(it.math.times); it._map = null; if (table) bitTable(it); VE.renderTracks(); VE.draw(true); }
function bitTable(it) {
  const sel = (o, i, k, v, first) => `<select data-b="${i}" data-k="${k}" aria-label="${k}">${first ? `<option value="">${first}</option>` : ''}${opt(o, v)}</select>`;
  $('#mx2-bits').innerHTML = it._c.bits.map((b, i) => { const t = it.math.times[i] || {}; return `<details class="mx-bit"><summary><b>${i + 1}</b> ${esc(b.label)}</summary><div class="grid2"><label class="field">Appears (s) <input type="number" step="0.1" min="0" data-b="${i}" data-k="start" value="${t.start}"></label><label class="field">Leaves (s) <input type="number" step="0.1" min="0" data-b="${i}" data-k="end" value="${t.end}"></label><button class="btn sm" data-b="${i}" data-now="start">Appear at playhead</button><button class="btn sm" data-b="${i}" data-now="end">Leave at playhead</button><label class="field">Appear ${sel(ANIMS, i, 'anim', t.anim)}</label><label class="field">Leave ${sel(TRANS, i, 'trans', t.trans)}</label><label class="field">Time to appear <input type="number" step="0.1" min="0.05" data-b="${i}" data-k="dur" value="${t.dur}"></label><label class="field">Border ${sel(BOXES, i, 'box', t.box, 'None')}</label><label class="field">Colour <input type="color" data-b="${i}" data-k="color" value="${t.color || it.math.style.color}"></label><label class="field">Border colour <input type="color" data-b="${i}" data-k="boxColor" value="${t.boxColor || it.math.style.boxColor}"></label></div></details>`; }).join('');
}

// ================================================================ draw on video
async function drawOn(it) {
  let o; const edit = it && it.proj;
  if (edit) o = { proj: JSON.parse(await it.proj.text()), w: it._dw, h: it._dh };
  else {
    const left = Math.max(1, VE.total() - V.t), r = await dialog(`<h2>Draw on your video</h2><p>Hand-draw a frame-by-frame animation over the footage. It opens in the Animate tools with your video showing behind it.</p>
      <div class="grid2"><label class="field">Shape <select id="do-a">${opt({ full: 'Same as the video', '1:1': 'Square', '16:9': '16:9', '9:16': '9:16', '4:5': '4:5', '4:3': '4:3' })}</select></label><label class="field">Size (% of the video) <input type="number" id="do-s" min="10" max="100" value="100"></label>
      <label class="field">Position <select id="do-p">${opt({ c: 'Centre', tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' })}</select></label><label class="field">Drawings per second <select id="do-f">${opt({ 6: '6 (sketchy)', 8: '8', 12: '12 (classic)', 15: '15', 24: '24 (smooth)' }, '12')}</select></label>
      <label class="field">Length (s) <input type="number" id="do-l" min="0.5" max="600" step="0.5" value="${Math.min(3, left).toFixed(1)}"></label><label class="field">Paper <select id="do-b">${opt({ none: 'See-through', white: 'White paper', black: 'Black paper' })}</select></label></div><p class="hint">You can move, resize and reorder it later, and put it under the video in Layers.</p>`, [{ label: 'Cancel', value: false }, { label: 'Start drawing', value: true, primary: true }]); if (!r.value) return;
    const q = (s) => r.el.querySelector(s).value, as = q('#do-a'), [a, b] = as === 'full' ? [V.w, V.h] : as.split(':').map(Number), k = Math.min(V.w / a, V.h / b), s = clamp(+q('#do-s') / 100, 0.1, 1), w = Math.round((a * k * s) / 2) * 2, h = Math.round((b * k * s) / 2) * 2, p = q('#do-p'), mx = (V.w - w) / 2 / V.w, my = (V.h - h) / 2 / V.h;
    o = { w, h, fps: +q('#do-f'), len: clamp(+q('#do-l') || 3, 0.5, 600), paper: q('#do-b'), x: p.includes('l') ? -mx : p.includes('r') ? mx : 0, y: p[0] === 't' ? -my : p[0] === 'b' ? my : 0, s }; it = null;
  }
  VE.pause(); const start = it ? it.start : V.t, T = it ? VE.evalT(it, 0) : { x: o.x, y: o.y }, w = o.proj ? o.proj.width : o.w, h = o.proj ? o.proj.height : o.h, sc = it ? (Math.min(V.w / w, V.h / h) * T.s) : 1, cx0 = V.w / 2 + T.x * V.w, cy0 = V.h / 2 + T.y * V.h;
  /** The footage behind the drawing at a moment of the drawing. */
  const under = async (t) => {
    const at = start + t; if (at > VE.total() + 0.05 && V.clips.length) return null; const keep = V.t, rs = V.recording; V.t = at; V._skip = it ? 'ov:' + it.id : null; V.recording = true;
    try { await seekAll(at, it); V.t = at; V.recording = true; VE.draw(); const c = document.createElement('canvas'), k = Math.min(1, 1280 / Math.max(w, h)); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(VE.canvas(), cx0 - (w * sc) / 2, cy0 - (h * sc) / 2, w * sc, h * sc, 0, 0, c.width, c.height); return c; } finally { V.t = keep; V._skip = null; V.recording = rs; }
  };
  const res = await hooks.draw({ ...o, w, h, under, name: it ? it.name : 'Drawing' }); VE.refreshFonts(); if (!res) return VE.draw(true); const nat = res.holds.reduce((a, x) => a + x, 0) / res.fps;
  if (it) { Object.assign(it, { frames: res.frames, holds: res.holds, fps: res.fps, proj: res.proj, endFrame: null, _map: null }); if (!it.loop) { it.dur = nat; it.out = nat; it.in = 0; } }
  else { const loop = nat < o.len - 0.05; it = VE.newItem('anim', 'Drawing', { frames: res.frames, holds: res.holds, fps: res.fps, proj: res.proj, loop, dur: loop ? 3600 : nat, out: loop ? o.len : nat, fit: 'contain', start, muted: true, base: { x: o.x, y: o.y, s: (w / V.w) / Math.min(1, (V.h * w) / (h * V.w)), r: 0, o: 1 } }); V.overlays.push(it); } V.sel = { type: 'ov', i: V.overlays.indexOf(it) }; V.t = start; redraw(true); toast('Drawing added. Use "Edit drawing" to change it any time.');
}

// ================================================================ credits, brand kits, templates
async function stored(kind, name) { return loadProject(kind, name); }
const KIT = '_Credits';
export const creditList = () => credits();
async function credits() { try { const p = (await listProjects('brand')).some((x) => x.name === KIT) ? await stored('brand', KIT) : null; return p?.credits || []; } catch { return []; } }
const saveCredits = (l) => saveProject('brand', KIT, { app: 'creative-director', kind: 'credits', credits: l });
export async function addCredit(c) {
  const f = await getMedia(c.mid); if (!f) throw new Error(`The file for "${c.name}" isn't on this device any more. Save it again.`); mids.set(f, Promise.resolve(c.mid)); const it = await mediaFromFile(f); mids.set(it.file, Promise.resolve(c.mid)); it.name = c.name; it.credit = c.role; it.fit = 'contain'; if (it.kind === 'image') it.out = c.secs || 4;
  if (c.role === 'start') { V.clips.unshift(it); if (V.sel?.type === 'clip') V.sel.i++; } else V.clips.push(it); V.sel = { type: 'clip', i: V.clips.indexOf(it) }; redraw(true); return it;
}
export async function saveCredit(role, file, name) { const l = await credits(), c = { id: crypto.randomUUID().slice(0, 8), role, name: name || file.name.replace(/\.\w+$/, ''), mid: await mid(file, file.name) }; l.push(c); await saveCredits(l); return c; }
async function creditsDialog() {
  const l = await credits(), row = (role) => l.filter((c) => c.role === role).map((c) => `<div class="item"><span class="name">${esc(c.name)}</span><button class="btn sm primary" data-add="${c.id}">Add to video</button><button class="btn sm" data-del="${c.id}">Delete</button></div>`).join('') || '<p class="hint">None saved yet.</p>', sel = VE.selItem(), can = sel && sel.file && (sel.kind === 'video' || sel.kind === 'image');
  const r = await dialog(`<h2>Start and end credits</h2><p>Save the opening and closing clips you reuse. They're added as normal clips, so you can drag them anywhere on the timeline.</p><h3>Start credits</h3><div class="list">${row('start')}</div><h3>End credits</h3><div class="list">${row('end')}</div><div class="btn-wrap"><button class="btn sm" data-new="start">+ Save a start credit…</button><button class="btn sm" data-new="end">+ Save an end credit…</button>${can ? '<button class="btn sm" data-sel="start">Save the selected clip as a start credit</button><button class="btn sm" data-sel="end">Save the selected clip as an end credit</button>' : ''}</div>`, [{ label: 'Close', value: null }], { onOpen: (b, done) => b.addEventListener('click', (e) => { const x = e.target.closest('[data-add],[data-del],[data-new],[data-sel]'); if (x) done({ ...x.dataset }); }) });
  const v = r.value; if (!v) return; try {
    if (v.add) { const c = l.find((x) => x.id === v.add); toast('Adding…'); await addCredit(c); return toast(`Added to the ${c.role}. Drag it to move it.`); }
    if (v.del) { const c = l.find((x) => x.id === v.del); if (await confirmDlg('Delete credit', `Delete the saved credit "${c.name}"? Videos that already use it keep it.`, 'Delete')) await saveCredits(l.filter((x) => x !== c)); return creditsDialog(); }
    if (v.new) { const f = await pickFile(VIDEO_ACCEPT + ',image/*'); if (f) { const m = await mediaFromFile(f); await saveCredit(v.new, m.file, f.name.replace(/\.\w+$/, '')); toast('Saved.'); } return creditsDialog(); } if (v.sel) { const n = await promptDlg('Save credit', 'Name', sel.name.replace(/\.\w+$/, '')); if (n) await saveCredit(v.sel, sel.file, n); return creditsDialog(); }
  } catch (e) { toast(e.message || String(e), 7000); }
}
async function fontData(css) { const own = css === 'CD-MyFont' && hooks.designedFont(), f = V.customFonts.find((x) => x.css === css); return own ? { label: own.label, mid: await mid(new Blob([own.buffer]), own.label) } : f?.buf ? { label: f.label, mid: await mid((f._blob ||= new Blob([f.buf])), f.label) } : { css }; }
async function useFont(d) { if (!d) return null; if (d.css) return d.css; const css = 'VF-' + d.mid.slice(0, 8); if (!V.customFonts.some((x) => x.css === css)) { const b = await getMedia(d.mid); if (!b) return null; const buf = await b.arrayBuffer(), ff = new FontFace(css, buf); await ff.load(); document.fonts.add(ff); V.customFonts.push({ css, label: d.label, buf, _blob: b }); mids.set(b, Promise.resolve(d.mid)); VE.refreshFonts(); } return css; }
export async function loadFontFile(buf, label) { const css = 'VF-' + crypto.randomUUID().slice(0, 8), ff = new FontFace(css, buf); await ff.load(); document.fonts.add(ff); V.customFonts.push({ css, label, buf }); VE.refreshFonts(); return css; }
async function brandDialog() {
  const kits = (await listProjects('brand').catch(() => [])).filter((k) => k.name !== KIT);
  const r = await dialog(`<h2>Brand kit</h2><p>Keep your fonts, colours, logo and caption style together and apply them to any video.</p><div class="list">${kits.map((k) => `<div class="item"><span class="name">${esc(k.name)}</span><button class="btn sm primary" data-use="${esc(k.name)}">Apply</button><button class="btn sm" data-edit="${esc(k.name)}">Edit</button><button class="btn sm" data-del="${esc(k.name)}">Delete</button></div>`).join('') || '<p class="hint">No kits yet.</p>'}</div>`, [{ label: 'Close', value: null }, { label: '+ New kit from this video', value: { make: 1 }, primary: true }], { onOpen: (b, done) => b.addEventListener('click', (e) => { const x = e.target.closest('[data-use],[data-edit],[data-del]'); if (x) done({ ...x.dataset }); }) });
  const v = r.value; if (!v) return; try { if (v.use) return applyKit(await stored('brand', v.use)); if (v.del) { if (await confirmDlg('Delete brand kit', `Delete "${v.del}"?`, 'Delete')) await deleteProject('brand', v.del); return brandDialog(); } return kitForm(v.edit ? await stored('brand', v.edit) : null, v.edit); } catch (e) { toast(e.message || String(e), 7000); }
}
async function kitForm(k, old) {
  const cols = (k?.colors || (V.swatches.length ? V.swatches : ['#ff7a59', '#ffb347', '#14121a', '#ffffff', '#4361ee'])).slice(0, 6), cs = await credits(); let logo = k?.logo || null; const title = V.texts[0]?.font;
  const pick = (id, d, cur) => `<select id="${id}">${d?.mid ? `<option value="keep">★ ${esc(d.label)} (saved)</option>` : ''}${fontOptions().replace(`value="${esc(d?.css || cur || '')}"`, `value="${esc(d?.css || cur || '')}" selected`)}</select>`;
  const r = await dialog(`<h2>${k ? 'Edit' : 'New'} brand kit</h2><label class="field">Name <input type="text" id="bk-n" value="${esc(old || 'My brand')}" maxlength="60"></label><div class="row">Colours ${cols.map((c, i) => `<input type="color" id="bk-c${i}" value="${esc(c)}" aria-label="Colour ${i + 1}">`).join('')}</div>
    <div class="grid2"><label class="field">Title font ${pick('bk-tf', k?.titleFont, title)}</label><label class="field">Caption font ${pick('bk-cf', k?.capFont, V.cap.font)}</label></div>
    <div class="row"><button class="btn sm" id="bk-l">${logo ? 'Change logo' : 'Add logo'}</button><img id="bk-li" alt="" style="max-height:48px" ${logo ? `src="${esc(logo)}"` : 'hidden'}></div><div class="grid2"><label class="field">Logo corner <select id="bk-lp">${opt({ tr: 'Top right', tl: 'Top left', br: 'Bottom right', bl: 'Bottom left' }, k?.logoPos)}</select></label><label class="field">Logo size (%) <input type="number" id="bk-ls" min="3" max="60" value="${k?.logoSize || 12}"></label></div>
    <div class="grid2"><label class="field">Start credit <select id="bk-s"><option value="">None</option>${cs.filter((c) => c.role === 'start').map((c) => `<option value="${c.id}" ${k?.start === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><label class="field">End credit <select id="bk-e"><option value="">None</option>${cs.filter((c) => c.role === 'end').map((c) => `<option value="${c.id}" ${k?.end === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></div>
    <p class="hint">Also saves this video's caption style and whole-video look.</p>`, [{ label: 'Cancel', value: false }, { label: 'Save kit', value: true, primary: true }], { onOpen: (b) => b.querySelector('#bk-l').addEventListener('click', async () => { const f = await pickFile('image/*,.svg'); if (!f) return; const im = await createImageBitmap(f).catch(async () => { const i = new Image(); i.src = URL.createObjectURL(f); await i.decode(); return i; }), s = Math.min(1, 800 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, im.width * s); c.height = Math.max(1, im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); logo = c.toDataURL('image/png'); const i = b.querySelector('#bk-li'); i.src = logo; i.hidden = false; }) });
  if (!r.value) return; const q = (s) => r.el.querySelector(s).value, n = q('#bk-n').trim() || 'My brand', ft = async (id, d) => (q(id) === 'keep' ? d : fontData(q(id)));
  const kit = { app: 'creative-director', kind: 'brand', version: 1, colors: cols.map((_, i) => q('#bk-c' + i)), titleFont: await ft('#bk-tf', k?.titleFont), capFont: await ft('#bk-cf', k?.capFont), logo, logoPos: q('#bk-lp'), logoSize: clamp(+q('#bk-ls') || 12, 3, 60), cap: { ...V.cap }, look: { ...V.grade }, start: q('#bk-s'), end: q('#bk-e') };
  const name = await saveProject('brand', n, kit); if (old && old !== name) await deleteProject('brand', old).catch(() => {}); toast(`Saved "${name}".`); return applyKit(kit);
}
async function applyKit(k) {
  const r = await dialog('<h2>Apply brand kit</h2><label class="row"><input type="checkbox" id="ak-t" checked> Restyle the titles already in this video</label><label class="row"><input type="checkbox" id="ak-c" checked> Caption style and font</label><label class="row"><input type="checkbox" id="ak-l" checked> Logo</label><label class="row"><input type="checkbox" id="ak-k"> Whole-video look</label><label class="row"><input type="checkbox" id="ak-i" checked> Start and end credits</label>', [{ label: 'Cancel', value: false }, { label: 'Apply', value: true, primary: true }]); if (!r.value) return; const on = (s) => r.el.querySelector(s).checked;
  V.swatches = k.colors.slice(); hooks.palette(k.colors, 'Brand colours'); const tf = await useFont(k.titleFont), cf = await useFont(k.capFont);
  if (on('#ak-t')) V.texts.forEach((t) => { if (tf) t.font = tf; if (t.box) t.boxColor = k.colors[0]; }); if (on('#ak-c')) { V.cap = { ...V.cap, ...k.cap, font: cf || k.cap.font, hl: k.colors[0] }; VE.syncCapControls(); $('#cap-font').value = V.cap.font; } if (on('#ak-k')) V.grade = { ...newGrade(), ...k.look };
  if (on('#ak-l') && k.logo) { V.overlays = V.overlays.filter((o) => !o.brand); const el = new Image(); el.src = k.logo; await el.decode(); const s = k.logoSize / 100, kk = Math.min(V.w / el.width, V.h / el.height), w = (el.width * kk * s) / V.w, h = (el.height * kk * s) / V.h, m = 0.04; V.overlays.push(VE.newItem('image', 'Logo', { el, full: true, brand: true, start: 0, dur: 3600, out: 3600, fit: 'contain', base: { x: (k.logoPos[1] === 'r' ? 1 : -1) * (0.5 - w / 2 - (m * Math.min(V.w, V.h)) / V.w), y: (k.logoPos[0] === 't' ? -1 : 1) * (0.5 - h / 2 - (m * Math.min(V.w, V.h)) / V.h), s, r: 0, o: 0.95 } })); }
  if (on('#ak-i')) { const cs = await credits(); for (const [role, id] of [['start', k.start], ['end', k.end]]) { const c = cs.find((x) => x.id === id); if (c && !V.clips.some((x) => x.credit === role)) await addCredit(c).catch((e) => toast(e.message, 6000)); } } V.sel = null; redraw(true); toast('Brand kit applied.');
}
export async function useTemplate(id) {
  const T = TEMPLATES.find((x) => x.id === id); if (!T) throw new Error('Unknown template.'); await blank(); await VE.setFormat(T.platform); $('#ve-format').value = T.platform; const m = Math.min(V.w, V.h), d = hooks.designedFont();
  for (const c of T.clips) { const it = VE.newItem('image', c.label, { el: placeholderCanvas(V.w, V.h, c.bg), dur: 3600, out: c.dur, placeholder: !/background|ending/i.test(c.label), trans: { type: c.trans, dur: 0.5 } }); if (T.zoom) it.keys = [{ t: 0, ...it.base }, { t: c.dur, ...it.base, s: 1.2 }]; V.clips.push(it); }
  for (const t of T.texts) V.texts.push(VE.newItem('text', 'Text', { font: d ? d.css : 'CD-BebasNeue', stroke: '#000000', strokeW: t.box ? 0 : Math.round(m / 180), shadow: !t.box, box: false, boxColor: '#14121a', align: 'center', ...t, size: Math.round(t.size * m) })); if (T.look) V.grade = applyPreset(newGrade(), T.look); if (T.cap) { V.cap.style = T.cap; V.cap.pos = null; V.cap.color = V.cap.hl = ''; V.cap.upper = null; VE.syncCapControls(); } V.name = T.label.replace(/ \(.*/, ''); V.sel = null; V.t = 0; redraw(true); nameLabel();
}
async function templatesDialog() {
  const r = await dialog(`<h2>Start from a template</h2><div class="send-list">${TEMPLATES.map((t) => `<button class="btn" data-t="${t.id}"><strong>${esc(t.label)}</strong>&nbsp;— ${esc(t.desc)}</button>`).join('')}</div>`, [{ label: 'Cancel', value: null }], { onOpen: (b, done) => b.addEventListener('click', (e) => { const x = e.target.closest('[data-t]'); if (x) done(x.dataset.t); }) }); if (!r.value) return;
  if (videoHasUnsaved() && !(await confirmDlg('Start from this template?', 'It replaces the video you\'re working on. Unsaved changes are lost.', 'Use template'))) return; await useTemplate(r.value); toast('Click a clip marked as a placeholder, then Replace media. Click any title to change it.', 7000);
}

// ================================================================ actions
async function act(a, btn, it) {
  const type = V.sel?.type;
  switch (a) {
    case 'undo': return step(undoS, redoS); case 'redo': return step(redoS, undoS);
    case 'vsave': return save(false); case 'vopen': return openDialog(); case 'vnew': if (videoHasUnsaved() && !(await confirmDlg('Start a new video?', 'Unsaved changes are lost.', 'Start new'))) return; return blank();
    case 'film': return openTakes();
    case 'effects': return hudGallery();
    case 'templates': return templatesDialog(); case 'brand': return brandDialog(); case 'credits': return creditsDialog(); case 'voice': return voice(); case 'silence': return silenceDialog();
    case 'zoomin': return setZoom(V.zoom * 1.5); case 'zoomout': return setZoom(V.zoom / 1.5); case 'zoomfit': return setZoom(1); case 'tlsize': { const t = $('#ve-timeline'), b = $('#ve-tlsize'); if (t.classList.contains('mini')) { t.classList.remove('mini'); t.classList.add('big'); } else if (t.classList.contains('big')) t.classList.remove('big'); else t.classList.add('mini'); b.setAttribute('aria-expanded', !t.classList.contains('mini')); return; }
    case 'drawon': return drawOn(null); case 'editdraw': return it?.proj && drawOn(it);
    case 'mathadd': { const r = await dialog('<h2>Add maths</h2><p>Write LaTeX here, or design a longer script in the Math tab and send it over.</p><label class="field">Script <textarea id="ma-s" rows="6" spellcheck="false" placeholder="E = mc^2"></textarea></label><p class="hint">Leave a blank line between parts that should appear separately.</p>', [{ label: 'Cancel', value: null }, { label: 'Open the Math tab', value: 'tab' }, { label: 'Add', value: 'add', primary: true }]); if (r.value === 'tab') return hooks.showMath(); if (r.value !== 'add') return; try { await addMath({ script: r.el.querySelector('#ma-s').value.trim() || 'E = mc^2' }); } catch (e) { toast(e.message, 7000); } return; }
    case 'replace': { if (!it) return; const f = await pickFile(it.kind === 'audio' ? 'audio/*,video/*' : VIDEO_ACCEPT + ',image/*'); if (!f) return; try { await swapMedia(it, f); redraw(true); } catch (e) { if (e.message !== 'cancelled') toast(e.message, 6000); } return; }
    case 'toov': { if (type !== 'clip') return; const at = VE.clipStart(V.sel.i); V.clips.splice(V.sel.i, 1); it.start = at; if (it.kind === 'video') it.el = (await openMedia(it.file, 'video')).el; V.overlays.push(it); V.sel = { type: 'ov', i: V.overlays.length - 1 }; return redraw(true); }
    case 'tomain': { if (type !== 'ov') return; V.overlays.splice(V.sel.i, 1); const L = VE.locate(it.start), i = L ? (L.local < VE.len(V.clips[L.i]) / 2 ? L.i : L.i + 1) : 0; V.clips.splice(i, 0, it); V.sel = { type: 'clip', i }; return redraw(true); }
    case 'detach': { if (!it || it.kind !== 'video') return; const s = VE.newItem('audio', it.name + ' (sound)', { ...VE.copyParts(it), file: it.file, dur: it.dur, in: it.in, out: it.out, speed: it.speed, curveId: it.curveId, volume: it.volume, fadeIn: it.fadeIn, fadeOut: it.fadeOut, keepPitch: it.keepPitch, muted: false, start: type === 'clip' ? VE.clipStart(V.sel.i) : it.start }); const m = await openMedia(it.file, 'audio').catch(() => openMedia(it.file, 'video')); s.el = m.el; s.url = m.url; it.muted = true; V.audios.push(s); V.sel = { type: 'aud', i: V.audios.length - 1 }; return redraw(true); }
    case 'proxy': return makeProxy(it);
    case 'framereset': V.frame = { x: 0, y: 0, s: 1, r: 0, crop: 'none', round: 0, border: 0, borderColor: '#ffffff' }; V.bg = '#000000'; framePanel(); touch(); return VE.draw(true);
    case 'focusfind': { if (!it || !it.focus) return; const src = it.kind === 'anim' ? it.frames[0] : it.el, w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height, d = detectFocus(src, w, h); Object.assign(it.focus, { x: d.x, y: d.y }); if (it.focus.mode === 'off') it.focus.mode = 'point'; V.peaking = true; $('#fx-peak').checked = true; panel(it, type); touch(); VE.draw(true); return toast('Focus found. The orange outline shows what is sharp.'); }
    case 'ckpick': { if (!it) return; const src = it.el || it.frames?.[0], c = document.createElement('canvas'); c.width = c.height = 40; const x = c.getContext('2d'); x.drawImage(src, 0, 0, 40, 40); const p = [[1, 1], [38, 1], [1, 12], [38, 12]].map(([a, b]) => [...x.getImageData(a, b, 1, 1).data]).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]; it.cut.color = '#' + p.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join(''); panel(it, type); touch(); return VE.draw(true); }
  }
}
/** Add a drawn picture (canvas) as an overlay at the playhead. */
VE.addPicture = async (canvas, name) => { const it = await mediaFromFile(new File([await canvasToBlob(canvas)], name + '.png', { type: 'image/png' })); it.name = name; it.start = V.t; it.fit = 'contain'; V.overlays.push(it); V.sel = { type: 'ov', i: V.overlays.length - 1 }; redraw(true); return it; };
