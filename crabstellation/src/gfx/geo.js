// A little sculpting kit. Everything you see is modelled here in code: no downloaded assets.
import * as THREE from 'three';
import { noise2, rng, lerp, smooth, clamp } from '../core/math.js';
const V = THREE.Vector3, _v = new V(), _n = new V(), _c = new THREE.Color(), _nm = new THREE.Matrix3();
export const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V(sx, sy, sz));

/** Accumulates coloured parts into one geometry. aux = (sway | ao, phase/moss/ao, glow, gloss). */
export class Sculpt {
  constructor() { this.p = []; this.n = []; this.c = []; this.a = []; this.i = []; }
  get count() { return this.p.length / 3; }
  /** raw: {p,n,i}, col: hex | (x,y,z,nx,ny,nz)=>Color, aux: [4] | fn */
  put(raw, m, col = 0xffffff, aux = [0, 0, 0, 0]) {
    const base = this.count, cf = typeof col === 'function' ? col : null, af = typeof aux === 'function' ? aux : null; if (!cf) _c.set(col); if (m) _nm.getNormalMatrix(m); const flip = m && m.determinant() < 0;
    for (let k = 0; k < raw.p.length; k += 3) {
      const x = raw.p[k], y = raw.p[k + 1], z = raw.p[k + 2]; if (cf) _c.copy(cf(x, y, z, raw.n[k], raw.n[k + 1], raw.n[k + 2])); const a = af ? af(x, y, z) : aux;
      _v.set(x, y, z); _n.set(raw.n[k], raw.n[k + 1], raw.n[k + 2]); if (m) { _v.applyMatrix4(m); _n.applyMatrix3(_nm).normalize(); } this.p.push(_v.x, _v.y, _v.z); this.n.push(_n.x, _n.y, _n.z); this.c.push(_c.r, _c.g, _c.b); this.a.push(a[0], a[1], a[2], a[3]);
    }
    for (let k = 0; k < raw.i.length; k += 3) flip ? this.i.push(base + raw.i[k], base + raw.i[k + 2], base + raw.i[k + 1]) : this.i.push(base + raw.i[k], base + raw.i[k + 1], base + raw.i[k + 2]); return this;
  }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aux', new THREE.Float32BufferAttribute(this.a, 4)); g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); g.computeBoundingSphere(); return g; }
}
export function smoothNormals(r) {
  const n = new Float32Array(r.p.length), P = r.p; for (let k = 0; k < r.i.length; k += 3) { const [a, b, c] = [r.i[k] * 3, r.i[k + 1] * 3, r.i[k + 2] * 3]; const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { n[q] += x; n[q + 1] += y; n[q + 2] += z; } }
  for (let k = 0; k < n.length; k += 3) { const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1; n[k] /= l; n[k + 1] /= l; n[k + 2] /= l; } r.n = Array.from(n); return r;
}
export function flat(r) { const o = { p: [], n: [], i: [] }; for (let k = 0; k < r.i.length; k++) { const a = r.i[k] * 3; o.p.push(r.p[a], r.p[a + 1], r.p[a + 2]); o.i.push(k); } return smoothNormals(o); }
/** Surface of revolution. prof = [[radius,y],...] bottom to top. sharp keeps hard edges between bands. */
export function lathe(prof, seg = 16, { sharp = true, wob = null, arc = Math.PI * 2 } = {}) {
  const r = { p: [], n: [], i: [] }, bands = prof.length - 1, closed = arc > 6.28; const ring = (R0, y, nx, ny) => { for (let s = 0; s <= seg; s++) { const a = (s / seg) * arc, w = wob ? wob(a, y) : 1, c = Math.cos(a), d = Math.sin(a); r.p.push(c * R0 * w, y, d * R0 * w); r.n.push(c * nx, ny, d * nx); } };
  const nrm = (b) => { const dx = prof[b + 1][0] - prof[b][0], dy = prof[b + 1][1] - prof[b][1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
  for (let b = 0; b < bands; b++) { let n0 = nrm(b), n1 = n0; if (!sharp) { if (b > 0) { const q = nrm(b - 1); n0 = [(n0[0] + q[0]) / 2, (n0[1] + q[1]) / 2]; } if (b < bands - 1) { const q = nrm(b + 1); n1 = [(n1[0] + q[0]) / 2, (n1[1] + q[1]) / 2]; } } const o = r.p.length / 3; ring(prof[b][0], prof[b][1], n0[0], n0[1]); ring(prof[b + 1][0], prof[b + 1][1], n1[0], n1[1]); for (let s = 0; s < seg; s++) { const a = o + s, c = a + seg + 1; r.i.push(a, c, a + 1, a + 1, c, c + 1); } }
  for (let k = 0; k < r.n.length; k += 3) { const l = Math.hypot(r.n[k], r.n[k + 1], r.n[k + 2]) || 1; r.n[k] /= l; r.n[k + 1] /= l; r.n[k + 2] /= l; } void closed; return r;
}
/** Box with softened edges: b = bevel size, d = extra subdivisions for later displacement */
export function rbox(w, h, d, b = 0.06, sub = 0) {
  const r = { p: [], n: [], i: [] }, H = [w / 2, h / 2, d / 2], g = [-1, 1]; b = Math.min(b, ...H.map((x) => x * 0.9)); const line = (hh) => { const inner = []; const m = sub + 1; for (let i = 0; i <= m; i++) inner.push(-(hh - b) + (2 * (hh - b) * i) / m); return [-hh, ...inner, hh]; };
  const L = H.map(line); void g;
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) { const u = (ax + 1) % 3, v = (ax + 2) % 3, o = r.p.length / 3, U = L[u], W = L[v]; for (const vv of W) for (const uu of U) { const q = [0, 0, 0]; q[ax] = s * H[ax]; q[u] = uu; q[v] = vv; const c = q.map((x, i) => clamp(x, -(H[i] - b), H[i] - b)); let n = q.map((x, i) => x - c[i]); const l = Math.hypot(...n) || 1; n = n.map((x) => x / l); r.p.push(c[0] + n[0] * b, c[1] + n[1] * b, c[2] + n[2] * b); r.n.push(...n); } const nu = U.length; for (let y = 0; y < W.length - 1; y++) for (let x = 0; x < nu - 1; x++) { const a = o + y * nu + x; s > 0 ? r.i.push(a, a + 1, a + nu, a + 1, a + nu + 1, a + nu) : r.i.push(a, a + nu, a + 1, a + 1, a + nu, a + nu + 1); } } return r;
}
const icoCache = {};
export function ico(det = 2) {
  if (icoCache[det]) { const c = icoCache[det]; return { p: c.p.slice(), n: c.n.slice(), i: c.i.slice() }; } const t = (1 + Math.sqrt(5)) / 2; let P = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }), F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let k = 0; k < det; k++) { const mid = new Map(), G = []; const mp = (a, b) => { const key = a < b ? a + '_' + b : b + '_' + a; if (!mid.has(key)) { const v = [0, 1, 2].map((i) => P[a][i] + P[b][i]), l = Math.hypot(...v); P.push(v.map((x) => x / l)); mid.set(key, P.length - 1); } return mid.get(key); }; for (const [a, b, c] of F) { const x = mp(a, b), y = mp(b, c), z = mp(c, a); G.push([a, x, z], [b, y, x], [c, z, y], [x, y, z]); } F = G; }
  icoCache[det] = { p: P.flat(), n: P.flat(), i: F.flat() }; return ico(det);
}
export function displace(r, f) { for (let k = 0; k < r.p.length; k += 3) { const q = f(r.p[k], r.p[k + 1], r.p[k + 2]); r.p[k] = q[0]; r.p[k + 1] = q[1]; r.p[k + 2] = q[2]; } return smoothNormals(r); }
export const noise3 = (x, y, z) => (noise2(x + z * 0.7, y - z * 0.4) + noise2(y + 31.4, z + x * 0.6) + noise2(z - 11.7, x + y * 0.5)) / 1.6;
/** Chiselled boulder: a sphere sliced by random planes, then roughened. */
export function boulder(seed = 1, det = 3, cuts = 11, rough = 0.06) {
  const r = rng(seed), pl = []; for (let i = 0; i < cuts; i++) { const a = r() * 6.28, y = r() * 1.7 - 0.7, s = Math.sqrt(Math.max(0, 1 - y * y)); pl.push([Math.cos(a) * s, y, Math.sin(a) * s, 0.55 + r() * 0.32]); }
  return displace(ico(det), (x, y, z) => { for (const [a, b, c, d] of pl) { const k = x * a + y * b + z * c - d; if (k > 0) { x -= a * k * 0.94; y -= b * k * 0.94; z -= c * k * 0.94; } } const n = 1 + noise3(x * 3 + seed, y * 3, z * 3) * rough; return [x * n, y * n, z * n]; });
}
/** Tube with varying elliptical section along points [{p:V3, rx, ry, roll?}], capped. */
export function loft(pts, seg = 12, { up = new V(0, 1, 0), shape = null, cap = true } = {}) {
  const r = { p: [], n: [], i: [] }, n = pts.length, T = new V(), S = new V(), Upv = new V(); for (let k = 0; k < n; k++) { const a = pts[Math.max(0, k - 1)].p, b = pts[Math.min(n - 1, k + 1)].p; T.subVectors(b, a).normalize(); S.crossVectors(T, up).normalize(); if (S.lengthSq() < 0.01) S.set(1, 0, 0); Upv.crossVectors(S, T).normalize(); const q = pts[k], ro = q.roll ?? 0; for (let s = 0; s < seg; s++) { const t = (s / seg) * Math.PI * 2 + ro, w = shape ? shape(s / seg, k / (n - 1)) : 1, c = Math.cos(t) * q.rx * w, d = Math.sin(t) * q.ry * w; r.p.push(q.p.x + S.x * c + Upv.x * d, q.p.y + S.y * c + Upv.y * d, q.p.z + S.z * c + Upv.z * d); } }
  for (let k = 0; k < n - 1; k++) for (let s = 0; s < seg; s++) { const a = k * seg + s, b = k * seg + ((s + 1) % seg), c = a + seg, d = b + seg; r.i.push(a, c, b, b, c, d); }
  if (cap) for (const [k, sg] of [[0, 1], [n - 1, -1]]) { const o = r.p.length / 3; r.p.push(pts[k].p.x, pts[k].p.y, pts[k].p.z); for (let s = 0; s < seg; s++) { const a = k * seg + s, b = k * seg + ((s + 1) % seg); sg > 0 ? r.i.push(o, a, b) : r.i.push(o, b, a); } } return smoothNormals(r);
}
export const grad = (stops) => { const cs = stops.map(([t, h]) => [t, new THREE.Color(h)]), o = new THREE.Color(); return (t) => { let k = 0; while (k < cs.length - 2 && t > cs[k + 1][0]) k++; const [a, ca] = cs[k], [b, cb] = cs[k + 1]; return o.copy(ca).lerp(cb, clamp((t - a) / (b - a))); }; };
export const tintNoise = (h, amt = 0.12, s = 3) => { const b = new THREE.Color(h), o = new THREE.Color(); return (x, y, z) => o.copy(b).multiplyScalar(1 + noise3(x * s, y * s, z * s) * amt * 2); };
export { lerp, smooth, V };
