// Edits that rewrite pixels: healing, object removal, mosaic, crop, longer legs.
const make = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const copyOf = src => { const c = make(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; };
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

/** Replaces a small round spot with the best-matching clean patch next to it. Changes `canvas`. */
export function heal(canvas, cx, cy, radius) {
  const r = Math.max(3, Math.round(radius)), g = canvas.getContext('2d', { willReadFrequently: true }), pad = r * 4;
  const x0 = Math.round(clamp(cx - pad, 0, canvas.width - 1)), y0 = Math.round(clamp(cy - pad, 0, canvas.height - 1));
  const w = Math.min(canvas.width - x0, pad * 2), h = Math.min(canvas.height - y0, pad * 2), image = g.getImageData(x0, y0, w, h), d = image.data;
  const px = Math.round(cx) - x0, py = Math.round(cy) - y0, rim = [];
  for (let a = 0; a < 6.28; a += 0.26) rim.push([Math.round(Math.cos(a) * r * 1.15), Math.round(Math.sin(a) * r * 1.15)]);
  const ok = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  let best = null;
  for (let a = 0; a < 6.28; a += 0.39) for (const far of [2.2, 2.8]) {
    const ox = Math.round(Math.cos(a) * r * far), oy = Math.round(Math.sin(a) * r * far), diff = [0, 0, 0];
    let cost = 0, n = 0;
    for (const [dx, dy] of rim) {
      if (!ok(px + dx, py + dy) || !ok(px + dx + ox, py + dy + oy)) { cost = Infinity; break; }
      const i = ((py + dy) * w + px + dx) * 4, j = ((py + dy + oy) * w + px + dx + ox) * 4;
      for (let c = 0; c < 3; c++) { const e = d[i + c] - d[j + c]; diff[c] += e; cost += e * e; }
      n++;
    }
    if (!isFinite(cost)) continue;
    const m = diff.map(v => v / n);
    // Texture inside the donor patch counts too, or a second spot could be copied in.
    for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) {
      if (!ok(px + dx + ox, py + dy + oy)) continue;
      const j = ((py + dy + oy) * w + px + dx + ox) * 4, i = (clamp(py + rim[0][1], 0, h - 1) * w + clamp(px + rim[0][0], 0, w - 1)) * 4;
      for (let c = 0; c < 3; c++) { const e = d[j + c] + m[c] - d[i + c]; cost += e * e * 0.05; }
    }
    if (!best || cost < best.cost) best = { cost, ox, oy, m };
  }
  if (!best) return;
  const src = d.slice();
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const t = Math.hypot(dx, dy) / r, x = px + dx, y = py + dy;
    if (t >= 1 || !ok(x, y) || !ok(x + best.ox, y + best.oy)) continue;
    const k = 1 - Math.pow(clamp((t - 0.55) / 0.45, 0, 1), 2), i = (y * w + x) * 4, j = ((y + best.oy) * w + x + best.ox) * 4;
    for (let c = 0; c < 3; c++) d[i + c] = src[i + c] * (1 - k) + (src[j + c] + best.m[c]) * k;
  }
  g.putImageData(image, x0, y0);
}

/** Bounding box of painted pixels in a mask canvas, or null. */
function painted(mask) {
  const { width: w, height: h } = mask, d = mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 100) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return x1 < 0 ? null : { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h };
}

