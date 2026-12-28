import { Engine, effective, resized, PHOTO_SIDE } from './engine.js';
import { TABS, FILTERS, LOOKS, SCENES, STICKERS, FONTS, INKS, FRAMES, ICONS, KEYS, newEdits } from './data.js';
import { detectFaces, segment, prepare, onProgress } from './detector.js';
import { analyse, PARTS } from './auto.js';
import { NETWORKS, forNetwork, fitting, scaled, sharpened, atFullSize } from './export.js';
import * as ops from './ops.js';
import { drawObjects, corners, hit } from './overlay.js';
import { Collage, RATIOS } from './collage.js';
import { Camera } from './camera.js';
import { Shots } from './shots.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// `base` is the photo after pixel edits; `edits` is everything drawn on top of it.
const AUTO = { kind: 'auto', id: 'auto', title: 'Làm đẹp 1 chạm' };
let autoBases = null; // the photo without and with its blemishes, to switch between
let first = null; // the photo as it was opened, or null for a draft whose original is still to be read
let engine, base = null, edits = newEdits(), committed = null, past = [], future = [];
let tab = 'look', tool = null, before = null, sub = '', thumbs = {}, selected = null;
let zoom = { k: 1, x: 0, y: 0 }, fit = { w: 1, h: 1 }, busy = 0, comparing = false, saved = true, frame = 0;
let downloads = null, resultURL = '', resultBlob = null, collage = null, doneFrom = 'editor', brushSize = 0.35, ink = INKS[2], detectorFailed = false;

// ---- Small helpers
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
function button(cls, label, act, pressed) {
  const b = el('button', cls);
  if (label instanceof Node) b.append(label); else b.textContent = label;
  if (pressed !== undefined) b.setAttribute('aria-pressed', pressed);
  b.onclick = act;
  return b;
}
const row = (cls, ...kids) => { const r = el('div', `row ${cls}`, ...kids); requestAnimationFrame(() => r.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' })); return r; };
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => { $('toast').hidden = true; }, 3200); }
async function working(text, act) {
  busy++; $('busyText').textContent = text; $('busy').hidden = false;
  const stop = onProgress(p => { $('busyText').textContent = p < 1 ? `Đang tải công cụ ${Math.round(p * 100)}%` : text; });
  try { await new Promise(r => setTimeout(r, 30)); return await act(); }
  finally { stop(); busy--; $('busy').hidden = !!busy === false; }
}
const show = id => { for (const m of document.querySelectorAll('main')) m.hidden = m.id !== id; trackBack(id); };

// ---- Android's Back button steps back inside the app. One extra history entry stands in for "not at home".
const ANDROID = /Android/i.test(navigator.userAgent);
let leaving = false;
function trackBack(id) {
  if (!ANDROID || window !== window.top) return;
  if (id !== 'home' && !history.state?.inside) history.pushState({ inside: true }, '');
  else if (id === 'home' && history.state?.inside && !leaving) { leaving = true; history.back(); }
}
addEventListener('popstate', () => {
  if (leaving) { leaving = false; const id = document.querySelector('main:not([hidden])').id; if (id !== 'home') trackBack(id); return; }
  if (!ANDROID || !$('home').hidden) return;
  history.pushState({ inside: true }, ''); // Still inside unless the step below goes home.
  const box = document.querySelector('dialog[open]');
  if (box) return box.close();
  if (busy) return;
  const id = document.querySelector('main:not([hidden])').id;
  $({ editor: tool ? 'cancel' : 'close', done: 'doneBack', cam: 'camClose', collage: 'collageClose' }[id]).click();
});

// ---- Draft: iOS reloads pages that sat in the background, so keep the work on this device.
const store = (() => {
  const open = () => new Promise((ok, no) => {
    const r = indexedDB.open('net', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('draft'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const run = async (mode, act) => {
    try {
      const db = await open();
      return await new Promise((ok, no) => {
        const t = db.transaction('draft', mode), r = act(t.objectStore('draft'));
        t.oncomplete = () => { db.close(); ok(r?.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); };
      });
    } catch { return undefined; } // Private browsing: the editor works without a draft.
  };
  return { get: k => run('readonly', s => s.get(k)), set: (k, v) => run('readwrite', s => s.put(v, k)), clear: () => run('readwrite', s => s.clear()) };
})();
// Files are kept as plain bytes. iOS hands over a picked photo as a temporary file, and a stored link to
// that file stops working once iOS clears it, so a reopened draft could no longer read its original.
const packed = async blob => blob && { bytes: await blob.arrayBuffer(), type: blob.type };
/** Also reads drafts saved as files before. Gives null when the file behind one is gone. */
async function unpacked(kept) {
  try { return kept ? new Blob([kept instanceof Blob ? await kept.arrayBuffer() : kept.bytes], { type: kept.type }) : null; } catch (error) { console.error(error); return null; }
}
/** Drafts from the first version kept flat values. */
function upgraded(old) {
  const e = newEdits();
  if (!old) return e;
  if (old.auto && !old.auto.f) old = { ...old, auto: { f: old.auto, m: old.auto } };
  if (old.v) return { ...e, ...old, v: { ...e.v, ...old.v }, c: { ...e.c, ...old.c } };
  for (const k of KEYS) if (typeof old[k] === 'number') e.v[k] = old[k];
  if (FILTERS.some(f => f.id === old.filter)) e.filter = old.filter;
  return { ...e, filterStrength: old.strength ?? 0.8 };
}
let draftTimer;
function keepDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(async () => {
    if (!base) return;
    const { edits: e, base: b } = committed;
    if (keepDraft.base !== b) { keepDraft.base = b; await store.set('photo', await packed(await b.blob)); await store.set('turns', b.turns); if (keepDraft.original !== original) { keepDraft.original = original; await store.set('original', await packed(original)); } }
    await store.set('edits', e);
    if (!busy && !tool && engine.photo) { const t = flat(200).toDataURL('image/jpeg', 0.7); draw(); await store.set('thumb', t); }
  }, 500);
}

// ---- Drawing
const plain = { ...newEdits() };
function layout() {
  const box = $('stage').getBoundingClientRect(), W = previewSize()[0], H = previewSize()[1], k = Math.min(box.width / W, box.height / H);
  fit = { w: W * k, h: H * k };
  $('board').style.width = `${fit.w}px`; $('board').style.height = `${fit.h}px`; place();
}
const previewSize = () => tool?.preview ? [tool.preview.width, tool.preview.height] : [engine.width, engine.height];
function place() { $('board').style.transform = `translate(${zoom.x - fit.w * zoom.k / 2}px,${zoom.y - fit.h * zoom.k / 2}px) scale(${zoom.k})`; }
const dpr = () => Math.min(devicePixelRatio || 1, 3);
function draw() { cancelAnimationFrame(frame); frame = requestAnimationFrame(drawNow); }
function drawNow() {
  if (!engine?.photo || $('editor').hidden) return;
  layout();
  $('view').hidden = !!tool?.preview; $('over').hidden = !!tool?.preview || comparing;
  if (tool?.preview) return;
  if (comparing) { // The untouched photo, so healed spots and erased objects come back too.
    const w = $('work'); w.width = base.origin.width; w.height = base.origin.height; w.getContext('2d').drawImage(base.origin, 0, 0); w.hidden = false;
    return;
  }
  engine.render(effective(edits), Math.max(fit.w, fit.h) * dpr() * Math.min(zoom.k, 3));
  const c = $('over'), g = c.getContext('2d');
  c.width = Math.round(fit.w * dpr()); c.height = Math.round(fit.h * dpr());
  drawObjects(g, c.width, c.height, edits.objects, edits.frame);
  const o = edits.objects[selected];
  if (o) {
    const p = corners(g, o, c.width, c.height), u = dpr();
    g.strokeStyle = '#ee4d86'; g.lineWidth = 1.500 * u; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); g.closePath(); g.stroke();
    for (const [i, mark] of [[0, '×'], [2, '⤡']]) {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(...p[i], 12 * u, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#ee4d86'; g.font = `600 ${16 * u}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(mark, p[i][0], p[i][1] + u);
    }
  }
}
/** The finished picture as a 2D canvas. */
function flat(side) {
  const c = engine.picture(effective(edits), side);
  drawObjects(c.getContext('2d'), c.width, c.height, edits.objects, edits.frame);
  return c;
}
const mine = d => !d.who || d.id === 'none' || d.who === edits.who;
const tabs = () => TABS.filter(mine);
function makeThumbs() {
  thumbs = {};
  for (const l of LOOKS) if (mine(l)) thumbs['l' + l.id] = engine.thumbnail(effective({ ...newEdits(), look: l.id }));
}

// ---- History: one entry per finished change.
const change = part => { edits = { ...edits, ...part }; draw(); };
const setValue = (key, value) => change({ v: { ...edits.v, [key]: value } });
function commit() {
  if (committed.edits === edits && committed.base === base) return;
  past.push(committed); if (past.length > 40) past.shift();
  future = []; committed = { edits, base }; saved = false; keepDraft(); buttons();
}
async function goTo(state) {
  const swap = state.base !== base;
  ({ edits, base } = state); committed = state; selected = null; saved = false;
  if (swap) await working('Đang xử lý', async () => { await engine.setPhoto(await decode(await base.blob), base); });
  keepDraft(); refresh();
}
const travel = (from, to) => { if (busy || !from.length) return; to.push(committed); goTo(from.pop()); };
/** Back to the photo as it was picked, in one step that a single undo takes back. */
async function backToOriginal() {
  if (busy) return;
  const from = committed;
  try {
    if (!first) await working('Đang mở ảnh gốc', async () => { await setBase(await decode(original), { turns: [] }); first = base; makeThumbs(); });
  } catch (error) { console.error(error); toast('Chưa mở lại được ảnh gốc. Hãy thử lại.'); return; }
  past.push(from); if (past.length > 40) past.shift();
  future = []; await goTo({ edits: { ...newEdits(), who: from.edits.who }, base: first });
  toast('Đã về ảnh gốc. Bấm hoàn tác nếu muốn lấy lại.');
}
const untouched = () => base === first && !edits.auto && edits.filter === 'none' && edits.look === 'none' && !edits.mesh && !edits.objects.length && edits.frame === 'none' && KEYS.every(k => !edits.v[k]);
function buttons() {
  $('reset').disabled = untouched();
  $('undo').disabled = !past.length; $('redo').disabled = !future.length;
  $('auto').hidden = !!tool; $('who').hidden = !!tool || !face(); $('whoName').textContent = edits.who === 'm' ? 'Nam' : 'Nữ';
  $('undo').hidden = $('redo').hidden = $('reset').hidden = !!tool?.preview; $('compare').hidden = !!tool?.preview;
}
const toBlob = (canvas, quality = 0.97, type = 'image/jpeg') => new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('blob')), type, quality));
async function decode(blob) {
  const b = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try { return resized(b, PHOTO_SIDE); } finally { b.close(); }
}
/** Replaces the photo. With no `keep`, faces are found again. */
async function setBase(canvas, keep = {}) {
  const next = { blob: toBlob(canvas), faces: keep.faces, scene: keep.scene ?? null, origin: keep.origin ?? resized(canvas, 1400), turns: keep.turns ?? base?.turns ?? [] };
  next.faces = await engine.setPhoto(canvas, { ...next, detect: findFaces });
  base = next;
}
async function findFaces(canvas) {
  try { detectorFailed = false; return await detectFaces(canvas); } catch (error) { console.error(error); detectorFailed = true; return []; }
}

