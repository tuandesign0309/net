// Draws the edited photo with one WebGL2 pass. Pixel edits (healing, crop) replace the photo itself.
import { KEYS, FILTERS, LOOKS } from './data.js';
import { PARTS, AUTO_COLORS } from './auto.js';
import { faceFrame, skinMask, smoothingMaps, makeupMasks, boxBlur } from './core.js';

const MAX_FACES = 4, ANALYSIS_SIDE = 1024;
export const PHOTO_SIDE = 2560;
const SAMPLERS = ['photo', 'gainMap', 'offsetMap', 'meshMap', 'makeA', 'makeB', 'makeC', 'makeD', 'sceneMap'];
const COLORS = ['lip', 'blush', 'shadow', 'lens', 'brow', 'hair', 'beard', 'bgA', 'bgB'];

const VERTEX = `#version 300 es
in vec2 at; out vec2 uv;
void main(){ uv = vec2(at.x * .5 + .5, .5 - at.y * .5); gl_Position = vec4(at, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
${KEYS.map((k, i) => `#define E_${k} e[${i}]`).join('\n')}
uniform float e[${KEYS.length}];
uniform sampler2D ${SAMPLERS.join(', ')};
uniform vec3 ${COLORS.map(c => 'C_' + c).join(', ')};
uniform vec2 size, texel;
uniform int faces, mode;
uniform bool hasMesh, hasScene;
uniform float skinLight, strength, seed;
uniform vec4 eyes[${MAX_FACES}], frames[${MAX_FACES}], dims[${MAX_FACES}], mouths[${MAX_FACES}];
uniform vec3 noses[${MAX_FACES}]; // xy, mouth radius
uniform vec4 tone[2];             // exposure, contrast, saturation, warmth
uniform vec2 more[2];             // fade, tint
uniform vec3 lo[2], hi[2];
in vec2 uv; out vec4 color;

