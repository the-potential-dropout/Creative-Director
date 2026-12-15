// On-device speech recognition (Whisper via transformers.js) and caption styles.
// Models download once from Hugging Face, are cached by the browser/app, and can be removed anytime.
// Audio never leaves the device.

export const CAPTION_MODELS = [
  { id: 'fast', label: 'Fast (~40 MB)', model: 'Xenova/whisper-tiny', note: 'Quick drafts. Good for clear speech.' },
  { id: 'balanced', label: 'Balanced (~80 MB)', model: 'Xenova/whisper-base', note: 'Better accuracy, still quick.' },
  { id: 'best', label: 'Best quality (~250 MB)', model: 'Xenova/whisper-small', note: 'Most accurate. Slower; a recent device is recommended.' },
];
export const LANGS = [['auto', 'Detect automatically'], ['english', 'English'], ['spanish', 'Spanish'], ['french', 'French'], ['german', 'German'], ['portuguese', 'Portuguese'], ['italian', 'Italian'], ['dutch', 'Dutch'], ['chinese', 'Chinese'], ['japanese', 'Japanese'], ['korean', 'Korean'], ['hindi', 'Hindi'], ['arabic', 'Arabic'], ['russian', 'Russian'], ['turkish', 'Turkish'], ['vietnamese', 'Vietnamese'], ['indonesian', 'Indonesian'], ['malay', 'Malay'], ['tagalog', 'Tagalog'], ['greek', 'Greek'], ['polish', 'Polish'], ['ukrainian', 'Ukrainian']];
const CACHE = 'transformers-cache';

let tf = null;
async function lib() {
  if (tf) return tf;
  tf = await import('@huggingface/transformers');
  tf.env.allowLocalModels = false;
  tf.env.useBrowserCache = true;
  return tf;
}
export async function modelStatus(id) {
  const m = CAPTION_MODELS.find((x) => x.id === id);
  try {
    const c = await caches.open(CACHE), keys = await c.keys();
    const mine = keys.filter((k) => k.url.includes(m.model));
    return { downloaded: mine.some((k) => /\.onnx/.test(k.url)), files: mine.length };
  } catch { return { downloaded: false, files: 0 }; }
}
export async function removeModel(id) {
  const m = CAPTION_MODELS.find((x) => x.id === id);
  const c = await caches.open(CACHE), keys = await c.keys();
  for (const k of keys) if (k.url.includes(m.model)) await c.delete(k);
  pipes.delete(id);
}
const pipes = new Map();
export async function loadModel(id, onProgress) {
  if (pipes.has(id)) return pipes.get(id);
  const { pipeline } = await lib();
  const m = CAPTION_MODELS.find((x) => x.id === id);
  const files = {};
  const device = typeof navigator !== 'undefined' && navigator.gpu ? 'webgpu' : 'wasm';
  const opts = {
    dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8', device,
    progress_callback: (p) => {
      if (p.status === 'progress' && p.file) { files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 }; const all = Object.values(files); const l = all.reduce((s, f) => s + f.loaded, 0), t = all.reduce((s, f) => s + f.total, 0); onProgress && onProgress(t ? l / t : 0); }
    },
  };
  let p;
  try { p = await pipeline('automatic-speech-recognition', m.model, opts); }
  catch { p = await pipeline('automatic-speech-recognition', m.model, { ...opts, device: 'wasm', dtype: 'q8' }); }
  pipes.set(id, p);
  return p;
}

/** Decode a media file's audio to 16 kHz mono between [from, to] seconds. */
export async function decodeAudio(url, from, to) {
  const buf = await (await fetch(url)).arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  let audio;
  try { audio = await ctx.decodeAudioData(buf); } finally { ctx.close(); }
  const s0 = Math.max(0, from), s1 = Math.min(audio.duration, to), dur = Math.max(0.1, s1 - s0);
  const off = new OfflineAudioContext(1, Math.ceil(dur * 16000), 16000);
  const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start(0, s0, dur);
  return (await off.startRendering()).getChannelData(0);
}

/** Transcribe audio. Returns [{start, end, text, words:[{w, s, e}]}] in seconds relative to the audio. */
export async function transcribe(id, samples, lang, onProgress) {
  const p = await loadModel(id, onProgress);
  const opts = { chunk_length_s: 30, stride_length_s: 5, return_timestamps: 'word' };
  if (lang && lang !== 'auto') { opts.language = lang; opts.task = 'transcribe'; }
  let out;
  try { out = await p(samples, opts); }
  catch { out = await p(samples, { ...opts, return_timestamps: true }); }
  const chunks = (out.chunks || []).filter((c) => c.timestamp && c.text && c.text.trim());
  let words;
  if (chunks.length && chunks.every((c) => c.text.trim().split(/\s+/).length <= 2)) {
    words = chunks.map((c) => ({ w: c.text.trim(), s: c.timestamp[0], e: c.timestamp[1] ?? c.timestamp[0] + 0.3 }));
  } else {
    // segment-level timestamps: spread words evenly inside each segment
    words = [];
    for (const c of chunks.length ? chunks : [{ text: out.text || '', timestamp: [0, samples.length / 16000] }]) {
      const ws = c.text.trim().split(/\s+/).filter(Boolean), s = c.timestamp[0], e = c.timestamp[1] ?? s + ws.length * 0.35, d = (e - s) / Math.max(1, ws.length);
      ws.forEach((w, i) => words.push({ w, s: s + i * d, e: s + (i + 1) * d }));
    }
  }
  return words;
}

