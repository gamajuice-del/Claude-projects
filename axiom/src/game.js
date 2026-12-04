// AXIOM game: the observer. A camera that can travel anywhere in 3D, turn to look
// from any side and zoom from the whole universe down to single particles, plus
// instruments and a journal. The observer changes nothing.
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
  const SYL = ['ka', 've', 'lo', 'tu', 'ris', 'an', 'me', 'qo', 'sa', 'dri', 'el', 'nu', 'zor', 'pha', 'ith', 'ul', 'ce', 'mor', 'ty', 'vas', 'or', 'ne', 'xi', 'bel'];
  const nameOf = (seed, id) => { const r = new A.RNG(A.hash32(seed, id, 'name')); let s = ''; for (let i = 0, n = 2 + r.int(2); i < n; i++) s += SYL[r.int(SYL.length)]; return s[0].toUpperCase() + s.slice(1); };

  const canvas = $('view'), overlay = $('overlay');
  const octx = overlay.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    overlay.width = canvas.width; overlay.height = canvas.height;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const G = {
    sim: null, view: null, worker: null, seed: 0, running: false, paused: false,
    cam: { tx: 0, ty: 0, tz: 0, yaw: 0.6, pitch: 0.42, dist: 900, fov: 0.96, mode: 0, sel: -1, bonds: true },
    speed: -1, maxSteps: 1, stepsPerSec: 0, inflight: 0, frameMs: 16,
    a: null, aAt: 0, aSteps: 0, reading: false, lastRead: 0,
    names: new Map(), selBody: -1, follow: false, picked: null,
    journal: [], seen: new Set(), shining: new Set(), structSeen: new Map(), stats0: null,
    keys: new Set(), drag: null,
  };
  window.AXIOM_GAME = G;
  const bodyName = (id) => { if (!G.names.has(id)) G.names.set(id, nameOf(G.seed, id)); return G.names.get(id); };
  const simTime = () => (G.sim ? G.sim.steps * L.K.dt : 0);

  // ---- start ---------------------------------------------------------------------
  async function begin() {
    const seed = parseInt($('seed').value, 10) >>> 0;
    const N = +$('size').value;
    $('begin').disabled = true; $('status').textContent = 'Starting the GPU…';
    try {
      G.sim = await A.Sim.create(N, seed);
    } catch (e) {
      $('status').textContent = e.noAdapter
        ? 'This browser supports WebGPU but did not give AXIOM a graphics card to use. This usually happens after the graphics driver crashed or reset: the browser then switches WebGPU off until it is restarted. Close every browser window (check it is not still running in the system tray) and open AXIOM again. If that does not help, open chrome://gpu and check that WebGPU is hardware accelerated; turning on "Use graphics acceleration when available" in the browser settings or updating the graphics driver usually fixes it.'
        : e.message + ' AXIOM needs WebGPU: a current Chrome or Edge, Safari 26 or later, or Firefox 141 or later on Windows.';
      $('begin').disabled = false;
      return;
    }
    // if the graphics card stops responding, say so instead of freezing
    G.sim.device.lost.then((info) => {
      if (info.reason === 'destroyed') return;
      G.running = false;
      toast('The graphics card stopped responding, so the universe has stopped. Reload the page and choose fewer particles. If AXIOM then reports no graphics card, restart the browser first.', 600000);
    });
    G.seed = seed;
    const g = A.genesis({ N, seed, half: G.sim.HALF });
    G.sim.upload(g);
    G.view = new A.View(G.sim, canvas);
    G.worker = new Worker('src/observe-worker.js');
    G.worker.onmessage = onWorker;
    Object.assign(G.cam, wholeView());
    $('title').hidden = true; $('hud').hidden = false;
    try { location.hash = 'seed' + seed; } catch (e) { /* no hash */ }
    G.running = true;
    log(`${fmt(g.count)} particles in ${g.clouds} turning clouds. Nothing else exists yet.`, 'cosmos');
    requestAnimationFrame(frame);
  }

  // ---- main loop -------------------------------------------------------------------
  let lastT = performance.now(), stepAcc = 0, stepWindow = performance.now();
  function frame() {
    if (!G.running) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    moveCamera(dt);
    const dev = G.sim.device;
    if (G.inflight < 2) {
      // one submission per frame: the steps of the law, then the particles, then their glow
      const enc = dev.createCommandEncoder();
      const n = G.paused ? 0 : G.speed < 0 ? Math.round(G.maxSteps) : G.speed;
      if (n) { G.sim.encode(enc, n); stepAcc += n; }
      G.view.encode(enc, G.cam, W, H);
      G.view.encodeHalo(enc, G.cam, W, H);
      dev.queue.submit([enc.finish()]);
      G.inflight++;
      const t0 = performance.now();
      dev.queue.onSubmittedWorkDone().then(() => {
        G.inflight--;
        const ms = performance.now() - t0;
        G.frameMs = G.frameMs * 0.9 + ms * 0.1;
        // Max speed: fit as many steps as the GPU can do in about 14 ms a frame
        if (G.speed < 0 && n) G.maxSteps = Math.max(1, Math.min(1024, G.maxSteps * (ms < 12 ? 1.12 : ms > 20 ? 0.85 : 1)));
      });
    }
    if (now - stepWindow > 1000) { G.stepsPerSec = (stepAcc * 1000) / (now - stepWindow); stepAcc = 0; stepWindow = now; }
    if (!G.reading && now - G.lastRead > 1500) readNow();
    drawOverlay();
    renderTop();
    requestAnimationFrame(frame);
  }

  async function readNow() {
    G.reading = true; G.lastRead = performance.now();
    try {
      const snap = await G.sim.read();
      G.worker.postMessage({ type: 'snapshot', parts: snap.parts, bonds: snap.bonds, stats: snap.stats, ring: snap.ring, steps: snap.steps, N: G.sim.N }, [snap.parts, snap.bonds]);
    } catch (e) { G.reading = false; }
  }

  function onWorker(e) {
    const m = e.data;
    if (m.type === 'analysis') {
      G.reading = false;
      const prev = G.a;
      G.a = m.a; G.aSteps = m.a.steps; G.aAt = performance.now();
      if (!G.stats0) G.stats0 = m.a.stats.slice();
      instruments(prev, m.a);
      renderPanel(); renderSurvey();
      if (G.picked) G.worker.postMessage({ type: 'inspect', id: G.picked.id });
    } else if (m.type === 'pick' || m.type === 'inspect') {
      G.picked = m.info;
      G.cam.sel = m.info ? m.info.id : -1;
      renderPanel();
    }
  }

  // ---- what the instruments decide is worth a journal line ---------------------------
  function instruments(prev, a) {
    const st = a.stats, T = L.TYPES;
    const once = (key, text, kind) => { if (G.seen.has(key)) return; G.seen.add(key); log(text, kind); };
    if (st[0] > 0) once('fusion', 'Somewhere dense enough, particles have collided hard enough to fuse. Matter is turning into light.', 'star');
    for (let z = 3; z < T.length; z++) if (st[4 + z] > 0) once('forged' + z, `The first ${T[z].name} (${T[z].sym}) has been forged by fusion.`, 'star');
    for (const b of a.bodies) {
      const nm = bodyName(b.id);
      const dense = b.n / (4.18879 * b.r * b.r * b.r) > 0.12;
      if (prev && dense && b.n >= 300) once('body' + b.id, `A dense clump of ${fmt(b.n)} particles has formed: ${nm}.`, 'cosmos');
      // fusing: fusion sites logged by the GPU since the last reading that fall inside this clump
      b.fusing = (b.fusions || 0) >= 3;
      if (b.fusing) once('fusing' + b.id, `${nm} is fusing: ${b.fusions} fusions inside it since the last reading.`, 'star');
      if (b.n >= 300 && b.lum > 300 && !G.shining.has(b.id)) { G.shining.add(b.id); log(`${nm} is shining.`, 'star'); }
      if (G.shining.has(b.id) && b.lum < 80) { G.shining.delete(b.id); log(`${nm} has gone dark.`, 'star'); }
    }
    if (prev) {
      const ids = new Set(a.bodies.map((b) => b.id));
      for (const p of prev.bodies) if (p.n >= 400 && !ids.has(p.id)) {
        const into = a.bodies.find((b) => Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) < b.r + p.r + 20 && b.n > p.n * 0.5);
        if (into) log(`${bodyName(p.id)} has merged into ${bodyName(into.id)}.`, 'impact');
      }
    }
    if (a.largest) for (const s of [5, 10, 20, 40, 80]) if (a.largest.size >= s) once('big' + s, `A bonded structure of ${a.largest.size} particles exists (${a.largest.formula}).`, 'chem');
    for (const c of a.complex) {
      const seenCount = G.structSeen.get(c.sig) || 0;
      if (c.count >= 12 && c.count >= seenCount * 2) {
        G.structSeen.set(c.sig, c.count);
        log(`${c.count} identical copies of a ${c.size}-particle structure (${c.formula}) exist${seenCount ? `, up from ${seenCount}` : ''}.`, 'chem');
      }
    }
  }

  function log(text, kind) {
    const e = { t: simTime(), text, kind };
    G.journal.push(e);
    const li = document.createElement('li'); li.className = 'j-' + kind;
    const t = document.createElement('span'); t.className = 'j-t'; t.textContent = fmt(e.t);
    const x = document.createElement('span'); x.className = 'j-x'; x.textContent = text;
    li.append(t, x);
    const list = $('journal-list'); list.prepend(li);
    while (list.children.length > 100) list.lastChild.remove();
    if (kind === 'chem' && /copies/.test(text)) toast(text, 6000);
    if (kind === 'star') toast(text, 5000);
  }
  let toastTimer = 0;
  function toast(text, ms = 3500) {
    const t = $('toast'); t.textContent = text; t.className = 'toast show';
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = 'toast'; }, ms);
  }

  // ---- camera ---------------------------------------------------------------------------
  // an orbit around a target point: drag turns the view, the wheel moves closer or further
  const basis = () => A.camBasis(G.cam, W, H);
  const wholeView = () => ({ tx: 0, ty: 0, tz: 0, dist: (G.sim ? G.sim.HALF : 512) * 1.75 });
  function bodyNow(b) {
    const ds = (G.sim.steps - G.aSteps) * L.K.dt;
    return { x: b.x + b.vx * ds, y: b.y + b.vy * ds, z: b.z + b.vz * ds };
  }
  function moveCamera(dt) {
    const k = G.keys, c = G.cam, B = basis();
    const sp = c.dist * 0.9 * dt;
    let mx = 0, my = 0, mz = 0;
    if (k.has('a')) mx -= 1; if (k.has('d')) mx += 1;
    if (k.has('w')) mz += 1; if (k.has('s')) mz -= 1;
    if (k.has('r')) my += 1; if (k.has('f')) my -= 1;
    if (mx || my || mz) {
      for (let q = 0; q < 3; q++) c[['tx', 'ty', 'tz'][q]] += (B.right[q] * mx + B.up[q] * my + B.fwd[q] * mz) * sp;
      G.follow = false; G.fly = null;
    }
    if (k.has('arrowleft')) c.yaw -= 1.6 * dt; if (k.has('arrowright')) c.yaw += 1.6 * dt;
    if (k.has('arrowup')) c.pitch = Math.min(1.5, c.pitch + 1.2 * dt); if (k.has('arrowdown')) c.pitch = Math.max(-1.5, c.pitch - 1.2 * dt);
    if (k.has('q') || k.has('-')) G.zoomAt(Math.exp(2 * dt), W / 2, H / 2);
    if (k.has('e') || k.has('=')) G.zoomAt(Math.exp(-2 * dt), W / 2, H / 2);
    if (G.follow && G.a && G.selBody >= 0) {
      const b = G.a.bodies.find((x) => x.id === G.selBody);
      if (b) { const p = bodyNow(b), e = Math.min(1, dt * 6); c.tx += (p.x - c.tx) * e; c.ty += (p.y - c.ty) * e; c.tz += (p.z - c.tz) * e; }
    }
    if (G.fly) {
      const f = G.fly; f.t += dt / 1.2;
      const e = f.t >= 1 ? 1 : 1 - Math.pow(1 - f.t, 3);
      let tx = f.x, ty = f.y, tz = f.z;
      if (f.body !== undefined && G.a) { const b = G.a.bodies.find((x) => x.id === f.body); if (b) { const p = bodyNow(b); tx = p.x; ty = p.y; tz = p.z; } }
      c.tx = f.x0 + (tx - f.x0) * e; c.ty = f.y0 + (ty - f.y0) * e; c.tz = f.z0 + (tz - f.z0) * e;
      c.dist = Math.exp(Math.log(f.d0) + (Math.log(f.d1) - Math.log(f.d0)) * e);
      if (f.t >= 1) { G.fly = null; if (f.body !== undefined) G.follow = true; }
    }
  }
  // move closer (f < 1) or further, keeping the point under the cursor where it is
  G.zoomAt = function (f, sx, sy) {
    const c = G.cam, B = basis();
    const d1 = Math.min(5000, Math.max(2, c.dist * f)), k = 1 - d1 / c.dist;
    const r = B.ray(sx, sy), t = c.dist / Math.max(0.2, r[0] * B.fwd[0] + r[1] * B.fwd[1] + r[2] * B.fwd[2]);
    const px = B.eye[0] + r[0] * t, py = B.eye[1] + r[1] * t, pz = B.eye[2] + r[2] * t;
    c.tx += (px - c.tx) * k; c.ty += (py - c.ty) * k; c.tz += (pz - c.tz) * k;
    c.dist = d1;
  };
  const flyTo = (x, y, z, d1, body) => { G.fly = { x0: G.cam.tx, y0: G.cam.ty, z0: G.cam.tz, d0: G.cam.dist, d1, x, y, z, body, t: 0 }; };
  // the distance at which the view shows this many pixels per particle width
  const distFor = (pxPerUnit) => basis().focal / pxPerUnit;
  function flyToBody(b, pxPerUnit) {
    G.selBody = b.id; G.follow = false;
    const z1 = pxPerUnit || Math.min(40, Math.max(0.6, Math.min(W, H) / (b.r * 4 + 20)));
    flyTo(b.x, b.y, b.z, distFor(z1), b.id);
    renderPanel();
  }

  // ---- input -------------------------------------------------------------------------------
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT');
  addEventListener('keydown', (e) => {
    if (typing(e) || !G.running) return;
    const k = e.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    if (G.keys.has(k)) return;
    G.keys.add(k);
    if (k === ' ') setSpeed(G.paused ? G.speedWas || -1 : 0);
    if (k === '1') setSpeed(2); if (k === '2') setSpeed(8); if (k === '3') setSpeed(32); if (k === '4') setSpeed(-1);
    if (k === 'g' && G.selBody >= 0) { G.follow = !G.follow; renderPanel(); }
    if (k === 'b') { G.cam.bonds = !G.cam.bonds; }
    if (k === 'h') setLens(G.cam.mode === 1 ? 0 : 1);
    if (k === 't') setLens(G.cam.mode === 2 ? 0 : 2);
    if (k === 'm') { G.follow = false; const w = wholeView(); flyTo(w.tx, w.ty, w.tz, w.dist); }
    if (k === 'escape') { if (!$('help').hidden) toggleHelp(false); else { G.selBody = -1; G.picked = null; G.cam.sel = -1; G.follow = false; renderPanel(); } }
    if (k === '?' || k === '/') toggleHelp();
  });
  addEventListener('keyup', (e) => G.keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => G.keys.clear());
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const r = canvas.getBoundingClientRect(); G.zoomAt(Math.exp(e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  // drag turns the view around its centre; right-drag or shift-drag slides it
  canvas.addEventListener('pointerdown', (e) => {
    if (touches.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    G.drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, pan: e.button === 2 || e.shiftKey, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    const d = G.drag; if (!d) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true;
    if (!d.moved) return;
    const dx = e.clientX - d.lx, dy = e.clientY - d.ly; d.lx = e.clientX; d.ly = e.clientY;
    const c = G.cam;
    if (d.pan) {
      const B = basis(), k = c.dist / B.focal;
      for (let q = 0; q < 3; q++) c[['tx', 'ty', 'tz'][q]] += (-B.right[q] * dx + B.up[q] * dy) * k;
      G.follow = false; G.fly = null;
    } else {
      c.yaw -= dx * 0.006; c.pitch = Math.max(-1.5, Math.min(1.5, c.pitch + dy * 0.006));
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    const d = G.drag; G.drag = null;
    if (!d || d.moved) return;
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const B = basis();
    if (B.pxPerUnit >= 2.5) {
      const ray = B.ray(sx, sy);
      G.worker.postMessage({ type: 'pick', o: B.eye, d: ray, pxk: 1 / B.focal, px: 6 });
      return;
    }
    // pick the clump under the cursor
    let best = null, bd = 18;
    for (const b of (G.a ? G.a.bodies : [])) {
      const p = bodyNow(b), s2 = B.project(p.x, p.y, p.z); if (!s2) continue;
      const d2 = Math.hypot(s2[0] - sx, s2[1] - sy) - (b.r * B.focal) / s2[2];
      if (d2 < bd) { bd = d2; best = b; }
    }
    if (best) { G.selBody = best.id; G.follow = true; G.picked = null; G.cam.sel = -1; renderPanel(); }
  });
  // touch: one finger turns the view, two fingers pinch to zoom and slide
  const touches = new Map();
  canvas.addEventListener('touchstart', (e) => { for (const t of e.changedTouches) touches.set(t.identifier, { x: t.clientX, y: t.clientY }); if (touches.size >= 2) G.drag = null; }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2) {
      const [a, b] = e.touches, pa = touches.get(a.identifier), pb = touches.get(b.identifier);
      if (pa && pb) {
        const d0 = Math.hypot(pa.x - pb.x, pa.y - pb.y), d1 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        const r = canvas.getBoundingClientRect();
        if (d0 > 0 && d1 > 0) G.zoomAt(d0 / d1, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top);
        const B = basis(), k = G.cam.dist / B.focal;
        const mx = (a.clientX + b.clientX - pa.x - pb.x) / 2, my = (a.clientY + b.clientY - pa.y - pb.y) / 2;
        for (let q = 0; q < 3; q++) G.cam[['tx', 'ty', 'tz'][q]] += (-B.right[q] * mx + B.up[q] * my) * k;
        G.drag = null; G.follow = false;
      }
    }
    for (const t of e.touches) touches.set(t.identifier, { x: t.clientX, y: t.clientY });
  }, { passive: true });
  canvas.addEventListener('touchend', (e) => { for (const t of e.changedTouches) touches.delete(t.identifier); }, { passive: true });

  function setSpeed(n) {
    if (n === 0) { G.speedWas = G.speed || -1; G.paused = true; }
    else { G.paused = false; G.speed = n; }
    document.querySelectorAll('[data-speed]').forEach((b) => b.setAttribute('aria-pressed', String(G.paused ? +b.dataset.speed === 0 : +b.dataset.speed === G.speed)));
  }
  function setLens(m) {
    G.cam.mode = m;
    document.querySelectorAll('[data-lens]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.lens === m)));
  }
  function toggleHelp(on) { const h = $('help'); h.hidden = on === undefined ? !h.hidden : !on; }

  // ---- overlay: names and markers drawn over the particles --------------------------
  function drawOverlay() {
    octx.clearRect(0, 0, W, H);
    if (!G.a) return;
    const B = basis();
    octx.font = '12px "Exo 2", system-ui, sans-serif';
    octx.textBaseline = 'middle';
    for (const b of G.a.bodies) {
      const p = bodyNow(b), s2 = B.project(p.x, p.y, p.z);
      if (!s2) continue;
      const [X, Y, Z] = s2, R = (b.r * B.focal) / Z;
      if (X < -R - 80 || X > W + R + 80 || Y < -R - 40 || Y > H + R + 40) continue;
      const sel = b.id === G.selBody;
      if (sel) {
        octx.strokeStyle = 'rgba(255,210,138,0.85)'; octx.setLineDash([5, 5]); octx.lineWidth = 1.2;
        octx.beginPath(); octx.arc(X, Y, Math.max(10, R + 8), 0, 6.283); octx.stroke(); octx.setLineDash([]);
      }
      if ((b.n >= 150 || sel) && (R < W * 0.6)) {
        octx.fillStyle = G.shining.has(b.id) ? 'rgba(255,224,170,0.9)' : 'rgba(200,215,255,0.75)';
        octx.fillText(bodyName(b.id), X + Math.max(8, R) + 6, Y - Math.max(8, R) * 0.4);
      }
    }
    // scale bar, true at the centre of the view
    const z = B.pxPerUnit;
    const units = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
    let u = units[0]; for (const v of units) if (v * z < 140) u = v;
    octx.strokeStyle = 'rgba(200,215,255,0.6)'; octx.lineWidth = 1;
    const y0 = H - 26, x0 = W - 30 - u * z;
    octx.beginPath(); octx.moveTo(x0, y0); octx.lineTo(x0 + u * z, y0); octx.moveTo(x0, y0 - 4); octx.lineTo(x0, y0 + 4); octx.moveTo(x0 + u * z, y0 - 4); octx.lineTo(x0 + u * z, y0 + 4); octx.stroke();
    octx.fillStyle = 'rgba(200,215,255,0.75)'; octx.textAlign = 'right';
    octx.fillText(`${u} particle widths, at the centre of view`, W - 30, y0 - 12);
    octx.textAlign = 'left';
  }

  // ---- panels ----------------------------------------------------------------------------------
  function compBars(counts, total) {
    const rows = [];
    for (let z = 1; z < L.NT; z++) {
      const f = counts[z] / Math.max(1, total); if (f < 0.002) continue;
      const T = L.TYPES[z];
      rows.push(`<div class="bar"><span class="bs" style="--c:rgb(${T.rgb.join(',')})">${T.sym}</span><span class="bt"><i style="width:${Math.max(1, f * 100).toFixed(1)}%"></i></span><span class="bv">${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%</span></div>`);
    }
    return `<div class="bars">${rows.join('')}</div>`;
  }
  function structs(list) {
    if (!list || !list.length) return '<p class="muted small">No bonded structures yet.</p>';
    return `<div class="structs">${list.slice(0, 6).map((s) => `<div><code>${esc(s.formula)}</code><span>${s.size} particles · ${fmt(s.count)}×</span></div>`).join('')}</div>`;
  }
  function renderPanel() {
    const el = $('panel'), a = G.a;
    if (G.picked) {
      const p = G.picked, T = L.TYPES[p.kind];
      el.innerHTML = `<h2>${T ? esc(T.name) : 'Empty'} <span class="muted">${T ? T.sym : ''}</span></h2>
        <p class="sub">Z ${T ? T.Z : 0} · valence ${T ? T.val : 0} · mass ${T ? T.mass.toFixed(3) : 0}</p>
        <dl class="kv"><dt>Heat</dt><dd>${p.heat.toFixed(3)}</dd><dt>Light out</dt><dd>${p.glow.toFixed(3)}</dd><dt>Speed</dt><dd>${p.speed.toFixed(2)}</dd>
        <dt>Bonded to</dt><dd>${p.partners.length ? esc(p.partners.join(', ')) : 'nothing'}</dd>
        <dt>Part of</dt><dd>${p.size > 1 ? `${esc(p.formula)} <span class="muted">(${p.size} particles)</span>` : 'no structure'}</dd></dl>
        <p class="muted small">Selected particle, highlighted in amber. Esc to clear.</p>`;
      return;
    }
    const b = a && G.selBody >= 0 ? a.bodies.find((x) => x.id === G.selBody) : null;
    if (b) {
      const shining = G.shining.has(b.id);
      el.innerHTML = `<h2>${esc(bodyName(b.id))}</h2>
        <p class="sub">${shining ? 'Shining' : 'Dark'}${b.fusing ? ' · fusing' : ''} · ${fmt(b.n)} particles · radius ${fmt(b.r)}</p>
        ${compBars(b.comp, b.n)}
        <dl class="kv"><dt>Heat</dt><dd>${b.heat.toFixed(3)} core · ${b.surfaceHeat.toFixed(3)} outer</dd>
        <dt>Light out</dt><dd>${fmt(b.lum, 1)}</dd><dt>Fusions</dt><dd>${fmt(b.fusions || 0)} since last reading</dd><dt>Bonded</dt><dd>${Math.round((100 * b.bonded) / b.n)}% of particles</dd>
        <dt>Structures</dt><dd>${fmt(b.distinct)} distinct kinds</dd></dl>
        ${structs(b.structures)}
        <p class="row"><button id="p-follow" aria-pressed="${G.follow}">${G.follow ? 'Following' : 'Follow'}</button><button id="p-zoom">Zoom in</button></p>`;
      $('p-follow').onclick = () => { G.follow = !G.follow; renderPanel(); };
      $('p-zoom').onclick = () => flyToBody(b, Math.max(3, Math.min(14, Math.min(W, H) / (b.r * 2.2))));
      return;
    }
    if (!a) { el.innerHTML = '<h2>Looking…</h2><p class="muted">The instruments are taking their first reading.</p>'; return; }
    const total = a.alive;
    el.innerHTML = `<h2>The universe</h2>
      <p class="sub">${fmt(total)} particles · ${fmt(a.bodies.length)} clumps · ${G.shining.size} shining</p>
      ${compBars(a.typeCounts, total)}
      <dl class="kv"><dt>Bonds</dt><dd>${fmt(a.bonds)}</dd><dt>Structures</dt><dd>${fmt(a.structuresDistinct)} distinct kinds</dd>
      <dt>Largest</dt><dd>${a.largest ? `${a.largest.size} particles (${esc(a.largest.formula)})` : 'none'}</dd>
      <dt>Fusions</dt><dd>${fmt(a.stats[0])}</dd></dl>
      ${structs(a.complex.length ? a.complex : a.topStructures)}
      <p class="muted small">Click a clump to select it. Zoom in far enough and click a particle to inspect it.</p>`;
  }
  let surveyAt = 0;
  function renderSurvey(force) {
    const el = $('survey');
    if (el.hidden || !G.a) return;
    const now = performance.now(); if (!force && now - surveyAt < 1400) return; surveyAt = now;
    const rows = G.a.bodies.slice(0, 40);
    el.innerHTML = `<h2>Clumps</h2><p class="sub">Click one to fly there.</p><table><thead><tr><th>Name</th><th>Particles</th><th>Heat</th><th>Light</th></tr></thead><tbody>${rows.map((b) => `<tr data-id="${b.id}"><td class="${G.shining.has(b.id) ? 'shine' : ''}">${esc(bodyName(b.id))}</td><td>${fmt(b.n)}</td><td>${b.heat.toFixed(2)}</td><td>${fmt(b.lum)}</td></tr>`).join('')}</tbody></table>`;
  }
  $('survey').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]'); if (!tr || !G.a) return;
    const b = G.a.bodies.find((x) => x.id === +tr.dataset.id); if (b) flyToBody(b);
  });
  let topAt = 0;
  function renderTop() {
    const now = performance.now(); if (now - topAt < 300) return; topAt = now;
    $('age').textContent = fmt(simTime());
    $('rate').textContent = `${fmt(G.stepsPerSec)} steps/s`;
    document.querySelectorAll('[data-speed]').forEach((b) => b.setAttribute('aria-pressed', String(G.paused ? +b.dataset.speed === 0 : +b.dataset.speed === G.speed)));
  }

  // ---- title screen --------------------------------------------------------------------------
  const h = (location.hash || '').match(/^#seed(\d+)$/);
  $('seed').value = h ? h[1] : String((Math.random() * 1e9) | 0);
  if (matchMedia('(pointer: coarse)').matches) $('size').value = '32768';
  $('reseed').onclick = () => { $('seed').value = String((Math.random() * 1e9) | 0); };
  $('begin').onclick = begin;
  if (!navigator.gpu) $('status').textContent = 'This browser has no WebGPU. AXIOM needs a current Chrome or Edge, Safari 26 or later, or Firefox 141 or later on Windows.';
  document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => setSpeed(+b.dataset.speed)));
  document.querySelectorAll('[data-lens]').forEach((b) => b.addEventListener('click', () => setLens(+b.dataset.lens)));
  $('btn-survey').onclick = () => { const s = $('survey'); s.hidden = !s.hidden; $('btn-survey').setAttribute('aria-pressed', String(!s.hidden)); renderSurvey(true); };
  $('btn-journal').onclick = () => { const j = $('journal'); j.hidden = !j.hidden; $('btn-journal').setAttribute('aria-pressed', String(!j.hidden)); };
  $('btn-help').onclick = () => toggleHelp();
  $('help-close').onclick = () => toggleHelp(false);
  $('btn-all').onclick = () => { G.follow = false; G.selBody = -1; G.picked = null; G.cam.sel = -1; const w = wholeView(); flyTo(w.tx, w.ty, w.tz, w.dist); renderPanel(); };
  $('btn-new').onclick = () => location.reload();
})();
