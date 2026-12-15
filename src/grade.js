// Colour grading and effects on the GPU (WebGL). Looks are parametric "LUTs" written for Creative Director,
// plus support for your own .cube LUT files. Cinematic looks are original approximations of well-known film styles;
// they are not affiliated with or endorsed by any filmmaker or studio.

const Z = [0, 0, 0], ONE = [1, 1, 1];
const look = (o) => ({ lift: Z, gamma: ONE, gain: ONE, sat: 1, con: 0, curve: 0, temp: 0, tint: 0, fade: 0, sh: Z, hi: Z, split: 0, bleach: 0, mono: 0, monoTint: [1, 1, 1], fx: {}, ...o });

export const LOOK_GROUPS = [
  ['Cinematic vibes', [
    ['mob-epic', 'Mob epic (Scorsese-style)', 'Warm amber, rich reds, deep shadows', look({ lift: [0.02, 0.0, -0.01], gain: [1.08, 1.0, 0.88], sat: 1.15, con: 0.18, curve: 0.3, temp: 0.25, sh: [0.06, 0.02, -0.02], hi: [0.08, 0.05, -0.03], split: 0.6, fx: { grain: 18, vignette: 30 } })],
    ['neon-noir', 'Neon noir action (John Wick-style)', 'Cyan and magenta neon, crushed blacks', look({ lift: [-0.03, -0.01, 0.02], gain: [0.95, 1.0, 1.1], sat: 1.25, con: 0.3, curve: 0.45, temp: -0.25, tint: 0.12, sh: [0.0, 0.06, 0.1], hi: [0.12, -0.02, 0.1], split: 0.8, fx: { glow: 25, vignette: 35, grain: 10 } })],
    ['rom-com', 'Rom-com glow', 'Bright, warm, soft and pastel', look({ lift: [0.05, 0.04, 0.04], gain: [1.06, 1.03, 1.0], gamma: [1.08, 1.06, 1.04], sat: 1.05, con: -0.12, temp: 0.18, tint: -0.04, fade: 0.12, hi: [0.05, 0.03, 0.04], split: 0.5, fx: { glow: 30 } })],
    ['surreal-dread', 'Surreal dread (Lynch-style)', 'Blood reds, sickly greens, deep black', look({ lift: [-0.02, 0.0, -0.03], gain: [1.12, 1.02, 0.9], sat: 1.2, con: 0.28, curve: 0.5, temp: 0.05, tint: -0.1, sh: [0.03, 0.04, -0.02], hi: [0.1, -0.02, -0.04], split: 0.7, fx: { vignette: 55, grain: 25 } })],
    ['neon-nostalgia', 'Neon nostalgia (Wong Kar-wai-style)', 'Saturated greens and reds, smeared glow, grain', look({ lift: [0.0, 0.03, 0.0], gain: [1.1, 1.04, 0.86], sat: 1.35, con: 0.15, temp: 0.12, tint: -0.14, sh: [-0.02, 0.07, 0.02], hi: [0.1, 0.06, -0.04], split: 0.8, fx: { grain: 35, glow: 40, chroma: 10 } })],
    ['indie-muted', 'Indie muted (A24-style)', 'Desaturated, lifted blacks, natural and quiet', look({ lift: [0.04, 0.045, 0.05], gain: [0.98, 0.99, 0.98], sat: 0.78, con: -0.05, temp: 0.04, fade: 0.18, sh: [0.0, 0.02, 0.03], hi: [0.03, 0.02, 0.0], split: 0.4, fx: { grain: 22 } })],
    ['teal-orange', 'Blockbuster teal & orange', 'Warm skin, teal shadows', look({ lift: [-0.02, 0.01, 0.04], gain: [1.08, 1.0, 0.92], sat: 1.15, con: 0.2, curve: 0.3, sh: [-0.03, 0.04, 0.08], hi: [0.08, 0.03, -0.05], split: 0.9, fx: { vignette: 20 } })],
    ['war-bleach', 'War film bleach bypass', 'Silvery, gritty, low colour', look({ sat: 0.55, con: 0.35, curve: 0.4, bleach: 0.7, temp: -0.05, sh: [0, 0.01, 0.02], split: 0.3, fx: { grain: 30, vignette: 25, sharpen: 30 } })],
    ['thriller-green', 'Thriller green (Fincher-style)', 'Cold green-yellow, desaturated, precise', look({ lift: [-0.01, 0.01, -0.02], gain: [0.98, 1.04, 0.86], sat: 0.75, con: 0.22, curve: 0.3, tint: -0.12, temp: 0.05, sh: [0.0, 0.04, 0.03], hi: [0.04, 0.06, -0.02], split: 0.6, fx: { vignette: 25 } })],
    ['pastel-storybook', 'Pastel storybook (Wes Anderson-style)', 'Candy pastels, warm and flat', look({ lift: [0.06, 0.04, 0.05], gain: [1.05, 1.0, 0.95], sat: 1.2, con: -0.1, temp: 0.15, tint: 0.06, fade: 0.1, hi: [0.06, 0.03, 0.04], split: 0.5 })],
    ['desert-apocalypse', 'Desert apocalypse', 'Blazing orange, steel-blue nights', look({ gain: [1.15, 1.0, 0.78], sat: 1.4, con: 0.32, curve: 0.4, temp: 0.35, sh: [-0.02, 0.03, 0.08], hi: [0.12, 0.05, -0.06], split: 0.8, fx: { sharpen: 25, vignette: 25 } })],
    ['scifi-haze', 'Sci-fi haze (Blade Runner-style)', 'Orange smog and cold teal', look({ lift: [0.03, 0.02, 0.0], gain: [1.1, 0.98, 0.85], sat: 1.05, con: 0.1, temp: 0.2, fade: 0.12, sh: [-0.02, 0.04, 0.07], hi: [0.12, 0.05, -0.02], split: 0.8, fx: { glow: 35, grain: 12 } })],
    ['digital-matrix', 'Digital green code', 'Green cast, hard contrast', look({ gain: [0.9, 1.08, 0.88], sat: 0.8, con: 0.3, curve: 0.4, tint: -0.25, sh: [0, 0.05, 0.02], split: 0.6, fx: { vignette: 30 } })],
    ['epic-natural', 'Epic natural (IMAX-style)', 'Clean, deep, true-to-life contrast', look({ sat: 1.05, con: 0.15, curve: 0.25, temp: 0.03, fx: { sharpen: 20, grain: 6 } })],
    ['glitter-night', 'Glitter night (Euphoria-style)', 'Purple-pink haze, glowing skin', look({ lift: [0.03, 0.0, 0.05], gain: [1.06, 0.95, 1.1], sat: 1.25, con: 0.1, tint: 0.18, sh: [0.03, -0.01, 0.08], hi: [0.1, 0.02, 0.08], split: 0.8, fx: { glow: 45, grain: 10 } })],
    ['moonlit', 'Moonlit (Moonlight-style)', 'Rich teal-magenta, glowing skin tones', look({ lift: [0.0, 0.02, 0.04], gain: [1.06, 0.98, 1.04], sat: 1.25, con: 0.1, tint: 0.06, sh: [0.0, 0.04, 0.08], hi: [0.08, 0.02, 0.06], split: 0.7, fx: { glow: 20, grain: 12 } })],
    ['film-noir', 'Classic film noir', 'High-contrast black & white', look({ mono: 1, con: 0.45, curve: 0.5, fx: { grain: 30, vignette: 50 } })],
    ['western', 'Dusty western', 'Sun-baked sepia and dust', look({ gain: [1.1, 1.0, 0.8], sat: 0.75, con: 0.2, temp: 0.3, fade: 0.08, hi: [0.08, 0.05, 0.0], split: 0.6, fx: { grain: 25, vignette: 35 } })],
    ['horror-cold', 'Horror cold', 'Blue-green chill, crushed shadows', look({ lift: [-0.03, -0.01, 0.0], gain: [0.85, 0.98, 1.08], sat: 0.7, con: 0.25, curve: 0.4, temp: -0.3, tint: -0.06, split: 0.5, sh: [0, 0.03, 0.06], fx: { vignette: 55, grain: 20 } })],
    ['day-for-night', 'Day for night', 'Turn daylight into moonlight', look({ gain: [0.55, 0.65, 0.85], gamma: [0.85, 0.85, 0.9], sat: 0.6, con: 0.15, temp: -0.4, fx: { vignette: 40 } })],
    ['print-film', 'Warm print film', 'Classic cinema print warmth', look({ lift: [0.01, 0.0, 0.01], gain: [1.05, 1.0, 0.92], sat: 1.05, con: 0.16, curve: 0.35, temp: 0.1, sh: [0.0, 0.02, 0.03], hi: [0.05, 0.03, 0.0], split: 0.5, fx: { grain: 15, glow: 12 } })],
    ['soft-film', 'Soft film stock', 'Gentle, low-contrast film', look({ lift: [0.03, 0.03, 0.035], sat: 0.92, con: -0.08, temp: 0.03, fade: 0.1, fx: { grain: 18 } })],
  ]],
  ['Retro & stylized', [
    ['70s', '1970s film', 'Warm, faded, yellow-orange', look({ lift: [0.05, 0.04, 0.0], gain: [1.08, 1.02, 0.85], sat: 0.85, con: -0.05, temp: 0.3, fade: 0.2, fx: { grain: 35, vignette: 30 } })],
    ['kodachrome', 'Kodachrome-style slide', 'Punchy reds and blues', look({ gain: [1.05, 0.98, 1.0], sat: 1.3, con: 0.25, curve: 0.3, temp: 0.05, fx: { grain: 15 } })],
    ['super8', 'Super 8 home movie', 'Soft, warm, heavy grain and vignette', look({ lift: [0.04, 0.03, 0.0], gain: [1.05, 1.0, 0.85], sat: 0.9, con: 0.05, temp: 0.25, fade: 0.12, fx: { grain: 60, vignette: 60, glow: 15, shake: 15, leak: 20 } })],
    ['vhs-90s', '90s VHS tape', 'Smeared colour, scanlines, noise', look({ sat: 1.1, con: -0.05, fade: 0.08, fx: { vhs: 60, scan: 25, chroma: 35, grain: 20 } })],
    ['camcorder', 'Early-2000s camcorder', 'Cool, sharp, slightly clipped', look({ gain: [0.95, 1.0, 1.08], sat: 1.15, con: 0.15, temp: -0.1, fx: { sharpen: 45, grain: 10 } })],
    ['crt-arcade', 'CRT arcade', 'Scanlines and glowing phosphors', look({ sat: 1.3, con: 0.2, fx: { scan: 60, glow: 40, chroma: 20 } })],
    ['sepia', 'Sepia photograph', 'Antique brown tone', look({ mono: 1, monoTint: [1.08, 0.94, 0.74], con: 0.1, fade: 0.1, fx: { grain: 25, vignette: 45 } })],
    ['cyberpunk', 'Cyberpunk', 'Hot pink and electric blue', look({ gain: [1.1, 0.9, 1.15], sat: 1.4, con: 0.25, tint: 0.2, sh: [0, 0.03, 0.1], hi: [0.12, 0, 0.08], split: 0.9, fx: { glow: 40, chroma: 15 } })],
    ['duotone-pop', 'Duotone pop', 'Two-colour poster look', look({ fx: { duotone: 100 } })],
  ]],
  ['Everyday & fixes', [
    ['natural', 'Natural boost', 'A little more life, still realistic', look({ sat: 1.12, con: 0.1, curve: 0.15, fx: { sharpen: 15 } })],
    ['portrait', 'Portrait (flattering skin)', 'Warm, soft and glowing skin', look({ lift: [0.02, 0.015, 0.01], sat: 1.02, con: -0.04, temp: 0.12, tint: 0.03, hi: [0.03, 0.02, 0.01], split: 0.4, fx: { glow: 15 } })],
    ['food', 'Food (tasty)', 'Warm and vivid', look({ sat: 1.3, con: 0.12, temp: 0.15, fx: { sharpen: 20 } })],
    ['travel', 'Travel vivid', 'Blue skies and lush greens', look({ sat: 1.3, con: 0.15, curve: 0.2, temp: -0.02, fx: { sharpen: 15 } })],
    ['golden-hour', 'Golden hour', 'Sunset warmth', look({ gain: [1.1, 1.02, 0.85], sat: 1.15, temp: 0.35, hi: [0.08, 0.04, 0], split: 0.5, fx: { glow: 20, leak: 15 } })],
    ['night-city', 'Night city', 'Clean blacks, neon pop', look({ lift: [-0.02, -0.02, 0.0], sat: 1.2, con: 0.2, temp: -0.12, fx: { glow: 30 } })],
    ['bw-clean', 'Clean black & white', 'Neutral monochrome', look({ mono: 1, con: 0.15 })],
    ['log-to-normal', 'LOG / flat footage → normal', 'Adds contrast and colour to flat camera profiles', look({ sat: 1.45, con: 0.45, curve: 0.5, gamma: [0.9, 0.9, 0.9] })],
    ['fix-tungsten', 'Fix orange indoor light', 'Cools down tungsten lighting', look({ temp: -0.45, gain: [0.92, 1.0, 1.1] })],
    ['fix-fluorescent', 'Fix green office light', 'Removes green cast', look({ tint: 0.25 })],
    ['fix-overcast', 'Fix grey overcast day', 'Warms and adds contrast', look({ temp: 0.2, sat: 1.15, con: 0.15 })],
    ['underwater', 'Underwater fix', 'Brings back reds', look({ gain: [1.35, 0.95, 0.85], temp: 0.4, sat: 1.15, con: 0.15 })],
  ]],
];
export const LOOKS = Object.fromEntries(LOOK_GROUPS.flatMap(([, list]) => list.map(([id, label, desc, l]) => [id, { id, label, desc, ...l }])));
export const EFFECTS = [
  ['grain', 'Film grain'], ['grainSize', 'Grain size'], ['glow', 'Halation / glow'], ['vignette', 'Vignette'], ['chroma', 'Chromatic aberration'],
  ['vhs', 'VHS'], ['scan', 'Scanlines (CRT)'], ['letterbox', 'Cinema bars (2.39:1)'], ['leak', 'Light leak'], ['shake', 'Camera shake'],
  ['sharpen', 'Sharpen'], ['posterize', 'Posterize'], ['duotone', 'Duotone'], ['pixel', 'Pixelate'],
];
export const ADJUST = [['exposure', 'Exposure', -100, 100], ['contrast', 'Contrast', -100, 100], ['saturation', 'Saturation', -100, 100], ['temperature', 'Temperature', -100, 100], ['tint', 'Tint', -100, 100], ['fade', 'Fade', 0, 100]];
export const newGrade = () => ({ preset: 'none', amount: 100, exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, fade: 0,
  grain: 0, grainSize: 30, glow: 0, vignette: 0, chroma: 0, vhs: 0, scan: 0, letterbox: 0, leak: 0, shake: 0, sharpen: 0, posterize: 0, duotone: 0, pixel: 0, duoA: '#1d2b53', duoB: '#ffcc66', lut: null });