// ---- Panel
const face = () => engine.faces.length > 0;
function refresh() { buttons(); renderPanel(); draw(); }
function renderPanel() {
  $('tabs').hidden = !!tool; $('confirm').hidden = !tool; $('slot').classList.toggle('tall', !tool && tab === 'filter');
  if (tool) { $('toolTitle').textContent = tool.title; $('slot').replaceChildren(...panels[tool.kind](tool)); hint(tool.hint ?? ''); return; }
  hint('');
  $('tabs').replaceChildren(...tabs().map(t => button('', t.title, () => { tab = t.id; renderPanel(); }, tab === t.id)));
  const t = tabs().find(t => t.id === tab);
  $('slot').replaceChildren(...(tab === 'look' ? looks() : tab === 'filter' ? filters() : [row('', ...t.tools.map(d => {
    const b = button('tool', '', () => openTool(d)); b.innerHTML = icon(d.icon); b.append(d.title);
    const used = d.kind === 'group' ? d.items.some(i => edits.v[i.key]) : d.kind === 'slider' ? edits.v[d.key] : d.id === 'bg' ? edits.v.bgMix : d.id === 'push' ? edits.mesh : d.id === 'frame' ? edits.frame !== 'none' : false;
    b.classList.toggle('used', !!used);
    return b;
  }))]));
}
const hint = text => { $('hint').textContent = text; $('hint').hidden = !text; };
const noFace = () => [el('p', 'note', detectorFailed ? 'Chưa tải được công cụ khuôn mặt. Kiểm tra mạng rồi mở lại ảnh.' : 'Không thấy khuôn mặt trong ảnh. Bạn vẫn dùng được Bộ lọc, Chỉnh sửa và Trang trí.')];

function slider(label, value, two, act, done = commit) {
  const s = el('input'), out = el('output');
  Object.assign(s, { type: 'range', min: two ? -100 : 0, max: 100, step: 1, value: Math.round(value * 100) }); s.setAttribute('aria-label', label);
  const paint = () => { const v = +s.value, at = two ? (v + 100) / 2 : v, zero = two ? 50 : 0; s.style.setProperty('--a', `${Math.min(at, zero)}%`); s.style.setProperty('--b', `${Math.max(at, zero)}%`); out.textContent = v; };
  s.oninput = () => { if (two && Math.abs(s.value) < 4) s.value = 0; paint(); act(s.value / 100); }; // Zero is easy to miss on a two-sided slider.
  s.onchange = () => done();
  paint();
  return el('div', 'slide', s, out);
}
const swatch = (color, pressed, act, wide) => { const b = button(`dot ${wide ? 'wide' : ''}`, '', act, pressed); b.style.setProperty('--c', color); b.setAttribute('aria-label', `Màu ${color}`); return b; };
const thumbCard = (key, title, pressed, act) => { const b = button('card', '', act, pressed); if (thumbs[key]) b.append(thumbs[key]); b.append(title); return b; };

function looks() {
  if (!face()) return noFace();
  return [edits.look === 'none' ? el('p', 'note', 'Chạm một kiểu để áp dụng') : slider('Độ mạnh', edits.lookStrength, false, v => change({ lookStrength: v })),
    row('cards', ...LOOKS.filter(mine).map(l => thumbCard('l' + l.id, l.title, edits.look === l.id, () => { change({ look: l.id }); commit(); renderPanel(); })))];
}
const GROUPS = [...new Set(FILTERS.map(f => f.group).filter(Boolean))];
let group = GROUPS[0];
function filters() {
  // Previews are made for the open group only, so a long list costs nothing until it is seen.
  const list = FILTERS.filter(f => !f.group || f.group === group);
  for (const f of list) if (!thumbs['f' + f.id]) { thumbs['f' + f.id] = engine.thumbnail(effective({ ...newEdits(), filter: f.id })); draw(); }
  const using = FILTERS.find(f => f.id === edits.filter).group;
  const cards = row('cards', ...list.map(f => thumbCard('f' + f.id, f.title, edits.filter === f.id, () => { change({ filter: f.id }); commit(); renderPanel(); })));
  return [edits.filter === 'none' ? el('p', 'note', 'Chạm một bộ lọc để áp dụng') : slider('Độ đậm', edits.filterStrength, false, v => change({ filterStrength: v })), cards,
    row('chips', ...GROUPS.map(g => button('chip', g + (g === using ? ' •' : ''), () => { group = g; renderPanel(); }, group === g)))];
}

