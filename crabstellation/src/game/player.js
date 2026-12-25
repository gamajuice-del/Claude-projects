// You: head, body, two claws. Real hands drive the claws when the camera sees them (and for a while after);
// otherwise the claws act on instinct: they reach for whatever you look at, tap, or point a controller at.
import * as THREE from 'three';
import { clamp, damp, lerp, smooth, ease, R } from '../core/math.js';
const V = THREE.Vector3, Q = THREE.Quaternion, E = new THREE.Euler();
export class Player {
  constructor(G) { this.G = G; this.eye = new V(0, 1.5, 0); this.height = 1.5; this.at = new V(); this.goal = null; this.walk = 0; this.dir = new V(0, 0, -1); this.ray = new THREE.Ray(); this.reach = 1; this.scoot = 0; this.shieldK = 0; this.chargeK = 0; this.claws = [0, 1].map((i) => ({ i, pos: new V(), vel: new V(), quat: new Q(), tip: new V(), open: 0.6, held: null, hand: false, blend: 0, task: null, glow: 0, cool: 0, grip: false, idle: R(0, 6), ray: new THREE.Ray(), hover: null, seenT: -99, peak: new V(), punchT: 0 })); this.next = 1; this.hist = []; }
  get yaw() { return Math.atan2(-this.dir.x, -this.dir.z); }
  update(dt, headQ, neck) {
    const G = this.G; if (this.goal) { const g = this.goal; g.t = Math.min(1, g.t + dt / g.d); const k = ease.inOut(g.t); this.at.lerpVectors(g.a, g.b, k); this.walk = Math.sin(g.t * Math.PI) * 2.2; this.scoot = Math.sin(g.t * Math.PI); if ((this.st = (this.st ?? 0) + dt) > 0.075) { this.st = 0; G.audio.play('step'); if (!G.summit.on) G.fx.sand(new V(this.at.x + R(-0.4, 0.4), G.groundY(this.at.x, this.at.z) + 0.02, this.at.z + R(-0.3, 0.3)), 3, G.sandHex, 0.7); } if (g.t >= 1) { this.goal = null; this.walk = 0; this.scoot = 0; g.cb?.(); } }
    const gy = G.groundY(this.at.x, this.at.z); this.gy = damp(this.gy ?? gy, gy, 14, dt); // neck model: the eyes sit in front of and above the pivot, so turning gives real parallax
    const n = (this._n ??= new V()).set(0, 0.075, -0.09).applyQuaternion(headQ); this.eye.set(this.at.x, this.gy + this.height - 0.075, this.at.z).add(n); this.dir.set(0, 0, -1).applyQuaternion(headQ); this.ray.origin.copy(this.eye); this.ray.direction.copy(this.dir);
    const sys = G.hands, now = G.now, bodyYaw = G.handsOn ? sys.bodyYaw : (this.by = this.lazyYaw(dt)); this.bodyYaw = bodyYaw;
    for (const c of this.claws) {
      const h = sys.hands[c.i], live = G.handsOn && (h.tracked || (h.seen > 0 && (now - h.tSeen < 1.6 || (c.held && now - h.tSeen < 6)))); if (h.tracked) c.seenT = now; c.hand = live; c.blend = damp(c.blend, live && !c.task ? 1 : 0, live ? 13 : 5, dt); c.cool = Math.max(0, c.cool - dt); c.punchT = Math.max(0, c.punchT - dt); const prev = (c._pv ??= new V()).copy(c.pos);
      // instinct pose
      const ip = (c._ip ??= new V()), iq = (c._iq ??= new Q()); let io = 0.55; this.idlePose(c, ip, iq, dt); if (c.task) io = this.runTask(c, ip, iq, dt); else if (c.held) io = 0.22;
      if (c.blend > 0.002) { const p = this.toGame(h.pos, (c._hp ??= new V())), hq = (c._hq ??= new Q()).set(...h.quat); c.pos.lerpVectors(ip, p, c.blend); c.quat.copy(iq).slerp(hq, c.blend); c.open = lerp(io, c.held ? Math.min(h.m.open, 0.3) : h.grip.closed ? Math.min(h.m.open, 0.12) : h.m.open, c.blend); } else { c.pos.copy(ip); c.quat.copy(iq); c.open = io; }
      if (dt > 0) { const v = (c._v ??= new V()).subVectors(c.pos, prev).divideScalar(dt); if (v.lengthSq() > 900) v.setLength(30); c.vel.lerp(v, 1 - Math.exp(-dt * 24)); } c.tip.set(0, 0, -0.2).applyQuaternion(c.quat).add(c.pos); c.ray.origin.copy(this.eye); c.ray.direction.copy(c.tip).sub(this.eye).normalize();
      c.ghost = 0;
    }
  }
  lazyYaw(dt) { let d = this.yaw - (this.by ?? 0); d = Math.atan2(Math.sin(d), Math.cos(d)); return (this.by ?? 0) + d * (1 - Math.exp(-dt * (Math.abs(d) > 0.5 ? 5 : 1.6))); }
  // Real reach -> crab reach: 1:1 up close for precision, growing as the arm extends so you can touch the whole altar.
  gain(r) { const k = 1 + this.G.eco.pk('reach') * 0.12; return 1.12 + 1.35 * smooth(0.26, 0.6, r) * k; }
  toGame(p, out) { const r = Math.max(1e-3, Math.hypot(p[0], p[1], p[2])), d = r * this.gain(r), e = d < 0.72 ? 0.46 + 0.26 * (d / 0.72) ** 2 : d; /* a hand at your nose must not fill the view */ return out.set(p[0], p[1], p[2]).multiplyScalar(e / r).add(this.eye); }
  idlePose(c, ip, iq, dt) { c.idle += dt; const s = c.i ? 1 : -1, y = this.bodyYaw, cy = Math.cos(y), sy = Math.sin(y), bob = Math.sin(c.idle * 1.7 + c.i * 2) * 0.012, lx = s * ((this.G.mode === 'touch' ? 0.52 : 0.4) + Math.sin(c.idle * 0.7) * 0.01), ly = (this.G.mode === 'touch' ? -0.56 : -0.5) + bob + this.scoot * Math.abs(Math.sin(c.idle * 14 + c.i * 1.5)) * 0.07 + this.shieldK * 0.32, lz = -0.66 - this.shieldK * 0.15; const pt = clamp(this.dir.y, -0.7, 0.5) * 0.28; ip.set(this.eye.x + lx * cy + lz * sy, this.eye.y + ly + pt, this.eye.z - lx * sy + lz * cy); iq.setFromEuler(E.set(0.35 + this.dir.y * 0.4 + this.shieldK * 0.9, y + s * 0.42, s * -0.25 + bob, 'YXZ')); }
  /** Send a claw somewhere by instinct. at(): live target; hit: called on contact. */
  task(c, at, hit, { d = 0.2, back = 0.24, open = 0.8, close = 0, style = 'reach' } = {}) { if (c.task) return false; c.task = { from: c.pos.clone(), at, hit, t: 0, d, back, open, close, style, done: false, last: at().clone() }; return true; }
  runTask(c, ip, iq, dt) {
    const k = c.task; k.t += dt; const tgt = k.done ? k.last : k.last.copy(k.at()), dir = (this._d ??= new V()).copy(tgt).sub(this.eye).normalize(), aim = (this._a ??= new V()).copy(tgt).addScaledVector(dir, -0.24); const far = aim.distanceTo(this.eye), max = 2.5; if (far > max) aim.sub(this.eye).setLength(max).add(this.eye); const look = (this._m ??= new THREE.Matrix4()).lookAt(this.eye, tgt, (this._u ??= new V(0, 1, 0))), lq = (this._lq ??= new Q()).setFromRotationMatrix(look); let o;
    if (!k.done) { const t = clamp(k.t / k.d), e = k.style === 'punch' ? t * t * (2.4 - 1.4 * t) : ease.outCubic(t); const wind = k.style === 'punch' ? Math.sin(t * Math.PI) * -0.0 : Math.sin(t * Math.PI) * 0.1; ip.lerpVectors(k.from, aim, e); ip.y += wind; iq.slerp(lq, e); o = lerp(c.held ? 0.22 : 0.5, k.open, Math.min(1, t * 2)); if (t > 0.8) o = lerp(k.open, k.close, (t - 0.8) / 0.2); if (t >= 1) { k.done = true; k.t = 0; k.from.copy(aim); k.hit?.(c); } }
    else { const t = clamp(k.t / k.back), e = ease.inOut(t); (this._b ??= new V()).copy(ip); ip.lerpVectors(k.from, this._b, e); const iq2 = (this._iq2 ??= new Q()).copy(iq); iq.copy(lq).slerp(iq2, e); o = lerp(k.close, c.held ? 0.22 : 0.55, t); if (t >= 1) c.task = null; } return o;
  }
  freeClaw(empty = true) { const a = this.claws[this.next], b = this.claws[1 - this.next], ok = (c) => !c.task && (!empty || !c.held); const c = ok(a) ? a : ok(b) ? b : null; if (c) this.next = 1 - c.i; return c; }
  holding(f = () => true) { return this.claws.find((c) => c.held && !c.task && f(c.held)); }
  go(p, cb, sp = 7) { const b = p.clone(); b.y = 0; const a = this.at.clone(); a.y = 0; const d = clamp(a.distanceTo(b) / sp, 0.35, 2.4); this.goal = { a, b, t: 0, d, cb }; }
}
