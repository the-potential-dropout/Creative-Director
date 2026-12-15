// 3D & CAD tab: opens CAD and mesh files on this device, lets you look around, and records clips with a
// transparent background. Recording stores your camera moves, then draws every frame again at full quality.
import { $, toast, dialog, esc } from './ui.js';
import { exportFile, pickFiles } from './storage.js';
import { makeZip, canvasToBlob, blobToBytes } from './files.js';
import { fastEncode, progressBox } from './encode.js';

const FORMATS = {
  step: 'CAD', stp: 'CAD', iges: 'CAD', igs: 'CAD', brep: 'CAD', brp: 'CAD', stl: 'mesh', obj: 'mesh', gltf: 'mesh', glb: 'mesh', fbx: 'mesh', '3mf': 'mesh', ply: 'mesh',
  dae: 'mesh', '3ds': 'mesh', amf: 'mesh', wrl: 'mesh', vrml: 'mesh', vtk: 'mesh', vtp: 'mesh', usdz: 'mesh', usda: 'mesh', usdc: 'mesh', kmz: 'mesh', pcd: 'points', xyz: 'points', gcode: 'lines',
};
const ZUP = new Set(['step', 'stp', 'iges', 'igs', 'brep', 'brp', 'stl', '3mf', 'amf', '3ds', 'gcode', 'ply']);
const NATIVE = { sldprt: 'SolidWorks', sldasm: 'SolidWorks', ipt: 'Inventor', iam: 'Inventor', f3d: 'Fusion', f3z: 'Fusion', catpart: 'CATIA', catproduct: 'CATIA', prt: 'NX or Creo', asm: 'NX, Creo or Solid Edge', par: 'Solid Edge', x_t: 'Parasolid', x_b: 'Parasolid', sat: 'ACIS', dwg: 'AutoCAD', dxf: 'AutoCAD', skp: 'SketchUp', blend: 'Blender', max: '3ds Max', c4d: 'Cinema 4D', '3dm': 'Rhino', jt: 'JT', rvt: 'Revit', ifc: 'IFC' };
const SIZES = [['1920x1080', 'Horizontal 16:9'], ['1080x1920', 'Vertical 9:16'], ['1080x1080', 'Square 1:1'], ['1080x1350', 'Portrait 4:5'], ['1280x720', 'Horizontal 720p (faster)'], ['3840x2160', 'Horizontal 4K (slow)']];
const MATS = { original: 'From the file', clay: 'Clay', plastic: 'Glossy plastic', metal: 'Brushed metal', chrome: 'Chrome', glass: 'Glass', toon: 'Cartoon', normal: 'Rainbow normals', wire: 'Wireframe' };

let T = null, S = null, hooks = {}, raf = 0, last = 0;
const M = { parts: [], sel: null, explode: 0, rec: null, orbit: { mode: 'natural', secs: 12, dir: 1, sway: 50 }, vel: 0, phase: 0, drag: false, keys: new Set(), mat: 'original', col: '#c9ccd6', edges: false, shadow: false, up: 'auto', w: 1920, h: 1080, busy: false, mixers: [], unit: '' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), opt = (o, v) => o.map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('');