async function openTool(d) {
  if (busy) return;
  before = { state: committed, depth: past.length };
  if (d.segment && !engine.scene && !await needScene()) return;
  tool = { ...d }; selected = null; resetZoom();
  if ((d.face || tabs().find(t => t.id === tab).face) && !face()) { refresh(); return; }
  if (d.key === 'hair' && !engine.scene.data.some((v, i) => i % 4 === 0 && v > 110)) toast('Không thấy rõ tóc trong ảnh này nên màu có thể không lên.');
  if (d.kind === 'group') sub = d.items[0].key;
  if (d.start && !edits.v[d.key]) { setValue(d.key, d.start); commit(); }
  if (d.kind === 'auto' && !edits.auto) await runAuto();
  if (d.kind === 'brush') brushSize = d.size;
  if (d.kind === 'crop') { tool.snap = engine.picture(effective(edits), 1400); Object.assign(tool, { quarter: 0, flip: false, angle: 0, ratio: 0, box: { x: 0, y: 0, w: 1, h: 1 } }); showCrop(); }
  if (d.kind === 'legs') { tool.snap = engine.picture(effective(edits), 1400); Object.assign(tool, { top: 0.5, bottom: 0.95, amount: 0 }); showLegs(); }
  refresh();
}
/** Measures the photo, heals red marks and stores the values that suit this face. */
async function runAuto() {
  try {
    await working('Đang phân tích ảnh', async () => {
      const { small, faces, maps } = engine, { data } = small.getContext('2d').getImageData(0, 0, small.width, small.height);
      const { v, spots } = analyse(data, small.width, small.height, faces, maps?.makeup);
      if (spots.length) {
        const canvas = ops.copyOf(engine.photo), clean = base;
        for (const [x, y, r] of spots) ops.heal(canvas, x * canvas.width, y * canvas.height, r * canvas.width);
        await setBase(canvas, base); autoBases = [clean, base];
      }
      edits = { ...edits, auto: v };
      tool.hint = spots.length ? `Đã xoá ${spots.length} nốt đỏ và chỉnh theo ảnh của bạn` : face() ? 'Đã chỉnh theo ảnh của bạn' : 'Không thấy khuôn mặt, chỉ chỉnh ánh sáng';
    });
    commit();
  } catch (error) { console.error(error); toast('Chưa phân tích được ảnh này. Hãy thử lại.'); }
}
async function swapSpots() {
  if (busy) return;
  base = autoBases[autoBases[1] === base ? 0 : 1];
  await working('Đang xử lý', async () => { await engine.setPhoto(await decode(await base.blob), base); });
  tool.hint = ''; commit(); refresh();
}
async function needScene() {
  try {
    return await working('Đang tách tóc và nền', async () => { base.scene = engine.setScene(await segment(engine.small)); return true; });
  } catch (error) { console.error(error); toast('Chưa tải được công cụ tách nền. Kiểm tra mạng rồi thử lại.'); return false; }
}
function closeTool() {
  tool = null; selected = null; before = null;
  for (const id of ['work', 'cropBox', 'legLines']) $(id).hidden = true;
  resetZoom(); refresh(); keepDraft();
}
async function cancelTool() {
  if (busy) return;
  const { state, depth } = before;
  past.length = Math.min(past.length, depth); future = [];
  const changed = committed !== state;
  tool = null; closeTool();
  if (changed) await goTo(state);
}
const turn = (c, t) => t.kind === 'crop' ? ops.cropped(ops.turned(c, t), t.box) : ops.lengthened(c, t);
async function acceptTool() {
  if (busy) return;
  if (tool.kind === 'crop' || tool.kind === 'legs') {
    const t = tool, idle = t.kind === 'crop' ? !t.quarter && !t.flip && !t.angle && t.box.w > 0.999 && t.box.h > 0.999 : !t.amount;
    if (!idle) await working('Đang xử lý', async () => {
      const from = { w: engine.width, h: engine.height };
      // Dragged shapes live on the old frame, so they are drawn into the photo first.
      const photo = edits.mesh ? engine.picture({ ...effective(plain), mesh: edits.mesh }) : engine.photo;
      const next = turn(photo, t);
      tool.preview = null;
      { const { snap, preview, ...plan } = t; await setBase(resized(next, PHOTO_SIDE), { turns: [...base.turns, plan] }); }
      edits = { ...edits, mesh: null, objects: edits.objects.map(o => moved(o, t, from, next)) };
      if (edits.v.hair || edits.v.bgBlur || edits.v.bgMix) base.scene = engine.setScene(await segment(engine.small));
      makeThumbs();
    });
  }
  commit(); closeTool();
}
/** Keeps text and stickers on the same spot after a crop or a stretch. */
function moved(o, t, from, to) {
  const map = ([x, y]) => {
    if (t.kind === 'legs') { const g = 1 + 0.35 * t.amount, a = t.top, b = t.bottom, full = 1 + (b - a) * (g - 1); return [x, (y < a ? y : y < b ? a + (y - a) * g : y + (b - a) * (g - 1)) / full]; }
    let X = (x - 0.5) * from.w, Y = (y - 0.5) * from.h; const odd = t.quarter % 2, W = odd ? from.h : from.w, H = odd ? from.w : from.h;
    for (let i = 0; i < t.quarter; i++) [X, Y] = [-Y, X];
    if (t.flip) X = -X;
    const a = t.angle * Math.PI / 180, s = Math.cos(Math.abs(a)) + Math.sin(Math.abs(a)) * Math.max(W / H, H / W);
    [X, Y] = [(X * Math.cos(a) - Y * Math.sin(a)) * s, (X * Math.sin(a) + Y * Math.cos(a)) * s];
    return [((X / W + 0.5) - t.box.x) / t.box.w, ((Y / H + 0.5) - t.box.y) / t.box.h];
  };
  const k = from.w / to.width;
  if (o.type === 'stroke') return { ...o, width: o.width * k, pts: o.pts.map(map) };
  const [x, y] = map([o.x, o.y]);
  return { ...o, x, y, size: o.size * k, rot: o.rot + (t.kind === 'crop' ? t.quarter * Math.PI / 2 + t.angle * Math.PI / 180 : 0) };
}

const addObject = o => { change({ objects: [...edits.objects, o] }); selected = edits.objects.length - 1; commit(); refresh(); };
const editObject = part => { change({ objects: edits.objects.map((o, i) => i === selected ? { ...o, ...part } : o) }); };
const brushRow = () => { const s = slider('Cỡ cọ', brushSize, false, v => { brushSize = v; }, () => {}); s.prepend(el('span', '', 'Cỡ cọ')); return s; };

