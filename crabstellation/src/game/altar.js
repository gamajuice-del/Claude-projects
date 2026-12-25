// The build altar: a small castle piece takes shape under your claws, brick by brick.
// When it is finished it lifts off and becomes part of the real castle.
import * as THREE from 'three';
import { toon, glowMat } from '../gfx/common.js';
import { altarGeo } from '../gfx/props.js';
import { Sculpt, lathe, rbox, ico, displace, M, noise3 } from '../gfx/geo.js';
import { ease, clamp, lerp, damp, R } from '../core/math.js';

const V = THREE.Vector3, W = 0xffffff, S = [0, 1, 0, 0.15], WIN = [1, 1, 0, 0];
const rough = (r, k = 0.012, f = 9) => displace(r, (x, y, z) => { const n = noise3(x * f, y * f, z * f) * k; return [x + n, y + n * 0.5, z + n]; });

// Brick shapes, all with their base at y=0.
function shapes() {
  const b = (f) => { const s = new Sculpt(); f(s); return s.build(); };
  return {
    drum: b((s) => { s.put(rough(lathe([[0.27, 0], [0.265, 0.02], [0.24, 0.04], [0.235, 0.15], [0.262, 0.17], [0.262, 0.19], [0, 0.19]], 22)), null, W, S); for (let k = 0; k < 5; k++) s.put(rbox(0.045, 0.08, 0.02, 0.004), M(Math.sin(k * 1.257) * 0.236, 0.09, Math.cos(k * 1.257) * 0.236, 0, k * 1.257, 0), 0x201010, WIN); }),
    slim: b((s) => { s.put(rough(lathe([[0.2, 0], [0.18, 0.03], [0.175, 0.18], [0.21, 0.21], [0.21, 0.235], [0, 0.235]], 20)), null, W, S); for (let k = 0; k < 4; k++) s.put(rbox(0.04, 0.1, 0.02, 0.004), M(Math.sin(k * 1.571) * 0.177, 0.11, Math.cos(k * 1.571) * 0.177, 0, k * 1.571, 0), 0x201010, WIN); }),
    crown: b((s) => { s.put(rough(lathe([[0.19, 0], [0.25, 0.04], [0.25, 0.08], [0.2, 0.08], [0.2, 0.05], [0, 0.05]], 20)), null, W, S); for (let k = 0; k < 9; k++) s.put(rbox(0.07, 0.06, 0.04, 0.008), M(Math.sin(k * 0.698) * 0.225, 0.105, Math.cos(k * 0.698) * 0.225, 0, k * 0.698, 0), W, S); }),
    cone: b((s) => { s.put(rough(lathe([[0.235, 0], [0.24, 0.02], [0.11, 0.16], [0.012, 0.36]], 20, { sharp: false }), 0.008), null, W, S); s.put(ico(2), M(0, 0.37, 0, 0, 0, 0, 0.026), 0xffd05a, [0, 0, 0.6, 1]); }),
    dome: b((s) => { s.put(rough(lathe([[0.25, 0], [0.26, 0.03], [0.25, 0.09], [0.19, 0.18], [0.09, 0.235], [0.02, 0.26], [0.008, 0.36]], 22, { sharp: false }), 0.008), null, W, S); }),
    block: b((s) => { s.put(rough(rbox(0.26, 0.16, 0.18, 0.018, 2)), M(0, 0.08, 0), W, S); s.put(rbox(0.05, 0.07, 0.012, 0.004), M(0, 0.09, 0.09), 0x201010, WIN); }),
    merlon: b((s) => { for (const x of [-0.085, 0.085]) s.put(rough(rbox(0.085, 0.09, 0.16, 0.012, 1)), M(x, 0.045, 0), W, S); s.put(rough(rbox(0.27, 0.03, 0.18, 0.01, 1)), M(0, 0.01, 0), W, S); }),
    arch: b((s) => { for (const x of [-0.17, 0.17]) s.put(rough(rbox(0.12, 0.22, 0.2, 0.015, 1)), M(x, 0.11, 0), W, S); const n = 7; for (let k = 0; k < n; k++) { const a = Math.PI * (k + 0.5) / n; s.put(rbox(0.085, 0.09, 0.2, 0.01), M(Math.cos(a) * 0.155, 0.22 + Math.sin(a) * 0.13, 0, 0, 0, a - Math.PI / 2), W, S); } }),
    stub: b((s) => { s.put(rough(lathe([[0.1, 0], [0.09, 0.02], [0.082, 0.2], [0.105, 0.23], [0.105, 0.26], [0, 0.26]], 14), 0.006), null, W, S); s.put(rbox(0.03, 0.06, 0.012, 0.003), M(0, 0.13, 0.083), 0x201010, WIN); }),
    tip: b((s) => { s.put(rough(lathe([[0.115, 0], [0.115, 0.015], [0.04, 0.12], [0.006, 0.2]], 14, { sharp: false }), 0.005), null, W, S); }),
    slab: b((s) => { s.put(rough(lathe([[0.42, 0], [0.42, 0.05], [0.38, 0.08], [0, 0.08]], 26)), null, W, S); }),
  };
}
const ringOf = (n, r, y, sh, off = 0, ry = 0) => [...Array(n)].map((_, k) => { const a = off + (k / n) * Math.PI * 2; return [sh, Math.sin(a) * r, y, Math.cos(a) * r, a + ry]; });
export const PLANS = [
  { name: 'Watchtower', parts: [['drum', 0, 0, 0, 0], ['slim', 0, 0.19, 0, 0.4], ['crown', 0, 0.425, 0, 0], ['cone', 0, 0.475, 0, 0]] },
  { name: 'Gatehouse', parts: [['stub', -0.34, 0, 0, 0], ['stub', 0.34, 0, 0, 0], ['arch', 0, 0, 0, 0], ['tip', -0.34, 0.26, 0, 0], ['tip', 0.34, 0.26, 0, 0], ['merlon', 0, 0.34, 0, 0]] },
  { name: 'Keep', parts: [['slab', 0, 0, 0, 0], ['drum', 0, 0.08, 0, 0], ...ringOf(4, 0.34, 0.08, 'stub', 0.78), ['slim', 0, 0.27, 0, 0.3], ['cone', 0, 0.505, 0, 0]] },
  { name: 'Rampart', parts: [...ringOf(4, 0.27, 0, 'block', 0, 0), ...ringOf(4, 0.27, 0.16, 'merlon', 0, 0)] },
  { name: 'Sun temple', parts: [['slab', 0, 0, 0, 0], ...ringOf(5, 0.29, 0.08, 'stub', 0.3), ['slab', 0, 0.34, 0, 0.4], ['dome', 0, 0.42, 0, 0]] },
  { name: 'Sky needle', parts: [['drum', 0, 0, 0, 0], ['slim', 0, 0.19, 0, 0], ['slim', 0, 0.425, 0, 0.7], ['crown', 0, 0.66, 0, 0], ['cone', 0, 0.71, 0, 0]] },
  { name: 'Four sisters', parts: [...ringOf(4, 0.26, 0, 'stub', 0.78), ['drum', 0, 0, 0, 0], ...ringOf(4, 0.26, 0.26, 'tip', 0.78), ['dome', 0, 0.19, 0, 0]] },
];
export const SCALE = new V(0.86, 1.16, 0.86), TOP = 0.7 * 1.16, PERIOD = 1.15, HIT = 0.6;

