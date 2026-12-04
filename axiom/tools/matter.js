// Lab bench for the law: states of matter and conservation.
// usage: node tools/matter.js [all|bath|matter|conserve|pair] [overridesJSON] [materialPrefix]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const what = process.argv[2] || 'all';
const dbg = process.argv[3] ? JSON.parse(process.argv[3]) : undefined;
const only = process.argv[4];
const pure = (z) => { const m = new Array(9).fill(0); m[z] = 1; return m; };
const mix = (o) => { const m = new Array(9).fill(0); let s = 0; for (const k in o) s += o[k]; for (const k in o) m[+k] = o[k] / s; return m; };
const materials = [
  ['Ae (Z1, valence 1)', pure(1)], ['No (Z2, valence 0)', pure(2)], ['Ky (Z3, valence 4)', pure(3)], ['Vy (Z4, valence 2)', pure(4)],
  ['Tz (Z5, valence 3)', pure(5)], ['Qs (Z6, valence 4)', pure(6)], ['Mx (Z7, valence 2)', pure(7)], ['Xn (Z8, valence 1)', pure(8)],
  ['Ae:Vy 2:1', mix({ 1: 2, 4: 1 })],
  ['Ithqo mix', mix({ 1: 22, 2: 41, 3: 24, 4: 4.1, 5: 1.6, 6: 3.6, 7: 2.6, 8: 0.5 })],
  ['Rispha mix', mix({ 1: 0.2, 2: 1.5, 3: 29, 4: 37, 5: 15, 6: 11, 7: 4.1, 8: 0.7 })],
];
const heats = [0.01, 0.03, 0.08, 0.15, 0.3, 0.6, 1.2];
const srv = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html' : 'text/javascript' }); fs.createReadStream(p).pipe(res);
}).listen(0, async () => {
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu'] });
  const pg = await b.newPage();
  pg.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  pg.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  await pg.goto(`http://localhost:${srv.address().port}/tools/matter.html`);
  const out = {};
  if (what === 'bath' || what === 'all') {
    // states of matter in a heat bath: every material held at each heat in turn
    const t0 = Date.now(); out.bath = [];
    for (const h of heats) {
      const rows = await pg.evaluate((o) => window.runMatter(o), { materials, heats: [h], perSample: 400, settle: 400, t1: 1000, t2: 1300, t3: 1600, gap: 200, N: 8192, bathT: h, bath: 0.05 });
      for (const r of rows) { r.bathT = h; out.bath.push(r); console.log(JSON.stringify(r)); }
    }
    console.log(`states in a heat bath (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  if (what === 'matter' || what === 'all') {
    // sealed samples, one material per run so every sample sits near the middle of the
    // cube: hot gas that reached its edge would be lost and take its energy with it
    const t0 = Date.now(); out.matter = [];
    for (const m of only ? materials.filter((x) => x[0].startsWith(only)) : materials) {
      const rows = await pg.evaluate((o) => window.runMatter(o), { materials: [m], heats, perSample: 400, settle: 200, t1: 1000, t2: 1300, t3: 1600, gap: 150, N: 8192, dbg });
      for (const r of rows) { out.matter.push(r); console.log(JSON.stringify(r)); }
    }
    console.log(`states of matter (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  if (what === 'pair') {
    const rows = await pg.evaluate((o) => window.runPair(o), Object.assign({ type: 3, r0: 1.4, v0: 0.6, steps: 120 }, dbg || {}));
    let last = null;
    for (const r of rows) { if (!last || r.bonded !== last.bonded || Math.abs(r.E - last.E) > 0.002 || r.st % 20 === 0) console.log(JSON.stringify(r)); last = r; }
  }
  if (what === 'conserve1') {
    // one configurable conservation run: node tools/matter.js conserve1 '{"N":8192,"emit":0,"K":{"G":0}}'
    const rows = await pg.evaluate((o) => window.runConserve(o), Object.assign({ N: 8192, seed: 1, emit: 0, reports: [16, 400, 800] }, dbg || {}));
    for (const r of rows) console.log(JSON.stringify(r));
  }
  if (what === 'conserve' || what === 'all') {
    out.conserve = {};
    for (const emit of [0, 20]) {
      const rows = await pg.evaluate((o) => window.runConserve(o), { N: 16384, seed: 1, emit, reports: [16, 400, 800, 1200] });
      console.log(`conservation, radiation ${emit ? 'on' : 'off'}`);
      for (const r of rows) console.log(JSON.stringify(r));
      out.conserve[emit ? 'radiationOn' : 'radiationOff'] = rows;
    }
  }
  // sections this run measured replace those in the results file; the rest are kept
  if (!dbg && !only) {
    const file = path.join(__dirname, 'matter-results.json');
    const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    fs.writeFileSync(file, JSON.stringify(Object.assign(prev, out), null, 1));
  }
  await b.close(); srv.close();
});
