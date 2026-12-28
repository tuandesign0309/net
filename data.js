// Every tool, filter and look, as data. Add one here and it appears in the app.

export const KEYS = ['smooth', 'brighten', 'dark', 'teeth', 'matte', 'eyeLight', 'glow',
  'slim', 'jaw', 'cheek', 'chin', 'forehead', 'head', 'eyes', 'eyeGap', 'nose', 'lipSize', 'smile',
  'lip', 'blush', 'shadow', 'liner', 'lash', 'brow', 'lens', 'contour', 'beard', 'goatee', 'shave',
  'hair', 'bgBlur', 'bgMix',
  'exposure', 'contrast', 'saturation', 'warmth', 'tint', 'highlights', 'shadows', 'sharpen', 'fade', 'vignette', 'grain'];

export const newEdits = () => ({
  who: 'f', // 'f' or 'm': which looks, tools and one-tap values are offered
  v: Object.fromEntries(KEYS.map(k => [k, 0])),
  c: { lip: '#c8324a', blush: '#f0727f', shadow: '#a8584a', lens: '#7a5a3a', brow: '#4a3328', hair: '#8a3b2a', beard: '#2a1c17', bgA: '#ffffff', bgB: '#ffffff' },
  filter: 'none', filterStrength: 0.8, look: 'none', lookStrength: 0.8,
  auto: null, autoStrength: 0.8, autoOff: [],
  mesh: null, objects: [], frame: 'none',
});

const slider = (key, title, icon, more) => ({ kind: 'slider', key, title, icon, ...more });
const paint = (key, title, icon, colors) => slider(key, title, icon, { colors, start: 0.6 });

const BEARD = ['#2a1c17', '#15110f', '#4a3022', '#6b4a33', '#7d7a78'];
const RESHAPE = [slider('slim', 'Thon mặt'), slider('jaw', 'Hàm', '', { two: 1 }), slider('cheek', 'Gò má'), slider('chin', 'Cằm', '', { two: 1 }), slider('forehead', 'Trán', '', { two: 1 }), slider('head', 'Đầu nhỏ'),
  slider('eyes', 'Mắt to'), slider('eyeGap', 'Cách mắt', '', { two: 1 }), slider('nose', 'Mũi thon'), slider('lipSize', 'Môi dày', '', { two: 1 }), slider('smile', 'Cười', '', { two: 1 })];

