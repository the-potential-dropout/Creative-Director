// Audio engine: decoding, loudness envelopes (waveforms, silence detection, ducking), time-stretching that keeps
// the voice pitch, and an offline mixer used by the fast exporter. Everything runs on this device.
import { desktop, pathOf, openPaths } from './storage.js';
export const SR = 48000;
const ENV_RATE = 100; // loudness values per second

export async function decodeBlob(blob) {
  if (!blob) return null;
  const ctx = new OfflineAudioContext(2, 1, SR);
  try { return await ctx.decodeAudioData(await blob.arrayBuffer()); }
  catch {
    // Some containers only decode through the media library
    try {
      const mb = await import('mediabunny');
      const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
      const track = await input.getPrimaryAudioTrack();
      if (!track || !(await track.canDecode())) return null;
      const parts = []; let end = 0;
      for await (const w of new mb.AudioBufferSink(track).buffers()) { parts.push(w); end = Math.max(end, w.timestamp + w.duration); }
      if (!parts.length) return null;
      const rate = parts[0].buffer.sampleRate, ch = Math.min(2, parts[0].buffer.numberOfChannels);
      const out = new AudioBuffer({ length: Math.ceil(end * rate), numberOfChannels: ch, sampleRate: rate });
      for (const w of parts) for (let c = 0; c < ch; c++) out.copyToChannel(w.buffer.getChannelData(c), c, Math.max(0, Math.round(w.timestamp * rate)));
      return out;
    } catch { return null; }
  }
}

const envs = new WeakMap();
/** Loudness over time: {rate, rms, peak, dur}, or null when the file has no sound. Cached per file. */
export function envelopeOf(blob) {
  if (!blob) return Promise.resolve(null);
  if (!envs.has(blob)) envs.set(blob, native(blob).then(async (e) => (e !== undefined ? e : ((b) => (b ? envelope(b) : null))(await decodeBlob(blob)))).catch(() => null));
  return envs.get(blob);
}
/** Desktop: the native engine reads the file directly, however long it is. Undefined when it can't, so the code below takes over. */
let jobs = 0;
async function native(blob) { const p = pathOf(blob); if (!p || !(await desktop.engine.info())) return undefined; try { return await desktop.engine.envelope(++jobs, p); } catch (e) { console.warn('Engine:', e.message); return undefined; } }
async function nativeMix(parts, music, duration, onProgress) {
  const all = [...parts.map((p) => p.blob), ...(music?.blob ? [music.blob] : [])]; if (!all.length) return null; if (!desktop || !all.every(pathOf) || !(await desktop.engine.info())) return undefined;
  const R = 50, line = (len, f) => { const n = Math.max(1, Math.ceil(len * R)); return Array.from({ length: n + 1 }, (_, i) => +f((i / n) * len).toFixed(5)); }, key = 'mix' + ++jobs, off = desktop.engine.onProgress((k, v) => k === key && onProgress(v));
  try {
    const f = await desktop.engine.mix(key, { duration, parts: parts.map((p) => ({ path: pathOf(p.blob), start: p.start, len: p.len, map: line(p.len, p.map), keepPitch: !!p.keepPitch, gain: line(p.len, p.gain) })), music: music?.blob ? { path: pathOf(music.blob), gain: line(duration, music.gain) } : null }); if (!f) return null;
    const file = (await openPaths([f]))[0], n = file.size / 8, out = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SR }); for (let c = 0; c < 2; c++) for (let p = 0; p < n; p += 4e6) out.copyToChannel(new Float32Array(await file.slice((c * n + p) * 4, (c * n + Math.min(n, p + 4e6)) * 4).arrayBuffer()), c, p); return out;
  } catch (e) { console.warn('Engine:', e.message); return undefined; } finally { off(); }
}
export function envelope(buf) {
  const hop = Math.round(buf.sampleRate / ENV_RATE), n = Math.max(1, Math.floor(buf.length / hop)), rms = new Float32Array(n), peak = new Float32Array(n);
  const ch = Math.min(2, buf.numberOfChannels);
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) { let s = 0, p = 0; for (let k = i * hop, e = k + hop; k < e; k++) { const v = d[k]; s += v * v; if (v > p) p = v; else if (-v > p) p = -v; } rms[i] += s / hop / ch; if (p > peak[i]) peak[i] = p; }
  }
  for (let i = 0; i < n; i++) rms[i] = Math.sqrt(rms[i]);
  return { rate: buf.sampleRate / hop, rms, peak, dur: buf.duration };
}
const dB = (v) => 20 * Math.log10(Math.max(1e-6, v));