export function initViewer3D(h) {
  hooks = h;
  $('#panel-model').innerHTML = `
    <div class="filebar">
      <button class="btn" data-m3="open">Open 3D / CAD file</button><button class="btn" data-m3="add">+ Add to scene</button><button class="btn" data-m3="sample">Try a sample</button><button class="btn" data-m3="clear">Clear</button>
      <label class="row">Clip size <select id="m3-size">${opt(SIZES, '1920x1080')}</select></label><span class="sep"></span>
      <button class="btn" data-m3="still">📷 Picture</button><button class="btn" data-m3="turn">⟳ Make a loop</button><button class="btn" data-send="model">↗ Send to…</button>
      <button class="btn primary m3-rec" data-m3="rec" id="m3-rec">⏺ Record</button>
    </div>
    <div class="ve-work">
      <div class="m3-stage" id="m3-stage"><canvas id="m3-canvas" tabindex="0" aria-label="3D view. Drag to orbit, right-drag or two fingers to pan, scroll or pinch to zoom. Arrow keys orbit, W A S D move."></canvas>
        <div class="m3-empty" id="m3-empty"><p><strong>Drop a 3D or CAD file here</strong></p><p class="hint">STEP, IGES and BREP (parts and assemblies), STL, OBJ, glTF / GLB, FBX, 3MF, PLY, DAE, 3DS, AMF, VRML, VTK, USDZ, KMZ, PCD, XYZ and G-code. Drop an OBJ or glTF together with its material and texture files.</p></div>
        <div class="m3-live" id="m3-live" hidden>● <span id="m3-time">0.0 s</span></div></div>
      <aside class="ve-side">
        <details open><summary>Orbit &amp; camera</summary>
          <label class="row col">Orbit <select id="m3-orbit">${opt([['natural', 'Natural (gentle drift)'], ['steady', 'Steady turntable'], ['off', 'Off: only when I drag']], 'natural')}</select></label>
          <label class="row col">Speed <span class="val" id="m3-secs-v"></span><input type="range" id="m3-speed" min="0" max="100" value="45" /></label>
          <label class="row col">Natural sway <input type="range" id="m3-sway" min="0" max="100" value="50" /></label>
          <div class="btn-wrap"><button class="btn sm" data-m3="dir">⇄ Reverse</button><button class="btn sm" data-m3="fit">Fit to view</button></div>
          <div class="btn-wrap">${['iso', 'front', 'back', 'left', 'right', 'top', 'bottom'].map((v) => `<button class="btn sm" data-view="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
          <label class="row col">Lens <select id="m3-fov">${opt([['20', 'Telephoto (flat)'], ['35', 'Normal'], ['55', 'Wide'], ['80', 'Very wide']], '35')}</select></label>
          <p class="hint">Drag to orbit, right-drag or two fingers to pan, scroll or pinch to zoom. Arrow keys orbit; W A S D, Q and E move through the scene. Everything you do while recording is in the clip.</p>
        </details>
        <details open><summary>Look</summary>
          <label class="row col">Material <select id="m3-mat">${opt(Object.entries(MATS), 'original')}</select></label>
          <label class="row">Colour <input type="color" id="m3-col" value="#c9ccd6" /></label>
          <label class="row col">Light <input type="range" id="m3-light" min="10" max="250" value="100" /></label>
          <label class="row"><input type="checkbox" id="m3-edges" /> Show edges</label>
          <label class="row"><input type="checkbox" id="m3-shadow" /> Shadow on the ground</label>
          <label class="row col">Up direction <select id="m3-up">${opt([['auto', 'Automatic'], ['y', 'Y up'], ['z', 'Z up'], ['x', 'X up']], 'auto')}</select></label>
        </details>
        <details open><summary>Assembly</summary>
          <label class="row col">Explode <input type="range" id="m3-explode" min="0" max="300" value="0" /></label>
          <label class="row col">Section cut <select id="m3-cut">${opt([['off', 'Off'], ['x', 'Left to right'], ['y', 'Top to bottom'], ['z', 'Front to back']], 'off')}</select></label>
          <input type="range" id="m3-cutpos" min="0" max="100" value="50" aria-label="Section position" hidden />
          <p class="hint" id="m3-info">No model open.</p>
          <div class="btn-wrap" id="m3-selbar" hidden><button class="btn sm" data-m3="only">Show only this</button><button class="btn sm" data-m3="hide">Hide</button><button class="btn sm" data-m3="showall">Show all</button><label class="row">Colour <input type="color" id="m3-partcol" /></label></div>
          <div class="m3-parts" id="m3-parts" role="listbox" aria-label="Parts"></div>
        </details>
      </aside>
    </div>`;
  const on = (id, fn, ev = 'input') => $(id).addEventListener(ev, (e) => fn(e.target.type === 'checkbox' ? e.target.checked : e.target.value));
  on('#m3-size', (v) => { [M.w, M.h] = v.split('x').map(Number); layout(); if (S && M.parts.length) fit(); }, 'change');
  on('#m3-orbit', (v) => (M.orbit.mode = v), 'change'); on('#m3-speed', setSpeed); on('#m3-sway', (v) => (M.orbit.sway = +v));
  on('#m3-fov', (v) => { if (!S) return; const d0 = S.camera.position.distanceTo(S.ctl.target), k = Math.tan((S.camera.fov * Math.PI) / 360) / Math.tan((+v * Math.PI) / 360); S.camera.fov = +v; S.camera.position.sub(S.ctl.target).setLength(d0 * k).add(S.ctl.target); S.camera.updateProjectionMatrix(); }, 'change');
  on('#m3-mat', (v) => { M.mat = v; applyMaterials(); }, 'change'); on('#m3-col', (v) => { M.col = v; if (M.mat === 'original') { M.mat = 'clay'; $('#m3-mat').value = 'clay'; } applyMaterials(); });
  on('#m3-light', (v) => { if (S) { S.scene.environmentIntensity = (v / 100) * 0.8; S.sun.intensity = (v / 100) * 2; } });
  on('#m3-edges', (v) => { M.edges = v; applyEdges(); }, 'change'); on('#m3-shadow', (v) => { M.shadow = v; if (S) S.ground.visible = v; }, 'change'); on('#m3-up', (v) => { M.up = v; arrange(); fit(); }, 'change');
  on('#m3-explode', (v) => { M.explode = +v / 100; explode(); }); on('#m3-cut', (v) => { $('#m3-cutpos').hidden = v === 'off'; section(); }, 'change'); on('#m3-cutpos', section);
  on('#m3-partcol', (v) => { if (M.sel) { M.sel.userData.col = v; applyMaterials(); } });
  $('#panel-model').addEventListener('click', (e) => {
    const b = e.target.closest('[data-m3]'), v = e.target.closest('[data-view]'), p = e.target.closest('[data-part]'), eye = e.target.closest('[data-eye]');
    if (b) act(b.dataset.m3); if (v && S && M.parts.length) view(v.dataset.view);
    if (eye) { const m = M.parts[+eye.dataset.eye]; m.visible = !m.visible; listParts(); } else if (p) select(M.parts[+p.dataset.part]);
  });
  const st = $('#m3-stage');
  st.addEventListener('dragover', (e) => { e.preventDefault(); st.classList.add('over'); }); st.addEventListener('dragleave', () => st.classList.remove('over'));
  st.addEventListener('drop', (e) => { e.preventDefault(); st.classList.remove('over'); open([...e.dataTransfer.files], false); });
  new ResizeObserver(layout).observe(st); setSpeed(45);
  window.addEventListener('keydown', (e) => { if ($('#panel-model').hidden || $('#dlg').open || e.ctrlKey || e.metaKey || e.target.matches('input, select, textarea')) return; const k = e.key.toLowerCase(); if ((k.length === 1 && 'wasdqe+-='.includes(k)) || k.startsWith('arrow')) { M.keys.add(k); e.preventDefault(); } });
  window.addEventListener('keyup', (e) => M.keys.delete(e.key.toLowerCase())); window.addEventListener('blur', () => M.keys.clear());
}
function setSpeed(v) { M.orbit.secs = 60 * Math.pow(1.5 / 60, v / 100); const s = M.orbit.secs; $('#m3-secs-v').textContent = `${s >= 10 ? Math.round(s) : s.toFixed(1)} s per turn`; }
export function onModelShown() { if (S && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } layout(); }

// ---------------------------------------------------------------- scene
async function ensure() {
  if (S) return;
  T = await import('three'); const { OrbitControls } = await import('three/addons/controls/OrbitControls.js'), { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
  const cv = $('#m3-canvas'); let r;
  try { r = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, preserveDrawingBuffer: true }); } catch { throw new Error('3D needs WebGL, which this device or browser does not provide.'); }
  r.setClearColor(0, 0); r.toneMapping = T.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(35, 16 / 9, 0.01, 2000); camera.position.set(14, 9, 16);
  scene.environment = new T.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.8;
  const sun = new T.DirectionalLight('#ffffff', 2); sun.position.set(9, 16, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, far: 60 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4; scene.add(sun);
  const ground = new T.Mesh(new T.PlaneGeometry(80, 80), new T.ShadowMaterial({ opacity: 0.35 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.visible = M.shadow; scene.add(ground);
  const pivot = new T.Group(), model = new T.Group(); pivot.add(model); scene.add(pivot);
  const ctl = new OrbitControls(camera, cv); ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.addEventListener('start', () => (M.drag = true)); ctl.addEventListener('end', () => (M.drag = false));
  const box = new T.Box3Helper(new T.Box3(), '#ff7a59'); box.visible = false; scene.add(box);
  S = { r, scene, camera, ctl, sun, ground, pivot, model, box, plane: new T.Plane(new T.Vector3(-1, 0, 0), 0) };
  let dn = null; cv.addEventListener('pointerdown', (e) => { cv.focus({ preventScroll: true }); dn = [e.clientX, e.clientY]; });
  cv.addEventListener('pointerup', (e) => {
    if (!dn || M.rec || Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) > 4) return;
    const b = cv.getBoundingClientRect(), ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), camera);
    const h = ray.intersectObjects(M.parts.filter((p) => p.visible), false)[0]; select(h ? h.object : null);
  });
  layout(); last = performance.now(); raf = requestAnimationFrame(loop);
}
function layout() {
  const st = $('#m3-stage'); if (!S || M.busy || !st.clientWidth || !st.clientHeight) return;
  const k = Math.min((st.clientWidth - 16) / M.w, (st.clientHeight - 16) / M.h), w = Math.max(2, Math.round(M.w * k)), h = Math.max(2, Math.round(M.h * k));
  S.r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); S.r.setSize(w, h); S.camera.aspect = M.w / M.h; S.camera.updateProjectionMatrix();
}
const V3 = (...a) => new T.Vector3(...a);
/** Turn the camera around what it's looking at. */
function swing(az, el, zoom = 1) {
  const o = S.camera.position.clone().sub(S.ctl.target), s = new T.Spherical().setFromVector3(o);
  s.theta += az; s.phi = clamp(s.phi + el, 0.05, Math.PI - 0.05); s.radius *= zoom; S.camera.position.copy(S.ctl.target).add(V3().setFromSpherical(s)); S.camera.lookAt(S.ctl.target);
}
function autoOrbit(dt) {
  const o = M.orbit, target = o.mode === 'off' || M.drag ? 0 : ((Math.PI * 2) / o.secs) * o.dir;
  M.vel += (target - M.vel) * Math.min(1, dt * (M.drag ? 9 : 2.2)); // eases away when you grab it and back when you let go
  if (Math.abs(M.vel) < 1e-5) return; let el = 0, z = 1, v = M.vel;
  if (o.mode === 'natural') {
    const a = o.sway / 100, f = (Math.PI * 2) / Math.max(4, o.secs * 0.8), k = Math.min(1, Math.abs(M.vel / (target || 1))); M.phase += dt;
    v *= 1 + 0.3 * a * Math.sin(M.phase * f * 0.63); el = -0.16 * a * f * Math.cos(M.phase * f) * dt * k; z = 1 + 0.035 * a * f * Math.cos(M.phase * f * 0.5) * dt * k;
  }
  swing(v * dt, el, z);
}
function fly(dt) {
  if (!M.keys.size) return; const k = (c) => (M.keys.has(c) ? 1 : 0), s = dt * S.camera.position.distanceTo(S.ctl.target) * 0.6, f = V3(), r = V3();
  S.camera.getWorldDirection(f); r.crossVectors(f, S.camera.up).normalize();
  const mv = f.multiplyScalar((k('w') - k('s')) * s).add(r.multiplyScalar((k('d') - k('a')) * s)).add(V3(0, (k('e') - k('q')) * s, 0)); S.camera.position.add(mv); S.ctl.target.add(mv);
  swing((k('arrowright') - k('arrowleft')) * dt * 1.4, (k('arrowdown') - k('arrowup')) * dt * 1.1, 1 - (k('+') + k('=') - k('-')) * dt * 0.9);
}
function loop(now) {
  if ($('#panel-model').hidden && !M.rec) { raf = 0; return; }
  raf = requestAnimationFrame(loop); if (M.busy) return;
  const dt = clamp((now - last) / 1000, 0, 0.1); last = now; autoOrbit(dt); fly(dt); S.ctl.update(); for (const m of M.mixers) m.update(dt);
  if (M.rec) { const t = Math.max(0, (now - M.rec.t0) / 1000); M.rec.samples.push(sample(t)); $('#m3-time').textContent = t.toFixed(1) + ' s'; }
  S.r.render(S.scene, S.camera);
}
const sample = (t) => ({ t, p: S.camera.position.clone(), q: S.camera.quaternion.clone(), fov: S.camera.fov, ex: M.explode, cut: S.plane.constant, mix: M.mixers.map((m) => m.time) });
function pose(sm, t) {
  let hi = sm.findIndex((s) => s.t >= t); if (hi < 0) hi = sm.length - 1; const b = sm[hi], a = sm[Math.max(0, hi - 1)], u = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1, mix = (x, y) => x + (y - x) * u;
  S.camera.position.lerpVectors(a.p, b.p, u); S.camera.quaternion.slerpQuaternions(a.q, b.q, u); S.camera.fov = mix(a.fov, b.fov); S.camera.updateProjectionMatrix(); S.camera.updateMatrixWorld();
  const ex = mix(a.ex, b.ex); if (Math.abs(ex - M.explode) > 1e-4) { M.explode = ex; explode(); } S.plane.constant = mix(a.cut, b.cut);
  M.mixers.forEach((m, i) => m.setTime(mix(a.mix[i], b.mix[i])));
}

// ---------------------------------------------------------------- opening files
const extOf = (n) => (/\.([^.]+)$/.exec(n.toLowerCase()) || [])[1] || '';
let occt = null, occtN = 0;
function readCad(type, bytes) {
  return new Promise((res, rej) => {
    if (!occt) occt = new Worker(new URL('./cad/cad-worker.js', document.baseURI).href);
    const w = occt, id = ++occtN, done = (fn) => { w.removeEventListener('message', msg); w.removeEventListener('error', err); fn(); };
    const msg = (e) => { if (e.data.id === id) done(() => (e.data.error ? rej(new Error(e.data.error)) : res(e.data.result))); }, err = () => done(() => { occt = null; rej(new Error('The CAD engine could not start.')); });
    w.addEventListener('message', msg); w.addEventListener('error', err); w.postMessage({ id, type, bytes }, [bytes.buffer]);
  });
}
function cadToThree(result) {
  const mk = (c) => new T.MeshStandardMaterial({ color: c ? new T.Color().setRGB(c[0], c[1], c[2], T.SRGBColorSpace) : new T.Color('#b8bcc8'), metalness: 0.25, roughness: 0.45, side: T.DoubleSide });
  const build = (node) => {
    const g = new T.Group(); g.name = node.name || '';
    for (const i of node.meshes) {
      const m = result.meshes[i], geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(m.attributes.position.array, 3)); if (m.attributes.normal) geo.setAttribute('normal', new T.Float32BufferAttribute(m.attributes.normal.array, 3));
      geo.setIndex(new T.BufferAttribute(Uint32Array.from(m.index.array), 1)); if (!m.attributes.normal) geo.computeVertexNormals();
      const mats = [mk(m.color)], faces = (m.brep_faces || []).filter((f) => f.color);
      if (faces.length) { // parts can have individually coloured faces
        let at = 0; const n = m.index.array.length / 3;
        for (const f of faces) { if (f.first > at) geo.addGroup(at * 3, (f.first - at) * 3, 0); mats.push(mk(f.color)); geo.addGroup(f.first * 3, (f.last - f.first + 1) * 3, mats.length - 1); at = f.last + 1; }
        if (at < n) geo.addGroup(at * 3, (n - at) * 3, 0);
      }
      const mesh = new T.Mesh(geo, faces.length ? mats : mats[0]); mesh.name = m.name || node.name || ''; g.add(mesh);
    }
    node.children.forEach((c) => g.add(build(c))); return g;
  };
  return build(result.root);
}
async function parse(file, files) {
  const ext = extOf(file.name), buf = () => file.arrayBuffer(), urls = new Map(), man = new T.LoadingManager();
  // materials and textures come only from the files you picked, never from the internet
  man.setURLModifier((u) => {
    if (/^(blob:|data:)/.test(u)) return u; const n = decodeURIComponent(u).split(/[\\/]/).pop().toLowerCase(), f = files.find((x) => x.name.toLowerCase() === n);
    if (!f) return u.includes('/cad/draco/') ? u : 'data:,'; if (!urls.has(n)) urls.set(n, URL.createObjectURL(f)); return urls.get(n);
  });
  const load = async (mod, cls, text) => { const L = new (await mod)[cls](man); return L.parse(text ? await file.text() : await buf(), ''); };
  const geo = (g) => { if (!g.attributes.normal) g.computeVertexNormals(); const vc = !!g.attributes.color; return new T.Mesh(g, new T.MeshStandardMaterial({ color: vc ? '#ffffff' : '#b8bcc8', vertexColors: vc, metalness: 0.1, roughness: 0.55, side: T.DoubleSide })); };
  const dots = (g) => new T.Points(g, new T.PointsMaterial({ size: 0.02, vertexColors: !!g.attributes.color }));
  let o = null, anims = [];
  if (FORMATS[ext] === 'CAD') { const r = await readCad({ stp: 'step', igs: 'iges', brp: 'brep' }[ext] || ext, new Uint8Array(await buf())); if (!r.success || !r.meshes.length) throw new Error('The CAD file has no readable geometry.'); o = cadToThree(r); M.unit = 'mm'; }
  else switch (ext) {
    case 'stl': o = geo(await load(import('three/addons/loaders/STLLoader.js'), 'STLLoader')); break;
    case 'ply': { const g = await load(import('three/addons/loaders/PLYLoader.js'), 'PLYLoader'); o = g.index ? geo(g) : dots(g); break; }
    case 'vtk': case 'vtp': o = geo(await load(import('three/addons/loaders/VTKLoader.js'), 'VTKLoader')); break;
    case 'obj': {
      const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js'), L = new OBJLoader(man), text = await file.text(), lib = /^mtllib\s+(.+)$/m.exec(text), mtl = files.filter((f) => extOf(f.name) === 'mtl'), mf = mtl.find((f) => lib && f.name === lib[1].trim()) || mtl[0];
      if (mf) { const { MTLLoader } = await import('three/addons/loaders/MTLLoader.js'), ms = new MTLLoader(man).parse(await mf.text(), ''); ms.preload(); L.setMaterials(ms); }
      o = L.parse(text); break;
    }
    case 'gltf': case 'glb': {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'), { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js'), { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
      const g = await new GLTFLoader(man).setDRACOLoader(new DRACOLoader().setDecoderPath(new URL('./cad/draco/', document.baseURI).href)).setMeshoptDecoder(MeshoptDecoder).parseAsync(await buf(), ''); o = g.scene; anims = g.animations; M.unit = 'm'; break;
    }
    case 'fbx': o = await load(import('three/addons/loaders/FBXLoader.js'), 'FBXLoader'); anims = o.animations || []; break;
    case '3mf': o = await load(import('three/addons/loaders/3MFLoader.js'), 'ThreeMFLoader'); break;
    case 'dae': o = (await load(import('three/addons/loaders/ColladaLoader.js'), 'ColladaLoader', true)).scene; break;
    case '3ds': o = await load(import('three/addons/loaders/TDSLoader.js'), 'TDSLoader'); break;
    case 'amf': o = await load(import('three/addons/loaders/AMFLoader.js'), 'AMFLoader'); break;
    case 'wrl': case 'vrml': o = await load(import('three/addons/loaders/VRMLLoader.js'), 'VRMLLoader', true); break;
    case 'usdz': case 'usda': case 'usdc': o = await load(import('three/addons/loaders/USDLoader.js'), 'USDLoader'); break;
    case 'kmz': o = (await load(import('three/addons/loaders/KMZLoader.js'), 'KMZLoader')).scene; break;
    case 'pcd': o = await load(import('three/addons/loaders/PCDLoader.js'), 'PCDLoader'); break;
    case 'xyz': o = dots(await load(import('three/addons/loaders/XYZLoader.js'), 'XYZLoader', true)); break;
    case 'gcode': o = await load(import('three/addons/loaders/GCodeLoader.js'), 'GCodeLoader', true); o.rotation.set(0, 0, 0); break;
  }
  if (!o) throw new Error('Nothing to show in that file.');
  const wrap = new T.Group(); wrap.name = file.name; wrap.add(o); wrap.userData.up = ZUP.has(ext) ? 'z' : 'y';
  if (anims.length) { const mx = new T.AnimationMixer(o); anims.forEach((a) => mx.clipAction(a).play()); M.mixers.push(mx); }
  return wrap;
}
async function open(files, add) {
  if (!files.length) return; const main = files.filter((f) => FORMATS[extOf(f.name)]);
  if (!main.length) {
    const e = extOf(files[0].name), app = NATIVE[e];
    return dialog(`<h2>Can't open .${esc(e || '?')} files</h2><p>${app ? `That's a ${esc(app)} format this app can't read. In ${esc(app)}, use <strong>Save as / Export → STEP (.step)</strong> for parts and assemblies, or STL, OBJ or glTF, then open that file here.` : 'Export it as STEP, STL, OBJ, glTF, FBX or 3MF, then open that file here.'}</p>`);
  }
  try {
    toast('Opening… large CAD files can take a minute.', 60000); await ensure(); if (!add) clear();
    for (const f of main) S.model.add(await parse(f, files));
    $('#m3-empty').hidden = true; collect(); arrange(); applyMaterials(); applyEdges(); fit(); toast(`Opened ${main.map((f) => f.name).join(', ')}`);
  } catch (e) { console.warn(e); toast('Could not open that file: ' + (e.message || e), 8000); }
}
function clear() {
  if (!S) return; select(null); S.model.traverse((o) => o.geometry?.dispose()); S.model.clear(); M.parts = []; M.mixers = []; M.explode = 0; M.unit = '';
  $('#m3-explode').value = 0; $('#m3-empty').hidden = false; listParts(); $('#m3-info').textContent = 'No model open.';
}
function collect() {
  M.parts = [];
  S.model.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLineSegments) && !o.userData.edge) { o.userData.orig ||= o.material; o.userData.pos ||= o.position.clone(); o.castShadow = o.receiveShadow = !!o.isMesh; M.parts.push(o); } });
}
/** Stand the model upright, scale it to a standard size and centre it, so the camera always behaves the same. */
function arrange() {
  if (!S || !M.parts.length) return; const keep = M.explode; M.explode = 0; explode();
  for (const w of S.model.children) { const up = M.up === 'auto' ? w.userData.up : M.up; w.rotation.set(up === 'z' ? -Math.PI / 2 : 0, 0, up === 'x' ? Math.PI / 2 : 0); }
  S.pivot.scale.setScalar(1); S.model.position.set(0, 0, 0); S.pivot.updateMatrixWorld(true);
  const b = new T.Box3().setFromObject(S.model), sz = b.getSize(V3()), c = b.getCenter(V3()), k = 10 / (Math.max(sz.x, sz.y, sz.z) || 1);
  S.model.position.copy(c).negate(); S.pivot.scale.setScalar(k); S.pivot.updateMatrixWorld(true); S.half = sz.clone().multiplyScalar(k / 2); S.ground.position.y = -S.half.y - 0.002;
  for (const p of M.parts) { const pb = new T.Box3().setFromObject(p); p.userData.c = pb.isEmpty() ? V3() : pb.getCenter(V3()); }
  const f = (n) => (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toPrecision(2)); let tri = 0; M.parts.forEach((p) => { if (p.isMesh) tri += (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3; });
  $('#m3-info').textContent = `${M.parts.length} part${M.parts.length === 1 ? '' : 's'} · ${f(sz.x)} × ${f(sz.y)} × ${f(sz.z)} ${M.unit || 'units'} (W × H × D) · ${Math.round(tri).toLocaleString()} triangles`;
  M.explode = keep; explode(); section(); listParts();
}
function explode() {
  if (!S) return;
  for (const p of M.parts) {
    p.position.copy(p.userData.pos); const c = p.userData.c; if (!M.explode || !c) continue;
    const inv = p.parent.matrixWorld.clone().invert(), a = V3().applyMatrix4(inv), b = c.clone().multiplyScalar(M.explode).applyMatrix4(inv); p.position.add(b.sub(a));
  }
  S.pivot.updateMatrixWorld(true); if (M.sel) S.box.box.setFromObject(M.sel);
}
function section() {
  if (!S) return; const ax = $('#m3-cut').value; S.r.clippingPlanes = ax === 'off' ? [] : [S.plane]; if (ax === 'off' || !S.half) return;
  const h = S.half[ax] * (1 + M.explode); S.plane.normal.set(ax === 'x' ? -1 : 0, ax === 'y' ? -1 : 0, ax === 'z' ? -1 : 0); S.plane.constant = -h + (h * 2 * $('#m3-cutpos').value) / 100 + 0.001;
}
function fit() {
  if (!S || !S.half) return; const r = S.half.length() * (1 + M.explode * 0.8), f = (S.camera.fov * Math.PI) / 360, d = (r / Math.sin(Math.min(f, Math.atan(Math.tan(f) * S.camera.aspect)))) * 0.86, o = S.camera.position.clone().sub(S.ctl.target).setLength(d);
  S.ctl.target.set(0, 0, 0); S.camera.position.copy(o); S.camera.near = d / 200; S.camera.far = d * 60; S.camera.updateProjectionMatrix(); S.ctl.update();
}
function view(v) {
  const d = { iso: [1, 0.7, 1.15], front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.001], bottom: [0, -1, 0.001] }[v]; S.ctl.target.set(0, 0, 0); S.camera.position.set(...d); fit();
  if (v !== 'iso') { M.orbit.mode = 'off'; $('#m3-orbit').value = 'off'; } M.vel = 0;
}

