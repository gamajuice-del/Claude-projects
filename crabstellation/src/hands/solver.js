// The hand system: turns noisy 2D landmark detections from one phone camera into
// two stable, predicted, world-anchored hands — including while they are out of view.
//
// Stages
//   1. fitPose      full 6-DoF fit of the metric hand skeleton to the image landmarks
//   2. associate    which detection is which hand (motion + handedness + body side)
//   3. Kalman3      per-hand position/velocity filter with depth-aware noise and outlier gating
//   4. predict      extrapolates to "now" to hide camera + inference latency
//   5. phantom      keeps a hand alive off-camera: momentum, then body-anchored memory,
//                   corrected by *negative evidence* (if it were there, we would see it)
//   6. GripFSM      grab/release with hysteresis, latched whenever the hand is unseen
//
// Everything is expressed in the "neck frame": origin at the player's head, axes fixed to
// the world. Turning your head therefore never drags your hands around.
import * as L from './linalg.js';
const { add, sub, mul, mad, dot, cross, len, dist, norm, mix, qmul, qrot, qconj, qslerp, qnorm, qangle } = L;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const STATE = { REST: 'rest', TRACKED: 'tracked', COAST: 'coast', PHANTOM: 'phantom' };

/* ------------------------------------------------------------------ 1. pose fit */
// img: 21 [x,y] on the z=1 image plane (y down). world: 21 [x,y,z] metres (y down, z away).
// Closed-form translation first, then Gauss-Newton over rotation+translation with robust weights.
export function fitPose(img, world, iters = 4) {
  const n = img.length; let sw = 0, mx = 0, my = 0, ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { const [x, y] = img[i], [X, Y, Z] = world[i]; sw++; mx += x; my += y; ma += x * Z - X; mb += y * Z - Y; }
  mx /= sw; my /= sw; ma /= sw; mb /= sw; let num = 0, den = 0;
  for (let i = 0; i < n; i++) { const [x, y] = img[i], [X, Y, Z] = world[i]; num += (x - mx) * (x * Z - X - ma) + (y - my) * (y * Z - Y - mb); den += (x - mx) ** 2 + (y - my) ** 2; }
  let tz = clamp(-num / (den || 1e-9), 0.08, 2.5); let T = [ma + tz * mx, mb + tz * my, tz], q = [0, 0, 0, 1], w = [0, 0, 0], rms = 0;
  // The model sees a crop centred on the hand, so its axes follow the viewing ray, not the optical axis.
  { const ray = norm([mx, my, 1]), ax = cross([0, 0, 1], ray), s = len(ax); if (s > 1e-6) q = L.qaxis(mul(ax, 1 / s), Math.asin(clamp(s, 0, 1)) * 0.5); }
  const q0 = q;
  for (let it = 0; it < iters; it++) {
    const A = new Float64Array(36), b = new Float64Array(6); rms = 0;
    for (let i = 0; i < n; i++) {
      const Rx = qrot(q, world[i]), X = Rx[0] + T[0], Y = Rx[1] + T[1], Z = Math.max(0.03, Rx[2] + T[2]), iz = 1 / Z, u = X * iz, v = Y * iz, rx = img[i][0] - u, ry = img[i][1] - v, e = Math.hypot(rx, ry); rms += e * e;
      const k = 0.02, wi = (e < k ? 1 : k / e) / (0.006 * 0.006);
      // d(u,v)/d(omega,T)
      const Jx = [-u * Rx[1], Rx[2] + u * Rx[0], -Rx[1], 1, 0, -u].map((a) => a * iz), Jy = [-Rx[2] - v * Rx[1], v * Rx[0], Rx[0], 0, 1, -v].map((a) => a * iz);
      for (let r = 0; r < 6; r++) { b[r] += wi * (Jx[r] * rx + Jy[r] * ry); for (let c = 0; c < 6; c++) A[r * 6 + c] += wi * (Jx[r] * Jx[c] + Jy[r] * Jy[c]); }
    }
    for (let r = 0; r < 3; r++) { A[r * 7] += 1 / (0.22 * 0.22); b[r] -= w[r] / (0.22 * 0.22); A[(r + 3) * 7] += 1e-3; }
    const d = L.solve(A, b, 6); w = [w[0] + d[0], w[1] + d[1], w[2] + d[2]];
    q = qnorm(qmul(L.qexp([d[0], d[1], d[2]]), q)); T = [T[0] + d[3], T[1] + d[4], clamp(T[2] + d[5], 0.06, 2.5)];
  }
  void q0; return { q, T, rms: Math.sqrt(rms / n) };
}

