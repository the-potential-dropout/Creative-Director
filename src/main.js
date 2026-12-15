import './styles.css';
import { Browser } from '@capacitor/browser';
import { $, $$, toast, dialog, esc, md } from './ui.js';
import { isNative, desktop, storageMode, storageLocation, chooseFolder, useBuiltInStorage, reconnectFolder, folderNeedsPermission, canPickWebFolder, APP_DIR } from './storage.js';
import { initAnimator, onAnimShown, animHasUnsaved, usePalette, receiveImage, getAnimationData, getCurrentFrameCanvas, setBackgroundFromCanvas, addTextToFrame, drawOver, inDrawSession, endDrawSession } from './animator.js';
import { initFonts, onFontShown, fontHasUnsaved, getDesignedFont } from './fonts.js';
import { initPixelTab, receivePixelImage, usePixelPalette, getPixelResult } from './pixeltab.js';
import { initPaletteTab, paletteFromCanvas, currentPalette } from './palette.js';
import { initVideoEditor, onVideoShown, addImageClip, addAnimationClip, setTextSwatches, getVideoFrameCanvas, addDesignedTitle, getCaptions, setCaptions, addTitleText, setVideoLook, openVectorDialog, addSvgOverlay, VE } from './videoeditor.js';
import { initVideo2, offerRecovery, videoHasUnsaved, addMath } from './video2.js';
import { initMathTab, onMathShown, mathHasUnsaved } from './mathtab.js';
import { initViewer3D, onModelShown, hasModel, getModelPicture } from './viewer3d.js';
import { initAI, openAI } from './ai.js';
import { initTools } from './tools.js';
import { initPad } from './pad.js';
import TERMS from '../TERMS.md?raw';
import PRIVACY from '../PRIVACY.md?raw';
import ACCESSIBILITY from '../ACCESSIBILITY.md?raw';
import LICENSE from '../LICENSE?raw';
import NOTICES from '../THIRD_PARTY_NOTICES.md?raw';
import DISCLAIMER from '../DISCLAIMER.md?raw';

export const REPO = 'the-potential-dropout/Creative-Director';
const RELEASES = `https://github.com/${REPO}/releases/latest`;
const APK_URL = `https://github.com/${REPO}/releases/latest/download/CreativeDirector.apk`;
const PATREON = 'https://www.patreon.com/cw/ThePotentialDropout';
const TERMS_VERSION = '2026-12-15';
const VERSION = __APP_VERSION__, BUILD = __APP_BUILD__;

if (isNative) document.body.classList.add('native');
if (desktop) document.body.classList.add('desktop');

// Open outside links in the system browser inside the Android app
async function openExternal(url) {
  if (desktop) { window.open(url, '_blank'); return; }
  if (isNative) await Browser.open({ url });
  else window.open(url, '_blank', 'noopener');
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="http"]');
  if (a && isNative) { e.preventDefault(); openExternal(a.href); }
});

// ---------------- tabs
const TABS = ['anim', 'font', 'pixel', 'color', 'video', 'model', 'math'];
export function showTab(t) {
  if (inDrawSession() && t !== 'anim') return toast('You\'re drawing on your video. Press Done or Cancel first.', 4000);
  $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  for (const id of TABS) $('#panel-' + id).hidden = t !== id;
  $$('.props').forEach((p) => p.classList.remove('open'));
  if (t === 'anim') onAnimShown(); else if (t === 'font') onFontShown(); else if (t === 'video') onVideoShown(); else if (t === 'model') onModelShown(); else if (t === 'math') onMathShown();
  try { localStorage.setItem('cd-tab', t); } catch { /* ignore */ }
}
$$('.tabs [role=tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('.tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const tabs = $$('.tabs [role=tab]'), i = tabs.findIndex((b) => b.getAttribute('aria-selected') === 'true');
  const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); showTab(n.dataset.tab);
});

