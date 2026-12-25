// Small maths + formatting helpers shared by every module. No dependencies.
export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => clamp((x - a) / (b - a));
export const smooth = (a, b, x) => { const t = invLerp(a, b, x); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export const ease = {
  outBack: (t, s = 1.9) => { const u = t - 1; return 1 + (s + 1) * u * u * u + s * u * u; },
  outElastic: (t) => t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -9 * t) * Math.sin((t * 8 - 0.75) * (TAU / 3)) + 1,
  inOut: (t) => t * t * (3 - 2 * t),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inCubic: (t) => t * t * t,
};

export function rng(seed = 1) {
  let a = seed >>> 0;
  const f = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.pick = (arr) => arr[(f() * arr.length) | 0];
  f.int = (n) => (f() * n) | 0;
  return f;
}
export const R = (lo = 0, hi = 1) => lo + (hi - lo) * Math.random();
export const pick = (a) => a[(Math.random() * a.length) | 0];
export const weighted = (list, w) => { let s = 0; for (const x of list) s += w(x); let r = Math.random() * s; for (const x of list) if ((r -= w(x)) <= 0) return x; return list[list.length - 1]; };

// Gradient noise, repeatable, optional integer period so textures tile.
const P = (() => { const r = rng(7), p = new Uint8Array(512), a = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = r.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } for (let i = 0; i < 512; i++) p[i] = a[i & 255]; return p; })();
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h, x, y) => { switch (h & 7) { case 0: return x + y; case 1: return x - y; case 2: return -x + y; case 3: return -x - y; case 4: return x; case 5: return -x; case 6: return y; default: return -y; } };
export function noise2(x, y, per = 0) {
  let X = Math.floor(x), Y = Math.floor(y); const fx = x - X, fy = y - Y;
  let X1 = X + 1, Y1 = Y + 1;
  if (per) { X = ((X % per) + per) % per; X1 = ((X1 % per) + per) % per; Y = ((Y % per) + per) % per; Y1 = ((Y1 % per) + per) % per; }
  const h = (a, b) => P[(P[a & 255] + b) & 255]; const u = fade(fx), v = fade(fy);
  return lerp(lerp(grad(h(X, Y), fx, fy), grad(h(X1, Y), fx - 1, fy), u), lerp(grad(h(X, Y1), fx, fy - 1), grad(h(X1, Y1), fx - 1, fy - 1), u), v);
}
export function fbm2(x, y, oct = 4, per = 0) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * noise2(x * f, y * f, per ? per * f : 0); a *= 0.5; f *= 2; } return s; }
export const ridge2 = (x, y, oct = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * (1 - Math.abs(noise2(x * f, y * f)) * 1.8); a *= 0.5; f *= 2.05; } return s; };

const SUF = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
export function fmt(n) {
  if (!isFinite(n)) return '∞';
  if (n < 0) return '-' + fmt(-n);
  if (n < 10) return n % 1 ? n.toFixed(1) : String(n);
  if (n < 1000) return String(Math.floor(n));
  const e = Math.floor(Math.log10(n) / 3 + 1e-9);
  const m = n / Math.pow(1000, e);
  const s = m >= 100 ? m.toFixed(0) : m >= 10 ? m.toFixed(1) : m.toFixed(2);
  if (e < SUF.length) return s + SUF[e];
  const k = e - SUF.length;
  return s + String.fromCharCode(97 + ((k / 26) | 0) % 26) + String.fromCharCode(97 + (k % 26));
}
export const AU = 1.496e11, LY = 9.461e15;
export function fmtDist(m) {
  const d = (x) => (x >= 1000 ? fmt(x) : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
  if (m < 1) return (m * 100).toFixed(m < 0.1 ? 1 : 0) + ' cm';
  if (m < 1000) return d(m) + ' m';
  if (m < 1e9) return (m < 1e6 ? d(m / 1000) : Math.round(m / 1000).toLocaleString('en-US')) + ' km';
  if (m < 0.1 * AU) return fmt(m / 1000) + ' km';
  if (m < 0.1 * LY) return d(m / AU) + ' AU';
  return d(m / LY) + ' ly';
}
export const fmtTime = (s) => s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m ${Math.floor(s % 60)}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
