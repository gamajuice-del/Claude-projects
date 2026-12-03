// Runs the instruments off the page's thread. Keeps the last snapshot so
// single particles can be inspected without another copy from the GPU.
importScripts('laws.js', 'genesis.js', 'observe.js');
const A = self.AXIOM;
let last = null, prevBodies = null, prevSteps = 0, prevFusions = 0;
const nextId = { v: 1 };

function structureOf(i) {
  const f = new Float32Array(last.parts), u = new Uint32Array(last.parts), B = new Uint32Array(last.bonds);
  const NONE = 0xffffffff, TYPES = A.laws.TYPES;
  const seen = new Set([i]), queue = [i];
  const mutual = (a, b) => { for (let k = 0; k < 4; k++) if (B[b * 4 + k] === a) return true; return false; };
  while (queue.length && seen.size < 400) {
    const a = queue.shift();
    for (let k = 0; k < 4; k++) { const b = B[a * 4 + k]; if (b !== NONE && !seen.has(b) && (u[b * 8 + 4] & 255) && mutual(a, b)) { seen.add(b); queue.push(b); } }
  }
  const counts = new Array(TYPES.length).fill(0);
  for (const m of seen) counts[u[m * 8 + 4] & 255]++;
  const partners = [];
  for (let k = 0; k < 4; k++) { const b = B[i * 4 + k]; if (b !== NONE && (u[b * 8 + 4] & 255) && mutual(i, b)) partners.push(TYPES[u[b * 8 + 4] & 255].sym); }
  return {
    index: i, id: u[i * 8 + 4] >>> 8, kind: u[i * 8 + 4] & 255, heat: f[i * 8 + 6], glow: f[i * 8 + 5],
    speed: Math.hypot(f[i * 8 + 2], f[i * 8 + 3]), partners,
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
    const count = m.stats[17] >>> 0, ringN = m.ring.length / 2;
    const fresh = Math.min(ringN, Math.max(0, count - prevFusions));
    for (const b of a.bodies) b.fusions = 0;
    for (let e = 0; e < fresh; e++) {
      const k = (count - 1 - e) % ringN, x = m.ring[k * 2], y = m.ring[k * 2 + 1];
      for (const b of a.bodies) { if ((x - b.x) ** 2 + (y - b.y) ** 2 < (b.r * 1.3) ** 2) { b.fusions++; break; } }
    }
    prevFusions = count;
    prevBodies = a.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.r, lum: b.lum }));
    prevSteps = m.steps;
    a.stats = Array.from(m.stats);
    a.ms = performance.now() - t0;
    postMessage({ type: 'analysis', a });
  } else if (m.type === 'pick') {
    if (!last) return;
    const f = new Float32Array(last.parts), u = new Uint32Array(last.parts);
    let best = -1, bd = m.radius * m.radius;
    for (let i = 0; i < last.N; i++) {
      if (!(u[i * 8 + 4] & 255)) continue;
      const dx = f[i * 8] - m.x, dy = f[i * 8 + 1] - m.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    postMessage({ type: 'pick', info: best >= 0 ? structureOf(best) : null });
  } else if (m.type === 'inspect') {
    if (!last || m.id === undefined) return;
    const u = new Uint32Array(last.parts);
    let at = -1;
    for (let i = 0; i < last.N; i++) if ((u[i * 8 + 4] >>> 8) === m.id) { at = i; break; }
    postMessage({ type: 'inspect', info: at >= 0 && (u[at * 8 + 4] & 255) ? structureOf(at) : null });
  }
};
