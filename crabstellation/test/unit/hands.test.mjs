// Simulates a real pair of hands filmed by a head-mounted phone and measures the solver against ground truth.
import test from 'node:test'; import assert from 'node:assert/strict';
import { HandSystem, fitPose, STATE, GripFSM } from '../../src/hands/solver.js'; import * as L from '../../src/hands/linalg.js';
import { rng } from '../../src/core/math.js';
// canonical right hand, palm toward -Y, fingers toward -Z (camera axes), metres
function skeleton(right, grip) {
  const s = right ? 1 : -1, P = [[0, 0, 0.09]]; const base = [[-0.03, 0, 0.055], [-0.03, 0, 0], [-0.008, 0, -0.005], [0.013, 0, 0], [0.032, 0, 0.012]], seg = [[0.036, 0.03, 0.026], [0.04, 0.025, 0.02], [0.044, 0.028, 0.021], [0.04, 0.026, 0.02], [0.032, 0.02, 0.018]];
  base.forEach((b, i) => { let p = b, a = i ? grip * 0.55 : 0.3; P.push(p); for (const l of seg[i]) { a += i ? grip * 1.25 : grip * 0.35; const yaw = i ? 0 : -0.75 + grip * 0.9; p = [p[0] + Math.sin(yaw) * l * (i ? 1 : 1), p[1] - Math.sin(a) * l, p[2] - Math.cos(a) * Math.cos(yaw) * l]; P.push(p); } });
  return P.map((p) => [p[0] * s, p[1], p[2]]);
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(6.2831853 * r());
function sim({ seconds = 6, path, headYaw = () => 0, grip = () => 0, noise = 0.002, fps = 25, latency = 0.07, sys = new HandSystem({ fovY: 55, aspect: 4 / 3 }), onFrame, dropout = 0, flip = 0, jump = 0, seed = 3, two = false }) {
  const r = rng(seed), queue = [], dt = 1 / 60; let nextCam = 0; const log = [];
  for (let t = 0; t < seconds; t += dt) {
    const q = L.qaxis([0, 1, 0], headYaw(t)); sys.setHead(q, t);
    if (t >= nextCam) {
      nextCam += 1 / fps; const hands = [];
      for (const right of two ? [false, true] : [true]) {
        const p = path(t, right); const sk = skeleton(right, grip(t, right)), qh = L.qaxis([1, 0, 0], 0.5), W = sk.map((v) => L.qrot(qh, v)); const anchor = L.mix(L.mul([0, 5, 9, 17].map((i) => W[i]).reduce(L.add), 0.25), L.mul(L.add(W[4], W[8]), 0.5), 0.35);
        const cam = W.map((v) => L.qrot(L.qconj(q), L.add(L.sub(v, anchor), p))); const T = Math.tan((55 * Math.PI) / 360);
        const lm = cam.map((c) => [((c[0] / -c[2]) / (T * 4 / 3) + 1) / 2 + gauss(r) * noise, (-(c[1] / -c[2]) / T + 1) / 2 + gauss(r) * noise]);
        const vis = cam.filter((c, i) => c[2] < -0.05 && lm[i][0] > 0 && lm[i][0] < 1 && lm[i][1] > 0 && lm[i][1] < 1).length; if (vis < 14 || r() < dropout) continue;
        const cen = L.mul(cam.reduce(L.add), 1 / 21), world = cam.map((c) => { const d = L.sub(c, cen); return [d[0] + gauss(r) * 0.002, -d[1] + gauss(r) * 0.002, -d[2] + gauss(r) * 0.004]; });
        if (r() < jump) for (const l of lm) { l[0] += 0.35; l[1] -= 0.2; } hands.push({ lm, world, score: 0.93, label: (right !== (r() < flip)) ? 'Right' : 'Left' });
      } queue.push({ at: t + latency, t, hands });
    }
    while (queue.length && queue[0].at <= t) { const f = queue.shift(); sys.ingest({ hands: f.hands }, f.t, t); }
    sys.update(t, dt); log.push({ t, truth: path(t, true), pos: [...sys.hands[1].pos], left: [...sys.hands[0].pos], state: sys.hands[1].state, closed: sys.hands[1].grip.closed }); onFrame?.(t, sys);
  } return { log, sys };
}
const err = (log, from = 0.5) => { const e = log.filter((l) => l.t > from).map((l) => L.dist(l.pos, l.truth)).sort((a, b) => a - b); return { mean: e.reduce((a, b) => a + b, 0) / e.length, p95: e[(e.length * 0.95) | 0], max: e[e.length - 1] }; };

test('6-DoF fit recovers distance and position from a single frame', () => { const r = rng(1); let worst = 0; for (let k = 0; k < 60; k++) { const T = [r.range(-0.2, 0.2), r.range(-0.15, 0.15), r.range(0.25, 0.7)], q = L.qnorm([r.range(-0.5, 0.5), r.range(-0.5, 0.5), r.range(-0.5, 0.5), 1]); const W = skeleton(true, r()).map((v) => L.qrot(q, v)), c = L.mul(W.reduce(L.add), 1 / 21), w = W.map((v) => L.sub(v, c)); const img = w.map((v) => { const p = L.add(v, T); return [p[0] / p[2], p[1] / p[2]]; }); worst = Math.max(worst, L.dist(fitPose(img, w).T, T)); } assert.ok(worst < 0.02, `worst ${worst}`); });
test('still hand: on-screen jitter is about a millimetre', () => { const { log } = sim({ path: () => [0.1, -0.1, -0.45] }); const tail = log.filter((l) => l.t > 2), m = L.mul(tail.map((l) => l.pos).reduce(L.add), 1 / tail.length), ray = L.norm(m); let side = 0, deep = 0; for (const l of tail) { const d = L.sub(l.pos, m), z = L.dot(d, ray); deep += z * z; side += L.dot(d, d) - z * z; } side = Math.sqrt(side / tail.length) * 1000; deep = Math.sqrt(deep / tail.length) * 1000; console.log('   sideways mm', side.toFixed(2), 'depth mm', deep.toFixed(2)); assert.ok(side < 1.5 && deep < 12); });
test('moving hand: prediction hides 70 ms of latency', () => { const path = (t) => [0.12 * Math.sin(t * 4), -0.08 + 0.07 * Math.cos(t * 3), -0.45 + 0.05 * Math.sin(t * 2)]; const { log } = sim({ path }); const e = err(log); const naive = log.filter((l) => l.t > 0.5).reduce((s, l) => s + L.dist(path(l.t), path(l.t - 0.09)), 0) / log.length; console.log('   mean/p95 cm', (e.mean * 100).toFixed(2), (e.p95 * 100).toFixed(2), 'without prediction', (naive * 100).toFixed(2)); assert.ok(e.mean < naive * 0.75 && e.p95 < 0.05); });
test('turning the head does not drag a still hand', () => { const { log } = sim({ path: () => [0.05, -0.08, -0.45], headYaw: (t) => 0.3 * Math.sin(t * 4) }); const e = err(log, 1); console.log('   p95 cm', (e.p95 * 100).toFixed(2)); assert.ok(e.p95 < 0.03); });
test('dropped frames, wrong labels and teleport glitches are absorbed', () => { const { log, sys } = sim({ seconds: 10, two: true, dropout: 0.12, flip: 0.15, jump: 0.05, path: (t, right) => [(right ? 0.13 : -0.13) + 0.04 * Math.sin(t * 3), -0.08, -0.45] }); const e = err(log, 1); const swapped = log.filter((l) => l.t > 1 && l.pos[0] < l.left[0]).length; console.log('   p95 cm', (e.p95 * 100).toFixed(2), 'swapped frames', swapped, 'rejected', sys.stats.rejected); assert.equal(swapped, 0); assert.ok(e.p95 < 0.05); });
test('hand leaves the camera: stays alive, inside arm reach, still holding', () => {
  const path = (t) => (t < 2 ? [0.1, -0.1, -0.45] : t < 5 ? [0.1 + Math.min(1, (t - 2) * 4) * 0.55, -0.15, -0.25] : [0.1 + 0.55 * Math.max(0, 1 - (t - 5) * 4), -0.1, -0.45]);
  let lost = 0, worstStep = 0, prev = null, dropped = false; const { log } = sim({ seconds: 7, path, grip: (t) => (t < 1 ? 0 : 1), onFrame: (t, s) => { const h = s.hands[1]; if (!h.tracked && t > 2) lost++; if (prev && t > 1) worstStep = Math.max(worstStep, L.dist(prev, h.pos)); prev = [...h.pos]; if (t > 1.6 && !h.grip.closed) dropped = true; assert.ok(L.len(h.pos) < 1.0); } });
  const off = log.filter((l) => l.t > 3 && l.t < 4.9), e = off.reduce((s, l) => s + L.dist(l.pos, l.truth), 0) / off.length; console.log('   unseen frames', lost, 'mean error while unseen cm', (e * 100).toFixed(1), 'biggest step cm', (worstStep * 100).toFixed(1)); assert.ok(lost > 100); assert.equal(dropped, false); assert.ok(worstStep < 0.09); assert.equal(log[log.length - 1].state, STATE.TRACKED);
});
test('unseen hand is never imagined where the camera can see it is not', () => { const sys = new HandSystem({ fovY: 55, aspect: 4 / 3 }); const path = (t) => (t < 1.5 ? [0.05, -0.05, -0.45] : [0.05, -2, -0.45]); let bad = 0; sim({ seconds: 5, path, sys, onFrame: (t, s) => { if (t > 3) { const p = s.project(s.hands[1].pos); if (p && Math.abs(p[0]) < 0.8 && Math.abs(p[1]) < 0.8) bad++; } } }); assert.equal(bad, 0); });
test('body memory: look away and back, the hand is where you left it', () => { const { log } = sim({ seconds: 5, path: () => [0.0, -0.1, -0.45], headYaw: (t) => (t < 1.5 ? 0 : t < 2 ? (t - 1.5) * 2 * 1.2 : t < 3 ? 1.2 : Math.max(0, 1.2 - (t - 3) * 2.4)) }); const l = log.find((x) => x.t > 2.6); console.log('   drift cm', (L.dist(l.pos, l.truth) * 100).toFixed(1)); assert.ok(L.dist(l.pos, l.truth) < 0.12); });
test('grab/release fires once per squeeze despite noise', () => { const g = new GripFSM(), r = rng(5); let n = { grab: 0, release: 0 }; for (let t = 0; t < 10; t += 0.04) { const want = Math.floor(t) % 2; g.feed(want * 0.85 + 0.08 + gauss(r) * 0.07, 0.04, 0.9); const j = g.take(); if (j) n[j]++; } assert.deepEqual(n, { grab: 5, release: 5 - 1 }); });