export const isNeutral = (g) => !g || ((g.preset === 'none' || !g.preset) && !g.lut && ADJUST.every(([k]) => !g[k]) && EFFECTS.every(([k]) => k === 'grainSize' || !g[k]));
/** Choosing a look also sets its suggested effects. */
export function applyPreset(g, id) {
  const L = LOOKS[id]; const fresh = { ...newGrade(), preset: id, amount: g.amount || 100, lut: null, duoA: g.duoA, duoB: g.duoB };
  if (L) Object.assign(fresh, L.fx);
  return fresh;
}

// ---------------------------------------------------------------- .cube LUT parsing
export function parseCube(text) {
  let size = 0; const data = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === '#') continue;
    if (/^LUT_3D_SIZE/i.test(l)) { size = parseInt(l.split(/\s+/)[1], 10); continue; }
    if (/^[A-Z_]/i.test(l)) continue;
    const p = l.split(/\s+/).map(Number); if (p.length >= 3 && p.every((n) => Number.isFinite(n))) data.push(p[0], p[1], p[2]);
  }
  if (!size || data.length < size * size * size * 3) throw new Error('Only 3D .cube LUTs are supported.');
  if (size > 65) throw new Error('LUT is too large (maximum 65).');
  const bytes = new Uint8Array(size * size * size * 3);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.max(0, Math.min(255, Math.round(data[i] * 255)));
  return { size, b64: btoa(String.fromCharCode.apply(null, Array.from(bytes))) };
}

