// AXIOM game: the observer. A ship, a lander, instruments and a journal.
// Nothing the player does changes the laws; the ship only goes and looks.
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;
  const { ELEMENTS, NE, MOL } = L;
  const R = A.render;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

  const canvas = $('view');
  const ctx = canvas.getContext('2d');
  let Wv = 0, Hv = 0, dpr = 1;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    Wv = canvas.clientWidth; Hv = canvas.clientHeight;
    canvas.width = Math.round(Wv * dpr); canvas.height = Math.round(Hv * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const G = {
    mode: 'title', U: null, space: new R.SpaceView(), surf: new R.SurfaceView(),
    cam: { x: 0, y: 0, zoom: 0.08 }, map: false, labels: true,
    ship: { x: 0, y: 0, vx: 0, vy: 0, a: -Math.PI / 2, ref: null, target: null, auto: false, thrust: 0 },
    lander: { x: 0, y: 2, vx: 0, vy: 0, world: -1, jet: 0 },
    keys: new Set(), mouse: { x: 0, y: 0, in: false, cell: -1 }, inspect: null, pinned: -1, lastInspect: 0,
    lastT: performance.now(), uDt: 0, journalOpen: true, unseen: 0, help: false,
  };
  window.AXIOM_GAME = G;

  // ---- input -----------------------------------------------------------------
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
  addEventListener('keydown', (e) => {
    if (typing(e)) return;
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab'].includes(k)) e.preventDefault();
    if (G.keys.has(k)) return;
    G.keys.add(k);
    onKey(k, e);
  });
  addEventListener('keyup', (e) => G.keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => G.keys.clear());
  canvas.addEventListener('mousemove', (e) => { const r = canvas.getBoundingClientRect(); G.mouse.x = e.clientX - r.left; G.mouse.y = e.clientY - r.top; G.mouse.in = true; });
  canvas.addEventListener('mouseleave', () => { G.mouse.in = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (G.mode === 'space' || G.mode === 'genesis') G.cam.zoom = A.clamp(G.cam.zoom * Math.exp(-e.deltaY * 0.0015), 0.01, 12);
    else if (G.mode === 'surface') G.cellPx = A.clamp(Math.round((G.cellPx || 10) * Math.exp(-e.deltaY * 0.002)), 4, 24);
  }, { passive: false });
  canvas.addEventListener('click', (e) => {
    if (G.mode === 'surface') { G.pinned = G.pinned === G.mouse.cell ? -1 : G.mouse.cell; requestInspect(true); return; }
    if (G.mode === 'space' || G.mode === 'genesis') {
      // pick the body nearest the click
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      let best = null, bd = 24;
      for (const b of G.U.cosmos.bodies) {
        if (b.kind === 'dust') continue;
        const X = (b.x - G.cam.x) * G.cam.zoom + Wv / 2, Y = (b.y - G.cam.y) * G.cam.zoom + Hv / 2;
        const d = Math.hypot(X - mx, Y - my) - Math.max(2, b.r * G.cam.zoom);
        if (d < bd) { bd = d; best = b; }
      }
      if (best) { G.ship.target = best; G.ship.auto = false; toast(`Target set: ${G.U.nameOf(best)}. Press G to fly there.`); }
    }
  });

  function onKey(k, e) {
    if (k === '?' || (k === '/' && e.shiftKey) || k === 'f1') { toggleHelp(); return; }
    if (k === 'escape') { if (G.help) toggleHelp(false); else if (G.map) setMap(false); return; }
    if (!G.U) return;
    if (G.mode === 'genesis' && k === 'enter') { G.U.cosmos.t = Math.max(G.U.cosmos.t, A.GENESIS_T); return; }
    if (['1', '2', '3', '4'].includes(k)) setWarp([1, 4, 16, 64][+k - 1]);
    if (k === 'n') G.labels = !G.labels;
    if (G.mode === 'space') {
      if (k === 'm') setMap(!G.map);
      if (k === 'l') tryLand();
      if (k === 'g') { if (G.ship.target) { G.ship.auto = !G.ship.auto; toast(G.ship.auto ? `Autopilot engaged: ${G.U.nameOf(G.ship.target)}` : 'Autopilot off'); } else toast('No target. Click a body, or press Tab.'); }
      if (k === 'tab') cycleTarget(e.shiftKey ? -1 : 1);
      if (k === '=' || k === '+') G.cam.zoom = Math.min(12, G.cam.zoom * 1.25);
      if (k === '-' || k === '_') G.cam.zoom = Math.max(0.01, G.cam.zoom / 1.25);
    } else if (G.mode === 'surface') {
      if (k === 't') takeOff();
      if (k === 'b') setLens(G.surf.mode === 'bio' ? 'normal' : 'bio');
      if (k === 'h') setLens(G.surf.mode === 'heat' ? 'normal' : 'heat');
      if (k === 'c') setLens(G.surf.mode === 'chem' ? 'normal' : 'chem');
      if (k === 'v') setLens('normal');
    }
  }

  // ---- universe lifecycle ---------------------------------------------------------
  function begin(seed) {
    $('title').hidden = true;
    $('hud').hidden = false;
    G.U = new A.Universe(seed, onJournal);
    G.mode = 'genesis';
    G.cam = { x: 0, y: 0, zoom: Math.min(Wv, Hv) / (G.U.cosmos.radius * 2.3) };
    $('journal-list').innerHTML = '';
    if (matchMedia('(max-width: 760px)').matches) setJournal(false);
    try { location.hash = 'seed' + seed; } catch (e) { /* hash not available */ }
    setWarp(1);
  }

  function enterSpace() {
    G.mode = 'space';
    G.uDt = 0;
    const U = G.U;
    // start beside the watched world whose starlight is closest to temperate
    let best = null, bs = Infinity;
    for (const [id, s] of U.surf) { const b = s.body; const sc = Math.abs(Math.log(Math.max(b.flux, 1e-3))); if (sc < bs) { bs = sc; best = b; } }
    if (!best) best = U.cosmos.stars[0] || U.cosmos.bodies[0];
    const sh = G.ship;
    sh.x = best.x + best.r + 40; sh.y = best.y - 20; sh.vx = 0; sh.vy = 0; sh.ref = best; sh.target = best; sh.auto = false;
    G.cam = { x: sh.x, y: sh.y, zoom: 0.9 };
    toast(`You arrive near ${U.nameOf(best)}. Press L when close to land, M for the map.`, 6000);
  }

  function tryLand() {
    const b = nearestWorld();
    if (!b) { toast('No world close enough to land on.'); return; }
    if (b.kind !== 'planet') { toast(`${G.U.nameOf(b)} has no surface to land on.`); return; }
    if (!G.U.surf.has(b.id)) { G.U.addSurface(b); G.U.log(`First close observation of ${G.U.nameOf(b)}; its surface model is forming.`, b, 'world'); }
    G.mode = 'surface';
    G.lander = { x: Math.random() * A.Surface.W, y: 1, vx: 0, vy: 0, world: b.id, jet: 0, placed: false };
    G.camY = undefined;
    G.U.setFocus(b.id);
    G.pinned = -1; G.inspect = null;
    setMap(false);
    G.journalWas = G.journalOpen; setJournal(false);
  }
  function setJournal(on) { G.journalOpen = on; $('journal').classList.toggle('closed', !on); $('btn-journal').setAttribute('aria-pressed', String(on)); }
  function takeOff() {
    const b = G.U.bodyById(G.lander.world);
    G.mode = 'space';
    G.U.setFocus(-1);
    if (b) { const sh = G.ship; const a = Math.random() * 6.283; sh.x = b.x + Math.cos(a) * (b.r + 30); sh.y = b.y + Math.sin(a) * (b.r + 30); sh.vx = sh.vy = 0; sh.ref = b; }
    G.cam.zoom = Math.max(G.cam.zoom, 0.9);
    if (G.journalWas !== undefined) setJournal(G.journalWas);
    $('inspect').hidden = true;
  }
  function nearestWorld() {
    const sh = G.ship; let best = null, bd = Infinity;
    for (const b of G.U.cosmos.bodies) {
      if (b.kind === 'dust') continue;
      const d = Math.hypot(b.x - sh.x, b.y - sh.y) - b.r;
      if (d < 70 && d < bd) { bd = d; best = b; }
    }
    return best;
  }
  function cycleTarget(dir) {
    const list = [...G.U.surf.values()].map((s) => s.body).concat(G.U.cosmos.stars).filter((b) => !b.dead);
    if (!list.length) return;
    const sh = G.ship;
    list.sort((a, b) => Math.hypot(a.x - sh.x, a.y - sh.y) - Math.hypot(b.x - sh.x, b.y - sh.y));
    let i = list.indexOf(sh.target);
    i = (i + dir + list.length) % list.length;
    sh.target = list[i];
    toast(`Target: ${G.U.nameOf(sh.target)} (G for autopilot)`);
  }

  function setWarp(w) {
    if (!G.U) return;
    G.U.warp = w;
    document.querySelectorAll('[data-warp]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.warp === w)));
  }
  function setMap(on) {
    G.map = on;
    $('btn-map').setAttribute('aria-pressed', String(on));
    if (on) { G.prevZoom = G.cam.zoom; G.cam.zoom = Math.min(Wv, Hv) / (G.U.cosmos.radius * 2.4); }
    else if (G.prevZoom) G.cam.zoom = G.prevZoom;
  }
  function setLens(m) {
    G.surf.mode = m; G.surf.frameTick = -1;
    document.querySelectorAll('[data-lens]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lens === m)));
  }
  function toggleHelp(on) { G.help = on === undefined ? !G.help : on; $('help').hidden = !G.help; }

  // ---- journal -----------------------------------------------------------------
  function onJournal(e) {
    const li = document.createElement('li');
    li.className = 'j-' + e.kind;
    const age = document.createElement('span'); age.className = 'j-t'; age.textContent = fmt(e.t);
    const tx = document.createElement('span'); tx.className = 'j-x'; tx.textContent = (e.name && !e.text.includes(e.name) ? e.name + ': ' : '') + e.text;
    li.append(age, tx);
    if (e.body >= 0) { li.tabIndex = 0; li.addEventListener('click', () => { const b = G.U.bodyById(e.body); if (b) { G.ship.target = b; toast(`Target: ${G.U.nameOf(b)}. G to fly there.`); } }); }
    const list = $('journal-list');
    list.prepend(li);
    while (list.children.length > 80) list.lastChild.remove();
    if (e.kind === 'world' && /copied|unrelated lineage/.test(e.text)) toast(`${e.name}: ${e.text}`, 7000, 'life');
  }

  let toastTimer = 0;
  function toast(text, ms = 3200, cls = '') {
    const t = $('toast'); t.textContent = text; t.className = 'toast show ' + cls;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = 'toast'; }, ms);
  }

  // ---- ship ----------------------------------------------------------------------
  function updateShip(dt) {
    const sh = G.ship, k = G.keys, U = G.U;
    // co-moving: the ship rides along with whatever body dominates its neighbourhood
    if (sh.ref && !sh.ref.dead) { sh.x += sh.ref.vx * G.uDt; sh.y += sh.ref.vy * G.uDt; }
    else if (sh.ref && sh.ref.dead) { let r = sh.ref; while (r.mergedInto) r = r.mergedInto; sh.ref = r.dead ? null : r; }
    G.refTimer = (G.refTimer || 0) - dt;
    if (G.refTimer <= 0) {
      G.refTimer = 0.3;
      let best = null, bi = 0, close = null, cd = Infinity;
      for (const b of U.cosmos.bodies) {
        if (b.kind === 'dust' || b.m < 0.3) continue;
        const d = Math.hypot(b.x - sh.x, b.y - sh.y);
        // right beside a body, ride with it
        if (d - b.r < 160 && d - b.r < cd) { cd = d - b.r; close = b; }
        if (d > Math.max(500, b.r * 40)) continue;
        const inf = b.m / (d * d + 1);
        if (inf > bi) { bi = inf; best = b; }
      }
      if (close) sh.ref = close;
      else if (best !== sh.ref) {
        const cur = sh.ref && !sh.ref.dead ? sh.ref.m / (Math.hypot(sh.ref.x - sh.x, sh.ref.y - sh.y) ** 2 + 1) : 0;
        const far = sh.ref ? Math.hypot(sh.ref.x - sh.x, sh.ref.y - sh.y) > Math.max(500, sh.ref.r * 40) : true;
        if (!best || far || bi > cur * 1.5) sh.ref = best;
      }
    }
    const boost = k.has('shift');
    const acc = boost ? 2600 : 190, vmax = boost ? 5200 : 360;
    let thrust = 0;
    if (sh.auto && sh.target && !sh.target.dead) {
      const t = sh.target;
      const dx = t.x - sh.x, dy = t.y - sh.y, d = Math.hypot(dx, dy);
      const stop = t.r + 45;
      if (d < stop + 8 && Math.hypot(sh.vx, sh.vy) < 30) { sh.auto = false; sh.vx = sh.vy = 0; toast(t.kind === 'planet' ? `Arrived at ${U.nameOf(t)}. Press L to land.` : `Arrived at ${U.nameOf(t)}.`); }
      else {
        const A2 = 2600;
        const want = Math.min(5200, Math.sqrt(2 * A2 * 0.5 * Math.max(0, d - stop)));
        const tvx = (dx / d) * want, tvy = (dy / d) * want;
        const ex = tvx - sh.vx, ey = tvy - sh.vy, el = Math.hypot(ex, ey);
        const step = Math.min(el, A2 * dt);
        if (el > 0) { sh.vx += (ex / el) * step; sh.vy += (ey / el) * step; }
        sh.a = Math.atan2(sh.vy || dy, sh.vx || dx);
        thrust = step > 1 ? 1 : 0;
      }
    } else {
      if (k.has('a') || k.has('arrowleft')) sh.a -= 3.2 * dt;
      if (k.has('d') || k.has('arrowright')) sh.a += 3.2 * dt;
      if (k.has('w') || k.has('arrowup')) { sh.vx += Math.cos(sh.a) * acc * dt; sh.vy += Math.sin(sh.a) * acc * dt; thrust = 1; }
      if (k.has('s') || k.has('arrowdown')) { const f = Math.exp(-3.5 * dt); sh.vx *= f; sh.vy *= f; }
      const v = Math.hypot(sh.vx, sh.vy);
      if (v > vmax) { sh.vx *= vmax / v; sh.vy *= vmax / v; }
      if (!boost && v > 360) { const f = Math.exp(-2 * dt); sh.vx *= f; sh.vy *= f; }
    }
    sh.thrust = thrust;
    sh.x += sh.vx * dt; sh.y += sh.vy * dt;
    // bodies are solid
    for (const b of U.cosmos.bodies) {
      if (b.kind === 'dust') continue;
      const dx = sh.x - b.x, dy = sh.y - b.y, d = Math.hypot(dx, dy), m = b.r + 3;
      if (d < m && d > 0) { sh.x = b.x + (dx / d) * m; sh.y = b.y + (dy / d) * m; const vn = (sh.vx * dx + sh.vy * dy) / d; if (vn < 0) { sh.vx -= (vn * dx) / d; sh.vy -= (vn * dy) / d; } }
    }
    if (!G.map) { G.cam.x += (sh.x - G.cam.x) * Math.min(1, dt * 8); G.cam.y += (sh.y - G.cam.y) * Math.min(1, dt * 8); }
  }

  function drawShip(sx, sy) {
    const sh = G.ship;
    const X = sx(sh.x), Y = sy(sh.y);
    ctx.save(); ctx.translate(X, Y); ctx.rotate(sh.a);
    if (sh.thrust) {
      ctx.fillStyle = `rgba(140,200,255,${0.5 + Math.random() * 0.4})`;
      ctx.beginPath(); ctx.moveTo(-7, -3); ctx.lineTo(-14 - Math.random() * 8, 0); ctx.lineTo(-7, 3); ctx.fill();
    }
    ctx.fillStyle = '#e9f1ff'; ctx.strokeStyle = '#7fa8ff'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(-7, -7); ctx.lineTo(-4, 0); ctx.lineTo(-7, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // target marker
    const t = sh.target;
    if (t && !t.dead) {
      const tx = sx(t.x), ty = sy(t.y), r = Math.max(6, t.r * G.cam.zoom + 6);
      ctx.strokeStyle = sh.auto ? 'rgba(125,255,178,0.9)' : 'rgba(255,210,138,0.85)'; ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(tx, ty, r, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
      if (tx < 0 || tx > Wv || ty < 0 || ty > Hv) {
        const a = Math.atan2(ty - Y, tx - X);
        const ex = A.clamp(X + Math.cos(a) * 1e4, 30, Wv - 30), ey = A.clamp(Y + Math.sin(a) * 1e4, 30, Hv - 30);
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
        ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -6); ctx.lineTo(-6, 6); ctx.fill(); ctx.restore();
      }
    }
  }

  // ---- lander ----------------------------------------------------------------------
  function solidAt(f, x, y) {
    const W = A.Surface.W, H = A.Surface.H;
    if (y >= H) return true; if (y < 0) return false;
    const i = (y | 0) * W + ((((x | 0) % W) + W) % W);
    return f.ph[i] === 1;
  }
  function liquidAt(f, x, y) {
    const W = A.Surface.W, H = A.Surface.H;
    if (y < 0 || y >= H) return false;
    return f.ph[(y | 0) * W + ((((x | 0) % W) + W) % W)] === 2;
  }
  function updateLander(dt) {
    const f = G.U.frame, l = G.lander, k = G.keys;
    if (!f || f.id !== l.world) return;
    const W = A.Surface.W;
    if (!l.placed) {
      // come down through the air and stop a little above the first liquid or ground
      // the ground is the top of the continuous condensed layer, found from below
      // (drops and flakes falling through the air don't count)
      const x = l.x | 0, Hh = A.Surface.H;
      let y = Hh - 1, gap = 0, top = Hh - 1;
      while (y > 0 && gap < 4) { const p = f.ph[y * W + x]; if (p === 1 || p === 2) { top = y; gap = 0; } else gap++; y--; }
      l.y = Math.max(1, top - 6); l.placed = true; G.camY = l.y;
    }
    const g = 9 * Math.min(3, f.g);
    const inLiq = liquidAt(f, l.x, l.y);
    l.jet = 0;
    let ax = 0, ay = g * (inLiq ? 0.25 : 1);
    if (k.has('a') || k.has('arrowleft')) ax -= 22;
    if (k.has('d') || k.has('arrowright')) ax += 22;
    if (k.has('w') || k.has('arrowup') || k.has(' ')) { ay -= g + 18; l.jet = 1; }
    if (k.has('s') || k.has('arrowdown')) ay += 12;
    l.vx += ax * dt; l.vy += ay * dt;
    const drag = inLiq ? 3 : 0.6;
    l.vx *= Math.exp(-drag * dt); l.vy *= Math.exp(-drag * dt * 0.6);
    l.vx = A.clamp(l.vx, -30, 30); l.vy = A.clamp(l.vy, -30, 30);
    // move, colliding with solid cells
    let nx = l.x + l.vx * dt;
    if (solidAt(f, nx, l.y) || solidAt(f, nx, l.y - 0.9)) { l.vx = 0; nx = l.x; }
    let ny = l.y + l.vy * dt;
    if (l.vy > 0 && solidAt(f, nx, ny + 0.01)) { ny = Math.floor(ny + 0.01) - 0.01; l.vy = 0; }
    if (l.vy < 0 && solidAt(f, nx, ny - 1)) { ny = Math.floor(ny) + 0.99; l.vy = 0; }
    if (ny < 0.5) { ny = 0.5; l.vy = Math.max(0, l.vy); }
    let guard = 0; while (solidAt(f, nx, ny - 0.5) && guard++ < 128) ny -= 1;
    l.x = ((nx % W) + W) % W; l.y = ny;
  }

  function requestInspect(force) {
    const now = performance.now();
    const cell = G.pinned >= 0 ? G.pinned : G.mouse.cell;
    if (cell < 0) return;
    if (!force && now - G.lastInspect < 180 && G.inspect && G.inspect.cell === cell) return;
    if (!force && now - G.lastInspect < 120) return;
    G.lastInspect = now;
    G.U.inspect(G.lander.world, cell, (m) => { G.inspect = m; renderInspect(); });
  }

  // ---- panels ----------------------------------------------------------------------
  function bars(b) {
    const rows = [];
    for (let z = 1; z <= NE; z++) {
      const f = b.comp[z] / b.m; if (f < 0.002) continue;
      const e = ELEMENTS[z];
      rows.push(`<div class="bar"><span class="bs" style="--c:rgb(${e.rgb.join(',')})">${e.sym}</span><span class="bt"><i style="width:${Math.max(1, f * 100).toFixed(1)}%"></i></span><span class="bv">${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%</span></div>`);
    }
    return rows.join('');
  }
  function kindLabel(b) {
    if (b.kind === 'star') return b.giant ? 'Giant star, fusing Nobilon' : 'Star, fusing Aether';
    if (b.kind === 'remnant') return 'Stellar remnant';
    if (b.kind === 'planet') return 'World';
    return 'Debris';
  }
  function statsBlock(st) {
    if (!st) return '<p class="muted">Surface model forming…</p>';
    const pct = (n, tot) => tot ? Math.round((100 * n) / tot) : 0;
    const gasTot = st.atm.reduce((s, x) => s + x.count, 0);
    const air = st.atm.length ? st.atm.slice(0, 3).map((x) => `${esc(x.formula)} ${pct(x.count, gasTot)}%`).join(', ') : 'none';
    const liq = st.liq.length ? st.liq.slice(0, 3).map((x) => esc(x.formula)).join(', ') : 'none';
    const sol = st.sol.length ? st.sol.slice(0, 3).map((x) => esc(x.formula)).join(', ') : 'none';
    const life = `<dt>Strands</dt><dd>${fmt(st.polymers)} (${fmt(st.unique)} distinct)</dd>`;
    const lins = st.lineages.length ? `<div class="lin"><div class="muted small">Lineages of identical strands</div>${st.lineages.slice(0, 3).map((l) => `<div class="ln"><b style="color:hsl(${l.hue} 80% 65%)">${l.count}×</b><code>${esc(l.seq)}</code></div>`).join('')}</div>` : '';
    return `<dl class="kv">
      <dt>Surface</dt><dd>${fmt(st.surfT)} K <span class="muted">(${fmt(st.tMin)}–${fmt(st.tMax)})</span></dd>
      <dt>Air</dt><dd>${air} <span class="muted">· ${fmt(st.gasPerCol)} deep</span></dd>
      <dt>Liquid</dt><dd>${liq}${st.sea > 0.02 ? ` <span class="muted">· covers ${Math.round(st.sea * 100)}%</span>` : ''}</dd>
      <dt>Ground</dt><dd>${sol}</dd>
      ${life}
    </dl>${lins}`;
  }
  let panelAt = 0;
  function renderPanel(force) {
    const now = performance.now();
    if (!force && now - panelAt < 400) return;
    panelAt = now;
    const U = G.U, el = $('panel');
    if (G.mode === 'genesis') {
      const p = Math.min(1, U.cosmos.t / A.GENESIS_T);
      const k = {}; for (const b of U.cosmos.bodies) k[b.kind] = (k[b.kind] || 0) + 1;
      el.innerHTML = `<h2>Genesis</h2><p>Uneven clouds of Aether, Nobilon and a trace of heavier atoms are collapsing under their own gravity. Nothing here has been placed.</p>
        <div class="prog"><i style="width:${(p * 100).toFixed(1)}%"></i></div>
        <dl class="kv"><dt>Parcels</dt><dd>${fmt(U.cosmos.bodies.length)}</dd><dt>Stars</dt><dd>${fmt(k.star || 0)}</dd><dt>Worlds</dt><dd>${fmt(k.planet || 0)}</dd></dl>
        <p class="muted">Press Enter to arrive now.</p>`;
      return;
    }
    if (G.mode === 'surface') {
      const b = U.bodyById(G.lander.world), s = U.surf.get(G.lander.world);
      if (!b || !s) { el.innerHTML = '<p>This world is gone.</p>'; return; }
      const f = U.frame;
      const day = U.envOf(b).dayLen;
      el.innerHTML = `<h2>${esc(U.nameOf(b))}</h2>
        <p class="sub">${kindLabel(b)} · mass ${fmt(b.m, 2)} · gravity ${f ? fmt(f.g, 2) : '…'} · day ${fmt(day)} ticks · starlight ${fmt(b.flux, 2)}</p>
        ${statsBlock(s.stats)}
        <p class="muted">Surface tick ${f ? fmt(f.tick) : '…'}</p>`;
      return;
    }
    const sh = G.ship;
    const b = sh.target && !sh.target.dead ? sh.target : nearestWorld();
    if (!b) { el.innerHTML = `<h2>Open space</h2><p>Click a body or press Tab to pick a target. M opens the map.</p>`; return; }
    const d = Math.hypot(b.x - sh.x, b.y - sh.y);
    const s = U.surf.get(b.id);
    let extra = '';
    if (b.kind === 'star' || b.kind === 'remnant') extra = `<dl class="kv"><dt>Light</dt><dd>${fmt(b.lum)}</dd><dt>Colour temp.</dt><dd>${fmt(b.teff)} K</dd></dl>`;
    else if (s) extra = statsBlock(s.stats);
    else if (b.kind === 'planet') extra = '<p class="muted">Not yet observed closely. Land to start a surface model.</p>';
    el.innerHTML = `<h2>${esc(U.nameOf(b))}</h2>
      <p class="sub">${kindLabel(b)} · mass ${fmt(b.m, 2)} · radius ${fmt(b.r, 1)}${b.kind === 'planet' ? ` · starlight ${fmt(b.flux, 2)}` : ''} · ${fmt(d)} away</p>
      <div class="bars">${bars(b)}</div>${extra}`;
  }
  function renderInspect() {
    const m = G.inspect, el = $('inspect');
    if (G.mode !== 'surface' || !m) { el.hidden = true; return; }
    el.hidden = false;
    const phase = ['empty', 'solid', 'liquid', 'gas'][m.ph];
    const mol = m.mol ? MOL[m.mol] : null;
    let html = `<div class="ih"><b>${mol ? esc(mol.formula) : 'Vacuum'}</b> <span class="muted">${phase}${m.mol ? ` · ${fmt(m.T)} K` : ''}${G.pinned >= 0 ? ' · pinned' : ''}</span></div>`;
    if (mol) html += `<div class="muted small">melts ${fmt(mol.Tm)} K · boils ${fmt(mol.Tb)} K · ${mol.fv ? mol.fv + ' open bonds' : 'saturated'}</div>`;
    if (m.strands && m.strands.length) {
      html += m.strands.map((s) => `<div class="strand${s.copies >= 5 ? ' many' : ''}"><code>${esc(s.seq)}</code><span>${s.copies > 1 ? s.copies + ' copies' : 'unique'}</span></div>`).join('');
    }
    el.innerHTML = html;
  }

  let surveyAt = 0;
  function renderSurvey(force) {
    const el = $('survey');
    if (!G.survey || !G.U || G.mode === 'genesis') { el.hidden = true; return; }
    const now = performance.now(); if (!force && now - surveyAt < 1500) return; surveyAt = now;
    el.hidden = false;
    const rows = [...G.U.surf.values()].filter((s) => !s.body.dead).map((s) => ({ b: s.body, st: s.stats }));
    const life = (st) => (st && st.lineages.length ? st.lineages[0].count : 0);
    rows.sort((a, b) => life(b.st) - life(a.st) || ((b.st ? b.st.sea : 0) - (a.st ? a.st.sea : 0)));
    el.innerHTML = `<h2>Survey</h2><p class="sub">Watched worlds. Click a row to fly there.</p><table><thead><tr><th>World</th><th>Surface</th><th>Liquid</th><th>Strands</th><th>Lineage</th></tr></thead><tbody>${rows.map(({ b, st }) => `<tr data-id="${b.id}"><td>${esc(G.U.nameOf(b))}</td><td>${st ? fmt(st.surfT) + ' K' : '…'}</td><td>${st ? Math.round(st.sea * 100) + '%' : '…'}</td><td>${st ? fmt(st.polymers) : '…'}</td><td class="${life(st) >= 25 ? 'alive' : ''}">${st && life(st) ? life(st) + '×' : '–'}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---- main loop -------------------------------------------------------------------
  function frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - G.lastT) / 1000);
    G.lastT = now;
    if (G.U) {
      const t0 = G.U.cosmos.t;
      const wasGenesis = G.U.genesis;
      G.U.update(dt);
      G.uDt = G.U.cosmos.t - t0;
      if (wasGenesis && !G.U.genesis) enterSpace();
      if (wasGenesis) G.uDt = 0;
    }
    if (document.body.dataset.mode !== G.mode) document.body.dataset.mode = G.mode;
    ctx.clearRect(0, 0, Wv, Hv);
    if (G.mode === 'genesis') {
      G.space.draw(ctx, Wv, Hv, G.U, G.cam, { labels: false });
    } else if (G.mode === 'space') {
      updateShip(dt);
      if (G.map) { G.cam.x += (0 - G.cam.x) * 0.1; G.cam.y += (0 - G.cam.y) * 0.1; }
      const { sx, sy } = G.space.draw(ctx, Wv, Hv, G.U, G.cam, { labels: G.labels });
      drawShip(sx, sy);
      const near = nearestWorld();
      setPrompt(near && near.kind === 'planet' ? `Press L to land on ${G.U.nameOf(near)}` : '');
    } else if (G.mode === 'surface') {
      updateLander(dt);
      drawSurface();
    }
    if (G.U) { renderPanel(); renderTop(); renderSurvey(); }
    requestAnimationFrame(frame);
  }

  function drawSurface() {
    const f = G.U.frame, l = G.lander;
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, Wv, Hv);
    if (!f || f.id !== l.world) {
      ctx.fillStyle = '#9fb3d9'; ctx.font = '16px "Exo 2", system-ui'; ctx.textAlign = 'center';
      ctx.fillText('Forming the surface model…', Wv / 2, Hv / 2);
      setPrompt('');
      return;
    }
    const top = 56;
    const W = A.Surface.W, H = A.Surface.H;
    const s = G.cellPx || (G.cellPx = A.clamp(Math.round((Hv - top) / 66), 5, 14));
    const rows = (Hv - top) / s;
    const want = A.clamp(l.y, rows / 2, H - rows / 2 + 2);
    G.camY = G.camY === undefined ? want : G.camY + (want - G.camY) * 0.12;
    const geo = G.surf.draw(ctx, Wv, Hv, f, l.x, G.camY, s, top);
    // lander
    const X = Wv / 2, Y = geo.oy + l.y * s;
    ctx.save(); ctx.translate(X, Y);
    const u = Math.max(6, s * 0.9);
    if (l.jet) { ctx.fillStyle = `rgba(160,210,255,${0.5 + Math.random() * 0.5})`; ctx.beginPath(); ctx.moveTo(-u * 0.45, 0); ctx.lineTo(0, u * (1.1 + Math.random())); ctx.lineTo(u * 0.45, 0); ctx.fill(); }
    ctx.fillStyle = '#eef4ff'; ctx.strokeStyle = '#1b2440'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-u, 0); ctx.lineTo(-u * 0.6, -u * 1.3); ctx.lineTo(u * 0.6, -u * 1.3); ctx.lineTo(u, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7fd8ff'; ctx.fillRect(-u * 0.3, -u * 1.05, u * 0.6, u * 0.4);
    ctx.strokeStyle = '#eef4ff'; ctx.beginPath(); ctx.moveTo(-u * 0.9, 0); ctx.lineTo(-u * 1.2, u * 0.3); ctx.moveTo(u * 0.9, 0); ctx.lineTo(u * 1.2, u * 0.3); ctx.stroke();
    ctx.restore();
    // scanner cursor
    if (G.mouse.in && G.mouse.y > top) {
      const cx = Math.floor((G.mouse.x - geo.ox) / s), cy = Math.floor((G.mouse.y - geo.oy) / s);
      if (cy >= 0 && cy < H) G.mouse.cell = cy * W + (((cx % W) + W) % W);
    } else G.mouse.cell = -1;
    const show = G.pinned >= 0 ? G.pinned : G.mouse.cell;
    if (show >= 0) {
      const cy = (show / W) | 0, cx = show % W;
      let px = geo.ox + cx * s;
      while (px < -s) px += geo.span; while (px > Wv) px -= geo.span;
      ctx.strokeStyle = G.pinned >= 0 ? '#ffd28a' : 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.5;
      ctx.strokeRect(px - 1, geo.oy + cy * s - 1, s + 2, s + 2);
      requestInspect(false);
    }
    // where the star stands in this world's sky
    const sunX = ((f.dayPhase / 6.283185) % 1) * W;
    let spx = geo.ox + sunX * s; while (spx < 0) spx += geo.span; while (spx > Wv) spx -= geo.span;
    ctx.fillStyle = 'rgba(255,225,160,0.95)'; ctx.beginPath(); ctx.arc(spx, top + 10, 5, 0, 6.283); ctx.fill();
    setPrompt('T to take off · B life · H heat · C compounds · click to pin a cell');
  }

  let lastPrompt = '';
  function setPrompt(t) { if (t !== lastPrompt) { lastPrompt = t; $('prompt').textContent = t; $('prompt').hidden = !t; } }
  let topAt = 0;
  function renderTop() {
    const now = performance.now(); if (now - topAt < 250) return; topAt = now;
    const U = G.U;
    $('age').textContent = fmt(U.cosmos.t);
    $('rate').textContent = G.mode === 'genesis' ? 'forming' : `${fmt(U.stepRate || 0, 1)}× actual`;
    $('counts').textContent = `${U.cosmos.stars.length} stars · ${U.surf.size} worlds watched`;
  }

  // ---- title -------------------------------------------------------------------------
  function readSeed() {
    const h = (location.hash || '').match(/^#seed(\d+)$/);
    return h ? +h[1] : (Math.random() * 1e9) | 0;
  }
  $('seed').value = readSeed();
  $('begin').addEventListener('click', () => { const v = parseInt($('seed').value, 10); begin(Number.isFinite(v) ? v >>> 0 : (Math.random() * 1e9) | 0); });
  $('reseed').addEventListener('click', () => { $('seed').value = (Math.random() * 1e9) | 0; });
  document.querySelectorAll('[data-warp]').forEach((b) => b.addEventListener('click', () => setWarp(+b.dataset.warp)));
  document.querySelectorAll('[data-lens]').forEach((b) => b.addEventListener('click', () => setLens(b.dataset.lens)));
  $('btn-map').addEventListener('click', () => { if (G.mode === 'space') setMap(!G.map); });
  $('btn-survey').addEventListener('click', () => { G.survey = !G.survey; $('btn-survey').setAttribute('aria-pressed', String(G.survey)); renderSurvey(true); });
  $('survey').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const b = G.U.bodyById(+tr.dataset.id); if (!b) return;
    if (G.mode === 'surface') takeOff();
    G.ship.target = b; G.ship.auto = true; toast(`Autopilot engaged: ${G.U.nameOf(b)}`);
  });
  $('btn-help').addEventListener('click', () => toggleHelp());
  $('help-close').addEventListener('click', () => toggleHelp(false));
  $('btn-journal').addEventListener('click', () => setJournal(!G.journalOpen));
  $('btn-new').addEventListener('click', () => location.reload());
  // touch / pointer controls
  document.querySelectorAll('[data-hold]').forEach((b) => {
    const k = b.dataset.hold;
    const on = (e) => { e.preventDefault(); G.keys.add(k); }, off = () => G.keys.delete(k);
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
  });
  document.querySelectorAll('[data-tap]').forEach((b) => b.addEventListener('click', () => onKey(b.dataset.tap, { shiftKey: false })));
  requestAnimationFrame(frame);
})();
