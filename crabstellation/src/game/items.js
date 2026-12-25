// Everything you can pick up, throw, fuse or build with.
import * as THREE from 'three';
import { toon } from '../gfx/common.js';
import { shellGeo } from '../gfx/props.js';
import { urchinGeo } from '../gfx/critters.js';
import { Sculpt, ico, displace, lathe, noise3, tintNoise, M } from '../gfx/geo.js';
import { R, clamp } from '../core/math.js';

const V = THREE.Vector3;
// place: how many plain bricks it is worth on the altar. dmg: thrown damage.
export const KIND = {
  sand: { name: 'Wet sand', r: 0.12, size: 1, dmg: 1, place: 1 },
  scallop: { name: 'Scallop', r: 0.13, size: 0.12, dmg: 1.6, place: 3 },
  conch: { name: 'Conch', r: 0.14, size: 0.13, dmg: 2, place: 4 },
  star: { name: 'Starfish', r: 0.15, size: 0.14, dmg: 2.4, place: 5 },
  coco: { name: 'Coconut', r: 0.17, size: 1, dmg: 5, place: 2 },
  urchin: { name: 'Bomb urchin', r: 0.22, size: 0.24, dmg: 9, splash: 3.2, place: 0 },
  fallen: { name: 'Fallen star', r: 0.17, size: 1, dmg: 14, splash: 2.5, place: 20 },
  bottle: { name: 'Message in a bottle', r: 0.17, size: 1, dmg: 3, place: 0 },
};
export const SHELLS = ['scallop', 'conch', 'star'];

function geoFor(kind, p) {
  if (kind === 'scallop') return shellGeo(0);
  if (kind === 'conch') return shellGeo(1);
  if (kind === 'star') return shellGeo(2);
  if (kind === 'urchin') return urchinGeo();
  const s = new Sculpt();
  if (kind === 'sand') s.put(displace(ico(3), (x, y, z) => { const n = 1 + noise3(x * 2.4, y * 2.4, z * 2.4) * 0.35; return [x * 0.125 * n, y * 0.105 * n, z * 0.125 * n]; }), null, p.sand[1], [0, 1, 0, 0.3]);
  if (kind === 'coco') { s.put(displace(ico(3), (x, y, z) => { const n = 1 + noise3(x * 9, y * 2, z * 9) * 0.07; return [x * 0.16 * n, y * 0.18 * n, z * 0.16 * n]; }), null, tintNoise(0x7a4a28, 0.2, 14), [0, 0, 0, 0.3]); for (let k = 0; k < 3; k++) s.put(ico(1), M(Math.cos(k * 2.09) * 0.05, 0.155, Math.sin(k * 2.09) * 0.05, 0, 0, 0, 0.022), 0x2a150c, [0, 0, 0, 0.2]); }
  if (kind === 'fallen') for (let k = 0; k < 8; k++) { const a = k * 2.4, y = 1 - (k / 7) * 2, q = Math.sqrt(Math.max(0, 1 - y * y)); s.put(lathe([[0.045, 0], [0.062, 0.05], [0.001, 0.19]], 5), new THREE.Matrix4().compose(new V(), new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), new V(Math.cos(a) * q, y, Math.sin(a) * q)), new V(1, 1, 1)), k % 2 ? 0xfff2b0 : 0xffd05a, [0, 0, 1.4, 1]); }
  if (kind === 'bottle') { s.put(lathe([[0.001, 0], [0.07, 0.005], [0.078, 0.03], [0.078, 0.17], [0.03, 0.23], [0.028, 0.29], [0.036, 0.3], [0.036, 0.32]], 14), M(0, -0.16, 0), 0x6fd8b0, [0, 0, 0.12, 1]); s.put(lathe([[0.03, 0], [0.026, 0.05], [0.001, 0.05]], 8), M(0, 0.14, 0), 0xc89a5a, [0, 0, 0, 0]); s.put(lathe([[0.028, 0], [0.028, 0.13]], 8), M(0, -0.12, 0, 0, 0, 0.3), 0xfff0c8, [0, 0, 0.3, 0]); }
  return s.build();
}