const panels = {
  slider(d) {
    if ((d.face || tab === 'makeup') && !face()) return noFace();
    const s = slider(d.title, edits.v[d.key], d.two, v => setValue(d.key, v));
    if (!d.colors) return [s];
    return [s, row('dots', ...d.colors.map(c => swatch(c, edits.c[d.key] === c, () => { change({ c: { ...edits.c, [d.key]: c }, v: { ...edits.v, [d.key]: edits.v[d.key] || d.start } }); commit(); renderPanel(); })))];
  },
  group(d) {
    if (!face()) return noFace();
    const item = d.items.find(i => i.key === sub);
    return [slider(item.title, edits.v[sub], item.two, v => setValue(sub, v)), row('chips', ...d.items.map(i => button('chip', i.title + (edits.v[i.key] ? ' •' : ''), () => { sub = i.key; renderPanel(); }, sub === i.key)))];
  },
  brush: () => [brushRow()],
  auto() {
    if (!edits.auto) return [el('p', 'note', 'Chưa phân tích được ảnh này.')];
    const parts = PARTS.filter(([id]) => face() || id === 'light').map(([id, title]) => {
      title = title[edits.who] ?? title;
      const off = edits.autoOff.includes(id);
      return button('chip', title, () => { change({ autoOff: off ? edits.autoOff.filter(p => p !== id) : [...edits.autoOff, id] }); commit(); renderPanel(); }, !off);
    });
    if (autoBases?.includes(base)) parts.unshift(button('chip', 'Xoá mụn', swapSpots, base === autoBases[1]));
    return [slider('Độ mạnh', edits.autoStrength, false, v => change({ autoStrength: v })), row('chips', ...parts)];
  },
  scene: () => [row('dots', ...SCENES.map(([a, b]) => {
    const none = a === 'none', on = none ? !edits.v.bgMix : edits.v.bgMix > 0 && edits.c.bgA === a && edits.c.bgB === b;
    const s = swatch(none ? 'linear-gradient(135deg,#fff 46%,#ee4d86 46% 54%,#fff 54%)' : `linear-gradient(${a},${b})`, on, () => { change(none ? { v: { ...edits.v, bgMix: 0 } } : { v: { ...edits.v, bgMix: 1 }, c: { ...edits.c, bgA: a, bgB: b } }); commit(); renderPanel(); }, true);
    if (none) s.setAttribute('aria-label', b);
    return s;
  }))],
  crop(t) {
    const act = (name, label, run) => { const b = button('chip', '', () => { run(); t.box = boxFor(t.ratio); showCrop(); }); b.innerHTML = icon(name); b.setAttribute('aria-label', label); return b; };
    const s = slider('Chỉnh nghiêng', t.angle / 20, true, v => { t.angle = v * 20; showCrop(); }, () => {}); s.prepend(el('span', '', 'Nghiêng'));
    return [s, row('chips', act('rotate', 'Xoay 90 độ', () => { t.quarter = (t.quarter + 3) % 4; }), act('flip', 'Lật ngang', () => { t.flip = !t.flip; }),
      ...[['Tự do', 0], ['1:1', 1], ['4:5', 0.8], ['3:4', 0.75], ['9:16', 0.5625], ['4:3', 1.3333], ['16:9', 1.7778]].map(([n, r]) => button('chip', n, () => { t.ratio = r; t.box = boxFor(r); showCrop(); renderPanel(); }, t.ratio === r)))];
  },
  legs(t) { const s = slider('Kéo dài', t.amount, false, v => { t.amount = v; showLegs(); }, () => {}); return [el('p', 'note', 'Kéo hai vạch hồng tới hông và mắt cá, rồi kéo thanh trượt'), s]; },
  text() {
    const o = edits.objects[selected], isText = o?.type === 'text', input = el('textarea');
    Object.assign(input, { value: isText ? o.text : '', placeholder: 'Nhập chữ', rows: 1, id: 'words' }); input.setAttribute('aria-label', 'Nội dung chữ');
    input.oninput = () => {
      if (!input.value) return;
      if (edits.objects[selected]?.type === 'text') editObject({ text: input.value });
      else { change({ objects: [...edits.objects, { type: 'text', text: input.value, font: FONTS[0][0], color: '#ffffff', plate: false, x: 0.5, y: 0.5, size: 0.1, rot: 0 }] }); selected = edits.objects.length - 1; }
    };
    input.onblur = () => { commit(); setTimeout(() => tool?.kind === 'text' && renderPanel()); };
    const styles = isText ? [row('chips', ...FONTS.map(([f, n]) => { const b = button('chip', n, async () => { await document.fonts.load(`600 20px "${f}"`, 'ưởệ').catch(() => {}); editObject({ font: f }); commit(); renderPanel(); }, o.font === f); b.style.fontFamily = `"${f}"`; return b; }),
      button('chip', 'Nền chữ', () => { editObject({ plate: !o.plate }); commit(); renderPanel(); }, o.plate), ...INKS.map(c => swatch(c, o.color === c, () => { editObject({ color: c }); commit(); renderPanel(); })))] : [el('p', 'note', 'Gõ để thêm chữ mới, hoặc chạm chữ trên ảnh để sửa')];
    return [el('div', 'typed', input), el('div', '', ...styles)].map((n, i) => { if (i) n.style.marginTop = '12px'; return n; });
  },
  sticker: () => [row('', ...STICKERS.map(s => button('sticker', s, () => addObject({ type: 'sticker', text: s, x: 0.35 + Math.random() * 0.3, y: 0.3 + Math.random() * 0.3, size: 0.16, rot: 0 }))))],
  draw: () => [brushRow(), row('dots', ...INKS.map(c => swatch(c, ink === c, () => { ink = c; renderPanel(); })))],
  frame: () => [row('chips', ...FRAMES.map(([id, n]) => button('chip', n, () => { change({ frame: id }); commit(); renderPanel(); }, edits.frame === id)))],
};

// ---- Crop and leg previews
function preview(c) { const w = $('work'); w.width = c.width; w.height = c.height; w.getContext('2d').drawImage(c, 0, 0); w.hidden = false; tool.preview = c; layout(); }
function boxFor(ratio) {
  const c = ops.turned(tool.snap, tool), a = c.width / c.height;
  if (!ratio) return { x: 0, y: 0, w: 1, h: 1 };
  const w = Math.min(1, ratio / a), h = Math.min(1, a / ratio);
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}
function showCrop() { preview(ops.turned(tool.snap, tool)); zoom.k = 0.88; place(); const { x, y, w, h } = tool.box, s = $('cropBox').style; s.left = `${x * 100}%`; s.top = `${y * 100}%`; s.width = `${w * 100}%`; s.height = `${h * 100}%`; $('cropBox').hidden = false; }
function showLegs() {
  preview(ops.lengthened(tool.snap, tool)); $('legLines').hidden = false;
  const full = 1 + (tool.bottom - tool.top) * 0.35 * tool.amount, [a, b] = $('legLines').children;
  a.style.top = `${tool.top / full * 100}%`; b.style.top = `${(tool.bottom + full - 1) / full * 100}%`;
}
$('cropBox').onpointerdown = e => {
  e.stopPropagation(); $('cropBox').setPointerCapture(e.pointerId);
  const n = [...$('cropBox').children].indexOf(e.target), b0 = { ...tool.box }, r = $('board').getBoundingClientRect(), a = tool.preview.width / tool.preview.height;
  $('cropBox').onpointermove = m => {
    const dx = (m.clientX - e.clientX) / r.width, dy = (m.clientY - e.clientY) / r.height, min = 0.12;
    if (n < 0) tool.box = { ...b0, x: clamp(b0.x + dx, 0, 1 - b0.w), y: clamp(b0.y + dy, 0, 1 - b0.h) };
    else {
      const left = n === 0 || n === 3, top = n < 2, right = b0.x + b0.w, low = b0.y + b0.h;
      let w = clamp(b0.w + (left ? -dx : dx), min, left ? right : 1 - b0.x), h = clamp(b0.h + (top ? -dy : dy), min, top ? low : 1 - b0.y);
      if (tool.ratio) { w = Math.min(w, h * tool.ratio / a); h = w * a / tool.ratio; if (h > (top ? low : 1 - b0.y)) { h = top ? low : 1 - b0.y; w = h * tool.ratio / a; } }
      tool.box = { w, h, x: left ? right - w : b0.x, y: top ? low - h : b0.y };
    }
    const { x, y, w, h } = tool.box, s = $('cropBox').style; s.left = `${x * 100}%`; s.top = `${y * 100}%`; s.width = `${w * 100}%`; s.height = `${h * 100}%`;
  };
  $('cropBox').onpointerup = $('cropBox').onpointercancel = () => { $('cropBox').onpointermove = null; };
};
[...$('legLines').children].forEach((line, i) => {
  line.onpointerdown = e => {
    e.stopPropagation(); line.setPointerCapture(e.pointerId);
    line.onpointermove = m => {
      const r = $('board').getBoundingClientRect(), full = 1 + (tool.bottom - tool.top) * 0.35 * tool.amount, y = (m.clientY - r.top) / r.height * full;
      if (i) tool.bottom = clamp((y + 0.35 * tool.amount * tool.top) / (1 + 0.35 * tool.amount), tool.top + 0.1, 1); else tool.top = clamp(y, 0, tool.bottom - 0.1);
      showLegs();
    };
    line.onpointerup = line.onpointercancel = () => { line.onpointermove = null; };
  };
});