/** Group words into caption cues. */
export function wordsToCues(words, maxWords = 6, maxGap = 0.8) {
  const cues = []; let cur = null;
  for (const w of words) {
    if (!cur || cur.words.length >= maxWords || w.s - cur.end > maxGap || /[.!?]$/.test(cur.words[cur.words.length - 1].w)) {
      cur = { start: w.s, end: w.e, words: [] }; cues.push(cur);
    }
    cur.words.push(w); cur.end = w.e;
  }
  cues.forEach((c) => { c.text = c.words.map((w) => w.w).join(' '); c.end = Math.max(c.end, c.start + 0.4); });
  return cues;
}

// ---------------------------------------------------------------- styles
export const CAPTION_STYLES = {
  classic: { label: 'Classic subtitles', words: 10, pos: 0.88, upper: false, box: true, boxColor: 'rgba(0,0,0,.7)', color: '#ffffff', hl: null, anim: 'none', size: 0.045 },
  cinema: { label: 'Cinema (yellow, two lines)', words: 12, pos: 0.9, upper: false, box: false, color: '#ffe14d', stroke: 0.08, hl: null, anim: 'none', size: 0.045 },
  social: { label: 'Bold social (big, few words)', words: 3, pos: 0.62, upper: true, box: false, color: '#ffffff', stroke: 0.12, hl: '#ffe14d', anim: 'pop', size: 0.075 },
  oneword: { label: 'One word at a time', words: 1, pos: 0.6, upper: true, box: false, color: '#ffffff', stroke: 0.12, hl: null, anim: 'pop', size: 0.1 },
  karaoke: { label: 'Karaoke highlight', words: 6, pos: 0.78, upper: false, box: false, color: '#ffffff', stroke: 0.1, hl: '#4ade80', anim: 'none', size: 0.055 },
  highlighter: { label: 'Highlighter box on the spoken word', words: 5, pos: 0.7, upper: true, box: false, color: '#ffffff', stroke: 0.06, hl: '#7c3aed', hlBox: true, anim: 'none', size: 0.06 },
  popup: { label: 'Pop-up words', words: 4, pos: 0.65, upper: true, box: false, color: '#ffffff', stroke: 0.1, hl: '#ff7a59', anim: 'wordpop', size: 0.07 },
  neon: { label: 'Neon glow', words: 4, pos: 0.7, upper: true, box: false, color: '#ffffff', glow: '#00e5ff', hl: '#ff3df0', anim: 'none', size: 0.065 },
  minimal: { label: 'Minimal lowercase', words: 7, pos: 0.85, upper: false, lower: true, box: false, color: '#ffffff', shadow: true, hl: null, anim: 'fade', size: 0.042 },
  lowerthird: { label: 'Lower-third box', words: 8, pos: 0.84, upper: false, box: true, boxColor: '#111111', color: '#ffffff', accent: '#ff7a59', hl: null, anim: 'slide', size: 0.045 },
  typewriter: { label: 'Typewriter', words: 8, pos: 0.8, upper: false, box: true, boxColor: 'rgba(0,0,0,.55)', color: '#ffffff', hl: null, anim: 'type', size: 0.045 },
  bounce: { label: 'Bouncy (gaming)', words: 3, pos: 0.6, upper: true, box: false, color: '#ffe14d', stroke: 0.14, hl: '#ffffff', anim: 'bounce', size: 0.08 },
};