export const TABS = [
  { id: 'look', title: 'Xu hướng' },
  { id: 'portrait', title: 'Chân dung', tools: [
    slider('smooth', 'Mịn da', 'drop', { face: 1 }),
    { kind: 'brush', id: 'heal', title: 'Xoá mụn', icon: 'dot', hint: 'Chạm vào từng nốt mụn hoặc vết thâm', size: 0.25 },
    { kind: 'group', id: 'reshape', title: 'Khuôn mặt', icon: 'face', items: RESHAPE, face: 1 },
    slider('brighten', 'Sáng da', 'sun', { face: 1 }),
    slider('dark', 'Quầng thâm', 'under', { face: 1 }),
    slider('teeth', 'Trắng răng', 'tooth', { face: 1 }),
    slider('eyeLight', 'Sáng mắt', 'eye', { face: 1 }),
    slider('matte', 'Giảm bóng', 'shine', { face: 1 }),
    slider('glow', 'Khối sáng', 'spark', { face: 1 }),
    { kind: 'brush', id: 'push', title: 'Nắn dáng', icon: 'push', hint: 'Kéo để thon eo, tay, chân hoặc tóc', size: 0.5 },
    { kind: 'legs', id: 'legs', title: 'Kéo chân', icon: 'legs' },
  ] },
  { id: 'makeup', title: 'Chải chuốt', face: 1, who: 'm', tools: [
    paint('beard', 'Râu quai nón', 'beard', BEARD), paint('goatee', 'Ria và cằm', 'goatee', BEARD),
    slider('shave', 'Mờ chân râu', 'razor', { start: 0.6 }),
    paint('brow', 'Lông mày', 'brow', ['#2e221d', '#1d1715', '#4a3328', '#6e4c38']),
    slider('contour', 'Hàm rõ nét', 'contour', { start: 0.5 }),
    { ...paint('lip', 'Môi hồng hào', 'lips', ['#b5675e', '#a8584f', '#c47a70']), start: 0.3 },
    paint('lens', 'Kính áp tròng', 'lens', ['#7a5a3a', '#8a8f98', '#4f7ea8', '#5e8a6a']),
  ] },
  { id: 'makeup', title: 'Trang điểm', face: 1, who: 'f', tools: [
    paint('lip', 'Son môi', 'lips', ['#c8324a', '#a3172e', '#e0566a', '#d9705f', '#b5524a', '#8c2f3b', '#e8879a', '#c94f7c', '#7a2233']),
    paint('blush', 'Má hồng', 'blush', ['#f0727f', '#f59a86', '#e8637f', '#f2a0b0', '#d9776a']),
    paint('shadow', 'Phấn mắt', 'shadow', ['#a8584a', '#c98a6a', '#8c5a6e', '#d07a8a', '#6b5a7e', '#7a6a4a', '#4a4a5e']),
    slider('liner', 'Kẻ mắt', 'liner', { start: 0.6 }),
    slider('lash', 'Lông mi', 'lash', { start: 0.6 }),
    paint('brow', 'Lông mày', 'brow', ['#4a3328', '#2e221d', '#6e4c38', '#8a6a50', '#55423f']),
    paint('lens', 'Kính áp tròng', 'lens', ['#7a5a3a', '#8a8f98', '#4f7ea8', '#5e8a6a', '#a87a4a', '#7a6aa8']),
    slider('contour', 'Tạo khối', 'contour', { start: 0.5 }),
  ] },
  { id: 'filter', title: 'Bộ lọc' },
  { id: 'edit', title: 'Chỉnh sửa', tools: [
    { kind: 'crop', id: 'crop', title: 'Cắt, xoay', icon: 'crop' },
    { kind: 'brush', id: 'erase', title: 'Xoá vật thể', icon: 'eraser', hint: 'Tô kín vật cần xoá rồi nhấc tay', size: 0.35 },
    slider('exposure', 'Độ sáng', 'sun', { two: 1 }), slider('contrast', 'Tương phản', 'half', { two: 1 }),
    slider('saturation', 'Bão hoà', 'drop', { two: 1 }), slider('warmth', 'Độ ấm', 'warm', { two: 1 }), slider('tint', 'Sắc hồng', 'tint', { two: 1 }),
    slider('highlights', 'Vùng sáng', 'high', { two: 1 }), slider('shadows', 'Vùng tối', 'low', { two: 1 }),
    slider('sharpen', 'Độ nét', 'tri'), slider('fade', 'Phai màu', 'fade'), slider('vignette', 'Tối góc', 'vig'), slider('grain', 'Hạt phim', 'grain'),
    { kind: 'brush', id: 'mosaic', title: 'Làm mờ ô', icon: 'grid', hint: 'Tô vùng cần che', size: 0.35 },
  ] },
  { id: 'scene', title: 'Nền & tóc', tools: [
    slider('hair', 'Nhuộm tóc', 'hair', { segment: 1, start: 0.7, colors: ['#8a3b2a', '#5a2a22', '#b5653a', '#d0a060', '#c9b49a', '#a8506e', '#e08aa8', '#6a4a8a', '#3a5a8a', '#4a7a6a', '#8a8f98'] }),
    slider('bgBlur', 'Xoá phông', 'blur', { segment: 1, start: 0.5 }),
    { kind: 'scene', id: 'bg', title: 'Đổi nền', icon: 'bg', segment: 1 },
  ] },
  { id: 'fun', title: 'Trang trí', tools: [
    { kind: 'text', id: 'text', title: 'Chữ', icon: 'text' },
    { kind: 'sticker', id: 'sticker', title: 'Sticker', icon: 'smile' },
    { kind: 'draw', id: 'draw', title: 'Vẽ', icon: 'pen' },
    { kind: 'frame', id: 'frame', title: 'Khung', icon: 'frame' },
  ] },
];