// ---- Touch on the photo: two fingers zoom; one finger uses the open tool, moves an object or pans.
const touches = new Map();
let act = null;
function resetZoom() { zoom = { k: 1, x: 0, y: 0 }; if (engine?.photo) place(); }
const point = e => { const r = $('board').getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
const brushPx = () => 7 + brushSize * 46; // on screen
$('stage').onpointerdown = e => {
  if (busy || !engine?.photo || e.target.closest('button')) return;
  document.activeElement?.blur?.();
  $('stage').setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) { act?.stop?.(); act = null; return; }
  if (touches.size > 2 || tool?.preview) return;
  act = begin(e); act?.start?.(e);
};
$('stage').onpointermove = e => {
  const last = touches.get(e.pointerId);
  if (!last) return;
  const now = [e.clientX, e.clientY];
  if (touches.size === 2 && !tool?.preview) {
    const other = [...touches].find(([id]) => id !== e.pointerId)[1], d = p => Math.hypot(p[0] - other[0], p[1] - other[1]), box = $('stage').getBoundingClientRect();
    const k = clamp(zoom.k * d(now) / Math.max(1, d(last)), 1, 6), cx = (now[0] + other[0]) / 2 - box.left - box.width / 2, cy = (now[1] + other[1]) / 2 - box.top - box.height / 2, f = k / zoom.k;
    zoom = { k, x: cx - (cx - zoom.x) * f + (now[0] - last[0]) / 2, y: cy - (cy - zoom.y) * f + (now[1] - last[1]) / 2 };
    keepInside(); place();
  } else act?.move?.(e, now[0] - last[0], now[1] - last[1]);
  touches.set(e.pointerId, now);
};
$('stage').onpointerup = $('stage').onpointercancel = e => {
  if (!touches.delete(e.pointerId)) return;
  if (!touches.size) { if (e.type === 'pointerup') act?.end?.(e); else act?.stop?.(); act = null; draw(); }
};
$('stage').addEventListener('wheel', e => { e.preventDefault(); if (tool?.preview) return; zoom.k = clamp(zoom.k * Math.exp(-e.deltaY / 400), 1, 6); keepInside(); draw(); }, { passive: false });
function keepInside() { const x = Math.max(0, fit.w * (zoom.k - 1) / 2), y = Math.max(0, fit.h * (zoom.k - 1) / 2); zoom.x = clamp(zoom.x, -x, x); zoom.y = clamp(zoom.y, -y, y); }

function begin(e) {
  const p = point(e), g = $('over').getContext('2d'), W = $('over').width, H = $('over').height, x = p[0] * W, y = p[1] * H;
  if (tool?.kind === 'brush') return brushes[tool.id](p);
  if (tool?.kind === 'draw') {
    const width = brushPx() * 0.5 / $('board').getBoundingClientRect().width, start = edits; let pts = [p];
    const put = () => change({ objects: [...start.objects, { type: 'stroke', color: ink, width, pts }] });
    return { start: put, move: m => { pts = [...pts, point(m)]; put(); }, end: commit, stop: () => { edits = start; draw(); } };
  }
  const o = edits.objects[selected], near = q => Math.hypot(q[0] - x, q[1] - y) < 24 * dpr() / zoom.k;
  if (o) {
    const c = corners(g, o, W, H);
    if (near(c[0])) { change({ objects: edits.objects.filter((_, i) => i !== selected) }); selected = null; commit(); refresh(); return null; }
    if (near(c[2])) {
      const cx = o.x * W, cy = o.y * H, d0 = Math.hypot(x - cx, y - cy), a0 = Math.atan2(y - cy, x - cx);
      return { move: m => { const q = point(m), X = q[0] * W - cx, Y = q[1] * H - cy; editObject({ size: clamp(o.size * Math.hypot(X, Y) / d0, 0.03, 0.9), rot: o.rot + Math.atan2(Y, X) - a0 }); }, end: commit };
    }
  }
  const n = edits.objects.findLastIndex(o => hit(g, o, W, H, x, y));
  if (n >= 0) {
    selected = n; const from = edits.objects[n]; draw(); if (tool?.kind === 'text') renderPanel();
    return { move: m => { const q = point(m); editObject({ x: from.x + q[0] - p[0], y: from.y + q[1] - p[1] }); }, end: () => { commit(); if (!tool && from.type === 'text' && edits.objects[n] === from) openTool(TABS.at(-1).tools[0]).then(() => { selected = n; refresh(); }); } };
  }
  if (selected !== null) { selected = null; refresh(); }
  return { move: (m, dx, dy) => { zoom.x += dx; zoom.y += dy; keepInside(); place(); } };
}
function trail(size) {
  const c = $('work'), r = $('board').getBoundingClientRect(), g = c.getContext('2d');
  c.width = Math.round(r.width); c.height = Math.round(r.height); c.hidden = false; g.strokeStyle = g.fillStyle = '#ee4d8699'; g.lineWidth = size * 2; g.lineCap = g.lineJoin = 'round';
  return { c, g };
}
/** Painted areas are collected in the photo's own space, so they stay right under a reshaped face. */
function paintThen(run) {
  return p => {
    const look = effective(edits), size = brushPx(), r = $('board').getBoundingClientRect(), { c, g } = trail(size), mask = el('canvas'), k = Math.min(1, 800 / Math.max(engine.width, engine.height));
    mask.width = Math.round(engine.width * k); mask.height = Math.round(engine.height * k);
    const m = mask.getContext('2d'); m.lineCap = m.lineJoin = 'round'; m.lineWidth = size * 2 / r.width * mask.width;
    let last = p, from = null;
    const step = q => {
      const s = engine.sourceOf(look, q).map((v, i) => v * [mask.width, mask.height][i]); from ??= s;
      m.beginPath(); m.moveTo(...from); m.lineTo(s[0] + 0.01, s[1]); m.stroke(); from = s;
      // The trail is redrawn as one path so overlaps do not darken.
      pts.push([q[0] * c.width, q[1] * c.height]); g.clearRect(0, 0, c.width, c.height); g.beginPath(); pts.forEach((t, i) => i ? g.lineTo(...t) : g.moveTo(...t)); g.lineTo(pts.at(-1)[0] + 0.01, pts.at(-1)[1]); g.stroke(); last = q;
    }, pts = [];
    return {
      start: () => step(p), move: e => step(point(e)), stop: () => { c.hidden = true; },
      end: async () => {
        const canvas = ops.copyOf(engine.photo);
        const done = await working('Đang xử lý', async () => { const ok = await run(canvas, mask); if (ok) await setBase(canvas, base); return ok; }).catch(error => { console.error(error); return false; });
        c.hidden = true;
        if (done) commit(); else toast('Chưa xoá được vùng này. Hãy tô vùng nhỏ hơn.');
        refresh();
      },
    };
  };
}
const brushes = {
  heal(p) {
    const size = brushPx() * 0.62, r = $('board').getBoundingClientRect(), { c, g } = trail(size); let q = p;
    const ring = () => { g.clearRect(0, 0, c.width, c.height); g.beginPath(); g.arc(q[0] * c.width, q[1] * c.height, size, 0, 7); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); };
    return {
      start: ring, move: e => { q = point(e); ring(); }, stop: () => { c.hidden = true; },
      end: () => {
        c.hidden = true;
        const [x, y] = engine.sourceOf(effective(edits), q), canvas = ops.copyOf(engine.photo);
        ops.heal(canvas, x * canvas.width, y * canvas.height, size / r.width * canvas.width);
        base = { blob: toBlob(canvas), faces: base.faces, scene: base.scene, origin: base.origin, turns: base.turns };
        engine.replacePixels(canvas); commit(); draw();
      },
    };
  },
  push(p) {
    let last = p; const start = edits, r = $('board').getBoundingClientRect(), radius = brushPx() * 1.7 / r.width, aspect = engine.width / engine.height;
    return {
      move: e => { const q = point(e); if (Math.hypot((q[0] - last[0]) * r.width, (q[1] - last[1]) * r.height) < 2) return; change({ mesh: ops.pushMesh(edits.mesh, aspect, last, q, radius) }); last = q; },
      end: commit, stop: () => { edits = start; draw(); },
    };
  },
  erase: paintThen(ops.erase),
  mosaic: paintThen((canvas, mask) => ops.mosaic(canvas, mask)),
};

