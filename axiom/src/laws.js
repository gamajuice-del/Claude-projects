// AXIOM laws. This file is the entire hand-written description of reality.
//
// There is one kind of thing: a particle, in three-dimensional space. A
// particle has a type, and a type is a handful of numbers. Every particle
// interacts with every other through one force law (gravity, a soft core, a
// weak stickiness, and bonds that form and break by energy), and two particles
// that collide hard enough fuse into one. Hot particles that can see open space
// give off light; light warms and pushes whatever it falls on.
//
// Nothing here mentions stars, planets, air, seas, molecules or life. Those
// words only appear in the instruments that look at the particles.
(function () {
  const A = (globalThis.AXIOM = globalThis.AXIOM || {});

  // ---- Particle types --------------------------------------------------------
  // Z:      charge number. Fusing two particles gives the type whose Z is the sum.
  // val:    how many bonds it can hold at once.
  // en:     bonding affinity. A bond between unlike affinities stores more energy.
  // size:   diameter of its core.
  // stick:  strength of its weak attraction to everything nearby.
  // absorb: how much of the light falling on it it takes in.
  const TYPES = [
    null,
    { sym: 'Ae', name: 'Aether',   Z: 1, val: 1, en: 2.2, size: 0.80, stick: 0.010, absorb: 0.5, rgb: [210, 225, 255] },
    { sym: 'No', name: 'Nobilon',  Z: 2, val: 0, en: 0.0, size: 0.90, stick: 0.005, absorb: 0.3, rgb: [200, 170, 255] },
    { sym: 'Ky', name: 'Kyrin',    Z: 3, val: 4, en: 2.5, size: 1.00, stick: 0.035, absorb: 1.0, rgb: [90, 84, 96] },
    { sym: 'Vy', name: 'Vyre',     Z: 4, val: 2, en: 3.5, size: 0.95, stick: 0.040, absorb: 0.6, rgb: [110, 180, 255] },
    { sym: 'Tz', name: 'Tazine',   Z: 5, val: 3, en: 3.0, size: 1.00, stick: 0.035, absorb: 0.8, rgb: [190, 230, 110] },
    { sym: 'Qs', name: 'Quarsite', Z: 6, val: 4, en: 1.9, size: 1.15, stick: 0.050, absorb: 0.9, rgb: [214, 180, 130] },
    { sym: 'Mx', name: 'Maxium',   Z: 7, val: 2, en: 1.3, size: 1.10, stick: 0.075, absorb: 1.0, rgb: [200, 100, 70] },
    { sym: 'Xn', name: 'Xenith',   Z: 8, val: 1, en: 1.6, size: 1.20, stick: 0.065, absorb: 1.0, rgb: [110, 240, 160] },
  ];
  const NT = TYPES.length; // 9 including the empty slot 0 (a dead particle)

  // Nuclear binding energy by Z. Mass is Z minus binding/C2, so fusing two
  // particles releases exactly the mass that disappears. The curve peaks at
  // Z = 7, so fusing beyond it costs energy instead of releasing it.
  const BINDING = [0, 0, 6, 8, 16, 19, 26, 27.5, 27];

  // ---- Constants of the one force law ----------------------------------------
  const K = {
    dt: 0.03,         // time step
    G: 0.04,          // gravity (falls off as 1/r^2, as light does)
    soft: 4,          // gravity is smoothed over this distance
    krep: 60,         // stiffness of the soft core
    kbond: 30,        // stiffness of a bond
    reach: 2.5,       // nothing short-range acts beyond this distance
    bond0: 0.25,      // bond energy = bond0 + bondEn * |en_a - en_b|
    bondEn: 0.4,
    barrier: 3.0,     // fusion needs a collision energy above barrier * Z_a * Z_b
    tunnel: 0.03,     // and even then happens with this chance per step of contact
    C2: 500,          // energy per unit of vanished mass
    emit: 20,         // encounters between exposed particles radiate part of their energy at this rate
    open: 32,         // a particle with this many neighbours within reach sees no open space
    lightSpeed: 10,   // nothing moves faster; absorbed light pushes with energy / lightSpeed
  };

  const mass = (Z) => Z - BINDING[Z] / K.C2;

  // ---- Everything else is derived ----------------------------------------------
  // per type: [mass, size, valence, stick], [absorb, en, Z, 0]
  const typeTable = new Float32Array(NT * 8);
  for (let t = 1; t < NT; t++) {
    const T = TYPES[t];
    T.mass = mass(T.Z);
    typeTable.set([T.mass, T.size, T.val, T.stick, T.absorb, T.en, T.Z, 0], t * 8);
  }
  // per pair: [bond energy, fusion depth, product type, energy released]
  const pairTable = new Float32Array(NT * NT * 4);
  for (let a = 1; a < NT; a++) for (let b = 1; b < NT; b++) {
    const ta = TYPES[a], tb = TYPES[b];
    const bondE = ta.val > 0 && tb.val > 0 ? K.bond0 + K.bondEn * Math.abs(ta.en - tb.en) : 0;
    const Zp = ta.Z + tb.Z;
    let prod = 0, Q = 0, depth = 0;
    if (Zp < NT) {
      prod = Zp; // type index equals Z
      Q = BINDING[Zp] - BINDING[ta.Z] - BINDING[tb.Z];
      // the core must be squeezed this far for the collision energy to beat the barrier
      depth = Math.sqrt((2 * K.barrier * ta.Z * tb.Z) / K.krep);
    }
    pairTable.set([bondE, depth, prod, Q], (a * NT + b) * 4);
  }

  A.laws = { TYPES, NT, BINDING, K, mass, typeTable, pairTable };
})();
