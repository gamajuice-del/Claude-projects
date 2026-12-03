// Headless check: run a universe and report what formed.
// usage: node tools/cosmos-run.js <seed> <steps>
require('../src/core.js'); require('../src/laws.js'); require('../src/cosmos.js');
const A = globalThis.AXIOM;
const seed = +process.argv[2] || 1, steps = +process.argv[3] || 6000;
const c = new A.Cosmos(seed);
const t0 = Date.now();
const ev = {};
for (let s = 0; s < steps; s += 200) {
  c.step(200);
  for (const e of c.events) ev[e.type] = (ev[e.type] || 0) + 1;
  c.events.length = 0;
  if ((s / 200) % 5 === 0) {
    const k = {}; for (const b of c.bodies) k[b.kind] = (k[b.kind] || 0) + 1;
    console.log(`step ${s + 200} t=${c.t.toFixed(0)} n=${c.bodies.length} ${JSON.stringify(k)} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
console.log('events', ev);
{ let bound=0, hz=0; for (const b of c.bodies) { if (b.kind!=='planet') continue; let best=null,bd=1e9; for (const st of c.stars){const d=Math.hypot(b.x-st.x,b.y-st.y); if(d<bd){bd=d;best=st;}} if(!best) continue; const rv=Math.hypot(b.vx-best.vx,b.vy-best.vy); if (rv*rv < 2*best.m/bd*0.8) { bound++; if (b.flux>0.3&&b.flux<3) hz++; } } console.log('SUMMARY stars',c.stars.length,'planets',c.bodies.filter(b=>b.kind==='planet').length,'bound',bound,'temperate',hz); }
for (const st of c.stars.slice().sort((a,b)=>b.m-a.m)) {
  const sat = c.bodies.filter(b=>b!==st && b.kind==='planet' && Math.hypot(b.x-st.x,b.y-st.y)<900);
  const desc = sat.map(b=>{const d=Math.hypot(b.x-st.x,b.y-st.y); const rv=Math.hypot(b.vx-st.vx,b.vy-st.vy); const vc=Math.sqrt(st.m/d); return `${b.m.toFixed(1)}@${d.toFixed(0)}(v${(rv/vc).toFixed(2)},F${b.flux.toFixed(2)},Ae${Math.round(100*b.comp[1]/b.m)})`}).join(' ');
  console.log(`STAR ${st.m.toFixed(0)} ${st.kind} L${st.lum.toFixed(0)} T${st.teff.toFixed(0)}: ${desc}`);
}
const big = c.bodies.filter((b) => b.m > 1).sort((a, b) => b.m - a.m).slice(0, 30);
for (const b of big) {
  // nearest star & distance
  let ns = null, nd = 1e9;
  for (const s of c.stars) { if (s === b) continue; const d = Math.hypot(s.x - b.x, s.y - b.y); if (d < nd) { nd = d; ns = s; } }
  const comp = []; for (let z = 1; z <= 8; z++) if (b.comp[z] / b.m > 0.03) comp.push(A.laws.ELEMENTS[z].sym + Math.round((100 * b.comp[z]) / b.m));
  console.log(b.kind.padEnd(8), 'm', b.m.toFixed(1).padStart(7), 'r', b.r.toFixed(1).padStart(5), 'flux', b.flux.toFixed(3).padStart(8), 'dStar', nd.toFixed(0).padStart(5), 'lum', b.lum.toFixed(0), 'teff', b.teff.toFixed(0), comp.join(' '));
}
