// Film straight into the video editor: camera and microphone, as many takes as you like, keep the good ones.
// The device asks for permission, and the camera is only on while this window is open.
import { toast, esc } from './ui.js';
import { desktop, isNative, writeToDisk, openPaths } from './storage.js';
import { media } from './encode.js';
import { VE } from './videoeditor.js';

const opt = (l, v) => l.map(([k, t]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('');
/** Recordings don't say how long they are and can't be jumped through. Repacking fixes both without changing the picture. */
async function tidy(blob) {
  try {
    const mb = await media(), input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS }), mp4 = blob.type.includes('mp4'), out = new mb.Output({ format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(), target: new mb.BufferTarget() });
    const c = await mb.Conversion.init({ input, output: out, showWarnings: false }); if (!c.isValid) return blob; await c.execute(); return new Blob([out.target.buffer], { type: mp4 ? 'video/mp4' : 'video/webm' });
  } catch (e) { console.warn('Repack:', e); return blob; }
}
const friendly = (e) => ({ NotAllowedError: 'Camera or microphone access was refused. Allow it for Creative Director in your browser or device settings, then try again.', NotFoundError: 'No camera or microphone was found.', NotReadableError: 'The camera is being used by another app. Close that app and try again.', OverconstrainedError: 'The camera can\'t film at that size.' }[e.name] || e.message || String(e));

