// Green screen (chroma key) on the GPU, and person cut-out with an on-device model (MediaPipe selfie segmenter).
export const newCut = () => ({ mode: 'none', color: '#00c040', sim: 35, smooth: 12, spill: 60, feather: 30 });

const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
const FS = `precision highp float;varying vec2 uv;uniform sampler2D src;uniform vec3 key;uniform float sim,smo,spill;
vec2 cc(vec3 c){return vec2(dot(c,vec3(-.1687,-.3313,.5)),dot(c,vec3(.5,-.4187,-.0813)));}
void main(){vec4 t=texture2D(src,uv);vec3 c=t.rgb;vec2 k=cc(key);float d=distance(cc(c),k);
 float a=smoothstep(sim,sim+smo+.001,d);
 float near=1.-smoothstep(sim,sim+smo+spill*.35+.001,d);float g=dot(c,vec3(.2126,.7152,.0722));
 if(key.g>=key.r&&key.g>=key.b){c.g=mix(c.g,min(c.g,max(c.r,c.b)),spill);}else if(key.b>=key.r){c.b=mix(c.b,min(c.b,max(c.r,c.g)),spill);}
 c=mix(c,vec3(g),near*spill*.5);gl_FragColor=vec4(c,t.a*a);}`;
let gl = null, cv = null, U = {};
function init() {
  if (gl !== null) return !!gl;
  try {
    cv = document.createElement('canvas'); gl = cv.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true }); if (!gl) throw 0;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const l = gl.getAttribLocation(p, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['key', 'sim', 'smo', 'spill']) U[n] = gl.getUniformLocation(p, n);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    return true;
  } catch { gl = false; return false; }
}
function chroma(src, k, w, h) {
  if (!init()) return src;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  gl.viewport(0, 0, w, h);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch { return src; }
  const n = parseInt(k.color.slice(1), 16);
  gl.uniform3f(U.key, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  gl.uniform1f(U.sim, (k.sim / 100) * 0.45); gl.uniform1f(U.smo, (k.smooth / 100) * 0.4); gl.uniform1f(U.spill, k.spill / 100);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return cv;
}

// ---------------------------------------------------------------- person cut-out
let seg = null, segP = null, mask = null, out = null;
export const personReady = () => !!seg;
export function loadPerson() {
  return (segP ||= (async () => {
    const { ImageSegmenter } = await import('@mediapipe/tasks-vision'), base = new URL('./seg/', document.baseURI).href;
    const files = { wasmLoaderPath: base + 'vision_wasm_internal.js', wasmBinaryPath: base + 'vision_wasm_internal.wasm' };
    const opts = (delegate) => ({ baseOptions: { modelAssetPath: base + 'selfie_segmenter.tflite', delegate }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
    try { seg = await ImageSegmenter.createFromOptions(files, opts('GPU')); } catch { seg = await ImageSegmenter.createFromOptions(files, opts('CPU')); }
    mask = document.createElement('canvas'); out = document.createElement('canvas'); return seg;
  })().catch((e) => { segP = null; throw e; }));
}
function person(src, k, w, h) {
  if (!seg) return src;
  // the model looks at a small copy, then its soft mask is scaled back up
  const s = 256 / Math.max(w, h), sw = Math.max(1, Math.round(w * s)), sh = Math.max(1, Math.round(h * s)); out.width = sw; out.height = sh;
  out.getContext('2d').drawImage(src, 0, 0, sw, sh);
  seg.segment(out, (r) => {
    const m = r.confidenceMasks[0], f = m.getAsFloat32Array(); mask.width = m.width; mask.height = m.height;
    const x = mask.getContext('2d'), img = x.createImageData(m.width, m.height), soft = 0.05 + (k.feather / 100) * 0.45;
    for (let i = 0; i < f.length; i++) img.data[i * 4 + 3] = 255 * Math.max(0, Math.min(1, (f[i] - (0.5 - soft)) / (2 * soft)));
    x.putImageData(img, 0, 0);
  });
  out.width = w; out.height = h; const x = out.getContext('2d'); x.drawImage(src, 0, 0, w, h);
  x.globalCompositeOperation = 'destination-in'; x.imageSmoothingQuality = 'high'; x.drawImage(mask, 0, 0, w, h); x.globalCompositeOperation = 'source-over';
  return out;
}
/** Returns a picture with the background made transparent. */
export function applyCut(src, k, w, h) { return k.mode === 'chroma' ? chroma(src, k, w, h) : k.mode === 'person' ? person(src, k, w, h) : src; }

// ---------------------------------------------------------------- focus detection & focus effect
export const FOCUS = { off: 'Off', auto: 'Automatic (finds what is sharpest)', person: 'Person (blurs the background)', point: 'A spot I choose', tilt: 'Tilt-shift (miniature)' };
export const newFocus = () => ({ mode: 'off', blur: 45, dim: 0, size: 45, soft: 60, x: 50, y: 50 });
const A = document.createElement('canvas'), B = document.createElement('canvas'), C = document.createElement('canvas'), P = document.createElement('canvas');
const put = (c, w, h) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext('2d', { willReadFrequently: c === P }); x.globalCompositeOperation = 'source-over'; x.filter = 'none'; x.clearRect(0, 0, w, h); return x; };
/** Fine detail (sharpness) across a small copy of the picture. */
function sharpness(src, w, h) {
  const W = 160, H = Math.max(2, Math.round((W * h) / w)), x = put(P, W, H); x.drawImage(src, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data, g = new Float32Array(W * H), e = new Float32Array(W * H);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  for (let y = 1; y < H - 1; y++) for (let i = 1; i < W - 1; i++) { const k = y * W + i; e[k] = Math.abs(4 * g[k] - g[k - 1] - g[k + 1] - g[k - W] - g[k + W]); } return { e, W, H };
}
/** Where the picture is in focus, in percent, with a light preference for the middle. */
export function detectFocus(src, w, h) {
  const { e, W, H } = sharpness(src, w, h), R = 5; let top = [...e].sort((a, b) => b - a)[Math.floor(e.length * 0.08)] || 1, sx = 0, sy = 0, sw = 0;
  for (let y = R; y < H - R; y += 2) for (let x = R; x < W - R; x += 2) { let s = 0; for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) s += Math.min(2, e[(y + j) * W + x + i] / top); const c = 1 - 0.35 * Math.hypot(x / W - 0.5, y / H - 0.5) * 1.4, v = Math.pow(s * c, 3); sx += x * v; sy += y * v; sw += v; }
  return sw ? { x: (sx / sw / W) * 100, y: (sy / sw / H) * 100 } : { x: 50, y: 50 };
}
export function applyFocus(src, it, w, h, peaking) {
  const f = it.focus; let out = src;
  if (f.mode !== 'off') {
    const b = put(B, w, h), r = (f.blur / 100) * Math.max(w, h) * 0.022; b.filter = r > 0.3 ? `blur(${r}px)` : 'none'; b.drawImage(src, -r, -r, w + r * 2, h + r * 2); b.filter = 'none'; if (f.dim) { b.globalCompositeOperation = 'source-atop'; b.fillStyle = `rgba(0,0,0,${f.dim / 110})`; b.fillRect(0, 0, w, h); b.globalCompositeOperation = 'source-over'; }
    const a = put(A, w, h);
    if (f.mode === 'person') { if (seg) a.drawImage(person(src, { feather: f.soft }, w, h), 0, 0); else a.drawImage(src, 0, 0); }
    else {
      let x = f.x, y = f.y; if (f.mode === 'auto') { const d = detectFocus(src, w, h), s = it._foc; it._foc = s ? { x: s.x + (d.x - s.x) * 0.12, y: s.y + (d.y - s.y) * 0.12 } : d; x = it._foc.x; y = it._foc.y; } // glide, don't jump
      a.drawImage(src, 0, 0, w, h); a.globalCompositeOperation = 'destination-in'; let g; const R = (f.size / 100) * Math.max(w, h) * 0.62, inner = Math.max(0, 1 - f.soft / 100) * 0.95;
      if (f.mode === 'tilt') { const c = (y / 100) * h, H = (f.size / 100) * h * 0.6, st = (v) => Math.max(0, Math.min(1, v)); g = a.createLinearGradient(0, c - H, 0, c + H); g.addColorStop(0, '#0000'); g.addColorStop(st(0.5 - inner / 2), '#000'); g.addColorStop(st(0.5 + inner / 2), '#000'); g.addColorStop(1, '#0000'); } else { g = a.createRadialGradient((x / 100) * w, (y / 100) * h, R * inner, (x / 100) * w, (y / 100) * h, R); g.addColorStop(0, '#000'); g.addColorStop(1, '#0000'); }
      a.fillStyle = g; a.fillRect(0, 0, w, h);
    }
    a.globalCompositeOperation = 'source-over'; const c = put(C, w, h); c.drawImage(B, 0, 0); c.drawImage(A, 0, 0); out = C;
  }
  if (peaking) { // outline what is in focus
    const { e, W, H } = sharpness(src, w, h), top = [...e].sort((a, b) => b - a)[Math.floor(e.length * 0.06)] || 1, x = P.getContext('2d'), im = x.createImageData(W, H); for (let i = 0; i < e.length; i++) if (e[i] > top && e[i] > 12) { im.data[i * 4] = 255; im.data[i * 4 + 1] = 60; im.data[i * 4 + 3] = 235; } x.putImageData(im, 0, 0);
    const c = out === C ? C.getContext('2d') : put(C, w, h); if (out !== C) c.drawImage(src, 0, 0, w, h); c.imageSmoothingEnabled = false; c.drawImage(P, 0, 0, w, h); c.imageSmoothingEnabled = true; out = C;
  }
  return out;
}