// ---------------- storage (where Save puts things)
const WIN_CMD = `mkdir "%USERPROFILE%\\Documents\\${APP_DIR}\\Animations" "%USERPROFILE%\\Documents\\${APP_DIR}\\Fonts" "%USERPROFILE%\\Documents\\${APP_DIR}\\Palettes" "%USERPROFILE%\\Documents\\${APP_DIR}\\Videos" 2>nul & explorer "%USERPROFILE%\\Documents\\${APP_DIR}"`;
const PS_CMD = `New-Item -ItemType Directory -Force -Path "$HOME\\Documents\\${APP_DIR}\\Animations","$HOME\\Documents\\${APP_DIR}\\Fonts","$HOME\\Documents\\${APP_DIR}\\Palettes","$HOME\\Documents\\${APP_DIR}\\Videos" | Out-Null; explorer "$HOME\\Documents\\${APP_DIR}"`;
const MAC_CMD = `mkdir -p ~/Documents/"${APP_DIR}"/{Animations,Fonts,Palettes,Videos} && open ~/Documents/"${APP_DIR}"`;
async function openStorage() {
  const mode = storageMode(), where = await storageLocation();
  const copyBtn = (id) => `<button class="btn sm" data-copy="${id}">Copy</button>`;
  const web = `
    <p>Right now, <strong>Save</strong> puts your projects in <strong>${esc(where)}</strong>. <strong>Exports</strong> (videos, GIFs, fonts, images) always go to your <strong>Downloads</strong> folder.</p>
    ${canPickWebFolder ? `<div class="storage-box"><strong>1. Create your Creative Director folder</strong> (once). Copy one of these, paste it into a terminal and press Enter:
      <p class="hint">Windows Command Prompt (cmd):</p><code class="cmd" id="c-win">${esc(WIN_CMD)}</code>${copyBtn('c-win')}
      <p class="hint">Windows PowerShell:</p><code class="cmd" id="c-ps">${esc(PS_CMD)}</code>${copyBtn('c-ps')}
      <p class="hint">Mac / Linux terminal:</p><code class="cmd" id="c-mac">${esc(MAC_CMD)}</code>${copyBtn('c-mac')}
      <p class="hint">This makes a <strong>${esc(APP_DIR)}</strong> folder in Documents with Animations, Fonts and Palettes folders inside. You can also make the folder yourself, or use any other folder.</p></div>
    <div class="storage-box"><strong>2. Connect it.</strong> Press <em>Choose folder</em> and select that folder (the picker opens in Documents). The app remembers it. Your browser may ask for permission again on later visits.</div>`
    : `<p class="hint">This browser can't save into a folder on your computer. Use Chrome or Edge on a computer for that. Until then, projects stay in this browser; use "Export project" to keep a file copy.</p>`}`;
  const app = `
    <p><strong>Save</strong> puts your projects in <strong>${esc(where)}</strong>. <strong>Exports</strong> go to your <strong>Downloads</strong> folder.</p>
    <div class="storage-box">Press <em>Choose folder</em> to pick any folder, including one on a <strong>microSD card</strong> (in the picker, open the menu and choose your SD card). The app keeps permission to that folder and saves all your animations, fonts and palettes there.</div>`;
  const btns = [{ label: 'Close', value: null }];
  if (mode === 'web-folder' || mode === 'android-folder') btns.push({ label: isNative ? 'Use app storage' : 'Use browser storage', value: 'builtin' });
  if (mode === 'web-folder' && (await folderNeedsPermission())) btns.push({ label: 'Reconnect folder', value: 'reconnect' });
  if (isNative || canPickWebFolder) btns.push({ label: mode.endsWith('folder') ? 'Change folder' : 'Choose folder', value: 'choose', primary: true });
  if (desktop) {
    const info = await desktop.fs.info();
    const r2 = await dialog(`<h2>Storage</h2><p><strong>Save</strong> puts your projects in:</p><code class="cmd">${esc(info.folder)}</code>
      <p>(Animations, Fonts, Palettes and Looks folders inside.) <strong>Exports</strong> go to:</p><code class="cmd">${esc(info.downloads)}</code>`,
      [{ label: 'Close', value: null }, ...(info.isDefault ? [] : [{ label: 'Use default folder', value: 'reset' }]), { label: 'Open folder', value: 'open' }, { label: 'Change folder', value: 'choose', primary: true }]);
    if (r2.value === 'open') desktop.fs.open();
    if (r2.value === 'choose') { const f = await desktop.fs.choose(); if (f) toast('Saving to ' + f); }
    if (r2.value === 'reset') { const f = await desktop.fs.reset(); toast('Saving to ' + f); }
    return;
  }
  const r = await dialog(`<h2>Storage</h2>${isNative ? app : web}`, btns, {
    onOpen: (b) => b.addEventListener('click', async (e) => {
      const c = e.target.closest('[data-copy]'); if (!c) return;
      const txt = b.querySelector('#' + c.dataset.copy).textContent;
      try { await navigator.clipboard.writeText(txt); toast('Copied. Paste it into your terminal.'); } catch { toast('Select the text and copy it.'); }
    }),
  });
  try {
    if (r.value === 'choose') { const n = await chooseFolder(); if (n) toast(`Saving to "${n}" from now on.`); }
    else if (r.value === 'builtin') { await useBuiltInStorage(); toast(`Saving to ${await storageLocation()} from now on.`); }
    else if (r.value === 'reconnect') toast((await reconnectFolder()) ? 'Folder connected.' : 'Permission was not given.');
  } catch (e) { if (e && e.name !== 'AbortError') toast(e.message || String(e), 7000); }
}
$('#open-storage').addEventListener('click', openStorage);