// ---------------------------------------------------------------- look & parts
function styleMat(col) {
  const s = { color: col, side: T.DoubleSide };
  switch (M.mat) {
    case 'plastic': return new T.MeshPhysicalMaterial({ ...s, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
    case 'metal': return new T.MeshStandardMaterial({ ...s, roughness: 0.35, metalness: 1 });
    case 'chrome': return new T.MeshStandardMaterial({ ...s, roughness: 0.04, metalness: 1 });
    case 'glass': return new T.MeshPhysicalMaterial({ ...s, transparent: true, opacity: 0.28, roughness: 0.05, clearcoat: 1, depthWrite: false });
    case 'toon': return new T.MeshToonMaterial(s);
    case 'normal': return new T.MeshNormalMaterial({ side: T.DoubleSide });
    case 'wire': return new T.MeshBasicMaterial({ ...s, wireframe: true });
    default: return new T.MeshStandardMaterial({ ...s, roughness: 0.95 });
  }
}
function applyMaterials() {
  if (!S) return; const shared = M.mat === 'original' ? null : styleMat(M.col);
  for (const p of M.parts) {
    if (!p.isMesh) continue; if (p.userData.own) { p.userData.own.dispose(); p.userData.own = null; }
    if (!p.userData.col) { p.material = shared || p.userData.orig; continue; }
    if (shared) p.material = p.userData.own = styleMat(p.userData.col);
    else { const b = [p.userData.orig].flat()[0].clone(); b.color?.set(p.userData.col); b.map = null; b.vertexColors = false; p.material = p.userData.own = b; }
  }
}
function applyEdges() {
  for (const p of M.parts) {
    if (!p.isMesh) continue; let e = p.userData.lines;
    if (M.edges && !e && p.geometry.attributes.position.count < 600000) { e = new T.LineSegments(new T.EdgesGeometry(p.geometry, 25), new T.LineBasicMaterial({ color: '#14121a' })); e.userData.edge = true; e.raycast = () => {}; p.add(e); p.userData.lines = e; }
    if (e) e.visible = M.edges;
  }
}
function select(p) {
  M.sel = p; if (S) { S.box.visible = !!p; if (p) S.box.box.setFromObject(p); } $('#m3-selbar').hidden = !p;
  if (p) $('#m3-partcol').value = p.userData.col || '#' + ([p.userData.orig].flat()[0].color?.getHexString?.() || 'c9ccd6'); listParts();
}
function listParts() {
  const max = 300;
  $('#m3-parts').innerHTML = M.parts.slice(0, max).map((p, i) => `<div class="m3-part" role="option" aria-selected="${p === M.sel}"><button class="eye" data-eye="${i}" aria-pressed="${p.visible}" aria-label="${p.visible ? 'Hide' : 'Show'} part">👁</button><button class="pname" data-part="${i}">${esc(p.name || (p.parent && p.parent.name) || 'Part ' + (i + 1))}</button></div>`).join('') + (M.parts.length > max ? `<p class="hint">…and ${M.parts.length - max} more. Click a part in the view to select it.</p>` : '');
  $('#m3-parts [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- recording
/** Draw recorded camera moves at full size: use({frame(t), duration}). */
async function offline(samples, use) {
  M.busy = true; const back = sample(0), box = S.box.visible; S.box.visible = false;
  try {
    S.r.setPixelRatio(1); S.r.setSize(M.w, M.h, false); S.camera.aspect = M.w / M.h; const t0 = samples[0].t;
    return await use({ duration: samples[samples.length - 1].t - t0, frame: (t) => { pose(samples, t0 + t); S.r.render(S.scene, S.camera); return S.r.domElement; } });
  } finally { pose([back], 0); S.box.visible = box; M.busy = false; layout(); last = performance.now(); }
}
const clearPaint = (x, s) => { x.clearRect(0, 0, x.canvas.width, x.canvas.height); x.drawImage(s, 0, 0); };
async function makeClip(samples, title, opts) {
  const pb = progressBox(title);
  try { return await offline(samples, ({ frame, duration }) => fastEncode({ ...opts, targets: [{ w: M.w, h: M.h, fps: 30, bps: 14e6 * Math.max(0.6, (M.w * M.h) / 2073600), paint: opts.paint }], duration, frame, onProgress: (p) => pb.update(p) })); } finally { pb.close(); }
}
async function finish(samples) {
  const secs = samples.length ? samples[samples.length - 1].t - samples[0].t : 0; if (secs < 0.2) return toast('That was too short. Record for at least a moment.');
  const name = (S.model.children[0]?.name || '3D model').replace(/\.[^.]+$/, ''); let r;
  try { r = await makeClip(samples, 'Drawing your clip', { pref: 'webm', alpha: true, paint: clearPaint }); } catch (e) { console.warn(e); r = null; }
  if (r && r.cancelled) return;
  if (!r) { const d = await dialog('<h2>Save as pictures?</h2><p>This browser can\'t make transparent video. You can save the clip as transparent PNG frames instead, or use the desktop app, Chrome or Edge.</p>', [{ label: 'Discard', value: false }, { label: 'Save PNG frames', value: true, primary: true }]); return d.value ? pngFrames(samples, name) : null; }
  const file = new File(r.blobs, `${name} clip.webm`, { type: r.type }), url = URL.createObjectURL(file);
  const d = await dialog(`<h2>Your 3D clip</h2><video class="m3-prev" src="${url}" autoplay loop muted playsinline controls></video><p class="hint">${M.w} × ${M.h}, ${secs.toFixed(1)} s, transparent background (${(file.size / 1e6).toFixed(1)} MB).</p>
    <label class="field">Background colour, for the MP4 only <input type="color" id="m3-bg" value="#00c040"></label>`,
    [{ label: 'Discard', value: null }, { label: 'MP4 on a colour', value: 'mp4' }, { label: 'PNG frames', value: 'png' }, { label: '⬇ Transparent WebM', value: 'webm' }, { label: '🎬 Add to video', value: 'video', primary: true }]);
  URL.revokeObjectURL(url);
  if (d.value === 'video') return hooks.toVideo(file);
  if (d.value === 'webm') return toast(await exportFile(file.name, file, file.type));
  if (d.value === 'png') return pngFrames(samples, name);
  if (d.value === 'mp4') {
    const bg = d.el.querySelector('#m3-bg').value;
    try { const o = await makeClip(samples, 'Making the MP4', { paint: (x, s) => { x.fillStyle = bg; x.fillRect(0, 0, x.canvas.width, x.canvas.height); x.drawImage(s, 0, 0); } }); if (o?.blobs) toast(await exportFile(`${name} clip.${o.ext}`, o.blobs[0], o.type)); else if (!o) toast('This browser cannot make that video.'); } catch (e) { toast('Export failed: ' + e.message, 7000); }
  }
}
async function pngFrames(samples, name) {
  const pb = progressBox('Saving PNG frames'), files = [];
  try { await offline(samples, async ({ frame, duration }) => { const n = Math.max(1, Math.round(duration * 30)); for (let i = 0; i < n && pb.update(i / n); i++) files.push({ name: `frame_${String(i + 1).padStart(4, '0')}.png`, data: await blobToBytes(await canvasToBlob(frame(i / 30))) }); }); } finally { pb.close(); }
  if (!pb.cancelled) toast(await exportFile(`${name} frames (30 fps).zip`, makeZip(files), 'application/zip'));
}
/** One perfect turn, so the last frame meets the first. */
function loopSamples(secs) {
  const base = S.camera.position.clone(), q = S.camera.quaternion.clone(), out = [], a = M.orbit.mode === 'natural' ? M.orbit.sway / 100 : 0, n = Math.round(secs * 60);
  for (let i = 0; i <= n; i++) { const u = i / n, w = u * Math.PI * 2; S.camera.position.copy(base); swing(w * M.orbit.dir, -0.16 * a * Math.sin(w), 1 + 0.05 * a * Math.sin(w)); const s = sample(u * secs); s.mix = s.mix.map((m) => m + u * secs); out.push(s); }
  S.camera.position.copy(base); S.camera.quaternion.copy(q); return out;
}
async function act(a) {
  if (a === 'open' || a === 'add') return open(await pickFiles(''), a === 'add');
  if (a === 'sample') return sampleModel().catch((e) => toast(e.message, 7000)); if (a === 'clear') return clear();
  if (!S || !M.parts.length) return toast('Open a 3D or CAD file first.');
  switch (a) {
    case 'rec': {
      const b = $('#m3-rec');
      if (M.rec) { const s = M.rec.samples; M.rec = null; b.textContent = '⏺ Record'; b.classList.remove('on'); $('#m3-live').hidden = true; return finish(s); }
      select(null); M.rec = { t0: performance.now(), samples: [] }; b.textContent = '⏹ Stop'; b.classList.add('on'); $('#m3-live').hidden = false; return;
    }
    case 'turn': {
      const d = await dialog(`<h2>Make a seamless loop</h2><p>Turns once around the model from where you are now, and ends exactly where it began.</p><label class="field">Length in seconds <input type="number" id="m3-len" min="1" max="60" step="0.5" value="${clamp(Math.round(M.orbit.secs), 2, 60)}"></label>`, [{ label: 'Cancel', value: false }, { label: 'Make loop', value: true, primary: true }]);
      return d.value ? finish(loopSamples(clamp(+d.el.querySelector('#m3-len').value || 8, 1, 60))) : null;
    }
    case 'still': return toast(await exportFile('3D picture.png', await canvasToBlob(await getModelPicture()), 'image/png'));
    case 'dir': M.orbit.dir *= -1; return;
    case 'fit': return fit();
    case 'only': M.parts.forEach((p) => (p.visible = p === M.sel)); return listParts();
    case 'hide': if (M.sel) M.sel.visible = false; return select(null);
    case 'showall': M.parts.forEach((p) => (p.visible = true)); return listParts();
  }
}
export const hasModel = () => M.parts.length > 0;
/** The current view with a transparent background, at clip size. */
export function getModelPicture() { return offline([sample(0)], async ({ frame }) => { const s = frame(0), c = document.createElement('canvas'); c.width = M.w; c.height = M.h; c.getContext('2d').drawImage(s, 0, 0); return c; }); }
async function sampleModel() {
  await ensure(); clear(); const g = new T.Group(); g.name = 'Sample gearbox'; g.userData.up = 'y';
  const add = (n, geo, c, x, y, z, rx = 0) => { const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color: c, metalness: 0.55, roughness: 0.35, side: T.DoubleSide })); m.name = n; m.position.set(x, y, z); m.rotation.x = rx; g.add(m); };
  const gear = (n, r, h) => { const s = new T.Shape(); for (let i = 0; i < n * 4; i++) { const a = (i / (n * 4)) * Math.PI * 2, q = i % 4 < 2 ? r : r * 0.86; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } s.holes.push(new T.Path().absarc(0, 0, r * 0.22, 0, Math.PI * 2)); return new T.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04 }); };
  add('Base plate', new T.BoxGeometry(7, 0.5, 4), '#3b4252', 0, -2.4, 0.4); add('Large gear', gear(24, 2, 0.6), '#e5a33d', -1, 0, 0); add('Small gear', gear(12, 1.05, 0.6), '#88c0d0', 1.98, 0, 0);
  add('Main shaft', new T.CylinderGeometry(0.42, 0.42, 3.4, 32), '#aab2c0', -1, 0, 0.4, Math.PI / 2); add('Output shaft', new T.CylinderGeometry(0.22, 0.22, 3.4, 32), '#aab2c0', 1.98, 0, 0.4, Math.PI / 2);
  add('Left bearing', new T.TorusGeometry(0.62, 0.2, 20, 48), '#bf616a', -1, 0, 1.7); add('Right bearing', new T.TorusGeometry(0.42, 0.18, 20, 48), '#bf616a', 1.98, 0, 1.7);
  S.model.add(g); $('#m3-empty').hidden = true; collect(); arrange(); applyMaterials(); applyEdges(); fit();
}

