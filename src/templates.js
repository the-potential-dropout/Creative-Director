// Ready-made starting points for the Video tab. Placeholder clips are swapped with "Replace media".
// Text sizes are a fraction of the shorter side; times are in seconds.
const t = (text, start, end, o = {}) => ({ text, start, end, x: 0.5, y: 0.5, size: 0.1, anim: 'pop', color: '#ffffff', ...o });
const c = (label, dur, bg, trans = 'cut') => ({ label, dur, bg, trans });
const A = ['#ff7a59', '#b5305f'], B = ['#1d3557', '#2a9d8f'], D = ['#16131f', '#3a2f6b'], E = ['#0f2027', '#2c5364'], G = ['#f2b84b', '#e76f51'];

export const TEMPLATES = [
  { id: 'talk', label: 'Talking video (Short / Reel / TikTok)', desc: 'Hook title, you talking, then a follow prompt. Set up for big social captions.', platform: 'shorts', cap: 'social',
    clips: [c('You talking', 12, D)], texts: [t('Your hook in\n5 words or less', 0, 2.5, { y: 0.24, size: 0.12 }), t('Follow for more', 9.5, 12, { y: 0.24, size: 0.09, box: true, boxColor: '#ff7a59', anim: 'slide' })] },
  { id: 'list', label: 'Top 3 list (vertical)', desc: 'Title card, three numbered points with pushes, and a call to action.', platform: 'reels', cap: 'highlighter',
    clips: [c('Title background', 2.5, A), c('Point 1', 4, B, 'pushleft'), c('Point 2', 4, D, 'pushleft'), c('Point 3', 4, E, 'pushleft'), c('Ending', 2.5, A, 'zoomin')],
    texts: [t('3 THINGS\nI WISH I KNEW', 0, 2.5, { y: 0.42, size: 0.14 }), ...['1. First point', '2. Second point', '3. Third point'].map((x, i) => t(x, 2.8 + i * 4, 6.3 + i * 4, { y: 0.22, size: 0.1, anim: 'slide' })), t('Save this for later', 14.8, 17, { y: 0.45, size: 0.1 })] },
  { id: 'ytintro', label: 'YouTube intro (5 seconds)', desc: 'A quick channel sting with your name and tagline.', platform: 'yt', look: 'teal-orange',
    clips: [c('Clip 1', 1.2, B), c('Clip 2', 1.2, A, 'glitch'), c('Logo background', 2.6, D, 'fadewhite')], texts: [t('CHANNEL NAME', 2.5, 5, { y: 0.46, size: 0.2 }), t('what your channel is about', 3, 5, { y: 0.63, size: 0.06, anim: 'fade' })] },
  { id: 'ytend', label: 'YouTube end screen (20 seconds)', desc: 'Space for two video cards and a subscribe button, matching YouTube\'s end screen.', platform: 'yt',
    clips: [c('End screen background', 20, D)], texts: [t('Thanks for watching', 0, 20, { y: 0.14, size: 0.1, anim: 'fade' }), t('Watch next', 0.5, 20, { x: 0.27, y: 0.82, size: 0.05, anim: 'fade' }), t('Best for you', 0.5, 20, { x: 0.73, y: 0.82, size: 0.05, anim: 'fade' })] },
  { id: 'product', label: 'Product promo (square)', desc: 'Three product shots, features and a price tag.', platform: 'igsq', look: 'natural',
    clips: [c('Product shot', 3, G), c('Close-up', 3, A, 'zoomin'), c('In use', 3, B, 'slideleft'), c('Offer background', 3, G, 'iris')],
    texts: [t('Meet the\nnew one', 0, 3, { y: 0.2, size: 0.12 }), t('Feature one', 3.4, 6, { y: 0.86, size: 0.075, anim: 'slide', box: true }), t('Feature two', 6.4, 9, { y: 0.86, size: 0.075, anim: 'slide', box: true }), t('Get yours\ntoday', 9.4, 12, { size: 0.16 })] },
  { id: 'tutorial', label: 'Tutorial with steps', desc: 'Intro, three labelled steps and a recap.', platform: 'yt', cap: 'classic',
    clips: [c('Intro', 5, E), c('Step 1', 8, B, 'crossfade'), c('Step 2', 8, D, 'crossfade'), c('Step 3', 8, E, 'crossfade'), c('Result', 5, G, 'crossfade')],
    texts: [t('How to do the thing', 0.5, 4.5, { size: 0.14 }), ...[1, 2, 3].map((n, i) => t(`Step ${n}`, 5.6 + i * 8, 9.5 + i * 8, { x: 0.16, y: 0.13, size: 0.08, box: true, boxColor: '#b5305f', anim: 'slide' })), t('That\'s it!', 29.6, 33.5, { size: 0.15 })] },
  { id: 'interview', label: 'Interview with name tags', desc: 'Two speakers, lower-third names and soft cuts.', platform: 'yt', look: 'print-film', cap: 'classic',
    clips: [c('Speaker 1', 8, D), c('Speaker 2', 8, E), c('Speaker 1', 8, D)], texts: [t('First Guest\nWhat they do', 1, 5, { x: 0.08, y: 0.8, size: 0.06, align: 'left', box: true, anim: 'slide' }), t('Second Guest\nWhat they do', 9, 13, { x: 0.08, y: 0.8, size: 0.06, align: 'left', box: true, anim: 'slide' })] },
  { id: 'beforeafter', label: 'Before / after (vertical)', desc: 'Two clips with a wipe between them.', platform: 'tiktok',
    clips: [c('Before', 3.5, E), c('After', 4.5, G, 'wipeleft')], texts: [t('BEFORE', 0, 3.4, { y: 0.16, size: 0.13, anim: 'fade' }), t('AFTER', 3.9, 8, { y: 0.16, size: 0.13 })] },
  { id: 'quote', label: 'Quote card', desc: 'One line, typed out, over a slow-moving background.', platform: 'igfeed', look: 'soft-film',
    clips: [c('Background', 7, D)], zoom: true, texts: [t('“Put your\nquote here.”', 0.4, 7, { y: 0.45, size: 0.11, anim: 'type' }), t('who said it', 3.5, 7, { y: 0.68, size: 0.05, anim: 'fade' })] },
  { id: 'podcast', label: 'Podcast clip (vertical)', desc: 'Cover art and episode title, ready for karaoke captions.', platform: 'shorts', cap: 'karaoke',
    clips: [c('Podcast video or cover', 20, ['#231942', '#5e548e'])], texts: [t('Podcast name', 0, 20, { y: 0.14, size: 0.075, anim: 'fade' }), t('Episode title goes here', 0, 20, { y: 0.2, size: 0.05, anim: 'fade' })] },
];

export function placeholderCanvas(w, h, [a, b]) {
  const k = 960 / Math.max(w, h), cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  const x = cv.getContext('2d'), g = x.createLinearGradient(0, 0, cv.width, cv.height); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, cv.width, cv.height); return cv;
}
