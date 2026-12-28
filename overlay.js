// Text, stickers, pen strokes and frames, drawn over the photo. Positions are 0..1 of the
// picture and sizes are fractions of its width, so the screen and the saved file match.

const fontOf = (o, px) => o.type === 'sticker' ? `${px}px "Apple Color Emoji","Noto Color Emoji",sans-serif` : `${o.font === 'Be Vietnam Pro' ? 700 : o.font === 'Lobster' ? 400 : 600} ${px}px "${o.font}",sans-serif`;

function measure(g, o, w) {
  const px = o.size * w, lines = o.text.split('\n');
  g.font = fontOf(o, px);
  return { px, lines, w: Math.max(...lines.map(l => g.measureText(l).width), px * 0.5) + px * 0.5, h: lines.length * px * 1.25 + px * 0.2 };
}

/** The selection box's corners in pixels: top left, top right, bottom right, bottom left. */
export function corners(g, o, w, h) {
  const m = measure(g, o, w), c = Math.cos(o.rot), s = Math.sin(o.rot);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = a * m.w / 2, y = b * m.h / 2; return [o.x * w + x * c - y * s, o.y * h + x * s + y * c]; });
}
export function hit(g, o, w, h, x, y) {
  if (o.type === 'stroke') return false;
  const m = measure(g, o, w), dx = x - o.x * w, dy = y - o.y * h, c = Math.cos(-o.rot), s = Math.sin(-o.rot);
  return Math.abs(dx * c - dy * s) < m.w / 2 + 6 && Math.abs(dx * s + dy * c) < m.h / 2 + 6;
}

export function drawObjects(g, w, h, objects, frame) {
  g.save();
  g.lineCap = g.lineJoin = 'round';
  for (const o of objects) {
    if (o.type === 'stroke') {
      g.strokeStyle = o.color; g.lineWidth = o.width * w; g.beginPath();
      o.pts.forEach(([x, y], i) => {
        if (!i) return g.moveTo(x * w, y * h);
        const [a, b] = o.pts[i - 1]; g.quadraticCurveTo(a * w, b * h, (a + x) / 2 * w, (b + y) / 2 * h);
      });
      const [x, y] = o.pts.at(-1); g.lineTo(x * w + 0.01, y * h); g.stroke();
      continue;
    }
    const m = measure(g, o, w);
    g.save(); g.translate(o.x * w, o.y * h); g.rotate(o.rot);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (o.plate) { g.fillStyle = o.color; g.beginPath(); g.roundRect(-m.w / 2, -m.h / 2, m.w, m.h, m.px * 0.28); g.fill(); }
    const dark = /^#(ff|f5|3f)/i.test(o.color ?? '');
    g.fillStyle = o.plate ? (dark ? '#1b1b1f' : '#fff') : o.color ?? '#000';
    if (o.type === 'text' && !o.plate) { g.shadowColor = '#0006'; g.shadowBlur = m.px * 0.12; g.shadowOffsetY = m.px * 0.03; }
    m.lines.forEach((line, i) => g.fillText(line, 0, (i - (m.lines.length - 1) / 2) * m.px * 1.25 + m.px * 0.04));
    g.restore();
  }
  const b = Math.min(w, h), edge = (color, t, r, bottom = t) => {
    g.fillStyle = color; g.beginPath(); g.rect(0, 0, w, h); g.roundRect(t, t, w - 2 * t, h - t - bottom, r); g.fill('evenodd');
  };
  if (frame === 'white') edge('#fff', b * 0.045, 0);
  if (frame === 'black') edge('#111', b * 0.045, 0);
  if (frame === 'pink') edge('#ffc4d8', b * 0.05, b * 0.05);
  if (frame === 'round') edge('#fff', b * 0.03, b * 0.09);
  if (frame === 'polaroid') edge('#fbfaf7', b * 0.05, 0, b * 0.19);
  if (frame === 'film') {
    const t = h * 0.07; g.fillStyle = '#111'; g.fillRect(0, 0, w, t); g.fillRect(0, h - t, w, t); g.fillStyle = '#f4f1ea';
    for (let x = t * 0.4; x < w; x += t) for (const y of [t * 0.28, h - t * 0.72]) { g.beginPath(); g.roundRect(x, y, t * 0.5, t * 0.44, t * 0.1); g.fill(); }
  }
  g.restore();
}
