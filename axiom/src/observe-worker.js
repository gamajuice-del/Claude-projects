// Runs the instruments off the page's thread. Keeps the last snapshot so
// single particles can be inspected without another copy from the GPU.
importScripts('laws.js', 'genesis.js', 'observe.js');
const A = self.AXIOM;
const PW = 12;
let last = null, prevBodies = null, prevSteps = 0, prevFusions = 0;
const nextId = { v: 1 };

function structureOf(i) {
  const f = new Float32Array(last.parts), u = new Uint32Array(last.parts), B = new Uint32Array(last.bonds);
  const NONE = 0xffffffff, TYPES = A.laws.TYPES;
  const kind = (q) => u[q * PW + 3] & 255;
  const seen = new Set([i]), queue = [i];
  const mutual = (a, b) => { for (let k = 0; k < 4; k++) if (B[b * 4 + k] === a) return true; return false; };
  while (queue.length && seen.size < 400) {
    const a = queue.shift();
    for (let k = 0; k < 4; k++) { const b = B[a * 4 + k]; if (b !== NONE && !seen.has(b) && kind(b) && mutual(a, b)) { seen.add(b); queue.push(b); } }
  }
  const counts = new Array(TYPES.length).fill(0);
  for (const m of seen) counts[kind(m)]++;
  const partners = [];
  for (let k = 0; k < 4; k++) { const b = B[i * 4 + k]; if (b !== NONE && kind(b) && mutual(i, b)) partners.push(TYPES[kind(b)].sym); }
  const o = i * PW;
  return {
    index: i, id: u[o + 3] >>> 8, kind: kind(i), heat: f[o + 8], glow: f[o + 7],
    speed: Math.hypot(f[o + 4], f[o + 5], f[o + 6]), partners,
    size: seen.size, formula: A.observe.formulaOf(counts, TYPES),
  };
}

onmessage = (e) => {
  const m = e.data;
  if (m.type === 'snapshot') {
    last = m;
    const t0 = performance.now();
    const a = A.observe.analyze(m, A.laws.TYPES);
    const dtime = (m.steps - prevSteps) * A.laws.K.dt;
    A.observe.track(prevBodies, a.bodies, dtime, nextId);
    // fusion sites since the last reading, attributed to the clump they fall in
    const count = m.stats[17] >>> 0, ringN = m.ring.length / 4;
    const fresh = Math.min(ringN, Math.max(0, count - prevFusions));
    for (const b of a.bodies) b.fusions = 0;
    for (let e = 0; e < fresh; e++) {
      const k = (count - 1 - e) % ringN, x = m.ring[k * 4], y = m.ring[k * 4 + 1], z = m.ring[k * 4 + 2];
      for (const b of a.bodies) { if ((x - b.x) ** 2 + (y - b.y) ** 2 + (z - b.z) ** 2 < (b.r * 1.3) ** 2) { b.fusions++; break; } }
    }
    prevFusions = count;
    prevBodies = a.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, r: b.r, lum: b.lum }));
    prevSteps = m.steps;
    a.stats = Array.from(m.stats);
    a.ms = performance.now() - t0;
    postMessage({ type: 'analysis', a });
  } else if (m.type === 'pick') {
    // the nearest particle along a ray from the eye, within a few pixels of it
    if (!last) return;
    const f = new Float32Array(last.parts), u = new Uint32Array(last.parts), T = A.laws.TYPES;
    const [ox, oy, oz] = m.o, [dx, dy, dz] = m.d;
    let best = -1, bt = Infinity;
    for (let i = 0; i < last.N; i++) {
      const k = u[i * PW + 3] & 255; if (!k) continue;
      const px = f[i * PW] - ox, py = f[i * PW + 1] - oy, pz = f[i * PW + 2] - oz;
      const t = px * dx + py * dy + pz * dz; if (t <= 0 || t >= bt) continue;
      const qx = px - dx * t, qy = py - dy * t, qz = pz - dz * t;
      const rad = Math.max(T[k].size * 0.6, m.px * m.pxk * t);
      if (qx * qx + qy * qy + qz * qz < rad * rad) { bt = t; best = i; }
    }
    postMessage({ type: 'pick', info: best >= 0 ? structureOf(best) : null });
  } else if (m.type === 'inspect') {
    if (!last || m.id === undefined) return;
    const u = new Uint32Array(last.parts);
    let at = -1;
    for (let i = 0; i < last.N; i++) if ((u[i * PW + 3] >>> 8) === m.id) { at = i; break; }
    postMessage({ type: 'inspect', info: at >= 0 && (u[at * PW + 3] & 255) ? structureOf(at) : null });
  }
};
