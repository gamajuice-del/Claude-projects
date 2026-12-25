// Opens the best camera for hand tracking (the widest rear lens the phone exposes) and feeds
// frames, stamped with their exposure time, to the worker. Never queues: always the newest frame.
export class HandCamera {
  constructor({ onResult, onStatus }) { this.onResult = onResult; this.onStatus = onStatus ?? (() => {}); this.video = document.createElement('video'); Object.assign(this.video, { muted: true, playsInline: true, autoplay: true }); this.video.setAttribute('playsinline', ''); this.busy = false; this.ready = false; this.ms = 0; this.delegate = ''; this.size = 448; this.minGap = 0; this.last = 0; this.wide = false; this.bright = 1; this.running = false; this.camLag = 0.035; }
  loadModel(delegate) {
    if (this.worker) return this.modelP; this.modelP = new Promise((res, rej) => {
      try { this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); } catch (e) { rej(e); return; }
      this.worker.onerror = (e) => { this.failed = e.message || 'worker failed'; this.onStatus('error', this.failed); rej(new Error(this.failed)); };
      this.worker.onmessage = ({ data: m }) => {
        if (m.type === 'progress') this.onStatus('progress', m.p); else if (m.type === 'ready') { this.ready = true; this.delegate = m.delegate; this.onStatus('ready', m.delegate); res(m.delegate); }
        else if (m.type === 'error') { this.failed = m.message; this.onStatus('error', m.message); rej(new Error(m.message)); }
        else if (m.type === 'result') { this.busy = false; this.ms += (m.ms - this.ms) * 0.15; if (m.err) this.onStatus('frame-error', m.err); this.onResult(m, m.t / 1000); }
      };
      this.worker.postMessage({ type: 'init', model: new URL('../../vendor/mediapipe/hand_landmarker.task', import.meta.url).href, delegate, warm: true });
    }); this.modelP.catch(() => {}); return this.modelP;
  }
  async open(facing = 'environment') {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('This browser gives no camera access'), { name: 'NotFoundError' });
    const want = (extra) => ({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60, min: 15 }, ...extra } }); this.close();
    let s; try { s = await navigator.mediaDevices.getUserMedia(want({ facingMode: { ideal: facing } })); } catch (e) { if (e.name !== 'OverconstrainedError') throw e; s = await navigator.mediaDevices.getUserMedia({ video: true }); }
    this.wide = false; const real = s.getVideoTracks()[0].getSettings?.().facingMode;
    if (facing === 'environment') try {
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); const uw = cams.find((d) => /ultra.?wide|0[.,]5|gran angular|grand.?angle|weitwinkel/i.test(d.label) && !/front/i.test(d.label));
      if (uw) { const s2 = await navigator.mediaDevices.getUserMedia(want({ deviceId: { exact: uw.deviceId } })).catch(() => null); if (s2) { s.getTracks().forEach((t) => t.stop()); s = s2; this.wide = true; } }
      const tr = s.getVideoTracks()[0], cap = tr.getCapabilities?.(); if (!this.wide && cap?.zoom && cap.zoom.min < 0.95) { await tr.applyConstraints({ advanced: [{ zoom: cap.zoom.min }] }); this.wide = true; }
    } catch { /* the default lens still works */ }
    this.stream = s; this.selfie = facing === 'user' || real === 'user'; this.video.srcObject = s; await this.video.play().catch(() => {}); this.running = true; this.pump(); return this;
  }
  close() { this.running = false; this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; }
  // vertical field of view of the delivered frames, from the lens class (long side ~67 deg main, ~100 deg ultra-wide)
  fov() { const w = this.video.videoWidth || 640, h = this.video.videoHeight || 480, long = Math.tan(((this.wide ? 100 : 67) * Math.PI) / 360); const tv = w >= h ? (long * h) / w : long; return { fovY: (Math.atan(tv) * 360) / Math.PI, aspect: w / h }; }
  pump() {
    if (!this.running) return; const v = this.video;
    const next = (now, meta) => { if (!this.running) return; const cap = meta?.captureTime ?? (meta?.presentationTime ? meta.presentationTime - this.camLag * 1000 : performance.now() - this.camLag * 1000 - 8); this.grab(cap); this.arm(next); }; this.arm(next); void v;
  }
  arm(cb) { const v = this.video; if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(cb); else setTimeout(() => { if (v.currentTime !== this.ct) { this.ct = v.currentTime; } cb(performance.now()); }, 30); }
  async grab(cap) {
    const v = this.video, now = performance.now(); if (this.busy || !this.ready || !v.videoWidth || now - this.last < this.minGap || document.hidden) return; this.busy = true; this.last = now; const k = Math.min(1, this.size / Math.max(v.videoWidth, v.videoHeight)), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    try {
      let bmp; if (!this.noResize) try { bmp = await createImageBitmap(v, { resizeWidth: w, resizeHeight: h, resizeQuality: 'low' }); } catch { this.noResize = true; }
      if (!bmp) { this.cv ??= document.createElement('canvas'); if (this.cv.width !== w) { this.cv.width = w; this.cv.height = h; } this.cv.getContext('2d').drawImage(v, 0, 0, w, h); bmp = await createImageBitmap(this.cv); }
      if (now - (this.lb ?? 0) > 1500) { this.lb = now; this.lc ??= Object.assign(document.createElement('canvas'), { width: 16, height: 12 }); const g = this.lc.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, 16, 12); const d = g.getImageData(0, 0, 16, 12).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; this.bright = s / (d.length * 0.75 * 255); }
      this.worker.postMessage({ type: 'frame', bitmap: bmp, t: cap }, [bmp]);
    } catch { this.busy = false; }
  }
}
