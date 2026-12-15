// Opens any video or sound file. What the browser can play is used as it is. Anything else is converted to a
// playable copy, trying the quickest way first:
//   1. the device's own decoders (repacks MKV, MOV, TS and others)   2. ffmpeg installed on this computer (desktop app)
//   3. an optional converter add-on (ffmpeg.wasm), downloaded once and only if needed.
import { toast, dialog, esc } from './ui.js';
import { desktop, pathOf, writeToDisk, openPaths } from './storage.js';
import { media, progressBox } from './encode.js';

const VIDEO = /\.(mp4|m4v|mov|qt|webm|mkv|avi|wmv|asf|flv|f4v|mpe?g|mpe|m2v|ts|mts|m2ts|vob|ogv|ogm|3gpp?|3g2|mxf|divx|xvid|rm|rmvb|dv|y4m|hevc|h26[45]|av1|ivf|nut|amv|gifv)$/i;
const AUDIO = /\.(mp3|wav|m4a|aac|flac|og[ga]|opus|wma|aiff?|amr|ac3|eac3|dts|caf|mka|ape|au|mp2)$/i;
export const isVideo = (f) => f.type.startsWith('video/') || VIDEO.test(f.name), isAudio = (f) => f.type.startsWith('audio/') || AUDIO.test(f.name), isImage = (f) => f.type.startsWith('image/') && !/tiff|heic/.test(f.type);
export const VIDEO_ACCEPT = 'video/*,.mkv,.avi,.mov,.wmv,.flv,.ts,.mts,.m2ts,.mxf,.vob,.mpg,.mpeg,.m2v,.3gp,.ogv,.rm,.rmvb,.dv,.asf,.divx,.hevc,.h265,.h264';
export const AUDIO_ACCEPT = 'audio/*,video/*,.flac,.wma,.aiff,.aif,.ac3,.dts,.amr,.mka,.opus';

/** Make a media element for a blob. Fixes recordings that don't state their length. */
export function loadMedia(url, kind = 'video') {
  return new Promise((res, rej) => {
    const v = document.createElement(kind); v.preload = 'auto'; v.playsInline = true; const bad = () => rej(new Error('cannot play')), timer = setTimeout(bad, 20000), ok = () => { clearTimeout(timer); res(v); };
    v.onerror = () => { clearTimeout(timer); bad(); };
    v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) return ok(); v.ondurationchange = () => { if (Number.isFinite(v.duration)) { v.ondurationchange = null; v.currentTime = 0; ok(); } }; v.currentTime = 1e7; };
    v.src = url;
  });
}
const tryPlay = async (file, kind) => { const url = URL.createObjectURL(file); try { const el = await loadMedia(url, kind); if (kind === 'video' && !el.videoWidth) throw new Error('no picture'); return { el, url, file }; } catch { URL.revokeObjectURL(url); return null; } };

async function viaDecoders(file, kind, pb) {
  const mb = await media(); const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS }); let conv = null;
  try {
    if (!(await input.canRead())) return null;
    const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack(); if (kind === 'video' && (!v || !(await v.canDecode()))) return null; if (kind === 'audio' && (!a || !(await a.canDecode()))) return null;
    const out = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    conv = await mb.Conversion.init({ input, output: out, video: kind === 'audio' ? { discard: true } : { codec: 'avc', bitrate: 12e6 }, showWarnings: false }); if (!conv.isValid) return null;
    if (kind === 'video' && conv.discardedTracks?.some((d) => d.track.type === 'video')) return null;
    if (a && conv.discardedTracks?.some((d) => d.track.type === 'audio')) return null; // the next converter keeps the sound
    conv.onProgress = (p) => { if (pb.update(p) === false) conv.cancel(); }; await conv.execute(); return new File([out.target.buffer], file.name.replace(/\.\w+$/, '') + '.mp4', { type: kind === 'audio' ? 'audio/mp4' : 'video/mp4' });
  } catch (e) { if (pb.cancelled) throw new Error('cancelled'); console.warn('Device decoder:', e); return null; } finally { input.dispose?.(); }
}