export class Items {
  constructor(G) { this.G = G; this.all = []; this.pool = {}; this.group = new THREE.Group(); G.scene.add(this.group); this.geo = {}; }
  setPlanet() { for (const i of this.all) this.group.remove(i.mesh); this.all = []; for (const k in this.pool) for (const m of this.pool[k]) m.material.dispose(); for (const k in this.geo) this.geo[k].dispose(); this.pool = {}; this.geo = {}; }
  mesh(kind) {
    const free = (this.pool[kind] ??= []).pop(); if (free) return free;
    this.geo[kind] ??= geoFor(kind, this.G.p);
    const m = new THREE.Mesh(this.geo[kind], toon(kind === 'sand' ? 'plain' : 'shell', { double: SHELLS.includes(kind), rim: 0.9 })); m.layers.enable(1); m.scale.setScalar(KIND[kind].size); return m;
  }
  spawn(kind, pos, o = {}) {
    if (this.all.length > 34) { const old = this.all.find((i) => i.state === 'free'); if (old) this.kill(old); }
    const it = { kind, ...KIND[kind], mesh: this.mesh(kind), pos: pos.clone(), vel: new V(), state: 'free', by: null, t: 0, fuse: 1, golden: false, spin: new V(R(-6, 6), R(-6, 6), R(-6, 6)), pop: 0, ttl: 60, ...o };
    it.target = { type: 'item', ref: it, pos: it.pos, r: it.r }; it.mesh.visible = true; it.mesh.position.copy(pos); it.mesh.rotation.set(0, R(0, 6), 0); this.group.add(it.mesh); this.all.push(it); return it;
  }
  kill(it) { const k = this.all.indexOf(it); if (k >= 0) this.all.splice(k, 1); if (it.by) { it.by.held = null; it.by = null; } this.group.remove(it.mesh); it.mesh.material.uniforms.uTint.value.set(1, 1, 1, 1); it.mesh.material.uniforms.uFlash.value = 0; (this.pool[it.kind] ??= []).push(it.mesh); it.dead = true; }
  targets(L) { for (const i of this.all) if (i.state === 'free' || (i.state === 'fly' && i.kind === 'fallen' && !i.thrown)) L.push(i.target); }
  // Far things leap into the claw: you never have to touch them exactly.
  give(c, it) { if (c.held) return false; c.held = it; it.by = c; it.state = 'held'; it.t = 0; it.from = it.pos.clone(); it.thrown = false; it.ttl = 60; this.G.audio.play('snap', it.pos); return true; }
  scoop(c) { const it = this.spawn('sand', c.tip); it.pop = 1; this.give(c, it); it.from = null; this.G.audio.play('scoop', c.tip); this.G.fx.sand(c.tip, 9, this.G.sandHex, 1.1); this.G.buzz(12); return it; }
  /** Ballistic throw. If `aim` is given it will land there. */
  launch(it, from, vel, aim = null, speed = 13) {
    const G = this.G, g = G.p.gravity; if (it.by) { it.by.held = null; it.by = null; } it.pos.copy(from); it.state = 'fly'; it.t = 0; it.ttl = 5; it.thrown = true; it.g = g;
    if (aim) { const d = (this._d ??= new V()).subVectors(aim, from), T = clamp(d.length() / speed, 0.12, 1.6); it.vel.copy(d).divideScalar(T); it.vel.y += 0.5 * g * T; } else it.vel.copy(vel);
    G.audio.play('throw', from);
  }
  update(dt) {
    const G = this.G;
    for (let i = this.all.length - 1; i >= 0; i--) {
      const it = this.all[i]; it.t += dt; const m = it.mesh;
      if (it.state === 'held') {
        const c = it.by, tip = (this._t ??= new V()).set(0.02 * (c.i ? -1 : 1), -0.01, -0.23).applyQuaternion(c.quat).add(c.pos);
        if (it.from && it.t < 0.16) it.pos.lerpVectors(it.from, tip, it.t / 0.16); else { it.from = null; it.pos.copy(tip); }
        m.quaternion.copy(c.quat); const s = it.size * (it.pop > 0 ? 1.35 - 0.35 * Math.min(1, it.t / 0.12) : 1) * (it.fuse > 1 ? 1.18 : 1) * (c.squeeze ?? 1); m.scale.setScalar(s); m.position.copy(it.pos);
      } else if (it.state === 'fly') {
        it.vel.y -= it.g * dt; it.pos.addScaledVector(it.vel, dt); m.position.copy(it.pos); m.rotation.x += it.spin.x * dt; m.rotation.y += it.spin.y * dt; m.scale.setScalar(it.size);
        if (it.kind === 'fallen' || it.golden) { if ((it.tr = (it.tr ?? 0) + dt) > 0.03) { it.tr = 0; G.fx.spawn({ x: it.pos.x, y: it.pos.y, z: it.pos.z, c: 0xfff0a0, s: 0.12, k: 1, g: 0, life: 0.6, vx: R(-0.3, 0.3), vy: R(-0.3, 0.3), vz: R(-0.3, 0.3) }); } } else if (it.kind === 'sand' && Math.random() < dt * 30) G.fx.spawn({ x: it.pos.x, y: it.pos.y, z: it.pos.z, c: G.sandHex, s: 0.03, g: 4, life: 0.4 });
        if (it.ttl - it.t < 0) { this.kill(it); continue; }
        if (this.collide(it)) continue;
      } else { // resting on the beach
        const y = G.groundY(it.pos.x, it.pos.z) + it.r * 0.45; it.pos.y = it.float ? it.float + Math.sin(G.now * 1.6 + it.spin.x) * 0.04 : y; m.position.copy(it.pos); m.scale.setScalar(it.size * (1 + Math.max(0, 0.25 - it.t) * 2)); if (it.float) m.rotation.y += dt * 0.7;
        if (!it.keep && it.t > it.ttl) { this.kill(it); continue; }
        if (Math.random() < dt * 0.5) G.fx.spawn({ x: it.pos.x + R(-0.1, 0.1), y: it.pos.y + R(0, 0.15), z: it.pos.z + R(-0.1, 0.1), c: 0xffffff, s: 0.11, k: 1, g: 0, life: 0.5 });
      }
    }
  }
  collide(it) {
    const G = this.G, p = it.pos; if (it.thrown && it.t > 0.02) { const f = G.foes.touch(p, it.r + 0.18, it.hitSet); if (f) { this.impact(it, f); return true; } }
    const cs = G.castle, cp = cs.group.position; if (it.thrown && !G.summit.on) { const dx = p.x - cp.x, dz = p.z - cp.z, h = p.y - cp.y; if (h > 0 && h < cs.topY + 0.6) { const rr = cs.R * (1.05 - 0.75 * clamp(h / Math.max(0.5, cs.topY))); if (dx * dx + dz * dz < rr * rr + 0.12) { G.lob(it); if (!it.dead) this.kill(it); return true; } } }
    const gy = G.groundY(p.x, p.z); if (p.y < gy + it.r * 0.5) {
      if (gy < -50) { if (p.y < G.site.y - 60) { this.kill(it); return true; } return false; }
      const sea = G.seaAt(p.x, p.z); if (sea) { G.fx.splash(p, 14, 2.2); G.audio.play('splash', p); if (it.kind !== 'fallen') { this.kill(it); return true; } it.pos.copy(G.site).add(new V(R(-1.2, 1.2), 0.3, -2.3)); it.state = 'free'; it.t = 0; it.thrown = false; return false; }
      if (it.splash) { this.boom(it); return true; }
      if (it.kind === 'sand') { G.fx.sand(p, 10, G.sandHex, 1.2); this.kill(it); return true; }
      p.y = gy + it.r * 0.5; it.vel.y *= -0.38; it.vel.x *= 0.6; it.vel.z *= 0.6; if (Math.abs(it.vel.y) < 0.8) { it.state = 'free'; it.t = 0; it.ttl = it.kind === 'fallen' ? 60 : 30; it.thrown = false; } G.fx.sand(p, 4, G.sandHex, 0.7);
    } return false;
  }
  impact(it, f) { const G = this.G; if (it.splash) { this.boom(it, f); return; } G.foes.hit(f, it.dmg * it.fuse * G.eco.dmg * (it.boost ?? 1), it.pos, it.vel); if (it.kind === 'sand') G.fx.sand(it.pos, 16, G.sandHex, 2); else G.fx.sparkle(it.pos, 6); if (it.kind === 'bottle') G.director.message(it.pos); if (it.kind === 'coco' || SHELLS.includes(it.kind)) { it.vel.multiplyScalar(-0.25); it.vel.y = 3; it.thrown = false; it.t = 0; } else this.kill(it); }
  boom(it, f = null) { const G = this.G, p = it.pos; G.fx.burst(p, 40, { cs: [0xffb040, 0xff6a4a, 0xffe08a, 0x7a4a8a], sp: 5, s: 0.13, k: 1, g: 2, life: 0.8 }); G.fx.ring(p, it.splash * 1.3, it.kind === 'fallen' ? 0xfff0a0 : 0xff9a5a, 0.5); G.audio.play('boom', p); G.shake(0.5); for (const o of G.foes.near(p, it.splash)) G.foes.hit(o, it.dmg * it.fuse * G.eco.dmg * (o === f ? 1 : 0.6), p, it.vel); this.kill(it); }
}
