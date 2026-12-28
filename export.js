// Copies to save. Social networks shrink and recompress whatever is larger than they store, so the
// photo is resized here first with a better filter, and sharpened after that.
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

// Per network: [title, [shape title, width/height or 0 for the photo's own shape, longest side]...]
export const NETWORKS = [
  ['Facebook', ['Bài viết', 0, 2048], ['Dọc 4:5', 0.8, 2048], ['Đại diện', 1, 2048], ['Tin', 9 / 16, 1920], ['Ảnh bìa', 1640 / 624, 2048]],
  ['Instagram', ['Dọc 4:5', 0.8, 1350], ['Dọc 3:4', 0.75, 1440], ['Vuông', 1, 1080], ['Tin', 9 / 16, 1920]],
  ['TikTok', ['Toàn màn hình', 9 / 16, 1920], ['Đại diện', 1, 1080]],
  ['Zalo', ['Nhật ký', 0, 2048], ['Đại diện', 1, 1080]],
];

/** The largest crop of that shape, kept around the faces. `faces` are landmark lists in 0..1. */
export function cropFor(w, h, ratio, faces) {
  if (!ratio) return { x: 0, y: 0, w, h };
  const cw = Math.min(w, h * ratio), ch = cw / ratio, all = faces.flatMap(f => f.m);
  const mid = k => { if (!all.length) return k ? 0.45 : 0.5; const v = all.map(p => p[k]); return (Math.min(...v) + Math.max(...v)) / 2; };
  return { x: clamp(mid(0) * w - cw / 2, 0, w - cw), y: clamp(mid(1) * h - ch * (ratio === 1 ? 0.52 : 0.47), 0, h - ch), w: cw, h: ch };
}

/** Lanczos resize along one axis; `n` lines of `from` samples starting at `start`. */
function pass(src, stride, step, n, start, span, to) {
  const scale = span / to, reach = 3 * Math.max(1, scale), out = new Float32Array(n * to * 3), sinc = x => x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1;
  const limit = src.limit, data = src.data;
  for (let i = 0; i < to; i++) {
    const c = start + (i + 0.5) * scale - 0.5, a = Math.ceil(c - reach), b = Math.floor(c + reach), weights = [];
    let sum = 0;
    for (let j = a; j <= b; j++) { const x = (j - c) / Math.max(1, scale), k = sinc(x) * sinc(x / 3); weights.push(k); sum += k; }
    for (let j = a; j <= b; j++) {
      const k = weights[j - a] / sum, at = clamp(j, 0, limit - 1) * step;
      for (let l = 0; l < n; l++) { const s = at + l * stride, d = (l * to + i) * 3; out[d] += data[s] * k; out[d + 1] += data[s + 1] * k; out[d + 2] += data[s + 2] * k; }
    }
  }
  return out;
}

/** Sharpens edges in brightness only. Faint grain is skipped, because JPEG turns it into blocks. */
function sharpen(rgb, w, h, amount) {
  const n = w * h, Y = new Float32Array(n), soft = new Float32Array(n), row = new Float32Array(n);
  for (let i = 0; i < n; i++) Y[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  const K = [0.383, 0.242, 0.0665]; // Gaussian, about one pixel wide
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = Y[y * w + x] * K[0]; for (let k = 1; k < 3; k++) s += (Y[y * w + Math.max(0, x - k)] + Y[y * w + Math.min(w - 1, x + k)]) * K[k]; row[y * w + x] = s; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = row[y * w + x] * K[0]; for (let k = 1; k < 3; k++) s += (row[Math.max(0, y - k) * w + x] + row[Math.min(h - 1, y + k) * w + x]) * K[k]; soft[y * w + x] = s; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = Y[i] - soft[i], t = clamp((Math.abs(d) - 0.8) / 3, 0, 1), up = Math.max(0, y - 1) * w + x, down = Math.min(h - 1, y + 1) * w + x, l = x ? i - 1 : i, r = x < w - 1 ? i + 1 : i;
    // Going far past the neighbours would draw white outlines around the face.
    const high = Math.max(Y[i], Y[up], Y[down], Y[l], Y[r]) + 7, low = Math.min(Y[i], Y[up], Y[down], Y[l], Y[r]) - 7;
    const add = clamp(Y[i] + d * amount * t, low, high) - Y[i];
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] += add;
  }
}

