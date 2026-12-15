// Social media formats, recommended export settings, danger-zone guides, reframing and DPI helpers.
// Recommendations reflect common platform guidance as of late 2026. Platforms change their limits often,
// so the app always says to double-check the platform's current help pages.

export const PLATFORMS = [
  { id: 'yt', label: 'YouTube (16:9, 1080p)', w: 1920, h: 1080, fps: 30, mbps: 8, zone: 'youtube', note: 'H.264 MP4, AAC audio. About 8 Mbps for 1080p30 (12 Mbps at 60 fps). Keep titles inside the 90% title-safe area.' },
  { id: 'yt4k', label: 'YouTube (16:9, 4K)', w: 3840, h: 2160, fps: 30, mbps: 40, zone: 'youtube', note: '35–45 Mbps for 4K30 (53–68 Mbps at 60 fps). Uploading 4K also gets better YouTube compression for 1080p viewers.' },
  { id: 'shorts', label: 'YouTube Shorts (9:16)', w: 1080, h: 1920, fps: 30, mbps: 10, zone: 'shorts', note: '1080×1920. Keep text out of the bottom quarter (title, channel, buttons) and the right edge.' },
  { id: 'tiktok', label: 'TikTok (9:16)', w: 1080, h: 1920, fps: 30, mbps: 10, zone: 'tiktok', note: '1080×1920, 30 or 60 fps. The caption covers roughly the bottom quarter and buttons the right edge.' },
  { id: 'reels', label: 'Instagram Reels (9:16)', w: 1080, h: 1920, fps: 30, mbps: 8, zone: 'reels', note: '1080×1920. Instagram re-compresses heavily; 5–8 Mbps is plenty. The grid shows a 3:4 centre crop as the cover.' },
  { id: 'story', label: 'Instagram / Facebook Stories (9:16)', w: 1080, h: 1920, fps: 30, mbps: 8, zone: 'stories', note: 'Leave about 250 px clear at the top and bottom for the profile bar and reply box.' },
  { id: 'igfeed', label: 'Instagram feed (4:5 portrait)', w: 1080, h: 1350, fps: 30, mbps: 8, zone: 'feed', note: '4:5 takes the most room in the feed. The profile grid shows a 3:4 centre crop.' },
  { id: 'igsq', label: 'Instagram / Facebook square (1:1)', w: 1080, h: 1080, fps: 30, mbps: 8, zone: 'off', note: '1080×1080.' },
  { id: 'fb', label: 'Facebook feed (4:5)', w: 1080, h: 1350, fps: 30, mbps: 8, zone: 'feed', note: '4:5 or 1:1 recommended for the feed.' },
  { id: 'x', label: 'X / Twitter (16:9)', w: 1920, h: 1080, fps: 30, mbps: 8, zone: 'youtube', note: 'Up to 1920×1200. Long videos may need a paid plan.' },
  { id: 'linkedin', label: 'LinkedIn (16:9)', w: 1920, h: 1080, fps: 30, mbps: 8, zone: 'youtube', note: '1:1 or 4:5 often performs better in the mobile feed.' },
  { id: 'linkedinsq', label: 'LinkedIn (1:1)', w: 1080, h: 1080, fps: 30, mbps: 8, zone: 'off', note: '1080×1080.' },
  { id: 'pinterest', label: 'Pinterest (2:3)', w: 1000, h: 1500, fps: 30, mbps: 6, zone: 'off', note: '2:3 for standard pins; 9:16 also works for video pins.' },
  { id: 'snap', label: 'Snapchat Spotlight (9:16)', w: 1080, h: 1920, fps: 30, mbps: 8, zone: 'stories', note: '1080×1920.' },
  { id: 'twitch', label: 'Twitch / streaming clip (16:9)', w: 1920, h: 1080, fps: 60, mbps: 6, zone: 'youtube', note: '6 Mbps at 1080p60 is a common streaming limit.' },
  { id: 'web', label: 'Website hero (16:9, light)', w: 1280, h: 720, fps: 30, mbps: 3, zone: 'off', note: 'Small file for fast pages. Use the WebM or embed exports for best page speed.' },
];
export const FORMAT_GROUPS = [
  ['Horizontal', ['yt', 'yt4k', 'x', 'linkedin', 'twitch', 'web']],
  ['Vertical', ['shorts', 'tiktok', 'reels', 'story', 'snap']],
  ['Square & portrait', ['igfeed', 'igsq', 'fb', 'linkedinsq', 'pinterest']],
];
export const DPI = [[72, '72 DPI (screens & socials)'], [150, '150 DPI (home printing)'], [300, '300 DPI (professional print)']];
export const QUALITY_MULT = { low: 0.4, medium: 0.7, high: 1, max: 1.8 };

export const ZONES = {
  off: 'No guide', thirds: 'Rule of thirds', youtube: 'YouTube / TV: title & action safe', tiktok: 'TikTok', reels: 'Instagram Reels',
  shorts: 'YouTube Shorts', stories: 'Instagram / Facebook / Snapchat Stories', feed: 'Instagram grid crop (3:4)',
};

