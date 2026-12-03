// AXIOM view: draws the particles straight from the simulation's GPU buffers.
// Colour is the particle type's reflectance plus the light it is giving off.
// Nothing is drawn that the simulation does not contain.
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;

  const code = /* wgsl */ `
struct Part { pos: vec2f, vel: vec2f, kind: u32, glow: f32, heat: f32, lum: f32 };
struct Cam {
  center: vec2f, px2clip: vec2f,
  zoom: f32, minPx: f32, mode: u32, sel: u32,
  bright: f32, halo: f32, pad0: f32, pad1: f32,
  colors: array<vec4f, ${L.NT}>,
};
@group(0) @binding(0) var<uniform> cam: Cam;
@group(0) @binding(1) var<storage, read> parts: array<Part>;
@group(0) @binding(2) var<storage, read> bonds: array<vec4u>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec4f };

fn incandescent(e: f32) -> vec3f {
  let t = clamp(log2(1.0 + e * 3.0) / 4.5, 0.0, 1.0);
  return mix(mix(vec3f(0.9, 0.18, 0.04), vec3f(1.0, 0.72, 0.32), clamp(t * 2.0, 0.0, 1.0)), vec3f(0.82, 0.9, 1.0), clamp(t * 2.0 - 1.0, 0.0, 1.0));
}
fn heatColor(e: f32) -> vec3f {
  let t = clamp(log2(1.0 + e * 20.0) / 7.0, 0.0, 1.0);
  return vec3f(clamp(t * 2.0, 0.0, 1.0), clamp(1.0 - abs(t - 0.55) * 2.2, 0.0, 1.0), clamp(1.0 - t * 1.7, 0.0, 1.0));
}
const OFF = vec4f(9.0, 9.0, 0.0, 1.0);

@vertex fn vsPart(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO;
  let p = parts[ii];
  let pk = p.kind & 255u;
  if (pk == 0u) { o.pos = OFF; return o; }
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = corners[vi];
  let ct = cam.colors[pk];
  let trueR = 0.5 * ct.w * cam.zoom;
  var r = max(trueR, cam.minPx);
  let shine = clamp(p.glow * 0.08, 0.0, 6.0);
  var col = ct.rgb * 0.85 + incandescent(p.heat) * shine;
  if (cam.mode == 1u) { col = heatColor(p.heat); }
  if (cam.mode == 2u) { col = ct.rgb; }
  var a = clamp((trueR * trueR) / (r * r), 0.015, 1.0) * cam.bright;
  // the heat and type lenses are read, not glowed: solid colours, no adding up
  if (cam.mode != 0u) { a = 1.0; }
  if (cam.halo > 0.5) {
    // the halo pass: only what is giving off light, drawn as a soft glow
    if (shine < 0.05 || cam.mode != 0u) { o.pos = OFF; return o; }
    r = max(r, 4.0 + 3.0 * sqrt(shine)) * 3.0;
    col = incandescent(p.heat);
    a = 0.05 * min(shine, 2.0) * cam.bright;
  }
  if ((p.kind >> 8u) == cam.sel) { r = max(r * 2.2, 7.0); col = vec3f(1.0, 0.85, 0.5); a = 1.0; }
  o.pos = vec4f(((p.pos - cam.center) * cam.zoom + c * r) * cam.px2clip, 0.0, 1.0);
  o.uv = c;
  o.col = vec4f(col * a, a);
  return o;
}
@fragment fn fsPart(i: VO) -> @location(0) vec4f {
  let d = dot(i.uv, i.uv);
  if (d > 1.0) { discard; }
  return i.col * (1.0 - smoothstep(0.45, 1.0, d));
}

@vertex fn vsBond(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO;
  let i = ii / 4u;
  let j = bonds[i][ii % 4u];
  if (j == 0xffffffffu || j <= i) { o.pos = OFF; return o; }
  let a = parts[i]; let b = parts[j];
  if ((a.kind & 255u) == 0u || (b.kind & 255u) == 0u) { o.pos = OFF; return o; }
  let pa = (a.pos - cam.center) * cam.zoom;
  let pb = (b.pos - cam.center) * cam.zoom;
  let dv = pb - pa;
  let len = max(length(dv), 1e-4);
  let n = vec2f(-dv.y, dv.x) / len * max(0.6, 0.09 * cam.zoom);
  var corners = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = corners[vi];
  o.pos = vec4f((mix(pa, pb, c.x) + n * c.y) * cam.px2clip, 0.0, 1.0);
  o.uv = vec2f(0.0);
  let k = 0.55;
  o.col = vec4f(vec3f(0.75, 0.82, 1.0) * k, k);
  return o;
}
@fragment fn fsBond(i: VO) -> @location(0) vec4f { return i.col; }
`;

  class View {
    constructor(sim, canvas) {
      this.sim = sim; this.canvas = canvas;
      const dev = sim.device;
      this.ctx = canvas.getContext('webgpu');
      this.format = navigator.gpu.getPreferredCanvasFormat();
      this.ctx.configure({ device: dev, format: this.format, alphaMode: 'opaque' });
      const module = dev.createShaderModule({ code });
      this.ubuf = dev.createBuffer({ size: 48 + L.NT * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.layout = dev.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ] });
      this.bind = dev.createBindGroup({ layout: this.layout, entries: [
        { binding: 0, resource: { buffer: this.ubuf } },
        { binding: 1, resource: { buffer: sim.parts } },
        { binding: 2, resource: { buffer: sim.bonds } },
      ] });
      const pl = dev.createPipelineLayout({ bindGroupLayouts: [this.layout] });
      const mk = (vs, fs, blend) => dev.createRenderPipeline({
        layout: pl,
        vertex: { module, entryPoint: vs },
        fragment: { module, entryPoint: fs, targets: [{ format: this.format, blend }] },
        primitive: { topology: 'triangle-list' },
      });
      const add = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
      const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } };
      this.pAdd = mk('vsPart', 'fsPart', add);
      this.pOver = mk('vsPart', 'fsPart', over);
      this.pBond = mk('vsBond', 'fsBond', over);
      this.u = new ArrayBuffer(48 + L.NT * 16);
      this.uf = new Float32Array(this.u); this.uu = new Uint32Array(this.u);
      for (let t = 1; t < L.NT; t++) { const T = L.TYPES[t]; this.uf.set([T.rgb[0] / 255, T.rgb[1] / 255, T.rgb[2] / 255, T.size], 12 + t * 4); }
    }

    // cam: { x, y, zoom (px per unit), mode, sel, bonds }
    encode(enc, cam, W, H) {
      const dev = this.sim.device, N = this.sim.N;
      const uf = this.uf, uu = this.uu;
      const near = cam.zoom >= 2.5;
      const writeU = (halo) => {
        uf[0] = cam.x; uf[1] = cam.y; uf[2] = 2 / W; uf[3] = -2 / H;
        uf[4] = cam.zoom; uf[5] = near ? 0.5 : 0.7; uu[6] = cam.mode | 0; uu[7] = cam.sel >= 0 ? cam.sel : 0xffffffff;
        uf[8] = near ? 1 : Math.min(1.6, 0.55 + 0.35 / Math.max(cam.zoom, 0.05)); uf[9] = halo ? 1 : 0;
      };
      const view = this.ctx.getCurrentTexture().createView();
      // pass 1: matter
      writeU(false);
      dev.queue.writeBuffer(this.ubuf, 0, this.u);
      let pass = enc.beginRenderPass({ colorAttachments: [{ view, clearValue: { r: 0.012, g: 0.016, b: 0.035, a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
      pass.setBindGroup(0, this.bind);
      pass.setPipeline(near || cam.mode ? this.pOver : this.pAdd);
      pass.draw(6, N);
      if (near && cam.bonds) { pass.setPipeline(this.pBond); pass.draw(6, N * 4); }
      pass.end();
      // pass 2: the glow of whatever is giving off light (uniform rewritten between submits)
      this.haloPending = true;
    }
    encodeHalo(enc, cam, W, H) {
      const near = cam.zoom >= 2.5;
      const uf = this.uf, uu = this.uu;
      uf[0] = cam.x; uf[1] = cam.y; uf[2] = 2 / W; uf[3] = -2 / H; uf[4] = cam.zoom; uf[5] = near ? 0.5 : 0.7;
      uu[6] = cam.mode | 0; uu[7] = 0xffffffff; uf[8] = 1; uf[9] = 1;
      if (!this.ubuf2) this.ubuf2 = this.sim.device.createBuffer({ size: this.u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      if (!this.bind2) this.bind2 = this.sim.device.createBindGroup({ layout: this.layout, entries: [
        { binding: 0, resource: { buffer: this.ubuf2 } }, { binding: 1, resource: { buffer: this.sim.parts } }, { binding: 2, resource: { buffer: this.sim.bonds } }] });
      this.sim.device.queue.writeBuffer(this.ubuf2, 0, this.u);
      const view = this.ctx.getCurrentTexture().createView(); // same texture as the matter pass this frame
      const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'load', storeOp: 'store' }] });
      pass.setBindGroup(0, this.bind2);
      pass.setPipeline(this.pAdd);
      pass.draw(6, this.sim.N);
      pass.end();
    }
  }

  A.View = View;
})();