/** Fills the painted area with texture from around it (PatchMatch, coarse to fine). Changes `canvas`. */
export async function erase(canvas, mask) {
  const b = painted(mask);
  if (!b) return false;
  const W = canvas.width, H = canvas.height, pad = Math.max(b.w * W, b.h * H) * 0.9 + 24;
  const x0 = Math.max(0, Math.floor(b.x * W - pad)), y0 = Math.max(0, Math.floor(b.y * H - pad));
  const x1 = Math.min(W, Math.ceil((b.x + b.w) * W + pad)), y1 = Math.min(H, Math.ceil((b.y + b.h) * H + pad)), cw = x1 - x0, ch = y1 - y0;
  const k = Math.min(1, 300 / Math.max(cw, ch)), w = Math.max(16, Math.round(cw * k)), h = Math.max(16, Math.round(ch * k));

  const levels = [];
  for (let lw = w, lh = h; ;) {
    const c = make(lw, lh), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(canvas, x0, y0, cw, ch, 0, 0, lw, lh);
    const m = make(lw, lh), mg = m.getContext('2d', { willReadFrequently: true });
    mg.drawImage(mask, x0 / W * mask.width, y0 / H * mask.height, cw / W * mask.width, ch / H * mask.height, 0, 0, lw, lh);
    const md = mg.getImageData(0, 0, lw, lh).data, hole = new Uint8Array(lw * lh);
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) if (md[(y * lw + x) * 4 + 3] > 20) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < lw && y + dy >= 0 && y + dy < lh) hole[(y + dy) * lw + x + dx] = 1;
    levels.push({ w: lw, h: lh, d: Float32Array.from(g.getImageData(0, 0, lw, lh).data), hole });
    if (Math.min(lw, lh) < 40) break;
    lw >>= 1; lh >>= 1;
  }
  const R = 2;
  let prev = null;
  for (const level of levels.reverse()) {
    const { w, h, d, hole } = level, n = w * h;
    // A patch may be copied from where it holds no hole pixel; it must be solved where it touches one.
    const source = new Uint8Array(n), solve = [], sources = [];
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
      let touch = 0;
      for (let dy = -R; dy <= R && !touch; dy++) for (let dx = -R; dx <= R; dx++) if (hole[(y + dy) * w + x + dx]) { touch = 1; break; }
      if (touch) solve.push(y * w + x); else { source[y * w + x] = 1; sources.push(y * w + x); }
    }
    if (!sources.length) return false;
    const nn = new Int32Array(n);
    if (prev) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hole[y * w + x]) {
        const q = (Math.min(prev.h - 1, y >> 1) * prev.w + Math.min(prev.w - 1, x >> 1)) * 4;
        for (let c = 0; c < 3; c++) d[(y * w + x) * 4 + c] = prev.d[q + c];
      }
    } else { // Grow the surroundings inward for a first guess.
      const known = hole.map(v => 1 - v);
      for (let left = true; left;) {
        left = false; const ring = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!known[y * w + x]) {
          let s = [0, 0, 0], m = 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && known[Y * w + X]) { m++; for (let c = 0; c < 3; c++) s[c] += d[(Y * w + X) * 4 + c]; } }
          if (m) ring.push([y * w + x, s.map(v => v / m)]);
        }
        for (const [i, s] of ring) { known[i] = 1; for (let c = 0; c < 3; c++) d[i * 4 + c] = s[c]; left = true; }
      }
    }
    const cost = (p, q, cap) => {
      let s = 0;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R, i = (p + dy * w - R) * 4, j = (q + dy * w - R) * 4; dx <= R; dx++, i += 4, j += 4) { const a = d[i] - d[j], b = d[i + 1] - d[j + 1], c = d[i + 2] - d[j + 2]; s += a * a + b * b + c * c; }
        if (s > cap) return s;
      }
      return s;
    };
    for (const p of solve) {
      nn[p] = sources[Math.random() * sources.length | 0];
      if (prev?.nn) {
        const x = p % w, y = p / w | 0, q = prev.nn[Math.min(prev.h - 1, y >> 1) * prev.w + Math.min(prev.w - 1, x >> 1)];
        const t = Math.min(h - 1, (q / prev.w | 0) * 2 + (y & 1)) * w + Math.min(w - 1, (q % prev.w) * 2 + (x & 1));
        if (q && source[t]) nn[p] = t;
      }
    }
    const best = new Float32Array(n), rounds = prev ? 4 : 10;
    for (let round = 0; round < rounds; round++) {
      for (const p of solve) best[p] = cost(p, nn[p], Infinity);
      for (let pass = 0; pass < 2; pass++) {
        const list = pass ? solve.slice().reverse() : solve, s = pass ? 1 : -1;
        for (const p of list) {
          const test = q => { if (q > 0 && q < n && source[q]) { const v = cost(p, q, best[p]); if (v < best[p]) { best[p] = v; nn[p] = q; } } };
          for (const o of [s, s * w]) if (nn[p + o] && !source[p + o]) test(nn[p + o] - o);
          for (let reach = Math.max(w, h); reach > 1; reach >>= 1) {
            const X = (nn[p] % w) + (Math.random() * 2 - 1) * reach | 0, Y = (nn[p] / w | 0) + (Math.random() * 2 - 1) * reach | 0;
            if (X >= R && Y >= R && X < w - R && Y < h - R) test(Y * w + X);
          }
        }
      }
      const sum = new Float32Array(n * 4);
      for (const p of solve) {
        const k = 1 / (best[p] + 200);
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
          const i = p + dy * w + dx;
          if (!hole[i]) continue;
          const j = (nn[p] + dy * w + dx) * 4;
          sum[i * 4] += d[j] * k; sum[i * 4 + 1] += d[j + 1] * k; sum[i * 4 + 2] += d[j + 2] * k; sum[i * 4 + 3] += k;
        }
      }
      for (let i = 0; i < n; i++) if (hole[i] && sum[i * 4 + 3]) for (let c = 0; c < 3; c++) d[i * 4 + c] = sum[i * 4 + c] / sum[i * 4 + 3];
    }
    prev = { w, h, d, nn };
    await new Promise(r => setTimeout(r)); // Keep the page responsive between levels.
  }
  // Paste back only the painted part, with a soft edge.
  const patch = make(w, h), pg = patch.getContext('2d'), image = pg.createImageData(w, h), last = levels.at(-1), alpha = boxAlpha(last.hole, w, h);
  for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) image.data[i * 4 + c] = last.d[i * 4 + c]; image.data[i * 4 + 3] = alpha[i] * 255; }
  pg.putImageData(image, 0, 0);
  const g = canvas.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(patch, x0, y0, cw, ch);
  return true;
}
/** Solid over the hole, fading out one pixel past it. */
function boxAlpha(hole, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (hole[i]) out[i] = 1;
    else if ((x && hole[i - 1]) || (x < w - 1 && hole[i + 1]) || (y && hole[i - w]) || (y < h - 1 && hole[i + w])) out[i] = 0.5;
  }
  return out;
}

