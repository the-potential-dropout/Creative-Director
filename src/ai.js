// AI Assistant (desktop app only): talks to local models (Ollama, LM Studio) or the Claude Code, Codex and Gemini
// command-line tools on this computer, through the desktop bridge. Results are suggestions you review before using.
import { $, toast, dialog, esc } from './ui.js';
import { desktop } from './storage.js';
import { LOOKS } from './grade.js';
import { openAgent, connectPage } from './aiwork.js';

let hooks = {};
export function initAI(h) { hooks = h; }

const ACTIONS = [
  { id: 'vector', label: '✨ Design a vector graphic overlay for my video', direct: true },
  { id: 'titles', label: 'Title & hook ideas for my video', input: 'What is the video about?', build: (x) => `Write 6 short, punchy video titles or opening hooks for a video about: ${x}. Return one per line, no numbering, no quotes.` },
  { id: 'fixcaps', label: 'Fix spelling & punctuation in my captions', build: (_x, caps) => `Fix spelling, capitalization and punctuation in these video captions. Keep the meaning and keep exactly ${caps.length} items in the same order. Return ONLY a JSON array of strings.\n${JSON.stringify(caps.map((c) => c.text))}` },
  { id: 'translate', label: 'Translate my captions', input: 'Translate to which language?', build: (x, caps) => `Translate these video captions into ${x}. Keep exactly ${caps.length} items in the same order, natural and short. Return ONLY a JSON array of strings.\n${JSON.stringify(caps.map((c) => c.text))}` },
  { id: 'palette', label: 'Colour palette from a mood', input: 'Describe the mood (e.g. "rainy neon Tokyo night")', build: (x) => `Create a 6-colour palette for this mood: ${x}. Return ONLY a JSON array of hex colour strings like ["#112233", ...].` },
  { id: 'look', label: 'Pick a cinematic look for my scene', input: 'Describe the scene and feeling', build: (x) => `Choose the single best colour grade for this scene: "${x}". Options (id: description):\n${Object.values(LOOKS).map((l) => `${l.id}: ${l.label} - ${l.desc}`).join('\n')}\nReturn ONLY the id.` },
  { id: 'script', label: 'Write a short script or storyboard', input: 'Topic, length and style', build: (x) => `Write a short video script with shot-by-shot storyboard notes (shot, visuals, on-screen text, voice-over) for: ${x}. Keep it concise.` },
  { id: 'free', label: 'Ask anything', input: 'Your question', build: (x) => x },
];
const jsonArray = (t) => { const m = /\[[\s\S]*\]/.exec(t); if (!m) throw new Error('The AI did not return a list.'); return JSON.parse(m[0]); };

