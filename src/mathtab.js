// Math tab: write LaTeX scripts and diagrams by hand (or with AI), preview the animation, and send it to a video.
import { $, toast, dialog, esc, promptDlg, confirmDlg, timeAgo } from './ui.js';
import { exportFile, pickFile, listProjects, saveProject, loadProject, deleteProject, desktop } from './storage.js';
import { makeZip, canvasToBlob, blobToBytes } from './files.js';
import { fastEncode, progressBox } from './encode.js';
import { compile, plan, scriptLength, drawScript, newStyle, aiPrompt, EXAMPLES, MATH_FONTS, ANIMS, TRANS, BOXES, SHADOWS, PLANS } from './mathscript.js';

const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
const X = { name: 'Untitled script', saved: false, dirty: false, style: newStyle(), plan: 'build', secs: 2.5, anim: 'write', trans: 'fade', c: null, times: [], w: 1920, h: 1080, t: 0, playing: false, n: 0, bg: '#14202a' };
let hooks = {}, cv, cx, raf = 0, last = 0;

const SNIPS = [['Fraction', '\\frac{a}{b}'], ['Power', 'x^{2}'], ['Index', 'x_{0}'], ['Root', '\\sqrt{x}'], ['Integral', '\\int_{a}^{b} f(x)\\,dx'], ['Sum', '\\sum_{n=1}^{\\infty}'], ['Limit', '\\lim_{x \\to 0}'], ['Derivative', '\\frac{dy}{dx}'], ['Partial', '\\frac{\\partial f}{\\partial x}'], ['Vector', '\\vec{F}'], ['Matrix', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'], ['Cases', 'f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & x \\le 0 \\end{cases}'],
  ['Derivation', '\n\n\\begin{align*}\ny &= (x+1)^2 \\\\\n&= x^2 + 2x + 1\n\\end{align*}\n\n'], ['Title', '\n\n# Title\n\n'], ['Text', '\n\nA sentence with $x^2$ in it.\n\n'], ['Highlight', '\\color{#ff9f43}{x}'], ['Cross out', '\\cancel{x}'], ['Chemistry', '\\ce{2H2 + O2 -> 2H2O}'], ['Greek', '\\alpha \\beta \\gamma \\theta \\lambda \\omega'],
  ['Diagram', '\n\ndiagram\nground -3 0 3 0\nblock -1 0 2 1.4 color=blue : $m$\nstep\nforce 0 0.7 0 -1.4 color=red : $mg$\nforce 0 1.4 0 3 color=green : $N$\n\n'], ['Graph', '\n\ndiagram\naxes -1 6 -2 2.5 : $x$|$y$\nplot sin(x) from 0 to 5.5 color=orange : $\\sin x$\n\n'], ['Circuit', '\n\ndiagram\nbattery 0 0 0 3 : $V$\nwire 0 3 1 3\nresistor 1 3 4 3 : $R$\nwire 4 3 5 3\nwire 5 3 5 0\nwire 5 0 0 0\n\n']];
const HELP = `<h2>How to write a script</h2><div class="md"><p>Leave a <strong>blank line</strong> between parts. Each part appears on screen in turn.</p>
<ul><li><code># Title</code> makes a heading, <code>## Smaller title</code> a smaller one.</li><li>A sentence is shown as text. Put maths inside it with dollar signs: <code>When $x &gt; 0$ it grows</code>. Start a line with <code>&gt;</code> to force plain text.</li><li>Anything else is LaTeX, for example <code>E = mc^2</code>. <code>$$…$$</code> and <code>\\[…\\]</code> also work.</li><li>In <code>\\begin{align*}…\\end{align*}</code> every row (ended with <code>\\\\</code>) appears one at a time and stays lined up at <code>&amp;=</code>.</li><li>Lines starting with <code>%</code> are notes to yourself.</li></ul>
<h3>Diagrams</h3><p>Start a part with <code>diagram</code>, then one shape per line. x goes right, y goes up. A line with <code>step</code> starts the next part of the drawing.</p>
<table><tr><th>Write</th><th>To draw</th></tr>${[['line 0 0 3 2', 'a line (also wire, rope)'], ['arrow 0 0 2 1 : $\\vec v$', 'an arrow with a label; force is thicker'], ['block 0 0 2 1 : $m$', 'a filled box: left, bottom, width, height (box is outline only)'], ['circle 0 0 1', 'a circle: centre and radius (ball is filled)'], ['dot 1 2 : $P$', 'a point'], ['angle 0 0 1 0 30 : $\\theta$', 'an angle: centre, radius, from, to in degrees (arc is the same)'], ['axes -1 6 -2 3 : $t$|$x$', 'graph axes with names'], ['plot x^2 - 1 from -2 to 2 : $f$', 'a graph; add "scale 1 0.5" at the end to squash it'], ['curve 0 0 1 2 3 1', 'a smooth line through points'], ['poly 0 0 4 0 4 3', 'a closed shape'], ['spring 0 0 3 0 : $k$', 'a spring (also resistor, inductor, capacitor, battery)'], ['ground -3 0 3 0', 'hatched ground or wall'], ['label 1 2 $x_0$', 'just a label']].map(([a, b]) => `<tr><td><code>${esc(a)}</code></td><td>${esc(b)}</td></tr>`).join('')}</table>
<p>Add <code>color=red</code> (or any #hex), <code>fill</code>, <code>dash</code> or <code>width=2</code> to any shape.</p><p class="hint">This supports LaTeX maths (amsmath, physics, mhchem, cancel, mathtools and more). Whole LaTeX documents, TikZ and other packages aren't supported.</p></div>`;

/** Style controls shared by this tab and the video editor. Controls carry data-ms="key". */
export function styleControls(s, fontOpts) {
  const row = (l, k, html) => `<label class="row col">${l} ${html.replace('%', `data-ms="${k}"`)}</label>`, rng = (a, b) => `<input type="range" % min="${a}" max="${b}" />`, col = (l, k) => `<label class="row">${l} <input type="color" data-ms="${k}" /></label>`;
  return `${row('Maths font', 'font', `<select %>${opt(MATH_FONTS, s.font)}</select>`)}${row('Text font', 'textFont', `<select %>${fontOpts}</select>`)}${row('Size', 'size', rng(2, 24))}
    <div class="btn-wrap">${col('Maths', 'color')}${col('Text', 'textColor')}</div>
    ${row('Position', 'align', `<select %>${opt({ left: 'Left', center: 'Centre', right: 'Right' }, s.align)}</select>`)}${row('Height', 'valign', `<select %>${opt({ top: 'Top', middle: 'Middle', bottom: 'Bottom' }, s.valign)}</select>`)}${row('Space between lines', 'gap', rng(0, 200))}
    <h4>Border</h4>${row('Style', 'box', `<select %>${opt(BOXES, s.box)}</select>`)}<div class="btn-wrap">${col('Colour', 'boxColor')}${col('Panel', 'boxFill')}</div>${row('Thickness', 'boxWidth', rng(0, 16))}${row('Roundness', 'radius', rng(0, 80))}${row('Padding', 'pad', rng(0, 120))}${row('Panel opacity', 'boxFillOp', rng(0, 100))}
    <h4>Shadow &amp; outline</h4>${row('Shadow', 'shadow', `<select %>${opt(SHADOWS, s.shadow)}</select>`)}<div class="btn-wrap">${col('Shadow', 'shadowColor')}${col('Outline', 'outlineColor')}</div>${row('Outline', 'outline', rng(0, 8))}`;
}
export function fillStyle(root, s) { root.querySelectorAll('[data-ms]').forEach((e) => { const v = s[e.dataset.ms]; e.value = e.dataset.ms === 'textColor' ? v || s.color : v; }); }
/** Reads one changed control. Returns the key, so the caller knows whether to compile again (fonts and alignment). */
export function readStyle(e, s) { const k = e.target.dataset.ms; if (!k) return null; s[k] = e.target.type === 'range' ? +e.target.value : e.target.value; return k; }
export const needsCompile = (k) => k === 'font' || k === 'textFont' || k === 'align';

export function initMathTab(h) {
  hooks = h;
  $('#panel-math').innerHTML = `
    <div class="filebar">
      <button class="btn" data-mx="new">New</button><button class="btn" data-mx="open">Open</button><button class="btn" data-mx="save">💾 Save</button>
      <label class="row">Examples <select id="mx-ex"><option value="">Choose…</option>${Object.keys(EXAMPLES).map((k) => `<option>${esc(k)}</option>`).join('')}</select></label>
      <button class="btn" data-mx="ai">✨ Write with AI</button><button class="btn" data-mx="help">How to write</button><span class="sep"></span>
      <button class="btn" data-mx="copy">Copy script</button><button class="btn" data-mx="export">Export…</button><button class="btn primary" data-mx="video">🎬 Add to video</button><span class="proj-name" id="mx-name"></span>
    </div>
    <div class="mx-work">
      <div class="mx-left"><div class="mx-snips" aria-label="Insert">${SNIPS.map(([l], i) => `<button class="btn sm" data-snip="${i}">${esc(l)}</button>`).join('')}</div>
        <textarea id="mx-src" spellcheck="false" aria-label="LaTeX script"></textarea><div class="mx-err" id="mx-err" aria-live="polite"></div></div>
      <div class="mx-mid"><div class="mx-stage"><canvas id="mx-cv" width="1920" height="1080" aria-label="Animated preview"></canvas></div>
        <div class="tl-controls"><button class="btn sm primary play" data-mx="play" id="mx-play" aria-label="Play or pause">▶</button><input type="range" id="mx-seek" class="ve-seek" min="0" max="1000" value="0" aria-label="Playhead" /><span class="frame-count" id="mx-time"></span></div></div>
      <aside class="ve-side">
        <details open><summary>Animation</summary>
          <label class="row col">On screen <select id="mx-plan">${opt(PLANS, 'build')}</select></label>
          <label class="row col">How parts appear <select id="mx-anim">${opt(ANIMS, 'write')}</select></label>
          <label class="row col">How parts leave <select id="mx-trans">${opt(TRANS, 'fade')}</select></label>
          <label class="row col">Seconds per part <span class="val" id="mx-secs-v">2.5</span><input type="range" id="mx-secs" min="0.5" max="10" step="0.1" value="2.5" /></label>
          <p class="hint">In the Video tab you can set exactly when each part appears and leaves, and style parts one by one.</p></details>
        <details open><summary>Style</summary><div id="mx-style"></div></details>
        <details><summary>Preview</summary><label class="row col">Shape <select id="mx-size">${opt({ '1920x1080': 'Horizontal', '1080x1920': 'Vertical', '1080x1080': 'Square' }, '1920x1080')}</select></label><label class="row">Backdrop (not exported) <input type="color" id="mx-bg" value="#14202a" /></label></details>
      </aside>
    </div>`;
  cv = $('#mx-cv'); cx = cv.getContext('2d');
  $('#mx-src').value = EXAMPLES['Quadratic formula (derivation)'];
  let tm = 0; const later = () => { clearTimeout(tm); tm = setTimeout(build, 350); };
  $('#mx-src').addEventListener('input', () => { dirty(); later(); });
  $('#mx-ex').addEventListener('change', async (e) => { const k = e.target.value; e.target.value = ''; if (!k || (X.dirty && !(await confirmDlg('Replace your script?', 'The example replaces what you have written. Unsaved changes are lost.', 'Replace')))) return; $('#mx-src').value = EXAMPLES[k]; X.name = k; X.saved = false; X.dirty = false; nameLabel(); X.t = 0; await build(); play(true); });
  const on = (id, fn) => $(id).addEventListener('input', (e) => { fn(e.target.value); retime(); dirty(); });
  on('#mx-plan', (v) => { X.plan = v; if (v === 'one' && X.trans === 'fade') { X.trans = 'morph'; $('#mx-trans').value = 'morph'; } }); on('#mx-anim', (v) => (X.anim = v)); on('#mx-trans', (v) => (X.trans = v)); on('#mx-secs', (v) => { X.secs = +v; $('#mx-secs-v').textContent = (+v).toFixed(1); });
  $('#mx-size').addEventListener('change', (e) => { [X.w, X.h] = e.target.value.split('x').map(Number); cv.width = X.w; cv.height = X.h; draw(); }); $('#mx-bg').addEventListener('input', (e) => { X.bg = e.target.value; draw(); });
  $('#mx-seek').addEventListener('input', (e) => { play(false); X.t = (e.target.value / 1000) * scriptLength(X.times); draw(); });
  $('#mx-style').addEventListener('input', (e) => { const k = readStyle(e, X.style); if (!k) return; dirty(); needsCompile(k) ? later() : draw(); });
  $('#panel-math').addEventListener('click', (e) => { const b = e.target.closest('[data-mx]'), s = e.target.closest('[data-snip]'); if (b) act(b.dataset.mx); if (s) insert(SNIPS[+s.dataset.snip][1]); });
  window.addEventListener('keydown', (e) => { if ($('#panel-math').hidden || $('#dlg').open) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); act('save'); } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); X.t = 0; play(true); } });
  nameLabel();
}
export function onMathShown() { const d = $('#mx-style'); d.innerHTML = styleControls(X.style, hooks.fontOptions()); fillStyle(d, X.style); build(); }
export const mathHasUnsaved = () => X.dirty;
const dirty = () => { X.dirty = true; nameLabel(); }, nameLabel = () => ($('#mx-name').textContent = X.name + (X.dirty ? ' •' : ''));
function insert(t) { const a = $('#mx-src'), s = a.selectionStart; a.focus(); a.setRangeText(t, s, a.selectionEnd, 'end'); a.dispatchEvent(new Event('input')); }
async function build() {
  const n = ++X.n; let c; try { c = await compile($('#mx-src').value, X.style); } catch (e) { if (n === X.n) $('#mx-err').textContent = e.message; return; } if (n !== X.n) return; X.c = c;
  $('#mx-err').innerHTML = c.errors.map((e) => `<p><strong>${esc(e.message)}</strong><br><code>${esc(e.text)}</code></p>`).join(''); retime(true);
}
function retime(seek = false) { if (!X.c) return; const keep = X.t; X.times = plan(X.c.bits, X.plan, X.secs).map((t) => ({ ...t, anim: X.anim, trans: X.trans })); X.t = Math.min(keep, scriptLength(X.times)); if (seek && !X.playing && !X.t) X.t = Math.max(0, scriptLength(X.times) - 1); draw(); }
function draw() {
  cx.fillStyle = X.bg; cx.fillRect(0, 0, X.w, X.h); if (!X.c) return; drawScript(cx, X.w, X.h, { c: X.c, style: X.style, times: X.times }, X.t);
  const L = scriptLength(X.times); $('#mx-time').textContent = `${X.t.toFixed(1)} / ${L.toFixed(1)} s · ${X.c.bits.length} parts`; if (document.activeElement !== $('#mx-seek') || X.playing) $('#mx-seek').value = (X.t / L) * 1000;
}
function play(on) {
  X.playing = on; $('#mx-play').textContent = on ? '⏸' : '▶'; cancelAnimationFrame(raf); if (!on) return; if (X.t >= scriptLength(X.times) - 0.05) X.t = 0; last = performance.now();
  const step = (n) => { if (!X.playing || $('#panel-math').hidden) return play(false); X.t += (n - last) / 1000; last = n; if (X.t >= scriptLength(X.times)) { X.t = scriptLength(X.times) - 0.001; draw(); return play(false); } draw(); raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step);
}
/** Everything the video editor needs to add this script as an overlay. */
export const getMathScript = () => ({ name: X.name, script: $('#mx-src').value, style: { ...X.style }, times: X.times.map((t) => ({ ...t })) });
const fileData = () => ({ app: 'creative-director', kind: 'math', version: 1, ...getMathScript(), plan: X.plan, secs: X.secs, anim: X.anim, trans: X.trans });
async function load(p, name) {
  if (!p || p.kind !== 'math' || typeof p.script !== 'string') throw new Error('This is not a Creative Director math script.');
  X.name = name || p.name || 'Math script'; X.style = cleanStyle(p.style); X.plan = PLANS[p.plan] ? p.plan : 'build'; X.secs = Math.min(10, Math.max(0.5, +p.secs || 2.5)); X.anim = ANIMS[p.anim] ? p.anim : 'write'; X.trans = TRANS[p.trans] ? p.trans : 'fade';
  $('#mx-src').value = p.script; $('#mx-plan').value = X.plan; $('#mx-secs').value = X.secs; $('#mx-secs-v').textContent = X.secs.toFixed(1); $('#mx-anim').value = X.anim; $('#mx-trans').value = X.trans; X.t = 0; onMathShown();
}
/** Style values from a file are checked, so a damaged file can't break the app. */
export function cleanStyle(s) { const d = newStyle(); for (const k in d) { const v = s && s[k]; if (typeof d[k] === 'number') { if (Number.isFinite(+v) && v !== null) d[k] = +v; } else if (typeof v === 'string' && (/color|fill/i.test(k) ? /^(#[0-9a-f]{6})?$/i.test(v) : v.length < 60)) d[k] = v; } if (!MATH_FONTS[d.font]) d.font = 'newcm'; return d; }

async function act(a) {
  switch (a) {
    case 'play': return play(!X.playing);
    case 'help': return dialog(HELP, [{ label: 'Got it', value: true, primary: true }]);
    case 'new': if (X.dirty && !(await confirmDlg('Start a new script?', 'Unsaved changes are lost.', 'Start new'))) return; $('#mx-src').value = '# Title\n\nE = mc^2'; X.name = 'Untitled script'; X.saved = X.dirty = false; X.t = 0; nameLabel(); return build();
    case 'save': { if (!X.saved) { const n = await promptDlg('Save script', 'Name', X.name); if (!n) return; X.name = n; } try { X.name = await saveProject('math', X.name, fileData()); X.saved = true; X.dirty = false; nameLabel(); toast(`Saved "${X.name}"`); } catch (e) { toast('Could not save: ' + e.message, 6000); } return; }
    case 'open': {
      let items; try { items = await listProjects('math'); } catch (e) { return toast(e.message, 6000); }
      const r = await dialog(`<h2>Open a script</h2><div class="list">${items.map((p) => `<div class="item"><span class="name">${esc(p.name)}</span><small>${timeAgo(p.updated)}</small><button class="btn sm primary" data-o="${esc(p.name)}">Open</button><button class="btn sm" data-d="${esc(p.name)}">Delete</button></div>`).join('') || '<p class="hint">No saved scripts yet.</p>'}</div>`, [{ label: 'Open a file…', value: { file: 1 } }, { label: 'Close', value: null }], { onOpen: (b, done) => b.addEventListener('click', (e) => { const o = e.target.closest('[data-o]'), d = e.target.closest('[data-d]'); if (o) done({ open: o.dataset.o }); if (d) done({ del: d.dataset.d }); }) });
      if (!r.value) return; if (r.value.del) { if (await confirmDlg('Delete script', `Delete "${r.value.del}" permanently?`, 'Delete')) await deleteProject('math', r.value.del); return act('open'); }
      if (X.dirty && !(await confirmDlg('Unsaved changes', 'Open another script and lose unsaved changes?', 'Open'))) return;
      try { if (r.value.file) { const f = await pickFile('.cdmath,.tex,.txt,application/json'); if (!f) return; const t = await f.text(); if (t.trim()[0] === '{') await load(JSON.parse(t), f.name.replace(/\.\w+$/, '')); else { const body = /\\begin\{document\}([\s\S]*)\\end\{document\}/.exec(t); $('#mx-src').value = (body ? body[1] : t).trim(); X.name = f.name.replace(/\.\w+$/, ''); X.t = 0; await build(); } X.saved = false; } else { await load(await loadProject('math', r.value.open), r.value.open); X.saved = true; } X.dirty = false; nameLabel(); } catch (e) { toast('Could not open: ' + e.message, 6000); } return;
    }
    case 'copy': try { await navigator.clipboard.writeText(JSON.stringify(fileData())); toast('Copied. Press Ctrl+V in the Video tab to add it as an overlay.', 5000); } catch { toast('Could not copy here.'); } return;
    case 'video': if (!X.c || !X.c.bits.length) return toast('Write something first.'); play(false); return hooks.toVideo(getMathScript());
    case 'ai': return aiDialog();
    case 'export': return exportDialog();
  }
}
async function aiDialog() {
  let ps = []; if (desktop) try { ps = await desktop.ai.detect(); } catch { /* none */ }
  const r = await dialog(`<h2>Write a script with AI</h2><label class="field">What should it explain? <textarea id="mx-what" rows="3" placeholder="Derive the period of a simple pendulum, with a force diagram"></textarea></label>
    ${ps.length ? `<label class="field">AI <select id="mx-ai">${ps.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('')}</select></label>` : `<p class="hint">${desktop ? 'No AI was found on this computer. ' : ''}Copy the prompt into any AI chat, then paste its answer into the script box.</p>`}
    <p class="hint">AI makes mistakes in maths and physics. Check every line before you publish.</p>`, [{ label: 'Cancel', value: null }, { label: 'Copy prompt', value: 'copy', primary: !ps.length }, ...(ps.length ? [{ label: 'Write it', value: 'run', primary: true }] : [])]);
  if (!r.value) return; const what = r.el.querySelector('#mx-what').value.trim(); if (!what) return toast('Describe what it should explain first.');
  if (r.value === 'copy') { try { await navigator.clipboard.writeText(aiPrompt(what)); toast('Prompt copied.'); } catch { toast('Could not copy here.'); } return; }
  const p = ps[+r.el.querySelector('#mx-ai').value]; toast(`${p.label} is writing…`, 180000);
  try {
    const t = (await desktop.ai.run({ provider: p.id, model: p.models[0] || '', prompt: aiPrompt(what) })).replace(/^```\w*\n?|```\s*$/gm, '').trim(); if (!t) throw new Error('The AI returned nothing.');
    if (X.dirty && !(await confirmDlg('Replace your script?', 'The AI script replaces what you have written.', 'Replace'))) return; $('#mx-src').value = t; X.name = what.slice(0, 40); X.saved = false; dirty(); X.t = 0; await build(); toast('Done. Check the maths before you publish.', 5000); play(true);
  } catch (e) { toast('AI error: ' + (e.message || e), 8000); }
}
async function exportDialog() {
  if (!X.c || !X.c.bits.length) return toast('Write something first.'); play(false);
  const r = await dialog(`<h2>Export</h2><label class="field">What to export <select id="mx-f"><option value="webm">Animated video, transparent background (WebM)</option><option value="mp4">Animated video on the backdrop colour (MP4)</option><option value="png">Picture of everything, transparent (PNG)</option><option value="parts">One picture per part, transparent (ZIP)</option><option value="file">Script file (.cdmath)</option></select></label><p class="hint">${X.w} × ${X.h}, ${scriptLength(X.times).toFixed(1)} seconds.</p>`, [{ label: 'Cancel', value: false }, { label: 'Export', value: true, primary: true }]);
  if (!r.value) return; const f = r.el.querySelector('#mx-f').value, base = X.name.replace(/[^\w -]+/g, '').trim() || 'math', M = { c: X.c, style: X.style, times: X.times }, mk = () => { const c = document.createElement('canvas'); c.width = X.w; c.height = X.h; return c; };
  try {
    if (f === 'file') return toast(await exportFile(base + '.cdmath', JSON.stringify(fileData()), 'application/json'));
    if (f === 'png') { const c = mk(); drawScript(c.getContext('2d'), X.w, X.h, { ...M, times: plan(X.c.bits, 'all').map((t) => ({ ...t, anim: 'none' })) }, 1); return toast(await exportFile(base + '.png', await canvasToBlob(c), 'image/png')); }
    if (f === 'parts') { const files = []; for (let i = 0; i < X.c.bits.length; i++) { const c = mk(); drawScript(c.getContext('2d'), X.w, X.h, { ...M, times: X.times.map((t, k) => ({ ...t, start: k === i ? 0 : 5, end: k === i ? 4 : 6, anim: 'none' })) }, 1); files.push({ name: `${String(i + 1).padStart(2, '0')}.png`, data: await blobToBytes(await canvasToBlob(c)) }); } return toast(await exportFile(base + ' parts.zip', makeZip(files), 'application/zip')); }
    const c = mk(), x = c.getContext('2d'), pb = progressBox('Making your video'); let o;
    try { o = await fastEncode({ targets: [{ w: X.w, h: X.h, fps: 30, bps: 8e6, paint: (g, s) => { g.clearRect(0, 0, X.w, X.h); if (f === 'mp4') { g.fillStyle = X.bg; g.fillRect(0, 0, X.w, X.h); } g.drawImage(s, 0, 0); } }], pref: f, alpha: f === 'webm', duration: scriptLength(X.times), frame: (t) => { x.clearRect(0, 0, X.w, X.h); drawScript(x, X.w, X.h, M, t); return c; }, onProgress: (p) => pb.update(p) }); } finally { pb.close(); }
    if (!o) return toast('This browser can\'t make that video. Use the desktop app, Chrome or Edge, or export pictures.', 7000); if (!o.cancelled) toast(await exportFile(`${base}.${o.ext}`, o.blobs[0], o.type));
  } catch (e) { toast('Export failed: ' + (e.message || e), 7000); }
}
