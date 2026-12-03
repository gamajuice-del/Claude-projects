// Headless check: form a universe, pick a world, and watch its surface evolve.
// usage: node tools/surface-run.js <seed> <cosmosSteps> <ticks> [pickIndex]
for (const f of ['core', 'laws', 'cosmos', 'life', 'surface', 'observe']) require(`../src/${f}.js`);
const A = globalThis.AXIOM;
const seed = +process.argv[2] || 1, csteps = +process.argv[3] || 8000, ticks = +process.argv[4] || 6000, pick = +process.argv[5] || 0;
const c = new A.Cosmos(seed);
c.step(csteps);
const cands = c.bodies.filter((b) => b.kind === 'planet').sort((a, b) => Math.abs(Math.log(Math.max(a.flux, 1e-3))) - Math.abs(Math.log(Math.max(b.flux, 1e-3))));
for (const [k,b] of cands.slice(0,14).entries()) { const cc=[]; for (let z=1;z<=8;z++) if (b.comp[z]/b.m>0.02) cc.push(A.laws.ELEMENTS[z].sym+Math.round(100*b.comp[z]/b.m)); console.log(k, 'm',b.m.toFixed(2),'F',b.flux.toFixed(2), cc.join(' ')); }
const body = cands[pick];
const comp = []; for (let z = 1; z <= 8; z++) if (body.comp[z] / body.m > 0.01) comp.push(A.laws.ELEMENTS[z].sym + Math.round((100 * body.comp[z]) / body.m));
console.log(`world m=${body.m.toFixed(2)} r=${body.r.toFixed(1)} flux=${body.flux.toFixed(2)} starT=${body.starTeff.toFixed(0)} spin=${body.spin.toFixed(4)} ${comp.join(' ')}`);
const S = new A.Surface(body, 1234 + pick);
console.log('g', S.g.toFixed(2), 'coreT', S.coreT.toFixed(0));
const t0 = Date.now();
let prev = null; const seen = new Set();
for (let t = 1; t <= ticks; t++) {
  S.step({ flux: body.flux, starTeff: body.starTeff, dayLen: 1200 });
  if (t % 500 === 0) {
    const st = A.observe.analyze(S);
    const f = (l) => l.map((x) => `${x.formula}:${x.count}`).join(' ');
    console.log(`t${t} ${((Date.now() - t0) / t).toFixed(2)}ms/tick surfT ${st.surfT.toFixed(0)} [${st.tMin.toFixed(0)}..${st.tMax.toFixed(0)}] ph ${st.nPh.join('/')} sea ${st.sea.toFixed(2)} ice ${st.ice.toFixed(2)} magma ${st.magma.toFixed(2)} gas/col ${st.gasPerCol.toFixed(1)}`);
    console.log(`   atm ${f(st.atm)} | liq ${f(st.liq)} | sol ${f(st.sol)}`);
    console.log(`   poly ${st.polymers} uniq ${st.unique} top ${st.topCount} lineages ${st.lineages.map((l) => l.count).join(',')} cat ${st.catalysed} int ${st.interactions} photo ${st.photolysed} esc ${st.escaped}`);
    if (st.lineages.length) console.log('   lead', st.lineages[0].seq);
    for (const d of A.observe.discoveries(st, prev, seen)) console.log('   >>', d.text);
    prev = st;
  }
}
