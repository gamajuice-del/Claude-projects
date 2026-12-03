// AXIOM surface host: keeps a set of world surfaces running.
// Runs inside a Web Worker (one per core) or, if workers are unavailable,
// on the page itself. It only schedules and reports; the worlds follow
// their own laws.
(function () {
  const A = globalThis.AXIOM;
  const now = () => (globalThis.performance ? performance.now() : Date.now());

  class SurfaceHost {
    constructor(post) {
      this.post = post;
      this.worlds = new Map();
      this.order = [];
      this.rr = 0;
      this.focus = -1;
      this.rate = 30;       // ticks per real second each world is owed
      this.last = now();
      this.lastFrame = 0;
    }

    handle(m) {
      switch (m.type) {
        case 'create': {
          const S = new A.Surface(m.body, m.seed);
          this.worlds.set(m.id, { id: m.id, S, env: m.env, debt: 0, statAt: 0, prev: null, seen: new Set(), mem: {}, lagged: 0 });
          this.order = [...this.worlds.keys()];
          break;
        }
        case 'env': for (const u of m.list) { const w = this.worlds.get(u.id); if (w) w.env = u; } break;
        case 'impact': { const w = this.worlds.get(m.id); if (w) w.S.impact(m.mass, m.energy, m.comp); break; }
        case 'reform': {
          const w = this.worlds.get(m.id);
          if (w) { w.S.form(m.body, false); w.prev = null; this.post({ type: 'discovery', id: m.id, items: [{ key: 'reform:' + w.S.tick, text: 'The surface was melted down and is reforming from scratch.' }] }); }
          break;
        }
        case 'remove': this.worlds.delete(m.id); this.order = [...this.worlds.keys()]; break;
        case 'focus': this.focus = m.id; this.lastFrame = 0; break;
        case 'rate': this.rate = m.rate; break;
        case 'inspect': this.inspect(m); break;
      }
    }

    // Run worlds for up to `budget` ms, honouring the time each is owed.
    run(budget) {
      const t0 = now();
      const dt = Math.min(0.5, (t0 - this.last) / 1000);
      this.last = t0;
      const cap = this.rate * 0.6;
      for (const w of this.worlds.values()) { w.debt = Math.min(cap, w.debt + this.rate * dt); }
      const f = this.worlds.get(this.focus);
      if (f) {
        while (f.debt >= 1 && now() - t0 < budget * 0.65) { f.S.step(f.env); f.debt--; }
        if (now() - t0 - budget * 0.65 > 0) f.lagged++;
      }
      // everyone else, one tick at a time, round robin
      const n = this.order.length;
      let idle = 0;
      while (n && idle < n && now() - t0 < budget) {
        const w = this.worlds.get(this.order[this.rr++ % n]);
        if (!w || w === f || w.debt < 1) { idle++; continue; }
        idle = 0;
        w.S.step(w.env); w.debt--;
      }
      // reports
      const t = now();
      for (const w of this.worlds.values()) {
        const every = w === f ? 700 : 2500;
        if (t - w.statAt > every) { w.statAt = t + Math.random() * 300; this.report(w); break; }
      }
      if (f && t - this.lastFrame > 45) { this.lastFrame = t; this.frame(f); }
    }

    report(w) {
      const st = A.observe.analyze(w.S);
      const found = A.observe.discoveries(st, w.prev, w.seen, w.mem);
      w.prev = st;
      this.post({ type: 'stats', id: w.id, stats: st });
      if (found.length) this.post({ type: 'discovery', id: w.id, items: found, tick: w.S.tick });
    }

    // a picture of the focused world, plus a colour for each parcel's strands
    frame(w) {
      const S = w.S, N = S.N, life = S.life;
      const hue = new Uint16Array(N);
      const counts = new Map();
      const keys = new Int32Array(life.count);
      const PL = A.laws.K.PL;
      for (let n = 0; n < life.count; n++) {
        const k = life.act[n], o = k * PL;
        let h = 2166136261;
        for (let i = 0; i < PL; i++) { h ^= life.tape[o + i]; h = Math.imul(h, 16777619); }
        keys[n] = h;
        counts.set(h, (counts.get(h) || 0) + 1);
      }
      for (let n = 0; n < life.count; n++) {
        const k = life.act[n], c = life.owner[k];
        if (c < 0 || hue[c]) continue;
        const h = keys[n] >>> 0;
        const many = counts.get(keys[n]) >= 5;
        hue[c] = 1 + (h % 360) + (many ? 512 : 0);
      }
      const msg = {
        type: 'frame', id: w.id, tick: S.tick, dayPhase: S.dayPhase, g: S.g,
        mol: S.mol.slice(), T: S.T.slice(), ph: S.ph.slice(), pc: S.pc.slice(), hue, sun: S.sun.slice(),
        lastImpact: S.lastImpact || null,
      };
      this.post(msg, [msg.mol.buffer, msg.T.buffer, msg.ph.buffer, msg.pc.buffer, msg.hue.buffer, msg.sun.buffer]);
    }

    inspect(m) {
      const w = this.worlds.get(m.id);
      if (!w) return;
      const S = w.S, life = S.life, c = m.cell;
      const PL = A.laws.K.PL, G = A.laws.MONOMER_GLYPH;
      const seqOf = (k) => { let s = ''; for (let i = 0; i < PL; i++) s += G[life.tape[k * PL + i]]; return s; };
      const strands = [];
      for (let k = S.poly[c]; k >= 0; k = life.next[k]) strands.push({ seq: seqOf(k), age: S.tick - life.born[k] });
      // how many copies of each exist anywhere on this world
      if (strands.length) {
        const want = new Map(strands.map((s) => [s.seq, 0]));
        for (let n = 0; n < life.count; n++) { const s = seqOf(life.act[n]); if (want.has(s)) want.set(s, want.get(s) + 1); }
        for (const s of strands) s.copies = want.get(s.seq);
      }
      this.post({ type: 'inspect', id: m.id, cell: c, mol: S.mol[c], T: S.T[c], ph: S.ph[c], en: S.en[c], strands, req: m.req });
    }
  }

  A.SurfaceHost = SurfaceHost;
})();
