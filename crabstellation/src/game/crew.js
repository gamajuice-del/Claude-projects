// Your workers: hard-hatted crabs who haul sand day and night, and the coconut cannons on the wall.
import * as THREE from 'three';
import { crabGeo, crabMat, cannonGeo } from '../gfx/critters.js';
import { toon } from '../gfx/common.js';
import { boulder, Sculpt, M } from '../gfx/geo.js';
import { clamp, lerp, R, rng, angDiff } from '../core/math.js';
const V = THREE.Vector3, MAX = 22;
export class Crew {
  constructor(G) {
    this.G = G; this.group = new THREE.Group(); G.scene.add(this.group); this.m = new THREE.InstancedMesh(crabGeo('worker'), crabMat(), MAX); this.m.frustumCulled = false; this.m.layers.enable(1); const s = new Sculpt(); s.put(boulder(4, 1, 6), M(0, 0, 0, 0, 0, 0, 0.17), 0xffffff, [0, 0.8, 0, 0.2]); this.load = new THREE.InstancedMesh(s.build(), (this.lm = toon('plain')), MAX); this.load.frustumCulled = false; this.group.add(this.m, this.load);
    this.guns = [...Array(4)].map(() => { const g = new THREE.Mesh((this.gg ??= cannonGeo()), (this.gm ??= toon('shell'))); g.visible = false; g.layers.enable(1); this.group.add(g); return { g, t: R(0, 2), k: 0, yaw: 0 }; }); const r = rng(3); this.w = [...Array(MAX)].map((_, i) => ({ t: (i * 0.618) % 1, a: r.range(-1.25, 1.25), sp: r.range(0.85, 1.15), lane: r.range(-0.7, 0.7), yaw: 0, p: new V(), hop: 0 })); this.o = new THREE.Object3D(); this.m.count = this.load.count = 0;
  }
  setPlanet() { const c = new THREE.Color(this.G.p.sand[1]); this.lm.uniforms.uTint.value.set(c.r, c.g, c.b, 1); }
  update(dt) {
    const G = this.G, l = G.eco.lv('crew'), sum = G.summit.on, n = Math.min(sum ? 7 : MAX, l <= 6 ? l : 6 + Math.floor((l - 6) / 2)), cp = G.castle.group.position, foot = G.castle.foot, o = this.o; this.m.count = n; let c = 0; const v = clamp(1.1 * Math.pow(1.05, G.eco.lv('cspd')), 1, 3.2) * (G.eco.frenzy > 0 ? 1.7 : 1);
    for (let i = 0; i < n; i++) {
      const w = this.w[i], P = (this._p ??= new V()), B = (this._b ??= new V()); let ax, az, bx, bz; if (sum) { const a = w.a * 0.9; const b = 0.55 * Math.sign(a) + a; ax = G.site.x + Math.sin(b) * 5; az = G.site.z - Math.cos(b) * 5; bx = G.site.x + Math.sin(b * 0.9) * 2.9; bz = G.site.z - Math.cos(b * 0.9) * 2.9; } else { const s = w.a > 0 ? 1 : -1; ax = G.site.x + s * (5.2 + Math.abs(w.lane) * 2); az = G.site.z - 3.2 + w.lane * 1.5; const a = w.a * 1.0; bx = cp.x + Math.sin(a) * (foot + 0.3); bz = cp.z + Math.cos(a) * (foot + 0.3); }
      const D = Math.max(1, Math.hypot(bx - ax, bz - az)); w.t += (dt * v * w.sp * 1.5) / (D * 2 + 3); if (w.t >= 1) w.t -= 1; const go = w.t < 0.5, k = go ? clamp((w.t / 0.5) * 1.12) : clamp(((w.t - 0.5) / 0.5) * 1.12), e = go ? k : 1 - k, curve = Math.sin(e * Math.PI) * w.lane * 1.6; P.set(lerp(ax, bx, e) + curve * 0.4, 0, lerp(az, bz, e) + curve); P.y = G.groundY(P.x, P.z); if (w.was && !go && !w.dn) { w.dn = 1; w.hop = 1; if (Math.random() < 0.5) G.fx.sand(B.set(P.x, P.y + 0.3, P.z), 5, G.sandHex, 1); } if (go) w.dn = 0; w.was = go;
      const dx = P.x - w.p.x, dz = P.z - w.p.z; if (dx * dx + dz * dz > 1e-7) w.yaw += angDiff(Math.atan2(-dx, -dz), w.yaw) * (1 - Math.exp(-8 * dt)); w.p.copy(P); w.hop = Math.max(0, w.hop - dt * 3); o.position.set(P.x, P.y + Math.sin(w.hop * Math.PI) * 0.25 + (G.eco.frenzy > 0 ? Math.abs(Math.sin(G.now * 13.4 + i)) * 0.16 : 0), P.z); o.rotation.set(0, w.yaw, 0); o.scale.setScalar(sum ? 0.5 : 0.72); o.updateMatrix(); this.m.setMatrixAt(i, o.matrix); if (go) { o.position.y += sum ? 0.3 : 0.42; o.scale.setScalar(sum ? 0.6 : 0.8); o.updateMatrix(); this.load.setMatrixAt(c++, o.matrix); }
    } this.load.count = c; if (n) { this.m.instanceMatrix.needsUpdate = true; this.load.instanceMatrix.needsUpdate = true; }
    const gl = G.eco.lv('gun'), gn = Math.min(4, gl); this.guns.forEach((q, i) => {
      q.g.visible = i < gn; if (i >= gn) return; const s = i % 2 ? 1 : -1, x = G.site.x + s * (i < 2 ? 4.1 : 5.6), z = G.site.z - (i < 2 ? 3.1 : 5.2); q.g.position.set(x, G.groundY(x, z), z + q.k * 0.25); q.g.scale.setScalar(0.72 * (1 + q.k * 0.12)); q.k = Math.max(0, q.k - dt * 4); q.t -= dt; let f = null, bd = 34; for (const e of G.foes.all) { if (e.safe || e.kind === 'golden' || e.kind === 'balloon' || e.kind === 'orb') continue; const d = e.pos.distanceTo(q.g.position); if (d < bd) { bd = d; f = e; } } const yaw = f ? Math.atan2(-(f.pos.x - x), -(f.pos.z - z)) : -s * 0.25; q.yaw += angDiff(yaw, q.yaw) * (1 - Math.exp(-5 * dt)); q.g.rotation.y = q.yaw;
      if (f && q.t <= 0) { q.t = 3.2 / (1 + gl * 0.1); q.k = 1; const m = new V(-Math.sin(q.yaw) * 0.9, 0.7, -Math.cos(q.yaw) * 0.9).add(q.g.position), it = G.items.spawn('coco', m); it.dmg = 0.8 + gl * 0.35; G.items.launch(it, m, null, f.pos.clone(), 17); it.ttl = 2.5; G.fx.burst(m, 8, { c: 0xffffff, sp: 1.4, s: 0.25, k: 2, g: -0.5, life: 0.5 }); }
    });
  }
}
