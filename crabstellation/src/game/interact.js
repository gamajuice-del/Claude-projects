// Turns intent into action. Real hands: grab, let go, throw, punch, clap, push, shield.
// No hands in view: whatever you look at, tap, knock or point at, the nearest free claw does.
import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';
import { KIND } from './items.js';

const V = THREE.Vector3;
const DWELL = { panel: 0.75, item: 0.4, foe: 0.22, use: 0.8, altar: 0.35 };
export class Interact {
  constructor(G) {
    this.G = G; this.L = []; this.dwell = 0; this.focus = null; this.key = null; this.cool = 0; this.onAltar = false; this.queue = []; this.hold = false; this.holdT = 0; this.blastCool = 0; this.clapCool = 0; this.charge = 0; this.wasDist = 9; this.gaze = null; this.lastAct = -9; this.active = false; this.v = new V(); this.w = new V();
  }
  list() { const L = this.L, G = this.G; L.length = 0; G.altar.targets(L); G.items.targets(L); G.foes.targets(L); for (const u of G.uses) if (u.on()) L.push(u); return L; }
  /** Best thing along a ray. tip: also accept things the claw is physically touching. */
  pick(ray, { tip = null, tol = 0.05, skip = null } = {}) {
    let best = null, bs = 1e9; const v = this.v;
    for (const p of this.G.ui.panels) { const h = p.hit(ray); if (h && h.btn) { best = { type: 'panel', pos: h.point, dist: h.dist, btn: h.btn, panel: p, key: p.id + h.btn.id }; bs = -0.2; } else if (h && h.dist < 4 && bs > 0.02) { best = { type: 'wall', pos: h.point, dist: h.dist, key: null }; bs = 0.02; } }
    const wall = best && !tip ? best.dist + 0.1 : 1e9; // nothing behind a panel can be picked through it
    for (const t of this.list()) {
      if (skip && skip(t)) continue; v.subVectors(t.pos, ray.origin); const d = v.length(); if (d < 0.05 || d > wall) continue; const c = v.dot(ray.direction) / d; if (c < 0.3 && !tip) continue;
      const a = Math.max(0, Math.acos(clamp(c, -1, 1)) - Math.atan(t.r / d)); let s = a + d * 0.0012 + (t.type === 'altar' ? 0.03 : t.type === 'foe' ? -0.02 : 0); if (a > tol) s = 1e9; if (tip && t.type !== 'altar') { const q = tip.distanceTo(t.pos) - t.r; if (q < 0.2) s = Math.min(s, -0.1 + q * 0.2); }
      if (s < bs) { bs = s; best = { type: t.type, pos: t.pos, dist: d, ref: t.ref, t, key: t.ref ?? t }; }
    } return best;
  }
  /* ------------------------------------------------------------ instinct */
  /** One tap of intent along a ray, from a finger, a headset knock, a gamepad or a long look. */
  act(ray, how = 'tap') {
    const G = this.G, P = G.player, hit = this.pick(ray, { tol: how === 'tap' ? 0.07 : 0.05 }); this.active = true; this.lastAct = G.now; if (!hit) { if (ray.direction.y < -0.12) this.dig(ray); return null; }
    if (hit.type === 'panel') { this.press(hit); return hit; } if (hit.type === 'wall') return hit;
    if (hit.type === 'altar') { this.build(how === 'gaze' ? 1 : G.altar.quality(0.03)); return hit; }
    if (hit.type === 'item') { const c = P.freeClaw(); if (!c) return hit; const it = hit.ref; it.state === 'free' && (it.ttl += 5); P.task(c, () => it.pos, () => { if (!it.dead && it.state !== 'held') this.take(c, it); }, { d: 0.16, back: 0.22 }); return hit; }
    if (hit.type === 'foe') { this.attack(hit.ref); return hit; }
    if (hit.type === 'use') { const c = P.freeClaw(false), u = hit.t; if (c) P.task(c, () => u.pos, () => u.on() && u.use(c), { d: 0.15 }); else u.use(null); } return hit;
  }
  build(q) {
    const G = this.G, P = G.player; let c = P.holding((h) => h.place > 0 && h.kind !== 'sand') ?? P.holding((h) => h.place > 0) ?? P.freeClaw(); if (!c) { if (this.queue.length < 2) this.queue.push(q); return; }
    const other = P.claws[1 - c.i], fuse = c.held && c.held.kind !== 'sand'; if (!c.held) { const it = G.items.scoop(c); it.pop = 1; } if (fuse) { c.held.fuse = Math.max(c.held.fuse, 1.5); void other; } P.task(c, () => G.altar.slot(this.w), () => { const it = c.held; if (it) { G.altar.place(it, q); G.items.kill(it); } }, { d: 0.13, back: 0.17, open: 0.22, close: 0.8 });
  }
  attack(f) {
    const G = this.G, P = G.player, d = f.pos.distanceTo(P.eye), held = P.holding((h) => h.dmg > 0);
    if (d < 3.4 && !f.boss) { const c = P.freeClaw(false); if (!c) return; P.task(c, () => f.pos, () => { if (f.gone || f.ko) return; const dir = new V().subVectors(f.pos, P.eye).setY(0).normalize().multiplyScalar(9); G.foes.hit(f, G.eco.dmg * 1.5, c.tip, dir); G.fx.ring(f.pos, 0.8, 0xffffff, 0.25, false); }, { d: 0.12, back: 0.24, open: 0.05, close: 0.05, style: 'punch' }); return; }
    const c = held ?? P.freeClaw(); if (!c) return; if (!c.held) G.items.scoop(c); const it = c.held; const aim = () => { const T = clamp(d / 15, 0.12, 1.6); return this.w.copy(f.pos).addScaledVector(f.vel, T * 0.5); };
    P.task(c, () => f.pos, () => { if (it.by === c) G.items.launch(it, c.tip, null, aim(), 15); }, { d: 0.12, back: 0.26, open: 0.2, close: 0.95, style: 'punch' });
  }
  take(c, it) { const G = this.G; if (it.kind === 'bottle') { G.director.message(it.pos); G.items.kill(it); return; } if (it.kind === 'fallen' && !it.claimed) { it.claimed = true; G.director.caught(it); } G.items.give(c, it); it.pop = 1; }
  dig(ray) { const G = this.G, P = G.player, c = P.freeClaw(false), k = (G.player.gy - ray.origin.y) / ray.direction.y; if (!c || k > 9 || k < 0) return; const p = ray.origin.clone().addScaledVector(ray.direction, k); p.y = G.groundY(p.x, p.z); if (p.y < -50) return; P.task(c, () => p, () => { G.fx.sand(p, 12, G.sandHex, 1.6); G.audio.play('scoop', p); G.director.dug(p); }, { d: 0.12, back: 0.2 }); }
  press(hit) { const G = this.G; if (!hit.btn.on) { G.audio.play('nope'); return; } const c = G.player.freeClaw(false); if (c && !c.hand) G.player.task(c, () => hit.pos, null, { d: 0.09, back: 0.2, open: 0.05, close: 0.05 }); G.buzz(10); hit.btn.cb(); hit.panel.dirty = true; hit.panel.next = 0; }
  /* ------------------------------------------------------------ real hands */
  handEvents(c, h, dt) {
    const G = this.G, items = G.items; if (c.stun > 0) c.stun -= dt;
    for (const e of G.hands.drain(h)) {
      if (e.type === 'grab') { this.active = true; if (c.held) continue; const hit = c.hover; G.claws.units[c.i].snap = 1; if (hit?.type === 'panel') { this.press(hit); continue; } if (hit?.type === 'item') { this.take(c, hit.ref); continue; } if (hit?.type === 'use') { hit.t.use(c); continue; } if (hit?.type === 'foe' && hit.dist < 3.2) { G.foes.hit(hit.ref, G.eco.dmg * 1.3, hit.pos, c.vel); continue; } if (c.ray.direction.y < 0.12 || hit?.type === 'altar') { items.scoop(c); continue; } G.audio.play('snap', c.tip); }
      else if (e.type === 'release') { if (!c.held) continue; this.letGo(c, e.vel); }
    }
    // a fast claw is a fist
    const sp = c.vel.length(); if (sp > 3.1 && c.cool <= 0) { const f = G.foes.touch(c.tip, 0.42) ?? this.sweep(c); if (f) { c.cool = 0.22; G.foes.hit(f, G.eco.dmg * clamp(sp / 4, 1, 2.6), f.pos, c.vel); G.fx.ring(f.pos, 0.9, 0xffffff, 0.25, false); G.claws.units[c.i].snap = 1; } }
  }
  sweep(c) { for (const f of this.G.foes.all) if (!f.safe && f.pos.distanceTo(this.G.player.eye) < 3.1) { const v = this.v.subVectors(f.pos, this.G.player.eye); if (v.normalize().dot(c.ray.direction) > 0.93) return f; } return null; }
  letGo(c, vel) {
    const G = this.G, it = c.held, v = this.v.set(vel[0], vel[1], vel[2]).multiplyScalar(2), sp = v.length(), near = G.altar.over(c.tip) || c.hover?.type === 'altar';
    // The altar often sits between you and a raider: a forward flick at a foe is a throw, a gentle release is a brick.
    let foe = false; if (sp > 1.25 && v.dot(G.player.dir) > sp * 0.35) { const d = new V().copy(v).divideScalar(sp).multiplyScalar(0.62).addScaledVector(G.player.dir, 0.38).normalize(); foe = G.foes.all.some((f) => !f.safe && this.w.subVectors(f.pos, c.tip).normalize().dot(d) > 0.84); }
    if (foe) { this.throwIt(c, v, sp); return; }
    if (it.place > 0 && near && sp < 3.4) { G.altar.place(it, G.altar.quality(0.075)); G.items.kill(it); G.claws.units[c.i].glow = 1; return; }
    if (sp > 1.7) { this.throwIt(c, v, sp); return; }
    if (it.kind === 'sand') { G.items.launch(it, c.tip, v); return; } G.items.launch(it, c.tip, v); it.thrown = false;
  }
  // Throws are read generously: direction is mostly the hand, a little the eyes, and it bends toward a sensible target.
  throwIt(c, v, sp) {
    const G = this.G, it = c.held, dir = new V().copy(v).normalize().multiplyScalar(0.62).addScaledVector(G.player.dir, 0.38).normalize(); let best = null, bs = 0.84; for (const f of G.foes.all) { if (f.safe) continue; const k = this.w.subVectors(f.pos, c.tip).normalize().dot(dir); if (k > bs) { bs = k; best = f; } }
    const speed = clamp(sp * 2.1, 9, 24); if (best) { const T = best.pos.distanceTo(c.tip) / speed; G.items.launch(it, c.tip, null, this.w.copy(best.pos).addScaledVector(best.vel, T), speed); } else { const ct = G.castle.group.position, k = this.w.set(ct.x, G.site.y + Math.min(3, G.castle.topY * 0.6), ct.z).sub(c.tip); if (!G.summit.on && k.clone().normalize().dot(dir) > 0.9) G.items.launch(it, c.tip, null, k.add(c.tip), speed); else G.items.launch(it, c.tip, dir.multiplyScalar(speed)); } it.boost = clamp(sp / 5, 1, 2);
  }
  fuse() { const G = this.G, [a, b] = G.player.claws, x = a.held, y = b.held; if (!x || !y || a.task || b.task || a.tip.distanceTo(b.tip) > 0.34) return; const s = x.kind === 'sand' ? [a, b] : y.kind === 'sand' ? [b, a] : null; if (!s) return; const o = s[1].held; if (o.fuse > 1.5 || o.kind === 'bottle') return; G.items.kill(s[0].held); o.fuse = 2; o.place = Math.max(o.place, 1); o.pop = 1; o.t = 0; o.mesh.material.uniforms.uTint.value.set(1.35, 1.2, 0.9, 1); const p = o.pos.clone(); G.fx.sparkle(p, 22, 0x9affea, 2.2); G.fx.ring(p, 0.8, 0x7df0dc, 0.4, false); G.fx.pop(p.clone().setY(p.y + 0.2), 'FUSED x2', { c: 0x7df0dc, s: 0.15 }); G.audio.play('perfect', p, 7); G.buzz(40); G.director.on('fuse'); }
  gestures(dt) {
    const G = this.G, P = G.player, [a, b] = P.claws; this.blastCool = Math.max(0, this.blastCool - dt); this.clapCool = Math.max(0, this.clapCool - dt); let sh = 0;
    if (a.hand && b.hand && !a.held && !b.held) {
      const up = (c) => c.open > 0.5 && c.pos.y > P.eye.y - 0.42 && G.claws.units[c.i].palmDir.dot(P.dir) > 0.25; const d = a.tip.distanceTo(b.tip), close = this.wasDist - d; if (up(a) && up(b) && d > 0.28) sh = 1;
      if (d < 0.36 && close / Math.max(dt, 1e-3) > 2.6 && this.clapCool <= 0) this.clap(a.tip.clone().lerp(b.tip, 0.5));
      const push = (a.vel.dot(P.dir) + b.vel.dot(P.dir)) / 2; if (d < 0.62 && this.blastCool <= 0) { if (push > 2.4 && this.charge > 0.35) this.blast(); else if (push < 1) { this.charge = Math.min(1, this.charge + dt * 1.6); if (this.charge > 0.2 && Math.random() < dt * 40) { const m = this.w.copy(a.tip).lerp(b.tip, 0.5); G.fx.spawn({ x: m.x, y: m.y, z: m.z, vx: (Math.random() - 0.5), vy: (Math.random() - 0.5), vz: (Math.random() - 0.5), c: 0x7df0ff, s: 0.12, k: 1, g: 0, life: 0.3 }); } } } else this.charge = Math.max(0, this.charge - dt * 1.4); this.wasDist = d;
    } else { this.wasDist = 9; this.charge = 0; }
    if (this.hold && this.holdT > 0.28) sh = 1; if (G.waveT > 0 && !(a.hand && b.hand) && G.mode === 'vr' && P.dir.y > -0.25) sh = 1; // no hands visible: the crab braces by itself
    if (sh && G.shield < 0.1) G.audio.play('shield'); G.shield = damp(G.shield, sh, sh ? 12 : 7, dt); P.shieldK = a.hand && b.hand ? 0 : G.shield;
  }
  clap(p) { const G = this.G; this.clapCool = 1.2; G.audio.play('clap', p); G.fx.ring(p, 5, 0xffffff, 0.45, true); G.fx.sparkle(p, 14, 0xffffff, 3); G.buzz(30); for (const f of G.foes.near(p, 4.5)) G.foes.hit(f, G.eco.dmg * 0.5, f.pos, new V().subVectors(f.pos, p).setLength(7)); }
  blast() {
    const G = this.G, P = G.player; if (this.blastCool > 0) return false; this.blastCool = 7; this.charge = 0; const o = P.eye.clone(), d = P.dir.clone(); G.audio.play('blast'); G.shake(0.6); G.buzz(80); for (let i = 0; i < 70; i++) { const s = 6 + Math.random() * 14; G.fx.spawn({ x: o.x + d.x * 0.7, y: o.y - 0.25 + d.y * 0.7, z: o.z + d.z * 0.7, vx: d.x * s + (Math.random() - 0.5) * 5, vy: d.y * s + (Math.random() - 0.5) * 4, vz: d.z * s + (Math.random() - 0.5) * 5, c: i % 3 ? 0x8ff0ff : 0xffffff, s: 0.26, k: i % 2, g: 1, life: 0.8 }); }
    for (let k = 1; k < 5; k++) G.fx.ring(o.clone().addScaledVector(d, k * 1.9), 0.6 + k * 0.5, 0x8ff0ff, 0.35 + k * 0.08, false); for (const f of [...G.foes.all]) { if (f.safe) continue; const v = this.w.subVectors(f.pos, o), L = v.length(); if (L < 22 && v.divideScalar(L).dot(d) > 0.8) G.foes.hit(f, G.eco.dmg * 5, f.pos, d.clone().multiplyScalar(14)); } return true;
  }
  /* ------------------------------------------------------------ frame */
  update(dt) {
    const G = this.G, P = G.player, vr = G.mode === 'vr'; if (this.hold) this.holdT += dt; this.cool -= dt;
    for (const c of P.claws) { const h = G.hands.hands[c.i]; c.hover = null; if (c.hand && !c.task) { const hit = this.pick(c.ray, { tip: c.tip, tol: 0.075, skip: c.held ? (t) => t.type === 'item' || t.type === 'use' : null }); c.hover = hit; } if (G.handsOn) this.handEvents(c, h, dt); c.glow = c.hover && c.hover.type !== 'wall' ? 0.75 : c.held ? 0.25 : 0; }
    this.gestures(dt); this.fuse(); if (this.queue.length && P.freeClaw()) this.build(this.queue.shift());
    const anyHand = P.claws.some((c) => c.hand), g = this.pick(P.ray, { tol: 0.03 }); this.gaze = g; for (const p of G.ui.panels) { let id = null; if (g?.panel === p) id = g.btn.id; for (const c of P.claws) if (c.hover?.panel === p) id = c.hover.btn.id; if (p.setHover(id)) G.audio.play('hover'); }
    this.onAltar = g?.type === 'altar' || P.claws.some((c) => c.hover?.type === 'altar'); if (g?.type === 'use') G.ui.tag(g.t.label, g.pos); else { const u = P.claws.find((c) => c.hover?.type === 'use'); G.ui.tag(u ? u.hover.t.label : null, u?.hover.pos); }
    // gaze: only when the camera cannot see your hands, so looking never fights reaching
    const dw = vr && !anyHand && !G.busy && g && g.type !== 'wall' ? DWELL[g.type] : 0; if (dw && !(g.type === 'panel' && !g.btn.on)) { if (g.key !== this.key) { this.key = g.key; this.dwell = 0; this.done = false; } this.dwell += dt / dw; if (this.dwell >= 1 && this.cool <= 0 && !this.done) { this.act(P.ray, 'gaze'); if (g.type === 'altar') { this.cool = 0.62; this.dwell = 0.7; } else if (g.type === 'foe') { this.dwell = 0.2; this.cool = 0.3; } else if (g.type === 'panel') { this.dwell = -0.6; } else { this.done = true; this.dwell = 0; } } } else { this.key = null; this.dwell = 0; }
    G.ui.reticle(vr && !anyHand ? g : null, this.dwell, vr && !anyHand);
  }
}
export { KIND };
