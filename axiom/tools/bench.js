// usage: node tools/bench.js '{"N":32768,"seed":1,"warm":600,"measure":48,"batch":8}'
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const o = Object.assign({ N: 32768, seed: 1, warm: 600, measure: 48, batch: 8, clouds: 1, spread: 1 }, JSON.parse(process.argv[2] || '{}'));
const srv = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html' : 'text/javascript' }); fs.createReadStream(p).pipe(res);
}).listen(0, async () => {
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu'] });
  const pg = await b.newPage();
  pg.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  pg.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await pg.goto(`http://localhost:${srv.address().port}/tools/bench.html`);
  try { const r = await pg.evaluate((x) => (x.profile ? window.runProfile(x) : window.runBench(x)), o); console.log(JSON.stringify(Object.assign({ label: process.env.LABEL || '' }, r))); }
  catch (e) { console.log('ERR', e.message); }
  await b.close(); srv.close();
});
