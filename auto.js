// One-tap beauty: measures the photo and picks a value for each tool, so a photo that is
// already bright or a face that is already slim gets less. Nothing here draws.
import { faceFrame, skinMask, boxBlur } from './core.js';

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const ramp = (a, b, x) => clamp((x - a) / (b - a), 0, 1);

/** What the one-tap edit is made of. The user can switch each part off. */
export const PARTS = [
  ['skin', 'Da', ['smooth', 'brighten', 'dark', 'matte', 'eyeLight', 'teeth']],
  ['shape', 'Khuôn mặt', ['slim', 'jaw', 'nose', 'eyes', 'chin']],
  ['makeup', { f: 'Trang điểm nhẹ', m: 'Chải chuốt' }, ['lip', 'blush', 'brow', 'lash', 'contour']],
  ['light', 'Ánh sáng', ['exposure', 'contrast', 'saturation', 'warmth', 'shadows', 'sharpen']],
];
export const AUTO_COLORS = { f: { lip: '#d0606a', blush: '#f2909a' }, m: { lip: '#b5675e' } };

const percentile = (counts, total, p) => { let seen = 0; for (let i = 0; i < counts.length; i++) if ((seen += counts[i]) >= total * p) return i / (counts.length - 1); return 1; };
function averages(values, weights) {
  let sum = 0, total = 0;
  for (let i = 0; i < values.length; i++) { sum += values[i] * weights[i]; total += weights[i]; }
  return total > 0 ? sum / total : 0;
}

/** `makeup` holds the textures from makeupMasks. Returns { v: { f, m }, spots } with spots as [x, y, radius / width]. */
export function analyse(rgba, w, h, faces, makeup) {
  const n = w * h, Y = new Float32Array(n), red = new Float32Array(n), counts = new Uint32Array(256), v = {};
  let cast = 0, grey = 0;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255, y = Y[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    red[i] = r - g; counts[Math.round(y * 255)]++;
    // Only near-grey surfaces reveal the light's own color.
    if (y > 0.35 && y < 0.95 && Math.max(r, g, b) - Math.min(r, g, b) < 0.08) { cast += r - b; grey++; }
  }
  const middle = percentile(counts, n, 0.5), white = percentile(counts, n, 0.98), black = percentile(counts, n, 0.02);
  const skin = faces.length ? skinMask(rgba, w, h, faces) : null, dim = skin ? Math.min(middle, skin.light + 0.05) : middle;
  v.exposure = clamp((1 - ramp(0.25, 0.5, dim)) * 0.4 + (1 - ramp(0.7, 0.95, white)) * 0.15, 0, 0.45) - 0.12 * ramp(0.78, 0.92, middle);
  v.shadows = 0.3 * ramp(0.02, 0.35, white - 0.5 - dim * 0.6);
  v.contrast = 0.25 * (1 - ramp(0.5, 0.85, white - black));
  v.saturation = 0.06;
  v.warmth = grey > n * 0.04 ? clamp(-cast / grey * 1.6, -0.15, 0.15) : 0;
  if (!skin) return { v: { f: v, m: v }, spots: [] };

  // Skin: roughness decides smoothing, bright patches decide oil control.
  const frames = faces.map(f => faceFrame(f, w, h)), r = Math.max(2, Math.round(skin.widest * 0.05)), base = boxBlur(Y, w, h, r);
  let area = 0, rough = 0, oily = 0;
  for (let i = 0; i < n; i++) {
    const m = skin.mask[i];
    if (m < 0.6) continue;
    area++; rough += Math.min(0.08, Math.abs(Y[i] - base[i])); if (Y[i] > skin.light * 1.18 + 0.02) oily++;
  }
  area ||= 1;
  v.smooth = 0.42 + 0.33 * ramp(0.006, 0.028, rough / area);
  v.matte = 0.5 * ramp(0.03, 0.2, oily / area);
  v.brighten = 0.16 + 0.16 * (1 - ramp(0.4, 0.7, skin.light));
  const channel = (k, c) => { const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = makeup[k][i * 4 + c] / 255; return out; };
  const under = averages(Y, channel(2, 1)), cheek = averages(Y, channel(0, 1));
  v.dark = 0.3 + 0.45 * ramp(0.02, 0.16, cheek - under);
  v.eyeLight = 0.25;

  // Shape: small moves, smaller still when the face is turned or there is a group.
  const each = faces.map((face, k) => {
    const f = frames[k], P = i => [face.m[i][0] * w, face.m[i][1] * h], d = (a, b) => Math.hypot(P(a)[0] - P(b)[0], P(a)[1] - P(b)[1]);
    const a = d(1, 234), b = d(1, 454), front = ramp(0.45, 0.8, Math.min(a, b) / Math.max(a, b)), width = 2 * f.halfWidth, eye = (d(33, 133) + d(263, 362)) / 2;
    return {
      slim: (0.15 + 0.3 * ramp(0.72, 0.9, width / d(10, 152))) * front, jaw: 0.3 * ramp(0.7, 0.86, d(172, 397) / width) * front,
      nose: 0.35 * ramp(0.22, 0.3, d(129, 358) / width) * front, eyes: (0.12 + 0.2 * (1 - ramp(0.18, 0.23, eye / width))) * (0.4 + 0.6 * front), smile: d(13, 14) / d(61, 291),
    };
  });
  const share = key => each.reduce((s, e) => s + e[key], 0) / each.length * (each.length > 1 ? 0.6 : 1);
  for (const key of ['slim', 'jaw', 'nose', 'eyes']) v[key] = share(key);
  v.teeth = Math.max(...each.map(e => e.smile)) > 0.08 ? 0.4 : 0;
  Object.assign(v, { lip: 0.3, blush: 0.25, brow: 0.2, lash: 0.2 });

  // Men: skin keeps its texture, the jaw gets stronger instead of slimmer, and nothing looks made up.
  const m = { ...v, smooth: v.smooth * 0.55, brighten: v.brighten * 0.35, matte: Math.max(0.25, v.matte), eyeLight: 0.15,
    slim: v.slim * 0.3, jaw: -0.3, chin: 0.2, nose: v.nose * 0.5, eyes: 0, lip: 0.14, blush: 0, lash: 0, brow: 0.35, contour: 0.3, contrast: v.contrast + 0.08, sharpen: 0.2 };
  if (faces.length > 1) for (const key of ['jaw', 'chin']) m[key] *= 0.6;
  return { v: { f: v, m }, spots: findSpots({ Y, red, skin, faces, frames, w, h }) };
}