// ---------------- "Send to…": connect the tools to each other
const SEND = {
  anim: [
    ['video', '🎬 Video editor', 'Add this animation as a clip (then add music and titles)', async () => { await addAnimationClip(); }],
    ['pixel', '👾 Pixel Art', 'Turn this frame into pixel art', async () => receivePixelImage(getCurrentFrameCanvas(), 'Animation frame')],
    ['color', '🎨 Colors', 'Pull a colour palette from this frame', async () => paletteFromCanvas(getCurrentFrameCanvas(), 'Animation frame')],
  ],
  font: [
    ['video', '🎬 Video editor', 'Add a title that uses this font', async () => { await addDesignedTitle(); }],
    ['anim', '✏️ Animation', 'Write text with this font on the current frame', async () => { const f = getDesignedFont(); if (f) await addTextToFrame(f.css, f.label); }],
  ],
  pixel: [
    ['anim', '✏️ Animation', 'Use it as the background or as a new frame', async () => { const c = getPixelResult(); if (c) await receiveImage(c); }],
    ['video', '🎬 Video editor', 'Add it as a picture clip', async () => { const c = getPixelResult(); if (c) addImageClip(c, 'Pixel art'); }],
    ['color', '🎨 Colors', 'Pull a colour palette from it', async () => { const c = getPixelResult(); if (c) paletteFromCanvas(c, 'Pixel art'); }],
  ],
  color: [
    ['anim', '✏️ Animation', 'Use these colours for lines and fills', async () => { const p = currentPalette(); if (p) usePalette(p.colors, p.name); }],
    ['pixel', '👾 Pixel Art', 'Use these colours as the pixel-art palette', async () => { const p = currentPalette(); if (p) usePixelPalette(p.colors, p.name); }],
    ['video', '🎬 Video editor', 'Use these colours for text', async () => { const p = currentPalette(); if (p) setTextSwatches(p.colors); }],
  ],
  model: [
    ['video', '🎬 Video editor', 'Add this view as a see-through picture (use Record for a moving clip)', async () => { const c = await getModelPicture(); await VE.addPicture(c, '3D picture'); }],
    ['pixel', '👾 Pixel Art', 'Turn this view into pixel art', async () => receivePixelImage(await getModelPicture(), '3D model')],
    ['anim', '✏️ Animation', 'Trace over this view', async () => setBackgroundFromCanvas(await getModelPicture())],
  ],
  video: [
    ['pixel', '👾 Pixel Art', 'Turn the current video frame into pixel art', async () => receivePixelImage(getVideoFrameCanvas(), 'Video frame')],
    ['color', '🎨 Colors', 'Pull a colour palette from the current video frame', async () => paletteFromCanvas(getVideoFrameCanvas(), 'Video frame')],
    ['anim', '✏️ Animation', 'Use the current video frame as the animation background (to trace over)', async () => setBackgroundFromCanvas(getVideoFrameCanvas())],
  ],
};
async function sendMenu(from) {
  const items = SEND[from] || [];
  if (from === 'font' && !getDesignedFont()) return toast('Your font is still loading. Try again in a moment.');
  if (from === 'pixel' && !getPixelResult()) return toast('Add an image in Pixel Art first.');
  if (from === 'model' && !hasModel()) return toast('Open a 3D or CAD file first.');
  if (from === 'color' && !currentPalette()) return toast('Make a palette first.');
  const r = await dialog(`<h2>Send to…</h2><div class="send-list">${items.map(([, label, desc], i) =>
    `<button class="btn" data-go="${i}"><strong>${esc(label)}</strong>&nbsp;— ${esc(desc)}</button>`).join('')}</div>`,
    [{ label: 'Cancel', value: null }], { onOpen: (b, finish) => b.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) finish(+g.dataset.go); }) });
  if (r.value == null) return;
  const [tab, label, , fn] = items[r.value];
  showTab(tab);
  try { await fn(); toast(`Sent to ${label.replace(/^\S+\s/, '')}`); } catch (e) { toast('Could not send: ' + (e.message || e), 6000); }
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-send]'); if (b) sendMenu(b.dataset.send); });

