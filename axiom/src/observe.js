// AXIOM observer: instruments, not rules.
//
// Everything here only measures a world and reports what it sees. A sea is
// "a lot of liquid touching the sky", a lineage is "many strands with the
// same sequence". The measurements feed the journal and the planet's look
// from orbit; they never change the simulation.
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;
  const { P, MOL } = L;

  function analyze(S) {
    const { W, H, mol, ph, T } = S;
    const byPhase = [new Map(), new Map(), new Map(), new Map()];
    const nPh = [0, 0, 0, 0];
    let surfT = 0, surfN = 0, seaCols = 0, iceCols = 0, magmaCols = 0, landCols = 0;
    let tMin = 1e9, tMax = -1e9;
    let sr = 0, sg = 0, sb = 0, ar = 0, ag = 0, ab = 0, gasCells = 0;
    let landTop = 0;
    let liquidCellsTouchingSky = 0;
    const iceMap = new Map();
    // falling condensate: liquid or volatile solid with open air above and below
    let rain = 0, snow = 0; const fallMap = new Map();
    for (let i = 0; i < W * H; i++) {
      const p = ph[i]; nPh[p]++;
      if (p) { const m = byPhase[p]; m.set(mol[i], (m.get(mol[i]) || 0) + 1); }
      if ((p === 1 || p === 2) && i >= W && i < W * (H - 1)) {
        const u = ph[i - W], d = ph[i + W];
        if ((u === 0 || u === 3) && (d === 0 || d === 3) && (p === 2 || P.Tb[mol[i]] < 650)) {
          if (p === 2) rain++; else snow++;
          fallMap.set(mol[i], (fallMap.get(mol[i]) || 0) + 1);
        }
      }
    }
    for (let x = 0; x < W; x++) {
      let y = 0;
      for (; y < H; y++) {
        const i = y * W + x, p = ph[i];
        if (p === 3) { gasCells++; ar += P.r[mol[i]]; ag += P.g[mol[i]]; ab += P.b[mol[i]]; }
        if (p === 1 || p === 2) break;
      }
      if (y >= H) continue;
      const i = y * W + x;
      const t = T[i];
      surfT += t; surfN++;
      if (t < tMin) tMin = t; if (t > tMax) tMax = t;
      const m = mol[i];
      sr += P.r[m]; sg += P.g[m]; sb += P.b[m];
      landTop += y;
      if (ph[i] === 2) {
        if (t > 900) magmaCols++; else { seaCols++; liquidCellsTouchingSky++; }
      } else {
        landCols++;
        // frozen volatiles: ground made of something that would be liquid or gas when warmer
        if (P.Tb[m] < 650 && P.n[m] > 1) { iceCols++; iceMap.set(m, (iceMap.get(m) || 0) + 1); }
      }
    }
    const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, c]) => ({ id, formula: MOL[id].formula, count: c }));
    const atm = top(byPhase[3], 4);
    const liq = top(byPhase[2], 4);
    const sol = top(byPhase[1], 4);
    // lineages: count identical strands
    const life = S.life;
    const seqs = new Map();
    let topSeq = null, topCount = 0;
    for (let n = 0; n < life.count; n++) {
      const k = life.act[n];
      const t = life.tape, o = k * L.K.PL;
      let key = '';
      for (let i = 0; i < L.K.PL; i++) key += L.MONOMER_GLYPH[t[o + i]];
      const c = (seqs.get(key) || 0) + 1;
      seqs.set(key, c);
      if (c > topCount) { topCount = c; topSeq = key; }
    }
    // lineages ranked; a lineage is a sequence present in many copies
    const lineages = [...seqs.entries()].filter(([, c]) => c >= 6).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([seq, count]) => ({ seq, count, hue: hueOf(seq) }));
    const replicatedShare = life.count ? lineages.reduce((s, l) => s + l.count, 0) / life.count : 0;
    const stats = {
      tick: S.tick,
      nPh, atm, liq, sol,
      gasPerCol: gasCells / W,
      surfT: surfN ? surfT / surfN : 0, tMin, tMax,
      sea: seaCols / W, ice: iceCols / W, iceOf: top(iceMap, 2),
      rain, snow, fallOf: top(fallMap, 2), magma: magmaCols / W, land: landCols / W,
      surfaceRGB: surfN ? [sr / surfN, sg / surfN, sb / surfN] : [0, 0, 0],
      airRGB: gasCells ? [ar / gasCells, ag / gasCells, ab / gasCells] : [0, 0, 0],
      polymers: life.count, unique: seqs.size, topSeq, topCount, lineages, replicatedShare,
      catalysed: S.catalysed, photolysed: S.photolysed, escaped: S.escaped,
      copies: life.copies, interactions: life.interactions,
    };
    return stats;
  }

  // a colour for a sequence, so related lineages look related
  function hueOf(seq) {
    let h = 0;
    for (let i = 0; i < seq.length; i++) h = (h * 31 + seq.charCodeAt(i)) >>> 0;
    return h % 360;
  }

  // Thresholds the instruments use to decide something is worth a journal line.
  function discoveries(stats, prev, seen, mem) {
    mem = mem || {};
    const out = [];
    const once = (key, text) => { if (!seen.has(key)) { seen.add(key); out.push({ key, text }); } };
    const fmt = (l) => l.map((x) => x.formula).slice(0, 2).join(', ');
    if (stats.sea > 0.05 && stats.liq.length) once('sea', `Open liquid covers ${Math.round(stats.sea * 100)}% of the surface (${fmt(stats.liq)}).`);
    if (stats.gasPerCol > 3 && stats.atm.length) once('air', `A gas envelope ${stats.gasPerCol.toFixed(0)} cells deep, mostly ${fmt(stats.atm)}.`);
    if (stats.ice > 0.08) once('ice', `Frozen ${fmt(stats.iceOf)} covers ${Math.round(stats.ice * 100)}% of the surface.`);
    if (stats.rain > 12) once('rain', `Drops of ${fmt(stats.fallOf)} are falling through the air.`);
    if (stats.snow > 12) once('snow', `Frozen ${fmt(stats.fallOf)} is falling through the air.`);
    if (stats.magma > 0.03) once('magma', `Molten material lies exposed at the surface.`);
    if (stats.polymers > 50) once('poly', `Long-chain polymers are accumulating in the liquid (${stats.polymers}).`);
    if (stats.lineages.length && stats.lineages[0].count >= 25) once('rep', `${stats.lineages[0].count} identical strands found. Something here is being copied.`);
    if (stats.replicatedShare > 0.5 && stats.polymers > 200) once('takeover', `Over half of all strands now belong to copied lineages.`);
    // a takeover by an unrelated lineage (not just a close mutant swapping rank), at most once in a long while
    if (prev && stats.lineages.length && mem.leader && stats.lineages[0].count > 60) {
      const a = stats.lineages[0].seq, b = mem.leader;
      let diff = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
      if (diff > 12 && stats.tick - (mem.turnAt || -1e9) > 8000) {
        mem.turnAt = stats.tick;
        out.push({ key: 'turnover:' + stats.tick, text: `An unrelated lineage (${diff} of 32 monomers different) has taken over from the previous dominant one.` });
      }
    }
    if (stats.lineages.length && stats.lineages[0].count > 60) mem.leader = stats.lineages[0].seq;
    if (prev && stats.catalysed - prev.catalysed > 400) once('cat', `Strands are steering the surrounding chemistry (catalysis surging).`);
    return out;
  }

  A.observe = { analyze, discoveries, hueOf };
})();