// [id, title, group, grade]
const F = (id, title, group, g = {}) => ({ id, title, group, g });
export const FILTERS = [
  F('none', 'Gốc', ''),
  F('milk', 'Sữa', 'Chân dung', { exposure: 0.22, contrast: -0.18, saturation: -0.12, fade: 0.04, hi: [0.01, 0, 0.01] }),
  F('peach', 'Đào', 'Chân dung', { exposure: 0.14, contrast: -0.08, saturation: 0.05, warmth: 0.15, hi: [0.03, 0, 0.008] }),
  F('rose', 'Hồng phấn', 'Chân dung', { exposure: 0.16, contrast: -0.06, saturation: -0.05, tint: 0.35, hi: [0.02, 0, 0.012] }),
  F('honey', 'Mật ong', 'Chân dung', { exposure: 0.1, warmth: 0.4, saturation: 0.05, hi: [0.02, 0.01, -0.02] }),
  F('glass', 'Trong', 'Chân dung', { exposure: 0.18, contrast: 0.05, saturation: 0.08, warmth: -0.1 }),
  F('latte', 'Latte', 'Chân dung', { exposure: 0.06, saturation: -0.28, warmth: 0.32, fade: 0.05 }),
  F('pearl', 'Ngọc trai', 'Chân dung', { exposure: 0.2, contrast: -0.1, saturation: -0.2, warmth: -0.05, tint: 0.12, fade: 0.03 }),
  F('petal', 'Cánh hoa', 'Chân dung', { exposure: 0.12, contrast: -0.04, saturation: 0.08, warmth: 0.05, tint: 0.4, fade: 0.03 }),
  F('glowy', 'Căng bóng', 'Chân dung', { exposure: 0.2, contrast: 0.08, saturation: 0.04, warmth: 0.08, tint: 0.08 }),
  F('cream', 'Kem', 'Chân dung', { exposure: 0.16, contrast: -0.14, saturation: -0.1, warmth: 0.25, fade: 0.05 }),
  F('seoul', 'Seoul', 'Hàn Quốc', { exposure: 0.18, contrast: 0.02, saturation: -0.15, warmth: -0.12, tint: 0.12, fade: 0.04 }),
  F('snow', 'Tuyết', 'Hàn Quốc', { exposure: 0.28, contrast: -0.12, saturation: -0.25, warmth: -0.2, tint: 0.05, fade: 0.03 }),
  F('cafe-k', 'Quán nhỏ', 'Hàn Quốc', { exposure: 0.08, contrast: -0.06, saturation: -0.18, warmth: 0.22, tint: 0.05, fade: 0.07 }),
  F('hanok', 'Hanok', 'Hàn Quốc', { exposure: 0.05, contrast: 0.05, saturation: -0.15, warmth: 0.3, tint: -0.06, fade: 0.05, lo: [0.015, 0.005, 0] }),
  F('spring', 'Xuân', 'Hàn Quốc', { exposure: 0.16, contrast: -0.06, saturation: 0.1, warmth: 0.05, tint: 0.3, fade: 0.03, hi: [0.01, 0, 0.015] }),
  F('jeju', 'Jeju', 'Hàn Quốc', { exposure: 0.14, contrast: 0.02, saturation: 0.08, warmth: -0.18, tint: -0.08, fade: 0.03, lo: [0, 0.01, 0.02] }),
  F('idol', 'Sân khấu', 'Hàn Quốc', { exposure: 0.12, contrast: 0.15, saturation: 0.05, warmth: -0.12, tint: 0.25, lo: [0.01, -0.005, 0.03] }),
  F('film', 'Phim', 'Phim', { contrast: 0.1, saturation: -0.2, fade: 0.07, lo: [-0.01, 0.015, 0.01], hi: [0.03, 0.01, -0.03] }),
  F('kodak', 'Chiều vàng', 'Phim', { contrast: 0.12, saturation: 0.1, warmth: 0.38, fade: 0.05, lo: [0.02, 0, 0.01] }),
  F('fuji', 'Lá non', 'Phim', { contrast: 0.06, saturation: -0.05, tint: -0.3, fade: 0.05, lo: [0, 0.018, 0.012] }),
  F('retro', 'Hoài niệm', 'Phim', { contrast: -0.05, saturation: -0.3, warmth: 0.3, fade: 0.13, lo: [0.03, 0.01, 0.03] }),
  F('cine', 'Điện ảnh', 'Phim', { contrast: 0.2, saturation: -0.08, lo: [-0.02, 0.015, 0.045], hi: [0.045, 0.015, -0.03] }),
  F('digi', 'Máy cũ', 'Phim', { exposure: 0.12, contrast: 0.22, saturation: 0.12, warmth: -0.18, hi: [0, 0.01, 0.02] }),
  F('portra', 'Portra', 'Phim', { exposure: 0.1, contrast: -0.04, saturation: -0.08, warmth: 0.2, tint: 0.06, fade: 0.05, lo: [0.01, 0.008, 0.015], hi: [0.02, 0.008, -0.015] }),
  F('cinnamon', 'Quế', 'Phim', { contrast: 0.08, saturation: -0.15, warmth: 0.45, tint: 0.08, fade: 0.08, lo: [0.03, 0.008, 0] }),
  F('teal', 'Xanh cam', 'Phim', { contrast: 0.16, saturation: 0.05, warmth: 0.05, fade: 0.02, lo: [-0.03, 0.02, 0.04], hi: [0.05, 0.015, -0.05] }),
  F('expired', 'Phim quá hạn', 'Phim', { exposure: 0.04, contrast: -0.06, saturation: -0.25, warmth: 0.1, tint: -0.25, fade: 0.12, lo: [0.02, 0.02, 0.04], hi: [0.03, 0.02, -0.03] }),
  F('super8', 'Super 8', 'Phim', { exposure: 0.02, contrast: 0.1, saturation: -0.12, warmth: 0.5, tint: 0.1, fade: 0.1, lo: [0.05, 0.01, 0.02] }),
  F('sun', 'Nắng', 'Ngoài trời', { exposure: 0.08, contrast: 0.06, saturation: 0.14, warmth: 0.45 }),
  F('sea', 'Biển', 'Ngoài trời', { contrast: 0.08, saturation: 0.02, warmth: -0.38, lo: [-0.01, 0.01, 0.03] }),
  F('sky', 'Trời xanh', 'Ngoài trời', { exposure: 0.1, contrast: 0.1, saturation: 0.25, warmth: -0.15 }),
  F('dusk', 'Hoàng hôn', 'Ngoài trời', { contrast: 0.08, saturation: 0.12, warmth: 0.3, tint: 0.35, lo: [0.03, -0.005, 0.04] }),
  F('forest', 'Rừng', 'Ngoài trời', { contrast: 0.14, saturation: -0.08, tint: -0.22, lo: [-0.01, 0.015, 0] }),
  F('golden', 'Giờ vàng', 'Ngoài trời', { exposure: 0.06, contrast: 0.04, saturation: 0.12, warmth: 0.6, tint: 0.12, fade: 0.03, lo: [0.03, 0.005, 0] }),
  F('field', 'Đồng cỏ', 'Ngoài trời', { exposure: 0.1, contrast: 0.06, saturation: 0.18, warmth: 0.15, tint: -0.25 }),
  F('mist', 'Sương sớm', 'Ngoài trời', { exposure: 0.14, contrast: -0.22, saturation: -0.25, warmth: -0.15, fade: 0.12, lo: [0.01, 0.015, 0.025] }),
  F('autumn', 'Mùa thu', 'Ngoài trời', { exposure: 0.02, contrast: 0.1, saturation: 0.05, warmth: 0.5, tint: 0.05, fade: 0.04, lo: [0.02, 0, 0] }),
  F('winter', 'Mùa đông', 'Ngoài trời', { exposure: 0.12, contrast: 0.05, saturation: -0.3, warmth: -0.4, tint: 0.05, fade: 0.03 }),
  F('dalat', 'Đà Lạt', 'Ngoài trời', { exposure: 0.06, contrast: -0.05, saturation: -0.12, warmth: -0.1, tint: 0.12, fade: 0.08, lo: [0.01, 0.01, 0.03] }),
  F('tasty', 'Món ngon', 'Đồ ăn', { exposure: 0.1, contrast: 0.12, saturation: 0.25, warmth: 0.18 }),
  F('cafe', 'Cà phê', 'Đồ ăn', { contrast: 0.08, saturation: -0.1, warmth: 0.42, fade: 0.04 }),
  F('fresh', 'Tươi mát', 'Đồ ăn', { exposure: 0.16, contrast: 0.08, saturation: 0.22, warmth: -0.08, tint: -0.1 }),
  F('bakery', 'Tiệm bánh', 'Đồ ăn', { exposure: 0.14, contrast: -0.02, saturation: 0.08, warmth: 0.35, tint: 0.05, fade: 0.03 }),
  F('grill', 'Nướng', 'Đồ ăn', { exposure: 0.02, contrast: 0.2, saturation: 0.18, warmth: 0.35, tint: 0.05 }),
  F('dessert', 'Tráng miệng', 'Đồ ăn', { exposure: 0.18, contrast: -0.05, saturation: 0.1, warmth: 0.05, tint: 0.25, fade: 0.02 }),
  F('night', 'Phố đêm', 'Ban đêm', { contrast: 0.22, saturation: 0.1, tint: 0.25, lo: [0.01, -0.01, 0.06] }),
  F('neon', 'Neon', 'Ban đêm', { exposure: 0.04, contrast: 0.25, saturation: 0.3, warmth: -0.15, tint: 0.45, lo: [0.03, -0.02, 0.08] }),
  F('cyber', 'Cyber', 'Ban đêm', { exposure: 0.02, contrast: 0.3, saturation: 0.15, warmth: -0.4, tint: 0.2, lo: [-0.02, 0.01, 0.09], hi: [0.04, 0, 0.03] }),
  F('bar', 'Quán bar', 'Ban đêm', { exposure: -0.02, contrast: 0.18, warmth: 0.55, tint: 0.2, fade: 0.03, lo: [0.04, 0, 0.01] }),
  F('moon', 'Ánh trăng', 'Ban đêm', { exposure: -0.04, contrast: 0.12, saturation: -0.35, warmth: -0.5, fade: 0.04, lo: [0, 0.01, 0.05] }),
  F('tokyo', 'Tokyo', 'Ban đêm', { exposure: 0.04, contrast: 0.15, saturation: -0.05, warmth: -0.25, tint: -0.15, fade: 0.05, lo: [-0.01, 0.02, 0.04] }),
  F('sepia', 'Ảnh xưa', 'Hoài cổ', { saturation: -1, fade: 0.06, lo: [0.05, 0.02, -0.02], hi: [0.05, 0.02, -0.06] }),
  F('y2k', 'Y2K', 'Hoài cổ', { exposure: 0.18, contrast: 0.18, saturation: 0.2, warmth: -0.1, tint: 0.25, hi: [0.01, 0, 0.03] }),
  F('polar', 'Lấy liền', 'Hoài cổ', { exposure: 0.12, contrast: -0.08, saturation: -0.12, warmth: 0.15, tint: -0.05, fade: 0.12, lo: [0.02, 0.02, 0.05], hi: [0.02, 0.015, -0.02] }),
  F('saigon', 'Sài Gòn xưa', 'Hoài cổ', { exposure: 0.02, contrast: 0.04, saturation: -0.2, warmth: 0.5, tint: -0.08, fade: 0.1, lo: [0.04, 0.02, 0] }),
  F('album', 'Album cũ', 'Hoài cổ', { exposure: 0.06, contrast: -0.15, saturation: -0.4, warmth: 0.35, tint: 0.1, fade: 0.15, lo: [0.04, 0.015, 0.02] }),
  F('eighties', 'Thập niên 80', 'Hoài cổ', { exposure: 0.05, contrast: 0.08, saturation: 0.1, warmth: 0.2, tint: 0.4, fade: 0.08, lo: [0.05, 0, 0.05] }),
  F('mono', 'Đen trắng', 'Đen trắng', { contrast: 0.18, saturation: -1, fade: 0.02 }),
  F('ink', 'Mực đậm', 'Đen trắng', { contrast: 0.55, saturation: -1 }),
  F('silver', 'Bạc', 'Đen trắng', { exposure: 0.1, contrast: 0.05, saturation: -1, fade: 0.05 }),
  F('noir', 'Noir', 'Đen trắng', { exposure: -0.08, contrast: 0.4, saturation: -1 }),
  F('matte-bw', 'Mờ', 'Đen trắng', { exposure: 0.06, contrast: -0.1, saturation: -1, fade: 0.14 }),
  F('bluebw', 'Xanh đen', 'Đen trắng', { contrast: 0.18, saturation: -1, fade: 0.03, lo: [-0.01, 0.005, 0.045] }),
  F('cold', 'Lạnh', 'Cá tính', { contrast: 0.12, saturation: -0.35, warmth: -0.35, fade: 0.03 }),
  F('candy', 'Kẹo ngọt', 'Cá tính', { exposure: 0.14, contrast: 0.02, saturation: 0.3, warmth: -0.05, tint: 0.4, fade: 0.03 }),
  F('mint', 'Bạc hà', 'Cá tính', { exposure: 0.12, contrast: -0.05, saturation: -0.1, warmth: -0.25, tint: -0.35, fade: 0.05, lo: [0, 0.02, 0.02] }),
  F('grape', 'Nho tím', 'Cá tính', { exposure: 0.04, contrast: 0.1, saturation: -0.05, warmth: -0.2, tint: 0.6, fade: 0.04, lo: [0.03, -0.01, 0.06] }),
  F('ruby', 'Ruby', 'Cá tính', { contrast: 0.2, saturation: 0.05, warmth: 0.2, tint: 0.4, fade: 0.02, lo: [0.05, -0.01, 0.01] }),
  F('bleach', 'Bạc màu', 'Cá tính', { exposure: 0.08, contrast: 0.3, saturation: -0.5, warmth: 0.02, fade: 0.02 }),
];