// ---------------------------------------------------------------- WebGL renderer
const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
const FS = `precision highp float;varying vec2 uv;uniform sampler2D src,lut;uniform vec2 res;uniform float time,amount;
uniform vec3 lift,gam,gain,shT,hiT,monoTint,duoA,duoB;uniform float sat,con,curve,temp,tnt,fade,split,bleach,mono,expo;
uniform float grain,grainSize,glow,vig,chroma,vhs,scan,letterbox,leak,shake,sharpen,poster,duotone,pixel,lutOn,lutSize;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 sampleLut(vec3 c){float n=lutSize;c=clamp(c,0.,1.)*(n-1.);float b=floor(c.b);float f=c.b-b;
 vec2 o=vec2(.5/(n*n),.5/n);vec2 s=vec2(1./(n*n),1./n);
 vec2 uv1=vec2((c.r+b*n)/(n*n),c.g/n)+o*vec2(1.,1.);vec2 uv2=vec2((c.r+min(b+1.,n-1.)*n)/(n*n),c.g/n)+o;
 return mix(texture2D(lut,uv1).rgb,texture2D(lut,uv2).rgb,f);}
void main(){vec2 u=uv;float al=0.;
 if(shake>0.){u+=shake*.006*vec2(sin(time*13.1)+sin(time*7.3),cos(time*11.7)+sin(time*5.1));}
 if(vhs>0.){float line=floor(u.y*res.y/2.);u.x+=vhs*.004*(h(vec2(line,floor(time*24.)))-.5)+vhs*.002*sin(u.y*30.+time*3.);}
 if(pixel>0.){float k=mix(1.,48.,pixel);vec2 g=k/res;u=(floor(u/g)+.5)*g;}
 vec3 c;float ca=chroma*.004+vhs*.003;
 if(ca>0.){c=vec3(texture2D(src,u+vec2(ca,0.)).r,texture2D(src,u).g,texture2D(src,u-vec2(ca,0.)).b);}else c=texture2D(src,u).rgb;
 vec3 orig=c;
 if(sharpen>0.){vec2 d=1./res;vec3 bl=(texture2D(src,u+vec2(d.x,0.)).rgb+texture2D(src,u-vec2(d.x,0.)).rgb+texture2D(src,u+vec2(0.,d.y)).rgb+texture2D(src,u-vec2(0.,d.y)).rgb)*.25;c+=(c-bl)*sharpen*1.5;}
 c*=pow(2.,expo);
 c*=vec3(1.+temp*.12,1.-tnt*.08,1.-temp*.12);
 c=gain*c+lift*(1.-c);c=pow(max(c,0.),1./max(gam,vec3(.01)));
 c=mix(c,c*c*(3.-2.*c),clamp(curve,0.,1.));c=(c-.5)*(1.+con)+.5;
 float l=luma(c);c=mix(vec3(l),c,sat);
 float ws=1.-smoothstep(0.,.55,l),wh=smoothstep(.45,1.,l);c+=(shT*ws+hiT*wh)*split;
 if(bleach>0.){vec3 o2=mix(2.*c*l,1.-2.*(1.-c)*(1.-l),step(.5,l));c=mix(c,o2,bleach);}
 if(mono>0.){c=mix(c,vec3(luma(c))*monoTint,mono);}
 c=mix(c,c*(1.-fade*.85)+fade*.12,step(0.,fade));
 if(lutOn>.5)c=sampleLut(c);
 c=mix(orig,c,amount);
 if(glow>0.){vec2 d=6./res;vec3 g=vec3(0.);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){vec3 t=texture2D(src,u+vec2(float(i),float(j))*d*2.).rgb;g+=max(t-.55,0.);}c+=g/25.*glow*2.2*vec3(1.,.85,.7);}
 if(poster>0.){float lv=mix(24.,3.,poster);c=floor(c*lv+.5)/lv;}
 if(duotone>0.){c=mix(c,mix(duoA,duoB,luma(c)),duotone);}
 if(leak>0.){vec2 q=u-vec2(.15+.1*sin(time*.3),.2);c+=leak*.6*vec3(1.,.45,.15)*exp(-dot(q,q)*6.);}
 if(scan>0.){c*=1.-scan*.35*(.5+.5*sin(u.y*res.y*3.14159));}
 if(vig>0.){vec2 q=uv-.5;c*=1.-vig*1.1*dot(q,q)*1.6;}
 if(grain>0.){float s=max(.5,grainSize);vec2 gp=floor(uv*res/s);float n=h(gp+fract(time*7.31)*91.7)-.5;float w=1.-abs(luma(c)-.5)*1.2;c+=n*grain*.28*w;}
 if(letterbox>0.){float ar=res.x/res.y,target=mix(ar,2.39,letterbox);if(target>ar){float bar=(1.-ar/target)*.5;if(uv.y<bar||uv.y>1.-bar){c=vec3(0.);al=1.;}}}
 gl_FragColor=vec4(clamp(c,0.,1.),max(al,texture2D(src,u).a));}`;

