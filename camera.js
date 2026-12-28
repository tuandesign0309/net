// The camera with beauty tools and filters already on. Every preview frame runs through the same
// drawing code as the editor, so the photo opens there looking the way it did here.
import { Engine, effective } from './engine.js';
import { TABS, FILTERS, LOOKS, ICONS, newEdits } from './data.js';
import { watchFaces, segment, onProgress } from './detector.js';

const $ = id => document.getElementById(id), icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const RATIOS = [['3:4', 3 / 4], ['1:1', 1], ['9:16', 9 / 16]], TIMERS = [0, 3, 10], SHOT_SIDE = 2560;
const TOOLS = {
  f: ['smooth', 'brighten', 'slim', 'eyes', 'nose', 'jaw', 'chin', 'dark', 'eyeLight', 'teeth', 'lip', 'blush', 'brow', 'contour'],
  m: ['smooth', 'brighten', 'dark', 'matte', 'slim', 'jaw', 'nose', 'brow', 'contour', 'beard', 'goatee', 'shave', 'lip'],
};
const START = { f: { smooth: 0.5, brighten: 0.25, dark: 0.3, slim: 0.2, eyes: 0.15 }, m: { smooth: 0.3, dark: 0.3, matte: 0.3 } };
// Which mask each tool needs, so frames do not pay for makeup that is off.
const NEEDS = { lip: ['lips'], blush: ['blush'], shadow: ['shadow'], liner: ['liner'], lash: ['lash'], brow: ['brow'], lens: ['lens', 'eyeball'], eyeLight: ['eyeball'],
  teeth: ['teeth'], dark: ['under'], contour: ['contour'], glow: ['shine'], beard: ['areas', 'hairs'], goatee: ['areas', 'hairs'], shave: ['areas'] };
const definition = (key, who) => TABS.filter(t => !t.who || t.who === who).flatMap(t => t.tools ?? []).flatMap(t => t.items ?? [t]).find(t => t.key === key);
// Background blur, named after the lens openings that give about as much of it.
const STOPS = [['Tắt', 0], ['f/1.4', 1], ['f/2', 0.8], ['f/2.8', 0.6], ['f/4', 0.42], ['f/5.6', 0.27], ['f/8', 0.15]];
const PHONE = window.XinhApp, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), sleep = ms => new Promise(r => setTimeout(r, ms));
const times = z => `${(Math.round(z * 10) / 10).toLocaleString('vi')}x`;
const GROUPS = [...new Set(FILTERS.map(f => f.group).filter(Boolean))];

const newCanvas = () => document.createElement('canvas');
const fresh = who => { const e = newEdits(); return { ...e, who, v: { ...e.v, ...START[who] } }; };