// ---------------- legal
const DOCS = [
  { id: 'terms', label: 'Terms of Use', text: TERMS },
  { id: 'privacy', label: 'Privacy', text: PRIVACY },
  { id: 'disclaimer', label: 'Disclaimers', text: DISCLAIMER },
  { id: 'a11y', label: 'Accessibility', text: ACCESSIBILITY },
  { id: 'license', label: 'License', text: '```\n' + LICENSE + '\n```' },
  { id: 'notices', label: 'Third-party notices', text: NOTICES },
];
async function openLegal(which = 'terms') {
  const about = `<p class="hint">Creative Director ${esc(VERSION)}${BUILD ? ' (build ' + BUILD + ')' : ''} · © ${new Date().getFullYear()} The Potential Dropout ·
    Free for noncommercial use. Commercial licenses: <a href="mailto:thepotentialdropout@gmail.com">thepotentialdropout@gmail.com</a> ·
    <a href="https://github.com/${REPO}" target="_blank" rel="noopener noreferrer">Source on GitHub</a></p>`;
  await dialog(`<h2>Legal &amp; about</h2>${about}<div class="legal-tabs">${DOCS.map((d) =>
    `<button class="btn sm" data-doc="${d.id}" aria-pressed="${d.id === which}">${esc(d.label)}</button>`).join('')}</div>
    <div class="md" id="legal-body" tabindex="0"></div>`, [{ label: 'Close', value: true, primary: true }], {
    onOpen: (b) => {
      const show = (id) => {
        b.querySelector('#legal-body').innerHTML = md(DOCS.find((d) => d.id === id).text);
        b.querySelectorAll('[data-doc]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.doc === id)));
      };
      b.querySelector('.legal-tabs').addEventListener('click', (e) => { const x = e.target.closest('[data-doc]'); if (x) show(x.dataset.doc); });
      show(which);
    },
  });
}
$('#open-legal').addEventListener('click', () => openLegal());

async function firstRun() {
  let ok = null;
  try { ok = localStorage.getItem('cd-terms'); } catch { /* ignore */ }
  if (ok === TERMS_VERSION) return;
  const r = await dialog(`<h2>Welcome to Creative Director</h2>
    <p>Draw frame-by-frame animations, design your own fonts, make pixel art and colour palettes, film 3D models, animate maths, and edit videos${isNative ? ', saved right on this device' : ''}.</p>
    <p>Creative Director is <strong>free for personal and other noncommercial use</strong>. Commercial use needs a license from The Potential Dropout.</p>
    <p>Before you start, please read and accept the <a href="#" data-l="terms">Terms of Use</a>, <a href="#" data-l="privacy">Privacy notice</a> and
    <a href="#" data-l="disclaimer">Disclaimers</a>. In short: the app is provided as-is with no warranty, you're responsible for what you create and for keeping backups,
    and we don't collect your drawings or fonts.</p>
    <label class="row"><input type="checkbox" id="fr-agree"> I'm at least 13 years old (or have a parent's or guardian's permission), and I agree to the Terms of Use and Privacy notice.</label>`,
    [{ label: 'Agree and continue', value: true, primary: true }], {
      dismissable: false,
      onOpen: (b) => {
        const btn = b.querySelector('.dlg-actions .primary'); btn.disabled = true;
        b.querySelector('#fr-agree').addEventListener('change', (e) => (btn.disabled = !e.target.checked));
        b.addEventListener('click', (e) => { const l = e.target.closest('[data-l]'); if (l) { e.preventDefault(); sessionStorage.setItem('cd-legal-return', l.dataset.l); btn.disabled = true; $('#dlg').close(); } });
      },
    });
  const back = sessionStorage.getItem('cd-legal-return');
  if (r.value !== true || back) {
    sessionStorage.removeItem('cd-legal-return');
    if (back) await openLegal(back);
    return firstRun();
  }
  try { localStorage.setItem('cd-terms', TERMS_VERSION); } catch { /* ignore */ }
}

// ---------------- Android download (website) / update check (app)
$('#get-apk').addEventListener('click', async (e) => {
  e.preventDefault();
  const r = await dialog(`<h2>Get the Android app</h2>
    <p>The Android app works on <strong>phones and tablets</strong> (including Samsung Galaxy devices with S Pen) and saves your animations and fonts as files on your device.</p>
    <ol><li>Tap <strong>Download APK</strong>.</li>
    <li>Open the downloaded <code>CreativeDirector.apk</code>. If Android asks, allow your browser or Files app to <em>install unknown apps</em>.</li>
    <li>Tap <strong>Install</strong>. Later, use <strong>Check for updates</strong> inside the app.</li></ol>
    <p class="hint">Needs Android 8.0 or newer. The APK is built automatically from the public source code on GitHub, and you install it at your own risk (see Terms). Only download it from this site or the official GitHub releases page.</p>`,
    [{ label: 'Release page', value: 'page' }, { label: 'Cancel', value: null }, { label: 'Download APK', value: 'apk', primary: true }]);
  if (r.value === 'apk') location.href = APK_URL;
  if (r.value === 'page') openExternal(RELEASES);
});

$('#check-updates').addEventListener('click', async () => {
  let latest = null;
  try {
    toast('Checking GitHub for updates…');
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.ok) latest = await res.json();
  } catch { /* offline */ }
  const m = latest && /build-(\d+)/.exec(latest.tag_name || '');
  const newer = m && +m[1] > BUILD;
  const msg = !latest ? "Couldn't reach GitHub. You can still open the releases page."
    : newer ? `A newer version is available: <strong>${esc(latest.name || latest.tag_name)}</strong>. You have build ${BUILD}.`
      : `You have the latest version (build ${BUILD}).`;
  const r = await dialog(`<h2>Updates</h2><p>${msg}</p><p class="hint">Updates install over the current app and keep your saved projects. Download <code>CreativeDirector.apk</code> from the releases page and open it.</p>`,
    [{ label: 'Close', value: null }, { label: 'Open GitHub releases', value: true, primary: true }]);
  if (r.value) openExternal(RELEASES);
});

