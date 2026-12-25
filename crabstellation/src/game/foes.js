// Trouble: bandit crabs, thieving gulls, bomb urchins, zappy jellies, and three bosses.
import * as THREE from 'three';
import { toon, glowMat } from '../gfx/common.js';
import { crabGeo, crabMat, gullGeo, gullMat, jellyGeo, jellyMat, urchinGeo, flopGeo, inkyGeo, tentacleGeo, tentacleMat, ufoGeo, chestGeo } from '../gfx/critters.js';
import { Sculpt, ico, M } from '../gfx/geo.js';
import { R, clamp, lerp, damp, smooth, ease, pick, angDiff, fmt } from '../core/math.js';

const V = THREE.Vector3, UP = new V(0, 1, 0);
const DEF = {
  bandit: { hp: 0.9, r: 0.42, pay: 3, geo: () => crabGeo('bandit'), mat: crabMat },
  golden: { hp: 0.1, r: 0.42, pay: 24, geo: () => crabGeo('bandit'), mat: () => { const m = crabMat({ gloss: 2.4, mid: 'emis+=vec3(1.,.66,.15)*.22;' }); m.uniforms.uTint.value.set(2.4, 1.5, 0.3, 1); return m; } },
  gull: { hp: 0.6, r: 0.5, pay: 3, geo: gullGeo, mat: gullMat },
  urchin: { hp: 1.4, r: 0.45, pay: 3, geo: urchinGeo, mat: crabMat },
  jelly: { hp: 1.2, r: 0.45, pay: 4, geo: jellyGeo, mat: jellyMat },
  balloon: { hp: 0.1, r: 0.75, pay: 2, geo: () => { const s = new Sculpt(); s.put(ico(4), M(0, 0, 0, 0, 0, 0, 0.75), 0xbff4ff, [0, 0, 0.1, 1]); return s.build(); }, mat: () => toon('bubble') },
  orb: { hp: 0.01, r: 0.3, pay: 0, geo: () => { const s = new Sculpt(); s.put(ico(3), M(0, 0, 0, 0, 0, 0, 0.2), 0xff7ae8, [0, 0, 1.6, 1]); return s.build(); }, mat: () => toon('shell', { rim: 2 }) },
  flop: { hp: 1, r: 1.7, pay: 0, geo: flopGeo, mat: () => toon('shell', { rim: 0.6 }) },
  inky: { hp: 1, r: 1.8, pay: 0, geo: inkyGeo, mat: () => toon('shell', { rim: 0.9 }) },
  tentacle: { hp: 1, r: 0.7, pay: 4, geo: tentacleGeo, mat: tentacleMat },
  ufo: { hp: 1, r: 2.0, pay: 0, geo: ufoGeo, mat: () => toon('shell', { rim: 1 }) },
};
export const BOSSES = [
  { id: 'flop', name: 'THE FLIP-FLOP', sub: 'Lost sandal. Found grudge.', hint: 'It is dizzy after every slam. Hit it then!' },
  { id: 'inky', name: 'OLD INKY', sub: 'Terror of the tide pools', hint: 'Knock down the tentacles, then hit the head!' },
  { id: 'ufo', name: 'THE SNACK INVADERS', sub: 'They came for the castle', hint: 'Swat their orbs back at them!' },
];