export class Camera {
  /** `ui` lends the app's buttons and sliders. `onShot(canvas, edits)` gets the raw photo and what to draw on it,
   *  and the camera goes on. `full()` tells whether earlier photos still wait to be saved. */
  constructor({ ui, onShot, full, onClose, onNative }) {
    Object.assign(this, { ui, onShot, full, grid: true, flash: false, zoom: 1, aim: 1, hard: 1, light: 0, tab: 'beauty', key: 'smooth', group: GROUPS[0], facing: 'user', ratio: 0, timer: 0, edits: fresh('f'), side: 960, slow: 0, thumbs: {}, last: [] });
    try {
      const s = JSON.parse(localStorage.getItem('camera'));
      if (s) { const e = newEdits(), who = s.who === 'm' ? 'm' : 'f'; this.edits = { ...e, who, v: { ...e.v, ...s.v }, look: LOOKS.find(l => l.id === s.look)?.id ?? 'none', filter: FILTERS.find(f => f.id === s.filter)?.id ?? 'none', lookStrength: s.lookStrength ?? 0.8, filterStrength: s.filterStrength ?? 0.8 }; this.ratio = RATIOS[s.ratio] ? s.ratio : 0; this.facing = s.facing === 'environment' ? 'environment' : 'user'; this.grid = s.grid !== false; }
    } catch { /* First time, or storage is off. */ }
    this.photo = newCanvas(); this.small = newCanvas(); this.video = $('camVideo');
    for (const [id, name] of [['camClose', 'close'], ['camFlip', 'swap'], ['camGridKey', 'grid'], ['camLight', 'bolt']]) $(id).innerHTML = icon(name);
    $('camClose').onclick = () => { this.close(); onClose(); };
    $('camGridKey').onclick = () => { this.grid = !this.grid; this.keep(); this.header(); };
    $('camLight').onclick = () => { if (!this.stream) return; this.flash = !this.flash; this.header(); this.lamp(); };
    $('camFlip').onclick = () => { if (this.starting) return; this.facing = this.facing === 'user' ? 'environment' : 'user'; this.keep(); this.start(); };
    $('camRatio').onclick = () => { this.ratio = (this.ratio + 1) % RATIOS.length; this.keep(); this.header(); };
    $('camTimer').onclick = () => { this.timer = (this.timer + 1) % TIMERS.length; this.header(); };
    $('camWho').onclick = () => { const who = this.edits.who === 'f' ? 'm' : 'f'; this.edits = { ...fresh(who), filter: this.edits.filter, filterStrength: this.edits.filterStrength }; this.key = 'smooth'; this.keep(); this.header(); this.panel(); };
    $('camShoot').onclick = () => this.shutter();
    this.gestures();
    $('camRetry').onclick = () => this.start(); $('camNative').onclick = () => { this.close(); onNative(); };
    document.addEventListener('visibilitychange', () => { if (!this.open) return; if (document.hidden) this.stop(); else this.start(); });
  }
  keep() { const { edits: e, ratio, facing } = this; try { localStorage.setItem('camera', JSON.stringify({ who: e.who, v: e.v, look: e.look, filter: e.filter, lookStrength: e.lookStrength, filterStrength: e.filterStrength, ratio, facing, grid: this.grid })); } catch { /* Not kept. */ } }

