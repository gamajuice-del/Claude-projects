// AXIOM core: namespace, deterministic randomness, small utilities.
// Nothing in here describes the world. It is plumbing.
(function () {
  const A = (globalThis.AXIOM = globalThis.AXIOM || {});

  // xorshift128+ style generator on 32-bit lanes; deterministic per seed.
  class RNG {
    constructor(seed) {
      let s = (seed >>> 0) || 0x9e3779b9;
      this.a = s ^ 0xdeadbeef;
      this.b = Math.imul(s, 0x85ebca6b) >>> 0 || 1;
      this.c = Math.imul(s ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0 || 2;
      this.d = (s * 1664525 + 1013904223) >>> 0 || 3;
      for (let i = 0; i < 12; i++) this.u32();
    }
    u32() {
      let t = this.b << 9, r = this.a * 5;
      r = ((r << 7) | (r >>> 25)) * 9;
      this.c ^= this.a; this.d ^= this.b; this.b ^= this.c; this.a ^= this.d; this.c ^= t;
      this.d = (this.d << 11) | (this.d >>> 21);
      return r >>> 0;
    }
    float() { return this.u32() / 4294967296; }
    range(a, b) { return a + (b - a) * this.float(); }
    int(n) { return (this.float() * n) | 0; }
    gauss() {
      let u = 0, v = 0;
      while (u === 0) u = this.float();
      v = this.float();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307179586 * v);
    }
  }
  A.RNG = RNG;

  A.hash32 = function (...xs) {
    let h = 0x811c9dc5;
    for (const x of xs) {
      const s = String(x);
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
      h ^= 0x2f; h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
    return h >>> 0;
  };

  A.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  A.lerp = (a, b, t) => a + (b - a) * t;

  // Names are labels the observer gives to things; they carry no physics.
  const SYL_A = ['ka', 've', 'lo', 'tu', 'ris', 'an', 'me', 'qo', 'sa', 'dri', 'el', 'nu', 'zor', 'pha', 'ith', 'ul', 'ce', 'mor', 'ty', 'vas', 'or', 'ne', 'xi', 'bel'];
  const SYL_B = ['n', 'th', 'r', 's', 'x', 'l', 'm', 'k', ''];
  A.makeName = function (h) {
    const r = new RNG(h);
    const n = 2 + r.int(2);
    let s = '';
    for (let i = 0; i < n; i++) s += SYL_A[r.int(SYL_A.length)];
    s += SYL_B[r.int(SYL_B.length)];
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
})();