/* ------------------------------------------------------------------ 3. Kalman filter */
const sym = (m) => { const a = (m[1] + m[3]) / 2, b = (m[2] + m[6]) / 2, c = (m[5] + m[7]) / 2; return [m[0], a, b, a, m[4], c, b, c, m[8]]; };
// Constant-velocity filter over a full 3D position with anisotropic measurement noise.
export class Kalman3 {
  constructor() { this.reset([0, 0, 0]); }
  reset(p, v = [0, 0, 0], sp = 0.03, sv = 1.0) { this.p = [...p]; this.v = [...v]; this.A = L.m3I(sp * sp); this.B = L.m3I(0); this.C = L.m3I(sv * sv); this.boost = 1; }
  predict(dt) {
    if (dt <= 0) return; const q = 20 * this.boost; this.p = mad(this.p, this.v, dt);
    const Bt = L.m3T(this.B); // P = [[A,B],[B',C]]
    for (let i = 0; i < 9; i++) this.A[i] += dt * (this.B[i] + Bt[i]) + dt * dt * this.C[i];
    for (let i = 0; i < 9; i++) this.B[i] += dt * this.C[i];
    for (const i of [0, 4, 8]) { this.A[i] += q * dt ** 3 / 3; this.B[i] += q * dt * dt / 2; this.C[i] += q * dt; }
  }
  innovation(z, Rn) { const y = sub(z, this.p), Si = L.m3inv(L.m3add(this.A, Rn)); return { y, Si, d2: dot(y, L.m3v(Si, y)) }; }
  update(z, Rn, inn = this.innovation(z, Rn)) {
    const Kp = L.m3mul(this.A, inn.Si), Bt = L.m3T(this.B), Kv = L.m3mul(Bt, inn.Si);
    this.p = add(this.p, L.m3v(Kp, inn.y)); this.v = add(this.v, L.m3v(Kv, inn.y));
    const A = this.A, B = this.B; this.C = L.m3sub(this.C, L.m3mul(Kv, B)); this.B = L.m3sub(B, L.m3mul(Kp, B)); this.A = L.m3sub(A, L.m3mul(Kp, A));
    this.A = sym(this.A); this.C = sym(this.C); // rounding must not break symmetry or the filter slowly diverges
    // Manoeuvre detection: surprise means the hand accelerated, so trust measurements more for a moment.
    const s = clamp(inn.d2 / 3, 0, 14); this.boost = clamp(s > 1.2 ? Math.max(this.boost * 0.6 + 0.4 * s, 0.5) : this.boost * 0.82 + 0.18 * s, 0.01, 10);
  }
}
export class OneEuro {
  constructor(min = 1.2, beta = 0.02, dc = 1) { Object.assign(this, { min, beta, dc }); this.x = null; this.dx = 0; }
  static a(fc, dt) { const r = 2 * Math.PI * fc * dt; return r / (r + 1); }
  next(x, dt) { if (this.x === null || !(dt > 0)) { this.x = x; return x; } const d = (x - this.x) / dt; this.dx += (d - this.dx) * OneEuro.a(this.dc, dt); this.x += (x - this.x) * OneEuro.a(this.min + this.beta * Math.abs(this.dx), dt); return this.x; }
  reset(x = null) { this.x = x; this.dx = 0; }
}

