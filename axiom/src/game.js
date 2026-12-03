// AXIOM game: the observer. A camera that can travel anywhere and zoom from the
// whole universe down to single particles, plus instruments and a journal.
// The observer changes nothing.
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
    cam: { x: 0, y: 0, zoom: 0.2, mode: 0, sel: -1, bonds: true },
    speed: -1, maxSteps: 16, stepsPerSec: 0, inflight: 0, frameMs: 16,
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
      $('status').textContent = e.message + ' AXIOM needs WebGPU: a current Chrome or Edge, Safari 26 or later, or Firefox 141 or later on Windows.';
      $('begin').disabled = false;
      return;
    }
    G.seed = seed;
    const g = A.genesis({ N, seed, half: G.sim.HALF });
    G.sim.upload(g);
    G.view = new A.View(G.sim, canvas);
    G.worker = new Worker('src/observe-worker.js');
    G.worker.onmessage = onWorker;
    G.cam.zoom = Math.min(W, H) / (G.sim.HALF * 1.6);
    G.cam.x = 0; G.cam.y = 0;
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
        if (G.speed < 0 && n) G.maxSteps = Math.max(4, Math.min(1024, G.maxSteps * (ms < 12 ? 1.12 : ms > 20 ? 0.85 : 1)));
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
      const dense = b.n / (Math.PI * b.r * b.r) > 0.35;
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
        const into = a.bodies.find((b) => Math.hypot(b.x - p.x, b.y - p.y) < b.r + p.r + 20 && b.n > p.n * 0.5);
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
  function bodyNow(b) {
    const ds = (G.sim.steps - G.aSteps) * L.K.dt;
    return { x: b.x + b.vx * ds, y: b.y + b.vy * ds };
  }
  function moveCamera(dt) {
    const k = G.keys, c = G.cam;
    const sp = (600 / c.zoom) * dt;
    let moved = false;
    if (k.has('a') || k.has('arrowleft')) { c.x -= sp; moved = true; }
    if (k.has('d') || k.has('arrowright')) { c.x += sp; moved = true; }
    if (k.has('w') || k.has('arrowup')) { c.y -= sp; moved = true; }
    if (k.has('s') || k.has('arrowdown')) { c.y += sp; moved = true; }
    if (k.has('q') || k.has('-')) G.zoomAt(Math.exp(-2 * dt), W / 2, H / 2);
    if (k.has('e') || k.has('=')) G.zoomAt(Math.exp(2 * dt), W / 2, H / 2);
    if (moved) G.follow = false;
    if (G.follow && G.a && G.selBody >= 0) {
      const b = G.a.bodies.find((x) => x.id === G.selBody);
      if (b) { const p = bodyNow(b); c.x += (p.x - c.x) * Math.min(1, dt * 6); c.y += (p.y - c.y) * Math.min(1, dt * 6); }
    }
    if (G.fly) {
      const f = G.fly; f.t += dt / 1.2;
      const e = f.t >= 1 ? 1 : 1 - Math.pow(1 - f.t, 3);
      let tx = f.x, ty = f.y;
      if (f.body !== undefined && G.a) { const b = G.a.bodies.find((x) => x.id === f.body); if (b) { const p = bodyNow(b); tx = p.x; ty = p.y; } }
      c.x = f.x0 + (tx - f.x0) * e; c.y = f.y0 + (ty - f.y0) * e;
      c.zoom = Math.exp(Math.log(f.z0) + (Math.log(f.z1) - Math.log(f.z0)) * e);
      if (f.t >= 1) { G.fly = null; if (f.body !== undefined) G.follow = true; }
    }
  }
  G.zoomAt = function (f, sx, sy) {
    const c = G.cam;
    const wx = c.x + (sx - W / 2) / c.zoom, wy = c.y + (sy - H / 2) / c.zoom;
    c.zoom = Math.min(60, Math.max(0.03, c.zoom * f));
    c.x = wx - (sx - W / 2) / c.zoom; c.y = wy - (sy - H / 2) / c.zoom;
  };
  function flyToBody(b, zoom) {
    G.selBody = b.id; G.follow = false;
    const z1 = zoom || Math.min(40, Math.max(0.6, Math.min(W, H) / (b.r * 4 + 20)));
    G.fly = { x0: G.cam.x, y0: G.cam.y, z0: G.cam.zoom, z1, x: b.x, y: b.y, body: b.id, t: 0 };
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
    if (k === 'f' && G.selBody >= 0) { G.follow = !G.follow; renderPanel(); }
    if (k === 'b') { G.cam.bonds = !G.cam.bonds; }
    if (k === 'h') setLens(G.cam.mode === 1 ? 0 : 1);
    if (k === 't') setLens(G.cam.mode === 2 ? 0 : 2);
    if (k === 'm') { G.follow = false; G.fly = { x0: G.cam.x, y0: G.cam.y, z0: G.cam.zoom, z1: Math.min(W, H) / (G.sim.HALF * 1.6), x: 0, y: 0, t: 0 }; }
    if (k === 'escape') { if (!$('help').hidden) toggleHelp(false); else { G.selBody = -1; G.picked = null; G.cam.sel = -1; G.follow = false; renderPanel(); } }
    if (k === '?' || k === '/') toggleHelp();
  });
  addEventListener('keyup', (e) => G.keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => G.keys.clear());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const r = canvas.getBoundingClientRect(); G.zoomAt(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); G.drag = { x: e.clientX, y: e.clientY, cx: G.cam.x, cy: G.cam.y, moved: false }; });
  canvas.addEventListener('pointermove', (e) => {
    const d = G.drag; if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) { d.moved = true; G.follow = false; G.fly = null; }
    if (d.moved) { G.cam.x = d.cx - dx / G.cam.zoom; G.cam.y = d.cy - dy / G.cam.zoom; }
  });
  canvas.addEventListener('pointerup', (e) => {
    const d = G.drag; G.drag = null;
    if (!d || d.moved) return;
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const wx = G.cam.x + (sx - W / 2) / G.cam.zoom, wy = G.cam.y + (sy - H / 2) / G.cam.zoom;
    if (G.cam.zoom >= 2.5) { G.worker.postMessage({ type: 'pick', x: wx, y: wy, radius: 3 }); return; }
    // pick the body under the cursor
    let best = null, bd = 18;
    for (const b of (G.a ? G.a.bodies : [])) {
      const p = bodyNow(b);
      const X = (p.x - G.cam.x) * G.cam.zoom + W / 2, Y = (p.y - G.cam.y) * G.cam.zoom + H / 2;
      const d2 = Math.hypot(X - sx, Y - sy) - b.r * G.cam.zoom;
      if (d2 < bd) { bd = d2; best = b; }
    }
    if (best) { G.selBody = best.id; G.follow = true; G.picked = null; G.cam.sel = -1; renderPanel(); }
  });
  // pinch zoom for touch screens
  const touches = new Map();
  canvas.addEventListener('touchstart', (e) => { for (const t of e.changedTouches) touches.set(t.identifier, t); }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2) {
      const [a, b] = e.touches, pa = touches.get(a.identifier), pb = touches.get(b.identifier);
      if (pa && pb) {
        const d0 = Math.hypot(pa.clientX - pb.clientX, pa.clientY - pb.clientY), d1 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (d0 > 0) G.zoomAt(d1 / d0, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
        G.drag = null;
      }
      for (const t of e.touches) touches.set(t.identifier, t);
    }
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
    const z = G.cam.zoom;
    octx.font = '12px "Exo 2", system-ui, sans-serif';
    octx.textBaseline = 'middle';
    for (const b of G.a.bodies) {
      const p = bodyNow(b);
      const X = (p.x - G.cam.x) * z + W / 2, Y = (p.y - G.cam.y) * z + H / 2, R = b.r * z;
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
    // scale bar
    const units = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
    let u = units[0]; for (const v of units) if (v * z < 140) u = v;
    octx.strokeStyle = 'rgba(200,215,255,0.6)'; octx.lineWidth = 1;
    const y0 = H - 26, x0 = W - 30 - u * z;
    octx.beginPath(); octx.moveTo(x0, y0); octx.lineTo(x0 + u * z, y0); octx.moveTo(x0, y0 - 4); octx.lineTo(x0, y0 + 4); octx.moveTo(x0 + u * z, y0 - 4); octx.lineTo(x0 + u * z, y0 + 4); octx.stroke();
    octx.fillStyle = 'rgba(200,215,255,0.75)'; octx.textAlign = 'right';
    octx.fillText(`${u} particle widths`, W - 30, y0 - 12);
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
  if (matchMedia('(pointer: coarse)').matches) $('size').value = '65536';
  $('reseed').onclick = () => { $('seed').value = String((Math.random() * 1e9) | 0); };
  $('begin').onclick = begin;
  if (!navigator.gpu) $('status').textContent = 'This browser has no WebGPU. AXIOM needs a current Chrome or Edge, Safari 26 or later, or Firefox 141 or later on Windows.';
  document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => setSpeed(+b.dataset.speed)));
  document.querySelectorAll('[data-lens]').forEach((b) => b.addEventListener('click', () => setLens(+b.dataset.lens)));
  $('btn-survey').onclick = () => { const s = $('survey'); s.hidden = !s.hidden; $('btn-survey').setAttribute('aria-pressed', String(!s.hidden)); renderSurvey(true); };
  $('btn-journal').onclick = () => { const j = $('journal'); j.hidden = !j.hidden; $('btn-journal').setAttribute('aria-pressed', String(!j.hidden)); };
  $('btn-help').onclick = () => toggleHelp();
  $('help-close').onclick = () => toggleHelp(false);
  $('btn-all').onclick = () => { G.follow = false; G.selBody = -1; G.picked = null; G.cam.sel = -1; G.fly = { x0: G.cam.x, y0: G.cam.y, z0: G.cam.zoom, z1: Math.min(W, H) / (G.sim.HALF * 1.6), x: 0, y: 0, t: 0 }; renderPanel(); };
  $('btn-new').onclick = () => location.reload();
})();