/** Draw the active caption at time t. s = user settings {style, font, sizeMul, pos, color, hl, upper}. */
export function drawCaption(ctx, W, H, cues, t, s) {
  const cue = cues.find((c) => t >= c.start && t <= c.end); if (!cue) return;
  const st = { ...CAPTION_STYLES[s.style] || CAPTION_STYLES.classic };
  const color = s.color || st.color, hl = s.hl || st.hl;
  const size = Math.round(Math.min(W, H) * st.size * (s.sizeMul || 1));
  const y0 = H * (s.pos ?? st.pos);
  let words = cue.words.slice();
  if (st.words === 1) words = cue.words.filter((w) => t >= w.s - 0.02).slice(-1);
  const fmtW = (w) => (s.upper ?? st.upper ? w.toUpperCase() : st.lower ? w.toLowerCase() : w);
  ctx.save();
  ctx.font = `${st.upper || s.upper ? '800 ' : ''}${size}px "${s.font}", ${s.font}, system-ui`;
  ctx.textBaseline = 'middle';
  // wrap into lines
  const maxW = W * 0.86, lines = []; let line = [];
  const space = ctx.measureText(' ').width;
  for (const w of words) {
    const test = [...line, w].map((x) => fmtW(x.w)).join(' ');
    if (line.length && ctx.measureText(test).width > maxW) { lines.push(line); line = []; }
    line.push(w);
  }
  if (line.length) lines.push(line);
  const lh = size * 1.2, total = lines.length * lh;
  let typed = Infinity;
  if (st.anim === 'type') typed = Math.floor(cue.text.length * Math.min(1, (t - cue.start) / Math.max(0.2, (cue.end - cue.start) * 0.6)));
  const appear = Math.min(1, (t - cue.start) / 0.15);
  ctx.globalAlpha = st.anim === 'fade' ? appear : 1;
  let chars = 0;
  lines.forEach((ln, li) => {
    const txts = ln.map((w) => fmtW(w.w)), widths = txts.map((x) => ctx.measureText(x).width);
    const lw = widths.reduce((a, b) => a + b, 0) + space * (ln.length - 1);
    let x = (W - lw) / 2; const y = y0 - total / 2 + lh * (li + 0.5) + (st.anim === 'slide' ? (1 - appear) * size : 0);
    if (st.box) { const pad = size * 0.35; ctx.fillStyle = st.boxColor; ctx.fillRect(x - pad, y - lh / 2, lw + pad * 2, lh); if (st.accent) { ctx.fillStyle = st.accent; ctx.fillRect(x - pad - size * 0.15, y - lh / 2, size * 0.15, lh); } }
    ln.forEach((w, wi) => {
      const active = t >= w.s && t <= w.e + 0.05, spoken = t >= w.s;
      let txt = txts[wi];
      if (typed !== Infinity) { const left = typed - chars; chars += txt.length + 1; if (left <= 0) { x += widths[wi] + space; return; } txt = txt.slice(0, left); }
      ctx.save();
      let sc = 1;
      if (st.anim === 'pop' && li === 0 && wi === 0) sc = 0.7 + 0.3 * appear;
      if (st.anim === 'wordpop') { const k = Math.min(1, (t - w.s) / 0.12); if (!spoken) { ctx.restore(); x += widths[wi] + space; return; } sc = 0.6 + 0.4 * k + (k < 1 ? 0.15 * Math.sin(k * Math.PI) : 0); }
      if (st.anim === 'bounce' && active) sc = 1.15;
      ctx.translate(x + widths[wi] / 2, y); ctx.scale(sc, sc);
      if (st.hlBox && active && hl) { ctx.fillStyle = hl; const p = size * 0.12; ctx.fillRect(-widths[wi] / 2 - p, -lh / 2 + p * 0.5, widths[wi] + p * 2, lh - p); }
      ctx.textAlign = 'center';
      if (st.shadow) { ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = size * 0.2; }
      if (st.glow) { ctx.shadowColor = (active && hl) || st.glow; ctx.shadowBlur = size * 0.5; }
      if (st.stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = size * st.stroke; ctx.strokeStyle = '#000'; ctx.strokeText(txt, 0, 0); }
      ctx.fillStyle = active && hl && !st.hlBox ? hl : color;
      ctx.fillText(txt, 0, 0);
      ctx.restore();
      x += widths[wi] + space;
    });
  });
  ctx.restore();
}

// ---------------------------------------------------------------- subtitle files
const ts = (s, sep) => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60), ms = Math.round((s % 1) * 1000); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}${sep}${String(ms).padStart(3, '0')}`; };
export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\n${ts(c.start, ',')} --> ${ts(c.end, ',')}\n${c.text}\n`).join('\n');
export const toVtt = (cues) => 'WEBVTT\n\n' + cues.map((c) => `${ts(c.start, '.')} --> ${ts(c.end, '.')}\n${c.text}\n`).join('\n');
export const toTxt = (cues) => cues.map((c) => c.text).join('\n');
export function parseSubs(text) {
  const parse = (v) => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(v); return m ? (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : 0; };
  const cues = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n'); const i = lines.findIndex((l) => l.includes('-->')); if (i < 0) continue;
    const [a, b] = lines[i].split('-->'); const txt = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim(); if (!txt) continue;
    const start = parse(a), end = parse(b), ws = txt.split(/\s+/), d = (end - start) / ws.length;
    cues.push({ start, end, text: txt, words: ws.map((w, k) => ({ w, s: start + k * d, e: start + (k + 1) * d })) });
  }
  return cues;
}
