// AXIOM polymers: long chains that can form in liquid where backbone atoms
// (valence 3 or more) are present, break apart with heat and hard light,
// drift through the liquid, and react with one another on contact.
//
// When two strands touch, they join end to end for a moment. The joined
// chain then acts on itself, monomer by monomer, the way laws.js describes
// (two binding sites that shift, nudge, template and loop), for as long as
// the pair has energy to spend. Then they part.
//
// There is no reproduction, metabolism or goal in this file. If a sequence
// happens to template itself onto its partner, more of it exists afterwards.
// That is the whole story.
(function () {
  const A = globalThis.AXIOM;
  const { K } = A.laws;
  const PL = K.PL, PA = K.PALPHA, L2 = PL * 2;
  const CAP = 16000;
  const PER_CELL = 8;     // a parcel of liquid can carry this many dissolved strands
  const MAX_STEPS = 600;
  const THERMAL = 30;     // energy thermal agitation lends a dissolved strand each tick
  const ENV = (globalThis.process && globalThis.process.env) || {};
  const ACTIVATE = +ENV.AX_ACT || 400;   // energy a joined pair needs before it can react at all
  const SPAWN = +ENV.AX_SPAWN || 0.2;    // chance a backbone-touching liquid parcel assembles a strand
  const EMAX = 800;       // energy one strand's worth of parcel can hold

  class Life {
    constructor(S) {
      this.S = S;
      this.tape = new Uint8Array(CAP * PL);
      this.owner = new Int32Array(CAP).fill(-1);
      this.next = new Int32Array(CAP).fill(-1);
      this.born = new Uint32Array(CAP);
      this.act = new Int32Array(CAP);   // dense list of living strands
      this.pos = new Int32Array(CAP).fill(-1);
      this.count = 0;
      this.free = [];
      for (let k = CAP - 1; k >= 0; k--) this.free.push(k);
      this.buf = new Uint8Array(L2);
      this.interactions = 0; this.steps = 0; this.copies = 0;
      this.formed = 0; this.broken = 0;
    }
    clear() {
      for (let n = 0; n < this.count; n++) { const k = this.act[n]; this.owner[k] = -1; this.pos[k] = -1; this.next[k] = -1; }
      this.count = 0; this.free.length = 0;
      for (let k = CAP - 1; k >= 0; k--) this.free.push(k);
      this.S.poly.fill(-1); this.S.pc.fill(0);
    }
    link(k, c) {
      const S = this.S;
      this.next[k] = S.poly[c]; S.poly[c] = k; this.owner[k] = c; S.pc[c]++;
    }
    unlink(k) {
      const S = this.S, c = this.owner[k];
      if (c < 0) return;
      let p = S.poly[c];
      if (p === k) S.poly[c] = this.next[k];
      else { while (p >= 0 && this.next[p] !== k) p = this.next[p]; if (p >= 0) this.next[p] = this.next[k]; }
      this.next[k] = -1; this.owner[k] = -1; S.pc[c]--;
    }
    spawn(cell) {
      if (!this.free.length || this.S.pc[cell] >= PER_CELL) return -1;
      const k = this.free.pop();
      const t = this.tape, o = k * PL;
      for (let i = 0; i < PL; i++) t[o + i] = A.Surface.rint(PA);
      this.link(k, cell); this.born[k] = this.S.tick;
      this.pos[k] = this.count; this.act[this.count++] = k;
      this.formed++;
      return k;
    }
    kill(k) {
      if (k < 0 || this.pos[k] < 0) return;
      this.unlink(k);
      const p = this.pos[k], last = this.act[--this.count];
      this.act[p] = last; this.pos[last] = p; this.pos[k] = -1;
      this.free.push(k);
      this.broken++;
    }
    killCell(c) { while (this.S.poly[c] >= 0) this.kill(this.S.poly[c]); }
    killOne(c) { const k = this.S.poly[c]; if (k >= 0) this.kill(k); }
    // after two cells swap their contents, the strands' addresses follow
    reown(c) { for (let k = this.S.poly[c]; k >= 0; k = this.next[k]) this.owner[k] = c; }
    // strands in parcel `from` join parcel `to` (where they fit)
    pour(from, to) {
      const S = this.S;
      while (S.poly[from] >= 0) {
        const k = S.poly[from];
        if (S.pc[to] < PER_CELL) { this.unlink(k); this.link(k, to); } else this.kill(k);
      }
    }
    mutate(k, n) {
      const o = k * PL;
      for (let i = 0; i < n; i++) this.tape[o + A.Surface.rint(PL)] = A.Surface.rint(PA);
    }
    mutateCell(c, n) { for (let k = this.S.poly[c]; k >= 0; k = this.next[k]) this.mutate(k, n); }
    pick(c) {
      const S = this.S, n = S.pc[c];
      if (!n) return -1;
      let k = S.poly[c];
      for (let r = A.Surface.rint(n); r > 0 && k >= 0; r--) k = this.next[k];
      return k;
    }

    step(env) {
      const S = this.S, W = S.W, H = S.H, N = S.N;
      const { mol, ph, pc, T, en } = S;
      const P = A.laws.P;
      const rnd = A.Surface.rnd, rint = A.Surface.rint;
      // -- formation: liquid touching backbone-bearing molecules
      const tries = 1500;
      for (let n = 0; n < tries; n++) {
        const i = rint(N);
        if (ph[i] !== 2 || pc[i] >= PER_CELL) continue;
        const x = i % W, y = (i / W) | 0;
        const yy = y + rint(3) - 1; if (yy < 0 || yy >= H) continue;
        const j = yy * W + ((x + rint(3) - 1 + W) % W);
        if (!P.backbone[mol[j]] && !P.backbone[mol[i]]) continue;
        if (rnd() < SPAWN) this.spawn(i);
      }
      // -- every strand: breakdown with heat, energy from warmth, drift through liquid
      for (let n = this.count - 1; n >= 0; n--) {
        const k = this.act[n];
        const c = this.owner[k];
        if (ph[c] !== 2) continue; // locked in solid: dormant
        const t = T[c];
        if (rnd() < 0.001 * Math.exp((t - 450) / 40)) { this.kill(k); continue; }
        en[c] = Math.min(EMAX * pc[c], en[c] + THERMAL);
        if (rnd() < 0.25) {
          const x = c % W, y = (c / W) | 0;
          const r = rint(4);
          const d = r === 0 ? (y > 0 ? c - W : -1) : r === 1 ? (y < H - 1 ? c + W : -1) : y * W + ((x + (r === 2 ? 1 : W - 1)) % W);
          if (d >= 0 && ph[d] === 2 && pc[d] < PER_CELL) {
            const share = en[c] / pc[c];
            this.unlink(k); this.link(k, d);
            en[c] -= share; en[d] += share;
          }
        }
      }
      // -- encounters
      const want = this.count;
      for (let n = 0; n < want; n++) {
        if (!this.count) break;
        const a = this.act[rint(this.count)];
        const ca = this.owner[a];
        if (ph[ca] !== 2) continue;
        let cb = ca;
        if (pc[ca] < 2 || rnd() < 0.5) {
          const x = ca % W, y = (ca / W) | 0;
          const yy = y + rint(3) - 1; if (yy < 0 || yy >= H) continue;
          cb = yy * W + ((x + rint(3) - 1 + W) % W);
          if (ph[cb] !== 2) continue;
        }
        const b = this.pick(cb);
        if (b < 0 || b === a) continue;
        const budget = cb === ca ? en[ca] : en[ca] + en[cb];
        if (budget < ACTIVATE) continue;
        const lim = budget < MAX_STEPS ? budget | 0 : MAX_STEPS;
        const used = this.react(a, b, ca, cb, lim);
        if (cb === ca) en[ca] = Math.max(0, en[ca] - used);
        else {
          const fa = en[ca] / budget;
          en[ca] = Math.max(0, en[ca] - used * fa);
          en[cb] = Math.max(0, en[cb] - used * (1 - fa));
        }
        // thermal noise miscopies a monomer now and then
        if (rnd() < 0.012 * (T[ca] / 300)) this.mutate(rnd() < 0.5 ? a : b, 1);
      }
    }

    // The joined chain acts on itself.
    react(a, b, ca, cb, lim) {
      const t = this.tape, B = this.buf;
      const oa = a * PL, ob = b * PL;
      for (let i = 0; i < PL; i++) { B[i] = t[oa + i]; B[PL + i] = t[ob + i]; }
      let pc = 0, h0 = 0, h1 = 0, steps = 0, copies = 0;
      while (pc < L2 && steps < lim) {
        const o = B[pc];
        steps++;
        switch (o) {
          case 1: h0 = h0 === 0 ? L2 - 1 : h0 - 1; break;
          case 2: h0 = h0 === L2 - 1 ? 0 : h0 + 1; break;
          case 3: h1 = h1 === 0 ? L2 - 1 : h1 - 1; break;
          case 4: h1 = h1 === L2 - 1 ? 0 : h1 + 1; break;
          case 5: B[h0] = (B[h0] + PA - 1) % PA; break;
          case 6: B[h0] = (B[h0] + 1) % PA; break;
          case 7: B[h1] = B[h0]; copies++; break;
          case 8: B[h0] = B[h1]; copies++; break;
          case 9:
            if (B[h0] === 0) {
              let d = 1, p = pc;
              while (d && ++p < L2) { const q = B[p]; if (q === 9) d++; else if (q === 10) d--; }
              if (d) { pc = L2; continue; }
              pc = p;
            }
            break;
          case 10:
            if (B[h0] !== 0) {
              let d = 1, p = pc;
              while (d && --p >= 0) { const q = B[p]; if (q === 10) d++; else if (q === 9) d--; }
              if (d) { pc = L2; continue; }
              pc = p;
            }
            break;
          case 11: {
            // lower the barrier of the chemistry right here
            const host = pc < PL ? ca : cb;
            const j = this.S.neighbour(host);
            if (j >= 0 && this.S.reactPair(host, j, K.ACT * 0.15, 0.5)) this.S.catalysed++;
            break;
          }
        }
        pc++;
      }
      // the chemistry may have dissolved or moved what they sit in
      if (this.pos[a] >= 0) for (let i = 0; i < PL; i++) t[oa + i] = B[i];
      if (this.pos[b] >= 0) for (let i = 0; i < PL; i++) t[ob + i] = B[PL + i];
      this.interactions++; this.steps += steps; this.copies += copies;
      return steps;
    }

    tapeOf(k) { return this.tape.subarray(k * PL, k * PL + PL); }
  }

  A.Life = Life;
  A.lifeConst = { PL, PA, CAP, PER_CELL };
})();
