// The island: one analytic height function (used by physics and placement) baked into a mesh and a height map for the sea.
import * as THREE from 'three';
import { fbm2, ridge2, noise2, smooth, lerp, clamp, rng } from '../core/math.js'; import { toon, U } from './common.js';
export const SPAN = 520;
const CX = 10, CZ = 74;
export class Terrain {
  constructor(p) { this.p = p; const t = this.t = p.terrain ?? {}; this.seed = t.seed ?? 0; this.mk = t.mount ?? 1; this.group = new THREE.Group(); this.build(); }
  coast(x, z) { const dx = x - CX, dz = z - CZ, a = Math.atan2(dz, dx), s = this.seed; const lob = Math.sin(a * 3 + 1.1 + s) * 11 + Math.sin(a * 5 - 0.6 + s * 2) * 7 + noise2(Math.cos(a) * 2.2 + s, Math.sin(a) * 2.2) * 16 * smooth(0.2, 1.2, Math.abs(Math.atan2(Math.sin(a + 1.57), Math.cos(a + 1.57)))); return 136 + lob - Math.hypot(dx, dz * 0.98); }
  h(x, z) {
    const d = this.coast(x, z), s = this.seed; let h = d < 0 ? Math.max(-14, d * 0.075 - Math.min(1, -d / 30) * 1.2) : 1.55 * (1 - Math.exp(-d / 17)) + d * 0.004; const inl = smooth(46, 118, d); if (d > 0) h += (fbm2(x * 0.035 + s, z * 0.035, 3) * 1.5) * smooth(18, 50, d);
    h += inl * (4 + fbm2(x * 0.018 + 3 + s, z * 0.018, 4) * 13); // meadows
    const cl = smooth(0, 1, 1 - Math.hypot((x + 74) / 40, (z - 26) / 62)) , ct = smooth(0.18, 0.42, cl + noise2(x * 0.05, z * 0.05) * 0.22); h += ct * (17 + fbm2(x * 0.03, z * 0.03 + 9, 3) * 5) * this.mk; // western cliffs
    const md = Math.hypot(x - 44, (z - 168) * 0.92), mt = Math.max(0, 1 - md / 96); if (mt > 0) h += Math.pow(mt, 1.55) * (92 + ridge2(x * 0.021 + s, z * 0.021, 4) * 48) * this.mk; // the mountain
    if (this.t.craters) { const c = this.t.craters; for (const [cx, cz, r] of CR) { const q = Math.hypot(x - cx, z - cz) / r; if (q < 1.5) h += c * r * 0.16 * (q < 1 ? q * q * 1.5 - 1.1 : (0.4 * (1.5 - q)) * 2) * smooth(20, 60, d); } }
    if (this.t.terrace) { const st = this.t.terrace, k = h / st, f = Math.floor(k), g = k - f; h = lerp(h, (f + smooth(0.55, 0.95, g)) * st, smooth(3, 8, h)); }
    const yard = Math.hypot(x, (z + 7) * 0.8); h = lerp(1.62, h, smooth(15, 40, yard) * 0.999 + 0.001); return h; }
  normal(x, z, e = 0.7) { const a = this.h(x + e, z) - this.h(x - e, z), b = this.h(x, z + e) - this.h(x, z - e); return new THREE.Vector3(-a, 2 * e, -b).normalize(); }
  build() {
    const N = 210, p = this.p, C = (k) => new THREE.Color(p.sand[k]), sand = C(0), sand2 = C(1), grass = new THREE.Color(p.grass[0]), grass2 = new THREE.Color(p.grass[1]), rock = new THREE.Color(p.rock[0]); const pos = [], col = [], aux = [], idx = [], H = new Float32Array((N + 1) ** 2), X = []; const map = (i) => { const s = (i / N) * 2 - 1; return Math.sign(s) * Math.pow(Math.abs(s), 1.75) * SPAN; }; for (let i = 0; i <= N; i++) X.push(map(i));
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = this.h(X[i], X[j]); const c = new THREE.Color(), nor = []; const at = (i, j) => H[clamp(j, 0, N) * (N + 1) + clamp(i, 0, N)];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = X[i], z = X[j], h = at(i, j); pos.push(x, h, z); const i0 = Math.max(0, i - 1), i1 = Math.min(N, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(N, j + 1); const nx = -(at(i1, j) - at(i0, j)) / (X[i1] - X[i0]), nz = -(at(i, j1) - at(i, j0)) / (X[j1] - X[j0]), l = Math.hypot(nx, 1, nz); nor.push(nx / l, 1 / l, nz / l); const steep = 1 - 1 / l, gm = this.grassAt(x, z, h, steep), rk = clamp(smooth(0.2, 0.38, steep) + smooth(p.snow ?? 48, (p.snow ?? 48) + 16, h) * 0.25); const n = fbm2(x * 0.05 + 7, z * 0.05, 3); c.copy(sand).lerp(sand2, clamp(0.5 + n)); c.lerp(this._g ??= new THREE.Color(), 0); const gc = (this._gc ??= new THREE.Color()).copy(grass).lerp(grass2, clamp(0.5 + n * 1.4)); col.push(lerp(c.r, gc.r, gm), lerp(c.g, gc.g, gm), lerp(c.b, gc.b, gm)); aux.push(gm, rk, 0, 0); }
    void rock; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1; if (Math.max(H[a], H[b], H[d], H[e]) < -7) continue; idx.push(a, d, b, b, d, e); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aux', new THREE.Float32BufferAttribute(aux, 4)); g.setIndex(idx);
    this.mat = toon('plain', { rim: 0.12, gloss: 0, uniforms: { uRock: { value: new THREE.Color(p.rock[0]) }, uRock2: { value: new THREE.Color(p.rock[1]) }, uSandW: { value: new THREE.Color(p.sand[2]) }, uSnow: { value: new THREE.Vector4(...(new THREE.Color(p.snowCol ?? 0xf4f7ff).toArray()), p.snow ?? 48) }, uLava: { value: new THREE.Color(p.vein ?? 0x000000) } }, pre: `uniform vec3 uRock,uRock2,uSandW,uLava; uniform vec4 uSnow;`, mid: `
      vec4 q1=texture2D(uNoise,vP.xz*.021), q2=texture2D(uNoise,vP.xz*.17), q3=texture2D(uNoise,vP.xz*.9); float det=exp(-dst*.03);
      float gm=smoothstep(.36,.62,vA.x+(q2.r-.5)*.75+(q1.r-.5)*.3), rk=smoothstep(.32,.62,vA.y+(q2.g-.5)*.55);
      vec3 sd=vC*(1.-.0*gm); float rip=texture2D(uNoise,vec2(vP.x*.055+q1.r*.5,vP.z*.36+q1.g*.55)).r; float rp=(rip-.5)*(1.-gm); sd*=.88+.17*q1.r+.10*q2.r; sd*=1.+rp*.34; sd=mix(sd,sd*vec3(.84,.76,.70),smoothstep(.60,.82,q3.g)*.35*det);
      N=normalize(N+vec3((q3.r-.5)*.30*det+(q2.r-.5)*.22,0.,rp*1.1+(q3.g-.5)*.22*det)*(1.-gm*.5));
      float wl=uSea+.55+(q1.r-.5)*.5+(q2.r-.5)*.15; float wet=1.-smoothstep(wl-.28,wl,vP.y); sd=mix(sd,uSandW*(.85+.25*q2.r),wet*.86); gloss=wet*.55*(1.-gm);
      vec3 gr=vC*(.72+.5*q1.r)*(.86+.28*q2.g); float gu=texture2D(uNoise,vP.xz*.006-uWind.xy*uTime*.022).r; gr*=1.+.30*smoothstep(.55,.78,gu);
      vec3 rc=tri(vP*vec3(1.,.5,1.),N,.05); vec3 r2=tri(vP,N,.21); vec3 rr=mix(uRock2,uRock,smoothstep(.40,.60,rc.r*.6+r2.g*.4))*(.8+.4*r2.r); float ln=smoothstep(.485,.5,rc.r)*(1.-smoothstep(.5,.525,rc.r)); emis+=uLava*ln*rk*(1.4+sin(uTime*1.3+vP.x*.2)*.5);
      alb=mix(sd,gr,gm); alb=mix(alb,rr,rk); N=normalize(mix(N,normalize(N+(r2-.5)*.8),rk)); float sn=smoothstep(uSnow.w-5.,uSnow.w+7.,vP.y+(q2.r-.5)*16.+(N.y-.75)*16.); alb=mix(alb,uSnow.rgb,sn); gloss*=1.-rk;
      float gk=step(.83,q3.b)*step(.5,texture2D(uNoise,vP.xz*3.1).b); float tw=pow(max(0.,sin(dot(floor(vP.xz*60.),vec2(12.9,78.2))+dot(V,vec3(37.,51.,23.)))),22.); sparkle=gk*tw*2.4*(1.-gm)*(1.-rk)*exp(-dst*.07);
      ao=1.;` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.group.add(this.mesh);
    const S = 512, hd = new Uint16Array(S * S); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) hd[j * S + i] = THREE.DataUtils.toHalfFloat(this.h(((i + 0.5) / S * 2 - 1) * SPAN, ((j + 0.5) / S * 2 - 1) * SPAN)); const tx = new THREE.DataTexture(hd, S, S, THREE.RedFormat, THREE.HalfFloatType); tx.magFilter = tx.minFilter = THREE.LinearFilter; tx.needsUpdate = true; this.tex = tx; U.uGround.value = tx;
  }
  grassAt(x, z, h = this.h(x, z), steep = 1 - this.normal(x, z).y) { if (this.p.noGrass) return 0; const n = fbm2(x * 0.045 + 5, z * 0.045 + this.seed, 3); return clamp(smooth(2.0, 3.4, h + n * 2.4) * (1 - smooth(0.12, 0.3, steep)) * (1 - smooth(34, 60, h))); }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose(); }
}
const CR = (() => { const r = rng(5), o = []; for (let i = 0; i < 22; i++) o.push([r.range(-130, 140), r.range(-20, 210), r.range(7, 26)]); return o; })();
