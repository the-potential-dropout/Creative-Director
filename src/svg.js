// Vector graphics for video overlays: a safe SVG sanitizer, SVG → crisp image, and the prompt we give AI.

const ALLOWED = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath',
  'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern', 'filter', 'fegaussianblur', 'feoffset', 'femerge', 'femergenode',
  'feflood', 'fecomposite', 'fecolormatrix', 'feblend', 'fedropshadow', 'use', 'symbol', 'title', 'desc', 'style']);

/** Remove anything that could run code or load outside content. Returns a safe SVG string. */
export function sanitizeSvg(text) {
  const m = /<svg[\s\S]*<\/svg>/i.exec(String(text || ''));
  if (!m) throw new Error('No <svg> found. Paste the whole SVG code, starting with <svg and ending with </svg>.');
  const doc = new DOMParser().parseFromString(m[0], 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('That SVG code has errors.');
  const walk = (el) => {
    for (const child of [...el.children]) {
      if (!ALLOWED.has(child.nodeName.toLowerCase())) { child.remove(); continue; }
      for (const a of [...child.attributes]) {
        const n = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
        if (n.startsWith('on')) child.removeAttribute(a.name);
        else if ((n === 'href' || n === 'xlink:href') && !v.startsWith('#')) child.removeAttribute(a.name);
        else if (/url\(\s*['"]?(?!#)/i.test(v) || v.includes('javascript:')) child.removeAttribute(a.name);
      }
      if (child.nodeName.toLowerCase() === 'style') child.textContent = child.textContent.replace(/@import[^;]+;?/gi, '').replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
      walk(child);
    }
  };
  for (const a of [...root.attributes]) if (a.name.toLowerCase().startsWith('on')) root.removeAttribute(a.name);
  walk(root);
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  if (!root.getAttribute('viewBox')) {
    const w = parseFloat(root.getAttribute('width')) || 1000, h = parseFloat(root.getAttribute('height')) || 1000;
    root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  return new XMLSerializer().serializeToString(root);
}

/** Render a (sanitized) SVG to a canvas, longest side `max` pixels. */
export async function svgToCanvas(svg, max = 2048) {
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg);
  const vw = vb ? parseFloat(vb[1]) : 1000, vh = vb ? parseFloat(vb[2]) : 1000;
  const s = max / Math.max(vw, vh), w = Math.max(1, Math.round(vw * s)), h = Math.max(1, Math.round(vh * s));
  const sized = svg.replace(/<svg\b([^>]*)>/i, (all, attrs) => `<svg${attrs.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '')} width="${w}" height="${h}">`);
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not draw that SVG.')); i.src = url; });
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

export const SVG_IDEAS = ['Lower-third name tag: "Alex Rivera, Founder", bold, modern, orange accent', 'Animated-style "Subscribe" button with a bell icon', 'Hand-drawn arrow pointing down-right', 'Neon "NEW" badge', 'Comic speech bubble saying "Wait for it…"', 'Cinematic frame corners (viewfinder) with REC dot', 'Sale sticker "-50%" in a starburst', 'Minimal location pin with "Tokyo, Japan"', 'Progress bar for a step-by-step tutorial: Step 2 of 5', 'Sparkles and stars cluster for a magical moment'];

export function svgPrompt(description, w = 1920, h = 1080, palette = []) {
  return `Design a vector graphic to use as a transparent overlay on top of a ${w}x${h} video.
Graphic: ${description}
${palette.length ? `Prefer these colours: ${palette.join(', ')}.` : ''}
Rules:
- Output ONLY one complete SVG document, starting with <svg and ending with </svg>. No explanation, no markdown fences.
- Use a viewBox that fits the graphic tightly. Transparent background (no full-size background rectangle).
- Use only shapes, paths, gradients, filters and text. No <image>, no <script>, no external links or fonts.
- Use bold, clean, modern design that reads well on video. Give text a contrasting outline or shadow so it stays readable on any footage.
- For fonts use font-family="Arial, Helvetica, sans-serif" (or Impact for very bold titles).`;
}