/* ------------------------------------------------------------------ finger metrics */
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const bend = (a, b, c) => Math.acos(clamp(dot(norm(sub(b, a)), norm(sub(c, b))), -1, 1));
export function handMetrics(w) {
  const palm = dist(w[0], w[9]) || 0.09;
  const curls = FINGERS.map((f, i) => { const s = bend(w[0], w[f[0]], w[f[1]]) * (i ? 0.7 : 0.4) + bend(w[f[0]], w[f[1]], w[f[2]]) + bend(w[f[1]], w[f[2]], w[f[3]]); return clamp((s - 0.35) / (i ? 2.7 : 1.3), 0, 1); });
  const dI = dist(w[4], w[8]) / palm, dM = dist(w[4], w[12]) / palm; const pinch = clamp(1 - (Math.min(dI, dM + 0.08) - 0.22) / 0.62, 0, 1);
  const fist = clamp(((curls[2] + curls[3] + curls[4]) / 3 * 0.72 + curls[1] * 0.28 - 0.2) / 0.55, 0, 1);
  const open = clamp((dI - 0.2) / 1.0, 0, 1) * (1 - fist * 0.85);
  return { palm, curls, pinch, fist, open, grip: Math.max(pinch, fist), point: clamp((1 - curls[1] * 1.6) * fist * 1.2 * (curls[2] > 0.4 ? 1 : 0), 0, 1), spread: clamp(1 - (curls[1] + curls[2] + curls[3] + curls[4]) / 2, 0, 1) };
}
// Palm frame: -Z along the fingers, +Y out of the back of the hand, +X to the wearer's right with palm down.
export function palmQuat(w, right) {
  const f = norm(sub(mix(w[5], w[17], 0.45), w[0])); let X = right ? sub(w[17], w[5]) : sub(w[5], w[17]);
  const Z = mul(f, -1); X = norm(sub(X, mul(Z, dot(X, Z)))); return L.qnorm(L.qbasis(X, cross(Z, X), Z));
}

/* ------------------------------------------------------------------ 6. grab state machine */
export class GripFSM {
  constructor() { this.closed = false; this.t = 0; this.pend = 0; this.f = new OneEuro(3.5, 0.25); this.val = 0; this.just = null; }
  // raw 0..1 closedness; `sure` = how much we trust this frame (0..1)
  feed(raw, dt, sure = 1) {
    const prev = this.val; this.val = this.f.next(raw, dt); const rate = (this.val - prev) / Math.max(dt, 1e-3); this.t += dt;
    // Anticipate: a hand that is clearly closing/opening fast triggers earlier than a slow drift.
    const v = this.val + clamp(rate * 0.035, -0.22, 0.22), want = this.closed ? v > 0.4 : v > 0.66;
    if (want !== this.closed) { this.pend += dt * (0.4 + 0.6 * sure); const need = this.closed ? (rate < -4 ? 0.012 : 0.05) : 0.018; if (this.pend >= need && this.t > 0.07) { this.closed = want; this.just = want ? 'grab' : 'release'; this.t = 0; this.pend = 0; } } else this.pend = Math.max(0, this.pend - dt * 2);
  }
  take() { const j = this.just; this.just = null; return j; }
}

/* ------------------------------------------------------------------ one hand */
const REST = [[-0.2, -0.32, -0.34], [0.2, -0.32, -0.34]]; // relaxed, slightly in front of the belly
class Hand {
  constructor(side) {
    this.side = side; this.right = side === 1; this.kf = new Kalman3(); this.state = STATE.REST; this.grip = new GripFSM();
    this.pos = [...REST[side]]; this.vel = [0, 0, 0]; this.quat = [0, 0, 0, 1]; this.tq = [0, 0, 0, 1]; this.err = [0, 0, 0]; this.conf = 0; this.tKF = 0; this.tSeen = -1e9; this.seen = 0; this.miss = 0; this.w = null;
    this.m = { curls: [0.2, 0.2, 0.2, 0.2, 0.2], open: 0.55, pinch: 0, fist: 0, grip: 0, point: 0, spread: 0.5, palm: 0.09 };
    this.fc = [...Array(5)].map(() => new OneEuro(2.2, 0.12)); this.fo = new OneEuro(3, 0.2); this.trail = []; this.exit = [side ? 1 : -1, -0.6]; this.anchor = null; this.label = 0; this.rejects = 0; this.events = [];
  }
  predictAt(t) { const tau = clamp(t - this.tKF, 0, 0.16), k = 5; return mad(this.kf.p, this.kf.v, (1 - Math.exp(-k * tau)) / k); }
}