export class Foes {
  constructor(G) {
    this.G = G; this.all = []; this.dead = []; this.pool = {}; this.geo = {}; this.group = new THREE.Group(); G.scene.add(this.group); this.boss = null; this.danger = 0;
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMat({ normal: true, color: 0x2a0a14, frag: 'float r=length(vUv*2.-1.); a=smoothstep(1.,.7,r)*.5+smoothstep(.06,.0,abs(r-.94))*.9; col=mix(vec3(.10,.02,.06),vec3(1.,.25,.15),smoothstep(.10,.0,abs(r-.94)));' })); this.shadow.rotation.x = -Math.PI / 2; this.shadow.visible = false; this.shadow.renderOrder = 11; this.group.add(this.shadow);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 3.2, 1, 28, 1, true), glowMat({ alpha: 0.5, frag: 'float s=sin(vUv.y*40.+uTime*14.)*.5+.5; col=mix(vec3(.5,1.,.7),vec3(.8,1.,1.),s); a=.35+.35*s; a*=smoothstep(0.,.2,vUv.y);' })); this.beam.visible = false; this.beam.renderOrder = 13; this.group.add(this.beam);
  }
  get tough() { const G = this.G; return (1 + 2.1 * Math.log10(1 + G.eco.s.H)) * (1 + 0.55 * G.eco.s.planet); }
  mesh(kind) { const free = (this.pool[kind] ??= []).pop(); if (free) { free.visible = true; return free; } const d = DEF[kind]; this.geo[kind] ??= d.geo(); const m = new THREE.Mesh(this.geo[kind], d.mat()); m.layers.enable(1); m.frustumCulled = false; return m; }
  spawn(kind, pos, o = {}) {
    const d = DEF[kind], hp = o.boss || o.owner ? d.hp : Math.min(d.hp * Math.max(1, this.tough * 0.34), Math.max(d.hp, this.G.eco.dmg * 7)), f = { kind, pos: pos.clone(), vel: new V(), r: d.r, hp, max: hp, pay: d.pay, mesh: this.mesh(kind), t: 0, st: 'go', sT: 0, yaw: 0, flash: 0, seed: R(0, 9), scale: 1, hits: 0, ...o };
    f.target = { type: 'foe', ref: f, pos: f.pos, r: f.r }; f.mesh.position.copy(pos); f.mesh.rotation.set(0, 0, 0); f.mesh.scale.setScalar(f.scale); f.mesh.material.uniforms.uFlash.value = 0; this.group.add(f.mesh); this.all.push(f); return f;
  }
  release(f) { this.group.remove(f.mesh); if (f.extra) this.group.remove(f.extra); (this.pool[f.kind] ??= []).push(f.mesh); f.gone = true; const k = this.all.indexOf(f); if (k >= 0) this.all.splice(k, 1); }
  clear() { for (const f of [...this.all]) this.release(f); for (const f of this.dead) this.release(f); this.dead = []; this.boss = null; this.shadow.visible = this.beam.visible = false; }
  targets(L) { for (const f of this.all) if (!f.safe) L.push(f.target); }
  touch(p, r, set) { for (const f of this.all) { if (f.safe || set?.has(f)) continue; const q = f.r + r; if (f.pos.distanceToSquared(p) < q * q) return f; } return null; }
  near(p, r) { return this.all.filter((f) => !f.safe && f.pos.distanceTo(p) < r + f.r); }
  hit(f, dmg, at, vel) {
    const G = this.G; if (f.gone || f.ko || f.safe) return;
    if (f.kind === 'orb') { this.reflect(f); return; }
    const weak = f.weak ? 2.5 : 1, crit = Math.random() < 0.12 ? 2 : 1; dmg *= weak * crit * (f.armor ?? 1); f.hp -= dmg; f.flash = 1; f.hits++; G.audio.play('hit', f.pos); G.fx.burst(at, 9, { cs: [0xffffff, 0xffe08a, 0xffa04a], sp: 3, s: 0.1, k: 1, g: 1, life: 0.4 }); G.fx.pop((this._p ??= new V()).copy(at).addScaledVector(UP, 0.25), (dmg < 10 ? dmg.toFixed(1) : fmt(dmg)) + (weak * crit > 1 ? '!' : ''), { c: weak * crit > 1 ? 0xffc23a : 0xffffff, s: weak * crit > 1 ? 0.17 : 0.12, life: 0.8 }); G.buzz(18); G.slow(f.boss ? 0.05 : 0.035);
    if (vel && !f.boss && !f.fixed) f.vel.addScaledVector(vel, 0.12 / Math.max(1, vel.length() / 8)); f.onHit?.(f, at);
    if (f.hp <= 0) this.ko(f, vel);
  }
  ko(f, vel) {
    const G = this.G; if (f.kind === 'tentacle') { f.st = 'down'; f.sT = 0; f.safe = true; f.hp = f.max; G.audio.play('ko', f.pos); G.fx.splash(f.pos, 20, 4); this.pay(f); return; }
    if (f.boss) { this.bossDown(f); return; }
    f.ko = true; f.t = 0; const k = this.all.indexOf(f); if (k >= 0) this.all.splice(k, 1); this.dead.push(f); f.vel.set(0, 0, 0); if (vel) f.vel.copy(vel).setLength(4.5); f.vel.y = R(4.5, 6.5); f.vel.x += R(-1, 1); f.spin = R(8, 14) * (Math.random() < 0.5 ? -1 : 1);
    G.audio.play('ko', f.pos); G.fx.sparkle(f.pos, 14, 0xffe08a, 2.4); G.eco.s.kills++; G.eco.comboT = Math.max(G.eco.comboT, 3); this.pay(f); if (f.loot) { G.eco.s.integrity = Math.min(1, G.eco.s.integrity + f.loot); G.fx.pop(f.pos, 'SAVED!', { c: 0x7dffc8, s: 0.18 }); } if (f.kind === 'golden') G.director.golden(f.pos); if (f.kind === 'balloon') G.director.dropChest(f.pos, f.rare); if (f.kind === 'urchin') { G.items.spawn('urchin', f.pos); f.mesh.visible = false; } G.director.on('kill', f.kind);
  }
  pay(f) { if (!f.pay) return; const G = this.G, v = G.eco.reward(f.pay); G.fx.shells(f.pos, 3 + Math.min(9, f.pay), () => {}); G.fx.pop((this._q ??= new V()).copy(f.pos).addScaledVector(UP, 0.5), '+' + fmt(v), { c: 0xffd98a, s: 0.15, delay: 0.15 }); }
  /* ---------------------------------------------------------------- spawners */
  edge(side = Math.random() < 0.5 ? -1 : 1, d = R(17, 23)) { const a = side * R(0.75, 1.25), G = this.G, x = G.site.x + Math.sin(a) * d, z = G.site.z - Math.cos(a) * d; return new V(x, G.groundY(x, z), z); }
  bandits(n) { for (let i = 0; i < n; i++) { const p = this.edge(i % 2 ? 1 : -1); p.y += 0.35; this.spawn('bandit', p, { delay: i * 1.1 }); } this.G.audio.play('warn'); }
  gulls(n) { const G = this.G; for (let i = 0; i < n; i++) this.spawn('gull', new V(G.site.x + R(-26, 26), G.site.y + R(12, 18), G.site.z - R(26, 36)), { delay: i * 1.6, ang: R(0, 6) }); G.audio.play('gull', this.all[this.all.length - 1]?.pos); }
  urchins(n) { for (let i = 0; i < n; i++) { const p = this.edge(undefined, 24); p.y += 0.45; this.spawn('urchin', p, { delay: i * 1.4, scale: 0.75 }); } this.G.audio.play('warn'); }
  jellies(n) { const G = this.G; for (let i = 0; i < n; i++) { const a = R(-0.9, 0.9), d = R(6, 10); this.spawn('jelly', new V(G.site.x + Math.sin(a) * d, G.site.y + R(5, 8), G.site.z - Math.cos(a) * d), { ang: a, scale: 1.1 }); } }
  gold() { const s = Math.random() < 0.5 ? -1 : 1, p = this.edge(s, 13); p.y += 0.35; this.spawn('golden', p, { side: s }); this.G.audio.play('star', p); }
  sendBalloon(rare = 0) { const G = this.G, f = this.spawn('balloon', new V(G.site.x - 20, G.site.y + 4.6, G.site.z - R(6, 9)), { rare }); this.geo.chest ??= chestGeo(false); this.geo.lid ??= chestGeo(true); this.chestM ??= toon('shell'); const g = new THREE.Group(), a = new THREE.Mesh(this.geo.chest, this.chestM), b = new THREE.Mesh(this.geo.lid, this.chestM); b.position.y = 0.42; g.add(a, b); g.scale.setScalar(0.7); f.extra = g; this.group.add(g); return f; }
  fireOrb(from, owner, T = 2.3) { const G = this.G, f = this.spawn('orb', from, { owner, from: from.clone(), T, arc: new V(R(-1.6, 1.6), R(0.4, 1.6), 0) }); G.audio.play('zap', from); return f; }
  reflect(f) { const G = this.G; if (f.back) return; G.audio.play('perfect', f.pos, 8); G.fx.sparkle(f.pos, 14, 0xff9af0, 2.5); G.fx.ring(f.pos, 1, 0xff9af0, 0.4, false); if (f.owner && !f.owner.gone && !f.owner.ko) { f.back = true; f.safe = true; f.from = f.pos.clone(); f.t = 0; f.T = 0.55; G.fx.pop(f.pos, 'RETURN!', { c: 0xffa0f0, s: 0.16 }); } else { G.eco.reward(2); this.release(f); } }
  /* ---------------------------------------------------------------- frame */
  update(dt) {
    const G = this.G; let threat = this.boss ? 1 : 0;
    for (const f of [...this.all]) { if (f.gone) continue; if (f.delay > 0) { f.delay -= dt; f.mesh.visible = false; f.safe = true; if (f.delay <= 0) { f.safe = false; f.mesh.visible = true; } continue; } f.t += dt; f.sT += dt; f.flash = Math.max(0, f.flash - dt * 6); f.mesh.material.uniforms.uFlash.value = f.flash; this[f.kind](f, dt); if (f.kind !== 'golden' && f.kind !== 'balloon') threat = Math.max(threat, 0.4); }
    for (let i = this.dead.length - 1; i >= 0; i--) { const f = this.dead[i]; f.t += dt; f.vel.y -= 13 * dt; f.pos.addScaledVector(f.vel, dt); f.mesh.position.copy(f.pos); f.mesh.rotation.x += f.spin * dt; f.mesh.rotation.z += f.spin * 0.6 * dt; f.mesh.scale.setScalar(f.scale * clamp((1.5 - f.t) * 2)); f.mesh.material.uniforms.uFlash.value = clamp(0.5 - f.t); if (f.extra) f.extra.visible = false; if (f.t > 1.5) { if (f.extra) this.group.remove(f.extra); this.group.remove(f.mesh); f.gone = true; (this.pool[f.kind] ??= []).push(f.mesh); this.dead.splice(i, 1); } }
    this.danger = damp(this.danger, threat, 1.5, dt);
  }
  face(f, dx, dz, k, dt, back = 1) { const y = Math.atan2(-dx * back, -dz * back); f.yaw += angDiff(y, f.yaw) * (1 - Math.exp(-k * dt)); f.mesh.rotation.y = f.yaw; }
  ground(f, h = 0.35) { f.pos.y = damp(f.pos.y, this.G.groundY(f.pos.x, f.pos.z) + h, 16, 1 / 60); f.mesh.position.set(f.pos.x, f.pos.y - h, f.pos.z); }
  walk(f, tx, tz, sp, dt) { const dx = tx - f.pos.x, dz = tz - f.pos.z, d = Math.hypot(dx, dz); if (d > 0.02) { const s = Math.min(d, sp * dt); f.pos.x += (dx / d) * s; f.pos.z += (dz / d) * s; } f.pos.addScaledVector(f.vel, dt); f.vel.multiplyScalar(Math.exp(-6 * dt)); this.face(f, dx, dz, 9, dt); return d; }
  bandit(f, dt) {
    const G = this.G, c = G.castle, cp = c.group.position; f.gx ??= (f.pos.x > G.site.x ? 1 : -1) * R(0.5, 1.6 + Math.min(4, c.R * 0.4)); const gz = cp.z + Math.max(0.6, c.foot * 0.9);
    if (f.st === 'go') { if (this.walk(f, cp.x + f.gx, gz, 2.3, dt) < 0.35) { f.st = 'dig'; f.sT = 0; } }
    else if (f.st === 'dig') { f.mesh.rotation.z = Math.sin(f.t * 26) * 0.14; if (Math.random() < dt * 14) G.fx.sand(f.pos, 3, G.sandHex, 1.4); if (f.sT > 1.7) { f.mesh.rotation.z = 0; f.loot = G.hurt(0.09, f.pos); f.st = 'flee'; f.away = this.edge(Math.sign(f.gx), 26); f.lump = G.items.mesh('sand'); f.lump.scale.setScalar(1.5); this.group.add(f.lump); f.extra = f.lump; } }
    else if (this.walk(f, f.away.x, f.away.z, 2.9, dt) < 0.6) { this.release(f); return; }
    this.ground(f); if (f.extra) f.extra.position.set(f.pos.x, f.pos.y + 0.42, f.pos.z);
  }
  golden(f, dt) { const G = this.G; f.wp ??= [...Array(5)].map((_, i) => new V(G.site.x + f.side * lerp(9, -14, i / 4) + R(-1, 1), 0, G.site.z - R(4.6, 9))); const w = f.wp[0]; if (!w) { this.release(f); return; } if (this.walk(f, w.x, w.z, 4.1, dt) < 0.5) f.wp.shift(); this.ground(f); f.mesh.position.y += Math.abs(Math.sin(f.t * 9)) * 0.12; if (Math.random() < dt * 22) G.fx.spawn({ x: f.pos.x, y: f.pos.y, z: f.pos.z, c: 0xffe27a, s: 0.12, k: 1, g: 0.5, life: 0.7, vx: R(-0.5, 0.5), vy: R(0, 1), vz: R(-0.5, 0.5) }); }
  gull(f, dt) {
    const G = this.G, p = f.pos, prev = (f.pv ??= new V()).copy(p); const c = G.altar.center(this._a ??= new V());
    if (f.st === 'go') { f.ang += dt * 0.75; const rr = 6.5 + Math.sin(f.seed) * 1.5, tx = G.site.x + Math.sin(f.ang) * rr, tz = G.site.z - 8 + Math.cos(f.ang) * rr * 0.55, ty = G.site.y + 5.4 + Math.sin(f.t * 0.9 + f.seed) * 0.7, k = 1 - Math.exp(-dt * 1.1); p.x += (tx - p.x) * k; p.y += (ty - p.y) * k; p.z += (tz - p.z) * k; if (f.sT > 4.5 + (f.seed % 3)) { f.st = 'dive'; f.sT = 0; f.from = p.clone(); G.audio.play('gull', p); } }
    else if (f.st === 'dive') { const t = clamp(f.sT / 1.7), e = t * t * (1.6 - 0.6 * t); p.lerpVectors(f.from, c, e); if (t >= 1) { f.st = 'flee'; f.sT = 0; if (G.shield > 0.5) { this.hit(f, 99, p, new V(0, 4, -6)); return; } G.hurt(0.05, p); G.fx.sand(p, 14, G.sandHex, 2); const a = G.altar; if (a.i > 0) { a.i--; const m = a.parts[a.i]; m.on = false; m.layers.disable(1); a.mark(); G.fx.pop(p, 'STOLEN!', { c: 0xff8a78, s: 0.16 }); } } }
    else { p.y += dt * 4.5; p.z -= dt * 9; p.x += Math.sin(f.seed) * dt * 5; if (f.sT > 3.4) { f.st = 'go'; f.sT = 0; if (++f.raids > 1 || (f.raids ??= 1) > 1) { this.release(f); return; } } }
    p.addScaledVector(f.vel, dt); f.vel.multiplyScalar(Math.exp(-4 * dt)); f.mesh.position.copy(p); const dx = p.x - prev.x, dz = p.z - prev.z; if (dx * dx + dz * dz > 1e-6) this.face(f, dx, dz, 6, dt); f.mesh.rotation.x = damp(f.mesh.rotation.x, f.st === 'dive' ? 0.5 : f.st === 'flee' ? -0.4 : 0, 5, dt);
  }
  urchin(f, dt) { const G = this.G, cp = G.castle.group.position, gz = cp.z + G.castle.foot * 0.85; const d = this.walk(f, cp.x, gz, 3.1, dt); this.ground(f, 0.45); f.mesh.position.y = f.pos.y + Math.abs(Math.sin(f.t * 5)) * 0.2; f.mesh.rotation.x = f.t * 7; if (d < 0.7) { G.hurt(0.13, f.pos); G.fx.burst(f.pos, 34, { cs: [0xffb040, 0xff6a4a, 0x9a5aff], sp: 5, s: 0.14, k: 1, g: 2 }); G.audio.play('boom', f.pos); this.release(f); } }
  jelly(f, dt) { const G = this.G, near = G.site; const d = 2.4 + Math.sin(f.seed) * 0.6, a = f.ang + Math.sin(f.t * 0.3 + f.seed) * 0.3; const tx = near.x + Math.sin(a) * d, tz = near.z - Math.cos(a) * d, ty = near.y + 1.75 + Math.sin(f.t * 1.3 + f.seed) * 0.25, k = 1 - Math.exp(-dt * (f.t < 3 ? 0.25 : 0.4)); f.pos.x += (tx - f.pos.x) * k; f.pos.y += (ty - f.pos.y) * k; f.pos.z += (tz - f.pos.z) * k; f.pos.addScaledVector(f.vel, dt); f.vel.multiplyScalar(Math.exp(-3 * dt)); f.mesh.position.copy(f.pos); f.mesh.scale.setScalar(f.scale * (1 + Math.sin(f.t * 3) * 0.06)); if (f.t > 9 && f.sT > 3.5) { f.sT = 0; const from = f.pos.clone(), to = G.altar.center(new V()); for (let i = 0; i < 12; i++) G.fx.spawn({ x: lerp(from.x, to.x, i / 11) + R(-0.1, 0.1), y: lerp(from.y, to.y, i / 11) + R(-0.1, 0.1), z: lerp(from.z, to.z, i / 11), c: 0x9affff, s: 0.16, k: 1, g: 0, life: 0.35 }); G.audio.play('zap', from); G.hurt(0.035, to); } }
  balloon(f, dt) { const G = this.G; f.pos.x += dt * 1.5; f.pos.y = G.site.y + 4.3 + Math.sin(f.t * 0.9) * 0.35; f.mesh.position.copy(f.pos); f.mesh.scale.set(1 + Math.sin(f.t * 2) * 0.03, 1 - Math.sin(f.t * 2) * 0.03, 1); f.extra.position.set(f.pos.x, f.pos.y - 1.3, f.pos.z); f.extra.rotation.y = f.t * 0.6; if (f.pos.x > G.site.x + 24) this.release(f); }
  orb(f, dt) { const G = this.G, t = f.t / f.T; if (f.back) { if (f.owner.gone) { this.release(f); return; } f.pos.lerpVectors(f.from, f.owner.pos, clamp(t)); if (t >= 1) { this.hit(f.owner, G.eco.dmg * 6, f.pos, null); G.fx.ring(f.pos, 2.4, 0xff9af0, 0.5, false); this.release(f); return; } } else { const to = (f.to ??= new V()).copy(G.player.eye); to.y -= 0.2; f.pos.lerpVectors(f.from, to, t).addScaledVector(f.arc, Math.sin(Math.PI * clamp(t))); if (f.pos.distanceTo(to) < 0.55 || t >= 1) { if (G.shield > 0.4) { this.reflect(f); return; } G.hurtPlayer(f.pos); this.release(f); return; } } f.mesh.position.copy(f.pos); f.mesh.rotation.set(f.t * 5, f.t * 7, 0); f.mesh.scale.setScalar(1 + Math.sin(f.t * 20) * 0.12); if (Math.random() < dt * 40) G.fx.spawn({ x: f.pos.x, y: f.pos.y, z: f.pos.z, c: 0xff9af0, s: 0.12, k: 1, g: 0, life: 0.4 }); }
  /* ---------------------------------------------------------------- bosses */
  startBoss(k) {
    const G = this.G, i = (k + G.eco.s.planet) % 3, B = BOSSES[i], hp = Math.min(15 * Math.pow(this.tough, 1.12) * (1 + 0.3 * k), G.eco.dmg * (22 + 8 * k)), at = new V(G.site.x + (i === 2 ? 0 : -4), G.site.y + 40, G.site.z - 11); for (const f of [...this.all]) if (!f.boss) this.release(f);
    const f = this.spawn(B.id, at, { boss: true, idx: k, ...B, hp, max: hp, st: 'in', safe: true, scale: B.id === 'ufo' ? 1 : 1 }); this.boss = f; if (B.id === 'inky') { f.pos.y = G.site.y - 5; f.arms = [[-3.6, -5.5], [4.2, -6], [-7.6, -9.5]].map(([x, z], n) => { const y = G.groundY(G.site.x + x, G.site.z + z); return this.spawn('tentacle', new V(G.site.x + x, y + 2.2, G.site.z + z), { gy: y, hp: hp * 0.1, max: hp * 0.1, st: 'up', sT: -n * 1.3, fixed: true, scale: 0.72, owner: f }); }); } G.audio.play('warn'); return f;
  }
  bossDown(f) { const G = this.G; f.ko = true; f.safe = true; f.st = 'die'; f.sT = 0; this.shadow.visible = this.beam.visible = false; for (const a of f.arms ?? []) if (!a.gone) this.release(a); for (const o of [...this.all]) if (o.kind === 'orb') this.release(o); G.slow(0.6); G.audio.play('blast', f.pos); }
  dying(f, dt) { const G = this.G; f.mesh.rotation.z = Math.sin(f.sT * 50) * 0.12; f.flash = 0.4 + Math.sin(f.sT * 40) * 0.4; if (Math.random() < dt * 22) { const p = f.pos.clone().add(new V(R(-1.6, 1.6), R(-1, 1.4), R(-1, 1.4))); G.fx.burst(p, 16, { cs: [0xffe08a, 0xff8a4a, 0xffffff], sp: 4, s: 0.16, k: 1, g: 1, life: 0.6 }); G.audio.play('hit', p); } if (f.sT > 1.7) { G.fx.confetti(f.pos, 110, 8); G.fx.ring(f.pos, 7, 0xffe08a, 0.9, false); G.audio.play('boom', f.pos); G.shake(1); this.boss = null; this.release(f); G.director.bossDown(f); } }
  flop(f, dt) {
    const G = this.G, gy = G.site.y; if (f.st === 'die') { this.dying(f, dt); return; } const sh = this.shadow, land = (hurt) => { G.shake(0.7); G.audio.play('boom', f.pos); G.fx.sand(f.pos, 40, G.sandHex, 4); G.fx.ring(new V(f.pos.x, G.groundY(f.pos.x, f.pos.z) + 0.1, f.pos.z), 4.5, 0xffd9a0, 0.6); if (hurt) G.hurt(0.1, f.pos); };
    const H = 1.35, gAt = (x, z) => G.groundY(x, z) + H; if (f.st === 'in') { f.to ??= f.pos.clone(); const t = clamp(f.sT / 1.4); f.pos.y = lerp(gy + 40, gAt(f.pos.x, f.pos.z), t * t); if (t >= 1) { f.st = 'dizzy'; f.sT = 0.8; f.safe = false; land(0); f.n = 0; } }
    else if (f.st === 'dizzy') { f.weak = true; f.mesh.rotation.z = Math.sin(f.t * 9) * 0.10; if (Math.random() < dt * 9) G.fx.spawn({ x: f.pos.x + Math.sin(f.t * 5) * 1.2, y: f.pos.y + 1.6, z: f.pos.z + Math.cos(f.t * 5) * 0.8, c: 0xffe27a, s: 0.26, k: 1, g: 0, life: 0.5 }); if (f.sT > 2.7) { f.weak = false; f.st = 'hop'; f.sT = 0; f.from = f.pos.clone(); f.n = 0; f.to = this.hopTo(f); } }
    else if (f.st === 'hop') { const big = f.n >= 2, T = big ? 1.9 : 0.85, t = clamp(f.sT / T); f.pos.lerpVectors(f.from, f.to, big ? clamp(t * 1.6) : t); const y0 = lerp(f.from.y, f.to.y, t); f.pos.y = y0 + (big ? (t < 0.75 ? ease.outCubic(t / 0.75) : 1 - ease.inCubic((t - 0.75) / 0.25)) * 7 : Math.sin(t * Math.PI) * 2.2); f.mesh.rotation.z = Math.sin(t * Math.PI) * 0.25 * Math.sign(f.to.x - f.from.x + 0.01); sh.visible = big; if (big) { sh.position.set(f.to.x, G.groundY(f.to.x, f.to.z) + 0.08, f.to.z); sh.scale.setScalar(2.4 * (0.5 + 0.5 * t)); } if (t >= 1) { sh.visible = false; if (big) { land(1); f.st = 'dizzy'; f.sT = 0; } else { land(0); f.n++; f.from.copy(f.pos); f.to = this.hopTo(f, f.n >= 2); f.sT = 0; } } }
    f.mesh.position.set(f.pos.x, f.pos.y, f.pos.z); this.face(f, G.site.x - f.pos.x, G.site.z - f.pos.z, 3, dt);
  }
  hopTo(f, big) { const G = this.G, cp = G.castle.group.position; const x = big ? cp.x + (f.pos.x > cp.x ? 1 : -1) * (1.6 + G.castle.R * 0.5) : G.site.x + (Math.random() < 0.5 ? -1 : 1) * R(3, 6.5), z = big ? Math.min(G.site.z - 5.5, cp.z + G.castle.foot * 0.8) : G.site.z - R(7, 11); return new V(x, G.groundY(x, z) + 1.35, z); }
  inky(f, dt) {
    const G = this.G; if (f.st === 'die') { this.dying(f, dt); f.pos.y -= dt; f.mesh.position.copy(f.pos); f.mesh.position.y -= 1.9; return; } const gy = G.groundY(f.pos.x, f.pos.z); if (f.st === 'in') { f.pos.x = G.site.x - 6.5; f.pos.z = G.site.z - 10.5; const t = ease.outCubic(clamp(f.sT / 2.2)); f.pos.y = lerp(gy - 4, gy + 1.9, t); if (Math.random() < dt * 20) G.fx.splash(new V(f.pos.x + R(-2, 2), gy + 0.2, f.pos.z + R(-1, 2)), 6, 3); if (f.sT > 2.2) { f.st = 'fight'; f.sT = 0; f.safe = false; } }
    const down = f.arms.every((a) => a.st === 'down'); if (f.st === 'fight') { f.armor = down ? 1 : 0.35; if (down) { f.st = 'dizzy'; f.sT = 0; f.weak = true; f.armor = 1; G.toast('Now! Hit the head!'); } else if (f.sT > 4.2) { f.sT = 0; this.fireOrb(f.pos.clone().add(new V(0, 0.4, 1.4)), f, 2.6); } } else if (f.st === 'dizzy') { if (Math.random() < dt * 9) G.fx.spawn({ x: f.pos.x + Math.sin(f.t * 5) * 1.6, y: f.pos.y + 2.2, z: f.pos.z + Math.cos(f.t * 5), c: 0xffe27a, s: 0.3, k: 1, g: 0, life: 0.5 }); if (f.sT > 7) { f.st = 'fight'; f.sT = 0; f.weak = false; for (const a of f.arms) { a.st = 'up'; a.sT = -R(0, 1.5); a.safe = false; } } }
    f.mesh.position.set(f.pos.x, f.pos.y - 1.9 + Math.sin(f.t * 1.6) * 0.12, f.pos.z); f.mesh.rotation.z = f.st === 'dizzy' ? Math.sin(f.t * 7) * 0.14 : Math.sin(f.t) * 0.03; this.face(f, G.site.x - f.pos.x, G.site.z - f.pos.z, 3, dt);
  }
  tentacle(f, dt) { const G = this.G, u = f.mesh.material.uniforms.uSlam; f.k = damp(f.k ?? 0, f.st === 'down' ? 0 : 1, 3, dt); f.mesh.position.set(f.pos.x, f.gy - 5 * (1 - f.k) - 0.1, f.pos.z); f.mesh.scale.setScalar(f.scale); const cp = G.castle.group.position; this.face(f, cp.x - f.pos.x, cp.z + G.castle.foot - f.pos.z, 2, dt, -1); if (f.st === 'up') { u.value = damp(u.value, f.sT > 3.1 ? -0.35 : 0, 6, dt); if (f.sT > 3.9) { f.st = 'slam'; f.sT = 0; } } else if (f.st === 'slam') { u.value = Math.min(1, u.value + dt * 6); if (u.value >= 1 && !f.did) { f.did = true; G.hurt(0.05, f.pos); G.shake(0.35); G.audio.play('boom', f.pos); } if (f.sT > 0.9) { f.st = 'up'; f.sT = R(-1, 0.4); f.did = false; } } else u.value = damp(u.value, 0, 4, dt); }
  ufo(f, dt) {
    const G = this.G; if (f.st === 'die') { f.pos.y -= dt * 2; f.mesh.position.copy(f.pos); this.dying(f, dt); return; } const bx = G.site.x + Math.sin(f.t * 0.45) * 5, by = G.site.y + 5.2 + Math.sin(f.t * 1.1) * 0.5, bz = G.site.z - 6.2 + Math.cos(f.t * 0.45) * 1.2;
    if (f.st === 'in') { const t = ease.outCubic(clamp(f.sT / 2)); f.pos.set(bx, lerp(G.site.y + 40, by, t), bz); if (f.sT > 2) { f.st = 'fight'; f.sT = 0; f.safe = false; f.n = 0; } }
    else if (f.st === 'fight') { f.pos.lerp(this._b?.set(bx, by, bz) ?? (this._b = new V(bx, by, bz)), 1 - Math.exp(-3 * dt)); f.weak = false; if (f.sT > 2) { f.sT = 0; this.fireOrb(f.pos.clone().add(new V(0, -0.4, 0.6)), f); if (++f.n >= 4) { f.st = 'beam'; f.n = 0; f.sT = 0; f.h0 = f.hits; G.toast('It is stealing the castle! Hit it!'); } } }
    else { const cp = G.castle.group.position, top = cp.y + Math.min(G.castle.topY, 5); f.pos.lerp(this._b.set(cp.x, Math.max(by, top + 3.5), cp.z + (G.summit.on ? 0 : G.castle.R * 0.6)), 1 - Math.exp(-2 * dt)); f.weak = true; const b = this.beam; b.visible = true; const L = f.pos.y - cp.y; b.position.set(f.pos.x, cp.y + L / 2, f.pos.z); b.scale.set(1, L, 1); G.eco.hurt(0.03 * dt); if (Math.random() < dt * 20) G.fx.spawn({ x: f.pos.x + R(-1, 1), y: cp.y + 0.5, z: f.pos.z + R(-1, 1), c: G.sandHex, s: 0.1, g: -5, vy: 2, life: 1.2 }); if (f.hits - f.h0 >= 4 || f.sT > 6) { b.visible = false; f.st = 'fight'; f.sT = 0; } }
    f.mesh.position.copy(f.pos); f.mesh.rotation.y = f.t * 0.8; f.mesh.rotation.z = Math.sin(f.t * 1.7) * 0.08;
  }
}