/** Changes `canvas`: large blocks where `mask` is painted. */
export function mosaic(canvas, mask) {
  if (!painted(mask)) return false;
  const cell = Math.max(canvas.width, canvas.height) / 45, small = make(canvas.width / cell, canvas.height / cell), top = make(canvas.width, canvas.height);
  const s = small.getContext('2d'); s.imageSmoothingQuality = 'high'; s.drawImage(canvas, 0, 0, small.width, small.height);
  const g = top.getContext('2d'); g.drawImage(mask, 0, 0, top.width, top.height);
  g.globalCompositeOperation = 'source-in'; g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, top.width, top.height);
  canvas.getContext('2d').drawImage(top, 0, 0);
  return true;
}

/** Turned, mirrored and straightened, still uncropped. `angle` in degrees zooms in just enough to hide the corners. */
export function turned(src, { quarter = 0, flip = false, angle = 0 }) {
  const odd = quarter % 2, w = odd ? src.height : src.width, h = odd ? src.width : src.height, c = make(w, h), g = c.getContext('2d');
  const a = angle * Math.PI / 180, s = Math.cos(Math.abs(a)) + Math.sin(Math.abs(a)) * Math.max(w / h, h / w);
  g.imageSmoothingQuality = 'high';
  g.translate(w / 2, h / 2); g.rotate(a); g.scale(s, s); if (flip) g.scale(-1, 1); g.rotate(quarter * Math.PI / 2);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}
export function cropped(src, box) {
  const c = make(src.width * box.w, src.height * box.h);
  c.getContext('2d').drawImage(src, -Math.round(src.width * box.x), -Math.round(src.height * box.y));
  return c;
}

/** Stretches the band between `top` and `bottom` (0..1) by `amount` (0..1 adds up to 35%). */
export function lengthened(src, { top, bottom, amount }) {
  const { width: w, height: h } = src, a = Math.round(top * h), b = Math.round(bottom * h), band = Math.round((b - a) * (1 + 0.35 * amount));
  const c = make(w, a + band + h - b), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  if (a) g.drawImage(src, 0, 0, w, a, 0, 0, w, a);
  if (b < h) g.drawImage(src, 0, b, w, h - b, 0, a + band, w, h - b);
  g.drawImage(src, 0, a, w, b - a, 0, a, w, band);
  return c;
}

/** Drags the picture under a round brush. Returns a new mesh: per cell, how far to read from, in 0..1 units. */
export function pushMesh(mesh, aspect, from, to, radius) {
  const w = mesh?.w ?? 96, h = mesh?.h ?? Math.max(8, Math.round(96 / aspect)), old = mesh?.d ?? new Float32Array(w * h * 2), d = new Float32Array(old);
  const at = (x, y, c) => {
    const X = clamp(x * w - 0.5, 0, w - 1.001), Y = clamp(y * h - 0.5, 0, h - 1.001), i = X | 0, j = Y | 0, u = X - i, v = Y - j, o = (j * w + i) * 2 + c;
    return (old[o] * (1 - u) + old[o + 2] * u) * (1 - v) + (old[o + w * 2] * (1 - u) + old[o + w * 2 + 2] * u) * v;
  };
  // Distances in units of the image's width, so the brush is round.
  const dx = to[0] - from[0], dy = to[1] - from[1];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = (i + 0.5) / w, y = (j + 0.5) / h, t = Math.hypot(x - to[0], (y - to[1]) / aspect) / radius;
    if (t >= 1) continue;
    const k = (1 - t * t) ** 2 * 0.8, sx = x - dx * k, sy = y - dy * k, o = (j * w + i) * 2;
    d[o] = at(sx, sy, 0) - dx * k; d[o + 1] = at(sx, sy, 1) - dy * k;
  }
  return { w, h, d };
}
