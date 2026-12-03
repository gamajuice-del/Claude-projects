// A worker that keeps a share of the universe's world surfaces running.
importScripts('core.js', 'laws.js', 'life.js', 'surface.js', 'observe.js', 'host.js');
const host = new AXIOM.SurfaceHost((msg, transfer) => postMessage(msg, transfer || []));
onmessage = (e) => host.handle(e.data);
function loop() {
  host.run(14);
  setTimeout(loop, 2);
}
loop();
