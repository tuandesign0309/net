// Face geometry, skin analysis and makeup masks. Points are top-down: y grows toward the chin.

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const MOUTH = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
// Outer corner first in both lids; the image-left eye comes first.
const EYES = [
  { up: [33, 246, 161, 160, 159, 158, 157, 173, 133], low: [33, 7, 163, 144, 145, 153, 154, 155, 133], brow: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46], iris: [468, 469, 470, 471, 472], cheek: [50, 205], jaw: [234, 93, 132, 58, 172, 136], corner: 61, bone: 117 },
  { up: [263, 466, 388, 387, 386, 385, 384, 398, 362], low: [263, 249, 390, 373, 374, 380, 381, 382, 362], brow: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276], iris: [473, 474, 475, 476, 477], cheek: [280, 425], jaw: [454, 323, 361, 288, 397, 365], corner: 291, bone: 346 },
];

/** Keeps MediaPipe's 478 landmarks as compact normalized pairs. */
export const faceFromLandmarks = marks => ({ m: marks.map(p => [p.x, p.y]) });

const mean = ps => ps.reduce((a, p) => [a[0] + p[0] / ps.length, a[1] + p[1] / ps.length], [0, 0]);
const eyePoly = e => [...e.up, ...e.low.slice(1, -1).reverse()];

/** The face's own axes in pixels, so every tool follows head tilt and size. */
export function faceFrame(face, w, h) {
  const P = i => [face.m[i][0] * w, face.m[i][1] * h], all = ids => ids.map(P);
  const [a, b] = EYES.map(e => mean(all(eyePoly(e))));
  const gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (gap < 1) return null;
  const axis = [(b[0] - a[0]) / gap, (b[1] - a[1]) / gap], down = [-axis[1], axis[0]], mid = mean([a, b]);
  const rel = all(OVAL).map(p => [p[0] - mid[0], p[1] - mid[1]]);
  const across = rel.map(p => p[0] * axis[0] + p[1] * axis[1]), along = rel.map(p => p[0] * down[0] + p[1] * down[1]);
  const lo = Math.min(...across), hi = Math.max(...across), chin = Math.max(...along);
  if (hi - lo < 2 || chin < 1) return null;
  const c = (lo + hi) / 2, mouth = [P(61), P(291)];
  return {
    origin: [mid[0] + axis[0] * c, mid[1] + axis[1] * c], axis, down, halfWidth: (hi - lo) / 2, height: chin, eyes: [a, b], eyeRadius: gap * 0.42,
    nose: mean([P(98), P(327)]), noseRadius: Math.hypot(P(98)[0] - P(327)[0], P(98)[1] - P(327)[1]),
    mouth, mouthRadius: Math.hypot(mouth[0][0] - mouth[1][0], mouth[0][1] - mouth[1][1]) * 0.8,
  };
}

/** Mean over a (2r+1)² window, shrinking it at the borders. Cost does not depend on r. */
export function boxBlur(src, w, h, r) {
  if (r < 1) return src;
  const rows = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = 0;
    for (let x = 0; x < Math.min(r, w); x++) sum += src[o + x];
    for (let x = 0; x < w; x++) {
      if (x + r < w) sum += src[o + x + r];
      if (x - r - 1 >= 0) sum -= src[o + x - r - 1];
      rows[o + x] = sum / (Math.min(x + r, w - 1) - Math.max(x - r, 0) + 1);
    }
  }
  const sums = new Float64Array(w);
  for (let y = 0; y < Math.min(r, h); y++) for (let x = 0; x < w; x++) sums[x] += rows[y * w + x];
  for (let y = 0; y < h; y++) {
    if (y + r < h) for (let x = 0, o = (y + r) * w; x < w; x++) sums[x] += rows[o + x];
    if (y - r - 1 >= 0) for (let x = 0, o = (y - r - 1) * w; x < w; x++) sums[x] -= rows[o + x];
    const n = Math.min(y + r, h - 1) - Math.max(y - r, 0) + 1;
    for (let x = 0, o = y * w; x < w; x++) out[o + x] = sums[x] / n;
  }
  return out;
}

/**
 * Edge-preserving smoothing (a guided filter) as `out = gain * in + offset`.
 * Both maps are smooth, so they are computed once on a small copy and applied to
 * the full-size photo on the GPU. The two skin masks travel in the alphas.
 */
