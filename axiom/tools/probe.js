// usage: node tools/probe.js '{"N":32768,"seed":1,"clouds":1,"reports":[200,1000]}'
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const opts = JSON.parse(process.argv[2] || '{}');
const srv = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html' : 'text/javascript' }); fs.createReadStream(p).pipe(res);
}).listen(0, async () => {
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 900, height: 900 } });
  const shotDir = process.env.SHOTS || '/tmp';
  await pg.exposeFunction('shot', async (name) => { await pg.screenshot({ path: `${shotDir}/probe-${name}.png` }); });
  pg.on('console', (m) => console.log(m.text()));
  pg.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await pg.goto(`http://localhost:${srv.address().port}/tools/probe.html`);
  try { await pg.evaluate((o) => window.runProbe(o), opts); } catch (e) { console.log('ERR', e.message); }
  await b.close(); srv.close();
});
