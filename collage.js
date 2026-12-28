// Puts two to six photos in one picture.
import { resized } from './engine.js';

const row = (n, y = 0, h = 1) => Array.from({ length: n }, (_, i) => [i / n, y, 1 / n, h]);
const col = (n, x = 0, w = 1) => Array.from({ length: n }, (_, i) => [x, i / n, w, 1 / n]);
const LAYOUTS = {
  2: [row(2), col(2), [[0, 0, 1, 0.64], [0, 0.64, 1, 0.36]], [[0, 0, 0.36, 1], [0.36, 0, 0.64, 1]]],
  3: [[[0, 0, 0.6, 1], ...col(2, 0.6, 0.4)], [[0, 0, 1, 0.6], ...row(2, 0.6, 0.4)], col(3), row(3)],
  4: [[...row(2, 0, 0.5), ...row(2, 0.5, 0.5)], [[0, 0, 0.66, 1], ...col(3, 0.66, 0.34)], [[0, 0, 1, 0.66], ...row(3, 0.66, 0.34)], [[0, 0, 0.5, 0.6], [0.5, 0, 0.5, 0.4], [0, 0.6, 0.5, 0.4], [0.5, 0.4, 0.5, 0.6]]],
  5: [[...row(2, 0, 0.55), ...row(3, 0.55, 0.45)], [[0, 0, 0.6, 1], ...col(4, 0.6, 0.4)], [...row(3, 0, 0.45), ...row(2, 0.45, 0.55)]],
  6: [[...row(3, 0, 0.5), ...row(3, 0.5, 0.5)], [...row(2, 0, 1 / 3), ...row(2, 1 / 3, 1 / 3), ...row(2, 2 / 3, 1 / 3)], [[0, 0, 2 / 3, 2 / 3], [2 / 3, 0, 1 / 3, 1 / 3], [2 / 3, 1 / 3, 1 / 3, 1 / 3], ...row(3, 2 / 3, 1 / 3)]],
};
export const RATIOS = [['1:1', 1], ['4:5', 0.8], ['3:4', 0.75], ['9:16', 0.5625], ['16:9', 1.7778]];

export class Collage {
  constructor(canvas) {
    this.canvas = canvas;
    const live = new Map();
    canvas.onpointerdown = e => {
      canvas.setPointerCapture(e.pointerId);
      const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      const n = this.cells.findIndex(([a, b, w, h]) => x >= a && x < a + w && y >= b && y < b + h);
      live.set(e.pointerId, [e.clientX, e.clientY]);
      if (live.size === 1) this.held = n;
    };
    canvas.onpointermove = e => {
      const last = live.get(e.pointerId), item = this.items[this.held];
      if (!last || !item) return;
      const others = [...live].find(([id]) => id !== e.pointerId)?.[1], r = canvas.getBoundingClientRect();
      if (others) {
        const d = p => Math.hypot(p[0] - others[0], p[1] - others[1]);
        item.zoom = Math.min(4, Math.max(1, item.zoom * d([e.clientX, e.clientY]) / Math.max(1, d(last))));
      } else {
        const [, , w, h] = this.cells[this.held], k = this.cover(item, w * r.width, h * r.height);
        item.x -= (e.clientX - last[0]) / (item.photo.width * k); item.y -= (e.clientY - last[1]) / (item.photo.height * k);
      }
      live.set(e.pointerId, [e.clientX, e.clientY]);
      this.show();
    };
    canvas.onpointerup = canvas.onpointercancel = e => live.delete(e.pointerId);
  }
  async open(files) {
    this.items = [];
    for (const f of files.slice(0, 6)) {
      const b = await createImageBitmap(f, { imageOrientation: 'from-image' });
      this.items.push({ photo: resized(b, 1600), x: 0.5, y: 0.45, zoom: 1 }); b.close();
    }
    Object.assign(this, { layout: 0, ratio: 0.8, gap: 0.3, round: 0.2, color: '#ffffff' });
  }
  get layouts() { return LAYOUTS[this.items.length]; }
  get cells() { return this.layouts[this.layout]; }
  cover(item, w, h) { return Math.max(w / item.photo.width, h / item.photo.height) * item.zoom; }

  draw(canvas, side) {
    const w = this.ratio > 1 ? side : side * this.ratio, h = w / this.ratio, g = canvas.getContext('2d');
    canvas.width = Math.round(w); canvas.height = Math.round(h);
    const gap = this.gap * 0.06 * Math.min(w, h), r = this.round * 0.12 * Math.min(w, h);
    g.fillStyle = this.color; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high';
    this.cells.forEach(([a, b, c, d], i) => {
      const item = this.items[i], W = w - gap, H = h - gap, x = gap / 2 + a * W + gap / 2, y = gap / 2 + b * H + gap / 2, cw = c * W - gap, ch = d * H - gap;
      const k = this.cover(item, cw, ch), sw = cw / k / item.photo.width, sh = ch / k / item.photo.height;
      item.x = Math.min(1 - sw / 2, Math.max(sw / 2, item.x)); item.y = Math.min(1 - sh / 2, Math.max(sh / 2, item.y));
      g.save(); g.beginPath(); g.roundRect(x, y, cw, ch, Math.min(r, cw / 2, ch / 2)); g.clip();
      g.drawImage(item.photo, (item.x - sw / 2) * item.photo.width, (item.y - sh / 2) * item.photo.height, sw * item.photo.width, sh * item.photo.height, x, y, cw, ch);
      g.restore();
    });
    return canvas;
  }
  show() {
    const box = this.canvas.parentElement.getBoundingClientRect(), k = Math.min((box.width - 24) / this.ratio, box.height - 24);
    this.canvas.style.height = `${k}px`; this.canvas.style.width = `${k * this.ratio}px`;
    this.draw(this.canvas, Math.max(k, k * this.ratio) * Math.min(devicePixelRatio, 3));
  }
  picture() { return this.draw(document.createElement('canvas'), 2400); }
}
