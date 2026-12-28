// Finds faces, hair and people on the device. Models and runtime are served beside this page;
// the models are base64 text because the host does not serve unknown binary types.
import { faceFromLandmarks } from './core.js';

const SIZES = { 'vision_wasm_internal.wasm': 13793926, 'face_landmarker.txt': 5011464, 'selfie_segmenter.txt': 21829116 };
const beside = name => new URL(`./vendor/${name}`, import.meta.url).href;
const listeners = new Set(), got = {};
/** Calls back with 0..1 while anything is downloading. Returns a function that stops it. */
export const onProgress = act => { listeners.add(act); return () => listeners.delete(act); };

async function bytes(name) {
  const response = await fetch(beside(name));
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const reader = response.body.getReader(), parts = [];
  got[name] = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got[name] += value.length;
    const names = Object.keys(got), p = names.reduce((a, n) => a + got[n], 0) / names.reduce((a, n) => a + SIZES[n], 0);
    listeners.forEach(act => act(Math.min(p, 1)));
  }
  return new Blob(parts, { type: name.endsWith('.wasm') ? 'application/wasm' : 'text/plain' });
}
const once = start => { let ready; return () => ready ??= start().catch(error => { ready = null; throw error; }); };
const model = async name => Uint8Array.from(atob(await (await bytes(name)).text()), c => c.charCodeAt(0));

const runtime = once(async () => {
  const [vision, wasm] = await Promise.all([import('./vendor/vision_bundle.js'), bytes('vision_wasm_internal.wasm')]);
  return { vision, files: { wasmLoaderPath: beside('vision_wasm_internal.js'), wasmBinaryPath: URL.createObjectURL(wasm) } };
});
const landmarker = once(async () => {
  const [{ vision, files }, modelAssetBuffer] = await Promise.all([runtime(), model('face_landmarker.txt')]);
  return vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 4 });
});
const segmenter = once(async () => {
  const [{ vision, files }, modelAssetBuffer] = await Promise.all([runtime(), model('selfie_segmenter.txt')]);
  return vision.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetBuffer, delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
});

/** For the camera: returns a function that finds up to two faces in the next frame, fast enough to follow them. */
export const watchFaces = once(async () => {
  const [{ vision, files }, modelAssetBuffer] = await Promise.all([runtime(), model('face_landmarker.txt')]);
  const finder = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer, delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 2 });
  let time = 0;
  return canvas => finder.detectForVideo(canvas, time = Math.max(time + 1, performance.now())).faceLandmarks.map(faceFromLandmarks);
});
export const prepare = landmarker;
export const detectFaces = async canvas => (await landmarker()).detect(canvas).faceLandmarks.map(faceFromLandmarks);

/** Hair and whole person as low-resolution floats. */
export async function segment(canvas, ready) {
  const tool = await segmenter(); ready?.();
  const small = document.createElement('canvas');
  small.width = small.height = 256;
  small.getContext('2d').drawImage(canvas, 0, 0, 256, 256);
  const result = tool.segment(small), [back, hair] = result.confidenceMasks, w = back.width, h = back.height;
  const out = { w, h, hair: hair.getAsFloat32Array().slice(), person: back.getAsFloat32Array().map(v => 1 - v) };
  result.close();
  return out;
}
