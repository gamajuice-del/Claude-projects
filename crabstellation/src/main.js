// Boots the page: start screen, permissions, camera, settings, input, and the frame loop.
import * as THREE from 'three';
import { Game, load } from './game/game.js';
import { HandCamera } from './hands/camera.js';
import { HEADSETS } from './vr/pipeline.js';
import { clamp } from './core/math.js';

const $ = (id) => document.getElementById(id), show = (id, on) => { $(id).hidden = !on; };
const mobile = matchMedia('(pointer:coarse)').matches, CFG = 'crabstellation.cfg';
const cfg = { headset: 'generic', sep: 0, fov: 0, quality: mobile ? 'mid' : 'high', cam: 'environment', sound: true, knock: true };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(CFG)) ?? {}); } catch { /* first visit */ }
const saveCfg = () => { try { localStorage.setItem(CFG, JSON.stringify(cfg)); } catch { /* private mode */ } };
const status = (t) => { $('status').textContent = t; }, bar = (k) => { $('load').firstElementChild.style.transform = `scaleX(${k})`; $('load').classList.toggle('off', k >= 1); };
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

let G = null, cam = null, camState = 'off', lastHands = null, playing = false, wake = null;

async function boot() {
  $('go-vr').disabled = $('go-touch').disabled = true; await (document.fonts?.load?.('700 40px Fredoka') ?? 0)?.catch?.(() => {}); bar(0.2); await nextFrame();
  let state = null; const hot = window.claude?.hot; if (hot?.ready) state = await new Promise((ok) => { setTimeout(() => ok(null), 1500); try { hot.ready((d) => ok(d?.crab ?? null)); } catch { ok(null); } }); // progress carried over when the page updates itself
 
  try { G = new Game($('view'), state ?? load(), { quality: cfg.quality }); } catch (e) { console.error(e); status(/webgl|context/i.test(e.message) ? 'This browser cannot draw 3D (WebGL 2 is off). Try Chrome or Safari.' : 'The beach failed to load: ' + e.message); return; }
  window.crab = G; bar(0.7); applyCfg(); resize(); G.head.pitch = 0.05; G.busy = true; G.fadeTo(1, 1.2, 0xbfe6ff); window.claude?.hot?.snapshot?.(() => ({ crab: G.eco.s }));
  const s = G.eco.s; if (s.bricks > 0) $('lede').textContent = `Your castle is waiting on ${G.p.name}.`; $('go-vr').disabled = $('go-touch').disabled = false; bar(1); let asked = 0; try { asked = +sessionStorage.getItem('crab.asked'); sessionStorage.removeItem('crab.asked'); } catch { /* fine without */ } status(Date.now() - asked < 9e4 ? 'Thanks. Now tap play once more.' : mobile ? '' : 'Best on a phone. Here you can play with the mouse.'); requestAnimationFrame(loop);
}
function loop(t) { requestAnimationFrame(loop); if (!G || document.hidden) return; pollPad(); if (!playing) { G.head.yaw = Math.sin(t / 9000) * 0.5 - 0.15; } G.frame(t); if (!$('hands').hidden) drawHands(); }
function resize() { if (!G) return; const w = innerWidth, h = innerHeight, k = { low: 1.25, mid: 1.75, high: 2 }[cfg.quality]; G.pipe.resize(w, h, Math.min(devicePixelRatio || 1, k)); if (playing && G.mode === 'vr') turnHint(); }
addEventListener('resize', () => { clearTimeout(resize.t); resize.t = setTimeout(resize, 120); });