/** Small red marks on the skin. Moles are left alone: they are part of the face, dark rather than red. */
function findSpots({ Y, red, skin, faces, frames, w, h }) {
  const spots = [], wide = skin.widest;
  if (wide < 40) return spots; // Too few pixels to tell a mark from noise.
  const inside = skin.mask.map(m => m > 0.55 ? 1 : 0), r = Math.round(wide * 0.09), part = boxBlur(inside, w, h, r);
  // Averages over skin only, so the hairline and lips do not count as a color change.
  const local = src => { const sum = boxBlur(src.map((v, i) => v * inside[i]), w, h, r); return sum.map((v, i) => v / Math.max(part[i], 0.05)); };
  const fine = Math.max(1, Math.round(wide * 0.006)), redness = boxBlur(red, w, h, fine), light = boxBlur(Y, w, h, fine), redNear = local(red), lightNear = local(Y);
  const extra = redness.map((v, i) => inside[i] && part[i] > 0.6 ? v - redNear[i] : 0), sample = [];
  for (let i = 0; i < extra.length; i += 7) if (inside[i]) sample.push(Math.abs(extra[i]));
  sample.sort((a, b) => a - b);
  const limit = Math.max(0.035, 3.5 * (sample[sample.length >> 1] ?? 0)), seen = new Uint8Array(extra.length);
  const nostril = (x, y) => frames.some((f, k) => [98, 327, 2, 64, 294].some(i => Math.hypot(x - faces[k].m[i][0] * w, y - faces[k].m[i][1] * h) < f.noseRadius * 0.45));
  for (let start = 0; start < extra.length; start++) {
    if (seen[start] || extra[start] < limit) continue;
    const stack = [start]; let size = 0, sx = 0, sy = 0, drop = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = i / w | 0;
      size++; sx += x; sy += y; drop += lightNear[i] - light[i]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < extra.length && !seen[j] && extra[j] > limit * 0.6) { seen[j] = 1; stack.push(j); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, long = Math.max(bw, bh), x = sx / size, y = sy / size;
    if (size < 4 || long > wide * 0.13 || long > 2.6 * Math.min(bw, bh) || size < bw * bh * 0.35) continue; // Creases and shadows are long; blush is wide.
    if (drop / size > 0.24 * skin.light || nostril(x, y)) continue;
    spots.push([x / w, y / h, (long / 2 + 1.5) * 1.45 / w, size * extra[start]]);
  }
  return spots.sort((a, b) => b[3] - a[3]).slice(0, 80).map(s => s.slice(0, 3));
}