// ---- Opening and closing
let camera = null, fromCamera = false;
function openCamera() {
  shots ??= new Shots({ toBlob, save: saver(), changed: showShots }); showShots();
  camera ??= new Camera({ ui: { el, button, slider, row }, onShot: (...shot) => { shots.add(...shot); }, full: () => shots.full, onClose: () => { if (shots.unsaved.length && !shots.reminded) { shots.reminded = true; show('cam'); return openRoll(goHome); } goHome(); }, onNative: () => { goHome(); jump = null; $('camera').click(); } });
  show('cam'); camera.show();
}
// ---- Photos from the camera: saved at once, and kept at hand for editing.
let shots = null, rollThen = null;
/** How this phone stores a photo without asking, or null where only the share sheet can. */
function saver() {
  if (PHONE) return file => toPhone(file, 'save');
  if (window.claude || (!ANDROID && navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] }))) return null;
  return async file => { const a = el('a'), url = URL.createObjectURL(file); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
}
function showShots() {
  const key = $('camRoll'), [last] = shots.list, left = shots.unsaved.length, failed = shots.list.find(s => s.state === 'failed');
  if (last) { const i = el('img'); i.src = last.thumb; i.alt = ''; key.replaceChildren(i); } else key.innerHTML = icon('picture');
  key.classList.toggle('busy', shots.waiting > 0); key.setAttribute('aria-label', last ? `Xem ${shots.list.length} ảnh vừa chụp` : 'Chọn ảnh có sẵn');
  if (failed && !failed.told) { failed.told = true; toast(`Có ảnh chưa lưu được. Chạm ảnh nhỏ ở góc để lưu lại. ${failed.error}`.slice(0, 160)); }
  if (!shots.save && last?.state === 'ready' && !shots.told) { shots.told = true; toast('Bạn cứ chụp tiếp. Xong thì chạm ảnh nhỏ ở góc để lưu tất cả vào máy.'); }
  if (left) shots.reminded = false;
  if ($('roll').open) fillRoll();
}
function fillRoll() {
  const ready = shots.unsaved.filter(s => s.file), n = ready.length;
  $('rollGrid').replaceChildren(...shots.list.map((s, i) => {
    const b = button('', '', () => { if (!s.raw) return; rollThen = null; $('roll').close(); camera.close(); openPhoto(s.raw, { shot: s.edits }); }), img = el('img');
    img.src = s.thumb; img.alt = `Ảnh ${i + 1}`; b.append(img); if (s.state !== 'saved') b.append(el('small', '', { work: 'Đang lưu', failed: 'Chưa lưu được', ready: 'Chưa lưu' }[s.state])); return b;
  }));
  $('rollNote').textContent = shots.waiting ? `Đang lưu ${shots.waiting} ảnh. Chạm một ảnh để chỉnh thêm.` : n ? `Còn ${n} ảnh chưa lưu vào máy.` : 'Đã lưu hết. Chạm một ảnh để chỉnh thêm.';
  $('rollSend').hidden = !n; $('rollSend').textContent = `Lưu ${n} ảnh vào máy`;
  $('rollClose').textContent = rollThen ? 'Thoát camera' : 'Chụp tiếp'; $('rollPick').hidden = !!rollThen;
  $('rollSend').onclick = async () => {
    if (shots.save) return shots.again();
    try { await navigator.share({ files: ready.map(s => s.file) }); for (const s of ready) s.state = 'saved'; showShots(); }
    catch (error) { if (error.name !== 'AbortError') { console.error(error); toast('Chưa mở được bảng lưu ảnh. Bạn hãy thử lại.'); } }
  };
}
function openRoll(then) { rollThen = then ?? null; fillRoll(); $('roll').showModal(); }
$('roll').onclose = () => { const then = rollThen; rollThen = null; then?.(); };
$('rollClose').onclick = () => $('roll').close();
$('rollPick').onclick = () => { $('roll').close(); camera.close(); goHome(); choose(null); };
$('camRoll').onclick = () => { if (shots.list.length) return openRoll(); camera.close(); goHome(); choose(null); };

let originalLost = false; // a draft from before whose original can no longer be read
let original = null; // the file as it was picked, for exports larger than the working copy
async function openPhoto(source, { restored, jump, kept, shot } = {}) {
  if (busy) return;
  try {
    await working('Đang mở ảnh', async () => {
      const canvas = source instanceof HTMLCanvasElement ? resized(source, PHOTO_SIDE) : await decode(source);
      engine ??= new Engine($('view'));
      engine.onRestore = draw;
      originalLost = !!kept?.lost;
      original = restored ? kept?.original ?? null : source instanceof HTMLCanvasElement ? null : await unpacked(source);
      await setBase(canvas, { turns: restored ? kept?.turns ?? [] : [] });
      edits = shot ? { ...newEdits(), ...shot } : upgraded(restored); fromCamera = !!shot; past = []; future = []; autoBases = null; tool = null; selected = null; first = restored && original ? null : base; keepDraft.base = keepDraft.original = null; committed = { edits, base }; saved = !restored;
      if (edits.v.hair || edits.v.bgBlur || edits.v.bgMix) base.scene = engine.setScene(await segment(engine.small));
      makeThumbs();
    });
    // Asked for every new photo, since the person in it changes. Never guessed from the face.
    if (!restored && !shot && face()) {
      show('editor'); resetZoom(); refresh();
      const who = await askWho();
      if (who !== edits.who) { edits = { ...edits, who }; committed = { edits, base }; await working('Đang chuẩn bị', async () => makeThumbs()); }
    }
    group = FILTERS.find(f => f.id === edits.filter).group || group;
    tab = TABS.some(t => t.id === jump?.[0]) ? jump[0] : (face() ? 'look' : 'filter');
    show('editor'); resetZoom(); refresh(); keepDraft();
    const d = jump?.[0] === 'auto' ? AUTO : jump?.[1] && tabs().find(t => t.id === tab).tools.find(t => (t.id ?? t.key) === jump[1]);
    if (d) openTool(d);
  } catch (error) {
    console.error(error);
    toast(error.message === 'webgl2' ? 'Trình duyệt này chưa hỗ trợ. Hãy cập nhật iOS hoặc mở bằng Safari.' : 'Không đọc được ảnh này. Hãy thử ảnh khác.');
  }
}
let lastWho = 'f';
try { lastWho = localStorage.getItem('who') === 'm' ? 'm' : 'f'; } catch { /* Storage is off: start from the default. */ }
function askWho() {
  const box = $('ask');
  for (const b of box.querySelectorAll('[data-who]')) b.setAttribute('aria-pressed', b.dataset.who === lastWho);
  box.showModal(); box.querySelector(`[data-who=${lastWho}]`).focus();
  return new Promise(done => { box.onclose = () => { if (box.returnValue) lastWho = box.returnValue; box.returnValue = ''; try { localStorage.setItem('who', lastWho); } catch { /* Not kept. */ } done(lastWho); }; });
}
async function switchWho() {
  if (busy || tool) return;
  lastWho = edits.who;
  const who = await askWho();
  if (who === edits.who) return;
  // A look belongs to one set; the one-tap edit has values for both.
  change({ who, look: 'none' });
  await working('Đang chuẩn bị', async () => makeThumbs());
  commit(); refresh();
}
async function goHome() {
  show('home');
  const [photo, thumb] = await Promise.all([store.get('photo'), store.get('thumb')]);
  $('resume').hidden = !photo; if (thumb) $('resumeThumb').src = thumb; $('resumeThumb').hidden = !thumb;
}
function finish(canvas, from) {
  doneFrom = from;
  return working('Đang tạo ảnh', async () => {
    const next = canvas(); if (finished) empty(finished); finished = next;
    $('another').textContent = fromCamera ? 'Chụp tiếp' : 'Chỉnh ảnh khác'; await makeResult(); show('done'); saved = true;
  }).catch(error => { console.error(error); toast(`Không tạo được ảnh. Bạn hãy chụp lại dòng này gửi mình: ${error?.name ?? ''} ${error?.message ?? ''}`.slice(0, 200)); draw(); });
}