// ---------------------------------------------------------------- filming from a list of moves (AI control and scripts)
export const modelInfo = () => ({ parts: M.parts.length, names: M.parts.slice(0, 40).map((p) => p.name || 'part'), details: $('#m3-info').textContent });
/** Open model files. Throws when they can't be read. */
export async function openModel(files) {
  const main = files.filter((f) => FORMATS[extOf(f.name)]); if (!main.length) throw new Error(`This 3D format can't be opened${NATIVE[extOf(files[0].name)] ? `: export it from ${NATIVE[extOf(files[0].name)]} as STEP first` : ''}.`);
  await ensure(); clear(); for (const f of main) S.model.add(await parse(f, files)); $('#m3-empty').hidden = true; collect(); arrange(); applyMaterials(); applyEdges(); fit();
}
/** Films the open model and returns a video file with a transparent background. */
export async function recordShots(shots, { w = 1920, h = 1080, material, color, shadow, edges } = {}) {
  if (!S || !M.parts.length) throw new Error('No 3D model is open. Give its file path.'); if (!Array.isArray(shots) || !shots.length) throw new Error('List at least one camera move.');
  const keep = { w: M.w, h: M.h }; M.w = w & ~1; M.h = h & ~1; if (material) M.mat = material; if (color) M.col = color; applyMaterials(); if (edges !== undefined) { M.edges = edges; applyEdges(); } if (shadow !== undefined) { M.shadow = shadow; S.ground.visible = shadow; }
  S.camera.aspect = M.w / M.h; S.camera.updateProjectionMatrix(); select(null); const orbit = M.orbit.mode; view('iso'); M.orbit.mode = orbit; $('#m3-orbit').value = orbit; M.explode = 0; explode();
  const out = [], R = 60; let t = 0; const ease = (u) => u * u * (3 - 2 * u), push = () => { const s = sample(t); s.mix = s.mix.map((m) => m + t); out.push(s); }, tween = (secs, fn) => { const n = Math.max(1, Math.round(secs * R)); let last = 0; for (let i = 1; i <= n; i++) { const u = ease(i / n); fn(u - last, u, i / n); last = u; t += 1 / R; push(); } };
  const pan = (x, y) => { const f = V3(), rt = V3(), d = S.camera.position.distanceTo(S.ctl.target); S.camera.getWorldDirection(f); rt.crossVectors(f, S.camera.up).normalize(); const mv = rt.multiplyScalar(x * d * 0.35).add(V3(0, y * d * 0.35, 0)); S.camera.position.add(mv); S.ctl.target.add(mv); }; push();
  for (const q of shots.slice(0, 40)) {
    const secs = clamp(+(q.seconds ?? 4) || 4, 0.1, 120);
    switch (q.move) {
      case 'orbit': { const turns = +(q.turns ?? 1) || 1, nat = q.natural !== false, n = Math.max(1, Math.round(secs * R)), f = (Math.PI * 2) / Math.max(4, secs * 0.8); let lead = 0; for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, ramp = Math.min(1, Math.min(u, 1 - u) * n / R / 0.7); lead += ramp; } for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, ramp = Math.min(1, Math.min(u, 1 - u) * n / R / 0.7), p = i / R; swing(((turns * Math.PI * 2) / lead) * ramp, nat ? (-0.08 * f * Math.cos(p * f) * ramp) / R : 0, nat ? 1 + (0.018 * f * Math.cos(p * f * 0.5) * ramp) / R : 1); t += 1 / R; push(); } break; }
      case 'explore': { const a = secs / 10; tween(2.2 * a, (d) => swing(1.1 * d, -0.35 * d)); tween(0.5 * a, () => {}); tween(1.8 * a, (d) => { swing(0.25 * d, 0.2 * d, Math.pow(0.72, d)); pan(0.3 * d, 0.1 * d); }); tween(0.6 * a, (d) => swing(0.06 * d, 0)); tween(1.9 * a, (d) => { swing(-0.9 * d, 0.3 * d); pan(-0.5 * d, -0.06 * d); }); tween(0.5 * a, () => {}); const p0 = S.ctl.target.clone(); tween(2.5 * a, (d, u) => { const was = S.ctl.target.clone(); S.ctl.target.copy(p0).multiplyScalar(1 - u); S.camera.position.add(S.ctl.target.clone().sub(was)); swing(-0.45 * d, -0.15 * d, Math.pow(1 / 0.72, d)); }); break; }
      case 'zoom': { const k = clamp(+(q.amount ?? 1.8) || 1.8, 0.1, 10); tween(secs, (d) => swing(0, 0, Math.pow(1 / k, d))); break; }
      case 'pan': { const x = clamp(+q.x || 0, -2, 2), y = clamp(+q.y || 0, -2, 2); tween(secs, (d) => pan(x * d, y * d)); break; }
      case 'explode': { const a = M.explode, b = clamp(+(q.amount ?? 1), 0, 3); tween(secs, (_d, u) => { M.explode = a + (b - a) * u; explode(); }); break; }
      case 'view': { const from = S.camera.position.clone(), tg = S.ctl.target.clone(), m = M.orbit.mode; view(q.view || 'iso'); M.orbit.mode = m; $('#m3-orbit').value = m; const to = S.camera.position.clone(), sa = new T.Spherical().setFromVector3(from.clone().sub(tg)), sb = new T.Spherical().setFromVector3(to); let dth = sb.theta - sa.theta; while (dth > Math.PI) dth -= Math.PI * 2; while (dth < -Math.PI) dth += Math.PI * 2; tween(secs, (_d, u) => { S.ctl.target.copy(tg).multiplyScalar(1 - u); const s = new T.Spherical(sa.radius + (sb.radius - sa.radius) * u, clamp(sa.phi + (sb.phi - sa.phi) * u, 0.02, Math.PI - 0.02), sa.theta + dth * u); S.camera.position.copy(S.ctl.target).add(V3().setFromSpherical(s)); S.camera.lookAt(S.ctl.target); }); break; }
      case 'hold': tween(secs, () => {}); break; default: throw new Error(`Unknown camera move "${q.move}".`);
    }
  }
  try { const r = await offline(out, ({ frame, duration }) => fastEncode({ pref: 'webm', alpha: true, targets: [{ w: M.w, h: M.h, fps: 30, bps: 14e6 * Math.max(0.6, (M.w * M.h) / 2073600), paint: clearPaint }], duration, frame })); if (!r || !r.blobs) throw new Error('This device can\'t make transparent video.'); return new File(r.blobs, `${(S.model.children[0]?.name || '3D model').replace(/\.[^.]+$/, '')} clip.webm`, { type: r.type }); }
  finally { Object.assign(M, keep); M.explode = 0; explode(); layout(); }
}