export class Altar {
  constructor(G) {
    this.G = G; this.group = new THREE.Group(); G.siteGroup.add(this.group); this.geo = shapes(); this.kick = 0; this.kv = 0; this.fly = []; this.plan = null; this.i = 0; this.count = 0; this.phase = 0;
    this.target = { type: 'altar', pos: new V(), r: 0.72, ref: this };
    this.ringM = glowMat({ normal: true, alpha: 0.95, uniforms: { uK: { value: 0 }, uW: { value: 0.09 }, uHot: { value: 0 }, uF: { value: 0 } }, fpre: 'uniform float uK,uW,uHot,uF;', frag: `vec2 q=vUv*2.-1.; float r=length(q); float R=mix(1.0,.34,uK); float edge=${lerp(1, 0.34, HIT).toFixed(4)}; float d=abs(uK-${HIT}); float good=smoothstep(uW,uW*.4,d); vec3 teal=vec3(.05,.72,.68), gold=vec3(1.,.66,.05); col=mix(teal,gold,max(good,uF)); float mv=smoothstep(.022,.004,abs(r-R))*smoothstep(0.,.25,uK)*smoothstep(1.,.75,uK); float tg=smoothstep(.016+good*.02,.0,abs(r-edge))*(.35+good*.9); float fill=good*smoothstep(edge,edge-.35,r)*.0+smoothstep(edge,edge-.5,r)*uHot*.25; a=clamp(mv*.85+tg+fill,0.,1.);` });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), this.ringM); this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = TOP + 0.012; this.ring.renderOrder = 12; this.group.add(this.ring);
    this.bed = new THREE.Group(); this.bed.position.y = TOP + 0.005; this.group.add(this.bed); this.setPlanet();
  }
  setPlanet() {
    const p = this.G.p; this.stone?.geometry.dispose(); this.stone?.material.dispose(); this.stone?.removeFromParent(); this.stone = new THREE.Mesh(altarGeo(p), toon('rock', { moss: p.noGrass ? p.sand[0] : p.grass[0] })); this.stone.scale.copy(SCALE); this.stone.layers.enable(1); this.group.add(this.stone);
    const c = new THREE.Color(p.sand[1]).lerp(new THREE.Color(p.sand[0]), 0.35), mk = (t, o = {}) => { const m = toon('sand', { rim: 0.5, ...o }); m.uniforms.uTint.value.set(t.r, t.g, t.b, 1); return m; };
    this.mats?.forEach((m) => m.dispose()); this.mSand = mk(c); this.mGold = mk(new THREE.Color(0xffb92e), { gloss: 2, mid: 'emis+=vec3(1.,.62,.12)*.16;' }); this.mShell = mk(c.clone().lerp(new THREE.Color(0xffb8b0), 0.55), { gloss: 2 }); this.mStar = mk(new THREE.Color(0xfff0b0), { gloss: 2, mid: 'emis+=vec3(1.,.85,.4)*.5;' }); this.mHolo = toon('holo', { tint: p.glyph }); this.mNext = toon('holo', { tint: 0xffe08a }); this.mats = [this.mSand, this.mGold, this.mShell, this.mStar, this.mHolo, this.mNext]; for (const f of this.fly) f.g.removeFromParent(); this.fly = []; this.next(0);
  }
  next(n = this.count) { this.bed.clear(); this.plan = PLANS[n % PLANS.length]; this.i = 0; this.parts = this.plan.parts.map(([sh, x, y, z, ry]) => { const m = new THREE.Mesh(this.geo[sh], this.mHolo); m.position.set(x, y, z); m.rotation.y = ry; m.home = m.position.clone(); m.t = 0; m.on = false; m.h = n; this.bed.add(m); return m; }); this.bed.scale.setScalar(0.01); this.grow = 0; this.mark(); }
  mark() { this.parts.forEach((m, k) => { if (!m.on) { m.material = k === this.i ? this.mNext : this.mHolo; m.visible = k <= this.i + 3; } }); }
  /** World position of the slot the next brick goes to. */
  slot(out = new V()) { const m = this.parts[Math.min(this.i, this.parts.length - 1)]; return out.set(m.home.x, m.home.y + 0.1, m.home.z).add(this.bed.position).add(this.group.position).add(this.G.site); }
  center(out = new V()) { return out.copy(this.group.position).add(this.G.site).setY(this.G.site.y + TOP + 0.2); }
  targets(L) { this.center(this.target.pos); L.push(this.target); }
  /** Is this point (a claw letting go) meant for the altar? */
  over(p) { const c = this.center(this._c ??= new V()), dx = p.x - c.x, dz = p.z - c.z; return dx * dx + dz * dz < 1.0 && p.y > c.y - 0.55 && p.y < c.y + 1.25; }
  quality(lag = 0) { const w = this.window, p = (((this.clock - lag) / PERIOD) % 1 + 1) % 1; return this.G.eco.frenzy > 0 || Math.abs(p - HIT) < w ? 2 : 1; }
  get window() { return 0.1 * (1 + this.G.eco.relic('perf')); }
  /** A brick lands. it: the item (or null for conjured sand). */
  place(it, quality) {
    const G = this.G, k = it ? it.place : 1, m = this.parts[this.i], at = this.slot(new V()), r = G.eco.place({ quality, fuse: k * (it?.fuse ?? 1) });
    m.on = true; m.visible = true; m.t = 0; m.material = k >= 20 ? this.mStar : r.gold ? this.mGold : k > 1 ? this.mShell : this.mSand; m.layers.enable(1); this.i++; this.mark(); this.kv -= 1.5 + quality * 0.5;
    const last = this.i >= this.parts.length; G.placed(r, at, quality, k); if (last) this.finish(); return r;
  }
  finish() {
    const G = this.G, g = new THREE.Group(); g.position.copy(this.bed.position).add(this.group.position).add(G.site); for (const m of [...this.bed.children]) g.add(m); G.scene.add(g); this.fly.push({ g, t: -0.12, a: g.position.clone(), name: this.plan.name }); this.count++; this.next(this.count); G.audio.play('module', g.position); G.fx.ring(g.position, 1.5, 0xffe08a, 0.7);
  }
  update(dt) {
    const G = this.G; this.clock = G.now; this.phase = (G.now / PERIOD) % 1; const u = this.ringM.uniforms; u.uK.value = this.phase; u.uW.value = this.window; u.uF.value = damp(u.uF.value, G.eco.frenzy > 0 ? 1 : 0, 6, dt); u.uHot.value = damp(u.uHot.value, G.input.onAltar ? 1 : 0, 9, dt);
    this.kv += (-this.kick * 260 - this.kv * 17) * dt; this.kick += this.kv * dt; this.grow = Math.min(1, this.grow + dt * 3.2); const gs = Math.max(0.01, ease.outBack(this.grow, 1.6)); this.bed.scale.set(gs * (1 - this.kick * 0.5), gs * (1 + this.kick), gs * (1 - this.kick * 0.5)); this.bed.rotation.y = Math.sin(G.now * 0.25) * 0.12;
    const bob = Math.sin(G.now * 3) * 0.006; for (const m of this.parts) { if (m.on) { m.t += dt; const k = clamp(m.t / 0.3), e = ease.outBack(k, 2.6); m.position.y = m.home.y + (1 - clamp(m.t / 0.09)) * 0.12; m.scale.set(lerp(1.35, 1, e), lerp(0.55, 1, e), lerp(1.35, 1, e)); } else { m.position.y = m.home.y + bob + 0.008; m.scale.setScalar(0.985); } }
    for (let i = this.fly.length - 1; i >= 0; i--) { // piece in flight to the castle
      const f = this.fly[i]; f.t += dt / 0.95; const t = clamp(f.t), e = ease.inOut(t), top = G.moduleGoal(this._g ??= new V()); f.g.position.lerpVectors(f.a, top, e); f.g.position.y += Math.sin(t * Math.PI) * (1.2 + top.distanceTo(f.a) * 0.12); f.g.rotation.y = t * 7; f.g.scale.setScalar(lerp(1, clamp(G.castle.R * 0.9, 0.6, 9), t * t) * (t > 0.92 ? 1 - (t - 0.92) * 6 : 1));
      if (Math.random() < dt * 40) G.fx.spawn({ x: f.g.position.x, y: f.g.position.y, z: f.g.position.z, c: 0xffe6a0, s: 0.16, k: 1, g: 1, life: 0.7, vx: R(-0.6, 0.6), vz: R(-0.6, 0.6) });
      if (t >= 1) { f.g.traverse((o) => { if (o.isMesh) o.layers.disable(1); }); f.g.removeFromParent(); this.fly.splice(i, 1); G.moduleLanded(f.name, top); }
    }
  }
}