/* ---------------------------------------------------------------- settings */
function applyCfg() { const h = { ...(HEADSETS[cfg.headset] ?? HEADSETS.generic) }; if (cfg.sep) h.sep = cfg.sep; if (cfg.fov) h.fov = cfg.fov; G.pipe.headset = h; G.audio.setOn(cfg.sound); $('s-sep').value = h.sep; $('s-fov').value = h.fov; $('o-sep').textContent = h.sep + ' mm'; $('o-fov').textContent = h.fov + '°'; $('s-headset').value = cfg.headset; $('s-quality').value = cfg.quality; $('s-cam').value = cfg.cam; $('s-sound').checked = cfg.sound; $('s-knock').checked = cfg.knock; }
for (const k in HEADSETS) $('s-headset').add(new Option(HEADSETS[k].name, k));
const on = (id, ev, f) => $(id).addEventListener(ev, f), upd = () => { saveCfg(); applyCfg(); };
on('s-headset', 'change', (e) => { cfg.headset = e.target.value; cfg.sep = cfg.fov = 0; upd(); }); on('s-sep', 'input', (e) => { cfg.sep = +e.target.value; upd(); }); on('s-fov', 'input', (e) => { cfg.fov = +e.target.value; upd(); });
on('s-quality', 'change', (e) => { cfg.quality = e.target.value; upd(); G.pipe.setQuality(cfg.quality); resize(); }); on('s-sound', 'change', (e) => { cfg.sound = e.target.checked; upd(); }); on('s-knock', 'change', (e) => { cfg.knock = e.target.checked; upd(); });
on('s-cam', 'change', async (e) => { cfg.cam = e.target.value; upd(); cam?.close(); camState = 'off'; G.handsOn = false; if (cfg.cam !== 'off' && playing) startCamera(); });
on('s-centre', 'click', () => { G.head.recentre(); close(); }); on('s-reset', 'click', (e) => { const b = e.target; if (b.dataset.sure) { G.save = () => {}; try { localStorage.removeItem('crabstellation.v1'); } catch { /* nothing saved */ } location.reload(); } else { b.dataset.sure = 1; b.textContent = 'Tap again to erase everything'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Erase my save'; }, 4000); } });
function close() { show('settings', false); if (!$('hands').hidden) { show('hands', false); if (!playing) { cam?.close(); camState = 'off'; G.handsOn = false; } } } document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
on('go-set', 'click', () => show('settings', true)); on('go-hands', 'click', async () => { show('hands', true); $('hand-msg').textContent = 'Starting the camera'; await askHost(['camera']); startCamera(); });

/* ---------------------------------------------------------------- permissions and camera */
// On claude.ai the page asks its host first; anywhere else the browser's own question appears.
// The lookup starts at load, because a tap must reach the motion prompt at once: iPhones only show it straight from a tap.
let perm = null; const may = {}, FEATURES = ['camera', 'motion'];
const readMay = async () => { for (const k of FEATURES) try { may[k] = await perm.state(k); } catch { /* unknown: ask */ } };
const permReady = (async () => { try { perm = (await window.claude?.use?.('permissions')) ?? null; if (perm) await readMay(); } catch { perm = null; } })();
const toAsk = (list) => list.filter((k) => !/granted|denied|unavailable/.test(may[k] ?? ''));
const mustAsk = (list) => !!window.claude?.use && (!perm || toAsk(list).length > 0);
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
async function askHost(list) {
  if (!window.claude?.use) return; await within(permReady, 2500); const need = perm ? toAsk(list) : []; if (!need.length) return;
  try { sessionStorage.setItem('crab.asked', Date.now()); } catch { /* fine without */ }
  try { await perm.request(need); } catch { /* refused, or the page is about to reload */ } await readMay();
}
async function startCamera() {
  if (cfg.cam === 'off') { $('hand-msg').textContent = 'The hand camera is off in Settings'; return false; }
  cam ??= new HandCamera({
    onResult: (r, t) => { lastHands = r; Object.assign(G.hands, cam.fov(), { selfie: cam.selfie }); G.hands.ingest(r, t, performance.now() / 1000); if (!G.handsOn) { G.handsOn = true; if (playing) G.toast('Hand tracking is on', 'Hold your hands up in front of you', 'claw', 4); } },
    onStatus: (k, v) => { camState = k; if (k === 'progress') say(`Learning to see hands: ${Math.round(v * 100)}%`); else if (k === 'ready') say('Show both hands to the camera'); else if (k === 'error') { say('Hand tracking could not start on this phone. Your claws will use instinct.'); console.warn(v); } },
  });
  const model = cam.loadModel(); try { await cam.open(cfg.cam); camState = cam.ready ? 'ready' : 'progress'; } catch (e) { const why = e.name === 'NotAllowedError' ? 'Camera not allowed. Your claws will use instinct: look at things or tap.' : 'No camera here. Your claws will use instinct: look at things or tap.'; say(why); camState = 'denied'; if (playing) G.toast('Playing without the camera', 'Look or tap, and your claws will act', 'claw', 5); return false; } model.catch(() => {}); return true;
}
const say = (t) => { $('hand-msg').textContent = t; if (!playing) status(t); };
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
function drawHands() {
  const c = $('handview'), g = c.getContext('2d'), v = cam?.video; if (v?.videoWidth) { if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; } g.drawImage(v, 0, 0, c.width, c.height); } const w = c.width, h = c.height; g.lineCap = 'round'; for (const q of lastHands?.hands ?? []) { g.strokeStyle = g.fillStyle = q.label === 'Right' ? '#ff6a45' : '#7df0dc'; g.lineWidth = w / 110; for (const [a, b] of BONES) { g.beginPath(); g.moveTo(q.lm[a][0] * w, q.lm[a][1] * h); g.lineTo(q.lm[b][0] * w, q.lm[b][1] * h); g.stroke(); } for (const p of q.lm) { g.beginPath(); g.arc(p[0] * w, p[1] * h, w / 80, 0, 7); g.fill(); } }
  const line = (id, n, k) => { const o = G.hands.hands[k], ok = G.handsOn && o.tracked, t = ok ? `${n} hand: ${o.grip.closed ? 'closed' : 'open'}` : `${n} hand: not in view`; const e = $(id); if (e.textContent !== t) { e.textContent = t; e.className = ok ? 'ok' : ''; } }; line('hl', 'Left', 0); line('hr', 'Right', 1); const dark = cam && cam.bright < 0.16, t = !cam?.ready ? 'Light: checking' : dark ? 'Light: too dark, turn on a lamp' : `Light: good. ${Math.round(G.hands.stats.fps)} looks per second`; if ($('hq').textContent !== t) $('hq').textContent = t; if (G.handsOn && lastHands?.hands.length) $('hand-msg').textContent = '';
}

/* ---------------------------------------------------------------- start and stop */
async function play(mode) {
  G.audio.start(); const list = mode === 'vr' || (mobile && cfg.cam !== 'off') ? FEATURES : ['motion'], ask = mustAsk(list); $('go-vr').disabled = $('go-touch').disabled = true; status('Getting ready');
  const wide = async () => { if (mode !== 'vr') return; try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape'); } catch { /* iPhones keep their bars */ } };
  let moved = false; if (ask) { await askHost(list); moved = await G.head.start(); wide(); } else { const m = G.head.start(); wide(); moved = await m; }
  $('go-vr').disabled = $('go-touch').disabled = false; status('');
  G.setMode(mode); document.body.classList.add('play'); document.body.classList.toggle('vr', mode === 'vr'); $('menu').classList.add('off'); playing = true; G.running = true; try { sessionStorage.removeItem('crab.asked'); } catch { /* fine without */ } try { wake = await navigator.wakeLock?.request('screen'); } catch { /* stays optional */ } resize();
  G.head.yaw = 0; G.head.pitch = moved ? 0 : -0.12; G.head.recentre(); if (!moved) G.head.pitch = -0.12; if (cfg.cam !== 'off' && (mode === 'vr' || mobile)) startCamera(); if (mode === 'vr') { await insert(moved); G.head.recentre(); } G.busy = false; G.greet(); if (mode === 'vr' && !moved) G.toast('No motion sensor found', 'Drag the screen to look around', null, 5);
}
function insert(moved) { return new Promise((res) => { show('insert', true); let n = 6, id = 0; const end = () => { clearInterval(id); show('insert', false); res(); }; $('in-skip').onclick = end; const tick = () => { const land = innerWidth > innerHeight; $('in-title').textContent = land ? 'Slide the phone into your headset' : 'Turn your phone sideways'; $('in-text').textContent = land ? 'Leave the back camera uncovered so it can see your hands. Look straight ahead when the count ends.' + (moved ? '' : ' (This page has no motion sensor, so the view will not turn with your head.)') : 'The picture needs the long side for two eyes.'; $('in-count').textContent = land ? n : ''; if (land && --n < 0) end(); }; tick(); id = setInterval(tick, 1000); }); }
function turnHint() { if (innerWidth < innerHeight && $('insert').hidden) insert(true); }
function menu() { if (!playing) return; playing = false; G.running = false; G.busy = true; G.save(); G.setMode('touch'); G.ui.hint(null); document.body.classList.remove('play', 'vr'); $('menu').classList.remove('off'); $('go-vr').querySelector('b').textContent = 'Continue in a VR headset'; $('go-touch').querySelector('b').textContent = 'Continue in my hand'; cam?.close(); G.handsOn = false; wake?.release?.(); document.exitFullscreen?.().catch(() => {}); resize(); }
on('go-vr', 'click', () => play('vr')); on('go-touch', 'click', () => play('touch')); on('gear', 'click', menu);
on('h-shop', 'click', () => { if (G.spot === 'yard') G.lookAt(G.ui.shopPos()); }); on('h-map', 'click', () => G.travel.openMap(true)); on('h-blast', 'click', () => G.input.blast()); on('h-back', 'click', () => { const y = G.director.spots.find((s) => s.id === 'yard'); G.director.go(y); });
document.addEventListener('visibilitychange', async () => { if (!G) return; if (document.hidden) { G.save(); G.audio.c?.suspend?.(); } else { G.last = undefined; G.audio.c?.resume?.(); if (playing) try { wake = await navigator.wakeLock?.request('screen'); } catch { /* optional */ } } }); addEventListener('pagehide', () => G?.save());

/* ---------------------------------------------------------------- touch, mouse, keys, gamepad */
const view = $('view'), pts = new Map(), ndc = new THREE.Vector3(); let multi = false;
const rayAt = (x, y) => { const e = G.pipe.eyes[0]; ndc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(e); const o = G.player.eye.clone(); return new THREE.Ray(o, ndc.sub(o).normalize().clone()); };
view.addEventListener('pointerdown', (e) => { if (!playing) return; view.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), m: 0 }); if (pts.size === 2) { multi = true; G.input.hold = false; } if (pts.size === 1) { multi = false; G.input.hold = true; G.input.holdT = 0; if (G.mode === 'vr' && !G.busy) G.input.act(G.player.ray, 'tap'); } });
view.addEventListener('pointermove', (e) => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; p.m += Math.hypot(dx, dy); if (p.m > 9) { const k = (G.pipe.eyes[0].fov * Math.PI) / 180 / innerHeight * 1.15; G.head.drag(dx * k, dy * k); if (G.input.holdT < 0.28) G.input.hold = false; } });
const up = (e) => { const p = pts.get(e.pointerId); if (!p) return; pts.delete(e.pointerId); const quick = performance.now() - p.t < 280 && p.m < 12; if (multi) { if (!pts.size && quick) G.input.blast(); } else if (quick && G.mode === 'touch' && !G.busy) G.input.act(rayAt(e.clientX, e.clientY), 'tap'); if (!pts.size) { G.input.hold = false; G.input.holdT = 0; } }; view.addEventListener('pointerup', up); view.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); G && (G.input.hold = false); });
addEventListener('keydown', (e) => { if (!playing || e.repeat) return; if (e.code === 'Space') { G.input.act(G.player.ray, 'tap'); e.preventDefault(); } else if (e.code === 'KeyB') G.input.blast(); else if (e.code === 'KeyC') G.head.recentre(); else if (e.key === 'Shift') { G.input.hold = true; G.input.holdT = 1; } else if (e.code === 'Escape') menu(); }); addEventListener('keyup', (e) => { if (e.key === 'Shift' && G) G.input.hold = false; });
const was = {}; function pollPad() { if (!playing) return; const p = navigator.getGamepads?.()?.find?.((q) => q?.connected); if (!p) return; const press = (i) => { const d = !!p.buttons[i]?.pressed, r = d && !was[i]; was[i] = d; return r; }; if (press(0) || press(7)) G.input.act(G.player.ray, 'tap'); if (press(2) || press(3)) G.input.blast(); const h = !!p.buttons[1]?.pressed; if (h !== was.h) { was.h = h; G.input.hold = h; G.input.holdT = h ? 1 : 0; } const x = p.axes[2] ?? p.axes[0] ?? 0; if (Math.abs(x) > 0.6) { if (!was.x) { was.x = 1; G.head.turn(-Math.sign(x) * 0.5); } } else was.x = 0; void clamp; }
document.addEventListener('contextmenu', (e) => e.preventDefault()); boot();