export function smoothingMaps(rgba, w, h, radius, { mask, tone }, epsilon = 0.008) {
  const n = w * h, gain = new Float32Array(n * 4), offset = new Float32Array(n * 4);
  for (let c = 0; c < 3; c++) {
    const a0 = new Float32Array(n), b0 = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = rgba[i * 4 + c] / 255; a0[i] = p; b0[i] = p * p; }
    const m = boxBlur(a0, w, h, radius), m2 = boxBlur(b0, w, h, radius);
    for (let i = 0; i < n; i++) {
      const variance = Math.max(m2[i] - m[i] * m[i], 0);
      a0[i] = variance / (variance + epsilon);
      b0[i] = m[i] * (1 - a0[i]);
    }
    const a = boxBlur(a0, w, h, radius), b = boxBlur(b0, w, h, radius);
    for (let i = 0; i < n; i++) { gain[i * 4 + c] = a[i]; offset[i * 4 + c] = b[i]; }
  }
  for (let i = 0; i < n; i++) { gain[i * 4 + 3] = mask[i]; offset[i * 4 + 3] = tone[i]; }
  return { gain, offset };
}

const smoothstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const median = v => v.sort((a, b) => a - b)[v.length >> 1];

const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** Rasterizes `draw(ctx, face, P)` for each face to one blurred float layer. */
let sheet = null; // One canvas for all layers: the camera needs several per frame.
function layer(faces, w, h, blur, draw) {
  sheet ??= newCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const g = sheet; g.canvas.width = w; g.canvas.height = h; // Also clears every setting.
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
  let widest = 0;
  for (const face of faces) {
    const f = faceFrame(face, w, h);
    if (!f) continue;
    widest = Math.max(widest, f.halfWidth);
    draw(g, f, i => [face.m[i][0] * w, face.m[i][1] * h]);
  }
  const { data } = g.getImageData(0, 0, w, h), out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4] / 255;
  if (!blur) return out;
  const r = Math.max(1, Math.round(widest * blur));
  return boxBlur(boxBlur(out, w, h, r), w, h, r);
}
const trace = (g, ps) => { g.beginPath(); ps.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); };
const fill = (g, ps) => { trace(g, ps); g.closePath(); g.fill(); };

/** Skin near each face, close to that person's own tone. `mask` also stays off eyes, brows and lips. */
export function skinMask(rgba, w, h, faces) {
  const tone = new Float32Array(w * h);
  let widest = 0, light = 0.7;
  const ycc = i => {
    const r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255, y = 0.299 * r + 0.587 * g + 0.114 * b;
    return [y, (b - y) * 0.564, (r - y) * 0.713];
  };
  const features = layer(faces, w, h, 0.02, (g, f, P) => {
    g.lineWidth = f.halfWidth * 0.08;
    for (const e of EYES) for (const ids of [eyePoly(e), e.brow]) { fill(g, ids.map(P)); g.closePath(); g.stroke(); }
    fill(g, LIPS.map(P)); g.closePath(); g.stroke();
  });
  for (const face of faces) {
    const f = faceFrame(face, w, h);
    if (!f) continue;
    widest = Math.max(widest, f.halfWidth);
    const reach = 1.6 * Math.max(f.halfWidth, f.height);
    const x0 = Math.max(0, f.origin[0] - reach | 0), x1 = Math.min(w - 1, f.origin[0] + reach | 0);
    const y0 = Math.max(0, f.origin[1] - reach | 0), y1 = Math.min(h - 1, f.origin[1] + reach | 0);
    const local = (x, y) => {
      const dx = x - f.origin[0], dy = y - f.origin[1];
      return [(dx * f.axis[0] + dy * f.axis[1]) / f.halfWidth, (dx * f.down[0] + dy * f.down[1]) / f.height];
    };
    const Y = [], B = [], R = [], step = Math.max(1, f.halfWidth / 40 | 0);
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
      const [u, v] = local(x, y);
      if (v < 0.15 || v > 0.65 || Math.abs(u) > 0.7 || features[y * w + x] > 0.02) continue;
      const c = ycc((y * w + x) * 4);
      Y.push(c[0]); B.push(c[1]); R.push(c[2]);
    }
    if (Y.length < 9) continue;
    const own = [median(Y), median(B), median(R)];
    light = own[0];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [u, v] = local(x, y);
      const region = 1 - smoothstep(0.8, 1, Math.hypot(u / 1.15, (v - 0.1) / 1.15));
      if (region <= 0) continue;
      const i = y * w + x, c = ycc(i * 4), db = c[1] - own[1], dr = c[2] - own[2];
      // Hair and deep shadow can share skin's hue but are far darker.
      tone[i] = Math.max(tone[i], region * Math.exp(-(db * db + dr * dr) / 0.005) * smoothstep(0.35, 0.65, c[0] / Math.max(own[0], 0.02)));
    }
  }
  const mask = tone.map((t, i) => t * Math.max(0, 1 - 1.6 * features[i]));
  const feather = v => boxBlur(v, w, h, Math.round(widest * 0.025));
  return { mask: feather(mask), tone: feather(tone), widest, light };
}