// Tones mixed into the user's own values, plus makeup colors and a filter.
const L = (id, title, v, c = {}, filter = 'none', who = 'f') => ({ id, title, v, c, filter, who }), M = (...a) => ({ ...L(...a), who: 'm' });
export const LOOKS = [
  L('none', 'Gốc', {}),
  L('daily', 'Hằng ngày', { smooth: 0.55, brighten: 0.25, dark: 0.4, slim: 0.25, eyes: 0.2, lip: 0.35, blush: 0.25, brow: 0.25 }, { lip: '#d9705f' }),
  L('korean', 'Hàn Quốc', { smooth: 0.7, brighten: 0.45, dark: 0.5, slim: 0.35, eyes: 0.35, lip: 0.45, blush: 0.4, shadow: 0.25, lash: 0.4, eyeLight: 0.3 }, { lip: '#e0566a', blush: '#f2a0b0', shadow: '#d07a8a' }, 'milk'),
  L('peachy', 'Đào ngọt', { smooth: 0.6, brighten: 0.3, dark: 0.4, slim: 0.25, eyes: 0.25, lip: 0.5, blush: 0.55, shadow: 0.35 }, { lip: '#d9705f', blush: '#f59a86', shadow: '#c98a6a' }, 'peach'),
  L('glam', 'Dự tiệc', { smooth: 0.65, brighten: 0.2, dark: 0.5, slim: 0.35, jaw: 0.25, eyes: 0.25, lip: 0.8, shadow: 0.6, liner: 0.7, lash: 0.7, contour: 0.45, glow: 0.5, brow: 0.4 }, { lip: '#a3172e', shadow: '#8c5a6e' }),
  L('nude', 'Tự nhiên', { smooth: 0.45, brighten: 0.12, dark: 0.35, lip: 0.3, brow: 0.3, contour: 0.2, matte: 0.3 }, { lip: '#b5524a' }),
  L('doll', 'Búp bê', { smooth: 0.75, brighten: 0.45, slim: 0.4, eyes: 0.5, lens: 0.45, lip: 0.5, blush: 0.55, lash: 0.6, chin: -0.2 }, { lip: '#e8879a', blush: '#f0727f', lens: '#8a8f98' }, 'rose'),
  L('latte', 'Latte', { smooth: 0.55, dark: 0.4, slim: 0.25, lip: 0.55, shadow: 0.5, contour: 0.4, brow: 0.4, blush: 0.25 }, { lip: '#b5524a', shadow: '#a8584a', blush: '#d9776a' }, 'latte'),
  L('vintage', 'Cổ điển', { smooth: 0.5, dark: 0.35, lip: 0.85, liner: 0.6, lash: 0.4, brow: 0.4, grain: 0.35 }, { lip: '#a3172e' }, 'film'),
  M('m-daily', 'Hằng ngày', { smooth: 0.3, dark: 0.4, matte: 0.35, brow: 0.25, jaw: -0.15 }),
  M('m-sharp', 'Lịch lãm', { smooth: 0.35, dark: 0.45, matte: 0.45, brow: 0.45, contour: 0.5, jaw: -0.35, chin: 0.25, shave: 0.6, sharpen: 0.25, contrast: 0.12 }),
  M('m-idol', 'Hàn Quốc', { smooth: 0.6, brighten: 0.35, dark: 0.55, matte: 0.3, slim: 0.25, brow: 0.35, lip: 0.35, shave: 0.7, eyeLight: 0.3 }, { lip: '#c47a70' }, 'milk'),
  M('m-stubble', 'Phong trần', { smooth: 0.2, dark: 0.3, brow: 0.4, contour: 0.4, beard: 0.4, goatee: 0.45, jaw: -0.3, sharpen: 0.35 }, {}, 'film'),
  M('m-tan', 'Rám nắng', { smooth: 0.3, matte: 0.3, dark: 0.35, brow: 0.35, contour: 0.4, exposure: -0.1, warmth: 0.25, contrast: 0.12, jaw: -0.2 }, {}, 'sun'),
  M('m-gentle', 'Ria quý ông', { smooth: 0.3, dark: 0.4, matte: 0.35, brow: 0.4, goatee: 0.7, shave: 0, contour: 0.35, jaw: -0.2 }),
  M('m-cine', 'Điện ảnh', { smooth: 0.25, dark: 0.35, matte: 0.4, brow: 0.4, contour: 0.5, jaw: -0.3, chin: 0.2, sharpen: 0.3 }, {}, 'cine'),
  M('m-mono', 'Đen trắng', { smooth: 0.2, dark: 0.3, brow: 0.4, contour: 0.45, jaw: -0.3, sharpen: 0.35, grain: 0.25 }, {}, 'mono'),
];