  show() { this.open = true; this.header(); this.panel(); return this.start(); }
  close() { this.open = false; this.stop(); }
  stop() {
    this.next = false;
    clearInterval(this.count); this.count = null; $('camCount').hidden = true;
    this.run = (this.run ?? 0) + 1; this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; this.video.srcObject = null;
  }
  async start() {
    this.stop();
    const run = this.run; this.starting = true; $('camFail').hidden = true; $('camView').classList.add('wait');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: this.facing, width: { ideal: this.modest ? 1280 : 2560 }, height: { ideal: this.modest ? 960 : 1920 }, frameRate: { ideal: 30 } } });
      if (run !== this.run) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream; this.video.srcObject = stream; await this.video.play();
      this.engine ??= new Engine($('camView'));
      this.track = stream.getVideoTracks()[0]; this.can = this.track.getCapabilities?.() ?? {}; this.hard = this.zoom = this.aim = 1; this.drawn = null; this.told = {}; this.turning = this.pinching = false; this.light = 0; this.scene = null; this.zoomKeys(); this.header(); $('camFocus').hidden = true;
      this.watch(run); if (this.flash && this.facing !== 'user') this.lamp();
      this.last = []; this.thumbs = {}; this.finder(); this.loop(run);
    } catch (error) {
      if (run !== this.run) return;
      console.error(error); this.stop();
      $('camFailText').textContent = error.name === 'NotAllowedError' ? 'App chưa được phép dùng camera. Hãy bấm Thử lại rồi chọn Cho phép.' : error.name === 'NotFoundError' ? 'Không thấy camera trên máy này.' : 'Chưa mở được camera. Hãy đóng app khác đang dùng camera rồi thử lại.';
      $('camFail').hidden = false;
    } finally { this.starting = false; }
  }
  /** The face tool is a download the first time, so the picture shows before it is ready. */
  async finder() {
    if (this.find) return;
    const say = text => { $('camHint').textContent = text; $('camHint').hidden = !text; }, stop = onProgress(p => say(p < 1 ? `Đang tải công cụ làm đẹp ${Math.round(p * 100)}%` : 'Đang chuẩn bị làm đẹp'));
    try { this.find = await watchFaces(); say(''); if (this.open) this.panel(); }
    catch (error) { console.error(error); say('Chưa tải được công cụ làm đẹp. Bộ lọc vẫn dùng được.'); }
    finally { stop(); }
  }

  /** Some phones start the camera and then send only black. A smaller picture is tried once, and after that the person is told. */
  watch(run) {
    clearTimeout(this.guard);
    const black = canvas => {
      const g = (this.probe ??= newCanvas()).getContext('2d', { willReadFrequently: true });
      g.canvas.width = g.canvas.height = 16; g.drawImage(canvas, 0, 0, 16, 16);
      return g.getImageData(0, 0, 16, 16).data.every((v, i) => i % 4 === 3 || v < 3);
    };
    this.guard = setTimeout(() => {
      if (run !== this.run) return;
      const none = !this.photo.width || $('camView').classList.contains('wait'), dark = none || black(this.photo);
      if (!dark && !black($('camView'))) return;
      if (dark && !this.modest) { this.modest = true; return this.start(); }
      const { videoWidth: w, videoHeight: h } = this.video;
      $('camHint').textContent = `Camera chưa cho hình. Bạn chụp màn hình này gửi Claude: ${none ? 'A' : dark ? 'B' : 'C'} ${w}x${h}`; $('camHint').hidden = false;
    }, 3500);
  }

  // ---- Zoom, focus and light
  get range() { const { min, max } = this.can.zoom ?? {}; return max > 1 ? [Math.min(1, min), Math.min(10, max)] : [1, 5]; }
  /** `aim` is where the fingers or a button want to be; the picture glides there, see `glide`. */
  setZoom(z) { this.aim = clamp(z, ...this.range); this.zoomKeys(); }
  get lenses() { const [min, max] = this.range; return this.can.zoom?.max > 1 ? [...(min < 1 ? [min] : []), ...[1, 2, 5].filter(s => s <= max)] : [1]; }
  /** iOS sets the whole camera up again for each zoom value, which stutters. So the picture itself is enlarged while
   *  zooming, and the camera only changes to the nearest step below: when the fingers rest, or when a wider view is needed. */
  settle() {
    if (this.turning) return;
    const want = this.lenses.findLast(s => s <= this.aim + 0.001) ?? this.lenses[0], { track, run } = this;
    if (want === this.hard || (want > this.hard && this.moving)) return;
    this.turning = true; // Frames from the change itself would jump, so the last picture stays for a moment.
    this.tell({ zoom: want }).then(() => sleep(90)).then(() => { this.hard = want; }, () => { this.can = { ...this.can, zoom: null }; this.hard = 1; this.aim = this.zoom = Math.max(1, this.zoom); })
      .finally(() => { if (run === this.run && track === this.track) this.turning = false; });
  }
  /** Zoom and light always go together: each request replaces the one before. */
  tell(part) { this.told = { ...this.told, ...part }; return this.track.applyConstraints({ advanced: [this.told] }); }
  get moving() { return this.pinching || Math.abs(this.aim - this.zoom) > 0.004 * this.zoom; }
  /** Runs on every screen refresh, more often than new pictures can be drawn. */
  glide() {
    if (this.zoom !== this.aim) { const step = (this.aim - this.zoom) * (this.pinching ? 0.5 : 0.22); this.zoom = Math.abs(step) < 0.001 * this.zoom ? this.aim : this.zoom + step; }
    this.settle();
    const more = Math.max(1, Math.max(1, this.zoom / this.hard) * this.hard / (this.drawn ?? this.zoom)), view = $('camView').style;
    if (more > 1.002 && !this.turning) { const edge = (50 * (1 - 1 / more)).toFixed(3); view.transform = `scale(${more.toFixed(4)})`; view.clipPath = `inset(${edge}%)`; } else if (view.transform) view.transform = view.clipPath = '';
  }
  /** The light on the back stays on while chosen, so its effect is seen before the shot. */
  async lamp() {
    const { track, run } = this, say = text => { $('camHint').textContent = text; $('camHint').hidden = false; clearTimeout(this.waitTimer); this.waitTimer = setTimeout(() => { $('camHint').hidden = true; }, 2600); };
    if (this.facing === 'user') { if (this.flash) say('Màn hình sẽ loé sáng khi chụp'); return; }
    let why = this.can.torch ? '' : 'không có đèn';
    for (let k = 0; k < 2 && !why; k++) {
      try { if (k) { await this.tell({ torch: !this.flash }); await sleep(150); } await this.tell({ torch: this.flash }); } catch (error) { console.error(error); why = error.name; }
      await sleep(350); if (run !== this.run) return;
      if (!!track.getSettings().torch === this.flash) return;
    }
    if (this.flash) { this.flash = false; this.header(); say(`Chưa bật được đèn (${why || 'máy không trả lời'})`); }
  }
  zoomKeys() {
    const [min, max] = this.range, stops = [...(min < 1 ? [min] : []), 1, 2, ...(max >= 5 && this.facing !== 'user' ? [5] : [])], near = stops.findLast(s => this.aim >= s - 0.05) ?? stops[0];
    $('camZoom').replaceChildren(...stops.map(s => this.ui.button('', times(s === near ? this.aim : s), () => this.setZoom(s), s === near)));
  }
  gestures() {
    const view = $('camView'), down = new Map(); let pinch = null, start = null;
    const gap = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    view.onpointerdown = e => {
      view.setPointerCapture(e.pointerId); down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 2) { pinch = { gap: gap(), zoom: this.zoom }; this.pinching = true; start = null; } else start = down.size === 1 ? { x: e.clientX, y: e.clientY, light: this.light, moved: false } : null;
    };
    view.onpointermove = e => {
      if (!down.has(e.pointerId)) return;
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && down.size === 2) return this.setZoom(pinch.zoom * gap() / Math.max(20, pinch.gap));
      if (!start) return;
      const dy = start.y - e.clientY;
      if (!start.moved && Math.hypot(e.clientX - start.x, dy) > 10) { start.moved = true; start.y = e.clientY; return; }
      if (start.moved && !$('camFocus').hidden) this.setLight(start.light + dy / 160);
    };
    view.onpointerup = e => { const tap = start && !start.moved && down.size === 1; down.delete(e.pointerId); if (down.size < 2) { pinch = null; this.pinching = false; } start = null; if (tap) this.focus(e.clientX, e.clientY); };
    view.onpointercancel = e => { down.delete(e.pointerId); pinch = start = null; this.pinching = false; };
  }
  ring() { $('camFocus').hidden = false; clearTimeout(this.ringTimer); this.ringTimer = setTimeout(() => { $('camFocus').hidden = true; }, 3000); }
  /** Focuses and measures the light where the person touched the picture. */
  async focus(x, y) {
    const box = $('camView').getBoundingClientRect(), stage = $('camStage').getBoundingClientRect(), px = clamp((x - box.left) / box.width, 0, 1), py = clamp((y - box.top) / box.height, 0, 1);
    if (!this.stream || !this.part) return;
    $('camFocus').style.left = `${x - stage.left}px`; $('camFocus').style.top = `${y - stage.top}px`; $('camFocus').hidden = true; void $('camFocus').offsetWidth; this.ring();
    const { sx, sy, sw, sh, w, h } = this.part, u = (sx + (this.facing === 'user' ? 1 - px : px) * sw) / w, v = (sy + py * sh) / h, { can, track } = this;
    this.ownLight = false; this.setLight(0);
    if (PHONE?.focus && await PHONE.focus(this.facing === 'user', u, v).catch(() => 'no') === '') { this.ownLight = true; return; }
    if (can.pointsOfInterest || can.focusMode?.includes('single-shot')) {
      const set = { pointsOfInterest: [{ x: u, y: v }], ...(can.focusMode?.includes('single-shot') && { focusMode: 'single-shot' }), ...(can.exposureMode?.includes('continuous') && { exposureMode: 'continuous' }) };
      try { await track.applyConstraints({ advanced: [set] }); if (can.pointsOfInterest) return; } catch (error) { console.warn(error); }
    }
    // Without a way to tell the camera, at least the brightness follows the touched spot.
    const { photo } = this, r = Math.round(photo.width * 0.06), g = this.spot ??= newCanvas().getContext('2d', { willReadFrequently: true });
    g.canvas.width = g.canvas.height = 8; g.drawImage(photo, clamp(px * photo.width - r, 0, photo.width - 2 * r), clamp(py * photo.height - r, 0, photo.height - 2 * r), 2 * r, 2 * r, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    this.setLight(clamp(Math.log2(0.5 / Math.max(0.04, sum / 64 / 255)) * 0.35, -0.5, 0.5));
  }
  /** -1 to 1. The camera itself does it where the app allows that, otherwise the picture is made lighter or darker. */
  setLight(value) {
    this.light = clamp(value, -1, 1); $('camFocus').style.setProperty('--light', `${-this.light * 34}px`); if (!$('camFocus').hidden) this.ring();
    if (this.ownLight) PHONE.expose(this.facing === 'user', this.light * 2).catch(() => {});
  }
  /** What to draw: the chosen tools plus the brightness set by touch. */
  get wanted() { const { edits: e } = this; return this.light && !this.ownLight ? { ...e, v: { ...e.v, exposure: clamp(e.v.exposure + this.light * 0.8, -1, 1) } } : e; }

  /** Copies the current frame, cut to the chosen shape and mirrored like a mirror for the front camera. */
  grab(canvas, side) {
    const { videoWidth: w, videoHeight: h } = this.video, r = w > h ? 1 / RATIOS[this.ratio][1] : RATIOS[this.ratio][1], closer = Math.max(1, this.zoom / this.hard), sw = Math.min(w, h * r) / closer, sh = sw / r, k = Math.min(1, side / Math.max(sw, sh));
    const cw = Math.round(sw * k), ch = Math.round(sh * k), g = canvas.getContext('2d');
    this.part = { sx: (w - sw) / 2, sy: (h - sh) / 2, sw, sh, w, h };
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    g.imageSmoothingQuality = 'high'; g.setTransform(this.facing === 'user' ? -1 : 1, 0, 0, 1, this.facing === 'user' ? cw : 0, 0);
    g.drawImage(this.video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, cw, ch); g.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }
  loop(run) {
    let shown = -1, rest = 0;
    const tick = () => {
      if (run !== this.run) return;
      requestAnimationFrame(tick);
      this.glide();
      if (!this.video.videoWidth || this.video.currentTime === shown || this.turning) return; // No new frame yet.
      const from = performance.now();
      if (this.moving && from < rest) return; // Leaves time for the gliding between pictures.
      shown = this.video.currentTime;
      try { this.frame(); rest = performance.now() + (performance.now() - from); } catch (error) { if (!this.warned) console.error(error); this.warned = true; }
    };
    tick();
  }
  frame() {
    const from = performance.now(), { engine, photo, small } = this, look = this.look = effective(this.wanted);
    const quick = this.moving && this.drawn, before = this.drawn; // While zooming: fewer pixels, and the known faces grow along.
    this.grab(photo, quick ? 640 : this.side); this.drawn = Math.max(1, this.zoom / this.hard) * this.hard;
    const k = (this.side > 720 ? 288 : 256) / Math.max(photo.width, photo.height), w = Math.round(photo.width * k), h = Math.round(photo.height * k);
    if (small.width !== w || small.height !== h) { small.width = w; small.height = h; this.last = []; }
    const g = small.getContext('2d', { willReadFrequently: true }); g.drawImage(photo, 0, 0, w, h);
    const grow = this.drawn / before, faces = quick ? this.last = this.last.map(f => ({ ...f, m: f.m.map(p => p.map((v, c) => c < 2 ? 0.5 + (v - 0.5) * grow : v)) })) : this.steady(this.find?.(small) ?? []), need = new Set(Object.keys(NEEDS).filter(key => look.v[key] > 0).flatMap(key => NEEDS[key]));
    if (!look.v.bgBlur) this.scene = null;
    engine.live(photo, small, faces, need, this.side > 720 ? 1.5 : 1.25, this.scene);
    if (look.v.bgBlur && !quick) this.person();
    engine.render(look, Infinity);
    $('camView').classList.remove('wait'); this.place();
    if (!this.seen) { this.seen = true; if (this.tab !== 'beauty') this.panel(); }
    // An older phone gets a smaller preview rather than a stuttering one. The photo itself stays full size.
    if (!quick) this.slow = this.slow * 0.9 + (performance.now() - from) * 0.1;
    if (this.slow > 45 && this.side > 720) { this.side = 720; this.slow = 0; }
  }
  /** Finds the person a few times a second; the frames between use the last answer. */
  person() {
    if (this.finding || performance.now() - (this.found ?? 0) < Math.max(180, 3 * (this.cost ?? 0))) return;
    this.finding = true;
    const say = text => { $('camHint').textContent = text; $('camHint').hidden = !text; }, stop = this.parted ? () => {} : onProgress(p => say(p < 1 ? `Đang tải công cụ xoá phông ${Math.round(p * 100)}%` : 'Đang chuẩn bị xoá phông'));
    let from = 0;
    segment(this.small, () => { from = performance.now(); }).then(raw => {
      if (this.stream && raw.w && this.edits.v.bgBlur) this.scene = this.engine.setScene(raw);
      this.cost = performance.now() - from; if (!this.parted) say(''); this.parted = true;
    }, error => { console.error(error); say('Chưa tải được công cụ xoá phông.'); this.edits = { ...this.edits, v: { ...this.edits.v, bgBlur: 0 } }; this.panel(); })
      .finally(() => { stop(); this.finding = false; this.found = performance.now(); });
  }
  /** Keeps the grid exactly over the picture. */
  place() {
    const v = $('camView'), g = $('camGrid'), at = [v.offsetLeft, v.offsetTop, v.clientWidth, v.clientHeight].join();
    if (at === this.at) return;
    this.at = at; Object.assign(g.style, { left: `${v.offsetLeft}px`, top: `${v.offsetTop}px`, width: `${v.clientWidth}px`, height: `${v.clientHeight}px` });
  }
  /** Landmarks tremble by a pixel or so. Small moves are averaged and large ones followed at once. */
  steady(faces) {
    const { width: w, height: h } = this.small;
    this.last = faces.map(f => {
      const near = this.last.find(o => Math.hypot((o.m[1][0] - f.m[1][0]) * w, (o.m[1][1] - f.m[1][1]) * h) < 24);
      if (!near) return f;
      const move = f.m.reduce((s, p, i) => s + Math.hypot((p[0] - near.m[i][0]) * w, (p[1] - near.m[i][1]) * h), 0) / f.m.length, a = Math.min(1, 0.35 + move * 0.5);
      return { ...f, m: f.m.map((p, i) => p.map((v, c) => near.m[i][c] + (v - near.m[i][c]) * a)) };
    });
    return this.last;
  }

  shutter() {
    if (this.count) { clearInterval(this.count); this.count = null; $('camCount').hidden = true; return; }
    if (!this.stream || !this.video.videoWidth) return;
    let left = TIMERS[this.timer];
    if (!left) return this.shoot();
    $('camCount').textContent = left; $('camCount').hidden = false;
    this.count = setInterval(() => { left--; if (left) { $('camCount').textContent = left; return; } clearInterval(this.count); this.count = null; $('camCount').hidden = true; this.shoot(); }, 1000);
  }
  async shoot() {
    if (this.shooting) { this.next = true; return; } // A quick second tap waits its turn.
    if (this.full()) { $('camHint').textContent = 'Đang lưu ảnh, bạn chờ một chút'; $('camHint').hidden = false; clearTimeout(this.waitTimer); this.waitTimer = setTimeout(() => { $('camHint').hidden = true; }, 1500); return; }
    this.shooting = true;
    const { flash, facing } = this, screen = flash && facing === 'user';
    try {
      // The camera needs a moment to adjust to the light of the screen.
      if (screen) { $('camFlash').hidden = false; await sleep(450); }
      if (!this.stream) return;
      const canvas = this.grab(newCanvas(), SHOT_SIDE), edits = structuredClone(this.wanted), small = newCanvas(), k = 160 / Math.max($('camView').width, $('camView').height);
      small.width = $('camView').width * k; small.height = $('camView').height * k; small.getContext('2d').drawImage($('camView'), 0, 0, small.width, small.height);
      this.onShot(canvas, edits, small);
      if (!screen) { $('camFlash').hidden = false; await sleep(70); }
    } finally { $('camFlash').hidden = true; this.shooting = false; }
    if (this.next) { this.next = false; if (this.stream) this.shoot(); }
  }

  header() {
    $('camRatio').textContent = RATIOS[this.ratio][0]; $('camWho').textContent = this.edits.who === 'm' ? 'Nam' : 'Nữ';
    $('camTimer').innerHTML = icon('clock'); $('camTimer').append(TIMERS[this.timer] ? `${TIMERS[this.timer]}s` : '');
    for (const [id, on, name] of [['camGridKey', this.grid, 'Đường lưới'], ['camLight', this.flash, 'Đèn flash'], ['camTimer', TIMERS[this.timer] > 0]]) { $(id).classList.toggle('on', !!on); if (name) { $(id).setAttribute('aria-pressed', on); $(id).setAttribute('aria-label', name); } }
    $('camGrid').hidden = !this.grid;
    $('camTimer').setAttribute('aria-label', TIMERS[this.timer] ? `Hẹn giờ ${TIMERS[this.timer]} giây` : 'Hẹn giờ đang tắt');
  }
  set(part) { this.edits = { ...this.edits, ...part }; }
  thumb(key, edits) {
    if (!this.seen || !this.stream) return null;
    return this.thumbs[key] ??= this.engine.thumbnail(effective(edits));
  }
  panel() {
    const { ui: { el, button, slider, row }, edits: e } = this, done = () => this.keep(), pick = part => { this.set(part); this.keep(); this.panel(); };
    const card = (key, title, on, preview, act) => { const b = button('card', '', act, on), t = this.thumb(key, preview); b.append(t ?? el('i'), title); return b; };
    let top, body, chips = [];
    if (this.tab === 'beauty') {
      const d = definition(this.key, e.who);
      top = slider(d.title, e.v[d.key], d.two, v => this.set({ v: { ...this.edits.v, [d.key]: v } }), () => { done(); this.panel(); }); top.prepend(el('span', '', d.title));
      const tool = (title, name, act, on, used) => { const b = button('tool', '', act, on); b.innerHTML = icon(name); b.append(title); b.classList.toggle('used', !!used); return b; };
      body = row('', tool('Bỏ hết', 'close', () => pick({ v: newEdits().v })), ...TOOLS[e.who].map(key => { const t = definition(key, e.who); return tool(t.title, t.icon || 'face', () => { this.key = key; pick(t.start && !e.v[key] ? { v: { ...e.v, [key]: t.start } } : {}); }, this.key === key, e.v[key]); }));
    } else if (this.tab === 'blur') {
      const now = STOPS.reduce((a, s) => Math.abs(s[1] - e.v.bgBlur) < Math.abs(a[1] - e.v.bgBlur) ? s : a);
      top = el('p', 'note', 'Số f càng nhỏ, phông nền càng mờ');
      body = row('chips stops', ...STOPS.map(s => button('chip', s[0], () => pick({ v: { ...e.v, bgBlur: s[1] } }), s === now)));
    } else if (this.tab === 'look') {
      top = e.look === 'none' ? el('p', 'note', 'Chạm một kiểu để áp dụng') : slider('Độ mạnh', e.lookStrength, false, v => this.set({ lookStrength: v }), done);
      body = row('cards', ...LOOKS.filter(l => l.id === 'none' || l.who === e.who).map(l => card('l' + l.id, l.title, e.look === l.id, { ...newEdits(), who: e.who, look: l.id }, () => pick({ look: l.id }))));
    } else {
      top = e.filter === 'none' ? el('p', 'note', 'Chạm một bộ lọc để áp dụng') : slider('Độ đậm', e.filterStrength, false, v => this.set({ filterStrength: v }), done);
      body = row('cards', ...FILTERS.filter(f => !f.group || f.group === this.group).map(f => card('f' + f.id, f.title, e.filter === f.id, { ...newEdits(), filter: f.id }, () => pick({ filter: f.id }))));
      chips = [row('chips', ...GROUPS.map(g => button('chip', g, () => { this.group = g; this.panel(); }, g === this.group)))];
    }
    const folded = this.folded;
    $('camPanel').replaceChildren(...(folded ? [] : [top, body, ...chips]), el('nav', 'camTabs', ...[['beauty', 'Làm đẹp'], ['look', 'Phong cách'], ['filter', 'Bộ lọc'], ['blur', 'Xoá phông']].map(([id, title]) => button('', title, () => { this.folded = this.tab === id && !folded; this.tab = id; if (id === 'filter') this.group = FILTERS.find(f => f.id === this.edits.filter).group || this.group; this.panel(); }, this.tab === id && !folded))));
  }
}