let gl = null, glCanvas = null, prog = null, srcTex = null, lutTex = null, lutKey = '', U = {};
function init() {
  if (gl !== null) return !!gl;
  try {
    glCanvas = document.createElement('canvas');
    gl = glCanvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('no webgl');
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(prog, i); U[u.name] = gl.getUniformLocation(prog, u.name); }
    const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return t; };
    srcTex = tex(); lutTex = tex();
    gl.uniform1i(U.src, 0); gl.uniform1i(U.lut, 1);
    return true;
  } catch (e) { console.warn('Colour grading unavailable:', e); gl = false; return false; }
}
export const gradingAvailable = () => init();
const hex3 = (h) => { const n = parseInt((h || '#000000').slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

/** Apply a grade to a canvas/video/image. Returns a canvas with the result (valid until the next call). */
export function applyGrade(src, g, w, h, time = 0) {
  if (isNeutral(g) || !init()) return src;
  if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch { return src; }
  const L = LOOKS[g.preset] || look({});
  const A = g.amount / 100, mixv = (v, d) => d + (v - d) * 1; // presets at full strength; "amount" blends the whole grade
  const v3 = (n, v) => gl.uniform3fv(U[n], v), f = (n, v) => gl.uniform1f(U[n], v);
  v3('lift', L.lift); v3('gam', L.gamma); v3('gain', L.gain); v3('shT', L.sh); v3('hiT', L.hi); v3('monoTint', L.monoTint);
  v3('duoA', hex3(g.duoA)); v3('duoB', hex3(g.duoB));
  f('sat', mixv(L.sat, 1) * (1 + g.saturation / 100)); f('con', L.con + g.contrast / 100); f('curve', L.curve); f('temp', L.temp + g.temperature / 100); f('tnt', L.tint + g.tint / 100);
  f('fade', Math.min(1, L.fade + g.fade / 100)); f('split', L.split); f('bleach', L.bleach); f('mono', L.mono); f('expo', g.exposure / 50); f('amount', A);
  f('grain', g.grain / 100); f('grainSize', 1 + (g.grainSize / 100) * 4 * (w / 1920)); f('glow', g.glow / 100); f('vig', g.vignette / 100); f('chroma', g.chroma / 100);
  f('vhs', g.vhs / 100); f('scan', g.scan / 100); f('letterbox', g.letterbox / 100); f('leak', g.leak / 100); f('shake', g.shake / 100); f('sharpen', g.sharpen / 100);
  f('poster', g.posterize / 100); f('duotone', g.duotone / 100); f('pixel', g.pixel / 100); f('time', time);
  gl.uniform2f(U.res, w, h);
  if (g.lut && g.lut.b64) {
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex);
    const key = g.lut.b64.length + ':' + g.lut.b64.slice(0, 64);
    if (key !== lutKey) {
      const n = g.lut.size, raw = atob(g.lut.b64), rgb = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) rgb[i] = raw.charCodeAt(i);
      // .cube order: r fastest, then g, then b → atlas of n slices (by b) laid out horizontally: width n*n, height n
      const atlas = new Uint8Array(n * n * n * 4);
      for (let b = 0; b < n; b++) for (let gg = 0; gg < n; gg++) for (let r = 0; r < n; r++) {
        const si = ((b * n + gg) * n + r) * 3, x = b * n + r, di = (gg * n * n + x) * 4;
        atlas[di] = rgb[si]; atlas[di + 1] = rgb[si + 1]; atlas[di + 2] = rgb[si + 2]; atlas[di + 3] = 255;
      }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n * n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas); lutKey = key;
    }
    f('lutOn', 1); f('lutSize', g.lut.size);
  } else f('lutOn', 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return glCanvas;
}

/** Shared UI: <select> options for looks. */
export function lookOptions(saved = []) {
  return '<option value="none">No look</option>' + LOOK_GROUPS.map(([g, list]) => `<optgroup label="${g}">${list.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</optgroup>`).join('') +
    (saved.length ? `<optgroup label="My looks">${saved.map((s) => `<option value="my:${s.name.replace(/"/g, '&quot;')}">${s.name.replace(/</g, '&lt;')}</option>`).join('')}</optgroup>` : '');
}