/** Draw a danger-zone guide (preview only, never exported). */
export function drawSafeZone(ctx, w, h, id, lineW = 2) {
  if (!id || id === 'off') return;
  ctx.save();
  const red = 'rgba(255,40,60,0.22)', edge = 'rgba(255,60,80,0.9)';
  ctx.lineWidth = lineW; ctx.setLineDash([lineW * 5, lineW * 3]);
  const band = (x, y, bw, bh, label) => {
    ctx.fillStyle = red; ctx.fillRect(x, y, bw, bh); ctx.strokeStyle = edge; ctx.strokeRect(x, y, bw, bh);
    if (label) { ctx.fillStyle = '#fff'; ctx.font = `${Math.max(12, Math.round(h / 60))}px system-ui`; ctx.fillText(label, x + 8, y + Math.max(14, h / 45)); }
  };
  const vertical = { tiktok: [0.08, 0.24, 0.05, 0.13], reels: [0.11, 0.2, 0.05, 0.11], shorts: [0.1, 0.25, 0.05, 0.13], stories: [0.13, 0.13, 0.04, 0.04] }[id];
  if (vertical) {
    const [t, b, l, r] = vertical;
    band(0, 0, w, h * t, 'Top bar');
    band(0, h * (1 - b), w, h * b, id === 'stories' ? 'Reply box' : 'Caption & profile');
    band(0, h * t, w * l, h * (1 - t - b));
    band(w * (1 - r), h * t, w * r, h * (1 - t - b), id === 'stories' ? '' : 'Buttons');
  } else if (id === 'youtube') {
    ctx.strokeStyle = edge; ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
    ctx.strokeStyle = 'rgba(255,200,60,.95)'; ctx.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
    ctx.fillStyle = '#fff'; ctx.font = `${Math.max(12, Math.round(h / 45))}px system-ui`;
    ctx.fillText('Action safe', w * 0.05 + 8, h * 0.05 + h / 30); ctx.fillText('Title safe', w * 0.1 + 8, h * 0.1 + h / 30);
  } else if (id === 'feed') {
    const cw = Math.min(w, (h * 3) / 4), ch = Math.min(h, (w * 4) / 3), x = (w - cw) / 2, y = (h - ch) / 2;
    ctx.fillStyle = red; ctx.fillRect(0, 0, w, y); ctx.fillRect(0, y + ch, w, h - y - ch); ctx.fillRect(0, y, x, ch); ctx.fillRect(x + cw, y, w - x - cw, ch);
    ctx.strokeStyle = edge; ctx.strokeRect(x, y, cw, ch);
  } else if (id === 'thirds') {
    ctx.strokeStyle = 'rgba(120,160,255,.8)';
    for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo((w * i) / 3, 0); ctx.lineTo((w * i) / 3, h); ctx.moveTo(0, (h * i) / 3); ctx.lineTo(w, (h * i) / 3); ctx.stroke(); }
  }
  ctx.restore();
}

/** Draw `src` into a W×H context: 'fill' (crop), 'fit' (letterbox), or 'blur' (fit over a blurred fill). */
export function reframe(ctx, src, W, H, mode = 'blur', bg = '#000') {
  const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
  if (!sw || !sh) return;
  const cover = Math.max(W / sw, H / sh), fit = Math.min(W / sw, H / sh);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  if (mode === 'fill') { ctx.drawImage(src, (W - sw * cover) / 2, (H - sh * cover) / 2, sw * cover, sh * cover); return; }
  if (mode === 'blur') {
    ctx.save(); ctx.filter = `blur(${Math.round(Math.max(W, H) / 40)}px) brightness(0.7)`;
    ctx.drawImage(src, (W - sw * cover * 1.1) / 2, (H - sh * cover * 1.1) / 2, sw * cover * 1.1, sh * cover * 1.1); ctx.restore();
  }
  ctx.drawImage(src, (W - sw * fit) / 2, (H - sh * fit) / 2, sw * fit, sh * fit);
}

/** Add a pHYs (DPI) chunk to PNG bytes. */
export function pngWithDpi(bytes, dpi) {
  if (!dpi || dpi === 72) return bytes;
  const ppm = Math.round(dpi / 0.0254);
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = new Uint8Array(21), dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9); chunk.set([112, 72, 89, 115], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
  dv.setUint32(17, crc(chunk.subarray(4, 17)));
  const at = 33; // after the 8-byte signature and the 25-byte IHDR chunk
  const out = new Uint8Array(bytes.length + 21);
  out.set(bytes.subarray(0, at), 0); out.set(chunk, at); out.set(bytes.subarray(at), at + 21);
  return out;
}

export function platformChecklist(selected = []) {
  return FORMAT_GROUPS.map(([g, ids]) => `<fieldset class="plat"><legend>${g}</legend>${ids.map((id) => {
    const p = PLATFORMS.find((x) => x.id === id);
    return `<label class="row"><input type="checkbox" name="plat" value="${id}" ${selected.includes(id) ? 'checked' : ''}> ${p.label} <small class="hint">${p.w}×${p.h} · ${p.fps} fps · ~${p.mbps} Mbps</small></label>`;
  }).join('')}</fieldset>`).join('');
}
export function specsReadme(ids, extra = '') {
  return `# Export bundle\n\nMade with Creative Director by The Potential Dropout.\n\n| Platform | Size | FPS | Bitrate used | Tips |\n|---|---|---|---|---|\n${ids.map((id) => {
    const p = PLATFORMS.find((x) => x.id === id); return `| ${p.label} | ${p.w}×${p.h} | ${p.fps} | ~${p.mbps} Mbps | ${p.note} |`;
  }).join('\n')}\n\n${extra}\nPlatforms change their limits often. Check each platform's current upload guidelines before posting.\n`;
}
export const mimeFor = (pref) => {
  const mp4 = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.640028', 'video/mp4'];
  const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm'];
  return (pref === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm]).find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || null;
};