export const SCENES = [['none', 'Nền gốc'], ['#ffffff', '#ffffff'], ['#f3d9e2', '#f3d9e2'], ['#cfe3f5', '#cfe3f5'], ['#2a5fb8', '#2a5fb8'], ['#1d1d22', '#1d1d22'], ['#ffd9e6', '#c9d8ff'], ['#ffe7c9', '#f7a7b8'], ['#bfe9e4', '#f6f0d0'], ['#7a5cc0', '#ec6f9c'], ['#f2efe9', '#c9bfb2'], ['#10223f', '#5a7fb5']];
export const STICKERS = [...'💖✨🌸🎀🦋⭐🌙☁️🌈🍓🍒🍑🌷🌻🍀🔥👑💋😎🥰😂😭🐱🐶🐰🧸🎂🎉🎄❄️'.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)].map(m => m[0]);
export const FONTS = [['Be Vietnam Pro', 'Hiện đại'], ['Lobster', 'Mềm mại'], ['Dancing Script', 'Viết tay'], ['Playfair Display', 'Cổ điển'], ['Oswald', 'Đậm cao']];
export const INKS = ['#ffffff', '#1b1b1f', '#ee4d86', '#e23b3b', '#f59a23', '#ffd84a', '#3fae6a', '#3a86e0', '#7a5cc0'];
export const FRAMES = [['none', 'Không'], ['white', 'Trắng'], ['black', 'Đen'], ['polaroid', 'Lấy liền'], ['pink', 'Hồng'], ['round', 'Bo góc'], ['film', 'Cuộn phim']];

