// AXIOM surface: a cross-section of a world, from deep interior to space.
//
// Each cell holds at most one molecule and a temperature. Per tick:
//   light falls in from the star and is absorbed by whatever it reaches
//   every exposed cell radiates heat to space, through whatever gas is above
//   heat conducts between touching cells, and rises from the hot interior
//   each cell is solid, liquid or gas purely by its temperature vs its cohesion
//   heavier matter sinks through lighter fluid; liquids spread; gases wander,
//     held down by gravity in proportion to their mass over their temperature
//   neighbouring molecules swap, share or shed atoms whenever the energy allows
//   the lightest, hottest gas at the top can leave for good
// Ground, seas, air, weather, ice, volcanoes: nothing here names them.
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;
  const { P, NM, combine, split, decayTo, K, ELEMENTS, NE } = L;

  const W = 256, H = 128, N = W * H;
  const VAC = 0, SOL = 1, LIQ = 2, GAS = 3;
  const COND = [0, 0.0025, 0.005, 0.01];
  const MOB = [0, 0.015, 0.5, 1];
  // a gas cell is mostly empty space: it holds a fraction of the heat a packed cell does
  const CFRAC = [0, 1, 1, 0.15];

  let rs = (Math.random() * 4294967295) >>> 0 || 1;
  function rnd() { rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296; }
  function rint(n) { return (rnd() * n) | 0; }

  const atomMol = new Uint16Array(NE + 1);
  for (let z = 1; z <= NE; z++) atomMol[z] = L.idOf([z]);

  function phaseOf(m, T) {
    if (m === 0) return VAC;
    if (T < P.Tm[m]) return SOL;
    if (T < P.Tb[m]) return LIQ;
    return GAS;
  }

  class Surface {
    constructor(body, seed) {
      this.W = W; this.H = H; this.N = N;
      this.mol = new Uint16Array(N);
      this.T = new Float32Array(N);
      this.ph = new Uint8Array(N);
      this.stamp = new Uint32Array(N);
      this.poly = new Int32Array(N).fill(-1); // first dissolved strand in each parcel
      this.pc = new Uint8Array(N);             // how many strands each parcel carries
      this.en = new Float32Array(N);
      this.sun = new Float32Array(W);     // light reaching the top of each column this tick
      this.tick = 0;
      this.seed = seed;
      this.dayPhase = (seed % 1000) / 1000 * 6.283;
      this.catalysed = 0; this.catalysedRecent = 0;
      this.sunIn = 0; this.heatOut = 0;
      this.photolysed = 0; this.escaped = 0;
      this.life = new A.Life(this);
      this.form(body, true);
    }

    // Coarse-graining: each cell begins as one parcel of the body's material,
    // drawn by mass fraction, hottest at depth. Chemistry then runs from scratch.
    form(body, first) {
      const r = new A.RNG(this.seed ^ (first ? 0 : (this.tick * 2654435761) >>> 0));
      const m = body.m;
      this.g = A.clamp((m / (body.r * body.r)) / 0.1, 0.12, 5);
      this.mass = m;
      const cum = []; let acc = 0;
      for (let z = 1; z <= NE; z++) { acc += body.comp[z] / m; cum.push(acc); }
      const radio = body.comp[8] / m;
      // the slice's floor is the top of the mantle: warmer for bigger, younger, more radioactive worlds
      this.coreT0 = 400 + 900 * Math.min(1, m / 20) + 8000 * radio + Math.min(600, body.heat * 0.2);
      this.coreT = this.coreT0;
      this.age0 = this.tick;
      // start near the temperature the starlight alone would hold it at
      const Ttop = A.clamp(288 * Math.pow(Math.max(body.flux, 1e-4), 0.25) + 40, 60, 2000);
      const fill = Math.floor(H * 0.86);
      const top = H - fill;
      this.life.clear();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        this.en[i] = 0;
        if (y < top) { this.mol[i] = 0; this.T[i] = 0; this.ph[i] = VAC; continue; }
        const u = r.float() * acc;
        let z = 1; while (z < NE && cum[z - 1] < u) z++;
        this.mol[i] = atomMol[z];
        const depth = (y - top) / fill;
        this.T[i] = Ttop + (this.coreT - Ttop) * Math.pow(depth, 3) + r.float() * 30;
        this.ph[i] = phaseOf(this.mol[i], this.T[i]);
      }
      this.anneal(first ? 24 : 12);
      this.reformedAt = this.tick;
    }

    // The accretion era, compressed: the same reaction law runs on the young
    // material while it is still churning (every cell mobile), and the heat
    // those reactions release is assumed radiated away over that long era.
    anneal(passes) {
      const { mol, T, ph } = this;
      const T0 = Float32Array.from(T);
      const n = N * passes;
      for (let k = 0; k < n; k++) {
        const i = rint(N);
        if (!mol[i]) continue;
        // churning: partners come from a little way off, not only next door
        const yy = ((i / W) | 0) + rint(7) - 3;
        if (yy < 0 || yy >= H) continue;
        const j = yy * W + (((i % W) + rint(7) - 3 + W) % W);
        if (j === i) continue;
        const ti = T[i], tj = T[j];
        T[i] = Math.max(ti, 650); if (mol[j]) T[j] = Math.max(tj, 650);
        this.reactPair(i, j, K.ACT * 0.6, 0, true);
        T[i] = T0[i] || T0[j] || ti; if (mol[j]) T[j] = T0[j] || T0[i] || tj; else T[j] = 0;
      }
      for (let i = 0; i < N; i++) ph[i] = phaseOf(mol[i], T[i]);
    }

    swap(i, j) {
      const m = this.mol[i]; this.mol[i] = this.mol[j]; this.mol[j] = m;
      const t = this.T[i]; this.T[i] = this.T[j]; this.T[j] = t;
      const p = this.ph[i]; this.ph[i] = this.ph[j]; this.ph[j] = p;
      const e = this.en[i]; this.en[i] = this.en[j]; this.en[j] = e;
      const a = this.poly[i], b = this.poly[j];
      if (a >= 0 || b >= 0) {
        this.poly[i] = b; this.poly[j] = a;
        const c = this.pc[i]; this.pc[i] = this.pc[j]; this.pc[j] = c;
        this.life.reown(i); this.life.reown(j);
      }
      const s = this.tick;
      this.stamp[i] = s; this.stamp[j] = s;
    }

    dens(i) {
      const p = this.ph[i], m = this.mol[i];
      if (p === VAC) return 0;
      if (p === GAS) return (P.mass[m] * K.GASD) / Math.max(this.T[i], 3);
      if (p === LIQ) return P.dL[m] * (1 - 0.00012 * this.T[i]);
      return P.dS[m];
    }

    // ---- one tick of reality -------------------------------------------------
    step(env) {
      this.tick++;
      this.radiate(env);
      this.conduct();
      this.phases();
      this.move();
      this.react();
      this.decay();
      this.life.step(env);
      if (env.strip > 1e-7) this.strip(env.strip);
      this.coreT = this.coreT0 * (0.35 + 0.65 * Math.exp(-(this.tick - this.age0) / 60000));
      const dayLen = env.dayLen || 1200;
      this.dayPhase += 6.283185 / dayLen;
    }

    radiate(env) {
      const { mol, T, ph } = this;
      const F = env.flux * K.LIGHT;
      const Eg = 1.4 * (env.starTeff || 5000);
      const sig = K.SIGMA;
      for (let x = 0; x < W; x++) {
        // starlight down the column
        const c = Math.cos((x / W) * 6.283185 - this.dayPhase);
        let I = c > 0 ? F * c : 0;
        this.sun[x] = I;
        let tau = 1;
        for (let y = 0; y < H; y++) {
          const i = y * W + x;
          const p = ph[i];
          if (p === VAC) continue;
          const m = mol[i];
          const C = P.C[m] * CFRAC[p];
          if (I > 1e-3) {
            let a;
            if (p === GAS) a = P.gasAbs[m];
            else if (p === LIQ) a = P.liqAbs[m];
            else a = 1 - P.albedo[m];
            const q = I * a;
            T[i] += q / C;
            this.sunIn += q;
            if (p === GAS) {
              // a photon energetic enough can tear a molecule apart
              if (P.n[m] > 1 && rnd() < q * 0.02) this.photolyse(i, Eg);
            } else if (p === LIQ && this.poly[i] >= 0) {
              this.en[i] += q * 6;
              if (rnd() < q * 0.0004 * (Eg / 8000) * (Eg / 8000)) this.life.killOne(i);
            }
            I = p === SOL ? 0 : I * (1 - a);
          }
          // thermal emission to space through what is above
          const em = p === GAS ? P.ir[m] : 1;
          const Ti = T[i];
          let out = sig * Ti * Ti * Ti * Ti * em * tau;
          const cap = 0.3 * (Ti - 3) * C;
          if (out > cap) out = cap;
          T[i] = Ti - out / C;
          this.heatOut += out;
          tau *= 1 - em;
          if (tau < 0.005 && I < 1e-3) break;
        }
      }
      // interior heat at the floor
      const b = (H - 1) * W;
      for (let x = 0; x < W; x++) { const i = b + x; if (mol[i]) T[i] += (this.coreT - T[i]) * 0.01; }
    }

    photolyse(i, Eg) {
      const x = i % W, y = (i / W) | 0;
      const dir = rint(4);
      const j = dir === 0 ? (y > 0 ? i - W : -1) : dir === 1 ? (y < H - 1 ? i + W : -1) : dir === 2 ? y * W + ((x + 1) % W) : y * W + ((x + W - 1) % W);
      if (j < 0 || this.mol[j] !== 0) return;
      const m = this.mol[i];
      const s = split[m]; if (!s.length) return;
      const k = rint(s.length >> 1) << 1;
      const at = s[k], rest = s[k + 1];
      const dE = P.E[at] + P.E[rest] - P.E[m];
      if (dE > Eg) return;
      // the photon's energy goes into the broken bond, not into heat
      const Ti = this.T[i] - Math.max(0, dE) / P.C[m];
      if (Ti < 3) return;
      this.mol[i] = rest; this.mol[j] = at; this.T[j] = Ti;
      this.ph[i] = phaseOf(rest, Ti); this.ph[j] = phaseOf(at, Ti);
      this.photolysed++;
    }

    conduct() {
      const { mol, T, ph } = this;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          const i = row + x;
          const p = ph[i]; if (p === VAC) continue;
          const ci = P.C[mol[i]] * CFRAC[p], ki = COND[p];
          // right neighbour (wrapping)
          const j = row + (x === W - 1 ? 0 : x + 1);
          const pj = ph[j];
          if (pj !== VAC) {
            const cj = P.C[mol[j]] * CFRAC[pj];
            const k = (ki < COND[pj] ? ki : COND[pj]) * (ci < cj ? ci : cj);
            const q = k * (T[j] - T[i]);
            T[i] += q / ci; T[j] -= q / cj;
          }
          if (y < H - 1) {
            const d = i + W, pd = ph[d];
            if (pd !== VAC) {
              const cd = P.C[mol[d]] * CFRAC[pd];
              const k = (ki < COND[pd] ? ki : COND[pd]) * (ci < cd ? ci : cd);
              const q = k * (T[d] - T[i]);
              T[i] += q / ci; T[d] -= q / cd;
            }
          }
        }
      }
    }

    phases() {
      const { mol, T, ph, poly } = this;
      for (let i = 0; i < N; i++) {
        const m = mol[i]; if (!m) continue;
        const t = T[i];
        const np = t < P.Tm[m] ? SOL : t < P.Tb[m] ? LIQ : GAS;
        if (np !== ph[i]) {
          ph[i] = np;
          if (np === GAS && poly[i] >= 0) this.life.killCell(i);
        }
      }
    }

    move() {
      const { mol, T, ph, stamp } = this;
      const s = this.tick;
      const g = this.g;
      for (let y = H - 1; y >= 0; y--) {
        const flip = (y + s) & 1;
        const row = y * W;
        for (let xi = 0; xi < W; xi++) {
          const x = flip ? xi : W - 1 - xi;
          const i = row + x;
          if (stamp[i] === s) continue;
          const p = ph[i];
          if (p === VAC) continue;
          if (p === SOL) {
            if (y < H - 1) {
              const j = i + W;
              if (ph[j] !== SOL && this.dens(j) < this.dens(i)) { this.swap(i, j); continue; }
              if (rnd() < 0.06) {
                const dx = rnd() < 0.5 ? 1 : W - 1;
                const sx = row + ((x + dx) % W), d = sx + W;
                if (ph[sx] !== SOL && ph[d] !== SOL && this.dens(d) < this.dens(i)) { this.swap(i, d); continue; }
              }
            }
          } else if (p === LIQ) {
            const di = this.dens(i);
            if (y < H - 1) {
              const j = i + W;
              if (ph[j] !== SOL && this.dens(j) < di) { this.swap(i, j); continue; }
              const dx = rnd() < 0.5 ? 1 : W - 1;
              const d1 = (y + 1) * W + ((x + dx) % W);
              if (ph[d1] !== SOL && ph[row + ((x + dx) % W)] !== SOL && this.dens(d1) < di) { this.swap(i, d1); continue; }
            }
            // spread sideways over anything lighter
            const dx = rnd() < 0.5 ? 1 : W - 1;
            let to = -1, xx = x;
            for (let k = 0; k < 4; k++) {
              xx = (xx + dx) % W;
              const t = row + xx;
              if (ph[t] === SOL || ph[t] === LIQ) break;
              if (this.dens(t) < di) to = t;
            }
            if (to >= 0) { this.swap(i, to); continue; }
            if (rnd() < 0.08) {
              const t = row + ((x + dx) % W);
              if (ph[t] === LIQ && stamp[t] !== s) this.swap(i, t);
            }
          } else {
            // gas: random walk, held by gravity in proportion to mass over temperature
            const m = mol[i];
            const q = Math.exp((-K.GRIP * g * P.mass[m]) / Math.max(T[i], 3));
            const r = rnd();
            let j = -1, vertical = 0;
            if (r < 0.5) {
              if (rnd() < q / (1 + q)) { if (y > 0) { j = i - W; vertical = -1; } }
              else if (y < H - 1) { j = i + W; vertical = 1; }
            } else {
              j = row + ((x + (r < 0.75 ? 1 : W - 1)) % W);
            }
            if (j < 0) {
              if (y === 0 && vertical === 0) this.escape(i, q);
              continue;
            }
            const pj = ph[j];
            if (pj === VAC) {
              // free expansion: keep going while the way is empty
              let to = j;
              for (let k = 0; k < 5; k++) {
                const nx = vertical ? to + vertical * W : (j === row + ((x + 1) % W) ? row + (((to % W) + 1) % W) : row + (((to % W) + W - 1) % W));
                if (nx < 0 || nx >= N || ph[nx] !== VAC) break;
                to = nx;
              }
              this.swap(i, to);
              if (to < W && rnd() < 0.3) this.escape(to, q);
              continue;
            }
            if (pj === GAS) {
              if (vertical) {
                const dj = this.dens(j), di = this.dens(i);
                if ((vertical > 0 && di > dj) || (vertical < 0 && di < dj) || rnd() < 0.15) this.swap(i, j);
              } else if (rnd() < 0.5) this.swap(i, j);
            } else if (pj === LIQ && vertical > 0 && rnd() < 0.02) {
              // gas dissolving into / bubbling through liquid
              if (this.dens(j) < this.dens(i)) this.swap(i, j);
            }
            if (y === 0 && rnd() < 0.3) this.escape(i, q);
          }
        }
      }
    }

    // Starlight is boiling this body's light gas away (cosmos.js measures how
    // fast); the same fraction of gas leaves the surface model, lightest first.
    strip(rate) {
      const tries = 256;
      for (let k = 0; k < tries; k++) {
        const i = rint(N);
        if (this.ph[i] !== GAS) continue;
        const w = Math.min(2, 4 / P.mass[this.mol[i]]);
        if (rnd() < rate * (N / tries) * w) {
          if (this.poly[i] >= 0) this.life.killCell(i);
          this.mol[i] = 0; this.T[i] = 0; this.ph[i] = VAC; this.escaped++;
        }
      }
    }

    // the fastest gas molecules at the top of the column leave the world
    escape(i, q) {
      if (this.ph[i] !== GAS) return;
      const p = 0.08 * Math.pow(q, 14);
      if (rnd() < p) {
        if (this.poly[i] >= 0) this.life.killCell(i);
        this.mol[i] = 0; this.T[i] = 0; this.ph[i] = VAC; this.escaped++;
      }
    }

    neighbour(i) {
      const x = i % W, y = (i / W) | 0;
      switch (rint(4)) {
        case 0: return y > 0 ? i - W : -1;
        case 1: return y < H - 1 ? i + W : -1;
        case 2: return y * W + ((x + 1) % W);
        default: return y * W + ((x + W - 1) % W);
      }
    }

    // ---- chemistry: atoms rearrange whenever the energy allows -------------------
    react() {
      const n = (N * 0.05) | 0;
      for (let k = 0; k < n; k++) {
        const i = rint(N);
        if (!this.mol[i]) continue;
        const j = this.neighbour(i);
        if (j < 0) continue;
        this.reactPair(i, j, K.ACT, 0);
      }
    }

    // Try one rearrangement between cells i and j. `barrier` is the activation
    // energy; `harvest` > 0 means a catalyst at i keeps that share of any energy
    // released (and may spend its store to drive an uphill reaction).
    reactPair(i, j, barrier, harvest, churn) {
      const { mol, T, ph } = this;
      const mi = mol[i], mj = mol[j];
      if (!mi) return false;
      const pi = ph[i], pj = ph[j];
      const Tm = pj === VAC ? T[i] : 0.5 * (T[i] + T[j]);
      if (Tm < 5) return false;
      const mob = harvest || churn ? 1 : pj === VAC ? MOB[pi] : Math.max(MOB[pi], MOB[pj]);
      if (mj === 0) {
        // shed an atom into empty space
        const s = split[mi]; if (!s.length) return false;
        const k = rint(s.length >> 1) << 1;
        const at = s[k], rest = s[k + 1];
        const dE = P.E[at] + P.E[rest] - P.E[mi];
        if (rnd() >= mob * Math.exp(-(barrier + Math.max(0, dE)) / Tm)) return false;
        const Tn = T[i] - dE / P.C[mi];
        if (Tn < 3) return false;
        mol[i] = rest; mol[j] = at; T[i] = Tn; T[j] = Tn;
        ph[i] = phaseOf(rest, Tn); ph[j] = phaseOf(at, Tn);
        if (ph[i] === GAS && this.poly[i] >= 0) this.life.killCell(i);
        return true;
      }
      const cm = combine[mi * NM + mj];
      if (cm && rnd() < 0.5) {
        const dE = P.E[cm] - P.E[mi] - P.E[mj];
        if (rnd() >= mob * Math.exp(-barrier / Tm)) return false;
        let heat = -dE;
        if (harvest) { const keep = heat * harvest; this.en[i] += keep * 0.02; heat -= keep; }
        const Ci = P.C[mi], Cj = P.C[mj];
        const Tn = (Ci * T[i] + Cj * T[j] + heat) / P.C[cm];
        mol[i] = cm; T[i] = Tn; ph[i] = phaseOf(cm, Tn);
        mol[j] = 0; T[j] = 0; ph[j] = VAC;
        this.en[i] += this.en[j]; this.en[j] = 0;
        if (this.poly[j] >= 0) {
          if (ph[i] === LIQ) this.life.pour(j, i);
          else this.life.killCell(j);
        }
        if (ph[i] === GAS && this.poly[i] >= 0) this.life.killCell(i);
        return true;
      }
      // hand one atom across
      const s = split[mi]; if (!s.length) return false;
      const k = rint(s.length >> 1) << 1;
      const at = s[k], rest = s[k + 1];
      const nj = combine[mj * NM + at];
      if (!nj) return false;
      const dE = P.E[rest] + P.E[nj] - P.E[mi] - P.E[mj];
      if (rnd() >= mob * Math.exp(-(barrier + Math.max(0, dE)) / Tm)) return false;
      let heat = -dE;
      // a catalyst lowers the barrier only; it can keep part of what is released, never pay
      if (harvest && heat > 0) { const keep = heat * harvest; this.en[i] += keep * 0.02; heat -= keep; }
      const Ci = P.C[rest], Cj = P.C[nj];
      const Tn = (P.C[mi] * T[i] + P.C[mj] * T[j] + heat) / (Ci + Cj);
      if (Tn < 3) return false;
      mol[i] = rest; mol[j] = nj; T[i] = Tn; T[j] = Tn;
      ph[i] = phaseOf(rest, Tn); ph[j] = phaseOf(nj, Tn);
      if (ph[i] === GAS && this.poly[i] >= 0) this.life.killCell(i);
      if (ph[j] === GAS && this.poly[j] >= 0) this.life.killCell(j);
      return true;
    }

    decay() {
      const tries = 64;
      for (let k = 0; k < tries; k++) {
        const i = rint(N);
        const m = this.mol[i];
        if (!m || !P.radio[m]) continue;
        if (rnd() < P.radio[m] * (N / tries)) {
          const nm = decayTo[m];
          if (!nm) continue;
          this.mol[i] = nm;
          this.T[i] += 3000 / P.C[nm];
          this.ph[i] = phaseOf(nm, this.T[i]);
          // the decay's radiation scrambles nearby strands
          for (let d = 0; d < 6; d++) {
            const x = (i % W) + rint(7) - 3, y = ((i / W) | 0) + rint(7) - 3;
            if (y < 0 || y >= H) continue;
            const c = y * W + ((x + W) % W);
            if (this.poly[c] >= 0) this.life.mutateCell(c, 2);
          }
        }
      }
    }

    // a falling body arrives: heat, a crater, and its material
    impact(mass, energy, comp) {
      const x0 = rint(W);
      let ys = 0; while (ys < H - 1 && (this.ph[ys * W + x0] === VAC || this.ph[ys * W + x0] === GAS)) ys++;
      const R = Math.round(A.clamp(Math.sqrt(mass) * 8, 2, 26));
      const dT = Math.min(5000, 300 + energy * 40 / Math.max(mass, 0.05));
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const d2 = dx * dx + dy * dy; if (d2 > R * R) continue;
        const y = ys + dy; if (y < 0 || y >= H) continue;
        const i = y * W + ((x0 + dx + W) % W);
        if (!this.mol[i]) continue;
        const f = 1 - Math.sqrt(d2) / (R + 1);
        this.T[i] += dT * f;
        if (d2 < R * R * 0.35 && dy < 0) { if (this.poly[i] >= 0) this.life.killCell(i); this.mol[i] = 0; this.T[i] = 0; this.ph[i] = VAC; }
      }
      // deliver the impactor's own atoms
      const cum = []; let acc = 0;
      for (let z = 1; z <= NE; z++) { acc += comp[z]; cum.push(acc); }
      const n = Math.round(A.clamp(mass * 60, 4, 300));
      for (let k = 0; k < n; k++) {
        const x = (x0 + rint(2 * R + 1) - R + W) % W;
        let y = 0; while (y < H - 1 && this.mol[(y + 1) * W + x] === 0) y++;
        const i = y * W + x; if (this.mol[i]) continue;
        const u = rnd() * acc; let z = 1; while (z < NE && cum[z - 1] < u) z++;
        this.mol[i] = atomMol[z]; this.T[i] = 300 + dT; this.ph[i] = phaseOf(this.mol[i], this.T[i]);
      }
      this.lastImpact = { tick: this.tick, x: x0, R };
    }

    cell(i) {
      return { mol: this.mol[i], T: this.T[i], ph: this.ph[i], poly: this.poly[i], pc: this.pc[i], en: this.en[i] };
    }
  }

  Surface.W = W; Surface.H = H; Surface.VAC = VAC; Surface.SOL = SOL; Surface.LIQ = LIQ; Surface.GAS = GAS;
  Surface.rnd = rnd; Surface.rint = rint; Surface.phaseOf = phaseOf;
  A.Surface = Surface;
})();