$('#donate').addEventListener('click', (e) => { if (isNative) { e.preventDefault(); openExternal(PATREON); } });

window.addEventListener('beforeunload', (e) => { if (!isNative && (animHasUnsaved() || fontHasUnsaved() || videoHasUnsaved() || mathHasUnsaved())) { e.preventDefault(); e.returnValue = ''; } });

// ---------------- start
initAnimator();
initFonts();
initPixelTab(async (canvas) => { showTab('anim'); if (await receiveImage(canvas)) toast('Added to your animation.'); });
initPaletteTab((colors, name) => { usePalette(colors, name); setTextSwatches(colors); showTab('anim'); toast(`Using "${name}" in the animation.`); });
initVideoEditor({ getAnimation: getAnimationData, getFont: getDesignedFont });
VE.addSvg = (t) => addSvgOverlay(t);
initViewer3D({ toVideo: async (file) => { showTab('video'); await VE.addMedia([file], true); toast('3D clip added as an overlay.'); } });
initMathTab({ fontOptions: () => VE.fontOptions(), toVideo: async (m) => { showTab('video'); try { await addMath(m); toast('Maths added as an overlay at the playhead.'); } catch (e) { toast(e.message, 6000); } } });
initVideo2({ designedFont: getDesignedFont, palette: usePalette, showMath: () => showTab('math'), draw: async (o) => { showTab('anim'); try { return await drawOver(o); } finally { showTab('video'); } } });
$('#a-session-done').addEventListener('click', () => endDrawSession(true)); $('#a-session-cancel').addEventListener('click', () => endDrawSession(false));
initTools({ showTab });
initPad();
initAI({ showTab, getCaptions, setCaptions, usePalette: (c, n) => { usePalette(c, n); setTextSwatches(c); }, addTitle: (t) => { showTab('video'); addTitleText(t); }, setVideoLook: (id) => { showTab('video'); return setVideoLook(id); }, vector: () => { showTab('video'); return openVectorDialog(); } });
$('#open-ai').addEventListener('click', openAI);
$('#get-desktop').addEventListener('click', async (e) => {
  e.preventDefault();
  const base = `https://github.com/${REPO}/releases/latest/download/`;
  const r = await dialog(`<h2>Get the desktop app</h2>
    <p>The desktop app saves straight into <strong>Documents\\Creative Director</strong>, puts exports in <strong>Downloads\\Creative Director</strong>, works offline, keeps video projects on any drive, uses a fast native engine, and can be run by AI (Claude, Codex, Gemini and local models). Your Android phone or tablet can be its drawing pad.</p>
    <div class="send-list">
      <a class="btn" href="${base}CreativeDirector-Windows-Setup.exe">⬇ Windows (installer)</a>
      <a class="btn" href="${base}CreativeDirector-Mac-arm64.dmg">⬇ Mac (Apple silicon)</a>
      <a class="btn" href="${base}CreativeDirector-Mac-x64.dmg">⬇ Mac (Intel)</a>
      <a class="btn" href="${base}CreativeDirector-Linux.AppImage">⬇ Linux (AppImage)</a>
    </div>
    <p class="hint">The installers aren't code-signed yet. Windows may show "Windows protected your PC" (choose More info → Run anyway). On a Mac, right-click the app and choose Open the first time. Only download from this site or the official GitHub releases page.</p>`,
    [{ label: 'Release page', value: 'page' }, { label: 'Close', value: null, primary: true }]);
  if (r.value === 'page') openExternal(RELEASES);
});
let start = 'anim';
try { start = localStorage.getItem('cd-tab') || 'anim'; } catch { /* ignore */ }
showTab(TABS.includes(start) ? start : 'anim');
firstRun().then(async () => {
  if (await folderNeedsPermission()) toast('Tap Storage, then Reconnect folder, to keep saving into your Creative Director folder.', 8000);
  offerRecovery().catch((e) => console.warn(e));
});
// Development builds only: the automatic tests use the same module copies as the page.
if (import.meta.env.DEV) Promise.all(['fonts', 'animator', 'videoeditor', 'video2', 'encode', 'storage', 'importer', 'audio', 'viewer3d', 'mathscript', 'takes', 'pad', 'tools'].map((n) => import(`./${n}.js`).then((m) => [n, m]))).then((l) => (window.__cd = Object.fromEntries(l)));
// The website can be installed and works offline. The apps don't need this: they carry their own files.
if (import.meta.env.PROD && !isNative && !desktop && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Offline mode:', e)); let ask = null; const b = $('#install-web');
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; b.hidden = false; }); b.addEventListener('click', async () => { if (!ask) return; ask.prompt(); await ask.userChoice; ask = null; b.hidden = true; }); const keep = () => navigator.serviceWorker.ready.then((r) => r.active?.postMessage('keep-everything')); window.addEventListener('appinstalled', () => { b.hidden = true; keep(); }); if (matchMedia('(display-mode: standalone)').matches) keep();
}