/** A sensible silence threshold for this recording: above its background noise, well below its speech. */
export function autoThreshold(env, from = 0, to = env.dur) {
  const a = Array.from(env.rms.slice(Math.floor(from * env.rate), Math.ceil(to * env.rate))).sort((x, y) => x - y);
  if (!a.length) return -40;
  const floor = dB(a[Math.floor(a.length * 0.1)]), loud = dB(a[Math.floor(a.length * 0.95)]);
  return Math.round(Math.max(-60, Math.min(-15, Math.max(loud - 30, Math.min(floor + 8, loud - 10)))));
}
/** Parts worth keeping between [from, to] (seconds in the file). */
export function speechSegments(env, from, to, { threshold = -40, minSilence = 0.5, pad = 0.12 } = {}) {
  const i0 = Math.floor(from * env.rate), i1 = Math.min(env.rms.length, Math.ceil(to * env.rate)), raw = [];
  let st = -1;
  for (let i = i0; i < i1; i++) { const loud = dB(env.rms[i]) > threshold; if (loud && st < 0) st = i; if (!loud && st >= 0) { raw.push([st / env.rate, i / env.rate]); st = -1; } }
  if (st >= 0) raw.push([st / env.rate, to]);
  const out = [];
  for (const [a, b] of raw.filter(([a, b]) => b - a > 0.06)) {
    const s = Math.max(from, a - pad), e = Math.min(to, b + pad), last = out[out.length - 1];
    if (last && s - last[1] < Math.max(0.05, minSilence - pad * 2)) last[1] = e; else out.push([s, e]);
  }
  return out;
}

// ---------------------------------------------------------------- placing a clip's sound on the timeline
/**
 * Render `len` seconds of sound. `map(t)` gives the position in the file (seconds) for each moment t.
 * keepPitch uses overlap-add time-stretching (WSOLA), otherwise the pitch follows the speed like a tape.
 */
export function placeAudio(buf, len, map, keepPitch) {
  const N = Math.ceil(len * SR), chs = [0, Math.min(1, buf.numberOfChannels - 1)].map((c) => buf.getChannelData(c)), r = buf.sampleRate, M = buf.length;
  const out = [new Float32Array(N), new Float32Array(N)];
  const steady = Math.abs(map(len) - map(0) - len) < 0.002 && Math.abs(map(len / 2) - map(0) - len / 2) < 0.002;
  if (steady || !keepPitch) {
    const B = 256; // the speed map is smooth, so it is sampled in blocks
    for (let i = 0; i < N; i += B) {
      const p0 = map(i / SR) * r, p1 = map(Math.min(len, (i + B) / SR)) * r, e = Math.min(N, i + B), step = (p1 - p0) / Math.max(1, Math.min(B, N - i));
      for (let k = i, p = p0; k < e; k++, p += step) { const q = Math.floor(p), f = p - q; if (q < 0 || q + 1 >= M) continue; for (let c = 0; c < 2; c++) out[c][k] = chs[c][q] * (1 - f) + chs[c][q + 1] * f; }
    }
    return out;
  }
  const F = Math.round(r * 0.046) & ~1, H = F / 2, S = Math.round(r * 0.012), ratio = r / SR, L = Math.ceil(len * r);
  const win = new Float32Array(F); for (let i = 0; i < F; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / F);
  const tmp = [new Float32Array(L + F), new Float32Array(L + F)], a = chs[0];
  let prev = -1;
  for (let o = 0; o < L; o += H) {
    let p = Math.round(map(Math.min(len, o / r)) * r);
    if (prev >= 0) {
      const want = prev + H; let best = -Infinity, bp = p;
      for (let d = -S; d <= S; d += 4) { const q = p + d; if (q < 0 || q + H >= M || want + H >= M) continue; let s = 0, en = 1e-9; for (let k = 0; k < H; k += 6) { s += a[want + k] * a[q + k]; en += a[q + k] * a[q + k]; } const score = s / Math.sqrt(en); if (score > best) { best = score; bp = q; } }
      p = bp;
    }
    for (let c = 0; c < 2; c++) { const src = chs[c], dst = tmp[c]; for (let k = 0; k < F; k++) { const q = p + k; if (q >= 0 && q < M) dst[o + k] += src[q] * (o === 0 && k < H ? 1 : win[k]); } }
    prev = p;
  }
  for (let i = 0; i < N; i++) { const p = i * ratio, q = Math.floor(p), f = p - q; if (q + 1 < L) for (let c = 0; c < 2; c++) out[c][i] = tmp[c][q] * (1 - f) + tmp[c][q + 1] * f; }
  return out;
}