/* ------------------------------------------------------------------ the system */
export class HandSystem {
  constructor(o = {}) {
    this.hands = [new Hand(0), new Hand(1)]; this.fovY = o.fovY ?? 50; this.aspect = o.aspect ?? 4 / 3; this.mirror = !!o.mirror; this.camOffset = o.camOffset ?? [0, 0, 0]; this.camPitch = 0; this.handScale = o.handScale ?? 1; this.lag = o.lag ?? 0.016;
    this.head = []; this.q = [0, 0, 0, 1]; this.bodyYaw = 0; this.now = 0; this.lastFrame = -1e9; this.interval = 0.05; this.selfie = !!o.selfie; this.stats = { fps: 0, latency: 0, frames: 0, rejected: 0, swapsPrevented: 0 };
  }
  get tanV() { return Math.tan((this.fovY * Math.PI) / 360); }
  setHead(q, t) { this.q = [...q]; this.now = t; this.head.push({ q: [...q], t }); while (this.head.length > 2 && this.head[0].t < t - 0.6) this.head.shift(); }
  // The head pose at the instant the camera frame was exposed, not when the result arrived.
  headAt(t) { const h = this.head; if (!h.length) return this.q; if (t <= h[0].t) return h[0].q; for (let i = h.length - 1; i > 0; i--) if (h[i - 1].t <= t) { const a = h[i - 1], b = h[i]; return t >= b.t ? b.q : qslerp(a.q, b.q, (t - a.t) / Math.max(1e-6, b.t - a.t)); } return h[h.length - 1].q; }
  camToNeck(p, q) { return qrot(q, add(p, this.camOffset)); }
  project(p, q = this.q) { const c = sub(qrot(qconj(q), p), this.camOffset); if (c[2] > -0.04) return null; const t = this.tanV; return [(c[0] / -c[2]) / (t * this.aspect), (c[1] / -c[2]) / t, -c[2]]; } // -1..1 inside the frame

