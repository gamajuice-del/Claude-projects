// AXIOM initial conditions: a few uneven, slowly turning clouds of particles.
// This is the starting state, not a law. Nothing is placed but gas.
(function () {
  const A = (globalThis.AXIOM = globalThis.AXIOM || {});

  class RNG {
    constructor(seed) { this.s = (seed >>> 0) || 0x9e3779b9; for (let i = 0; i < 8; i++) this.u32(); }
    u32() { let s = this.s; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this.s = s; return s; }
    float() { return this.u32() / 4294967296; }
    range(a, b) { return a + (b - a) * this.float(); }
    int(n) { return (this.float() * n) | 0; }
    gauss() { let u = 0; while (u === 0) u = this.float(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * this.float()); }
  }
  A.RNG = RNG;
  A.hash32 = function (...xs) {
    let h = 0x811c9dc5;
    for (const x of xs) { const s = String(x); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } h ^= 0x2f; h = Math.imul(h, 0x01000193); }
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return h >>> 0;
  };

  // opts: { N, seed, half, clouds?, spread?, size? }
  // Particle record (12 words): pos.xyz kind | vel.xyz glow | heat lum - -
  A.genesis = function (opts) {
    const { N, seed, half } = opts;
    const L = A.laws, K = L.K, PW = 12;
    const r = new RNG(seed ^ 0x5eed);
    const buf = new ArrayBuffer(N * PW * 4);
    const f = new Float32Array(buf), u = new Uint32Array(buf);
    const nClouds = opts.clouds || 3 + r.int(4);
    const spread = opts.spread || half * 0.45;
    const R0 = opts.size || 120;   // radius of a 20,000-particle cloud
    const unit = () => { const z = r.range(-1, 1), a = r.float() * 6.283185307, s = Math.sqrt(1 - z * z); return [s * Math.cos(a), s * Math.sin(a), z]; };
    const centers = [];
    for (let c = 0; c < nClouds; c++) {
      let x = 0, y = 0, z = 0;
      for (let t = 0; t < 400; t++) {
        const d = nClouds === 1 ? 0 : Math.cbrt(r.float()) * spread, [ux, uy, uz] = unit();
        x = ux * d; y = uy * d; z = uz * d;
        if (centers.every((p) => Math.hypot(p.x - x, p.y - y, p.z - z) > spread * 0.75)) break;
      }
      centers.push({ x, y, z, w: 0.4 + Math.pow(r.float(), 1.5) * 2 });
    }
    const wsum = centers.reduce((s, c) => s + c.w, 0);
    // a grid of placed particles so no two cores start overlapping
    const CS = 2, grid = new Map();
    const key = (cx, cy, cz) => ((cx + 1024) * 2048 + (cy + 1024)) * 2048 + (cz + 1024);
    const clear = (x, y, z) => {
      const cx = Math.floor(x / CS), cy = Math.floor(y / CS), cz = Math.floor(z / CS);
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const l = grid.get(key(cx + dx, cy + dy, cz + dz));
        if (l) for (let k = 0; k < l.length; k += 3) { const ex = l[k] - x, ey = l[k + 1] - y, ez = l[k + 2] - z; if (ex * ex + ey * ey + ez * ez < 1.6) return false; }
      }
      return true;
    };
    const place = (x, y, z) => { const k = key(Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS)); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(x, y, z); };
    let n = 0;
    for (const c of centers) {
      const count = Math.round((N * c.w) / wsum);
      const R = R0 * Math.cbrt(count / 20000) * r.range(0.85, 1.2);
      const spin = r.range(0.88, 1.04);
      const axis = unit();
      const turb = r.range(0.04, 0.16);
      const metals = r.range(0.02, 0.09);
      const mix = [0, 0, 0, r.float(), r.float(), r.float() * 0.7, r.float(), r.float() * 0.8, r.float() * 0.15];
      const msum = mix.reduce((a, b) => a + b, 0);
      const lump = r.range(0, 0.3);
      const subs = [0, 1, 2].map(() => { const d = R * r.range(0.2, 0.7), [ux, uy, uz] = unit(); return [ux * d, uy * d, uz * d]; });
      const pts = [];
      for (let k = 0; k < count && n + pts.length < N; k++) {
        let x, y, z, ok = false;
        for (let t = 0; t < 30 && !ok; t++) {
          if (r.float() < lump) { const s = subs[r.int(3)]; x = s[0] + r.gauss() * R * 0.09; y = s[1] + r.gauss() * R * 0.09; z = s[2] + r.gauss() * R * 0.09; }
          else { const d = R * Math.min(2, -Math.log(1 - r.float() * 0.985) * 0.45), [ux, uy, uz] = unit(); x = ux * d; y = uy * d; z = uz * d; }
          ok = clear(c.x + x, c.y + y, c.z + z);
        }
        if (!ok) continue;
        place(c.x + x, c.y + y, c.z + z);
        // composition: mostly the lightest two types, a trace of the rest
        const q = r.float();
        let t;
        if (q < metals) { let v = r.float() * msum, zz = 3; while (zz < 8 && v > mix[zz]) { v -= mix[zz]; zz++; } t = zz; }
        else t = r.float() < 0.74 ? 1 : 2;
        pts.push({ x, y, z, d: Math.hypot(x, y, z), t });
      }
      pts.sort((a, b) => a.d - b.d);
      const first = n;
      let menc = 0;
      for (const p of pts) {
        const m = L.TYPES[p.t].mass;
        menc += m;
        // turning about the cloud's axis: circular speed at this radius, scaled by the
        // distance from the axis, so the cloud is held up around its equator and not at its poles
        const vc = Math.sqrt((K.G * menc) / Math.max(p.d, 25)) * spin / Math.max(p.d, 1e-3);
        const tx = axis[1] * p.z - axis[2] * p.y, ty = axis[2] * p.x - axis[0] * p.z, tz = axis[0] * p.y - axis[1] * p.x;
        const vt = vc * Math.max(p.d, 1e-3);
        const o = n * PW;
        f[o] = c.x + p.x; f[o + 1] = c.y + p.y; f[o + 2] = c.z + p.z;
        u[o + 3] = p.t | (n << 8);
        f[o + 4] = tx * vc + r.gauss() * vt * turb;
        f[o + 5] = ty * vc + r.gauss() * vt * turb;
        f[o + 6] = tz * vc + r.gauss() * vt * turb;
        n++;
      }
      // the cloud as a whole starts at rest
      let px = 0, py = 0, pz = 0, pm = 0;
      for (let q = first; q < n; q++) { const m = L.TYPES[u[q * PW + 3] & 255].mass; px += f[q * PW + 4] * m; py += f[q * PW + 5] * m; pz += f[q * PW + 6] * m; pm += m; }
      for (let q = first; q < n; q++) { f[q * PW + 4] -= px / pm; f[q * PW + 5] -= py / pm; f[q * PW + 6] -= pz / pm; }
    }
    // remaining slots stay empty (type 0), far outside. The kind word is type | (permanent id << 8).
    for (let k = n; k < N; k++) { const o = k * PW; f[o] = 1e9; f[o + 1] = 1e9; f[o + 2] = 1e9; u[o + 3] = k << 8; }
    return { parts: buf, count: n, clouds: centers.length };
  };
})();
