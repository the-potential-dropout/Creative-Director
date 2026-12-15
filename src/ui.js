// Small UI helpers: toast, dialogs, escaping.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
export function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/**
 * Show a modal dialog. `html` is the body; buttons: [{label, value, primary}].
 * Resolves with the clicked button's value (or null if dismissed) and the dialog element (for reading inputs).
 */
export function dialog(html, buttons = [{ label: 'OK', value: true, primary: true }], { dismissable = true, onOpen } = {}) {
  const d = $('#dlg');
  // a fresh element each time, so handlers from earlier dialogs can't fire again
  const body = $('#dlg-body').cloneNode(false); $('#dlg-body').replaceWith(body);
  body.innerHTML = html + `<div class="dlg-actions">${buttons.map((b, i) =>
    `<button class="btn ${b.primary ? 'primary' : ''}" data-i="${i}" type="button">${esc(b.label)}</button>`).join('')}</div>`;
  return new Promise((res) => {
    const finish = (v) => {
      d.removeEventListener('cancel', onCancel);
      const result = { value: v, el: body };
      d.close();
      res(result);
    };
    const onCancel = (e) => { if (!dismissable) { e.preventDefault(); return; } finish(null); };
    d.addEventListener('cancel', onCancel);
    body.querySelectorAll('.dlg-actions button').forEach((b) => b.addEventListener('click', () => finish(buttons[+b.dataset.i].value)));
    d.showModal();
    onOpen && onOpen(body, finish);
    const first = body.querySelector('input, select, .dlg-actions .primary');
    first && first.focus();
  });
}

export async function confirmDlg(title, text, okLabel = 'OK') {
  const r = await dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p>`,
    [{ label: 'Cancel', value: false }, { label: okLabel, value: true, primary: true }]);
  return r.value === true;
}

export async function promptDlg(title, label, value = '') {
  const r = await dialog(`<h2>${esc(title)}</h2><label class="field">${esc(label)}<input type="text" id="pd-in" value="${esc(value)}" maxlength="80"></label>`,
    [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }],
    { onOpen: (b, finish) => b.querySelector('#pd-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); b.querySelector('.dlg-actions .primary').click(); } }) });
  if (r.value !== true) return null;
  const v = r.el.querySelector('#pd-in').value.trim();
  return v || null;
}

export const timeAgo = (t) => {
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return new Date(t).toLocaleDateString();
};

/** Tiny Markdown renderer for the bundled legal documents (trusted, local text only). */
export function md(src) {
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => /^https?:|^mailto:/.test(u)
      ? `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>` : `<span>${t}</span>`)
    .replace(/&lt;(https?:\/\/[^&]+)&gt;/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
  const lines = src.replace(/\r/g, '').split('\n');
  let out = '', i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) { let code = ''; i++; while (i < lines.length && !/^```/.test(lines[i])) code += esc(lines[i++]) + '\n'; i++; out += `<pre><code>${code}</code></pre>`; continue; }
    const h = l.match(/^(#{1,4})\s+(.*)/);
    if (h) { out += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`; i++; continue; }
    if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      out += '<table><thead><tr>' + cells(rows[0]).map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.slice(2).map((r) => '<tr>' + cells(r).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }
    if (/^\s*[-*]\s+/.test(l)) {
      out += '<ul>'; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) out += `<li>${inline(lines[i++].replace(/^\s*[-*]\s+/, ''))}</li>`; out += '</ul>'; continue;
    }
    if (/^\s*\d+\.\s+/.test(l)) {
      out += '<ol>'; while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) out += `<li>${inline(lines[i++].replace(/^\s*\d+\.\s+/, ''))}</li>`; out += '</ol>'; continue;
    }
    if (/^>\s?/.test(l)) { let q = ''; while (i < lines.length && /^>\s?/.test(lines[i])) q += lines[i++].replace(/^>\s?/, '') + ' '; out += `<blockquote>${inline(q)}</blockquote>`; continue; }
    if (!l.trim()) { i++; continue; }
    let p = '';
    while (i < lines.length && lines[i].trim() && !/^(#|\||```|\s*[-*]\s|\s*\d+\.\s|>)/.test(lines[i])) p += lines[i++] + ' ';
    out += `<p>${inline(p.trim())}</p>`;
  }
  return out;
}