export async function openAI() {
  const m = await dialog(`<h2>🤖 AI</h2><div class="send-list"><button class="btn" data-go="do"><strong>✨ Do it for me</strong>&nbsp;— an AI builds the whole video with this app's tools</button><button class="btn" data-go="ask"><strong>Quick help</strong>&nbsp;— titles, captions, palettes, looks, graphics</button><button class="btn" data-go="link"><strong>🔌 Connect AI apps</strong>&nbsp;— let Claude, Codex, Gemini and others control Creative Director</button></div>`, [{ label: 'Close', value: null }], { onOpen: (b, done) => b.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) done(g.dataset.go); }) });
  if (m.value === 'do') { if (desktop) { hooks.showTab('video'); return openAgent(); } return connectPage(); } if (m.value === 'link') return connectPage(); if (m.value === 'ask') return quickAI();
}
async function quickAI() {
  if (!desktop) return dialog(`<h2>AI Assistant</h2><p>The AI Assistant is part of the <strong>desktop app</strong>, which can connect to AI models running on your computer (Ollama, LM Studio) or to the Claude Code, Codex and Gemini command-line tools you have installed.</p>`);
  toast('Looking for AI on this computer…');
  let providers = [];
  try { providers = await desktop.ai.detect(); } catch { /* none */ }
  if (!providers.length) return dialog(`<h2>AI Assistant</h2><p>No AI was found on this computer. Install and start one of these, then try again:</p>
    <ul><li><strong>Ollama</strong> (free, runs models locally): ollama.com, then for example <code>ollama pull llama3.2</code></li><li><strong>LM Studio</strong> (free, local): start its local server</li>
    <li><strong>Claude Code</strong>, <strong>Codex CLI</strong> or <strong>Gemini CLI</strong>: install and sign in with their own instructions</li></ul>
    <p class="hint">Local models keep everything on your computer. The command-line tools send your prompt to their companies' services under their own terms.</p>`);
  const r = await dialog(`<h2>🤖 AI Assistant</h2>
    <div class="grid2"><label class="field">AI <select id="ai-p">${providers.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('')}</select></label>
    <label class="field">Model <select id="ai-m"></select></label></div>
    <label class="field">Task <select id="ai-a">${ACTIONS.map((a) => `<option value="${a.id}">${esc(a.label)}</option>`).join('')}</select></label>
    <label class="field" id="ai-in-l"><span id="ai-in-t"></span><textarea id="ai-in" rows="3"></textarea></label>
    <p class="hint">AI output can be wrong. Review it before you use or publish it. ${providers.some((p) => !['ollama', 'lmstudio'].includes(p.id)) ? 'Claude Code, Codex and Gemini send your prompt to their online services.' : ''}</p>`,
    [{ label: 'Cancel', value: null }, { label: 'Run', value: 'run', primary: true }], {
      onOpen: (b) => {
        const syncM = () => { const p = providers[+b.querySelector('#ai-p').value]; const m = b.querySelector('#ai-m'); m.innerHTML = p.models.length ? p.models.map((x) => `<option>${esc(x)}</option>`).join('') : '<option value="">Default</option>'; m.disabled = !p.models.length; };
        const syncA = () => { const a = ACTIONS.find((x) => x.id === b.querySelector('#ai-a').value); b.querySelector('#ai-in-l').hidden = !a.input; b.querySelector('#ai-in-t').textContent = a.input || ''; };
        b.querySelector('#ai-p').addEventListener('change', syncM); b.querySelector('#ai-a').addEventListener('change', syncA); syncM(); syncA();
      },
    });
  if (r.value !== 'run') return;
  if (r.el.querySelector('#ai-a').value === 'vector') return hooks.vector();
  const p = providers[+r.el.querySelector('#ai-p').value], model = r.el.querySelector('#ai-m').value, a = ACTIONS.find((x) => x.id === r.el.querySelector('#ai-a').value), input = r.el.querySelector('#ai-in').value.trim();
  if (a.input && !input) return toast('Type something for the AI first.');
  const caps = hooks.getCaptions ? hooks.getCaptions() : [];
  if ((a.id === 'fixcaps' || a.id === 'translate') && !caps.length) return toast('Make captions in the Video tab first.');
  toast(`Asking ${p.label}…`, 120000);
  let out;
  try { out = await desktop.ai.run({ provider: p.id, model, prompt: a.build(input, caps) }); }
  catch (e) { return toast('AI error: ' + (e.message || e), 8000); }
  toast('Done', 1500);
  try {
    if (a.id === 'fixcaps' || a.id === 'translate') {
      const arr = jsonArray(out); if (arr.length !== caps.length) throw new Error('The AI returned a different number of captions.');
      const ok = await dialog(`<h2>Review captions</h2><div class="cap-list">${arr.map((t, i) => `<p><small class="hint">${esc(caps[i].text)}</small><br>${esc(String(t))}</p>`).join('')}</div>`, [{ label: 'Discard', value: false }, { label: 'Use these', value: true, primary: true }]);
      if (ok.value) hooks.setCaptions(caps.map((c, i) => { const ws = String(arr[i]).trim().split(/\s+/), d = (c.end - c.start) / ws.length; return { ...c, text: ws.join(' '), words: ws.map((w, k) => ({ w, s: c.start + k * d, e: c.start + (k + 1) * d })) }; }));
      return;
    }
    if (a.id === 'palette') { const cols = jsonArray(out).filter((c) => /^#[0-9a-f]{6}$/i.test(c)); if (!cols.length) throw new Error('No colours returned.'); hooks.usePalette(cols, input.slice(0, 40)); return toast('Palette added to your animation colours.'); }
    if (a.id === 'look') { const id = (/[a-z0-9-]+/.exec(out.trim().toLowerCase()) || [])[0]; if (hooks.setVideoLook(id)) return toast(`Applied "${LOOKS[id].label}" to the video.`); throw new Error('The AI suggested an unknown look: ' + out.slice(0, 60)); }
    if (a.id === 'titles') {
      const lines = out.split('\n').map((l) => l.replace(/^[-*\d.\s"]+|"$/g, '').trim()).filter(Boolean).slice(0, 8);
      const pick = await dialog(`<h2>Pick a title</h2><div class="send-list">${lines.map((l, i) => `<button class="btn" data-go="${i}">${esc(l)}</button>`).join('')}</div>`, [{ label: 'Close', value: null }],
        { onOpen: (b, finish) => b.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) finish(+g.dataset.go); }) });
      if (pick.value != null) { hooks.addTitle(lines[pick.value]); toast('Title added in the Video tab.'); }
      return;
    }
    await dialog(`<h2>AI answer</h2><pre class="ai-out">${esc(out)}</pre>`, [{ label: 'Copy', value: 'copy' }, { label: 'Close', value: null, primary: true }]).then(async (x) => { if (x.value === 'copy') { try { await navigator.clipboard.writeText(out); toast('Copied'); } catch { /* ignore */ } } });
  } catch (e) { toast(e.message || String(e), 8000); }
}
