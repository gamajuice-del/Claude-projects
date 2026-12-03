// AXIOM laws: the only hand-written facts about reality.
//
// Everything in this file is a property of a fundamental particle or a
// constant in a physical law. There is no entry here for "water", "rock",
// "air", "planet" or "creature". Compounds are not listed: they are
// enumerated from the atoms' valences, and every property a compound has
// (how heavy, how sticky, when it melts, what colour it is, how much it
// traps heat) is computed from its atoms by the same few formulas.
(function () {
  const A = globalThis.AXIOM;

  // ---- Particles -------------------------------------------------------
  // mass, vol: inertia and packed volume
  // en: affinity for bonding partners; bonds between unlike en are stronger
  // val: how many bonds the atom can hold
  // rgb: how the atom reflects light
  // decay: chance per tick that one atom of it transmutes (into decayTo)
  const ELEMENTS = [
    null,
    { sym: 'Ae', name: 'Aether', mass: 1, vol: 0.7, en: 2.2, val: 1, rgb: [232, 238, 255], decay: 0 },
    { sym: 'No', name: 'Nobilon', mass: 4, vol: 0.9, en: 0, val: 0, rgb: [226, 214, 255], decay: 0 },
    { sym: 'Ky', name: 'Kyrin', mass: 12, vol: 1.0, en: 2.5, val: 4, rgb: [44, 40, 52], decay: 0 },
    { sym: 'Vy', name: 'Vyre', mass: 16, vol: 0.95, en: 3.5, val: 2, rgb: [160, 205, 255], decay: 0 },
    { sym: 'Tz', name: 'Tazine', mass: 14, vol: 1.0, en: 3.0, val: 3, rgb: [214, 236, 140], decay: 0 },
    { sym: 'Qs', name: 'Quarsite', mass: 28, vol: 1.5, en: 1.9, val: 4, rgb: [196, 172, 138], decay: 0 },
    { sym: 'Mx', name: 'Maxium', mass: 56, vol: 1.0, en: 1.3, val: 2, rgb: [150, 86, 64], decay: 0 },
    { sym: 'Xn', name: 'Xenith', mass: 90, vol: 1.2, en: 1.6, val: 1, rgb: [120, 232, 150], decay: 4e-5, decayTo: 7 },
  ];
  const NE = ELEMENTS.length - 1; // 8
  const MAXN = 5; // atoms a single cell's molecule can hold

  // ---- Constants of the laws -------------------------------------------
  const K = {
    // chemistry
    BOND0: 2000, BONDP: 3000,     // bond energy = BOND0 + BONDP*|en_a - en_b|
    PI: 0.55,                     // a second or third bond on the same link holds this fraction
    ACT: 1500,                    // activation barrier every reaction must climb
    CP: 15,                       // heat capacity per atom
    // phase (intermolecular cohesion, in temperature units)
    COH0: 15, COHP: 160, COHM: 4, COHF: 250, COHMET: 1800, METAL_EN: 1.8,
    // gas: density = mass * GASD / T
    GASD: 10,
    // radiation: emission = SIGMA * T^4 per exposed cell per tick
    SIGMA: 1.6e-10,
    LIGHT: 5,                     // energy per tick a cell receives under flux 1 at noon
    // gravity's grip on gas: probability ratio of falling vs rising
    GRIP: 600,
    // polymers
    PL: 32,                       // monomers per polymer strand
    PALPHA: 16,                   // kinds of monomer
    // cosmos
    G: 1,
    FUSE_M: 70,                   // mass at which core pressure ignites fusion
    HEAVY_M: 180,                 // mass at which the ash itself can fuse
    COLLAPSE_M: 230,              // a spent core above this mass collapses violently
  };

  // ---- Enumerate every molecule the valence rules allow -----------------
  // A molecule is a multiset of up to MAXN atoms that can be joined into a
  // tree without any atom exceeding its valence.
  const MOL = [null]; // index 0 = vacuum
  const keyToId = new Map();

  function bond(a, b) { return K.BOND0 + K.BONDP * Math.abs(ELEMENTS[a].en - ELEMENTS[b].en); }

  // all labeled trees on n nodes as edge lists, from Prufer sequences
  const TREES = { 1: [[]], 2: [[[0, 1]]] };
  for (let n = 3; n <= MAXN; n++) {
    TREES[n] = [];
    const total = Math.pow(n, n - 2);
    for (let code = 0; code < total; code++) {
      const seq = []; let c = code;
      for (let i = 0; i < n - 2; i++) { seq.push(c % n); c = Math.floor(c / n); }
      const deg = new Array(n).fill(1); for (const x of seq) deg[x]++;
      const edges = [];
      for (const x of seq) { for (let j = 0; j < n; j++) if (deg[j] === 1) { edges.push([j, x]); deg[j]--; deg[x]--; break; } }
      const last = []; for (let j = 0; j < n; j++) if (deg[j] === 1) last.push(j);
      edges.push([last[0], last[1]]);
      TREES[n].push(edges);
    }
  }

  // Best bonding arrangement: a tree, then extra bonds stacked on the
  // strongest links while both atoms still have valence to spare.
  function bestTree(atoms) {
    const n = atoms.length;
    let best = null;
    for (const t of TREES[n]) {
      const deg = new Array(n).fill(0);
      let ok = true, E = 0, P = 0;
      for (const [u, v] of t) { deg[u]++; deg[v]++; }
      for (let i = 0; i < n; i++) if (deg[i] > ELEMENTS[atoms[i]].val) ok = false;
      if (!ok) continue;
      for (const [u, v] of t) { E += bond(atoms[u], atoms[v]); P += Math.abs(ELEMENTS[atoms[u]].en - ELEMENTS[atoms[v]].en); }
      const order = t.slice().sort((a, b) => bond(atoms[b[0]], atoms[b[1]]) - bond(atoms[a[0]], atoms[a[1]]));
      let extra = 0;
      for (const [u, v] of order) {
        for (let k = 0; k < 2; k++) {
          if (deg[u] < ELEMENTS[atoms[u]].val && deg[v] < ELEMENTS[atoms[v]].val) {
            deg[u]++; deg[v]++; extra++;
            E += K.PI * bond(atoms[u], atoms[v]);
            P += 0.5 * Math.abs(ELEMENTS[atoms[u]].en - ELEMENTS[atoms[v]].en);
          }
        }
      }
      if (!best || E > best.E) best = { E, P, extra };
    }
    return best;
  }

  function addMolecule(atoms) {
    const key = atoms.join(',');
    if (keyToId.has(key)) return;
    const tree = bestTree(atoms);
    if (!tree) return;
    const n = atoms.length;
    let mass = 0, vol = 0, sval = 0, r = 0, g = 0, b = 0, metal = 0, radio = 0, backbone = false;
    const counts = new Array(NE + 1).fill(0);
    for (const z of atoms) {
      const e = ELEMENTS[z];
      mass += e.mass; vol += e.vol; sval += e.val; counts[z]++;
      r += e.rgb[0]; g += e.rgb[1]; b += e.rgb[2];
      if (e.val > 0 && e.en < K.METAL_EN) metal += K.METAL_EN - e.en;
      if (e.decay) radio += e.decay;
      if (e.val >= 3) backbone = true;
    }
    const fv = n === 1 ? sval : sval - 2 * (n - 1 + tree.extra);
    const P = tree.P;
    // Cohesion between neighbouring molecules: polarity, sheer bulk, unfilled
    // bonds reaching into the next cell, and a shared electron sea for
    // weakly-holding atoms. These four terms decide every boiling point.
    const Tb = K.COH0 + K.COHP * P + K.COHM * Math.pow(mass, 0.85) + K.COHF * fv + K.COHMET * metal;
    const Tm = Tb * (fv > 0 || metal > 0 ? 0.74 : 0.56);
    // Colour: mixed reflectance of the atoms; strongly bonded polar molecules
    // shift slightly toward blue, unfilled bonds darken (they absorb more).
    let cr = r / n, cg = g / n, cb = b / n;
    const shift = Math.min(1, P / 4);
    cr *= 1 - 0.12 * shift; cb = Math.min(255, cb * (1 + 0.06 * shift));
    const dark = 1 - Math.min(0.45, fv * 0.06);
    cr *= dark; cg *= dark; cb *= dark;
    const bright = (cr + cg + cb) / (3 * 255);
    const id = MOL.length;
    const formula = formulaOf(counts);
    MOL.push({
      id, atoms: atoms.slice(), n, counts, key, formula,
      mass, vol, fv, P, E: -tree.E,          // formation energy (negative = bound)
      Tm, Tb,
      C: K.CP * n,
      dSolid: mass / vol, dLiquid: 0.9 * mass / vol,
      rgb: [cr | 0, cg | 0, cb | 0],
      albedo: 0.15 + 0.75 * bright,
      // fraction of passing light a gas cell of it absorbs; condensed cells stop light
      gasAbs: 0.004 + 0.05 * (1 - bright) * n,
      liqAbs: 0.05 + 0.35 * (1 - bright),
      // fraction of outgoing heat a gas cell traps (polar, multi-atom molecules)
      ir: n >= 2 ? Math.min(0.25, 0.002 + 0.012 * P * n) : 0.001,
      radio, backbone,
    });
    keyToId.set(key, id);
  }

  function formulaOf(counts) {
    const sub = '₀₁₂₃₄₅₆₇₈₉';
    let s = '';
    // order: backbone-ish first like a chemist would, then the rest by Z
    const order = [3, 6, 5, 7, 8, 1, 4, 2];
    for (const z of order) if (counts[z]) s += ELEMENTS[z].sym + (counts[z] > 1 ? sub[counts[z]] : '');
    return s;
  }

  // enumerate sorted multisets of size 1..MAXN
  (function enumerate(prefix, start) {
    if (prefix.length) addMolecule(prefix);
    if (prefix.length === MAXN) return;
    for (let z = start; z <= NE; z++) { prefix.push(z); enumerate(prefix, z); prefix.pop(); }
  })([], 1);

  const NM = MOL.length;

  // ---- Reaction tables ---------------------------------------------------
  // combine[a*NM+b]: the molecule formed when a and b fully join (0 if impossible)
  const combine = new Uint16Array(NM * NM);
  function idOf(atoms) { return keyToId.get(atoms.slice().sort((x, y) => x - y).join(',')) || 0; }
  for (let a = 1; a < NM; a++) for (let b = 1; b < NM; b++) {
    const ma = MOL[a], mb = MOL[b];
    if (ma.n + mb.n > MAXN || ma.fv <= 0 || mb.fv <= 0) continue;
    combine[a * NM + b] = idOf(ma.atoms.concat(mb.atoms));
  }
  // split[a]: list of [atomMolId, remainderId] obtainable by detaching one atom
  const split = [null];
  for (let a = 1; a < NM; a++) {
    const m = MOL[a];
    const out = [];
    if (m.n > 1) {
      const seen = new Set();
      for (let i = 0; i < m.n; i++) {
        const z = m.atoms[i];
        if (seen.has(z)) continue; seen.add(z);
        const rest = m.atoms.slice(0, i).concat(m.atoms.slice(i + 1));
        const rid = idOf(rest);
        if (rid) out.push(idOf([z]), rid);
      }
    }
    split.push(Int32Array.from(out));
  }
  // decay product: replace one radioactive atom
  const decayTo = new Uint16Array(NM);
  for (let a = 1; a < NM; a++) {
    const m = MOL[a];
    const i = m.atoms.findIndex((z) => ELEMENTS[z].decay);
    if (i < 0) continue;
    const at = m.atoms.slice(); at[i] = ELEMENTS[at[i]].decayTo;
    decayTo[a] = idOf(at);
  }

  // Flat typed arrays for the hot loops
  const P = {
    E: new Float32Array(NM), C: new Float32Array(NM), Tm: new Float32Array(NM), Tb: new Float32Array(NM),
    dS: new Float32Array(NM), dL: new Float32Array(NM), mass: new Float32Array(NM), fv: new Int8Array(NM),
    gasAbs: new Float32Array(NM), liqAbs: new Float32Array(NM), albedo: new Float32Array(NM),
    ir: new Float32Array(NM), radio: new Float32Array(NM), backbone: new Uint8Array(NM), n: new Uint8Array(NM),
    r: new Uint8Array(NM), g: new Uint8Array(NM), b: new Uint8Array(NM),
  };
  for (let a = 1; a < NM; a++) {
    const m = MOL[a];
    P.E[a] = m.E; P.C[a] = m.C; P.Tm[a] = m.Tm; P.Tb[a] = m.Tb; P.dS[a] = m.dSolid; P.dL[a] = m.dLiquid;
    P.mass[a] = m.mass; P.fv[a] = m.fv; P.gasAbs[a] = m.gasAbs; P.liqAbs[a] = m.liqAbs; P.albedo[a] = m.albedo;
    P.ir[a] = m.ir; P.radio[a] = m.radio; P.backbone[a] = m.backbone ? 1 : 0; P.n[a] = m.n;
    P.r[a] = m.rgb[0]; P.g[a] = m.rgb[1]; P.b[a] = m.rgb[2];
  }

  // ---- Monomers: the reaction a polymer performs on whatever it touches ----
  // A strand is a sequence of monomers. When two strands touch they briefly
  // join and their monomers act, one after another, on the joined chain:
  // shifting two binding sites, nudging a monomer to its neighbouring kind,
  // templating one site onto the other, or looping while a site is non-null.
  // Monomer 11 lowers the activation barrier of the chemistry around it.
  // None of this says "copy yourself". Whether a sequence ever does is up
  // to chance and persistence.
  const MONOMER_GLYPH = '·<>{}-+.,[]*abcd';

  // ---- Light --------------------------------------------------------------
  // Colour of a glowing body at temperature T (approximate blackbody).
  function glow(T) {
    const t = T / 100;
    let r, g, b;
    if (t <= 66) { r = 255; g = 99.47 * Math.log(Math.max(t, 1)) - 161.1; b = t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305; }
    else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.1 * Math.pow(t - 60, -0.0755); b = 255; }
    return [A.clamp(r, 0, 255) | 0, A.clamp(g, 0, 255) | 0, A.clamp(b, 0, 255) | 0];
  }

  A.laws = { ELEMENTS, NE, MAXN, K, MOL, NM, P, combine, split, decayTo, idOf, MONOMER_GLYPH, glow, formulaOf };
})();
