// AXIOM view: draws the particles straight from the simulation's GPU buffers, in 3D.
// Colour is the particle type's reflectance plus the light it is giving off.
// Nothing is drawn that the simulation does not contain.
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;

  // ---- the camera: an orbit around a target point -----------------------------------
  // cam: { tx, ty, tz, yaw, pitch, dist, fov }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  function basis(cam, W, H) {
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const back = [cp * sy, sp, cp * cy];
    const target = [cam.tx, cam.ty, cam.tz];
    const eye = [target[0] + back[0] * cam.dist, target[1] + back[1] * cam.dist, target[2] + back[2] * cam.dist];
    const fwd = [-back[0], -back[1], -back[2]];
    const right = norm(cross(fwd, [0, 1, 0]));
    const up = cross(right, fwd);
    const fov = cam.fov || 0.96;
    const t = Math.tan(fov / 2), focal = H / (2 * t), aspect = W / H;
    const near = Math.max(0.05, cam.dist * 0.01), far = cam.dist + 4000;
    // view and perspective (depth 0..1), column-major
    const V = [right[0], up[0], -fwd[0], 0, right[1], up[1], -fwd[1], 0, right[2], up[2], -fwd[2], 0, -dot(right, eye), -dot(up, eye), dot(fwd, eye), 1];
    const f = 1 / t;
    const P = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, far / (near - far), -1, 0, 0, (near * far) / (near - far), 0];
    const vp = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += P[k * 4 + r] * V[c * 4 + k]; vp[c * 4 + r] = s; }
    // screen position (CSS px) and distance along the view of a world point; null if behind
    const project = (x, y, z) => {
      const d = sub([x, y, z], eye), zc = dot(d, fwd);
      if (zc < near) return null;
      return [W / 2 + (dot(d, right) * focal) / zc, H / 2 - (dot(d, up) * focal) / zc, zc];
    };
    // the ray from the eye through a screen point
    const ray = (sx, sy) => norm([
      fwd[0] + (right[0] * (sx - W / 2) - up[0] * (sy - H / 2)) / focal,
      fwd[1] + (right[1] * (sx - W / 2) - up[1] * (sy - H / 2)) / focal,
      fwd[2] + (right[2] * (sx - W / 2) - up[2] * (sy - H / 2)) / focal]);
    return { eye, fwd, right, up, focal, vp, project, ray, pxPerUnit: focal / cam.dist };
  }
  A.camBasis = basis;

  const code = /* wgsl */ `
struct Part { pos: vec3f, kind: u32, vel: vec3f, glow: f32, heat: f32, lum: f32 };
struct Cam {
  vp: mat4x4f,
  eye: vec3f, focal: f32,
  fwd: vec3f, minPx: f32,
  px2clip: vec2f, bright: f32, halo: f32,
  mode: u32, sel: u32, near: u32, clip: f32,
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
  let z = dot(p.pos - cam.eye, cam.fwd);
  // up close, what floats between the eye and the point being looked at is left out
  if (z < max(0.05, cam.clip)) { o.pos = OFF; return o; }
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = corners[vi];
  let ct = cam.colors[pk];
  let trueR = 0.5 * ct.w * cam.focal / z;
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
  var clip = cam.vp * vec4f(p.pos, 1.0);
  clip.x += c.x * r * cam.px2clip.x * clip.w;
  clip.y += c.y * r * cam.px2clip.y * clip.w;
  o.pos = clip;
  o.uv = c;
  o.col = vec4f(col * a, a);
  return o;
}
@fragment fn fsPart(i: VO) -> @location(0) vec4f {
  let d = dot(i.uv, i.uv);
  if (d > 1.0) { discard; }
  if (cam.near == 1u && cam.halo < 0.5) {
    // up close, particles are solid balls lit from the viewer's side
    return vec4f(i.col.rgb * (0.45 + 0.55 * sqrt(1.0 - d)), i.col.a);
  }
  return i.col * (1.0 - smoothstep(0.45, 1.0, d));
}

@vertex fn vsBond(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO;
  let i = ii / 4u;
  let j = bonds[i][ii % 4u];
  if (j == 0xffffffffu || j <= i) { o.pos = OFF; return o; }
  let pa = parts[i]; let pb = parts[j];
  if ((pa.kind & 255u) == 0u || (pb.kind & 255u) == 0u) { o.pos = OFF; return o; }
  let za = dot(pa.pos - cam.eye, cam.fwd); let zb = dot(pb.pos - cam.eye, cam.fwd);
  if (za < max(0.5, cam.clip) || zb < max(0.5, cam.clip)) { o.pos = OFF; return o; }
  // drawn a particle radius toward the viewer, so a bond shows over its own two particles
  let lift = cam.fwd * 0.6;
  let ca = cam.vp * vec4f(pa.pos - lift, 1.0);
  let cb = cam.vp * vec4f(pb.pos - lift, 1.0);
  let dpx = (cb.xy / cb.w - ca.xy / ca.w) / cam.px2clip;
  let len = max(length(dpx), 1e-4);
  let nrm = vec2f(-dpx.y, dpx.x) / len;
  var corners = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = corners[vi];
  let wpx = max(0.6, 0.09 * cam.focal / mix(za, zb, c.x));
  var clip = mix(ca, cb, c.x);
  clip.x += nrm.x * c.y * wpx * cam.px2clip.x * clip.w;
  clip.y += nrm.y * c.y * wpx * cam.px2clip.y * clip.w;
  o.pos = clip;
  o.uv = vec2f(0.0);
  let k = 0.55;
  o.col = vec4f(vec3f(0.75, 0.82, 1.0) * k, k);
  return o;
}
@fragment fn fsBond(i: VO) -> @location(0) vec4f { return i.col; }
`;

  const UBYTES = 128 + L.NT * 16;
  class View {
    constructor(sim, canvas) {
      this.sim = sim; this.canvas = canvas;
      const dev = sim.device;
      this.ctx = canvas.getContext('webgpu');
      this.format = navigator.gpu.getPreferredCanvasFormat();
      this.ctx.configure({ device: dev, format: this.format, alphaMode: 'opaque' });
      const module = dev.createShaderModule({ code });
      this.ubuf = dev.createBuffer({ size: UBYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.ubuf2 = dev.createBuffer({ size: UBYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.layout = dev.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ] });
      const bindFor = (u) => dev.createBindGroup({ layout: this.layout, entries: [
        { binding: 0, resource: { buffer: u } }, { binding: 1, resource: { buffer: sim.parts } }, { binding: 2, resource: { buffer: sim.bonds } }] });
      this.bind = bindFor(this.ubuf); this.bind2 = bindFor(this.ubuf2);
      const pl = dev.createPipelineLayout({ bindGroupLayouts: [this.layout] });
      const DF = 'depth24plus';
      const mk = (vs, fs, blend, depthWriteEnabled, depthCompare) => dev.createRenderPipeline({
        layout: pl,
        vertex: { module, entryPoint: vs },
        fragment: { module, entryPoint: fs, targets: [{ format: this.format, blend }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: { format: DF, depthWriteEnabled, depthCompare },
      });
      const add = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
      const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } };
      this.pAdd = mk('vsPart', 'fsPart', add, false, 'always');
      this.pSolid = mk('vsPart', 'fsPart', over, true, 'less');
      this.pBond = mk('vsBond', 'fsBond', over, false, 'less');
      this.pHalo = mk('vsPart', 'fsPart', add, false, 'less-equal');
      this.DF = DF;
      this.u = new ArrayBuffer(UBYTES);
      this.uf = new Float32Array(this.u); this.uu = new Uint32Array(this.u);
      for (let t = 1; t < L.NT; t++) { const T = L.TYPES[t]; this.uf.set([T.rgb[0] / 255, T.rgb[1] / 255, T.rgb[2] / 255, T.size], 32 + t * 4); }
    }

    depthView() {
      const w = this.canvas.width, h = this.canvas.height;
      if (!this.depth || this.depth.width !== w || this.depth.height !== h) {
        if (this.depth) this.depth.destroy();
        this.depth = this.sim.device.createTexture({ size: [w, h], format: this.DF, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      }
      return this.depth.createView();
    }

    // cam: { tx, ty, tz, yaw, pitch, dist, fov, mode, sel, bonds }; W, H in CSS pixels
    writeU(cam, W, H, halo) {
      const B = basis(cam, W, H), uf = this.uf, uu = this.uu;
      const near = B.pxPerUnit >= 2.5;
      uf.set(B.vp, 0);
      uf.set(B.eye, 16); uf[19] = B.focal;
      uf.set(B.fwd, 20); uf[23] = near ? 0.5 : 0.7;
      uf[24] = 2 / W; uf[25] = 2 / H;
      uf[26] = near ? 1 : Math.min(1.6, 0.55 + 0.35 / Math.max(B.pxPerUnit, 0.05));
      uf[27] = halo ? 1 : 0;
      uu[28] = cam.mode | 0; uu[29] = !halo && cam.sel >= 0 ? cam.sel : 0xffffffff; uu[30] = near ? 1 : 0;
      uf[31] = near ? cam.dist * 0.4 : 0;
      return near;
    }

    encode(enc, cam, W, H) {
      const dev = this.sim.device, N = this.sim.N;
      const near = this.writeU(cam, W, H, false);
      dev.queue.writeBuffer(this.ubuf, 0, this.u);
      this.colorView = this.ctx.getCurrentTexture().createView();
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: this.colorView, clearValue: { r: 0.012, g: 0.016, b: 0.035, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: this.depthView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      pass.setBindGroup(0, this.bind);
      pass.setPipeline(near || cam.mode ? this.pSolid : this.pAdd);
      pass.draw(6, N);
      if (near && cam.bonds) { pass.setPipeline(this.pBond); pass.draw(6, N * 4); }
      pass.end();
    }
    // the glow of whatever is giving off light, over the frame encode() drew
    encodeHalo(enc, cam, W, H) {
      this.writeU(cam, W, H, true);
      this.sim.device.queue.writeBuffer(this.ubuf2, 0, this.u);
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: this.colorView, loadOp: 'load', storeOp: 'store' }],
        depthStencilAttachment: { view: this.depth.createView(), depthReadOnly: true },
      });
      pass.setBindGroup(0, this.bind2);
      pass.setPipeline(this.pHalo);
      pass.draw(6, this.sim.N);
      pass.end();
    }
  }

  A.View = View;
})();