export function openTakes() {
  const { V } = VE; VE.pause(); const d = document.createElement('dialog'); d.className = 'takes'; d.setAttribute('aria-label', 'Record video'); const canScreen = !isNative && !desktop && navigator.mediaDevices?.getDisplayMedia;
  d.innerHTML = `<div class="tk"><div class="tk-view"><video id="tk-v" autoplay playsinline muted></video><div class="tk-count" id="tk-count" aria-live="assertive"></div><div class="tk-live" id="tk-live" hidden>● <span id="tk-time">0:00</span></div><div class="tk-guide" id="tk-guide"></div></div>
    <aside class="tk-side"><h2>Record</h2><p class="hint" id="tk-msg" aria-live="polite">Asking for the camera…</p>
      <label class="field">Film <select id="tk-src">${opt([['cam', 'Camera and microphone'], ['mic', 'Microphone only'], ...(canScreen ? [['screen', 'My screen and microphone']] : [])], 'cam')}</select></label>
      <label class="field" data-cam>Camera <select id="tk-cam"></select></label><label class="field">Microphone <select id="tk-mic"></select></label><meter id="tk-meter" min="0" max="1" low="0.02" high="0.85" aria-label="Microphone level"></meter>
      <div class="grid2"><label class="field" data-cam>Quality <select id="tk-q">${opt([['720', '720p'], ['1080', '1080p'], ['2160', '4K']], '1080')}</select></label><label class="field">Countdown <select id="tk-cd">${opt([['0', 'None'], ['3', '3 seconds'], ['5', '5 seconds'], ['10', '10 seconds']], '3')}</select></label></div>
      <label class="row" data-cam><input type="checkbox" id="tk-mir" checked> Mirror the preview (not the recording)</label><label class="row"><input type="checkbox" id="tk-ns" checked> Reduce background noise</label>
      <h3>Takes</h3><div id="tk-list" class="tk-list"><p class="hint">Your takes appear here. Record as many as you need.</p></div></aside>
    <div class="tk-bar"><button class="btn" id="tk-close">Close</button><button class="btn tk-rec" id="tk-rec" disabled>⏺ Record</button><button class="btn" id="tk-ov" disabled>Add as overlay</button><button class="btn primary" id="tk-add" disabled>Add ticked takes to the video</button></div></div>`;
  document.body.appendChild(d); d.showModal(); const $ = (s) => d.querySelector(s), v = $('#tk-v'), takes = []; let stream = null, mr = null, ac = null, raf = 0, t0 = 0, counting = 0, closed = false, opening = 0;
  const stopStream = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; cancelAnimationFrame(raf); ac?.close().catch(() => {}); ac = null; };
  async function openStream() {
    const n = ++opening; stopStream(); $('#tk-rec').disabled = true; const src = $('#tk-src').value, h = +$('#tk-q').value, tall = V.h > V.w && isNative, audio = { echoCancellation: $('#tk-ns').checked, noiseSuppression: $('#tk-ns').checked, autoGainControl: true, ...($('#tk-mic').value ? { deviceId: { exact: $('#tk-mic').value } } : {}) };
    d.querySelectorAll('[data-cam]').forEach((e) => (e.hidden = src !== 'cam')); $('#tk-msg').textContent = 'Asking for permission…';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Recording needs a secure (https) page or the app.'); let s; const w = Math.round((h * 16) / 9);
      if (src === 'cam') s = await navigator.mediaDevices.getUserMedia({ audio, video: { width: { ideal: tall ? h : w }, height: { ideal: tall ? w : h }, frameRate: { ideal: 30 }, ...($('#tk-cam').value ? { deviceId: { exact: $('#tk-cam').value } } : { facingMode: 'user' }) } });
      else { s = await navigator.mediaDevices.getUserMedia({ audio }); if (src === 'screen') { const sc = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 } }); sc.getVideoTracks()[0].addEventListener('ended', () => mr && record()); s.addTrack(sc.getVideoTracks()[0]); } }
      if (closed || n !== opening) return s.getTracks().forEach((t) => t.stop()); stream = s; v.srcObject = s; v.classList.toggle('mirror', src === 'cam' && $('#tk-mir').checked); const cam = s.getVideoTracks()[0]?.getSettings(); $('#tk-msg').textContent = cam ? `Ready. ${cam.width} × ${cam.height} at ${Math.round(cam.frameRate || 30)} frames a second.` : 'Ready. Sound only.'; $('#tk-rec').disabled = false; meter(); await listDevices();
    } catch (e) { if (n === opening) { $('#tk-msg').textContent = friendly(e); } }
  }
  async function listDevices() { const l = await navigator.mediaDevices.enumerateDevices(); for (const [id, kind, name] of [['#tk-cam', 'videoinput', 'Camera'], ['#tk-mic', 'audioinput', 'Microphone']]) { const cur = stream?.getTracks().find((t) => t.kind === (kind === 'videoinput' ? 'video' : 'audio'))?.getSettings().deviceId || ''; $(id).innerHTML = opt(l.filter((x) => x.kind === kind && x.deviceId).map((x, i) => [x.deviceId, x.label || `${name} ${i + 1}`]), cur); } }
  function meter() { if (!stream.getAudioTracks().length) return; ac = new AudioContext(); const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(an); const b = new Float32Array(1024); let p = 0; const tick = () => { if (!ac) return; an.getFloatTimeDomainData(b); let m = 0; for (const x of b) m = Math.max(m, Math.abs(x)); p = Math.max(m, p * 0.9); $('#tk-meter').value = p; if (mr) { const s = Math.floor((performance.now() - t0) / 1000); $('#tk-time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } raf = requestAnimationFrame(tick); }; tick(); }
  async function record() {
    const b = $('#tk-rec'); if (counting) { counting = 0; return; } if (mr) { mr.state !== 'inactive' && mr.stop(); return; } if (!stream) return;
    counting = 1; b.textContent = 'Cancel'; for (let i = +$('#tk-cd').value; i > 0 && counting && !closed; i--) { $('#tk-count').textContent = i; await new Promise((r) => setTimeout(r, 1000)); } $('#tk-count').textContent = ''; if (!counting || closed || !stream) { counting = 0; b.textContent = '⏺ Record'; return; } counting = 0;
    const sound = !stream.getVideoTracks().length, type = (sound ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'] : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']).find((t) => MediaRecorder.isTypeSupported(t)), bits = [], st = stream.getVideoTracks()[0]?.getSettings();
    mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 192000, ...(st ? { videoBitsPerSecond: Math.round(Math.max(5e6, ((st.width * st.height) / 2073600) * 14e6)) } : {}) }); mr.ondataavailable = (e) => e.data.size && bits.push(e.data);
    mr.onerror = (e) => toast('Recording problem: ' + (e.error?.message || 'unknown'), 6000); mr.onstop = async () => {
      const secs = (performance.now() - t0) / 1000, mime = (mr.mimeType || type || '').split(';')[0]; mr = null; b.textContent = '⏺ Record again'; b.classList.remove('on'); $('#tk-live').hidden = true; for (const s of ['#tk-src', '#tk-cam', '#tk-mic', '#tk-q', '#tk-ns']) $(s).disabled = false; if (!bits.length) return toast('Nothing was recorded.');
      const take = { n: takes.length + 1, secs, on: true, sound, blob: new Blob(bits, { type: mime }) }; takes.push(take); list(); if (!sound) { take.busy = true; list(); take.blob = await tidy(take.blob); take.busy = false; list(); }
    };
    mr.start(1000); t0 = performance.now(); b.textContent = '⏹ Stop'; b.classList.add('on'); $('#tk-live').hidden = false; for (const s of ['#tk-src', '#tk-cam', '#tk-mic', '#tk-q', '#tk-ns']) $(s).disabled = true;
  }
  function list() {
    $('#tk-list').innerHTML = takes.map((t, i) => (t.gone ? '' : `<div class="item"><label class="row"><input type="checkbox" data-on="${i}" ${t.on ? 'checked' : ''}> Take ${t.n}</label><small>${t.busy ? 'finishing…' : t.secs.toFixed(1) + ' s'}</small><button class="btn sm" data-play="${i}" ${t.busy ? 'disabled' : ''}>▶ Watch</button><button class="btn sm" data-del="${i}">Delete</button></div>`)).join('') || '<p class="hint">No takes yet.</p>'; const ok = takes.some((t) => t.on && !t.gone) && !takes.some((t) => t.busy); $('#tk-add').disabled = $('#tk-ov').disabled = !ok;
  }
  function watch(t) { if (mr) return; const live = v.srcObject; if (v.src) { URL.revokeObjectURL(v.src); v.removeAttribute('src'); } v.srcObject = null; v.src = URL.createObjectURL(t.blob); v.muted = false; v.controls = true; v.classList.remove('mirror'); v.play().catch(() => {}); v.onended = () => { URL.revokeObjectURL(v.src); v.removeAttribute('src'); v.srcObject = stream || live; v.muted = true; v.controls = false; v.classList.toggle('mirror', $('#tk-src').value === 'cam' && $('#tk-mir').checked); v.onended = null; }; }
  async function add(overlay) {
    const use = takes.filter((t) => t.on && !t.gone); $('#tk-msg').textContent = 'Adding…'; const files = []; for (const t of use) { const ext = t.blob.type.includes('mp4') ? (t.sound ? 'm4a' : 'mp4') : 'webm', name = `${t.sound ? 'Recording' : 'Take'} ${new Date().toISOString().slice(0, 10)} ${t.n}.${ext}`; if (desktop) { try { files.push((await openPaths([await writeToDisk(t.blob, name)]))[0]); continue; } catch (e) { console.warn(e); } } files.push(new File([t.blob], name, { type: t.blob.type })); }
    close(true); await VE.addMedia(files, overlay); toast(`Added ${files.length} take${files.length > 1 ? 's' : ''}. Trim them by dragging their edges.`);
  }
  async function close(force) { if (mr) return record(); if (!force && takes.some((t) => !t.gone) && !confirm2()) return; closed = true; opening++; stopStream(); if (v.src) URL.revokeObjectURL(v.src); d.close(); d.remove(); }
  let warned = false; function confirm2() { if (warned) return true; warned = true; $('#tk-msg').textContent = 'Your takes aren\'t in the video yet. Press Close again to throw them away.'; return false; }
  $('#tk-rec').addEventListener('click', record); $('#tk-close').addEventListener('click', () => close(false)); d.addEventListener('cancel', (e) => { e.preventDefault(); close(false); }); $('#tk-add').addEventListener('click', () => add(false)); $('#tk-ov').addEventListener('click', () => add(true));
  for (const s of ['#tk-src', '#tk-cam', '#tk-mic', '#tk-q', '#tk-ns']) $(s).addEventListener('change', openStream); $('#tk-mir').addEventListener('change', (e) => v.classList.toggle('mirror', e.target.checked && $('#tk-src').value === 'cam'));
  $('#tk-list').addEventListener('click', (e) => { const p = e.target.closest('[data-play]'), x = e.target.closest('[data-del]'); if (p) watch(takes[+p.dataset.play]); if (x) { const t = takes[+x.dataset.del]; t.gone = true; t.blob = null; list(); } }); $('#tk-list').addEventListener('change', (e) => { if (e.target.dataset.on !== undefined) { takes[+e.target.dataset.on].on = e.target.checked; list(); } });
  openStream();
}
