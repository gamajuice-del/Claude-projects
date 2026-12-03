// AXIOM universe: the cosmos, the worlds that have surfaces, and the
// instruments that log what happens. Main-thread side.
(function () {
  const A = globalThis.AXIOM;
  const { NE } = A.laws;

  const GENESIS_T = 11000;     // time the clouds get before the observer arrives
  const MAX_SURFACES = 22;

  class Universe {
    constructor(seed, onJournal) {
      this.seed = seed >>> 0;
      this.cosmos = new A.Cosmos(this.seed);
      this.surf = new Map();     // body id -> { body, host, stats, name }
      this.journal = [];
      this.onJournal = onJournal || (() => {});
      this.genesis = true;
      this.warp = 1;
      this.hosts = [];
      this.nextHost = 0;
      this.focus = -1;
      this.frame = null;
      this.inspectCb = null;
      this.lastEnv = 0;
      this.lastScan = 0;
      this.startHosts();
    }

    nameOf(b) {
      if (!b.name) b.name = A.makeName(A.hash32(this.seed, b.id));
      return b.name;
    }

    // ---- surface hosts: web workers where possible, else this page -----------
    startHosts() {
      const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
      let ok = false;
      try {
        for (let i = 0; i < n; i++) {
          const w = new Worker('src/worker.js');
          w.onmessage = (e) => this.onHost(e.data);
          w.onerror = (e) => { if (!this.local) { console.warn('worker failed, running worlds on the page', e.message); this.fallback(); } };
          this.hosts.push({ post: (m, t) => w.postMessage(m, t || []), worker: w });
        }
        ok = true;
      } catch (e) { ok = false; }
      if (!ok) this.fallback();
    }
    fallback() {
      if (this.local) return;
      for (const h of this.hosts) if (h.worker) h.worker.terminate();
      const host = new A.SurfaceHost((m) => this.onHost(m));
      this.local = host;
      this.hosts = [{ post: (m) => host.handle(m) }];
      // re-create any worlds that were living in the dead workers
      for (const [id, s] of this.surf) { s.host = 0; this.hosts[0].post(this.createMsg(s.body)); }
      if (this.focus >= 0) this.hosts[0].post({ type: 'focus', id: this.focus });
    }
    onHost(m) {
      const s = this.surf.get(m.id);
      if (m.type === 'stats') { if (s) s.stats = m.stats; }
      else if (m.type === 'discovery') { if (s) for (const it of m.items) this.log(it.text, s.body, 'world'); }
      else if (m.type === 'frame') { if (m.id === this.focus) this.frame = m; }
      else if (m.type === 'inspect') { if (this.inspectCb) this.inspectCb(m); }
    }

    createMsg(b) {
      return {
        type: 'create', id: b.id, seed: A.hash32(this.seed, b.id, 'surface'),
        body: { m: b.m, r: b.r, comp: Array.from(b.comp), heat: b.heat, flux: b.flux },
        env: this.envOf(b),
      };
    }
    envOf(b) {
      // a day is one turn of the body on its axis, in surface ticks
      const w = Math.abs(b.spin) || 0.002;
      const dayLen = A.clamp(6.283 / w * 2, 500, 6000);
      return { id: b.id, flux: b.flux, starTeff: b.starTeff || 5000, dayLen, strip: b.strip || 0 };
    }

    addSurface(b) {
      if (this.surf.has(b.id) || this.surf.size >= MAX_SURFACES * 1.5) return;
      const h = this.nextHost++ % this.hosts.length;
      this.surf.set(b.id, { body: b, host: h, stats: null, since: this.cosmos.t });
      b.surface = true;
      this.nameOf(b);
      this.hosts[h].post(this.createMsg(b));
    }
    removeSurface(id) {
      const s = this.surf.get(id);
      if (!s) return;
      this.hosts[s.host].post({ type: 'remove', id });
      this.surf.delete(id);
      if (this.focus === id) this.focus = -1;
    }

    // Which bodies get a simulated surface: worlds lit by a star come first,
    // then the most massive. (Unlit wanderers still get one when visited.)
    chooseSurfaces() {
      const cands = this.cosmos.bodies.filter((b) => b.kind === 'planet' && !this.surf.has(b.id) && b.m > 0.25);
      const score = (b) => (b.flux > 0.03 && b.flux < 30 ? 100 : 0) + Math.log(1 + b.m) * 10 + (1 - Math.abs(Math.log10(Math.max(b.flux, 1e-3)))) * 8;
      cands.sort((a, b) => score(b) - score(a));
      for (const b of cands) { if (this.surf.size >= MAX_SURFACES) break; this.addSurface(b); }
    }

    setFocus(id) {
      if (this.focus === id) return;
      this.focus = id;
      this.frame = null;
      for (const h of this.hosts) h.post({ type: 'focus', id });
    }
    inspect(id, cell, cb) {
      const s = this.surf.get(id); if (!s) return;
      this.inspectCb = cb;
      this.hosts[s.host].post({ type: 'inspect', id, cell });
    }

    log(text, body, kind) {
      const e = { t: this.cosmos.t, text, body: body ? body.id : -1, name: body ? this.nameOf(body) : '', kind };
      this.journal.push(e);
      if (this.journal.length > 400) this.journal.shift();
      this.onJournal(e);
    }

    // ---- per frame ------------------------------------------------------------
    update(realDt) {
      const c = this.cosmos;
      const t0 = performance.now();
      if (this.genesis) {
        while (performance.now() - t0 < 22 && c.t < GENESIS_T) c.step(4);
        this.drain(true);
        if (c.t >= GENESIS_T) {
          this.genesis = false;
          this.chooseSurfaces();
          this.log(`The clouds have collapsed into ${c.stars.length} stars and ${c.bodies.filter((b) => b.kind === 'planet').length} worlds. ${this.surf.size} worlds are being watched closely.`, null, 'cosmos');
        }
        return;
      }
      const want = Math.round(this.warp * realDt * 60);
      let done = 0;
      while (done < want && performance.now() - t0 < 9) { c.step(1); done++; }
      this.stepRate = done / Math.max(realDt, 1e-3) / 60;
      this.drain(false);
      const now = performance.now();
      if (now - this.lastEnv > 500) {
        this.lastEnv = now;
        const per = this.hosts.map(() => []);
        for (const [id, s] of this.surf) per[s.host].push(this.envOf(s.body));
        this.hosts.forEach((h, i) => { h.post({ type: 'env', list: per[i] }); h.post({ type: 'rate', rate: 30 * Math.max(1, this.stepRate || this.warp) }); });
      }
      if (now - this.lastScan > 6000) { this.lastScan = now; this.chooseSurfaces(); }
      if (this.local) this.local.run(this.focus >= 0 ? 9 : 5);
    }

    // turn cosmic events into consequences for surfaces and journal lines
    drain(quiet) {
      const c = this.cosmos;
      for (const e of c.events) {
        if (e.type === 'impact') {
          const tgt = e.target, imp = e.impactor;
          if (imp.surface && this.surf.has(imp.id)) {
            if (!quiet) this.log(`${this.nameOf(imp)} collided with ${this.nameOf(tgt)} and was destroyed.`, tgt, 'impact');
            this.removeSurface(imp.id);
          }
          const s = this.surf.get(tgt.id);
          if (s) {
            if (imp.surface || e.mass > tgt.m * 0.2) {
              this.hosts[s.host].post({ type: 'reform', id: tgt.id, body: { m: tgt.m, r: tgt.r, comp: Array.from(tgt.comp), heat: tgt.heat, flux: tgt.flux } });
              if (!quiet) this.log(`A giant impact has melted ${this.nameOf(tgt)}.`, tgt, 'impact');
            } else {
              const tot = e.mass || 1;
              const comp = Array.from(e.comp, (v) => v / tot);
              this.hosts[s.host].post({ type: 'impact', id: tgt.id, mass: e.mass, energy: e.energy, comp });
              if (!quiet && e.mass > 0.05) this.log(`An impactor of ${e.mass.toFixed(2)} mass units struck ${this.nameOf(tgt)}.`, tgt, 'impact');
            }
          }
        } else if (quiet) continue;
        else if (e.type === 'ignite') this.log(`A new star has ignited: ${this.nameOf(e.body)}.`, e.body, 'star');
        else if (e.type === 'giant') this.log(`${this.nameOf(e.body)} has exhausted its light fuel and swollen into a giant.`, e.body, 'star');
        else if (e.type === 'fade') this.log(`${this.nameOf(e.body)} has stopped fusing and is fading.`, e.body, 'star');
        else if (e.type === 'supernova') this.log(`${this.nameOf(e.body)} has collapsed and exploded, scattering ${e.count} fragments rich in heavy atoms.`, e.body, 'star');
      }
      c.events.length = 0;
      // surfaces of bodies that no longer exist
      for (const [id, s] of this.surf) if (s.body.dead) {
        let into = s.body; while (into.mergedInto) into = into.mergedInto;
        this.removeSurface(id);
        if (!quiet && into === s.body) this.log(`${this.nameOf(s.body)} has boiled away.`, s.body, 'impact');
      }
    }

    bodyById(id) { return this.cosmos.bodies.find((b) => b.id === id); }
  }

  A.Universe = Universe;
  A.GENESIS_T = GENESIS_T;
})();