/** Where each makeup product and eye or mouth tool applies: one product per channel. `need` limits the work to the named layers. */
export function makeupMasks(faces, w, h, need = null) {
  const on = name => !need || need.has(name);
  const shift = (p, f, a, d) => [p[0] + f.axis[0] * a + f.down[0] * d, p[1] + f.axis[1] * a + f.down[1] * d];
  const eyeWidth = (e, P) => { const a = P(e.up[0]), b = P(e.up[8]); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const eachEye = (P, act) => EYES.forEach((e, n) => act(e, eyeWidth(e, P), n ? 1 : -1)); // sign points outward
  const L = (blur, draw) => layer(faces, w, h, blur, draw);
  const cut = (g, act) => { g.fillStyle = g.strokeStyle = '#000'; act(); g.fillStyle = g.strokeStyle = '#fff'; };

  const lips = on('lips') && L(0.007, (g, f, P) => { fill(g, LIPS.map(P)); cut(g, () => fill(g, MOUTH.map(P))); });
  const blush = on('blush') && L(0.075, (g, f, P) => EYES.forEach((e, n) => {
    const c = shift(mean(e.cheek.map(P)), f, (n ? 1 : -1) * f.halfWidth * 0.06, -f.height * 0.03);
    g.save(); g.translate(...c); g.rotate(Math.atan2(f.axis[1], f.axis[0]) + (n ? -0.5 : 0.5));
    g.beginPath(); g.ellipse(0, 0, f.halfWidth * 0.27, f.halfWidth * 0.17, 0, 0, 7); g.fill(); g.restore();
  }));
  const shadow = on('shadow') && L(0.022, (g, f, P) => eachEye(P, (e, s, out) => {
    const lid = e.up.map(P), top = lid.map((p, i) => shift(p, f, out * s * 0.1 * (1 - i / 5), -s * (0.13 + 0.17 * Math.sin(Math.PI * Math.min(1, (i + 1.500) / 9)))));
    fill(g, [...lid, ...top.reverse()]);
    cut(g, () => fill(g, eyePoly(e).map(P)));
  }));
  const liner = on('liner') && L(0.003, (g, f, P) => eachEye(P, (e, s, out) => {
    const lid = e.up.map(P);
    lid.slice(0, -1).forEach((p, i) => { g.lineWidth = s * (0.055 - 0.005 * i); trace(g, [p, lid[i + 1]]); g.stroke(); });
    fill(g, [shift(lid[1], f, 0, -s * 0.03), shift(lid[0], f, out * s * 0.17, -s * 0.1), shift(lid[0], f, 0, s * 0.015)]);
  }));
  const lash = on('lash') && L(0.002, (g, f, P) => eachEye(P, (e, s, out) => {
    const lid = e.up.map(P);
    for (let k = 0; k < 15; k++) {
      const t = k / 15 * 7, i = t | 0, p = [0, 1].map(c => lid[i][c] + (lid[i + 1][c] - lid[i][c]) * (t - i));
      const lean = out * (0.16 - 0.022 * t), long = 0.17 - 0.008 * t;
      const mid = shift(p, f, s * lean * 0.3, -s * long * 0.6), tip = shift(p, f, s * lean, -s * long);
      g.lineWidth = Math.max(0.7, s * 0.014); g.beginPath(); g.moveTo(...p); g.quadraticCurveTo(...mid, ...tip); g.stroke();
    }
  }));
  const brow = on('brow') && L(0.012, (g, f, P) => EYES.forEach(e => fill(g, e.brow.map(P))));
  const eyeball = on('eyeball') && L(0.004, (g, f, P) => EYES.forEach(e => fill(g, eyePoly(e).map(P))));
  const iris = on('lens') && L(0.005, (g, f, P) => EYES.forEach(e => {
    const [c, ...rim] = e.iris.map(P), r = rim.reduce((a, p) => a + Math.hypot(p[0] - c[0], p[1] - c[1]) / 4, 0);
    g.beginPath(); g.arc(...c, r * 0.98, 0, 7); g.fill();
    cut(g, () => { g.beginPath(); g.arc(...c, r * 0.38, 0, 7); g.fill(); });
  }));
  const lens = iris && iris.map((v, i) => v * eyeball[i]);
  const teeth = on('teeth') && L(0.006, (g, f, P) => fill(g, MOUTH.map(P)));
  const under = on('under') && L(0.022, (g, f, P) => eachEye(P, (e, s) => {
    const lid = e.low.map(P);
    fill(g, [...lid.map(p => shift(p, f, 0, s * 0.1)), ...lid.map((p, i) => shift(p, f, 0, s * (0.16 + 0.24 * Math.sin(Math.PI * i / 8)))).reverse()]);
  }));
  const contour = on('contour') && L(0.055, (g, f, P) => EYES.forEach((e, n) => {
    const inward = n ? -1 : 1;
    g.lineWidth = f.halfWidth * 0.15; trace(g, e.jaw.map(P).map(p => shift(p, f, inward * f.halfWidth * 0.05, 0))); g.stroke();
    g.lineWidth = f.halfWidth * 0.09; trace(g, [shift(P(e.jaw[1]), f, inward * f.halfWidth * 0.1, 0), shift(P(e.corner), f, -inward * f.halfWidth * 0.3, -f.height * 0.1)]); g.stroke();
  }));
  const shine = on('shine') && L(0.022, (g, f, P) => {
    g.lineWidth = f.halfWidth * 0.045; trace(g, [6, 197, 195, 5].map(P)); g.stroke();
    g.lineWidth = f.halfWidth * 0.1; trace(g, [P(151), P(9)]); g.stroke();
    g.lineWidth = f.halfWidth * 0.08; EYES.forEach((e, n) => { const p = P(e.bone); trace(g, [p, shift(p, f, (n ? 1 : -1) * f.halfWidth * 0.2, -f.height * 0.07)]); g.stroke(); });
    g.lineWidth = f.halfWidth * 0.06; trace(g, [P(18), P(199)]); g.stroke();
  });
  // Beard: soft areas for the shadow under the hair, and the hairs themselves, drawn one by one.
  const cheeks = (g, f, P) => {
    fill(g, [132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 411, 427, 436, 326, 2, 97, 216, 207, 187].map(P));
  };
  const front = (g, f, P) => {
    const strip = (width, ids) => { g.lineWidth = f.halfWidth * width; trace(g, ids.map(P)); g.stroke(); };
    strip(0.11, [57, 165, 167, 164, 393, 391, 287]); strip(0.09, [57, 43, 204, 211]); strip(0.09, [287, 273, 424, 431]); strip(0.05, [18, 200]);
    fill(g, [204, 194, 201, 200, 421, 418, 424, 431, 395, 396, 175, 171, 170, 211].map(P));
  };
  const bare = (g, f, P) => cut(g, () => { fill(g, LIPS.map(P)); g.lineWidth = f.halfWidth * 0.03; g.closePath(); g.stroke(); });
  const areas = on('areas') ? [cheeks, front].map((shape, n) => L(n ? 0.03 : 0.055, (g, f, P) => { shape(g, f, P); bare(g, f, P); })) : [];
  const hairs = !on('hairs') ? [] : areas.map((area, n) => L(0, (g, f, P) => {
    let seed = 7 + n;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, m = P(13), W = f.halfWidth;
    for (let k = 0; k < 15000; k++) {
      const x = m[0] + (random() - 0.5) * 2.6 * W, y = m[1] + (random() - 0.4) * 2.2 * W, a = area[Math.round(y) * w + Math.round(x)] ?? 0;
      if (x < 0 || x >= w || random() > a * 1.15 - 0.1) continue;
      const u = ((x - m[0]) * f.axis[0] + (y - m[1]) * f.axis[1]) / W, long = W * (0.018 + 0.02 * random()), lean = u * 0.7 + (random() - 0.5) * 0.7;
      g.globalAlpha = 0.45 + 0.55 * random(); g.lineWidth = Math.max(0.5, W * 0.0045); trace(g, [[x, y], shift([x, y], f, lean * long, long)]); g.stroke();
    }
    g.globalAlpha = 1; bare(g, f, P);
  }).map((v, i) => v * Math.min(1, area[i] * 2.5))); // Tips stop at the jawline.
  const pack = (...ch) => {
    if (!ch.some(Boolean)) return null;
    const out = new Uint8Array(w * h * 4);
    ch.forEach((c, k) => { if (c) for (let i = 0; i < c.length; i++) out[i * 4 + k] = Math.min(255, c[i] * 255); });
    return out;
  };
  return [pack(lips, blush, shadow, liner), pack(lash, brow, lens, eyeball), pack(teeth, under, contour, shine), pack(areas[0], areas[1], hairs[0], hairs[1])];
}
