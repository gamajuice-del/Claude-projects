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

  // opts: { N, seed, half, clouds?, spread? }
  A.genesis = function (opts) {
    const { N, seed, half } = opts;
    const L = A.laws, K = L.K;
    const r = new RNG(seed ^ 0x5eed);
    const buf = new ArrayBuffer(N * 32);
    const f = new Float32Array(buf), u = new Uint32Array(buf);
    const nClouds = opts.clouds || 3 + r.int(4);
    const spread = opts.spread || half * 0.62;
    const centers = [];
    for (let c = 0; c < nClouds; c++) {
      let x = 0, y = 0;
      for (let t = 0; t < 400; t++) {
        const a = r.float() * 6.283, d = nClouds === 1 ? 0 : Math.sqrt(r.float()) * spread;
        x = Math.cos(a) * d; y = Math.sin(a) * d;
        if (centers.every((p) => Math.hypot(p.x - x, p.y - y) > spread * 0.75)) break;
      }
      centers.push({ x, y, w: 0.4 + Math.pow(r.float(), 1.5) * 2 });
    }
    const wsum = centers.reduce((s, c) => s + c.w, 0);
    // a grid of placed particles so no two cores start overlapping
    const CS = 2, grid = new Map();
    const key = (x, y) => (Math.floor(x / CS) + 4096) * 8192 + (Math.floor(y / CS) + 4096);
    const clear = (x, y) => {
      const cx = Math.floor(x / CS), cy = Math.floor(y / CS);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const l = grid.get((cx + dx + 4096) * 8192 + (cy + dy + 4096));
        if (l) for (let k = 0; k < l.length; k += 2) { const ex = l[k] - x, ey = l[k + 1] - y; if (ex * ex + ey * ey < 1.6) return false; }
      }
      return true;
    };
    const place = (x, y) => { const k = key(x, y); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(x, y); };
    let n = 0;
    for (const c of centers) {
      const count = Math.round((N * c.w) / wsum);
      const R = 170 * Math.sqrt(count / 20000) * r.range(0.85, 1.2);
      const spin = r.range(0.88, 1.04) * (r.float() < 0.5 ? -1 : 1);
      const turb = r.range(0.04, 0.16);
      const metals = r.range(0.02, 0.09);
      const mix = [0, 0, 0, r.float(), r.float(), r.float() * 0.7, r.float(), r.float() * 0.8, r.float() * 0.15];
      const msum = mix.reduce((a, b) => a + b, 0);
      const lump = r.range(0, 0.3);
      const subs = [0, 1, 2].map(() => ({ a: r.float() * 6.283, d: R * r.range(0.2, 0.7) }));
      const pts = [];
      for (let k = 0; k < count && n + pts.length < N; k++) {
        let x, y, ok = false;
        for (let t = 0; t < 30 && !ok; t++) {
          if (r.float() < lump) { const s = subs[r.int(3)]; x = Math.cos(s.a) * s.d + r.gauss() * R * 0.09; y = Math.sin(s.a) * s.d + r.gauss() * R * 0.09; }
          else { const d = R * Math.min(2, -Math.log(1 - r.float() * 0.985) * 0.45); const a = r.float() * 6.283; x = Math.cos(a) * d; y = Math.sin(a) * d; }
          ok = clear(c.x + x, c.y + y);
        }
        if (!ok) continue;
        place(c.x + x, c.y + y);
        // composition: mostly the lightest two types, a trace of the rest
        const q = r.float();
        let t;
        if (q < metals) { let v = r.float() * msum, z = 3; while (z < 8 && v > mix[z]) { v -= mix[z]; z++; } t = z; }
        else t = r.float() < 0.74 ? 1 : 2;
        pts.push({ x, y, d: Math.hypot(x, y), t });
      }
      pts.sort((a, b) => a.d - b.d);
      let menc = 0;
      for (const p of pts) {
        const m = L.TYPES[p.t].mass;
        menc += m;
        const v = Math.sqrt((K.G * menc) / Math.max(p.d, 25)) * Math.abs(spin);
        const tx = -p.y / Math.max(p.d, 1e-3), ty = p.x / Math.max(p.d, 1e-3), dir = Math.sign(spin);
        const o = n * 8;
        f[o] = c.x + p.x; f[o + 1] = c.y + p.y;
        f[o + 2] = tx * v * dir + r.gauss() * v * turb;
        f[o + 3] = ty * v * dir + r.gauss() * v * turb;
        u[o + 4] = p.t | (n << 8); f[o + 5] = 0; f[o + 6] = 0; f[o + 7] = 0;
        n++;
      }
    }
    // remaining slots stay empty (type 0), far outside. The kind word is type | (permanent id << 8).
    for (let k = n; k < N; k++) { const o = k * 8; f[o] = 1e9; f[o + 1] = 1e9; u[o + 4] = k << 8; }
    return { parts: buf, count: n, clouds: centers.length };
  };
})();
