// The camera with beauty tools and filters already on. Every preview frame runs through the same
// drawing code as the editor, so the photo opens there looking the way it did here.
import { Engine, effective } from './engine.js';
import { TABS, FILTERS, LOOKS, ICONS, newEdits } from './data.js';
import { watchFaces, onProgress } from './detector.js';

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
const GROUPS = [...new Set(FILTERS.map(f => f.group).filter(Boolean))];

const newCanvas = () => document.createElement('canvas');
const fresh = who => { const e = newEdits(); return { ...e, who, v: { ...e.v, ...START[who] } }; };

export class Camera {
  /** `ui` lends the app's buttons and sliders. `onShot(canvas, edits)` gets the raw photo and what to draw on it. */
  constructor({ ui, onShot, onClose, onPick, onNative }) {
    Object.assign(this, { ui, onShot, tab: 'beauty', key: 'smooth', group: GROUPS[0], facing: 'user', ratio: 0, timer: 0, edits: fresh('f'), side: 960, slow: 0, thumbs: {}, last: [] });
    try {
      const s = JSON.parse(localStorage.getItem('camera'));
      if (s) { const e = newEdits(), who = s.who === 'm' ? 'm' : 'f'; this.edits = { ...e, who, v: { ...e.v, ...s.v }, look: LOOKS.find(l => l.id === s.look)?.id ?? 'none', filter: FILTERS.find(f => f.id === s.filter)?.id ?? 'none', lookStrength: s.lookStrength ?? 0.8, filterStrength: s.filterStrength ?? 0.8 }; this.ratio = RATIOS[s.ratio] ? s.ratio : 0; this.facing = s.facing === 'environment' ? 'environment' : 'user'; }
    } catch { /* First time, or storage is off. */ }
    this.photo = newCanvas(); this.small = newCanvas(); this.video = $('camVideo');
    for (const [id, name] of [['camClose', 'close'], ['camFlip', 'swap'], ['camPick', 'picture']]) $(id).innerHTML = icon(name);
    $('camClose').onclick = () => { this.close(); onClose(); };
    $('camPick').onclick = () => { this.close(); onPick(); };
    $('camFlip').onclick = () => { if (this.starting) return; this.facing = this.facing === 'user' ? 'environment' : 'user'; this.keep(); this.start(); };
    $('camRatio').onclick = () => { this.ratio = (this.ratio + 1) % RATIOS.length; this.keep(); this.header(); };
    $('camTimer').onclick = () => { this.timer = (this.timer + 1) % TIMERS.length; this.header(); };
    $('camWho').onclick = () => { const who = this.edits.who === 'f' ? 'm' : 'f'; this.edits = { ...fresh(who), filter: this.edits.filter, filterStrength: this.edits.filterStrength }; this.key = 'smooth'; this.keep(); this.header(); this.panel(); };
    $('camShoot').onclick = () => this.shutter();
    $('camView').onclick = () => { $('camPanel').hidden = !$('camPanel').hidden; };
    $('camRetry').onclick = () => this.start(); $('camNative').onclick = () => { this.close(); onNative(); };
    document.addEventListener('visibilitychange', () => { if (!this.open) return; if (document.hidden) this.stop(); else this.start(); });
  }
  keep() { const { edits: e, ratio, facing } = this; try { localStorage.setItem('camera', JSON.stringify({ who: e.who, v: e.v, look: e.look, filter: e.filter, lookStrength: e.lookStrength, filterStrength: e.filterStrength, ratio, facing })); } catch { /* Not kept. */ } }