// 24x24 stroke icons.
export const ICONS = {
  grid: 'M4 4h16v16H4zM9.300 4v16M14.700 4v16M4 9.300h16M4 14.700h16', bolt: 'M13 3L5.500 13.500H11L10 21l8-11h-5.500z', sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400',
  beard: 'M5 8v5c0 5 3.500 8 7 8s7-3 7-8V8M5 12c2 0 3-1 4-1.500 2-1 4-1 6 0 1 .5 2 1.500 4 1.500M9.500 14.500h5M9 3.500h6', goatee: 'M4 9c2.500 2 5.500 1.500 8-.5 2.500 2 5.500 2.500 8 .5-1.500 3-5.500 4-8 1.500C9.500 13 5.500 12 4 9zM9.500 16h5l-1 4.500h-3z', razor: 'M4 4h16v5H4zM12 9v3M10 12h4l-.5 9h-3z',
  drop: 'M12 3.500s6 6.500 6 11a6 6 0 01-12 0c0-4.500 6-11 6-11zM9.500 15a2.500 2.500 0 002.500 2.500', dot: 'M12 4a8 8 0 100 16 8 8 0 000-16zM10 10h.01M14.500 11.500h.01M11 14.500h.01M17.500 5.500l3-2',
  face: 'M6 9c0-4 2.500-6 6-6s6 2 6 6c0 6-2.500 12-6 12S6 15 6 9zM2 13h2.500M22 13h-2.500M9.500 10h.01M14.500 10h.01M10 15.500c1.200 1 2.800 1 4 0', sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400',
  under: 'M3 10s3.500-5 9-5 9 5 9 5-3.500 5-9 5-9-5-9-5zM12 8a2 2 0 100 4 2 2 0 000-4zM6 17.500c3.500 2.500 8.500 2.500 12 0', tooth: 'M7.500 3.500C4.500 3.500 4 6.500 4.500 9c.6 2.800 1.500 4 1.800 7 .2 2.500.7 4.500 2 4.500 1.700 0 1.200-5.500 3.700-5.500s2 5.500 3.700 5.500c1.300 0 1.800-2 2-4.500.3-3 1.200-4.200 1.800-7 .500-2.500 0-5.500-3-5.500-2 0-2.500 1-4.500 1s-2.500-1-4.500-1z',
  eye: 'M2.500 12S6 6 12 6s9.500 6 9.500 6-3.500 6-9.500 6-9.500-6-9.500-6zM12 9a3 3 0 100 6 3 3 0 000-6z', shine: 'M12 4a8 8 0 100 16 8 8 0 000-16zM8 11a4.500 4.500 0 013-3', spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM19 3v4M17 5h4',
  push: 'M8 3c0 5 3 5 3 9s-3 4-3 9M16 3c0 5-3 5-3 9s3 4 3 9M2 12h4M4.500 10L6.500 12l-2 2M22 12h-4M19.500 10l-2 2 2 2', legs: 'M8 3h8l-1 9 1 9h-3l-1-8-1 8H8l1-9zM20 8V4M20 16v4M18.500 5.500L20 4l1.500 1.500M18.500 18.500L20 20l1.500-1.500',
  lips: 'M2.500 12C6 8 8.500 6.500 10 6.500c1 0 1.500.8 2 .8s1-.8 2-.8c1.500 0 4 1.500 7.500 5.500-3 4-6 6-9.500 6s-6.500-2-9.500-6zM2.500 12c4-.8 6-.500 9.500 0 3.500-.500 5.500-.8 9.500 0', blush: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 9h.01M15 9h.01M5.500 14.500l2-2M8 15l2-2M14 15l2-2M16.500 15l2-2', shadow: 'M3 15s3.500-4 9-4 9 4 9 4M4 10c2-3.500 5-5 8-5s6 1.500 8 5M12 14a2 2 0 100 4 2 2 0 000-4z',
  liner: 'M3 15c3-5 6-7 9.500-7 3.500 0 6 2 7.500 4l2-3M12 12a2.500 2.500 0 100 5 2.500 2.500 0 000-5z', lash: 'M3 11c2.500 3.500 5.500 5 9 5s6.500-1.500 9-5M12 16v4M7 14.500L5.500 18M17 14.500l1.500 3.500M3.800 12L2 14M20.200 12l1.800 2', brow: 'M3 14c4-5.500 10-7.500 18-5-6.500 0-11 1.500-16 6z', lens: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6zM12 4v3M12 17v3M4 12h3M17 12h3', contour: 'M6 9c0-4 2.500-6 6-6s6 2 6 6c0 6-2.500 12-6 12S6 15 6 9zM8 12l2.500 5M16 12l-2.500 5',
  crop: 'M7 2v15h15M2 7h15v15', eraser: 'M8 20l-5-5L14 4l6 6-10 10zM8.500 9.500l6 6M10 20h11', half: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18M12 8h7.800M12 12h9M12 16h7.800', warm: 'M10 14.500V5a2 2 0 114 0v9.500a4 4 0 11-4 0zM12 9v8', tint: 'M12 21s-8-5-8-11a4.500 4.500 0 018-2.800A4.500 4.500 0 0120 10c0 6-8 11-8 11z',
  high: 'M4 20h16M4 20C8 20 9 6 20 5M15 9h.01', low: 'M4 5h16M4 20c11-1 12-15 16-15', tri: 'M12 4l9 16H3zM12 4v16', fade: 'M4 7h16M4 12h11M4 17h6', vig: 'M3 5h18v14H3zM12 8c3 0 5 1.800 5 4s-2 4-5 4-5-1.800-5-4 2-4 5-4z', grain: 'M6 6h.01M12 5h.01M18 7h.01M8 11h.01M15 11h.01M5 16h.01M11 16h.01M18 15h.01M9 20h.01M15 20h.01', grid: 'M4 4h16v16H4zM4 9.300h16M4 14.700h16M9.300 4v16M14.700 4v16',
  hair: 'M7 21c-2-3-3-7-3-10 0-5 3.500-8 8-8s8 3 8 8c0 3-1 7-3 10M8 11c3 0 6-1.500 7-4 .500 2 1.500 3.500 2 4 0 5-2 8-5 8s-4-3-4-8z', blur: 'M12 8.500a3 3 0 100-6 3 3 0 000 6zM6 21c0-6 2-9.500 6-9.500s6 3.500 6 9.500M3 6h2M3 11h2M2.500 16h2M19 6h2M19 11h2M19.500 16h2', bg: 'M3 4h18v16H3zM12 9a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM7.500 20c0-3 2-4.500 4.500-4.500s4.500 1.500 4.500 4.500M3 10l5-5M16 5l5 5',
  text: 'M5 7V4.500h14V7M12 4.500v15M9 19.500h6', smile: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 10h.01M15 10h.01M8 14.500c2 2.500 6 2.500 8 0', pen: 'M4 20l1-5L16 4l4 4L9 19zM13.500 6.500l4 4', frame: 'M3 3h18v18H3zM7 7h10v10H7z',
  down: 'M12 4v11M7.500 10.500L12 15l4.500-4.500M4.500 19.500h15', swap: 'M4 9a8.500 8.500 0 0115-2.500M20 3v4h-4M20 15a8.500 8.500 0 01-15 2.500M4 21v-4h4M12 9.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z', picture: 'M4 4h16v16H4zM4 16l4.500-4.500 4 4 3-3L20 17M15 7.500a1.500 1.500 0 100 3 1.500 1.500 0 000-3z', clock: 'M12 4a8.500 8.500 0 100 17 8.500 8.500 0 000-17zM12 8v4.500l3 2',
  close: 'M6 6l12 12M18 6L6 18', check: 'M4.500 12.500l5 5L20 7', undo: 'M8 5L4 9l4 4M4 9h10a5.500 5.500 0 010 11h-3', redo: 'M16 5l4 4-4 4M20 9H10a5.500 5.500 0 000 11h3', compare: 'M12 3v18M4 5h5v14H4zM15 5h5v14h-5z', camera: 'M4 7.500h3.500L9 5h6l1.500 2.500H20v11.500H4zM12 9.500a3.500 3.500 0 100 7 3.500 3.500 0 000-7z', home: 'M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z', collage: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z', back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', rotate: 'M5 9a8 8 0 111 8M5 4v5h5', flip: 'M12 3v18M9 7l-5 10h5zM15 7l5 10h-5z', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
};
