import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = import.meta.dirname;
const pkg = JSON.parse(readFileSync(join(root, 'package.json')));

// The person cut-out engine ships with the app (so it works offline) but comes from npm, not from this repo.
const segDir = join(root, 'public/seg'), wasm = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
mkdirSync(segDir, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  const to = join(segDir, f), from = join(wasm, f);
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
}

// CAD engine (Open CASCADE, LGPL): shipped as separate, replaceable files. Draco unpacks compressed glTF models.
const nm = (p) => join(root, 'node_modules', p), pub = (p) => join(root, 'public', p);
mkdirSync(pub('cad/draco'), { recursive: true });
for (const f of ['occt-import-js.js', 'occt-import-js.wasm', 'license.occt-import-js.txt', 'license.occt.txt']) copyFileSync(nm('occt-import-js/dist/' + f), pub('cad/' + f));
for (const f of ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js']) copyFileSync(nm('three/examples/jsm/libs/draco/gltf/' + f), pub('cad/draco/' + f));
// LaTeX engine (MathJax) and its fonts
if (!existsSync(pub('mathjax/fonts/mathjax-mhchem-font-extension/svg.js'))) {
  mkdirSync(pub('mathjax/fonts'), { recursive: true });
  for (const f of ['tex-svg-nofont.js', 'LICENSE']) copyFileSync(nm('mathjax/' + f), pub('mathjax/' + f));
  cpSync(nm('mathjax/input/tex/extensions'), pub('mathjax/input/tex/extensions'), { recursive: true });
  for (const f of ['newcm', 'stix2', 'pagella', 'fira']) { const d = `mathjax/fonts/mathjax-${f}-font`; mkdirSync(pub(d), { recursive: true }); copyFileSync(nm(`@mathjax/mathjax-${f}-font/svg.js`), pub(d + '/svg.js')); cpSync(nm(`@mathjax/mathjax-${f}-font/svg`), pub(d + '/svg'), { recursive: true }); }
  mkdirSync(pub('mathjax/fonts/mathjax-mhchem-font-extension'), { recursive: true }); copyFileSync(nm('@mathjax/mathjax-mhchem-font-extension/svg.js'), pub('mathjax/fonts/mathjax-mhchem-font-extension/svg.js'));
  if (existsSync(nm('@mathjax/mathjax-mhchem-font-extension/svg'))) cpSync(nm('@mathjax/mathjax-mhchem-font-extension/svg'), pub('mathjax/fonts/mathjax-mhchem-font-extension/svg'), { recursive: true });
}

/** Fills in the list of files the installable website keeps for offline use. Very large engines are cached on first use. */
const offline = () => ({
  name: 'offline-list',
  closeBundle() {
    const dist = join(root, 'dist'), sw = join(dist, 'sw.js'); if (!existsSync(sw)) return;
    const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    const files = walk(dist).filter((f) => !f.endsWith('sw.js') && statSync(f).size < 3e6), hash = createHash('sha256');
    for (const f of files) hash.update(readFileSync(f));
    const list = ['./', ...files.map((f) => './' + relative(dist, f).replaceAll('\\', '/'))];
    writeFileSync(sw, readFileSync(sw, 'utf8').replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace('[/* FILES */]', JSON.stringify(list)));
  },
});

export default defineConfig({
  base: './',
  plugins: [offline()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD__: JSON.stringify(Number(process.env.GITHUB_RUN_NUMBER || 0)),
  },
  build: { outDir: 'dist', target: 'es2021' },
});
