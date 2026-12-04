// AXIOM simulation: the one law from laws.js, run on the GPU for every particle, in 3D.
//
// Per step:
//   1. particles are sorted into a hashed grid so neighbours can find each other
//   2. every FAR steps, mass and emitted light are summed into a grid pyramid and
//      each particle reads gravity and light from it (near cells fine, far cells coarse)
//   3. force pass: soft core, stickiness, bonds, gravity, then heat radiated and
//      light absorbed, then motion
//   4. resolve pass: two particles bond, or fuse, only if each chose the other
//
// Speed (none of this changes the law or the particle count):
//   - the neighbour hash table is sized to the particle count
//   - the far field is computed once per occupied grid cell as a value plus its
//     gradient (a local Taylor expansion); each particle reads that and the 216
//     nearest cells instead of walking the pyramid
//   - every REORDER steps, particle storage is re-sorted into spatial order (bond
//     indices remapped to match) so neighbours sit next to each other in memory.
//     Each particle carries a permanent id in the upper bits of its kind word.
//
// Particle record (12 words): pos.xyz kind | vel.xyz glow | heat lum - -
(function () {
  const A = globalThis.AXIOM;
  const L = A.laws;

  const NONE = 0xffffffff;
  const FAR = 8;          // steps between far-field (gravity and light) rebuilds
  const REORDER = 8;      // steps between re-sorting particle storage into spatial order
  const FRING = 2048;     // the last this-many fusion sites are kept for the instruments
  const G0 = 128;         // finest cells of the far-field pyramid, per side
  const PW = 12;          // words per particle record
  const HALF = 512;       // the simulated region is a cube from -HALF to HALF

  function wgsl(cfg) {
    const { N, NB, NSLOT, GLEVELS, LOFF, OFF, FAR } = cfg;
    const K = L.K, NT = L.NT;
    const u = (v) => `${v >>> 0}u`;
    return /* wgsl */ `
const N: u32 = ${u(N)};
const NB: u32 = ${u(NB)};
const NSLOT: u32 = ${u(NSLOT)};
const NT: u32 = ${u(NT)};
const NONE: u32 = 0xffffffffu;
const G0: u32 = ${u(G0)};
const GLEVELS: i32 = ${GLEVELS};
const OFF_STATS: u32 = ${u(OFF.stats)};
const OFF_GRID: u32 = ${u(OFF.grid)};
const OFF_BS: u32 = ${u(OFF.bs)};
const OFF_RANK: u32 = ${u(OFF.rank)};
const OFF_CELL: u32 = ${u(OFF.cell)};
const OFF_SORTED: u32 = ${u(OFF.sorted)};
const OFF_PROP: u32 = ${u(OFF.prop)};
const OFF_FPROP: u32 = ${u(OFF.fprop)};
const OFF_STEP: u32 = ${u(OFF.step)};
const OFF_CNT: u32 = ${u(OFF.cnt)};
const OFF_INV: u32 = ${u(OFF.inv)};
const OFF_SPREAD: u32 = ${u(OFF.spread)};
const OFF_PK: u32 = ${u(OFF.pk)};
const OFF_RAD: u32 = ${u(OFF.rad)};
const OFF_PEND: u32 = ${u(OFF.pend)};
const OFF_PEND2: u32 = ${u(OFF.pend2)};
const OFF_CSLOT: u32 = ${u(OFF.cslot)};
const OFF_SLOTCELL: u32 = ${u(OFF.slotcell)};
const OFF_PB: u32 = ${u(OFF.pb)};
const OFF_CF: u32 = ${u(OFF.cf)};
const GSTRIDE: u32 = 8u;
const OFF_FRING: u32 = ${u(OFF.fring)};
const FRING: u32 = ${u(FRING)};
var<private> LOFF: array<u32, ${GLEVELS}> = array<u32, ${GLEVELS}>(${LOFF.map(u).join(',')});
const HALF: f32 = ${HALF.toFixed(1)};
const DT: f32 = ${K.dt};
const GRAV: f32 = ${K.G};
const SOFT2: f32 = ${(K.soft * K.soft).toFixed(3)};
const KREP: f32 = ${K.krep.toFixed(3)};
const KBOND: f32 = ${K.kbond.toFixed(3)};
const REACH: f32 = ${K.reach.toFixed(3)};
const EMIT: f32 = ${K.emit};
const OPEN: f32 = ${K.open.toFixed(3)};
const LIGHTSPEED: f32 = ${K.lightSpeed.toFixed(3)};
const TUNNEL: f32 = ${K.tunnel};
const INV4PI: f32 = 0.0795774715;
// lab equipment only (0 in the universe): a heat bath that holds neighbouring pairs near a set heat
const BATH: f32 = ${(K.bath || 0).toFixed(4)};
const BATHT: f32 = ${(K.bathT || 0).toFixed(4)};

const GCELL: f32 = ${((2 * HALF) / G0).toFixed(4)};
// the far field is built from where everything will be halfway through its window, so the
// pull a particle uses for the whole window is centred in time on it (no systematic lag)
const MIDWIN: f32 = ${(((FAR - 1) / 2) * K.dt).toFixed(5)};
// neighbour cells are as wide as the interaction reach; each particle skips the
// cells whose nearest face is already out of reach
const CELL: f32 = REACH;

struct Part { pos: vec3f, kind: u32, vel: vec3f, glow: f32, heat: f32, lum: f32 };
struct Tables { types: array<vec4f, ${NT * 2}>, pairs: array<vec4f, ${NT * NT}> };

@group(0) @binding(0) var<uniform> T: Tables;
@group(0) @binding(1) var<storage, read_write> parts: array<Part>;
@group(0) @binding(2) var<storage, read_write> partsOut: array<Part>;
@group(0) @binding(3) var<storage, read_write> bonds: array<vec4u>;
@group(0) @binding(4) var<storage, read_write> bondsOut: array<vec4u>;
@group(0) @binding(5) var<storage, read_write> far: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> atom: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> idx: array<u32>;
@group(0) @binding(8) var<storage, read_write> pyr: array<vec4f>;

fn cellOf(p: vec3f) -> vec3i { return vec3i(floor((p + vec3f(HALF)) / CELL)); }
fn hashCell(c: vec3i) -> u32 { return ((u32(c.x) * 73856093u) ^ (u32(c.y) * 19349663u) ^ (u32(c.z) * 83492791u)) & (NB - 1u); }
fn pcg(v: u32) -> u32 { let s = v * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn rand(i: u32, salt: u32) -> f32 { return f32(pcg(i ^ pcg(idx[OFF_STEP] * 2654435761u + salt))) / 4294967296.0; }
fn massOf(k: u32) -> f32 { return T.types[k * 2u].x; }
// the kind word: low 8 bits are the particle type (0 = gone), the rest a permanent id
fn typ(k: u32) -> u32 { return k & 255u; }
fn withType(k: u32, t: u32) -> u32 { return (k & 0xffffff00u) | t; }
fn bucketStart(h: u32) -> u32 { return idx[h] + idx[OFF_BS + h / 512u]; }
// per-particle values both partners of a pair must agree on (exposure, heat budget per
// neighbour) are double-buffered: written this step, read by neighbours next step
fn radBase(par: u32) -> u32 { return OFF_RAD + par * N * 2u; }
fn radRead(j: u32) -> vec2f { let b = radBase(1u - (idx[OFF_STEP] & 1u)); return vec2f(bitcast<f32>(idx[b + j * 2u]), bitcast<f32>(idx[b + j * 2u + 1u])); }
fn radWrite(i: u32, v: vec2f) { let b = radBase(idx[OFF_STEP] & 1u); idx[b + i * 2u] = bitcast<u32>(v.x); idx[b + i * 2u + 1u] = bitcast<u32>(v.y); }
fn pairSeed(i: u32, j: u32) -> u32 { return min(i, j) ^ (max(i, j) * 2654435761u); }
// A bond is an extra smooth well on top of the free interaction: depth B at the preferred
// separation s, fading to zero (and zero force) at s +- w. Breaking at its edge is seamless.
fn bondWidth(B: f32) -> f32 { return sqrt(4.0 * B / KBOND); }
fn bondWell(r: f32, s: f32, B: f32) -> f32 {
  let w = bondWidth(B); let y = (r - s) / w;
  if (abs(y) >= 1.0) { return 0.0; }
  return -B * (1.0 - y * y) * (1.0 - y * y);
}
fn bondWellSlope(r: f32, s: f32, B: f32) -> f32 {
  let w = bondWidth(B); let y = (r - s) / w;
  if (abs(y) >= 1.0) { return 0.0; }
  return 4.0 * B * y * (1.0 - y * y) / w;
}
// change a pair's relative speed along the line between them so its relative energy
// changes by dE (positive adds); returns the change in that speed, or IMPOSSIBLE
const IMPOSSIBLE: f32 = -1e30;
fn pairSpeedFor(u: f32, mu: f32, dE: f32) -> f32 {
  let u2 = u * u + 2.0 * dE / mu;
  if (u2 < 0.0) { return IMPOSSIBLE; }
  var sg = -1.0; if (u > 0.0) { sg = 1.0; }
  return sg * sqrt(u2) - u;
}
// far-field grid cells
fn gcellOf(p: vec3f) -> vec3i { return clamp(vec3i(floor((p + vec3f(HALF)) / GCELL)), vec3i(0), vec3i(i32(G0) - 1)); }
fn gIndex(c: vec3i) -> u32 { return (u32(c.z) * G0 + u32(c.y)) * G0 + u32(c.x); }
fn gCoord(c: u32, res: u32) -> vec3i { return vec3i(i32(c % res), i32((c / res) % res), i32(c / (res * res))); }
fn gCenter(c: vec3i, cs: f32) -> vec3f { return (vec3f(c) + 0.5) * cs - vec3f(HALF); }
// the tidal tensor of a point source at offset d (symmetric: xx xy xz yy yz zz)
fn tidal(d: vec3f, inv3: f32, inv5: f32) -> array<f32, 6> {
  return array<f32, 6>(3.0 * d.x * d.x * inv5 - inv3, 3.0 * d.x * d.y * inv5, 3.0 * d.x * d.z * inv5,
                       3.0 * d.y * d.y * inv5 - inv3, 3.0 * d.y * d.z * inv5, 3.0 * d.z * d.z * inv5 - inv3);
}

// ---- 1. sort into the neighbour grid ------------------------------------------
@compute @workgroup_size(256)
fn clearCounts(@builtin(global_invocation_id) g: vec3u) {
  if (g.x < NB) { atomicStore(&atom[g.x], 0u); }
  if (g.x == 0u) { idx[OFF_STEP] = idx[OFF_STEP] + 1u; atomicStore(&atom[OFF_STATS + 16u], 0u); }
}
@compute @workgroup_size(256)
fn countCells(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= N) { return; }
  let p = parts[i];
  // compact copy for neighbour searches: position and kind only
  idx[OFF_PK + i * 4u] = bitcast<u32>(p.pos.x); idx[OFF_PK + i * 4u + 1u] = bitcast<u32>(p.pos.y);
  idx[OFF_PK + i * 4u + 2u] = bitcast<u32>(p.pos.z); idx[OFF_PK + i * 4u + 3u] = p.kind;
  if (typ(p.kind) == 0u) { idx[OFF_CELL + i] = NONE; idx[OFF_RANK + i] = atomicAdd(&atom[OFF_STATS + 16u], 1u); return; }
  let h = hashCell(cellOf(p.pos));
  idx[OFF_CELL + i] = h;
  idx[OFF_RANK + i] = atomicAdd(&atom[h], 1u);
}
// light tallies are spread over 64 counters on separate cache lines, so that
// thousands of particles adding at once do not queue on one memory word
fn tally(i: u32, which: u32, v: u32) { if (v > 0u) { atomicAdd(&atom[OFF_SPREAD + (i & 63u) * 16u + which], v); } }
var<workgroup> sh: array<u32, 256>;
fn wgScan(t: u32, v: u32) -> u32 {
  sh[t] = v; workgroupBarrier();
  for (var o = 1u; o < 256u; o = o * 2u) {
    var add = 0u; if (t >= o) { add = sh[t - o]; }
    workgroupBarrier(); sh[t] = sh[t] + add; workgroupBarrier();
  }
  return sh[t];
}
@compute @workgroup_size(256)
fn scanBlocks(@builtin(local_invocation_id) l: vec3u, @builtin(workgroup_id) w: vec3u) {
  let base = w.x * 512u + l.x * 2u;
  let a0 = atomicLoad(&atom[base]); let a1 = atomicLoad(&atom[base + 1u]);
  idx[OFF_CNT + base] = a0; idx[OFF_CNT + base + 1u] = a1;
  let inc = wgScan(l.x, a0 + a1);
  let ex = inc - a0 - a1;
  idx[base] = ex; idx[base + 1u] = ex + a0;
  if (l.x == 255u) { idx[OFF_BS + w.x] = inc; }
}
@compute @workgroup_size(256)
fn scanSums(@builtin(local_invocation_id) l: vec3u) {
  let nbk = NB / 512u;
  let base = l.x * 4u;
  var v = array<u32, 4>(0u, 0u, 0u, 0u);
  for (var k = 0u; k < 4u; k++) { if (base + k < nbk) { v[k] = idx[OFF_BS + base + k]; } }
  let s = v[0] + v[1] + v[2] + v[3];
  let inc = wgScan(l.x, s);
  var run = inc - s;
  for (var k = 0u; k < 4u; k++) { if (base + k < nbk) { idx[OFF_BS + base + k] = run; run = run + v[k]; } }
}
// every particle gets a slot in cell order; empty slots go after the living ones
@compute @workgroup_size(256)
fn scatter(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= N) { return; }
  let h = idx[OFF_CELL + i];
  if (h == NONE) {
    let alive = bucketStart(NB - 1u) + idx[OFF_CNT + NB - 1u];
    idx[OFF_SORTED + alive + idx[OFF_RANK + i]] = i;
    return;
  }
  idx[OFF_SORTED + bucketStart(h) + idx[OFF_RANK + i]] = i;
}
// re-sort storage into the order of the last scatter (cell order), remapping bonds
@compute @workgroup_size(256)
fn reInv(@builtin(global_invocation_id) g: vec3u) {
  let k = g.x; if (k >= N) { return; }
  idx[OFF_INV + idx[OFF_SORTED + k]] = k;
}
fn remap(j: u32) -> u32 { if (j == NONE) { return NONE; } return idx[OFF_INV + j]; }
@compute @workgroup_size(256)
fn rePermute(@builtin(global_invocation_id) g: vec3u) {
  let k = g.x; if (k >= N) { return; }
  let src = idx[OFF_SORTED + k];
  partsOut[k] = parts[src];
  let b = bonds[src];
  bondsOut[k] = vec4u(remap(b.x), remap(b.y), remap(b.z), remap(b.w));
  // the buffer the last step wrote is the one the next step reads; stage it in the other
  let par = idx[OFF_STEP] & 1u;
  let src2 = radBase(par); let tmp = radBase(1u - par);
  idx[tmp + k * 2u] = idx[src2 + src * 2u]; idx[tmp + k * 2u + 1u] = idx[src2 + src * 2u + 1u];
  idx[OFF_PEND2 + k] = idx[OFF_PEND + src];
}
@compute @workgroup_size(256)
fn reCopy(@builtin(global_invocation_id) g: vec3u) {
  let k = g.x; if (k >= N) { return; }
  parts[k] = partsOut[k];
  bonds[k] = bondsOut[k];
  let par = idx[OFF_STEP] & 1u;
  let to = radBase(par); let tmp = radBase(1u - par);
  idx[to + k * 2u] = idx[tmp + k * 2u]; idx[to + k * 2u + 1u] = idx[tmp + k * 2u + 1u];
  idx[OFF_PEND + k] = idx[OFF_PEND2 + k];
}

// ---- 2. the far field: mass and light summed into a pyramid ----------------------
// pyramid cell A: (centre of mass, mass); cell B: (light, and at the finest level the
// mean velocity of the matter in the cell)
@compute @workgroup_size(256)
fn gClear(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x;
  if (c < G0 * G0 * G0) { for (var k = 0u; k < GSTRIDE; k++) { atomicStore(&atom[OFF_GRID + c * GSTRIDE + k], 0u); } }
  if (c == 0u) { atomicStore(&atom[OFF_STATS + 18u], 0u); }
}
@compute @workgroup_size(256)
fn gDeposit(@builtin(global_invocation_id) g: vec3u) { tally(g.x, 0u, deposit(g.x)); }
fn deposit(i: u32) -> u32 {
  if (i >= N) { return 0u; }
  let p = parts[i];
  if (typ(p.kind) == 0u) { far[i * 2u + 1u] = vec4f(0.0); return 0u; }
  let x = p.pos + p.vel * MIDWIN;
  let c = gcellOf(x);
  let ci = OFF_GRID + gIndex(c) * GSTRIDE;
  let m = massOf(typ(p.kind));
  let d = x - gCenter(c, GCELL);
  let lum = p.lum / (${FAR}.0 * DT);
  let li = i32(round(lum * 64.0));
  atomicAdd(&atom[ci], bitcast<u32>(i32(round(m * 256.0))));
  atomicAdd(&atom[ci + 1u], bitcast<u32>(i32(round(m * d.x * 256.0))));
  atomicAdd(&atom[ci + 2u], bitcast<u32>(i32(round(m * d.y * 256.0))));
  atomicAdd(&atom[ci + 3u], bitcast<u32>(i32(round(m * d.z * 256.0))));
  atomicAdd(&atom[ci + 4u], bitcast<u32>(li));
  atomicAdd(&atom[ci + 5u], bitcast<u32>(i32(round(m * p.vel.x * 256.0))));
  atomicAdd(&atom[ci + 6u], bitcast<u32>(i32(round(m * p.vel.y * 256.0))));
  atomicAdd(&atom[ci + 7u], bitcast<u32>(i32(round(m * p.vel.z * 256.0))));
  parts[i].lum = 0.0;
  far[i * 2u + 1u] = vec4f(0.0, 0.0, 0.0, f32(li) / 64.0);
  return u32(min(p.lum * 1000.0, 1e7));
}
fn gWord(c: u32, k: u32) -> f32 { return f32(bitcast<i32>(atomicLoad(&atom[OFF_GRID + c * GSTRIDE + k]))); }
@compute @workgroup_size(256)
fn gConvert(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x; if (c >= G0 * G0 * G0) { return; }
  let m = gWord(c, 0u) / 256.0;
  let s = vec3f(gWord(c, 1u), gWord(c, 2u), gWord(c, 3u)) / 256.0;
  let lum = gWord(c, 4u) / 64.0;
  let pv = vec3f(gWord(c, 5u), gWord(c, 6u), gWord(c, 7u)) / 256.0;
  var flow = vec3f(0.0); var com = gCenter(gCoord(c, G0), GCELL);
  if (m > 1e-6) {
    flow = pv / m; com = com + s / m;
    // occupied cells get a slot for their far-field expansion
    let slot = atomicAdd(&atom[OFF_STATS + 18u], 1u);
    if (slot < NSLOT) { idx[OFF_CSLOT + c] = slot; idx[OFF_SLOTCELL + slot] = c; }
  }
  pyr[c] = vec4f(com, m);
  pyr[OFF_PB + c] = vec4f(lum, flow);
}
override RL: u32 = 1u;
@compute @workgroup_size(256)
fn gReduce(@builtin(global_invocation_id) g: vec3u) {
  let res = G0 >> RL; let c = g.x; if (c >= res * res * res) { return; }
  let cc = gCoord(c, res); let cres = res * 2u;
  var m = 0.0; var mc = vec3f(0.0); var lum = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let ch = LOFF[RL - 1u] + ((u32(cc.z) * 2u + (k >> 2u)) * cres + u32(cc.y) * 2u + ((k >> 1u) & 1u)) * cres + u32(cc.x) * 2u + (k & 1u);
    let a = pyr[ch];
    m += a.w; mc += a.xyz * a.w; lum += pyr[OFF_PB + ch].x;
  }
  var com = gCenter(cc, GCELL * f32(1u << RL));
  if (m > 1e-6) { com = mc / m; }
  pyr[LOFF[RL] + c] = vec4f(com, m);
  pyr[OFF_PB + LOFF[RL] + c] = vec4f(lum, 0.0, 0.0, 0.0);
}
// The far field of each occupied cell (all pyramid levels above the finest), expanded
// about the cell centre as a value plus its gradient, so particles anywhere in the
// cell get it by one linear step.
@compute @workgroup_size(64)
fn gCellFar(@builtin(global_invocation_id) g: vec3u) {
  let slot = g.x; if (slot >= NSLOT || slot >= atomicLoad(&atom[OFF_STATS + 18u])) { return; }
  let c = idx[OFF_SLOTCELL + slot];
  let ci0 = gCoord(c, G0);
  let x0 = gCenter(ci0, GCELL);
  var gv = vec3f(0.0); var fv = vec3f(0.0);
  var gt = array<f32, 6>(0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  var ft = array<f32, 6>(0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  for (var l = GLEVELS - 2; l >= 1; l--) {
    let res = i32(G0 >> u32(l));
    let ci = ci0 / vec3i(1 << u32(l));
    let pc = ci / 2;
    let lo = max(pc * 2 - 2, vec3i(0));
    let hi = min(pc * 2 + 3, vec3i(res - 1));
    for (var cz = lo.z; cz <= hi.z; cz++) {
      for (var cy = lo.y; cy <= hi.y; cy++) {
        for (var cx = lo.x; cx <= hi.x; cx++) {
          if (abs(cx - ci.x) <= 1 && abs(cy - ci.y) <= 1 && abs(cz - ci.z) <= 1) { continue; }
          let at = LOFF[l] + u32((cz * res + cy) * res + cx);
          let cell = pyr[at];
          let m = cell.w; let lum = pyr[OFF_PB + at].x;
          if (m <= 0.0 && lum <= 0.0) { continue; }
          let d = cell.xyz - x0;
          let inv = inverseSqrt(dot(d, d) + SOFT2);
          let inv3 = inv * inv * inv; let inv5 = inv3 * inv * inv;
          var td = tidal(d, inv3, inv5);
          let gm = GRAV * m; let k = lum * INV4PI;
          gv += gm * d * inv3;
          fv -= k * d * inv3;
          for (var q = 0; q < 6; q++) { gt[q] += gm * td[q]; ft[q] -= k * td[q]; }
        }
      }
    }
  }
  let b = OFF_CF + slot * 5u;
  pyr[b] = vec4f(gv, fv.x); pyr[b + 1u] = vec4f(fv.y, fv.z, gt[0], gt[1]);
  pyr[b + 2u] = vec4f(gt[2], gt[3], gt[4], gt[5]); pyr[b + 3u] = vec4f(ft[0], ft[1], ft[2], ft[3]);
  pyr[b + 4u] = vec4f(ft[4], ft[5], 0.0, 0.0);
}
fn tmul(t0: f32, t1: f32, t2: f32, t3: f32, t4: f32, t5: f32, v: vec3f) -> vec3f {
  return vec3f(t0 * v.x + t1 * v.y + t2 * v.z, t1 * v.x + t3 * v.y + t4 * v.z, t2 * v.x + t4 * v.y + t5 * v.z);
}
// far[2i]: gravity | far[2i+1]: light (and, between deposit and here, the particle's own light)
@compute @workgroup_size(64)
fn gField(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= N) { return; }
  let p = parts[i];
  let ti = typ(p.kind);
  if (ti == 0u) { return; }
  let mi = massOf(ti);
  let ownL = far[i * 2u + 1u].w;
  let x = p.pos + p.vel * MIDWIN;
  let ci = gcellOf(x);
  let slot = idx[OFF_CSLOT + gIndex(ci)];
  var acc = vec3f(0.0); var fl = vec3f(0.0);
  if (slot < NSLOT) {
    let b = OFF_CF + slot * 5u;
    let c0 = pyr[b]; let c1 = pyr[b + 1u]; let c2 = pyr[b + 2u]; let c3 = pyr[b + 3u]; let c4 = pyr[b + 4u];
    let dx = x - gCenter(ci, GCELL);
    acc = c0.xyz + tmul(c1.z, c1.w, c2.x, c2.y, c2.z, c2.w, dx);
    fl = vec3f(c0.w, c1.x, c1.y) + tmul(c3.x, c3.y, c3.z, c3.w, c4.x, c4.y, dx);
  }
  // the finest level, directly: the 6x6x6 block around this particle
  let pc = ci / 2;
  let lo = max(pc * 2 - 2, vec3i(0));
  let hi = min(pc * 2 + 3, vec3i(i32(G0) - 1));
  for (var cz = lo.z; cz <= hi.z; cz++) {
    for (var cy = lo.y; cy <= hi.y; cy++) {
      for (var cx = lo.x; cx <= hi.x; cx++) {
        let at = gIndex(vec3i(cx, cy, cz));
        let cell = pyr[at];
        var m = cell.w; var com = cell.xyz; var lum = pyr[OFF_PB + at].x;
        if (cx == ci.x && cy == ci.y && cz == ci.z) {
          let m2 = m - mi;
          if (m2 <= 1e-5) { continue; }
          com = (com * m - x * mi) / m2; m = m2; lum = max(lum - ownL, 0.0);
        }
        if (m <= 0.0 && lum <= 0.0) { continue; }
        let d = com - x;
        let inv = inverseSqrt(dot(d, d) + SOFT2);
        let inv3 = inv * inv * inv;
        acc += GRAV * m * d * inv3;
        fl -= lum * d * inv3 * INV4PI;
      }
    }
  }
  far[i * 2u] = vec4f(acc, 0.0);
  far[i * 2u + 1u] = vec4f(fl, 0.0);
}

// ---- 3. the force law -----------------------------------------------------------
@compute @workgroup_size(64)
fn force(@builtin(global_invocation_id) g: vec3u) { tally(g.x, 1u, forceOne(g.x)); }
fn forceOne(i: u32) -> u32 {
  if (i >= N) { return 0u; }
  let p = parts[i];
  let ti = typ(p.kind);
  if (ti == 0u) {
    partsOut[i] = p; bondsOut[i] = vec4u(NONE);
    idx[OFF_PROP + i] = NONE; idx[OFF_FPROP + i] = NONE;
    return 0u;
  }
  let Ti0 = T.types[ti * 2u]; let Ti1 = T.types[ti * 2u + 1u];
  let mi = Ti0.x; let si = Ti0.y; let vali = u32(Ti0.z); let sti = Ti0.w; let absorbK = Ti1.x;
  var F = vec3f(0.0);

  // bonds: keep those both partners still hold and that are not stretched out of their well
  let b = bonds[i];
  var keep = vec4u(NONE);
  var nb = 0u;
  var dv = vec3f(0.0);     // pushes shared with partners: equal and opposite, along the line between
  for (var k = 0u; k < 4u; k++) {
    let j = b[k];
    if (j == NONE) { continue; }
    let q = parts[j];
    let tq = typ(q.kind);
    if (tq == 0u) { continue; }
    let bj = bonds[j];
    if (!(bj.x == i || bj.y == i || bj.z == i || bj.w == i)) { continue; }
    let d = q.pos - p.pos;
    let r = max(length(d), 1e-4);
    let pr = T.pairs[ti * NT + tq];
    let s = 0.5 * (si + T.types[tq * 2u].y);
    // past the well's edge the bond is gone; its energy there is already zero, so nothing jumps
    if (pr.x <= 0.0 || r >= s + bondWidth(pr.x)) { atomicAdd(&atom[OFF_STATS + 2u], 1u); continue; }
    F += bondWellSlope(r, s, pr.x) * d / r;
    if (nb == 0u) { keep.x = j; } else if (nb == 1u) { keep.y = j; } else if (nb == 2u) { keep.z = j; } else { keep.w = j; }
    nb++;
  }

  let fg = far[i * 2u].xyz;
  let Fl = far[i * 2u + 1u].xyz;
  let flen = length(Fl);
  var fdir = vec3f(0.0); if (flen > 1e-9) { fdir = Fl / flen; }
  var vsum = p.vel * mi; var msum = mi;
  var nAll = 0.0; var nFront = 0.0;
  var bestB = NONE; var bestBr = 1e9;
  var bestF = NONE; var bestFd = 0.0;
  let freeI = vali > nb;
  let myRad = radRead(i);
  var emitted = 0.0;
  let c = cellOf(p.pos);
  let rel = (p.pos + vec3f(HALF)) - vec3f(c) * CELL;
  var seen: array<u32, 27>; var nseen = 0u;
  for (var dz = -1; dz <= 1; dz++) {
    var gz = 0.0;
    if (dz > 0) { gz = CELL - rel.z; } else if (dz < 0) { gz = rel.z; }
    if (gz > REACH) { continue; }
    for (var dy = -1; dy <= 1; dy++) {
      var gy = 0.0;
      if (dy > 0) { gy = CELL - rel.y; } else if (dy < 0) { gy = rel.y; }
      if (gy * gy + gz * gz > REACH * REACH) { continue; }
      for (var dx = -1; dx <= 1; dx++) {
        var gx = 0.0;
        if (dx > 0) { gx = CELL - rel.x; } else if (dx < 0) { gx = rel.x; }
        if (gx * gx + gy * gy + gz * gz > REACH * REACH) { continue; }
        let h = hashCell(c + vec3i(dx, dy, dz));
        // two neighbour cells can share a hash bucket: visit each bucket once. Particles of
        // non-neighbour cells sharing it are always beyond reach and drop out below.
        var dup = false;
        for (var k = 0u; k < nseen; k++) { if (seen[k] == h) { dup = true; } }
        if (dup) { continue; }
        seen[nseen] = h; nseen++;
        let start = bucketStart(h);
        let cnt = idx[OFF_CNT + h];
        for (var n = 0u; n < cnt; n++) {
          let j = idx[OFF_SORTED + start + n];
          if (j == i) { continue; }
          let qpos = vec3f(bitcast<f32>(idx[OFF_PK + j * 4u]), bitcast<f32>(idx[OFF_PK + j * 4u + 1u]), bitcast<f32>(idx[OFF_PK + j * 4u + 2u]));
          let d = qpos - p.pos;
          let r2 = dot(d, d);
          if (r2 > REACH * REACH) { continue; }
          let qkind = idx[OFF_PK + j * 4u + 3u];
          let qvel = parts[j].vel;
          let r = max(sqrt(r2), 1e-4);
          let tj = typ(qkind);
          let Tj0 = T.types[tj * 2u];
          let s = 0.5 * (si + Tj0.y);
          nAll += 1.0;
          if (dot(d, fdir) > 0.0) { nFront += 1.0; }
          vsum += qvel * Tj0.x; msum += Tj0.x;
          // heat exchange with this neighbour. Both particles compute the same numbers, so the
          // pushes are equal and opposite along the line between them: momentum and spin are kept.
          {
            let mj = Tj0.x; let mu = mi * mj / (mi + mj);
            let rhat = d / r;
            let u = dot(p.vel - qvel, rhat);
            let ra = radRead(j);
            // radiation: encounters between exposed particles give off part of their relative energy
            let erel = 0.5 * mu * u * u;
            let frac = min(0.5, EMIT * 0.5 * (myRad.x + ra.x) * (1.0 - r / REACH) * erel * DT);
            var du = u * (sqrt(1.0 - frac) - 1.0);
            emitted += 0.5 * erel * frac;
            // heating: absorbed light and released fusion energy arrive as a random push between the pair
            let budget = myRad.y + ra.y;
            if (budget > 0.0) {
              var sg = -1.0; if (rand(pairSeed(i, j), 41u) < 0.5) { sg = 1.0; }
              du += sg * sqrt(2.0 * budget / mu);
            }
            if (BATH > 0.0) {
              // relax the pair's relative motion along the line toward the bath's heat, with
              // a symmetric random draw so both partners agree (lab bench only)
              let a = BATH * (1.0 - r / REACH);
              let u1 = u + du;
              let g1 = max(rand(pairSeed(i, j), 53u), 1e-7); let g2 = rand(pairSeed(i, j), 59u);
              let xi = sqrt(-2.0 * log(g1)) * cos(6.2831853 * g2);
              du += u1 * (exp(-a) - 1.0) + sqrt(BATHT / mu * (1.0 - exp(-2.0 * a))) * xi;
            }
            dv += (mu / mi) * du * rhat;
          }
          let bonded = keep.x == j || keep.y == j || keep.z == j || keep.w == j;
          let pr = T.pairs[ti * NT + tj];
          if (r < s) {
            F -= KREP * (s - r) * d / r;
            if (!bonded && pr.z > 0.0 && pr.w > 0.0 && (s - r) > pr.y && (s - r) > bestFd && rand(pairSeed(i, j), 29u) < TUNNEL) { bestFd = s - r; bestF = j; }
          } else {
            let eps = sqrt(sti * Tj0.w);
            let x = (r - s) / (REACH - s);
            F += eps * 4.0 * x * (1.0 - x * x) / (REACH - s) * d / r;
          }
          if (bonded) { continue; }
          if (freeI && pr.x > 0.0) {
            if (r < s + bondWidth(pr.x) && r < bestBr) {
              let bj = bonds[j];
              let cj = u32(bj.x != NONE) + u32(bj.y != NONE) + u32(bj.z != NONE) + u32(bj.w != NONE);
              if (cj < u32(Tj0.z)) { bestBr = r; bestB = j; }
            }
          }
        }
      }
    }
  }

  // motion: forces, gravity, then the pair pushes
  var v = p.vel + (F / mi + fg) * DT + dv;
  // light reaching this particle is shaded by every particle between it and the source,
  // and light absorbed overall can never exceed light emitted (scale kept by lightBalance).
  // It pushes the particle along the light; it becomes heat only with neighbours to share it.
  let rawAbs = flen * absorbK * DT * exp(-1.5 * nFront);
  let absorbed = rawAbs * bitcast<f32>(idx[OFF_STEP + 1u]);
  v += fdir * (absorbed / (mi * LIGHTSPEED));
  let sp = length(v);
  if (sp > LIGHTSPEED) { v = v * (LIGHTSPEED / sp); }
  let pos = p.pos + v * DT;
  // heat budget handed to neighbours next step (absorbed light plus any fusion energy here)
  var pend = bitcast<f32>(idx[OFF_PEND + i]);
  var share = 0.0;
  var tallied = 0.0;
  if (nAll > 0.0) { share = (absorbed + pend) / nAll; pend = 0.0; tallied = rawAbs; }
  idx[OFF_PEND + i] = bitcast<u32>(pend);
  radWrite(i, vec2f(clamp(1.0 - nAll / OPEN, 0.0, 1.0), share));
  // heat as measured: motion relative to the neighbours, or to the local flow when there are too few
  var vref = vsum / msum;
  if (nAll < 2.0) { vref = pyr[OFF_PB + gIndex(gcellOf(p.pos))].yzw; }
  let Enew = 0.5 * mi * dot(v - vref, v - vref);

  var o: Part;
  o.pos = pos; o.vel = v; o.kind = p.kind;
  o.glow = p.glow * 0.97 + (emitted / DT) * 0.03;
  o.heat = Enew; o.lum = p.lum + emitted;
  if (any(abs(pos) > vec3f(HALF * 0.995))) {
    o.kind = withType(p.kind, 0u); o.pos = vec3f(1e9); keep = vec4u(NONE); bestB = NONE; bestF = NONE;
    atomicAdd(&atom[OFF_STATS + 3u], 1u);
  }
  partsOut[i] = o;
  bondsOut[i] = keep;
  idx[OFF_PROP + i] = bestB;
  idx[OFF_FPROP + i] = bestF;
  return u32(min(tallied * 1000.0, 1e6));
}

// ---- 4. agreements: a bond or a fusion happens only if both chose each other -------
@compute @workgroup_size(256)
fn resolve(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= N) { return; }
  var p = partsOut[i];
  var b = bondsOut[i];
  if (typ(p.kind) != 0u) {
    let fj = idx[OFF_FPROP + i];
    if (fj != NONE && idx[OFF_FPROP + fj] == i) {
      if (i < fj) {
        let q = partsOut[fj];
        let pr = T.pairs[typ(p.kind) * NT + typ(q.kind)];
        let prod = u32(pr.z);
        let mi = massOf(typ(p.kind)); let mj = massOf(typ(q.kind)); let mp = massOf(prod);
        // momentum is kept; the released energy is handed to the neighbours as heat next step
        p.pos = (p.pos * mi + q.pos * mj) / (mi + mj);
        p.vel = (p.vel * mi + q.vel * mj) / mp;
        p.kind = withType(p.kind, prod); p.heat = p.heat + pr.w;
        idx[OFF_PEND + i] = bitcast<u32>(bitcast<f32>(idx[OFF_PEND + i]) + pr.w);
        b = vec4u(NONE);
        atomicAdd(&atom[OFF_STATS + 0u], 1u);
        atomicAdd(&atom[OFF_STATS + 4u + prod], 1u);
        // where it happened, for the instruments
        let k = atomicAdd(&atom[OFF_STATS + 17u], 1u) % FRING;
        atomicStore(&atom[OFF_FRING + k * 4u], bitcast<u32>(p.pos.x));
        atomicStore(&atom[OFF_FRING + k * 4u + 1u], bitcast<u32>(p.pos.y));
        atomicStore(&atom[OFF_FRING + k * 4u + 2u], bitcast<u32>(p.pos.z));
      } else {
        p.kind = withType(p.kind, 0u); p.pos = vec3f(1e9); p.vel = vec3f(0.0); b = vec4u(NONE);
      }
    } else {
      let bj = idx[OFF_PROP + i];
      if (bj != NONE && idx[OFF_PROP + bj] == i) {
        let fk = idx[OFF_FPROP + bj];
        let partnerFusing = fk != NONE && idx[OFF_FPROP + fk] == bj;
        if (!partnerFusing) {
          // the pair drops from its free potential into the bond's well; the difference becomes
          // motion between them (heat). Both sides compute the same numbers, so both agree.
          let q = partsOut[bj];
          let ti = typ(p.kind); let tq = typ(q.kind);
          let d = q.pos - p.pos; let r = max(length(d), 1e-4);
          let s = 0.5 * (T.types[ti * 2u].y + T.types[tq * 2u].y);
          let mi = massOf(ti); let mq = massOf(tq); let mu = mi * mq / (mi + mq);
          let be = T.pairs[ti * NT + tq].x;
          let du = pairSpeedFor(dot(p.vel - q.vel, d / r), mu, -bondWell(r, s, be));
          // still within the bond's reach now (they chose each other a step ago)
          if (du > IMPOSSIBLE && r < s + bondWidth(be)) {
            p.vel += (mu / mi) * du * (d / r);
            if (b.x == NONE) { b.x = bj; } else if (b.y == NONE) { b.y = bj; } else if (b.z == NONE) { b.z = bj; } else if (b.w == NONE) { b.w = bj; }
            if (i < bj) { atomicAdd(&atom[OFF_STATS + 1u], 1u); }
          }
        }
      }
    }
  }
  parts[i] = p;
  bonds[i] = b;
}
// once per far-field window: emitted light of the window that built the field vs
// light the particles took in during the last window (before scaling)
@compute @workgroup_size(1)
fn lightBalance() {
  var em = 0.0; var ab = 0.0;
  for (var k = 0u; k < 64u; k++) {
    em += f32(atomicExchange(&atom[OFF_SPREAD + k * 16u], 0u));
    ab += f32(atomicExchange(&atom[OFF_SPREAD + k * 16u + 1u], 0u));
  }
  var sc = 1.0;
  if (ab > 0.0) { sc = clamp(em / ab, 0.0, 1.0); }
  idx[OFF_STEP + 1u] = bitcast<u32>(sc);
}
`;
  }

  class Sim {
    static async create(N, seed, onLog) {
      if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
      // ask for the fast graphics card first, then for any at all
      let adapter = null;
      for (const opts of [{ powerPreference: 'high-performance' }, {}, { powerPreference: 'low-power' }]) {
        try { adapter = await navigator.gpu.requestAdapter(opts); } catch (e) { adapter = null; }
        if (adapter) break;
      }
      if (!adapter) {
        const e = new Error('no adapter');
        e.noAdapter = true;
        throw e;
      }
      // ask for the card's real buffer limits: the far-field pyramid is large in 3D
      const requiredLimits = {};
      for (const k of ['maxStorageBufferBindingSize', 'maxBufferSize']) if (adapter.limits && adapter.limits[k]) requiredLimits[k] = adapter.limits[k];
      const device = await adapter.requestDevice({ requiredLimits });
      device.lost.then((info) => console.error('GPU device lost:', info.reason, info.message));
      device.addEventListener('uncapturederror', (e) => console.error('GPU error:', e.error.message));
      const sim = new Sim(device, N, seed);
      sim.adapterInfo = adapter.info || {};
      await sim.init(onLog);
      return sim;
    }

    constructor(device, N, seed) {
      this.device = device; this.N = N; this.seed = seed >>> 0;
      // hash buckets: the smallest power of two that is at least the particle count
      let nb = 1 << 14; while (nb < N) nb <<= 1;
      this.NB = Math.min(nb, 1 << 19);
      this.HALF = HALF;
      this.NSLOT = Math.min(N, G0 * G0 * G0);
      this.FAR = Sim.FAR || FAR;   // the lab can rebuild the far field more often
      this.steps = 0;
    }

    async init(onLog) {
      const dev = this.device, N = this.N, NB = this.NB, NSLOT = this.NSLOT;
      // pyramid level offsets
      const LOFF = []; let acc = 0, GLEVELS = 0;
      for (let r = G0; r >= 1; r >>= 1) { LOFF.push(acc); acc += r * r * r; GLEVELS++; }
      const pyrCells = acc;
      const OFF = {};
      OFF.stats = NB; OFF.spread = NB + 32; OFF.fring = OFF.spread + 64 * 16; OFF.grid = OFF.fring + FRING * 4;
      const atomWords = OFF.grid + G0 * G0 * G0 * 8;
      OFF.pb = pyrCells; OFF.cf = 2 * pyrCells;
      const pyrVecs = 2 * pyrCells + NSLOT * 5;
      OFF.bs = NB; OFF.rank = NB + 1024; OFF.cell = OFF.rank + N; OFF.sorted = OFF.cell + N; OFF.prop = OFF.sorted + N; OFF.fprop = OFF.prop + N; OFF.step = OFF.fprop + N;
      OFF.cnt = OFF.step + 4; OFF.inv = OFF.cnt + NB; OFF.pk = OFF.inv + N;
      OFF.rad = OFF.pk + N * 4; OFF.pend = OFF.rad + N * 4; OFF.pend2 = OFF.pend + N;
      OFF.cslot = OFF.pend2 + N; OFF.slotcell = OFF.cslot + G0 * G0 * G0;
      const idxWords = OFF.slotcell + NSLOT;
      this.OFF = OFF; this.GLEVELS = GLEVELS;
      const code = wgsl({ N, NB, NSLOT, GLEVELS, LOFF, OFF, FAR: this.FAR });
      const module = dev.createShaderModule({ code });
      const info = await module.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      if (errs.length) throw new Error('Shader: ' + errs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));

      const S = GPUBufferUsage;
      const lim = dev.limits.maxStorageBufferBindingSize;
      const mk = (size, usage) => {
        if (size > lim) throw new Error(`This graphics card allows ${Math.floor(lim / 1048576)} MB per buffer; ${N.toLocaleString()} particles need ${Math.ceil(size / 1048576)} MB. Choose fewer particles.`);
        return dev.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage });
      };
      this.tables = mk((L.NT * 2 + L.NT * L.NT) * 16, S.UNIFORM | S.COPY_DST);
      const tab = new Float32Array(L.NT * 2 * 4 + L.NT * L.NT * 4);
      tab.set(L.typeTable, 0); tab.set(L.pairTable, L.NT * 2 * 4);
      dev.queue.writeBuffer(this.tables, 0, tab);
      this.parts = mk(N * PW * 4, S.STORAGE | S.COPY_DST | S.COPY_SRC);
      this.partsOut = mk(N * PW * 4, S.STORAGE);
      this.bonds = mk(N * 16, S.STORAGE | S.COPY_DST | S.COPY_SRC);
      this.bondsOut = mk(N * 16, S.STORAGE);
      this.far = mk(N * 32, S.STORAGE);
      this.atom = mk(atomWords * 4, S.STORAGE | S.COPY_SRC | S.COPY_DST);
      this.idx = mk(idxWords * 4, S.STORAGE | S.COPY_DST);
      this.pyr = mk(pyrVecs * 16, S.STORAGE);

      const entries = [this.tables, this.parts, this.partsOut, this.bonds, this.bondsOut, this.far, this.atom, this.idx, this.pyr];
      this.layout = dev.createBindGroupLayout({
        entries: entries.map((_, i) => ({ binding: i, visibility: GPUShaderStage.COMPUTE, buffer: { type: i === 0 ? 'uniform' : 'storage' } })),
      });
      this.bind = dev.createBindGroup({ layout: this.layout, entries: entries.map((buffer, i) => ({ binding: i, resource: { buffer } })) });
      const pl = dev.createPipelineLayout({ bindGroupLayouts: [this.layout] });
      const pipe = (entryPoint, constants) => dev.createComputePipeline({ layout: pl, compute: { module, entryPoint, constants } });
      this.P = {
        clearCounts: pipe('clearCounts'), countCells: pipe('countCells'), scanBlocks: pipe('scanBlocks'), scanSums: pipe('scanSums'),
        scatter: pipe('scatter'), gClear: pipe('gClear'), gDeposit: pipe('gDeposit'), gConvert: pipe('gConvert'),
        gCellFar: pipe('gCellFar'), gField: pipe('gField'), force: pipe('force'), resolve: pipe('resolve'), lightBalance: pipe('lightBalance'),
        reInv: pipe('reInv'), rePermute: pipe('rePermute'), reCopy: pipe('reCopy'),
        gReduce: [],
      };
      for (let l = 1; l < GLEVELS; l++) this.P.gReduce.push(pipe('gReduce', { RL: l }));
      this.stage = { parts: null, bonds: null, stats: null, busy: false };
      if (onLog) onLog(`GPU ready: ${N.toLocaleString()} particle slots`);
    }

    upload(state) {
      const dev = this.device;
      dev.queue.writeBuffer(this.parts, 0, state.parts);
      const b = new Uint32Array(this.N * 4).fill(NONE);
      dev.queue.writeBuffer(this.bonds, 0, b);
      dev.queue.writeBuffer(this.atom, this.NB * 4, new Uint32Array(32 + 64 * 16 + FRING * 4));
      dev.queue.writeBuffer(this.idx, this.OFF.step * 4, new Uint32Array([0, 0x3f800000]));
      this.steps = 0;
    }

    // the dispatch list of one step of the law (the bench times groups of it)
    passes(far) {
      const N = this.N, NB = this.NB, P = this.P, wg = (x, s) => Math.ceil(x / s), C3 = G0 * G0 * G0;
      const list = [];
      if (far && this.steps > 0 && this.steps % REORDER < this.FAR) list.push(['reorder', P.reInv, wg(N, 256)], ['reorder', P.rePermute, wg(N, 256)], ['reorder', P.reCopy, wg(N, 256)]);
      list.push(['grid', P.clearCounts, wg(NB, 256)], ['grid', P.countCells, wg(N, 256)], ['grid', P.scanBlocks, NB / 512], ['grid', P.scanSums, 1], ['grid', P.scatter, wg(N, 256)]);
      if (far) {
        list.push(['farBuild', P.lightBalance, 1], ['farBuild', P.gClear, wg(C3, 256)], ['farBuild', P.gDeposit, wg(N, 256)], ['farBuild', P.gConvert, wg(C3, 256)]);
        for (let l = 1; l < this.GLEVELS; l++) list.push(['farBuild', P.gReduce[l - 1], Math.max(1, wg((G0 >> l) ** 3, 256))]);
        list.push(['gCellFar', P.gCellFar, wg(this.NSLOT, 64)], ['gField', P.gField, wg(N, 64)]);
      }
      list.push(['force', P.force, wg(N, 64)], ['resolve', P.resolve, wg(N, 256)]);
      return list;
    }

    // encode n steps of the law
    encode(enc, n) {
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, this.bind);
      for (let s = 0; s < n; s++) {
        for (const [, p, x] of this.passes(this.steps % this.FAR === 0)) { pass.setPipeline(p); pass.dispatchWorkgroups(x); }
        this.steps++;
      }
      pass.end();
    }

    step(n) {
      const enc = this.device.createCommandEncoder();
      this.encode(enc, n);
      this.device.queue.submit([enc.finish()]);
    }

    // Copy the particles out for the instruments. Resolves with plain arrays.
    async read() {
      const dev = this.device, N = this.N;
      if (!this.stage.parts) {
        this.stage.parts = dev.createBuffer({ size: N * PW * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        this.stage.bonds = dev.createBuffer({ size: N * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        this.stage.stats = dev.createBuffer({ size: 128, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        this.stage.ring = dev.createBuffer({ size: FRING * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      }
      const st = this.stage;
      const enc = dev.createCommandEncoder();
      enc.copyBufferToBuffer(this.parts, 0, st.parts, 0, N * PW * 4);
      enc.copyBufferToBuffer(this.bonds, 0, st.bonds, 0, N * 16);
      enc.copyBufferToBuffer(this.atom, this.NB * 4, st.stats, 0, 128);
      enc.copyBufferToBuffer(this.atom, this.OFF.fring * 4, st.ring, 0, FRING * 16);
      dev.queue.submit([enc.finish()]);
      await Promise.all([st.parts.mapAsync(GPUMapMode.READ), st.bonds.mapAsync(GPUMapMode.READ), st.stats.mapAsync(GPUMapMode.READ), st.ring.mapAsync(GPUMapMode.READ)]);
      const parts = st.parts.getMappedRange().slice(0);
      const bonds = st.bonds.getMappedRange().slice(0);
      const stats = new Uint32Array(st.stats.getMappedRange().slice(0));
      const ring = new Float32Array(st.ring.getMappedRange().slice(0));
      st.parts.unmap(); st.bonds.unmap(); st.stats.unmap(); st.ring.unmap();
      return { parts, bonds, stats, ring, steps: this.steps };
    }
  }

  A.Sim = Sim;
  A.SIM = { NONE, FAR, G0, PW, REORDER, FRING, HALF };
})();