// ---- What to save: how large, in which format, or a copy made for one network.
const GOALS = { ultra: 'Lớn và nét nhất.', new: 'Nhẹ, dễ gửi.', orig: 'Giữ đúng kích thước ảnh gốc.', social: '' };
let finished = null, goal = 'new', format = 'jpeg', network = NETWORKS[0], shape = NETWORKS[0][1], crisp = 0.5, order = 0;
try { const last = JSON.parse(localStorage.getItem('export')); if (GOALS[last.goal] !== undefined) goal = last.goal; if (last.format === 'png') format = 'png'; } catch { /* First time, or storage is off. */ }

// iOS gives a page little memory for pictures and frees dropped canvases late, so each one is emptied when done with.
const empty = c => { if (c && c !== engine.photo) c.width = c.height = 0; };
/** The original file with the same turns, crops and retouched spots as the working copy, or null if that cannot be made. */
async function largeOriginal(side) {
  if (!original) return null;
  const file = await createImageBitmap(original, { imageOrientation: 'from-image' }), made = [], make = c => { made.push(c); return c; };
  try {
    const long = Math.max(file.width, file.height);
    if (long <= PHOTO_SIDE) return null;
    // The same turns on the working size show which spots were retouched.
    let before = make(resized(file, PHOTO_SIDE)), full = make(scaled(file, ...fitting(file.width, file.height, Math.min(long, side)))); file.close();
    for (const t of base.turns) {
      const a = make(turn(before, t)), b = make(turn(full, t)); empty(before); empty(full);
      before = make(resized(a, PHOTO_SIDE)); empty(a); full = b;
    }
    if (before.width !== engine.width || before.height !== engine.height || Math.max(full.width, full.height) <= PHOTO_SIDE) return null;
    atFullSize(full, before, engine.photo); made.splice(made.indexOf(full), 1);
    return full;
  } finally { file.close(); made.forEach(empty); }
}
/** The edited photo drawn again from the original file, so detail lost in the working copy comes back. */
async function fromOriginal(enlarge, side) {
  let full = null;
  try { full = await largeOriginal(side); } catch (error) { console.error(error); } // Unreadable or too large: the working copy still does.
  const from = full ?? engine.photo, long = Math.max(from.width, from.height), size = fitting(from.width, from.height, Math.min(side, enlarge ? 2 * long : long));
  const c = engine.largePicture(from, effective(edits), size, () => empty(full));
  drawObjects(c.getContext('2d'), c.width, c.height, edits.objects, edits.frame);
  return enlarge ? sharpened(c, 0.9) : c;
}
/** Makes the file, one size down each time the phone cannot manage it. */
async function exported() {
  const type = `image/${format}`, faces = engine.faces, attempt = async (canvas, quality) => {
    try { return { blob: await toBlob(canvas, quality, type), w: canvas.width, h: canvas.height }; } finally { if (canvas !== finished) empty(canvas); }
  };
  if (goal === 'social') return attempt(forNetwork(finished, shape, crisp, faces), 0.9);
  if (goal !== 'new') for (const side of [4096, 3264, PHOTO_SIDE]) {
    try { const made = await attempt(await fromOriginal(goal === 'ultra', side), 0.98); return { ...made, less: side < 4096 && Math.max(made.w, made.h) >= side - 1 }; }
    catch (error) { console.error(error); await new Promise(r => setTimeout(r, 200)); }
  }
  return { ...await attempt(finished, goal === 'new' ? 0.92 : 0.97), less: goal !== 'new' };
}
async function makeResult() {
  const turn = ++order, { blob, w, h, less } = await exported();
  if (turn !== order) return; // Another choice was made while this one was being made.
  resultBlob = blob; URL.revokeObjectURL(resultURL); $('result').src = resultURL = URL.createObjectURL(blob); $('saveError').textContent = '';
  const size = `${w} × ${h}, ${(blob.size / 1e6).toLocaleString('vi', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
  $('saveNote').textContent = `${size}. ${goal === 'orig' && originalLost ? 'Bản nháp cũ này không còn ảnh gốc nên lưu ở cỡ đang chỉnh.' : less ? 'Máy không đủ bộ nhớ nên cỡ ảnh đã giảm bớt.' : goal !== 'social' ? GOALS[goal] : network[0] === 'Facebook' ? 'Trong app Facebook, nhớ bật tải ảnh lên ở chất lượng HD.' : `Đã chỉnh cỡ và độ nét cho ${network[0]}.`}`;
  exportChoices();
  try { localStorage.setItem('export', JSON.stringify({ goal, format })); } catch { /* Not kept. */ }
}
const remake = () => working('Đang tạo ảnh', makeResult).catch(error => { console.error(error); $('saveError').textContent = 'Không tạo được ảnh này. Hãy thử lại hoặc chọn Gọn nhẹ.'; });
function exportChoices() {
  for (const b of document.querySelectorAll('[data-goal]')) b.setAttribute('aria-pressed', b.dataset.goal === goal);
  for (const b of document.querySelectorAll('[data-format]')) b.setAttribute('aria-pressed', b.dataset.format === format);
  $('socialTools').hidden = goal !== 'social';
  if (goal !== 'social') return;
  const s = slider('Độ nét', crisp, false, v => { crisp = v; }, remake); s.prepend(el('span', '', 'Độ nét'));
  $('socialTools').replaceChildren(row('chips', ...NETWORKS.map(n => button('chip', n[0], () => { network = n; shape = n[1]; remake(); }, network === n))),
    row('chips shapes', ...network.slice(1).map(p => button('chip', p[0], () => { shape = p; remake(); }, shape === p))), s);
}
for (const b of document.querySelectorAll('[data-goal]')) b.onclick = () => { if (busy || goal === b.dataset.goal) return; goal = b.dataset.goal; remake(); };
for (const b of document.querySelectorAll('[data-format]')) b.onclick = () => { if (busy || format === b.dataset.format) return; format = b.dataset.format; remake(); };

// ---- Home, header and dialogs
let jump = null;
const choose = to => { jump = to; $('file').click(); };
const SHORTCUTS = [['face', 'Khuôn mặt', '#ffe6ee', '#e0407c', ['portrait', 'reshape']], ['lips', 'Trang điểm', '#ffe9e4', '#e0554a', ['makeup', 'lip']], ['dot', 'Xoá mụn', '#fff0dc', '#d07a1c', ['portrait', 'heal']], ['eraser', 'Xoá vật thể', '#e9f3e6', '#4a9060', ['edit', 'erase']],
  ['hair', 'Nhuộm tóc', '#efe8ff', '#7a55cc', ['scene', 'hair']], ['bg', 'Đổi nền', '#e4efff', '#3a78cc', ['scene', 'bg']], ['spark', 'Bộ lọc', '#fde8f8', '#b844a8', ['filter']], ['legs', 'Kéo chân', '#e4f5f4', '#2a8f8a', ['portrait', 'legs']]];
$('shortcuts').append(...SHORTCUTS.map(([i, title, tile, dye, to]) => { const b = button('', '', () => choose(to)); b.innerHTML = icon(i); b.append(title); b.style.setProperty('--tile', tile); b.style.setProperty('--dye', dye); return b; }));
for (const [id, name, text = ''] of [['dockEdit', 'home', 'Trang chủ'], ['dockCamera', 'camera'], ['dockCollage', 'collage', 'Ghép ảnh'], ['close', 'close'], ['undo', 'undo'], ['redo', 'redo'], ['compare', 'compare'], ['cancel', 'close'], ['accept', 'check'], ['collageClose', 'close'], ['doneBack', 'back'], ['doneHome', 'home']]) { $(id).innerHTML = icon(name); $(id).append(text); }
$('dockEdit').style.color = 'var(--text-pink)';
$('start').onclick = () => choose(null);
$('oneTap').innerHTML = `${icon('spark')}Làm đẹp 1 chạm`; $('oneTap').onclick = () => choose(['auto']);
$('auto').innerHTML = `${icon('spark')}1 chạm`; $('auto').setAttribute('aria-label', 'Làm đẹp 1 chạm'); $('auto').onclick = () => openTool(AUTO);
$('dockEdit').onclick = () => $('home').scrollTo({ top: 0, behavior: 'smooth' });
$('dockCamera').onclick = openCamera;
$('dockCollage').onclick = () => $('files').click();
$('resume').onclick = async () => { const [photo, last, file, turns] = await Promise.all([store.get('photo').then(unpacked), store.get('edits'), store.get('original'), store.get('turns')]), original = await unpacked(file); if (photo) openPhoto(photo, { restored: last ?? newEdits(), kept: { original, turns, lost: !!file && !original } }); else $('resume').hidden = true; };
$('file').onchange = $('camera').onchange = e => { const [f] = e.target.files; e.target.value = ''; if (f) openPhoto(f, { jump }); };
$('who').onclick = switchWho;
for (const b of document.querySelectorAll('#ask [data-who]')) b.onclick = () => $('ask').close(b.dataset.who);
$('reset').onclick = backToOriginal;
$('undo').onclick = () => travel(past, future);
$('redo').onclick = () => travel(future, past);
$('cancel').onclick = cancelTool; $('accept').onclick = acceptTool;
$('close').onclick = () => { if (busy) return; if (tool) return cancelTool(); if (saved || (!past.length && !fromCamera)) leave(); else $('leave').showModal(); };
$('discard').onclick = async () => { $('leave').close(); clearTimeout(draftTimer); await store.clear(); leave(); };
const leave = () => fromCamera ? openCamera() : goHome();
$('stay').onclick = () => $('leave').close();
$('save').onclick = async () => { if (busy) return; if (tool) await acceptTool(); await document.fonts.ready; finish(() => flat(PHOTO_SIDE), 'editor'); };
$('doneBack').onclick = () => { show(doneFrom); if (doneFrom === 'editor') refresh(); else collage.show(); };
$('doneHome').onclick = goHome; $('another').onclick = () => { if (fromCamera) return openCamera(); goHome(); choose(null); };
const PHONE = window.XinhApp; // Present only inside the Android and iPhone apps.
/** Hands the photo to the app around this page. `act` is 'save' or 'share'. One at a time: a photo travels in parts. */
let handing = Promise.resolve();
const toPhone = (file, act) => { const turn = handing.then(() => handOver(file, act)); handing = turn.catch(() => {}); return turn; };
async function handOver(file, act) {
  const check = error => { if (error) throw new Error(error); }, bytes = new Uint8Array(await file.arrayBuffer()), step = 3 << 18;
  check(await PHONE.begin());
  for (let i = 0; i < bytes.length; i += step) {
    let text = '';
    for (let k = i; k < Math.min(i + step, bytes.length); k += 32768) text += String.fromCharCode(...bytes.subarray(k, Math.min(k + 32768, i + step)));
    check(await PHONE.add(btoa(text)));
  }
  check(await PHONE[act](file.name, file.type));
}
async function shareFile(file) {
  if (PHONE) { try { await toPhone(file, 'share'); } catch (error) { console.error(error); $('saveError').textContent = 'Chưa mở được bảng chia sẻ. Bạn hãy thử lại.'; } return; }
  try { await navigator.share({ files: [file] }); } catch (error) { if (error.name !== 'AbortError') $('saveError').textContent = 'Chưa mở được bảng chia sẻ. Bạn hãy giữ vào ảnh để lưu.'; }
}
function resultFile() {
  const kind = goal === 'social' ? network[0].toLowerCase() : { ultra: 'ultra', new: 'gon', orig: 'goc' }[goal], name = `xinh-lung-linh-${kind}-${Date.now()}.${format === 'png' ? 'png' : 'jpg'}`;
  return new File([resultBlob], name, { type: `image/${format}` });
}
$('share').onclick = () => shareFile(resultFile());
$('download').onclick = async () => {
  const file = resultFile(), { name } = file;
  if (PHONE) {
    try { await toPhone(file, 'save'); $('saveError').textContent = ''; toast(PHONE.saved ?? 'Đã lưu vào thư viện ảnh, album Xinh lung linh.'); }
    catch (error) { console.error(error); $('saveError').textContent = `Chưa lưu được ảnh. Bạn hãy thử lại. (${error.message.slice(0, 80)})`; }
    return;
  }
  if (!downloads && !ANDROID && navigator.canShare?.({ files: [file] })) return shareFile(file); // On iPhone this sheet offers "Lưu hình ảnh".
  if (!downloads) { // Android's sheet has no "save", so the photo goes straight to the phone.
    const a = el('a'); a.href = resultURL; a.download = name; a.click();
    if (ANDROID) toast('Đã lưu vào thư mục Tải xuống. Mở Google Photos hoặc Bộ sưu tập để xem.');
    return;
  }
  try { await downloads.save({ filename: name, data: resultBlob }); $('saveError').textContent = ''; }
  catch (error) { console.error(error); $('saveError').textContent = 'Chưa tải được file. Bạn hãy giữ vào ảnh để lưu.'; }
};
const compare = on => { if (comparing !== on) { comparing = on; if (!on) $('work').hidden = true; hint(on ? 'Ảnh gốc' : tool?.hint ?? ''); draw(); } };
$('compare').onpointerdown = e => { $('compare').setPointerCapture(e.pointerId); compare(true); };
$('compare').onpointerup = $('compare').onpointercancel = $('compare').onlostpointercapture = () => compare(false);
$('compare').onkeydown = e => { if (e.key === ' ') compare(true); }; $('compare').onkeyup = () => compare(false);
$('stage').oncontextmenu = $('compare').oncontextmenu = e => e.preventDefault();
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files].find(f => f.type.startsWith('image/')); if (f) openPhoto(f); });
const watch = new ResizeObserver(() => { if (engine?.photo) draw(); if (collage?.items && !$('collage').hidden) collage.show(); });
watch.observe($('stage')); watch.observe($('collageStage'));

// ---- Collage
$('files').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  if (files.length < 2) return toast('Chọn từ 2 đến 6 ảnh để ghép.');
  if (files.length > 6) toast('Chỉ ghép 6 ảnh đầu tiên.');
  collage ??= new Collage($('collageView'));
  try { await working('Đang mở ảnh', () => collage.open(files)); show('collage'); collagePanel(); collage.show(); } catch (error) { console.error(error); toast('Có ảnh không đọc được. Hãy chọn lại.'); }
};
function collagePanel() {
  const set = part => { Object.assign(collage, part); collage.show(); collagePanel(); }, live = (label, key) => { const s = slider(label, collage[key], false, v => { collage[key] = v; collage.show(); }, () => {}); s.prepend(el('span', '', label)); return s; };
  $('collagePanel').replaceChildren(
    row('chips', ...collage.layouts.map((cells, i) => { const b = button('layout', '', () => set({ layout: i }), collage.layout === i); b.setAttribute('aria-label', `Bố cục ${i + 1}`); b.append(...cells.map(c => { const k = el('b'); ['left', 'top', 'width', 'height'].forEach((s, n) => { k.style[s] = `${c[n] * 84 + (n < 2 ? 8 : 0)}%`; }); return k; })); return b; }),
      ...RATIOS.map(([n, r]) => { const b = button('chip', n, () => set({ ratio: r }), collage.ratio === r); b.style.alignSelf = 'center'; return b; })),
    live('Viền', 'gap'), live('Bo góc', 'round'),
    row('dots', ...['#ffffff', '#1b1b1f', '#ffc4d8', '#ffe7c9', '#cfe3f5', '#d9ccf5', '#cfe9d6'].map(c => swatch(c, collage.color === c, () => set({ color: c })))));
}
$('collageClose').onclick = goHome;
$('collageNext').onclick = () => openPhoto(collage.picture());

if (PHONE) $('camNative').hidden = true; // Its own camera screen is the only one here.
$('share').hidden = !PHONE && (!ANDROID || !navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] }));
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); $('install').innerHTML = icon('down'); $('install').append('Cài app vào máy'); $('install').hidden = false;
  $('install').onclick = async () => { $('install').hidden = true; await e.prompt(); };
});
addEventListener('appinstalled', () => { $('install').hidden = true; });

// Version 1.1 of the iPhone app captured inside itself to allow focusing, which showed only black on a real phone.
PHONE?.plainCamera?.();
goHome();
prepare().catch(() => {});
if (!window.claude && window === window.top) { $('download').hidden = false; }
window.claude?.use?.('downloads').then(d => { downloads = d; $('download').hidden = !d; }).catch(() => {});