/** A canvas ready to post. `sharp` is 0..1. Small photos are never enlarged. */
export function forNetwork(source, [, ratio, side], sharp, faces) {
  const box = cropFor(source.width, source.height, ratio, faces), k = Math.min(1, side / Math.max(box.w, box.h)), w = Math.round(box.w * k), h = Math.round(box.h * k);
  const x0 = Math.floor(box.x), y0 = Math.floor(box.y), sw = Math.min(source.width - x0, Math.ceil(box.w) + 1), sh = Math.min(source.height - y0, Math.ceil(box.h) + 1);
  const { data } = source.getContext('2d').getImageData(x0, y0, sw, sh);
  // Across, then down. The first pass leaves rows of w pixels.
  const wide = pass({ data, limit: sw }, sw * 4, 4, sh, box.x - x0, box.w, w);
  const turned = pass({ data: wide, limit: sh }, 3, w * 3, w, box.y - y0, box.h, h); // columns of h pixels
  const rgb = new Float32Array(w * h * 3);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) rgb[(y * w + x) * 3 + c] = turned[(x * h + y) * 3 + c];
  if (sharp) sharpen(rgb, w, h, sharp * 2.4);
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d'), image = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) image.data[i * 4 + c] = Math.round(rgb[i * 3 + c]); image.data[i * 4 + 3] = 255; }
  g.putImageData(image, 0, 0);
  return out;
}

// iOS Safari draws at most 16.7 million pixels on one canvas, and older GPUs stop at 4096 px a side.
const MAX_SIDE = 4096, MAX_AREA = 16777216;
export function fitting(w, h, side) {
  const k = Math.min(side / Math.max(w, h), MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_AREA / (w * h)));
  return [Math.max(1, Math.floor(w * k + 1e-6)), Math.max(1, Math.floor(h * k + 1e-6))];
}
export function scaled(source, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(source, 0, 0, w, h);
  return c;
}

/** Sharpens a large canvas in place, a strip at a time, so a phone never holds it all as numbers. */
export function sharpened(canvas, amount) {
  const { width: w, height: h } = canvas, g = canvas.getContext('2d'), edge = 3, strip = 256;
  let above = null; // The untouched rows over the next strip, which this one has already overwritten.
  for (let y = 0; y < h; y += strip) {
    const top = Math.min(y, edge), rows = Math.min(strip, h - y), image = g.getImageData(0, y - top, w, Math.min(h, y + rows + edge) - y + top), { data } = image;
    if (above) data.set(above);
    above = data.slice((top + rows - edge) * w * 4, (top + rows) * w * 4);
    const n = w * image.height, rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * 4 + c];
    sharpen(rgb, w, image.height, amount);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(rgb[i * 3 + c]);
    g.putImageData(image, 0, y - top, 0, top, w, rows);
  }
  return canvas;
}

/**
 * The photo at its full size, with the retouched spots carried over. `now` is the edited photo and `before` the same photo
 * with only its turns and crops; where they differ, something was healed or erased, and `now` is used there.
 */
export function atFullSize(full, before, now) {
  const { width: w, height: h } = now, side = 512, k = Math.min(1, side / Math.max(w, h)), step = 256, mask = document.createElement('canvas');
  mask.width = Math.max(1, Math.round(w * k)); mask.height = Math.max(1, Math.round(h * k));
  const mg = mask.getContext('2d'), marks = mg.createImageData(mask.width, mask.height), a = before.getContext('2d'), b = now.getContext('2d');
  let any = false;
  for (let y = 0; y < h; y += step) {
    const rows = Math.min(step, h - y), p = a.getImageData(0, y, w, rows).data, q = b.getImageData(0, y, w, rows).data;
    for (let i = 0; i < p.length; i += 4) {
      if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) < 24) continue;
      const n = i / 4, X = Math.min(mask.width - 1, (n % w) * k | 0), Y = Math.min(mask.height - 1, (y + (n / w | 0)) * k | 0);
      marks.data[(Y * mask.width + X) * 4 + 3] = 255; any = true;
    }
  }
  if (!any) return full;
  mg.putImageData(marks, 0, 0);
  // Grown by a few pixels, so faint edges of a spot come along, with a soft rim.
  const soft = document.createElement('canvas'); soft.width = mask.width; soft.height = mask.height;
  const sg = soft.getContext('2d');
  for (let pass = 0; pass < 2; pass++) for (let r = pass ? 1 : 3, dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) { sg.globalAlpha = pass ? 1 : 0.35; sg.drawImage(mask, dx, dy); }
  // In strips, so there is never a second full-size canvas.
  const patch = document.createElement('canvas'), pg = patch.getContext('2d'), fg = full.getContext('2d'), W = full.width, H = full.height, strip = 512;
  for (let y = 0; y < H; y += strip) {
    patch.width = W; patch.height = Math.min(strip, H - y); pg.imageSmoothingQuality = 'high';
    pg.drawImage(now, 0, -y, W, H); pg.globalCompositeOperation = 'destination-in'; pg.drawImage(soft, 0, -y, W, H);
    fg.drawImage(patch, 0, y);
  }
  patch.width = patch.height = 0;
  return full;
}
