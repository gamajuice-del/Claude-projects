// AXIOM rendering: how the observer's instruments draw what exists.
// Colours come from the simulated matter (reflectance of atoms and
// molecules, glow of hot bodies). The far starfield is decoration only.
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;
  const { P, ELEMENTS, NE, MOL } = L;
  const TAU = Math.PI * 2;

  // ---- colour helpers ------------------------------------------------------
  function rgb(c, a) { return a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }
  function compColor(b) {
    let r = 0, g = 0, bl = 0, w = 0;
    for (let z = 1; z <= NE; z++) {
      const f = b.comp[z]; if (!f) continue;
      const e = ELEMENTS[z];
      // light atoms are gas: they read as a pale haze rather than ground
      const k = z <= 2 ? 0.55 : 1;
      r += e.rgb[0] * f * k; g += e.rgb[1] * f * k; bl += e.rgb[2] * f * k; w += f * k;
    }
    return w ? [r / w, g / w, bl / w] : [128, 128, 128];
  }
  function hsl(h, s, l) {
    h /= 360; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }
  const HUE = []; for (let h = 0; h < 360; h++) HUE.push(hsl(h, 0.85, 0.58));
  const HUE_DIM = []; for (let h = 0; h < 360; h++) HUE_DIM.push(hsl(h, 0.5, 0.42));
  const GLOW = []; for (let t = 0; t <= 120; t++) GLOW.push(L.glow(t * 100));
  const glowAt = (T) => GLOW[Math.min(120, Math.max(0, (T / 100) | 0))];

  // ---- decorative far stars (not simulated) ----------------------------------
  const FAR = [];
  { const r = new A.RNG(77); for (let i = 0; i < 520; i++) FAR.push([r.float(), r.float(), r.float() * r.float(), 0.4 + r.float() * 0.6]); }

  class SpaceView {
    constructor() { this.trails = new Map(); this.lastTrail = -1; }

    sampleTrails(U) {
      const c = U.cosmos;
      if (c.steps - this.lastTrail < 24) return;
      this.lastTrail = c.steps;
      const alive = new Set();
      for (const b of c.bodies) {
        if (b.kind === 'dust') continue;
        alive.add(b.id);
        let t = this.trails.get(b.id);
        if (!t) { t = []; this.trails.set(b.id, t); }
        t.push(b.x, b.y);
        if (t.length > 160) t.splice(0, 2);
      }
      for (const id of this.trails.keys()) if (!alive.has(id)) this.trails.delete(id);
    }

    draw(ctx, W, H, U, cam, opts) {
      const z = cam.zoom;
      const sx = (x) => (x - cam.x) * z + W / 2, sy = (y) => (y - cam.y) * z + H / 2;
      // ground of space
      ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, W, H);
      for (const s of FAR) {
        const px = ((s[0] * 4000 - cam.x * 0.02 * (0.3 + s[2])) % W + W) % W;
        const py = ((s[1] * 3000 - cam.y * 0.02 * (0.3 + s[2])) % H + H) % H;
        ctx.fillStyle = `rgba(190,205,255,${0.12 + s[2] * 0.35})`;
        ctx.fillRect(px, py, s[3] + s[2], s[3] + s[2]);
      }
      const c = U.cosmos;
      this.sampleTrails(U);
      this.byId = new Map(c.bodies.map((b) => [b.id, b]));
      const margin = 80;
      const vis = (x, y, r) => { const X = sx(x), Y = sy(y); return X > -margin - r && X < W + margin + r && Y > -margin - r && Y < H + margin + r; };
      // trails
      ctx.lineWidth = 1;
      for (const [id, t] of this.trails) {
        if (t.length < 6) continue;
        const b = this.byId && this.byId.get(id);
        if (!b || (b.kind !== 'star' && !U.surf.has(id))) continue;
        ctx.beginPath();
        for (let i = Math.max(0, t.length - 90); i < t.length; i += 2) { const X = sx(t[i]), Y = sy(t[i + 1]); if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }
        ctx.strokeStyle = 'rgba(120,150,210,0.13)';
        ctx.stroke();
      }
      // dust
      for (const b of c.bodies) {
        if (b.kind !== 'dust' || !vis(b.x, b.y, 2)) continue;
        const col = compColor(b);
        const hot = b.heat > 1500;
        ctx.fillStyle = hot ? 'rgba(255,190,120,0.8)' : rgb(col, 0.55);
        const r = Math.max(0.8, b.r * z * 0.6);
        ctx.fillRect(sx(b.x) - r / 2, sy(b.y) - r / 2, r, r);
      }
      // stars and remnants: light first
      ctx.globalCompositeOperation = 'lighter';
      for (const s of c.bodies) {
        if (s.kind !== 'star' && s.kind !== 'remnant') continue;
        const R = Math.max(3, s.r * z);
        const halo = R * (3 + Math.log10(1 + s.lum) * 0.9);
        if (!vis(s.x, s.y, halo)) continue;
        const col = L.glow(Math.max(1500, s.teff || 3000));
        const X = sx(s.x), Y = sy(s.y);
        const g = ctx.createRadialGradient(X, Y, 0, X, Y, halo);
        const k = s.kind === 'remnant' ? 0.35 : 1;
        g.addColorStop(0, rgb(col, 0.9 * k)); g.addColorStop(0.18, rgb(col, 0.35 * k)); g.addColorStop(1, rgb(col, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, halo, 0, TAU); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const s of c.bodies) {
        if (s.kind !== 'star' && s.kind !== 'remnant') continue;
        const R = Math.max(s.kind === 'remnant' ? 1.5 : 3, s.r * z);
        if (!vis(s.x, s.y, R)) continue;
        const col = L.glow(Math.max(1500, s.teff || 3000));
        ctx.fillStyle = rgb(col.map((v) => Math.min(255, v * 0.6 + 110)));
        ctx.beginPath(); ctx.arc(sx(s.x), sy(s.y), R, 0, TAU); ctx.fill();
      }
      // planets
      for (const b of c.bodies) {
        if (b.kind !== 'planet') continue;
        const R = Math.max(2.2, b.r * z);
        if (!vis(b.x, b.y, R * 3)) continue;
        const X = sx(b.x), Y = sy(b.y);
        const s = U.surf.get(b.id);
        const st = s && s.stats;
        let base = compColor(b), air = null, airK = 0;
        if (st) {
          base = st.surfaceRGB;
          if (st.gasPerCol > 1) { air = st.airRGB; airK = Math.min(1, st.gasPerCol / 40); }
        }
        // light from the brightest star in its sky
        let lx = 0, ly = 0, best = 0;
        for (const sr of c.stars) { const dx = sr.x - b.x, dy = sr.y - b.y; const f = sr.lum / (dx * dx + dy * dy + 1); if (f > best) { best = f; const d = Math.hypot(dx, dy) || 1; lx = dx / d; ly = dy / d; } }
        if (air && R > 3) {
          const g = ctx.createRadialGradient(X, Y, R * 0.9, X, Y, R * (1.25 + airK * 0.5));
          g.addColorStop(0, rgb(air, 0.5 * airK + 0.1)); g.addColorStop(1, rgb(air, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, R * (1.25 + airK * 0.5), 0, TAU); ctx.fill();
        }
        const lit = best > 0 ? Math.min(1, 0.25 + Math.sqrt(best) * 0.8) : 0.15;
        const g = ctx.createRadialGradient(X + lx * R * 0.45, Y + ly * R * 0.45, R * 0.1, X, Y, R * 1.05);
        g.addColorStop(0, rgb(base.map((v) => Math.min(255, v * (0.55 + lit)))));
        g.addColorStop(0.65, rgb(base.map((v) => v * (0.25 + lit * 0.45))));
        g.addColorStop(1, rgb(base.map((v) => v * 0.08)));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, R, 0, TAU); ctx.fill();
        if (st && st.lineages && st.lineages.length && st.lineages[0].count >= 25) {
          ctx.strokeStyle = 'rgba(150,255,190,0.55)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(X, Y, R + 4, 0, TAU); ctx.stroke();
        }
      }
      // names
      if (opts.labels) {
        ctx.font = '12px "Exo 2", system-ui, sans-serif';
        ctx.textAlign = 'left';
        for (const b of c.bodies) {
          const big = b.kind === 'star' || (b.kind === 'planet' && (U.surf.has(b.id) || b.m > 3));
          if (!big || b.kind === 'dust') continue;
          const R = Math.max(2.2, b.r * z);
          if (!vis(b.x, b.y, R)) continue;
          if (b.kind === 'planet' && z < 0.05 && !U.surf.has(b.id)) continue;
          const X = sx(b.x) + R + 5, Y = sy(b.y) - R - 3;
          ctx.fillStyle = b.kind === 'star' ? 'rgba(255,226,180,0.85)' : 'rgba(200,220,255,0.8)';
          ctx.fillText(U.nameOf(b), X, Y);
        }
      }
      return { sx, sy };
    }
  }

  // ---- surfaces --------------------------------------------------------------
  class SurfaceView {
    constructor() {
      this.cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      if (this.cv) { this.cv.width = A.Surface.W; this.cv.height = A.Surface.H; this.cx = this.cv.getContext('2d'); this.img = this.cx.createImageData(A.Surface.W, A.Surface.H); }
      this.mode = 'normal';
      this.frameTick = -1;
      this.chemHue = new Float32Array(L.NM).map((_, i) => (A.hash32('mol', i) % 360));
    }

    paint(f) {
      if (!f || f.tick === this.frameTick) return;
      this.frameTick = f.tick;
      const W = A.Surface.W, H = A.Surface.H;
      const d = this.img.data;
      const { mol, T, ph, hue, sun } = f;
      const mode = this.mode;
      let sunMax = 1e-6; for (let x = 0; x < W; x++) if (sun[x] > sunMax) sunMax = sun[x];
      for (let x = 0; x < W; x++) {
        const day = Math.min(1, Math.sqrt(sun[x] / Math.max(sunMax, 1e-6)));
        let gasDepth = 0, liqDepth = 0, solDepth = 0, light = day, ar = 120, ag = 140, ab = 180;
        for (let y = 0; y < H; y++) {
          const i = y * W + x, o = i * 4;
          const p = ph[i], m = mol[i];
          let r, g, b;
          if (mode === 'heat') {
            if (p === 0) { r = g = b = 6; }
            else {
              const t = Math.min(1, Math.log(Math.max(T[i], 20) / 20) / Math.log(3000 / 20));
              r = 255 * Math.min(1, t * 1.8); g = 255 * Math.max(0, 1 - Math.abs(t - 0.55) * 2.2); b = 255 * Math.max(0, 1 - t * 1.6);
              if (p === 3) { r *= 0.45; g *= 0.45; b *= 0.45; }
            }
          } else if (p === 0 || p === 3) {
            // sky: shaded by how much gas lies above, lit by the star
            if (p === 3) { gasDepth++; ar += (P.r[m] - ar) * 0.08; ag += (P.g[m] - ag) * 0.08; ab += (P.b[m] - ab) * 0.08; light *= 1 - Math.min(0.9, P.gasAbs[m] * 2); }
            if (mode === 'chem' && p === 3) { const c = HUE_DIM[this.chemHue[m] | 0]; r = c[0] * 0.45; g = c[1] * 0.45; b = c[2] * 0.45; }
            else {
              const k = Math.min(1, gasDepth * 0.03);
              const lit = 0.12 + 0.88 * day;
              r = 4 + (ar * 0.5 + 40) * lit * k; g = 6 + (ag * 0.5 + 70) * lit * k; b = 14 + (ab * 0.5 + 120) * lit * k;
              if (p === 3) { r += 6 * k; g += 6 * k; b += 8 * k; }
            }
          } else if (p === 2) {
            liqDepth++;
            const k = 0.28 + 0.72 * light * Math.exp(-liqDepth * 0.12);
            r = P.r[m] * k; g = P.g[m] * k; b = P.b[m] * k * 1.06;
            if (liqDepth === 1) { r += 18 * day; g += 22 * day; b += 30 * day; }
          } else {
            solDepth++;
            const k = solDepth === 1 ? 0.35 + 0.65 * light : Math.max(0.3, 0.62 - solDepth * 0.004);
            r = P.r[m] * k; g = P.g[m] * k; b = P.b[m] * k;
          }
          if (mode !== 'heat' && p) {
            const t = T[i];
            if (t > 650) { const c = glowAt(t), a = Math.min(0.95, (t - 650) / 1400); r += (c[0] - r) * a; g += (c[1] - g) * a; b += (c[2] - b) * a; }
          }
          const hv = hue[i];
          if (hv) {
            const many = hv > 512, h = (hv - 1) % 512;
            if (mode === 'bio') { const c = many ? HUE[h] : HUE_DIM[h]; r = c[0]; g = c[1]; b = c[2]; }
            else if (mode === 'normal') { const c = HUE[h], a = many ? 0.42 : 0.1; r += (c[0] - r) * a; g += (c[1] - g) * a; b += (c[2] - b) * a; }
          } else if (mode === 'bio' && p) { const v = (r + g + b) / 3 * 0.22; r = g = b = v; }
          d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
        }
      }
      this.cx.putImageData(this.img, 0, 0);
    }

    // draw the slice at `s` pixels per cell, wrapping around the world,
    // centred on cell (camX, camY), below a header of height `top`
    draw(ctx, Wv, Hv, f, camX, camY, s, top) {
      this.paint(f);
      const W = A.Surface.W, H = A.Surface.H;
      const ox = Wv / 2 - camX * s;
      const oy = top + (Hv - top) / 2 - camY * s;
      ctx.imageSmoothingEnabled = false;
      const span = W * s;
      let start = ox % span; if (start > 0) start -= span;
      for (let x = start; x < Wv; x += span) ctx.drawImage(this.cv, x, oy, span, H * s);
      return { s, ox, oy, span };
    }
  }

  A.render = { SpaceView, SurfaceView, compColor, rgb, hsl, HUE };
})();