  /** result.hands: [{lm:[[u,v]..21], world:[[x,y,z]..21], label:'Left'|'Right', score}], t = exposure time (s) */
  ingest(result, t, now = this.now) {
    const dtF = t - this.lastFrame; this.lastFrame = t; if (dtF > 0 && dtF < 1) this.interval += (dtF - this.interval) * 0.1; this.stats.frames++; this.stats.fps = 1 / Math.max(0.01, this.interval); this.stats.latency += (Math.max(0, now - t) - this.stats.latency) * 0.1;
    const q = this.headAt(t), tv = this.tanV, dets = [];
    for (const h of result.hands) {
      if (!h.lm || h.lm.length < 21) continue; const sx = this.mirror ? -1 : 1;
      const img = h.lm.map(([u, v]) => [(u * 2 - 1) * tv * this.aspect * sx, (v * 2 - 1) * tv]), wl = h.world.map(([x, y, z]) => [x * sx * this.handScale, y * this.handScale, z * this.handScale]);
      const fit = fitPose(img, wl); if (!isFinite(fit.T[2])) continue;
      // image axes (y down, z away) -> camera axes (y up, z back)
      const cw = wl.map((p) => { const r = qrot(fit.q, p); return [r[0], -r[1], -r[2]]; }), ct = [fit.T[0], -fit.T[1], -fit.T[2]];
      const palm = mul(add(add(cw[0], cw[5]), add(cw[9], cw[17])), 0.25); const grab = mix(palm, mul(add(cw[4], cw[8]), 0.5), 0.35); let pc = add(ct, grab); let right = (h.label === 'Right') !== this.mirror;
      if (this.selfie) { pc = [pc[0], pc[1], pc[2]]; pc = [pc[0], pc[1] - 0.05, -0.55 - (pc[2] + 0.6)]; for (const p of cw) p[2] = -p[2]; }
      const edge = Math.max(...img.map(([x, y]) => Math.max(Math.abs(x) / (tv * this.aspect), Math.abs(y) / tv)));
      const conf = clamp((h.score ?? 0.9) * (1 - clamp((fit.rms - 0.02) / 0.08, 0, 0.7)) * (edge > 1.05 ? 0.6 : 1), 0.05, 1);
      const pos = this.camToNeck(pc, q), ray = norm(sub(pos, this.camToNeck([0, 0, 0], q)));
      dets.push({ pos, ray, depth: Math.abs(pc[2]), right, score: h.score ?? 0.9, conf, qh: null, w: cw, m: handMetrics(cw), q });
    }
    if (dets.length === 2 && dist(dets[0].pos, dets[1].pos) < 0.055) dets.splice(dets[0].score * dets[0].conf < dets[1].score * dets[1].conf ? 0 : 1, 1); // same hand found twice
    const pair = this.associate(dets, t);
    for (const h of this.hands) { const d = dets[pair[h.side]]; if (d) this.correct(h, d, t, now); else h.miss++; }
  }
  associate(dets, t) {
    const cost = (h, d) => {
      const since = t - h.tSeen, live = since < 0.35, pred = live ? h.predictAt(t) : h.pos, sg = live ? 0.08 + since * 0.35 : 0.3 + Math.min(0.5, since * 0.3);
      const m = Math.min(9, (dist(pred, d.pos) / sg) ** 2 * 0.5); const hand = d.right === h.right ? 0 : live && h.label > 1.5 ? 1.2 : 3.0 * d.score;
      const c = Math.cos(this.bodyYaw), s = Math.sin(this.bodyYaw), bx = d.pos[0] * c - d.pos[2] * s, side = clamp((h.right ? -bx : bx) / 0.12, 0, 1.5) * (live ? 0.2 : 0.9);
      return m + hand + side;
    };
    const [l, r] = this.hands; const NONE = 1e9;
    // If the evidence says two tracks have traded identities, trade them back in one go.
    if (dets.length === 2 && l.label < -0.9 && r.label < -0.9 && dets[0].right !== dets[1].right) { for (const h of this.hands) { h.label = 1; h.tSeen = -1e9; h.state = STATE.PHANTOM; } return dets[0].right ? [1, 0] : [0, 1]; }
    if (!dets.length) return [NONE, NONE];
    if (dets.length === 1) { const a = cost(l, dets[0]), b = cost(r, dets[0]); if ((a < b) === dets[0].right) this.stats.swapsPrevented++; return a <= b ? [0, NONE] : [NONE, 0]; }
    return cost(l, dets[0]) + cost(r, dets[1]) <= cost(l, dets[1]) + cost(r, dets[0]) ? [0, 1] : [1, 0];
  }
  correct(h, d, t, now) {
    const sl = 0.0015 + 0.0015 * d.depth + (1 - d.conf) * 0.02, sd = 0.03 + 0.12 * d.depth * d.depth + (1 - d.conf) * 0.05, r = d.ray;
    const Rn = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Rn.push((i === j ? sl * sl : 0) + (sd * sd - sl * sl) * r[i] * r[j]);
    const since = t - h.tSeen, before = h.pos, dt = clamp(t - h.tKF, 0, 0.5), lost = since > 0.3 || h.state === STATE.REST || h.state === STATE.PHANTOM;
    if (lost) {
      // Re-acquire: snap the filter, but let the *visible* hand glide across the gap.
      let v = [0, 0, 0]; if (h.last && since < 0.7) { v = mul(sub(d.pos, h.last), 1 / Math.max(0.05, since)); const s = len(v); if (s > 5) v = mul(v, 5 / s); }
      h.kf.reset(d.pos, v, 0.02, 1.2); h.seen = 0; h.rejects = 0; h.tq = palmQuat(d.w, h.right); h.tq = qmul(d.q, h.tq); h.fo.reset(); h.reT = 0; h.events.push({ type: 'reacquire', gap: since });
    } else {
      const age = dt; h.kf.predict(age); const inn = h.kf.innovation(d.pos, Rn);
      if (inn.d2 > 32 && h.rejects < 2) { h.rejects++; h.tKF = t; this.stats.rejected++; h.tSeen = t; return; } // one-frame teleport: ignore it
      if (h.rejects >= 2 && inn.d2 > 32) h.kf.reset(d.pos, mul(h.kf.v, 0.2), 0.02, 1); else h.kf.update(d.pos, Rn, inn);
      h.rejects = 0;
      const q = qmul(d.q, palmQuat(d.w, h.right)), a = qangle(h.tq, q), k = 1 - Math.exp(-dt * (6 + Math.min(40, (a / Math.max(dt, 0.01)) * 3))); h.tq = qslerp(h.tq, q, clamp(k * (0.5 + 0.5 * d.conf), 0.05, 1));
    }
    h.tKF = t; h.tSeen = t; h.last = d.pos; h.seen++; h.miss = 0; h.conf = d.conf; h.state = STATE.TRACKED; h.anchor = null; h.w = d.w; h.label = clamp(h.label + (d.right === h.right ? 0.5 : -0.5) * d.score, -3, 3);
    // keep the drawn hand continuous: whatever jump this correction caused becomes a decaying offset
    const target = h.predictAt(now + this.lag); h.err = sub(before, target); const el = len(h.err); if (el > 0.9) h.err = mul(h.err, 0.9 / el);
    const fd = clamp(dt || this.interval, 0.01, 0.2), m = d.m; h.m.curls = m.curls.map((c, i) => h.fc[i].next(c, fd)); h.m.open = h.fo.next(m.open, fd); h.m.pinch = m.pinch; h.m.fist = m.fist; h.m.point = m.point; h.m.spread = m.spread; h.m.palm = m.palm; h.m.grip = m.grip;
    const was = h.grip.closed; if (lost && was) { // came back while carrying something: need real evidence before dropping it
      h.grip.f.reset(1); h.grip.val = 1; h.grip.t = 0;
    } h.grip.feed(m.grip, fd, d.conf); const j = h.grip.take(); // a fist that is already closed when it comes into view is not a fresh grab
    if (j && !(j === 'grab' && h.seen < 3)) h.events.push({ type: j, vel: this.throwVel(h), t });
  }
  throwVel(h) { const tr = h.trail; if (!tr.length) return [...h.kf.v]; let best = null, bs = 0; const now = tr[tr.length - 1].t; for (const s of tr) if (s.t > now - 0.2) { const l = len(s.v); if (l > bs) { bs = l; best = s.v; } } return best ? mix(best, h.kf.v, 0.3) : [...h.kf.v]; }

