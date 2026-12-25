// Runs the hand landmark network off the main thread so detection never costs a rendered frame.
import { HandLandmarker } from '../../vendor/mediapipe/vision_bundle.mjs';
let lm = null, lastTs = 0; const base = new URL('../../vendor/mediapipe/', import.meta.url).href;
async function load(modelUrl) {
  const res = await fetch(modelUrl); if (!res.ok) throw new Error('model ' + res.status); const total = +res.headers.get('content-length') || 7819105; const rd = res.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; postMessage({ type: 'progress', p: Math.min(1, n / total) }); }
  const buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; } return buf;
}
const opts = (buf, delegate) => ({ baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.45, minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.4 });
onmessage = async ({ data: m }) => {
  if (m.type === 'init') {
    const files = { wasmLoaderPath: base + 'vision_wasm_module_internal.js', wasmBinaryPath: base + 'vision_wasm_module_internal.wasm' };
    try {
      const buf = await load(m.model); let used = m.delegate ?? 'GPU';
      try { lm = await HandLandmarker.createFromOptions(files, opts(buf.slice(), used)); if (m.warm) { const c = new OffscreenCanvas(256, 192), g = c.getContext('2d'); g.fillStyle = '#876'; g.fillRect(0, 0, 256, 192); lm.detectForVideo(c.transferToImageBitmap(), ++lastTs); } }
      catch (e) { if (used === 'CPU') throw e; used = 'CPU'; try { lm?.close(); } catch {} lm = await HandLandmarker.createFromOptions(files, opts(buf.slice(), 'CPU')); }
      postMessage({ type: 'ready', delegate: used });
    } catch (e) { postMessage({ type: 'error', message: String(e?.message || e) }); }
  } else if (m.type === 'frame') {
    if (!lm) { m.bitmap.close?.(); return; }
    const t0 = performance.now(); let hands = [], err = null;
    try {
      lastTs = Math.max(lastTs + 1, Math.round(m.t * 1000)); const r = lm.detectForVideo(m.bitmap, lastTs), side = r.handedness ?? r.handednesses;
      hands = r.landmarks.map((l, i) => ({ lm: l.map((p) => [p.x, p.y]), world: r.worldLandmarks[i].map((p) => [p.x, p.y, p.z]), label: side[i][0].categoryName, score: side[i][0].score }));
    } catch (e) { err = String(e?.message || e); }
    m.bitmap.close?.(); postMessage({ type: 'result', t: m.t, hands, ms: performance.now() - t0, err });
  }
};