// ---------------------------------------------------------------- converter add-on (ffmpeg.wasm, GPL; a separate program, never bundled)
const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/', STORE = 'cd-converter';
export async function converterReady() { try { return !!(await (await caches.open(STORE)).match(CORE + 'ffmpeg-core.wasm')); } catch { return false; } }
export const removeConverter = () => caches.delete(STORE);
async function part(name, type, onP) {
  const c = await caches.open(STORE).catch(() => null), hit = c && (await c.match(CORE + name)); if (hit) return URL.createObjectURL(new Blob([await hit.arrayBuffer()], { type }));
  const r = await fetch(CORE + name); if (!r.ok) throw new Error('The converter could not be downloaded.'); const total = +r.headers.get('content-length') || 32e6, chunks = []; let n = 0;
  for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); n += value.length; onP && onP(Math.min(1, n / total)); }
  const b = new Blob(chunks, { type }); if (c) await c.put(CORE + name, new Response(b)).catch(() => {}); return URL.createObjectURL(b);
}
async function viaAddon(file, kind) {
  if (!(await converterReady())) {
    const r = await dialog(`<h2>This file needs a converter</h2><p><strong>${esc(file.name)}</strong> uses a format this device can't play. Creative Director can convert it here, on your device, with a free add-on (about 32 MB, downloaded once).</p><p class="hint">The add-on is FFmpeg, a separate open-source program under the GPL, downloaded from jsDelivr. Your file isn't uploaded. Long or 4K videos can take a while.</p>`, [{ label: 'Cancel', value: false }, { label: 'Download and convert', value: true, primary: true }]);
    if (!r.value) throw new Error('cancelled');
  }
  const box = progressBox(`Converting ${file.name}`); let w = null;
  try {
    box.label('Getting the converter…'); const core = await part('ffmpeg-core.js', 'text/javascript'), wasm = await part('ffmpeg-core.wasm', 'application/wasm', (p) => { if (box.update(p * 0.15) === false) throw new Error('cancelled'); });
    const out = kind === 'audio' ? 'out.m4a' : 'out.mp4'; w = new Worker('./convert-worker.js');
    const data = await new Promise((ok, no) => {
      const watch = setInterval(() => { if (box.cancelled) { clearInterval(watch); no(new Error('cancelled')); } }, 300), end = (f, v) => { clearInterval(watch); f(v); };
      w.onerror = (e) => end(no, new Error(e.message || 'The converter could not start.')); w.onmessage = ({ data: m }) => { if (m.error) end(no, new Error(m.error)); else if (m.done) end(ok, m.done); else box.update(0.15 + 0.85 * Math.max(0, Math.min(1, m.progress || 0))); };
      w.postMessage({ core, wasm, file, args: ffArgs(kind), out });
    });
    return new File([data], file.name.replace(/\.\w+$/, '') + (kind === 'audio' ? '.m4a' : '.mp4'), { type: kind === 'audio' ? 'audio/mp4' : 'video/mp4' });
  } catch (e) { if (box.cancelled) throw new Error('cancelled'); throw e; } finally { w?.terminate(); box.close(); }
}
export const ffArgs = (kind) => (kind === 'audio' ? ['-vn', '-c:a', 'aac', '-b:a', '192k'] : ['-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']);

/** Returns {el, url, file}. Throws Error('cancelled') if the person stops it. */
export async function openMedia(file, kind = 'video') {
  const direct = await tryPlay(file, kind); if (direct) return direct; let out = null;
  const pb = progressBox(`Converting ${file.name}`); pb.label('This device can\'t play this file as it is, so it\'s being converted…');
  try {
    out = await viaDecoders(file, kind, pb); let ok = out && (await tryPlay(out, kind)); if (ok) return ok; if (pb.cancelled) throw new Error('cancelled');
    if (desktop && (await desktop.engine.info())?.ffmpeg) { pb.label('Converting with FFmpeg on this computer…'); try { out = await nativeConvert(file, { audio: kind === 'audio' }, (p) => pb.update(p)); } catch (e) { if (pb.cancelled) throw new Error('cancelled'); console.warn(e); out = null; } ok = out && (await tryPlay(out, kind)); if (ok) return ok; }
  } finally { pb.close(); }
  out = await viaAddon(file, kind); const ok = await tryPlay(out, kind); if (!ok) throw new Error('It was converted, but still could not be played.'); toast(`${file.name} was converted so it can be edited.`); return ok;
}

let jobs = 0;
/** Desktop: convert with the FFmpeg installed on this computer. onP may return false to cancel. Returns a File. */
export async function nativeConvert(file, o, onP) {
  const key = 'conv' + ++jobs, src = pathOf(file) || (await writeToDisk(file, file.name)), off = desktop.engine.onProgress((k, v) => k === key && onP(v) === false && desktop.engine.cancel(key));
  try { return (await openPaths([await desktop.engine.convert(key, src, o)]))[0]; } finally { off(); }
}
