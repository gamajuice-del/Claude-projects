// AXIOM cosmos: gravity, contact, fusion and starlight acting on parcels of matter.
//
// The initial state is a set of uneven, slowly turning clouds of parcels.
// Stars, planets, moons, debris belts and second-generation systems are
// never placed: they are what the clouds become under these laws.
(function () {
  const A = globalThis.AXIOM;
  const { ELEMENTS, NE, K } = A.laws;

  // bulk density of each kind of atom when packed into a body
  const BULK = [0, 0.07, 0.15, 2.0, 1.4, 1.0, 3.0, 7.8, 15];
  const RADIUS_K = 3;
  const SOFT2 = 4;
  const ESCAPE_K = 1.25e-3;   // photo-evaporation rate per unit flux
  const ESCAPE_E = 0.006;    // how strongly binding energy resists it
  const BURN_K = 7e-5;       // fusion rate coefficient (rate ~ m^3)
  const EPS = 5.6e7;          // light released per unit of mass fused
  const TEFF_K = 1470;
  const PLANET_M = 1.2;      // below this a body is too small to hold a surface
  const DT = 0.5;

  let NEXT_ID = 1;

  class Body {
    constructor(x, y, vx, vy, comp) {
      this.id = NEXT_ID++;
      this.x = x; this.y = y; this.vx = vx; this.vy = vy; this.ax = 0; this.ay = 0;
      this.comp = comp; // Float64Array(NE+1): mass of each element
      this.m = 0; for (let z = 1; z <= NE; z++) this.m += comp[z];
      this.kind = 'dust';
      this.fusing = 0;    // element being fused (0 = none)
      this.lum = 0; this.teff = 0; this.heat = 0; this.spin = 0;
      this.born = 0; this.dead = false; this.name = null; this.surface = null;
      this.giant = 0; this.remnantT = 0;
      this.flux = 0; this.starTeff = 0;
      this.r = 1;
      this.updateRadius();
    }
    updateRadius() {
      if (this.kind === 'star') { this.r = 8 * Math.pow(this.m / 100, 0.8) * (1 + this.giant * 3); return; }
      if (this.kind === 'remnant') { this.r = this.m > K.COLLAPSE_M * 0.12 ? 1.2 : 2.5; return; }
      let v = 0; for (let z = 1; z <= NE; z++) v += this.comp[z] / BULK[z];
      this.r = RADIUS_K * Math.cbrt(Math.max(v, 1e-6));
    }
    frac(z) { return this.m > 0 ? this.comp[z] / this.m : 0; }
  }

  class Cosmos {
    constructor(seed) {
      this.seed = seed >>> 0;
      this.rng = new A.RNG(seed ^ 0x51ed270b);
      this.t = 0;
      this.steps = 0;
      this.bodies = [];
      this.events = [];
      this.stars = [];
      this.genesis(seed);
    }

    // ---- Initial conditions: uneven turning clouds ------------------------
    genesis(seed) {
      const r = this.rng;
      const nClouds = 4 + r.int(4);
      const RU = 5200;
      const centers = [];
      for (let c = 0; c < nClouds; c++) {
        let x, y, ok = false, tries = 0;
        while (!ok && tries++ < 200) {
          const a = r.float() * Math.PI * 2, d = Math.sqrt(r.float()) * RU;
          x = Math.cos(a) * d; y = Math.sin(a) * d;
          ok = centers.every((p) => Math.hypot(p.x - x, p.y - y) > 2600);
        }
        centers.push({ x, y });
      }
      const weights = centers.map(() => 0.4 + Math.pow(r.float(), 1.6) * 2.2);
      const wsum = weights.reduce((a, b) => a + b, 0);
      const TOTAL = 2600;
      centers.forEach((c, ci) => {
        const n = Math.round((TOTAL * 0.92 * weights[ci]) / wsum);
        const R = 500 + 500 * Math.sqrt(n / 400) * r.range(0.8, 1.2);
        const spin = r.range(0.78, 1.0) * (r.float() < 0.5 ? -1 : 1);
        const turb = r.range(0.02, 0.12);
        const metal = r.range(0.04, 0.2);
        // this cloud's mix of heavier atoms
        const mix = [0, 0, 0, r.float(), r.float(), r.float() * 0.6, r.float(), r.float() * 0.8, r.float() * 0.08];
        const msum = mix.reduce((a, b) => a + b, 0);
        const lump = r.range(0, 0.35); // how clumpy the cloud is
        const sub = [];
        for (let k = 0; k < 3; k++) sub.push({ a: r.float() * 6.283, d: R * r.range(0.2, 0.8) });
        const pts = [];
        for (let i = 0; i < n; i++) {
          let d = R * Math.min(1.6, -Math.log(1 - r.float() * 0.98) * 0.42);
          let a = r.float() * Math.PI * 2;
          let px = Math.cos(a) * d, py = Math.sin(a) * d;
          if (r.float() < lump) { const s = sub[r.int(3)]; px = Math.cos(s.a) * s.d + r.gauss() * R * 0.08; py = Math.sin(s.a) * s.d + r.gauss() * R * 0.08; }
          pts.push({ px, py, d: Math.hypot(px, py) });
        }
        pts.sort((p, q) => p.d - q.d);
        pts.forEach((p, i) => {
          const comp = new Float64Array(NE + 1);
          const jit = Math.exp(r.gauss() * 0.35);
          const metals = metal * jit;
          comp[1] = 0.72 * (1 - metals) * r.range(0.95, 1.05);
          comp[2] = 0.28 * (1 - metals);
          for (let z = 3; z <= NE; z++) comp[z] = (metals * mix[z] * r.range(0.6, 1.4)) / msum;
          const menc = (i + 1) * 1.0;
          const v = Math.sqrt((K.G * menc) / Math.max(p.d, 30)) * Math.abs(spin);
          const dir = Math.sign(spin);
          const tx = -p.py / Math.max(p.d, 1e-3), ty = p.px / Math.max(p.d, 1e-3);
          const b = new Body(c.x + p.px, c.y + p.py, tx * v * dir + r.gauss() * v * turb, ty * v * dir + r.gauss() * v * turb, comp);
          this.bodies.push(b);
        });
      });
      // a thin diffuse medium between the clouds
      const nd = Math.round(TOTAL * 0.08);
      for (let i = 0; i < nd; i++) {
        const a = r.float() * 6.283, d = Math.sqrt(r.float()) * RU * 1.2;
        const comp = new Float64Array(NE + 1);
        comp[1] = 0.74; comp[2] = 0.25; comp[3 + r.int(5)] = 0.01;
        this.bodies.push(new Body(Math.cos(a) * d, Math.sin(a) * d, r.gauss() * 0.15, r.gauss() * 0.15, comp));
      }
      this.radius = RU * 1.3;
    }

    // ---- Gravity: Barnes-Hut quadtree ------------------------------------
    gravity() {
      const B = this.bodies, n = B.length;
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const b of B) { if (b.x < minx) minx = b.x; if (b.x > maxx) maxx = b.x; if (b.y < miny) miny = b.y; if (b.y > maxy) maxy = b.y; }
      const size = Math.max(maxx - minx, maxy - miny) + 1;
      const cap = n * 4 + 16;
      if (!this.T || this.T.cap < cap) {
        this.T = { cap, cx: new Float64Array(cap), cy: new Float64Array(cap), h: new Float64Array(cap), m: new Float64Array(cap),
          mx: new Float64Array(cap), my: new Float64Array(cap), ch: new Int32Array(cap * 4), leaf: new Int32Array(cap) };
      }
      const T = this.T;
      let nn = 1;
      T.cx[0] = minx + size / 2; T.cy[0] = miny + size / 2; T.h[0] = size / 2; T.m[0] = 0; T.mx[0] = 0; T.my[0] = 0;
      T.leaf[0] = -1; T.ch[0] = T.ch[1] = T.ch[2] = T.ch[3] = -1;
      const newNode = (cx, cy, h) => {
        const k = nn++;
        T.cx[k] = cx; T.cy[k] = cy; T.h[k] = h; T.m[k] = 0; T.mx[k] = 0; T.my[k] = 0; T.leaf[k] = -1;
        T.ch[k * 4] = T.ch[k * 4 + 1] = T.ch[k * 4 + 2] = T.ch[k * 4 + 3] = -1;
        return k;
      };
      const quad = (k, x, y) => (x >= T.cx[k] ? 1 : 0) + (y >= T.cy[k] ? 2 : 0);
      const child = (k, q) => {
        let c = T.ch[k * 4 + q];
        if (c < 0) { const h = T.h[k] / 2; c = newNode(T.cx[k] + (q & 1 ? h : -h), T.cy[k] + (q & 2 ? h : -h), h); T.ch[k * 4 + q] = c; }
        return c;
      };
      const add = (k, o) => { T.m[k] += o.m; T.mx[k] += o.m * o.x; T.my[k] += o.m * o.y; };
      for (let i = 0; i < n; i++) {
        const b = B[i];
        let k = 0, depth = 0;
        for (;;) {
          if (T.leaf[k] === -1) { T.leaf[k] = i; add(k, b); break; }       // empty: occupy
          if (T.leaf[k] === -3) { add(k, b); break; }                       // bucket of coincident bodies
          if (T.leaf[k] >= 0) {                                             // occupied: split
            if (depth > 40) { T.leaf[k] = -3; add(k, b); break; }
            const o = T.leaf[k]; T.leaf[k] = -2;
            const c = child(k, quad(k, B[o].x, B[o].y)); T.leaf[c] = o; add(c, B[o]);
          }
          add(k, b);
          k = child(k, quad(k, b.x, b.y)); depth++;
        }
      }
      for (let k = 0; k < nn; k++) if (T.m[k] > 0) { T.mx[k] /= T.m[k]; T.my[k] /= T.m[k]; }
      const theta2 = 0.6 * 0.6;
      const stack = this._stack || (this._stack = new Int32Array(4096));
      for (let i = 0; i < n; i++) {
        const b = B[i];
        let ax = 0, ay = 0, sp = 0;
        stack[sp++] = 0;
        while (sp) {
          const k = stack[--sp];
          if (T.m[k] === 0) continue;
          const dx = T.mx[k] - b.x, dy = T.my[k] - b.y;
          const d2 = dx * dx + dy * dy;
          const s = T.h[k] * 2;
          if (T.leaf[k] >= 0 || T.leaf[k] === -3 || s * s < theta2 * d2) {
            if (T.leaf[k] === i) continue;
            const r2 = d2 + SOFT2;
            const f = (K.G * T.m[k]) / (r2 * Math.sqrt(r2));
            ax += dx * f; ay += dy * f;
          } else {
            for (let q = 0; q < 4; q++) { const c = T.ch[k * 4 + q]; if (c >= 0) stack[sp++] = c; }
          }
        }
        b.ax = ax; b.ay = ay;
      }
    }

    // ---- Contact: parcels that touch become one ---------------------------
    collide() {
      const B = this.bodies;
      const idx = B.map((b, i) => i).sort((i, j) => (B[i].x - B[i].r) - (B[j].x - B[j].r));
      const active = [];
      const pairs = [];
      for (const i of idx) {
        const b = B[i];
        const left = b.x - b.r;
        for (let k = active.length - 1; k >= 0; k--) {
          const o = B[active[k]];
          if (o.x + o.r < left) { active.splice(k, 1); continue; }
          const dx = o.x - b.x, dy = o.y - b.y, rr = o.r + b.r;
          if (dx * dx + dy * dy < rr * rr) pairs.push(active[k], i);
        }
        active.push(i);
      }
      for (let p = 0; p < pairs.length; p += 2) {
        let a = B[pairs[p]], b = B[pairs[p + 1]];
        while (a.mergedInto) a = a.mergedInto;
        while (b.mergedInto) b = b.mergedInto;
        if (a === b || a.dead || b.dead) continue;
        this.merge(a, b);
      }
      if (pairs.length) this.bodies = B.filter((b) => !b.dead);
    }

    merge(a, b) {
      if (b.m > a.m) { const t = a; a = b; b = t; }
      const M = a.m + b.m;
      const dvx = b.vx - a.vx, dvy = b.vy - a.vy, dx = b.x - a.x, dy = b.y - a.y;
      const mu = (a.m * b.m) / M;
      const impactE = 0.5 * mu * (dvx * dvx + dvy * dvy);
      const Lorb = mu * (dx * dvy - dy * dvx);
      const Ia = 0.4 * a.m * a.r * a.r, Ib = 0.4 * b.m * b.r * b.r;
      const vx = (a.vx * a.m + b.vx * b.m) / M, vy = (a.vy * a.m + b.vy * b.m) / M;
      a.x = (a.x * a.m + b.x * b.m) / M; a.y = (a.y * a.m + b.y * b.m) / M;
      a.vx = vx; a.vy = vy;
      const before = a.m;
      for (let z = 1; z <= NE; z++) a.comp[z] += b.comp[z];
      a.m = M;
      a.heat = (a.heat * before + b.heat * b.m + impactE) / M;
      a.updateRadius();
      a.spin = (Ia * a.spin + Ib * b.spin + Lorb) / Math.max(0.4 * M * a.r * a.r, 1e-9);
      b.dead = true; b.mergedInto = a;
      if (b.kind === 'star' && a.kind !== 'star') { a.kind = 'star'; a.fusing = b.fusing; }
      if (b.m > 0.4 || b.surface) this.events.push({ type: 'impact', target: a, impactor: b, energy: impactE, mass: b.m, comp: b.comp, t: this.t });
      this.classify(a);
    }

    classify(b) {
      const prev = b.kind;
      if (b.kind === 'remnant') return;
      if (b.kind !== 'star' && b.m >= K.FUSE_M && b.comp[1] > 0.05 * b.m) {
        b.kind = 'star'; b.fusing = 1; b.updateRadius();
        this.events.push({ type: 'ignite', body: b, t: this.t });
      } else if (b.kind === 'dust' && b.m >= PLANET_M) {
        b.kind = 'planet'; b.born = this.t;
        this.events.push({ type: 'planet', body: b, t: this.t });
      }
      if (prev !== b.kind) b.updateRadius();
    }

    // ---- Fusion and stellar fate ------------------------------------------
    stellar(dt) {
      const stars = [];
      for (const b of this.bodies) {
        if (b.kind === 'star') {
          const fuel = b.fusing;
          const ash = fuel === 1 ? 2 : 3;
          const rate = BURN_K * Math.pow(b.m / K.FUSE_M, 3) * (fuel === 2 ? 3 : 1);
          const burned = Math.min(b.comp[fuel], rate * dt);
          b.comp[fuel] -= burned;
          if (fuel === 1) b.comp[2] += burned;
          else { b.comp[3] += burned * 0.5; b.comp[4] += burned * 0.5; }
          b.lum = (burned / dt) * EPS;
          if (b.comp[fuel] < 0.04 * b.m) {
            if (fuel === 1 && b.m >= K.HEAVY_M) { b.fusing = 2; b.giant = 1; this.events.push({ type: 'giant', body: b, t: this.t }); }
            else if (b.m >= K.COLLAPSE_M) { this.supernova(b); continue; }
            else { b.kind = 'remnant'; b.remnantT = this.t; b.heat = b.lum; this.events.push({ type: 'fade', body: b, t: this.t }); }
            b.updateRadius();
          }
          b.teff = TEFF_K * Math.pow(Math.max(b.lum, 1) / (b.r * b.r), 0.25);
          if (b.kind === 'star') stars.push(b);
        } else if (b.kind === 'remnant') {
          const age = this.t - b.remnantT;
          b.lum = b.heat * Math.exp(-age / 30000) * 0.05;
          b.teff = TEFF_K * Math.pow(Math.max(b.lum, 1) / (b.r * b.r), 0.25);
          if (b.lum > 50) stars.push(b);
        }
      }
      this.bodies = this.bodies.filter((b) => !b.dead);
      this.stars = stars;
    }

    supernova(s) {
      const r = this.rng;
      const ej = s.m * 0.86;
      const nf = 90 + r.int(60);
      const keep = s.m - ej;
      // the collapse forges heavy atoms out of lighter ones
      const comp = Float64Array.from(s.comp);
      const forged = ej * 0.3;
      let light = comp[1] + comp[2] + comp[3] + comp[4];
      for (const z of [1, 2, 3, 4]) comp[z] -= (forged * comp[z]) / Math.max(light, 1e-9);
      const share = [0, 0, 0, 0, 0, 0.18, 0.37, 0.33, 0.12];
      for (let z = 5; z <= 8; z++) comp[z] += forged * share[z];
      const vesc = Math.sqrt((2 * K.G * s.m) / Math.max(s.r, 1));
      for (let i = 0; i < nf; i++) {
        const a = r.float() * 6.283;
        const v = vesc * r.range(0.9, 2.2);
        const fm = (ej / nf) * r.range(0.4, 1.6);
        const c = new Float64Array(NE + 1);
        let tot = 0; for (let z = 1; z <= NE; z++) tot += comp[z];
        for (let z = 1; z <= NE; z++) c[z] = (fm * comp[z] * r.range(0.5, 1.5)) / tot;
        const d = s.r * 1.6 + r.float() * 4;
        const f = new Body(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d, s.vx + Math.cos(a) * v, s.vy + Math.sin(a) * v, c);
        f.heat = 5000;
        this.bodies.push(f);
      }
      for (let z = 1; z <= NE; z++) s.comp[z] = (s.comp[z] / s.m) * keep;
      s.m = keep; s.kind = 'remnant'; s.remnantT = this.t; s.heat = s.lum * 2; s.giant = 0; s.fusing = 0;
      s.updateRadius();
      this.events.push({ type: 'supernova', body: s, t: this.t, count: nf });
    }

    // ---- Starlight: flux, and the light atoms it boils away -----------------
    irradiate(dt) {
      const stars = this.stars;
      for (const b of this.bodies) {
        if (b.kind === 'star') continue;
        let F = 0, wT = 0;
        for (const s of stars) {
          if (s === b) continue;
          const dx = s.x - b.x, dy = s.y - b.y;
          const f = s.lum / (dx * dx + dy * dy + 1);
          F += f; wT += f * s.teff;
        }
        b.flux = F;
        b.starTeff = F > 0 ? wT / F : 0;
        if (b.kind === 'remnant' || F < 1e-4) continue;
        const Teq = 288 * Math.pow(F, 0.25);
        const v2 = (2 * K.G * b.m) / b.r;
        let lost = 0, lightBefore = b.comp[1] + b.comp[2], lightLost = 0;
        for (let z = 1; z <= NE; z++) {
          if (!b.comp[z]) continue;
          const rate = ESCAPE_K * F * Math.exp(-(v2 * ELEMENTS[z].mass) / (Teq * ESCAPE_E));
          if (rate < 1e-9) continue;
          const d = b.comp[z] * Math.min(0.5, rate * dt);
          b.comp[z] -= d; lost += d;
          if (z <= 2) lightLost += d;
        }
        // fraction of its light gas the body is losing per unit time (surfaces follow this)
        const strip = lightBefore > 1e-9 ? lightLost / lightBefore / dt : 0;
        b.strip = (b.strip || 0) * 0.9 + strip * 0.1;
        if (lost > 0) {
          b.m -= lost;
          b.updateRadius();
          if (b.m < 0.02) b.dead = true;
        }
        b.heat *= Math.exp(-dt / 4000);
      }
    }

    step(n = 1) {
      for (let s = 0; s < n; s++) {
        const dt = DT;
        const B = this.bodies;
        for (const b of B) { b.vx += b.ax * dt * 0.5; b.vy += b.ay * dt * 0.5; b.x += b.vx * dt; b.y += b.vy * dt; }
        this.gravity();
        for (const b of this.bodies) { b.vx += b.ax * dt * 0.5; b.vy += b.ay * dt * 0.5; }
        this.collide();
        if (this.steps % 4 === 0) { this.stellar(dt * 4); this.irradiate(dt * 4); this.bodies = this.bodies.filter((b) => !b.dead); }
        // spin decays toward the orbit under tides from nearby stars (slowly)
        this.t += dt; this.steps++;
      }
    }

    // gravitational acceleration at a point from the heavier bodies (for ships)
    accelAt(x, y, minM = 0.5) {
      let ax = 0, ay = 0;
      for (const b of this.bodies) {
        if (b.m < minM) continue;
        const dx = b.x - x, dy = b.y - y;
        const r2 = dx * dx + dy * dy + b.r * b.r * 0.25;
        const f = (K.G * b.m) / (r2 * Math.sqrt(r2));
        ax += dx * f; ay += dy * f;
      }
      return [ax, ay];
    }
  }

  A.Cosmos = Cosmos;
  A.Body = Body;
  A.cosmosConst = { DT, PLANET_M, BULK };
})();