  update(now, dt) {
    this.now = now;
    // torso follows the head lazily, like a real body does
    const hy = L.qyaw(this.q); let d = hy - this.bodyYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); const dead = 0.5, over = Math.abs(d) > dead ? d - Math.sign(d) * dead : 0; this.bodyYaw += over * (1 - Math.exp(-dt * 5)) + d * (1 - Math.exp(-dt * 0.35));
    for (const h of this.hands) this.advance(h, now, dt); return this.hands;
  }
  advance(h, now, dt) {
    const since = now - h.tSeen, prev = h.pos, alive = h.state !== STATE.REST && since < 0.22 + this.interval; let target;
    if (h.state === STATE.TRACKED && alive) {
      target = h.predictAt(now + this.lag); const sp = len(h.kf.v); h.reT = (h.reT ?? 1) + dt; const e0 = len(h.err), glide = h.reT < 0.3 ? 11 : 40 + sp * 30, e1 = Math.max(e0 * Math.exp(-dt * glide), e0 - dt * 3.2); h.err = mul(h.err, e0 > 1e-6 ? e1 / e0 : 0); { const raw = add(target, h.err), a = 1 - Math.exp(-dt * (5 + (sp / 0.05) ** 2 * 30 + len(sub(raw, h.pos)) * 900)); h.pos = mix(h.pos, raw, a); } h.vel = h.kf.v; h.quat = qslerp(h.quat, h.tq, 1 - Math.exp(-dt * 26));
      const pr = this.project(h.pos); if (pr) h.exit = [pr[0] + h.vel[0] * 0, pr[1]];
    } else {
      if (h.state === STATE.TRACKED || h.state === STATE.COAST) {
        if (h.state === STATE.TRACKED) { h.state = STATE.COAST; h.cv = [...h.kf.v]; h.cp = [...h.pos]; h.ct = 0; h.events.push({ type: 'lost', holding: h.grip.closed }); }
        h.ct += dt; const k = 4.8; target = mad(h.cp, h.cv, (1 - Math.exp(-k * h.ct)) / k); if (h.ct > 0.3) { h.state = STATE.PHANTOM; h.anchor = this.toBody(this.reach(target, h.side)); h.pt = 0; h.stretch = 1; }
        h.pos = this.reach(target, h.side); h.err = [0, 0, 0];
      } else {
        // PHANTOM / REST: the hand lives in body space, so it stays put when you look away from it.
        if (!h.anchor) h.anchor = [...REST[h.side]]; h.pt = (h.pt ?? 0) + dt; const camLive = now - this.lastFrame < 0.4;
        const wp = this.fromBody(h.anchor), pr = this.project(wp);
        if (camLive && h.pt > 0.12 && pr && Math.abs(pr[0]) < 0.94 && Math.abs(pr[1]) < 0.94) {
          // Negative evidence: this spot is on camera and nothing is there, so the hand must be elsewhere. Slide it to the closest edge it could hide behind.
          let ex = h.exit[0] / (Math.abs(h.exit[0]) + Math.abs(h.exit[1]) + 1e-3), ey = h.exit[1] / (Math.abs(h.exit[0]) + Math.abs(h.exit[1]) + 1e-3); if (ey > -0.2 && Math.abs(ex) < 0.4) ey = -1;
          const t = this.tanV, z = Math.max(0.25, pr[2]), step = dt * 2.6, nx = pr[0] + Math.sign(ex || (h.side ? 1 : -1)) * Math.abs(ex) * step, ny = pr[1] + ey * step;
          const cam = [nx * t * this.aspect * z, ny * t * z, -z]; h.anchor = this.toBody(this.reach(this.camToNeck(cam, this.q), h.side));
        }
        const relax = 1 - Math.exp(-dt * (h.pt > 2.5 ? 0.45 : 0.05)); h.anchor = mix(h.anchor, REST[h.side], relax); target = this.fromBody(h.anchor); h.pos = mix(h.pos, target, 1 - Math.exp(-dt * 12)); h.conf *= Math.exp(-dt * 1.5);
        const rq = L.qaxis([0, 1, 0], this.bodyYaw); h.quat = qslerp(h.quat, qmul(rq, L.qnorm([0.05, h.side ? 0.12 : -0.12, 0, 1])), 1 - Math.exp(-dt * (h.pt > 0.8 ? 2.2 : 0.4))); if (!h.grip.closed) h.m.open += (0.55 - h.m.open) * (1 - Math.exp(-dt * 3));
      }
      h.vel = dt > 0 ? mix(h.vel, mul(sub(h.pos, prev), 1 / dt), 0.4) : h.vel;
    }
    if (!h.pos.every(isFinite)) { h.pos = this.fromBody(REST[h.side]); h.vel = [0, 0, 0]; h.kf.reset(h.pos); h.err = [0, 0, 0]; }
    h.trail.push({ t: now, v: [...h.vel], p: [...h.pos] }); while (h.trail.length && h.trail[0].t < now - 0.35) h.trail.shift();
    h.tracked = h.state === STATE.TRACKED; h.unseen = since;
  }
  // an arm has a shoulder and a length; nothing imagined may leave that envelope
  reach(p, side) { const sh = this.fromBody([side ? 0.17 : -0.17, -0.2, 0.02]), d = sub(p, sh), l = len(d), m = 0.68; if (l > m) p = mad(sh, d, m / l); const b = this.toBody(p); if (b[2] > 0.25) b[2] = 0.25; return this.fromBody(b); }
  toBody(p) { return qrot(L.qaxis([0, 1, 0], -this.bodyYaw), p); }
  fromBody(p) { return qrot(L.qaxis([0, 1, 0], this.bodyYaw), p); }
  drain(h) { const e = h.events; if (e.length) h.events = []; return e; }
  reset() { this.hands = [new Hand(0), new Hand(1)]; this.head = []; }
}