  show() { this.open = true; $('camPanel').hidden = false; this.header(); this.panel(); return this.start(); }
  close() { this.open = false; this.stop(); }
  stop() {
    clearInterval(this.count); this.count = null; $('camCount').hidden = true;
    this.run = (this.run ?? 0) + 1; this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; this.video.srcObject = null;
  }
  async start() {
    this.stop();
    const run = this.run; this.starting = true; $('camFail').hidden = true; $('camView').classList.add('wait');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: this.facing, width: { ideal: 2560 }, height: { ideal: 1920 }, frameRate: { ideal: 30 } } });
      if (run !== this.run) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream; this.video.srcObject = stream; await this.video.play();
      this.engine ??= new Engine($('camView'));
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

  /** Copies the current frame, cut to the chosen shape and mirrored like a mirror for the front camera. */
  grab(canvas, side) {
    const { videoWidth: w, videoHeight: h } = this.video, r = w > h ? 1 / RATIOS[this.ratio][1] : RATIOS[this.ratio][1], sw = Math.min(w, h * r), sh = sw / r, k = Math.min(1, side / Math.max(sw, sh));
    const cw = Math.round(sw * k), ch = Math.round(sh * k), g = canvas.getContext('2d');
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    g.imageSmoothingQuality = 'high'; g.setTransform(this.facing === 'user' ? -1 : 1, 0, 0, 1, this.facing === 'user' ? cw : 0, 0);
    g.drawImage(this.video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, cw, ch); g.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }
  loop(run) {
    let shown = -1;
    const tick = () => {
      if (run !== this.run) return;
      requestAnimationFrame(tick);
      if (!this.video.videoWidth || this.video.currentTime === shown) return; // No new frame yet.
      shown = this.video.currentTime;
      try { this.frame(); } catch (error) { if (!this.warned) console.error(error); this.warned = true; }
    };
    tick();
  }
  frame() {
    const from = performance.now(), { engine, photo, small } = this, look = this.look = effective(this.edits);
    this.grab(photo, this.side);
    const k = (this.side > 720 ? 288 : 256) / Math.max(photo.width, photo.height), w = Math.round(photo.width * k), h = Math.round(photo.height * k);
    if (small.width !== w || small.height !== h) { small.width = w; small.height = h; this.last = []; }
    const g = small.getContext('2d', { willReadFrequently: true }); g.drawImage(photo, 0, 0, w, h);
    const faces = this.steady(this.find?.(small) ?? []), need = new Set(Object.keys(NEEDS).filter(key => look.v[key] > 0).flatMap(key => NEEDS[key]));
    engine.live(photo, small, faces, need, this.side > 720 ? 1.5 : 1.25);
    engine.render(look, Infinity);
    $('camView').classList.remove('wait');
    if (!this.seen) { this.seen = true; if (this.tab !== 'beauty') this.panel(); }
    // An older phone gets a smaller preview rather than a stuttering one. The photo itself stays full size.
    this.slow = this.slow * 0.9 + (performance.now() - from) * 0.1;
    if (this.slow > 55 && this.side > 720) { this.side = 720; this.slow = 0; }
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
    const canvas = this.grab(newCanvas(), SHOT_SIDE);
    $('camFlash').hidden = false; await new Promise(r => setTimeout(r, 90)); $('camFlash').hidden = true;
    this.close(); this.onShot(canvas, structuredClone(this.edits));
  }

  header() {
    $('camRatio').textContent = RATIOS[this.ratio][0]; $('camWho').textContent = this.edits.who === 'm' ? 'Nam' : 'Nữ';
    $('camTimer').innerHTML = icon('clock'); $('camTimer').append(TIMERS[this.timer] ? `${TIMERS[this.timer]} giây` : 'Tắt'); $('camTimer').setAttribute('aria-label', TIMERS[this.timer] ? `Hẹn giờ ${TIMERS[this.timer]} giây` : 'Hẹn giờ đang tắt');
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
    } else if (this.tab === 'look') {
      top = e.look === 'none' ? el('p', 'note', 'Chạm một kiểu để áp dụng') : slider('Độ mạnh', e.lookStrength, false, v => this.set({ lookStrength: v }), done);
      body = row('cards', ...LOOKS.filter(l => l.id === 'none' || l.who === e.who).map(l => card('l' + l.id, l.title, e.look === l.id, { ...newEdits(), who: e.who, look: l.id }, () => pick({ look: l.id }))));
    } else {
      top = e.filter === 'none' ? el('p', 'note', 'Chạm một bộ lọc để áp dụng') : slider('Độ đậm', e.filterStrength, false, v => this.set({ filterStrength: v }), done);
      body = row('cards', ...FILTERS.filter(f => !f.group || f.group === this.group).map(f => card('f' + f.id, f.title, e.filter === f.id, { ...newEdits(), filter: f.id }, () => pick({ filter: f.id }))));
      chips = [row('chips', ...GROUPS.map(g => button('chip', g, () => { this.group = g; this.panel(); }, g === this.group)))];
    }
    $('camPanel').replaceChildren(top, body, ...chips, el('nav', 'camTabs', ...[['beauty', 'Làm đẹp'], ['look', 'Phong cách'], ['filter', 'Bộ lọc']].map(([id, title]) => button('', title, () => { this.tab = id; if (id === 'filter') this.group = FILTERS.find(f => f.id === this.edits.filter).group || this.group; this.panel(); }, this.tab === id))));
  }
}