/** Volume over time for fades, local seconds. */
export function fadeGain(t, len, fin = 0, fout = 0) { let g = 1; if (fin > 0) g = Math.min(g, t / fin); if (fout > 0) g = Math.min(g, (len - t) / fout); return Math.max(0, Math.min(1, g)); }

/** 0…1 "someone is speaking" curve (20 per second) from loudness envelopes placed on the timeline. */
export function speechCurve(parts, duration) {
  const R = 20, n = Math.ceil(duration * R) + 2, raw = new Float32Array(n);
  for (const p of parts) {
    if (!p.env) continue; const th = autoThreshold(p.env);
    for (let t = Math.max(0, p.start); t < Math.min(duration, p.start + p.len); t += 1 / R) { const v = p.env.rms[Math.floor(p.map(t - p.start) * p.env.rate)] || 0; if (dB(v) > th) raw[Math.round(t * R)] = 1; }
  }
  const out = new Float32Array(n); let hold = 0, g = 0;
  for (let i = 0; i < n; i++) { if (raw[i] || raw[i + 2] || raw[i + 4]) hold = 10; else hold--; const target = hold > 0 ? 1 : 0; g += (target - g) * (target > g ? 0.35 : 0.1); out[i] = g; }
  return { rate: R, data: out };
}
export const curveAt = (c, t) => (c ? c.data[Math.min(c.data.length - 1, Math.max(0, Math.round(t * c.rate)))] : 0);

/**
 * Mix everything offline. parts: [{blob, start, len, map, keepPitch, gain(t)}]; music: {blob, gain(T)} loops to the end.
 * Returns an AudioBuffer, or null when there is no sound at all.
 */
export async function mixdown(parts, music, duration, onProgress = () => {}) {
  const fast = await nativeMix(parts, music, duration, onProgress); if (fast !== undefined) return fast;
  const N = Math.ceil(duration * SR), mix = [new Float32Array(N), new Float32Array(N)]; let any = false, done = 0;
  let lastBlob = null, lastBuf = null; // pieces cut from one file come in a row, so it is decoded once
  for (const p of parts) {
    if (p.blob !== lastBlob) { lastBlob = p.blob; lastBuf = await decodeBlob(p.blob); }
    onProgress(++done / (parts.length + 1));
    if (!lastBuf) continue; any = true;
    const s = placeAudio(lastBuf, p.len, p.map, p.keepPitch), o = Math.round(p.start * SR), n = s[0].length, edge = 96;
    for (let i = 0; i < n; i++) { const k = o + i; if (k < 0 || k >= N) continue; const g = p.gain(i / SR) * Math.min(1, i / edge, (n - i) / edge); mix[0][k] += s[0][i] * g; mix[1][k] += s[1][i] * g; }
    await new Promise((r) => setTimeout(r));
  }
  if (music && music.blob) {
    const b = await decodeBlob(music.blob);
    if (b) {
      any = true; const c0 = b.getChannelData(0), c1 = b.getChannelData(Math.min(1, b.numberOfChannels - 1)), k = b.sampleRate / SR; let g = 0;
      for (let i = 0; i < N; i++) { if (i % 480 === 0) g = music.gain(i / SR); const p = (i * k) % (b.length - 1), q = Math.floor(p), f = p - q; mix[0][i] += (c0[q] * (1 - f) + c0[q + 1] * f) * g; mix[1][i] += (c1[q] * (1 - f) + c1[q + 1] * f) * g; }
    }
  }
  if (!any) return null;
  for (const m of mix) for (let i = 0; i < N; i++) { const v = m[i]; if (v > 0.9 || v < -0.9) m[i] = Math.sign(v) * (0.9 + 0.1 * Math.tanh((Math.abs(v) - 0.9) * 10)); } // soft limit, no clipping
  const out = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: SR }); out.copyToChannel(mix[0], 0); out.copyToChannel(mix[1], 1);
  return out;
}

/** Waveform picture as a data URL. at(x 0…1) → seconds in the file. */
export function waveformUrl(env, at, w = 300, h = 34, color = 'rgba(255,255,255,.45)') {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color;
  for (let i = 0; i < w; i++) { const a = Math.floor(at(i / w) * env.rate), b = Math.max(a + 1, Math.floor(at((i + 1) / w) * env.rate)); let p = 0; for (let k = a; k < b; k++) p = Math.max(p, env.peak[k] || 0); const y = Math.max(1, Math.sqrt(p) * h * 0.95); x.fillRect(i, (h - y) / 2, 1, y); }
  return c.toDataURL();
}
