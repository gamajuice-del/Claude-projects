// AXIOM instruments. They read a copy of the particles and measure.
// They never write back. Words like "body", "shining" or "structure" are
// the instruments' labels for patterns they find, not things the law knows.
(function () {
  const A = (globalThis.AXIOM = globalThis.AXIOM || {});
  const NONE = 0xffffffff;

  function formulaOf(counts, TYPES) {
    const sub = '₀₁₂₃₄₅₆₇₈₉';
    const subs = (n) => String(n).split('').map((d) => sub[+d]).join('');
    const order = [3, 6, 5, 7, 8, 1, 4, 2];
    let s = '';
    for (const z of order) if (counts[z]) s += TYPES[z].sym + (counts[z] > 1 ? subs(counts[z]) : '');
    return s;
  }

  // particle record (12 words): pos.xyz kind | vel.xyz glow | heat lum - -
  const PW = 12;
  A.PREC = { PW, X: 0, Y: 1, Z: 2, KIND: 3, VX: 4, VY: 5, VZ: 6, GLOW: 7, HEAT: 8, LUM: 9 };

  // snapshot: { parts: ArrayBuffer (12 words each), bonds: ArrayBuffer (4 u32 each), N }
  function analyze(snap, TYPES, prev) {
    const N = snap.N;
    const f = new Float32Array(snap.parts), u = new Uint32Array(snap.parts), B = new Uint32Array(snap.bonds);
    const kind = (i) => u[i * PW + 3] & 255;
    const mass = TYPES.map((t) => (t ? t.mass : 0));
    const typeCounts = new Array(TYPES.length).fill(0);
    let alive = 0, heatSum = 0, glowSum = 0;
    // ---- clumps: occupied cells joined to their neighbours -------------------------
    const CS = 3, DENSE = 8; // a clump is a connected region of cells holding at least DENSE particles
    const ckey = (cx, cy, cz) => ((cx + 2048) * 4096 + (cy + 2048)) * 4096 + (cz + 2048);
    const cells = new Map();
    for (let i = 0; i < N; i++) {
      const k = kind(i); if (!k) continue;
      alive++; typeCounts[k]++; heatSum += f[i * PW + 8]; glowSum += f[i * PW + 7];
      const cx = Math.floor(f[i * PW] / CS), cy = Math.floor(f[i * PW + 1] / CS), cz = Math.floor(f[i * PW + 2] / CS);
      const key = ckey(cx, cy, cz);
      let c = cells.get(key);
      if (!c) { c = { key, cx, cy, cz, n: 0, list: [] }; cells.set(key, c); }
      c.n++; c.list.push(i);
    }
    const parent = new Map();
    const find = (a) => { let r = a; while (parent.get(r) !== r) r = parent.get(r); let x = a; while (parent.get(x) !== r) { const nx = parent.get(x); parent.set(x, r); x = nx; } return r; };
    for (const c of cells.values()) if (c.n >= DENSE) parent.set(c.key, c.key);
    for (const c of cells.values()) {
      if (c.n < DENSE) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy && !dz) continue;
        const k2 = ckey(c.cx + dx, c.cy + dy, c.cz + dz);
        const o = cells.get(k2);
        if (o && o.n >= DENSE) { const a = find(c.key), b = find(k2); if (a !== b) parent.set(a, b); }
      }
    }
    const groups = new Map();
    for (const c of cells.values()) {
      if (c.n < DENSE) continue;
      const root = find(c.key);
      let g = groups.get(root); if (!g) groups.set(root, (g = []));
      for (const i of c.list) g.push(i);
    }
    const bodyOf = new Int32Array(N).fill(-1);
    const bodies = [];
    for (const g of groups.values()) {
      if (g.length < 25) continue;
      const b = { n: g.length, mass: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, comp: new Array(TYPES.length).fill(0), heat: 0, lum: 0, bonded: 0, idx: bodies.length };
      for (const i of g) {
        const k = kind(i), m = mass[k], o = i * PW;
        b.mass += m; b.x += f[o] * m; b.y += f[o + 1] * m; b.z += f[o + 2] * m;
        b.vx += f[o + 4] * m; b.vy += f[o + 5] * m; b.vz += f[o + 6] * m;
        b.comp[k]++; b.heat += f[o + 8]; b.lum += f[o + 7];
        if (B[i * 4] !== NONE) b.bonded++;
        bodyOf[i] = b.idx;
      }
      b.x /= b.mass; b.y /= b.mass; b.z /= b.mass; b.vx /= b.mass; b.vy /= b.mass; b.vz /= b.mass; b.heat /= b.n;
      let r2 = 0, Lx = 0, Ly = 0, Lz = 0, outerHeat = 0, outerN = 0;
      for (const i of g) {
        const o = i * PW, dx = f[o] - b.x, dy = f[o + 1] - b.y, dz = f[o + 2] - b.z, vx = f[o + 4] - b.vx, vy = f[o + 5] - b.vy, vz = f[o + 6] - b.vz;
        r2 += dx * dx + dy * dy + dz * dz; Lx += dy * vz - dz * vy; Ly += dz * vx - dx * vz; Lz += dx * vy - dy * vx;
      }
      // a uniform ball's rms radius is sqrt(3/5) of its edge
      b.r = Math.sqrt(r2 / b.n) * 1.29;
      for (const i of g) { const o = i * PW, dx = f[o] - b.x, dy = f[o + 1] - b.y, dz = f[o + 2] - b.z; if (dx * dx + dy * dy + dz * dz > b.r * b.r * 0.6) { outerHeat += f[o + 8]; outerN++; } }
      b.surfaceHeat = outerN ? outerHeat / outerN : b.heat;
      b.spin = Math.hypot(Lx, Ly, Lz) / Math.max(1, r2);
      b.members = g;
      bodies.push(b);
    }
    bodies.sort((a, b) => b.mass - a.mass);
    bodies.forEach((b, i) => { b.idx = i; for (const p of b.members) bodyOf[p] = i; });
    // ---- bonded structures -------------------------------------------------------------
    const up = new Int32Array(N); for (let i = 0; i < N; i++) up[i] = i;
    const uf = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
    let bondCount = 0;
    const mutual = (i, j) => { for (let k = 0; k < 4; k++) if (B[j * 4 + k] === i) return true; return false; };
    for (let i = 0; i < N; i++) {
      if (!kind(i)) continue;
      for (let k = 0; k < 4; k++) {
        const j = B[i * 4 + k];
        if (j === NONE || j <= i || j >= N || !kind(j) || !mutual(i, j)) continue;
        bondCount++;
        const a = uf(i), b = uf(j); if (a !== b) up[a] = b;
      }
    }
    const comps = new Map();
    for (let i = 0; i < N; i++) {
      if (!kind(i) || B[i * 4] === NONE) continue;
      const root = uf(i);
      let c = comps.get(root); if (!c) comps.set(root, (c = []));
      c.push(i);
    }
    // signature: composition plus a two-round neighbourhood hash, so different shapes differ
    const census = new Map();
    let largest = null;
    for (const members of comps.values()) {
      if (members.length < 2) continue;
      const counts = new Array(TYPES.length).fill(0);
      for (const i of members) counts[kind(i)]++;
      let label = new Map(members.map((i) => [i, String(kind(i))]));
      for (let round = 0; round < 2; round++) {
        const next = new Map();
        for (const i of members) {
          const nb = [];
          for (let k = 0; k < 4; k++) { const j = B[i * 4 + k]; if (j !== NONE && label.has(j)) nb.push(label.get(j)); }
          nb.sort();
          next.set(i, A.hash32(label.get(i), nb.join(',')).toString(36));
        }
        label = next;
      }
      const shape = [...label.values()].sort().join('');
      const formula = formulaOf(counts, TYPES);
      const sig = formula + '#' + A.hash32(shape).toString(36);
      let e = census.get(sig);
      if (!e) census.set(sig, (e = { sig, formula, size: members.length, count: 0, where: new Map(), example: members[0] }));
      e.count++;
      const bo = bodyOf[members[0]];
      e.where.set(bo, (e.where.get(bo) || 0) + 1);
      if (!largest || members.length > largest.size) largest = { size: members.length, formula, sig, example: members[0] };
    }
    const structures = [...census.values()];
    structures.sort((a, b) => b.count * b.size - a.count * a.size);
    for (const b of bodies) {
      const list = [];
      for (const e of structures) { const c = e.where.get(b.idx); if (c) list.push({ formula: e.formula, size: e.size, count: c, sig: e.sig }); }
      list.sort((x, y) => y.count * y.size - x.count * x.size);
      b.structures = list.slice(0, 6);
      b.distinct = list.length;
      delete b.members;
    }
    const complex = structures.filter((e) => e.size >= 5).sort((a, b) => b.count - a.count);
    return {
      steps: snap.steps, alive, typeCounts, meanHeat: alive ? heatSum / alive : 0, glow: glowSum,
      bodies,
      bonds: bondCount, structuresDistinct: structures.length,
      topStructures: structures.slice(0, 8).map((e) => ({ formula: e.formula, size: e.size, count: e.count, sig: e.sig })),
      complex: complex.slice(0, 8).map((e) => ({ formula: e.formula, size: e.size, count: e.count, sig: e.sig })),
      largest,
    };
  }

  // Follow bodies from one reading to the next, so they keep their names.
  function track(prevBodies, bodies, dtime, nextId) {
    const used = new Set();
    for (const b of bodies) {
      let best = null, bd = Infinity;
      for (const p of prevBodies || []) {
        if (used.has(p.id)) continue;
        const px = p.x + p.vx * dtime, py = p.y + p.vy * dtime, pz = p.z + p.vz * dtime;
        const d = Math.hypot(b.x - px, b.y - py, b.z - pz);
        if (d < Math.max(12, p.r * 1.5 + 6) && d < bd) { bd = d; best = p; }
      }
      if (best) { b.id = best.id; b.born = best.born; used.add(best.id); b.wasLum = best.lum; }
      else { b.id = nextId.v++; b.born = true; }
    }
    return bodies;
  }

  A.observe = { analyze, track, formulaOf };
})();
