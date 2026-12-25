// Head orientation from the phone's fused sensors, de-jittered at rest and predicted ahead while
// turning, with drag-to-look as an additive layer (and as the full control when there are no sensors).
import * as THREE from 'three';
import { clamp } from '../core/math.js';
const D = Math.PI / 180, Q = THREE.Quaternion, _e = new THREE.Euler(), _q1 = new Q(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), _z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
export class HeadTracker {
  constructor() { this.raw = new Q(); this.q = new Q(); this.has = false; this.yaw0 = 0; this.yaw = 0; this.pitch = 0; this.w = new THREE.Vector3(); this.prev = new Q(); this.prevT = 0; this.n = 0; this.predict = 0.022; this.tap = 0; this.onTap = null; this.src = ''; this.stable = new Q(); this.lastTap = 0; this.grav = new THREE.Vector3(); this.magnet = null; }
  screenAngle() { return (screen.orientation?.angle ?? window.orientation ?? 0) * D; }
  /** Must be called from a tap: iOS only then allows the permission sheet. */
  async start() {
    // Ask for both at once, inside the tap. A refusal is not final: some browsers say no here yet still send readings,
    // so listen anyway and let the first reading decide.
    await Promise.allSettled([window.DeviceOrientationEvent, window.DeviceMotionEvent].filter((E) => typeof E?.requestPermission === 'function').map((E) => { try { return E.requestPermission(); } catch (e) { return Promise.reject(e); } }));
    if (this.on) return this.wait(); this.on = true; const euler = (e) => { if (e.alpha === null || e.beta === null) return; if (this.src === 'sensor') return; this.src = 'orientation'; _e.set(e.beta * D, e.alpha * D, -e.gamma * D, 'YXZ'); this.feed(this._t ??= new Q().setFromEuler(_e), _e); };
    window.addEventListener('deviceorientation', euler); window.addEventListener('devicemotion', (e) => this.motion(e));
    try { if ('RelativeOrientationSensor' in window) { const s = new RelativeOrientationSensor({ frequency: 60, referenceFrame: 'device' }); s.addEventListener('reading', () => { this.src = 'sensor'; this.feedQ(this._s ??= new Q(), s.quaternion); }); s.addEventListener('error', () => {}); s.start(); } } catch { /* deviceorientation covers it */ }
    return this.wait();
  }
  wait() { return new Promise((r) => { let k = 0; const f = () => (this.has ? r(true) : ++k > 12 ? r(false) : setTimeout(f, 100)); f(); }); }
  feed(q, e) { q.setFromEuler(e); q.multiply(_q1); q.multiply((this._o ??= new Q()).setFromAxisAngle(_z, -this.screenAngle())); this.accept(q); }
  feedQ(q, a) { q.set(a[0], a[1], a[2], a[3]); (this._x ??= new Q()).setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2); q.premultiply(this._x); q.multiply((this._o ??= new Q()).setFromAxisAngle(_z, -this.screenAngle())); this.accept(q); }
  accept(q) {
    const t = performance.now() / 1000, dt = t - this.prevT; if (!this.has) { this.has = true; this.raw.copy(q); this.prev.copy(q); this.stable.copy(q); this.prevT = t; this.recentre(); return; }
    if (dt > 0.004) { const d = (this._d ??= new Q()).copy(this.prev).invert().premultiply(q); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w); const a = 2 * Math.acos(clamp(d.w, -1, 1)), s = Math.sqrt(Math.max(1e-9, 1 - d.w * d.w)), k = dt < 0.2 ? a / dt / s : 0, m = 1 - Math.exp(-dt * 34); this.w.x += (d.x * k - this.w.x) * m; this.w.y += (d.y * k - this.w.y) * m; this.w.z += (d.z * k - this.w.z) * m; this.prev.copy(q); this.prevT = t; } this.raw.copy(q);
  }
  // A knock on the headset is a click: useful when the visor has no button and hides the screen.
  motion(e) { const a = e.acceleration?.x != null ? e.acceleration : null; if (!a) return; const m = Math.hypot(a.x, a.y, a.z), now = performance.now(); this.hp = (this.hp ?? 0) * 0.6 + m * 0.4; if (m > 7.5 && m > this.hp * 1.7 && now - this.lastTap > 350 && this.w.length() < 0.9) { this.lastTap = now; this.onTap?.(); } }
  recentre() { const f = (this._f ??= new THREE.Vector3()).set(0, 0, -1).applyQuaternion(this.raw); if (Math.abs(f.y) > 0.98) f.set(0, 1, 0).applyQuaternion(this.raw); this.yaw0 = Math.atan2(-f.x, -f.z); this.yaw = 0; if (this.has) this.pitch = 0; }
  drag(dx, dy) { this.yaw += dx; this.pitch = clamp(this.pitch + dy, this.has ? -0.9 : -1.45, this.has ? 0.9 : 1.45); }
  turn(a) { this.yaw += a; }
  update(dt) {
    const now = performance.now() / 1000; dt = clamp(now - (this.lastU ?? now), 0.001, 0.5); this.lastU = now; // real time, so the view keeps up even when a frame is slow
    if (this.has) { const sp = this.w.length(), age = performance.now() / 1000 - this.prevT; const k = 1 - Math.exp(-dt * (14 + sp * 160)); this.stable.slerp(this.raw, k); const p = (this._p ??= new Q()), h = clamp(age + this.predict, 0, 0.05) * clamp(sp * 1.6 - 0.12, 0, 1); p.set(this.w.x * h * 0.5, this.w.y * h * 0.5, this.w.z * h * 0.5, 1).normalize(); this.q.copy(this.stable).premultiply(p); if (this.pitch) this.q.multiply((this._r ??= new Q()).setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch)); this.q.premultiply((this._y ??= new Q()).setFromAxisAngle(Y, this.yaw - this.yaw0)); }
    else this.q.setFromEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ')); return this.q;
  }
}