float luma(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
float bump(float x){ return exp(-x * x); }
float side(float u){ return u * exp(.5 * (1. - u * u)) * (1. - smoothstep(1.8, 3., abs(u))); }
float dome(vec2 q, float r){ float t = dot(q, q) / (r * r); return t >= 1. ? 0. : (1. - t) * (1. - t); }

// Where to read each output pixel from. The limits keep it one-to-one, so the image never folds.
vec2 warp(vec2 p){
  vec2 m = vec2(0.);
  for (int i = 0; i < faces; i++) {
    vec2 ax = frames[i].zw, dn = vec2(-ax.y, ax.x), d = p - frames[i].xy;
    float hw = dims[i].x, ht = dims[i].y, er = dims[i].z, u = dot(d, ax) / hw, v = dot(d, dn) / ht;
    if (abs(u) > 3.2 || abs(v) > 3.2) continue;
    m += ax * hw * side(u) * (
      .10 * E_slim * smoothstep(0., .7, v) * (1. - smoothstep(1., 1.6, v)) +
      .10 * E_jaw * smoothstep(.35, .85, v) * (1. - smoothstep(1.05, 1.5, v)) +
      .07 * E_cheek * bump((v - .35) / .32));
    m -= dn * ht * .11 * E_chin * bump((v - 1.) / .35) * bump(u / .75);
    m += dn * ht * .11 * E_forehead * bump((v + .7) / .36) * bump(u / 1.1);
    m += d * .13 * E_head * (1. - smoothstep(.7, 2., length(vec2(u, v * .9))));
    vec2 a = p - eyes[i].xy, b = p - eyes[i].zw;
    m -= .22 * E_eyes * (a * dome(a, er) + b * dome(b, er));
    m += ax * er * .16 * E_eyeGap * (dome(a, er * 1.3) - dome(b, er * 1.3));
    vec2 n = p - noses[i].xy; float nr = dims[i].w * .55, nu = dot(n, ax) / nr, nv = dot(n, dn) / nr;
    m += ax * nr * .22 * E_nose * side(nu) * bump((nv + .3) / 1.6);
    vec2 l = mouths[i].xy, r = mouths[i].zw, q = p - (l + r) * .5; float mr = noses[i].z;
    m -= q * .28 * E_lipSize * dome(vec2(dot(q, ax), dot(q, dn) * 1.5), mr);
    float cl = dome(p - l, mr * .6), cr = dome(p - r, mr * .6);
    m += mr * .13 * E_smile * (dn * (cl + cr) + ax * .5 * (cl - cr));
  }
  return p + m;
}
vec3 graded(vec3 c, int i){
  vec4 t = tone[i];
  c = pow(max(c, 0.), vec3(exp2(-t.x)));
  c = clamp(c * vec3(1. + .12 * t.w + .05 * more[i].y, 1. + .015 * t.w - .07 * more[i].y, 1. - .14 * t.w + .04 * more[i].y), 0., 1.);
  c += (c * c * (3. - 2. * c) - c) * t.y;
  c = mix(vec3(luma(c)), c, 1. + t.z);
  float l = clamp(luma(c), 0., 1.);
  c += lo[i] * (1. - l) + hi[i] * l;
  return clamp(mix(c, vec3(1.), more[i].x * (1. - c)), 0., 1.);
}
float noise(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
// Color a surface while keeping its own light and shade.
vec3 dye(vec3 c, vec3 k, float lift){ float l = luma(c); return clamp(k * (lift + (1.9 - lift) * l), 0., 1.); }

void main(){
  vec2 q = uv;
  if (hasMesh) q += texture(meshMap, uv).rg;
  q = warp(q * size) / size;
  if (mode == 1) { vec2 s = clamp(q, 0., 1.) * 65535., h = floor(s / 256.); color = vec4(h, s - h * 256.) .xzyw / 255.; return; }

  vec3 c = texture(photo, q).rgb;
  if (E_sharpen > 0.) {
    vec2 t = max(texel, 1. / size);
    vec3 n = texture(photo, q + vec2(t.x, 0.)).rgb + texture(photo, q - vec2(t.x, 0.)).rgb + texture(photo, q + vec2(0., t.y)).rgb + texture(photo, q - vec2(0., t.y)).rgb;
    c = clamp(c + (c - n * .25) * 1.6 * E_sharpen, 0., 1.);
  }
  if (faces > 0) {
    vec4 gain = texture(gainMap, q), offs = texture(offsetMap, q), A = texture(makeA, q), B = texture(makeB, q), C = texture(makeC, q), D = texture(makeD, q);
    float skin = offs.a;
    vec3 soft = gain.rgb * c + offs.rgb;
    // Stop short of 100% so pores never disappear completely.
    c = mix(c, soft, gain.a * E_smooth * .9);
    vec3 lifted = mix(soft, vec3(skinLight) * soft / max(luma(soft), .05), .75);
    c = mix(c, max(c, lifted), clamp(C.g * 1.3, 0., 1.) * E_dark * .85);
    float over = max(0., luma(c) - skinLight * 1.12);
    c *= 1. - skin * E_matte * min(.45, 1.1 * over / max(luma(c), .01));
    c = mix(c, pow(max(c, 0.), vec3(.72)), skin * E_brighten);
    float white = smoothstep(.22, .5, luma(c)) * (1. - smoothstep(.35, .6, c.r - c.b));
    c = mix(c, clamp(mix(vec3(luma(c)), c, .35) * 1.16 + .03, 0., 1.), C.r * white * E_teeth);
    c = mix(c, clamp(mix(vec3(luma(c)), c, .8) + (smoothstep(.1, .75, luma(c))) * .16, 0., 1.), B.a * E_eyeLight);
    // Close shave: lifts the grey-blue shadow toward the person's own skin tone.
    c = mix(c, max(c, mix(c, lifted, .8)), max(D.r, D.g) * E_shave * .85);
    c *= mix(vec3(1.), vec3(.66, .54, .48), C.b * skin * E_contour * .75);
    c += (1. - c) * vec3(1., .95, .88) * C.a * E_glow * .36;
    c = mix(c, c * mix(vec3(1.), C_blush, .75) + C_blush * .09, A.g * skin * E_blush * .95);
    c = mix(c, c * C_shadow * 1.25 + C_shadow * .05, A.b * E_shadow * .8);
    c = mix(c, dye(c, C_brow, .55), B.g * E_brow * .75 * (1. - smoothstep(.55, .95, luma(c)) * .4));
    vec2 grow = vec2(E_beard, E_goatee), area = D.rg * grow, hair = D.ba * smoothstep(0., .5, grow);
    c = mix(c, c * mix(vec3(1.), C_beard, .62), clamp(max(area.x, area.y), 0., 1.) * .8);
    c = mix(c, C_beard * (.35 + .5 * luma(c)), clamp(max(hair.x, hair.y), 0., 1.) * .8);
    c = mix(c, dye(c, C_lens, .45) + smoothstep(.75, .95, luma(c)), B.b * E_lens * .8);
    c = mix(c, vec3(.07, .045, .05), clamp(A.a * 1.2, 0., 1.) * E_liner * .92);
    c = mix(c, vec3(.06, .04, .045), clamp(B.r * 1.5, 0., 1.) * E_lash * .95);
    c = mix(c, dye(c, C_lip, .35) + pow(max(luma(c) - .5, 0.), 2.) * .8, clamp(A.r * 1.1, 0., 1.) * E_lip * .85);
  }
  if (hasScene) {
    vec4 S = texture(sceneMap, q); // hair, person
    c = mix(c, dye(c, C_hair, .55), smoothstep(.25, .85, S.r) * E_hair * .85);
    float person = smoothstep(.3, .75, S.g);
    vec3 back = c;
    if (E_bgBlur > 0. && person < 1.) {
      float R = E_bgBlur * .028 * max(size.x, size.y), lod = log2(max(1., R / 3.5 / size.x / texel.x)); vec4 sum = vec4(0.);
      for (int i = 0; i < 28; i++) {
        float a = float(i) * 2.39996, r = sqrt((float(i) + .5) / 28.) * R;
        vec2 s = q + vec2(cos(a), sin(a)) * r / size;
        float w = 1.02 - smoothstep(.15, .6, texture(sceneMap, s).g);
        sum += vec4(textureLod(photo, s, lod).rgb, 1.) * w;
      }
      back = sum.rgb / sum.a;
    }
    back = mix(back, mix(C_bgA, C_bgB, uv.y), E_bgMix);
    if (E_bgBlur + E_bgMix > 0.) c = mix(back, c, person);
  }
  c = graded(c, 0);
  float l = luma(c);
  c = clamp(c + c * (1. - c) * 1.5 * (E_highlights * smoothstep(.35, 1., l) + E_shadows * (1. - smoothstep(0., .65, l))), 0., 1.);
  c = mix(c, graded(c, 1), strength);
  c *= 1. - E_vignette * .75 * smoothstep(.35, 1.05, length((uv - .5) * vec2(1.25)) * 1.25);
  c += (noise(floor(uv * size / max(1., size.x / 1100.))) - .5) * .20 * E_grain * (1. - .5 * l);
  color = vec4(c, 1.);
}`;

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

/** The user's own values with the chosen look mixed in. */
export function effective(edits) {
  const look = LOOKS.find(l => l.id === edits.look), k = look.id === 'none' ? 0 : edits.lookStrength, v = {}, c = { ...edits.c };
  for (const key of KEYS) v[key] = Math.min(1, edits.v[key] + (look.v[key] ?? 0) * k);
  const chosen = { ...v };
  // A look and the one-tap edit overlap, so the stronger one wins instead of both adding up.
  const auto = edits.auto?.[edits.who], colors = AUTO_COLORS[edits.who];
  if (auto) for (const [part, , keys] of PARTS) if (!edits.autoOff.includes(part)) for (const key of keys) {
    const a = (auto[key] ?? 0) * edits.autoStrength, l = (look.v[key] ?? 0) * k;
    v[key] = Math.min(1, edits.v[key] + (part === 'light' ? a + l : Math.abs(a) > Math.abs(l) ? a : l));
  }
  for (const key in colors) if (v[key] && !chosen[key]) c[key] = colors[key];
  if (k) for (const key in look.c) if (!edits.v[key]) c[key] = look.c[key];
  const filter = edits.filter !== 'none' ? [edits.filter, edits.filterStrength] : [k ? look.filter : 'none', k * 0.7];
  return { v, c, filter: FILTERS.find(f => f.id === filter[0]), strength: filter[0] === 'none' ? 0 : filter[1], mesh: edits.mesh };
}

const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export function resized(source, side) {
  const k = Math.min(1, side / Math.max(source.width, source.height)), c = newCanvas(source.width * k, source.height * k), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // transparent PNGs
  g.imageSmoothingQuality = 'high'; g.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

/** Whether a part of `copy` is empty where the same photo in `small` is not. Some phones hand over a black picture, without an error, when graphics memory runs short. */
export function blank(copy, small) {
  const [a, b] = [copy, small].map(from => {
    const c = newCanvas(64, 64), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, 64, 64);
    return g.getImageData(0, 0, 64, 64).data;
  });
  for (let cell = 0; cell < 64; cell++) {
    let made = 0, wanted = 0;
    for (let i = 0; i < 64; i++) {
      const at = 4 * (((cell >> 3) * 8 + (i >> 3)) * 64 + (cell & 7) * 8 + (i & 7));
      for (let k = 0; k < 3; k++) { made += a[at + k]; wanted += b[at + k]; }
    }
    if (!made && wanted > 64 * 3 * 4) return true;
  }
  return false;
}

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    // iOS drops the GPU context when the page sits in the background for long.
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); this.upload(); this.onRestore?.(); });
    this.setup();
  }

  setup() {
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl2');
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'at');
    gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const found = {};
    this.at = name => found[name] ??= gl.getUniformLocation(program, name);
    SAMPLERS.forEach((name, i) => {
      gl.uniform1i(this.at(name), i);
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, i ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    });
    this.meshShown = null;
  }

  /** Shows a new base photo. `faces` and `scene` come from an earlier analysis or a detector. */
  async setPhoto(photo, { detect, faces, scene = null }) {
    clearTimeout(this.timer);
    const small = resized(photo, ANALYSIS_SIDE), w = small.width, h = small.height;
    faces ??= (await detect(small)).slice(0, MAX_FACES).filter(f => faceFrame(f, w, h));
    let maps = null;
    this.small = small;
    if (faces.length) {
      const { data } = small.getContext('2d').getImageData(0, 0, w, h), skin = skinMask(data, w, h, faces);
      // Landmarks do not move when a spot is healed, so their masks are reused.
      const makeup = this.maps?.faces === faces ? this.maps.makeup : makeupMasks(faces, w, h);
      maps = { w, h, faces, light: skin.light, makeup, ...smoothingMaps(data, w, h, Math.max(2, Math.round(skin.widest * 0.07)), skin) };
    }
    Object.assign(this, { photo, faces, maps, scene, width: photo.width, height: photo.height });
    this.upload();
    return faces;
  }

  /** One camera frame. `small` is the same frame for measuring, and `detail` is how much finer the makeup is drawn. */
  live(photo, small, faces, need, detail, scene = null) {
    const w = small.width, h = small.height, found = faces.filter(f => faceFrame(f, w, h)), before = this.maps?.light;
    let maps = null;
    if (found.length) {
      const { data } = small.getContext('2d').getImageData(0, 0, w, h), skin = skinMask(data, w, h, found), makeW = Math.round(w * detail), makeH = Math.round(h * detail);
      const light = before ? before + (skin.light - before) * 0.15 : skin.light; // The camera's own exposure steps would flicker.
      maps = { w, h, faces: found, light, makeW, makeH, makeup: makeupMasks(found, makeW, makeH, need), ...smoothingMaps(data, w, h, Math.max(2, Math.round(skin.widest * 0.07)), skin) };
    }
    Object.assign(this, { photo, faces: found, maps, scene, small, width: photo.width, height: photo.height });
    this.upload();
  }

  /** Shows small pixel edits at once and refreshes the skin maps after the user pauses. */
  replacePixels(photo) {
    const { gl } = this;
    this.photo = photo;
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, photo);
    gl.generateMipmap(gl.TEXTURE_2D);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.setPhoto(photo, { faces: this.faces, scene: this.scene }).then(() => this.onRestore?.()), 700);
  }

  /** `raw`: { w, h, hair, person } as low-resolution floats. Their edges are refined against the photo. */
  setScene(raw) {
    const g = this.small, w = g.width, h = g.height, { data } = g.getContext('2d').getImageData(0, 0, w, h), n = w * h;
    const guide = new Float32Array(n), r = Math.round(Math.max(w, h) / 90), eps = 0.0015;
    for (let i = 0; i < n; i++) guide[i] = (0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]) / 255;
    const mul = (a, b) => a.map((v, i) => v * b[i]), blur = v => boxBlur(v, w, h, r), mI = blur(guide), mII = blur(mul(guide, guide));
    const refine = src => {
      const big = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const X = Math.min(Math.max((x + 0.5) / w * raw.w - 0.5, 0), raw.w - 1.001), Y = Math.min(Math.max((y + 0.5) / h * raw.h - 0.5, 0), raw.h - 1.001), i = X | 0, j = Y | 0, u = X - i, v = Y - j, o = j * raw.w + i;
        big[y * w + x] = (src[o] * (1 - u) + src[o + 1] * u) * (1 - v) + (src[o + raw.w] * (1 - u) + src[o + raw.w + 1] * u) * v;
      }
      const mP = blur(big), mIP = blur(mul(guide, big));
      const a = mIP.map((v, i) => (v - mI[i] * mP[i]) / (mII[i] - mI[i] * mI[i] + eps)), b = mP.map((v, i) => v - a[i] * mI[i]);
      const A = blur(a), B = blur(b);
      return A.map((v, i) => v * guide[i] + B[i]);
    };
    const hair = refine(raw.hair), person = refine(raw.person), out = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { out[i * 4] = Math.min(Math.max(hair[i], 0), 1) * 255; out[i * 4 + 1] = Math.min(Math.max(person[i], 0), 1) * 255; }
    this.scene = { w, h, data: out };
    this.upload();
    return this.scene;
  }

  upload() {
    const { gl, photo, maps, scene } = this;
    if (!photo) return;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, photo);
    gl.generateMipmap(gl.TEXTURE_2D);
    [maps?.gain, maps?.offset].forEach((data, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, data ? maps.w : 1, data ? maps.h : 1, 0, gl.RGBA, gl.FLOAT, data ?? new Float32Array(4));
    });
    [...(maps?.makeup ?? [null, null, null, null]).map(data => ({ w: maps?.makeW ?? maps?.w, h: maps?.makeH ?? maps?.h, data })), scene].forEach((m, i) => {
      gl.activeTexture(gl.TEXTURE4 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, m?.data ? m.w : 1, m?.data ? m.h : 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, m?.data ?? new Uint8Array(4));
    });
  }

  /** `look` comes from `effective(edits)`. */
  render(look, side, mode = 0) {
    if (this.lost || !this.photo) return;
    const { gl, canvas, faces } = this, k = Math.min(1, side / Math.max(this.width, this.height));
    const w = Math.max(1, Math.round(this.width * k)), h = Math.max(1, Math.round(this.height * k)), mesh = look.mesh;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    if (mesh && mesh !== this.meshShown) {
      gl.activeTexture(gl.TEXTURE3);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, mesh.w, mesh.h, 0, gl.RG, gl.FLOAT, mesh.d);
      this.meshShown = mesh;
    }
    const f1 = (n, v) => gl.uniform1f(this.at(n), v), f4 = (n, ...v) => gl.uniform4f(this.at(n), ...v);
    gl.uniform1fv(this.at('e'), KEYS.map(key => look.v[key]));
    for (const c of COLORS) gl.uniform3f(this.at('C_' + c), ...rgb(look.c[c]));
    gl.uniform2f(this.at('size'), w, h); gl.uniform2f(this.at('texel'), 1 / this.width, 1 / this.height);
    gl.uniform1i(this.at('faces'), faces.length); gl.uniform1i(this.at('mode'), mode);
    gl.uniform1i(this.at('hasMesh'), mesh ? 1 : 0); gl.uniform1i(this.at('hasScene'), this.scene ? 1 : 0);
    f1('skinLight', this.maps?.light ?? 0.7); f1('strength', look.strength); f1('seed', 1);
    faces.forEach((face, i) => {
      const f = faceFrame(face, w, h);
      f4(`eyes[${i}]`, ...f.eyes[0], ...f.eyes[1]); f4(`frames[${i}]`, ...f.origin, ...f.axis);
      f4(`dims[${i}]`, f.halfWidth, f.height, f.eyeRadius, f.noseRadius); f4(`mouths[${i}]`, ...f.mouth[0], ...f.mouth[1]);
      gl.uniform3f(this.at(`noses[${i}]`), ...f.nose, f.mouthRadius);
    });
    const v = look.v, own = { exposure: v.exposure * 0.9, contrast: v.contrast * 0.8, saturation: v.saturation, warmth: v.warmth, tint: v.tint, fade: v.fade * 0.25 };
    [own, look.filter.g].forEach((g, i) => {
      f4(`tone[${i}]`, g.exposure ?? 0, g.contrast ?? 0, g.saturation ?? 0, g.warmth ?? 0);
      gl.uniform2f(this.at(`more[${i}]`), g.fade ?? 0, g.tint ?? 0);
      gl.uniform3f(this.at(`lo[${i}]`), ...(g.lo ?? [0, 0, 0])); gl.uniform3f(this.at(`hi[${i}]`), ...(g.hi ?? [0, 0, 0]));
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The photo point (0..1) shown at output point `p` (0..1), through every reshape. */
  sourceOf(look, p) {
    const { gl, canvas } = this, side = Math.max(canvas.width, canvas.height), out = new Uint8Array(4);
    this.render(look, side, 1);
    gl.readPixels(Math.min(canvas.width - 1, Math.max(0, p[0] * canvas.width | 0)), Math.min(canvas.height - 1, Math.max(0, canvas.height - 1 - (p[1] * canvas.height | 0))), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    this.render(look, side);
    return [(out[0] * 256 + out[1]) / 65535, (out[2] * 256 + out[3]) / 65535];
  }

  /** A 2D copy of the edited photo. */
  picture(look, side = PHOTO_SIDE, options) {
    this.render(look, side);
    const c = newCanvas(this.canvas.width, this.canvas.height);
    c.getContext('2d', options).drawImage(this.canvas, 0, 0);
    return c;
  }

  /** Draws once from another copy of the same photo, `w` x `h` pixels large. `sent` is called when that copy is no longer needed. */
  largePicture(photo, look, [w, h], sent) {
    const own = { photo: this.photo, width: this.width, height: this.height };
    if (this.lost) throw new Error('webgl lost');
    const small = this.picture(look, 256);
    try {
      if (photo !== own.photo) { this.photo = photo; this.upload(); }
      sent(); Object.assign(this, { width: w, height: h });
      for (const willReadFrequently of [false, true]) { // The second time without graphics memory for the copy.
        const c = this.picture(look, Infinity, { willReadFrequently });
        if (!this.lost && this.gl.drawingBufferWidth === this.canvas.width && this.gl.drawingBufferHeight === this.canvas.height && !blank(c, small)) return c;
        console.warn('Empty picture', c.width, c.height);
        c.width = c.height = this.canvas.width = this.canvas.height = 1;
      }
      throw new Error('The large picture came out empty');
    } finally {
      Object.assign(this, own); this.canvas.width = this.canvas.height = 1; // The next draw sets the size again.
      if (photo !== own.photo) this.upload();
    }
  }

  /** Square crop around the first face. */
  thumbnail(look) {
    this.render(look, 260);
    const { width: w, height: h } = this.canvas, f = this.faces[0] && faceFrame(this.faces[0], w, h), c = newCanvas(144, 144);
    const s = Math.min(w, h, f ? Math.max(f.halfWidth * 3.6, 60) : Infinity), at = (v, max) => Math.min(Math.max(v - s / 2, 0), max - s);
    const [cx, cy] = f ? [f.origin[0] + f.down[0] * f.height * 0.2, f.origin[1] + f.down[1] * f.height * 0.2] : [w / 2, h * 0.4];
    c.getContext('2d').drawImage(this.canvas, at(cx, w), at(cy, h), s, s, 0, 0, 144, 144);
    return c;
  }
}
