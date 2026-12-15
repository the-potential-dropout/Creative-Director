// Fast export: draws each frame, encodes it with WebCodecs and writes MP4 or WebM. Never skips a frame,
// and is usually quicker than playing the video. Returns null when the device can't do it, so callers can record instead.
let mbP = null;
export const media = () => (mbP ||= import('mediabunny'));

async function choose(pref, targets, withAudio, alpha) {
  if (typeof VideoEncoder === 'undefined') return null;
  const mb = await media();
  const order = alpha ? ['webm'] : pref === 'webm' ? ['webm', 'mp4'] : ['mp4', 'webm'];
  for (const ext of order) {
    let codec = null;
    for (const c of ext === 'mp4' ? ['avc'] : ['vp9', 'vp8']) { let ok = true; for (const t of targets) if (!(await mb.canEncodeVideo(c, { width: t.w, height: t.h, bitrate: t.bps, frameRate: t.fps }).catch(() => false))) { ok = false; break; } if (ok) { codec = c; break; } }
    if (!codec) continue;
    let audio = null;
    if (withAudio) { for (const c of ext === 'mp4' ? ['aac', 'opus'] : ['opus']) if (await mb.canEncodeAudio(c, { numberOfChannels: 2, sampleRate: 48000, bitrate: 192000 }).catch(() => false)) { audio = c; break; } if (!audio) continue; }
    return { mb, ext, codec, audio };
  }
  return null;
}

/**
 * targets: [{w, h, fps, bps, paint(ctx, src)}]; frame(t) draws the picture at time t and returns a canvas.
 * onProgress(0…1) may return false to cancel. Resolves to {ext, type, blobs} | null (unsupported) | {cancelled:true}.
 */
export async function fastEncode({ targets, pref = 'mp4', audio = null, alpha = false, duration, frame, onProgress = () => {} }) {
  const T = targets.map((t) => ({ ...t, w: t.w & ~1, h: t.h & ~1 })), pick = await choose(pref, T, !!audio, alpha);
  if (!pick) return null;
  const { mb, ext, codec } = pick, outs = [];
  try {
    for (const t of T) {
      const c = document.createElement('canvas'); c.width = t.w; c.height = t.h;
      const output = new mb.Output({ format: ext === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(), target: new mb.BufferTarget() });
      const vs = new mb.CanvasSource(c, { codec, bitrate: Math.round(t.bps), keyFrameInterval: 2, ...(alpha ? { alpha: 'keep' } : {}) }); output.addVideoTrack(vs, { frameRate: t.fps });
      let as = null; if (audio) { as = new mb.AudioBufferSource({ codec: pick.audio, bitrate: 192000 }); output.addAudioTrack(as); }
      await output.start(); outs.push({ t, c, x: c.getContext('2d', { alpha }), output, vs, as, last: -1 });
    }
    const fps = Math.max(...T.map((t) => t.fps)), n = Math.max(1, Math.round(duration * fps));
    const rate = audio ? audio.sampleRate : 0; let aPos = 0;
    const addAudio = async (until) => { // keep sound and picture interleaved
      while (audio && aPos < audio.length && aPos / rate < until) {
        const len = Math.min(rate, audio.length - aPos), b = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: rate });
        for (let c = 0; c < 2; c++) b.copyToChannel(audio.getChannelData(c).subarray(aPos, aPos + len), c);
        for (const o of outs) await o.as.add(b); aPos += len;
      }
    };
    for (let i = 0; i < n; i++) {
      const t = i / fps; await addAudio(t + 1);
      const src = await frame(t);
      for (const o of outs) { const k = Math.floor(t * o.t.fps + 1e-6); if (k === o.last) continue; o.last = k; o.t.paint(o.x, src); await o.vs.add(k / o.t.fps, 1 / o.t.fps); }
      if (i % 6 === 0) { if (onProgress(i / n) === false) { for (const o of outs) await o.output.cancel(); return { cancelled: true }; } await new Promise((r) => setTimeout(r)); }
    }
    await addAudio(Infinity);
    const blobs = [], type = ext === 'mp4' ? 'video/mp4' : 'video/webm';
    for (const o of outs) { await o.output.finalize(); blobs.push(new Blob([o.output.target.buffer], { type })); }
    onProgress(1); return { ext, type, blobs };
  } catch (e) { for (const o of outs) await o.output.cancel().catch(() => {}); throw e; }
}

/** Frame-accurate reader for a video file: next() returns the picture for each requested time, in order. */
export async function openFrames(blob, times) {
  const mb = await media();
  const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) { input.dispose(); return null; }
  const first = await track.getFirstTimestamp();
  const it = new mb.CanvasSink(track, { poolSize: 3, alpha: true }).canvasesAtTimestamps(times.map((t) => Math.max(first, t)));
  let last = null;
  return { async next() { const r = await it.next(); if (!r.done && r.value) last = r.value.canvas; return last; }, async close() { await it.return?.(); input.dispose(); } };
}

/** Progress window with a Cancel button, shown during exports. */
export function progressBox(title) {
  const d = document.createElement('dialog'); d.className = 'progress-dlg'; d.setAttribute('aria-label', title);
  d.innerHTML = '<div class="dlg-body"><h2></h2><progress max="100" value="0"></progress><p class="hint" aria-live="polite"></p><div class="dlg-actions"><button class="btn" type="button">Cancel</button></div></div>';
  d.querySelector('h2').textContent = title; document.body.appendChild(d); d.showModal();
  let cancelled = false; const t0 = performance.now(), hint = d.querySelector('.hint'), bar = d.querySelector('progress'); let shown = 0;
  d.querySelector('button').addEventListener('click', () => { cancelled = true; hint.textContent = 'Cancelling…'; }); d.addEventListener('cancel', (e) => { e.preventDefault(); cancelled = true; });
  return {
    label(s) { hint.textContent = s; },
    update(p) { bar.value = p * 100; const now = performance.now(); if (p > 0.03 && now - shown > 900) { shown = now; const left = ((now - t0) / p) * (1 - p) / 1000; hint.textContent = `${Math.round(p * 100)}% · about ${left > 90 ? Math.round(left / 60) + ' min' : Math.max(1, Math.round(left)) + ' s'} left`; } return !cancelled; },
    get cancelled() { return cancelled; }, close() { d.close(); d.remove(); },
  };
}
