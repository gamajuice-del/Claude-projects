// Sky, sun, clouds, planet curvature, stars and celestial bodies.
// The costly part (clouds, planet seen from above, nebulae) is painted into a cube map one face
// at a time, so both eyes, the sea's reflections and the dome all reuse it for almost nothing.
import * as THREE from 'three';
import { U, GLSL } from './common.js'; import { rng, smooth, lerp, clamp, damp } from '../core/math.js';
const C = (h) => new THREE.Color(h);

const CUBE_FRAG = /* glsl */`
${GLSL.uniforms}
${GLSL.sky}
varying vec3 vD; uniform float uAlt,uCov,uAur,uDeep; uniform vec3 uLand,uSeaA,uCloudT; uniform vec4 uDrift;
const float RK=900.;
float bil(vec2 p){ float a=texture2D(uNoise,p*.045+uDrift.xy).g,b=texture2D(uNoise,p*.121+uDrift.xy*1.6).g,c=texture2D(uNoise,p*.34).g; return a*.56+b*.29+c*.15+(texture2D(uNoise,p*.0093+uDrift.zw).r-.5)*1.15; }
void main(){
 vec3 d=normalize(vD); float a=uAlt/RK; vec3 sky=skyBase(d); float day=1.-uNight;
 // atmosphere thins out with height: black overhead, a glowing limb at the edge of the world
 float R1=1.+a, b=R1*d.y, cc=a*(2.+a), disc=b*b-cc; bool hit=b<0.&&disc>0.; float tan_=(length(cross(vec3(0.,R1,0.),d))-1.)*RK; float hm=d.y>=0.?uAlt:max(tan_,0.); float opt=exp(-hm/mix(11.,6.2,smoothstep(8.,22.,uAlt)))*(d.y>=0.?1./(d.y+.1):11.); float k=mix(1.,1.-exp(-opt*1.6),smoothstep(0.,14.,uAlt));
 vec3 c=mix(sky,sky*vec3(.42,.72,1.15),smoothstep(12.,26.,uAlt)*(1.-k*.55))*k; 
 // milky way and nebulae
 float nightK=max(uNight,1.-k); if(nightK>.02){ vec3 ax=normalize(vec3(.5,.55,.67)); float m=dot(d,ax); vec2 q=vec2(atan(d.z,d.x)*.3183,d.y); float n1=texture2D(uNoise,q*vec2(2.,1.6)).r,n2=texture2D(uNoise,q*vec2(5.,4.)+.3).g; float band=exp(-m*m*14.)*(.4+n1*1.1); vec3 mw=mix(vec3(.10,.13,.30),vec3(.55,.42,.62),n2)*band*(.35+.9*n2); mw*=1.-.75*smoothstep(.5,.7,texture2D(uNoise,q*vec2(3.,2.)+.7).g)*exp(-m*m*60.);
  vec3 neb=mix(vec3(.05,.25,.45),vec3(.75,.15,.45),n1)*smoothstep(.45,.85,n1*.6+n2*.55)*1.3; c+=(mw*.55+neb*uDeep)*nightK*(d.y>-.2||uSpace>.5?1.:0.); }
 if(uAur>0.){ float az=atan(d.z,d.x); float w=texture2D(uNoise,vec2(az*.6366,uTime*.004)).r; float w2=texture2D(uNoise,vec2(az*3.183,uTime*.012+.4)).r; float y0=.16+w*.42; float cur=smoothstep(y0-.03,y0+.02,d.y)*exp(-(d.y-y0)*5.5); c+=mix(vec3(.10,1.,.55),vec3(.55,.25,1.),smoothstep(y0,y0+.35,d.y))*cur*(.25+w2*1.2)*uAur*(.35+.65*uNight); }
 float sunlit=mix(.06,1.,day);
 if(hit){ float t=-b-sqrt(disc); vec3 n=vec3(0.,R1,0.)+d*t; float km=t*RK; vec2 q=n.xz; float far=smoothstep(.03,.25,length(q)); float l=texture2D(uNoise,q*1.3+.21).r*.65+texture2D(uNoise,q*4.7).r*.35; float land=smoothstep(.53,.57,l)*far; float dt=texture2D(uNoise,q*17.).r; vec3 g=mix(uSeaA,mix(uLand,uLand*vec3(1.25,1.12,.8),dt),land); g*=.8+.4*dt; g*=sunlit*(.35+.75*max(dot(n,uSun),0.)); vec3 H=normalize(uSun-d); g+=(1.-land)*uSunC*pow(max(dot(n,H),0.),60.)*.35;
  float path=min(km,11./max(dot(-d,n),.02)); float hz=1.-exp(-path/75.); hz=max(hz,(1.-exp(-km/26.))*exp(-uAlt/6.)); c=mix(g,mix(uHor,uZen,.25*smoothstep(0.,60.,uAlt)),hz);
 }
 // cloud deck on a real shell: overhead from the beach, a white ocean from above
 float hc=1.5, Rc=1.+hc/RK, dc=b*b-(R1*R1-Rc*Rc); if(dc>0.){ bool under=uAlt<hc; float s=sqrt(dc); float t=under?-b+s:-b-s; if(t>0.&&(under?d.y>.0:b<0.)){ vec2 p=(d*t).xz*RK; float km=t*RK; float sc=under?1.1:mix(1.1,.16,smoothstep(3.,40.,uAlt)); vec2 q=p*sc; float v=bil(q); float th=mix(.92,.42,uCov); float den=smoothstep(th,th+.2,v); vec2 sd=uSun.xz/(.35+abs(uSun.y)); float v2=bil(q+sd*.55*(under?1.:-1.)); float li=clamp(.62+(v-v2)*2.6*(under?1.:-1.)-(under?den*.18:0.),0.,1.); vec3 shc=mix(uAmbS*1.4,uHor,.35), ltc=uCloudT*(uSunC*.66+uAmbS*.5); vec3 cl=mix(shc*mix(.5,1.,day),ltc,li); float sv=pow(max(dot(d,uSun),0.),10.); cl+=uSunC*sv*.5*(1.-den*.7);
   float fade=exp(-km/(under?34.:260.)); fade*=1.-smoothstep(300.,900.,uAlt)*.5; c=mix(c,mix(c,cl,smoothstep(0.,.25,fade)),den*(under?.93:.97)*smoothstep(0.02,.3,fade)); } }
 // painted cumulus towers sitting on the horizon
 float hz=(1.-smoothstep(1.2,3.5,uAlt)); if(hz>0.&&d.y>-.02){ float az=atan(d.z,d.x)*.159155; for(int j=0;j<2;j++){ float fj=float(j); float cell=texture2D(uNoise,vec2(az*(2.+fj)+uDrift.x*.2+fj*.37,.17+fj*.4)).r; float H=(.035+.30*smoothstep(.42,.80,cell))*(1.-.38*fj)*(.55+uCov*.8); vec2 q=vec2(az*(9.+fj*5.),d.y*(1.9+fj)); float b1=texture2D(uNoise,q+vec2(uDrift.x*.4,fj*.3)).g; float b2=texture2D(uNoise,q*3.+.4).g; float e=d.y-.012; float s=H*(.42+b1*.95+b2*.28)-e; float den=smoothstep(0.,.018,s)*smoothstep(-.012,.02,e); vec2 od=vec2(uSun.x*-d.z+uSun.z*d.x,uSun.y)*vec2(.035,.05); float b3=texture2D(uNoise,q+od+vec2(uDrift.x*.4,fj*.3)).g; float li=clamp(.5+(b1-b3)*2.9+smoothstep(0.,H+.01,e)*.4-.18,0.,1.); li=mix(li,smoothstep(.35,.65,li),.45); vec3 cl=mix(mix(uAmbS*1.4,uHor,.45)*mix(.45,1.,day),uCloudT*(uSunC*.66+uAmbS*.5),li); cl+=uSunC*pow(max(dot(d,uSun),0.),18.)*.4*(1.-smoothstep(0.,.06,s)); cl=mix(uHor,cl,smoothstep(-.01,.12+.05*fj,e)*.9+.1); c=mix(c,cl,den*hz*(.96-.2*fj)); } }
 gl_FragColor=vec4(sqrt(max(c,0.)*.25),1.);
}`;

export class Sky {
  constructor(size = 512) {
    this.group = new THREE.Group(); const u = this.u = { ...U, uAlt: { value: 0.002 }, uCov: { value: 0.5 }, uAur: { value: 0 }, uDeep: { value: 0 }, uLand: { value: C(0x6f9a4a) }, uSeaA: { value: C(0x1c6fae) }, uCloudT: { value: C(0xffffff) }, uDrift: { value: new THREE.Vector4() } };
    const mk = () => new THREE.WebGLCubeRenderTarget(size, { type: THREE.UnsignedByteType, generateMipmaps: false, minFilter: THREE.LinearFilter }); this.rt = [mk(), mk()]; this.cur = 0; this.face = 0; U.uSkyC.value = this.rt[0].texture;
    this.bakeScene = new THREE.Scene(); this.bakeMat = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthTest: false, depthWrite: false, vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`, fragmentShader: CUBE_FRAG }); this.bakeScene.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), this.bakeMat));
    this.cubeCam = [0, 1].map((i) => new THREE.CubeCamera(0.1, 10, this.rt[i])); this.cubeCam.forEach((c) => { c.updateMatrixWorld(); });
    const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), new THREE.ShaderMaterial({ uniforms: { ...U, uSunVis: { value: 1 } }, side: THREE.BackSide, depthWrite: false, vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
      fragmentShader: `${GLSL.uniforms}${GLSL.tone} varying vec3 vD; uniform samplerCube uSkyC; uniform float uSunVis; void main(){ vec3 d=normalize(vD); vec3 c=textureCube(uSkyC,d).rgb; c=c*c*4.; float s=dot(d,uSun); float r=smoothstep(.99955,.9998,s)*uSunVis; float h=exp((s-1.)*900.)*.6*uSunVis; c+=uSunC*(r*3.+h); gl_FragColor=vec4(tone(c)+dith(gl_FragCoord.xy)/255.,clamp(r+h*.5,0.,1.)); }` })); dome.frustumCulled = false; dome.renderOrder = -100; this.dome = dome; this.group.add(dome);
    this.makeStars(); this.bodies = []; this.bodyGroup = new THREE.Group(); this.group.add(this.bodyGroup); this.sunVis = 1;
    this.time = 0.36; this.dayLen = 540; this.pal = null; this.weather = 0; this.coverage = 0.5; this.sunEl = 0.5; this._t = [C(0), C(0), C(0)];
  }
  makeStars() {
    const r = rng(77), n = 1500, p = [], s = [], c = []; for (let i = 0; i < n; i++) { const y = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - y * y); p.push(Math.cos(a) * q, y, Math.sin(a) * q); const m = Math.pow(r(), 5); s.push(1.1 + m * 3.4, r() * 6.28); const t = r(); c.push(t < 0.2 ? 0.7 : 1, 0.85 + 0.1 * r(), t > 0.75 ? 0.65 : 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('st', new THREE.Float32BufferAttribute(s, 2)); g.setAttribute('col', new THREE.Float32BufferAttribute(c, 3));
    this.stars = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...U, uA: { value: 0 }, uPx: { value: 1 }, uAltK: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, vertexShader: `${GLSL.uniforms} attribute vec2 st; attribute vec3 col; uniform float uA,uPx,uAltK; varying vec4 vC; void main(){ vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; float tw=.7+.3*sin(uTime*(1.5+st.y*.4)+st.y*9.); float up=mix(smoothstep(.0,.25,position.y),1.,uAltK); vC=vec4(col,uA*tw*up); gl_PointSize=st.x*uPx*(.8+.2*tw); }`, fragmentShader: `varying vec4 vC; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vC.rgb,vC.a*smoothstep(1.,.1,r)); }` })); this.stars.frustumCulled = false; this.stars.renderOrder = -99; this.group.add(this.stars);
  }
  setPlanet(p) {
    this.pal = p.sky; for (const b of this.bodies) { this.bodyGroup.remove(b); b.geometry.dispose(); } this.bodies = []; const u = this.u; u.uLand.value.set(p.sky.land ?? 0x6f9a4a); u.uSeaA.value.set(p.water.deep); u.uAur.value = p.sky.aurora ?? 0; u.uCloudT.value.set(p.sky.cloud ?? 0xffffff); this.coverage = p.sky.cover ?? 0.5; for (const b of p.sky.bodies ?? []) this.addBody(b); this.home = this.addBody({ az: -0.62, el: -0.3, r: 0.5, a: p.sky.land ?? 0x6f9a4a, b: p.water.deep, seed: 0.37 }); this.home.visible = false;
  }
  /** b: {az, el, r, a, b, ring, bands} angles in radians, colours hex */
  addBody(b) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { ...U, uA: { value: C(b.a ?? 0xe8e6f0) }, uB: { value: C(b.b ?? 0x9aa0b4) }, uRing: { value: b.ring ? 1 : 0 }, uBands: { value: b.bands ?? 0 }, uVis: { value: 1 }, uRt: { value: new THREE.Vector3(1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uFw: { value: new THREE.Vector3(0, 0, 1) }, uSeed: { value: b.seed ?? 0.3 } }, transparent: true, depthWrite: false, vertexShader: `varying vec2 vUv; void main(){ vUv=uv*2.-1.; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(mat3(modelMatrix)*position+modelMatrix[3].xyz,1.); gl_Position=p.xyww; }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      fragmentShader: `${GLSL.uniforms}${GLSL.sky}${GLSL.tone} varying vec2 vUv; uniform vec3 uA,uB,uRt,uUp,uFw; uniform float uRing,uBands,uVis,uSeed; void main(){ vec2 p=vUv*2.2; float r=length(p); vec4 o=vec4(0.); if(r<1.){ float z=sqrt(1.-r*r); vec3 n=uRt*p.x+uUp*p.y+uFw*z; vec2 q=vec2(p.x*(1.+.3*(1.-z)),p.y)*.5; float cr=texture2D(uNoise,q*.55+uSeed).g, sm=texture2D(uNoise,q*.3+uSeed*2.).r; float bn=sin((p.y+sm*.25)*14.)*.5+.5; vec3 al=mix(uB,uA,smoothstep(.35,.7,mix(cr*.6+sm*.5,bn,uBands))); float l=smoothstep(-.08,.35,dot(n,uSun)); vec3 c=al*(uSunC*.85*l+.03)+pow(1.-z,3.)*uA*.35*l; float aa=smoothstep(1.,.985,r); o=vec4(c*aa,aa); }
        if(uRing>.5){ vec2 q=mat2(.94,-.34,.34,.94)*p; q.y*=4.2; float rr=length(q); float rg=smoothstep(1.28,1.34,rr)*smoothstep(2.15,2.05,rr)*(.55+.45*sin(rr*42.+sin(rr*17.)*2.)); bool back=(mat2(.94,-.34,.34,.94)*p).y>0.&&r<1.; if(!back){ vec3 rc=mix(uB,uA,.6)*uSunC*.5; o.rgb=mix(o.rgb,rc,rg*.8); o.a=max(o.a,rg*.8); } }
        vec3 day=uHor*.0; float v=uVis; gl_FragColor=vec4(tone(o.rgb+day)*o.a*v,o.a*v*mix(.8,1.,max(uNight,uSpace))); }` })); const e = b.el, a = b.az; m.dir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); m.def = b; m.frustumCulled = false; m.renderOrder = -98; this.place(m, m.dir, b.r); this.bodyGroup.add(m); this.bodies.push(m); return m;
  }
  place(m, dir, r) { m.position.copy(dir).multiplyScalar(5); m.lookAt(0, 0, 0); m.scale.setScalar(5 * Math.tan(r) * 2.2); m.updateMatrixWorld(); const e = m.matrixWorld.elements, u = m.material.uniforms; u.uRt.value.set(e[0], e[1], e[2]).normalize(); u.uUp.value.set(e[4], e[5], e[6]).normalize(); u.uFw.value.set(e[8], e[9], e[10]).normalize(); }
  /** alt in metres (true castle altitude) */
  update(dt, alt, spaceK, deep, px) {
    const P = this.pal, u = this.u; if (!P) return; this.time = (this.time + dt / this.dayLen) % 1; const ang = (this.time - 0.25) * Math.PI * 2; let el = Math.sin(ang); // night passes faster
    if (el < -0.1) this.time = (this.time + dt / this.dayLen * 0.9) % 1; const tilt = 0.5; const sx = Math.cos(ang), sun = this._sun ??= new THREE.Vector3(); sun.set(sx * 0.86 + 0.14, el, lerp(-tilt * 0.8, tilt * 1.15, smooth(0.12, 0.6, el))).normalize(); // sets over the sea, shines from behind you at noon
    if (spaceK > 0) { this._sp ??= new THREE.Vector3(0.55, 0.42, -0.72).normalize(); sun.lerp(this._sp, spaceK).normalize(); } const e = this.sunEl = sun.y;
    const day = smooth(-0.1, 0.22, e), gold = (1 - smooth(0.06, 0.42, e)) * smooth(-0.16, 0.04, e), w = this.weather, night = 1 - day; U.uNight.value = night * (1 - spaceK * 0.0);
    const zen = U.uZen.value.set(P.zen).lerp(this._t[0].set(P.nzen ?? 0x070d26), night), hor = U.uHor.value.set(P.hor).lerp(this._t[0].set(P.nhor ?? 0x1c2f55), night); hor.lerp(this._t[0].set(P.gold ?? 0xffa866), gold * 0.72); zen.lerp(this._t[0].set(P.gzen ?? 0x5a6fb8), gold * 0.45); if (w > 0) { const g = this._t[0].set(0x7c8b99).multiplyScalar(0.25 + 0.75 * day); hor.lerp(g, w * 0.75); zen.lerp(g, w * 0.7); }
    U.uGlow.value.set(P.glow ?? 0xffb86a).multiplyScalar((0.5 + gold * 1.3) * (1 - w * 0.85) * smooth(-0.2, 0.02, e));
    const moon = e < -0.03; if (moon) sun.set(-sun.x * 0.6 + 0.2, Math.max(0.35, -sun.y), -0.55).normalize(); U.uSun.value.copy(sun);
    const sc = U.uSunC.value; if (moon) sc.set(P.moon ?? 0x7f9fff).multiplyScalar(0.55 * smooth(-0.03, -0.16, e)); else sc.set(P.sun ?? 0xffe9c4).lerp(this._t[1].set(P.gsun ?? 0xff9a4a), gold * 0.8).multiplyScalar(1.24 * smooth(-0.03, 0.12, e) * (1 - w * 0.72)); this.dome.material.uniforms.uSunVis.value = (moon ? 0.12 : 1) * (1 - w * 0.9);
    U.uAmbS.value.set(P.ambS ?? 0x9fc6e8).multiplyScalar(lerp(0.24, 0.56, day)).lerp(this._t[2].set(P.nhor ?? 0x33508c), night * 0.55); if (gold > 0) U.uAmbS.value.lerp(this._t[2].set(0xc89ac0), gold * 0.35); U.uAmbG.value.set(P.ambG ?? 0xcdb596).multiplyScalar(lerp(0.08, 0.27, day)); if (spaceK > 0) { U.uAmbS.value.multiplyScalar(1 - spaceK * 0.45); U.uAmbG.value.lerp(this._t[2].set(0x3a6aa8), spaceK * 0.6); }
    U.uExpo.value = lerp(1.35, 1.0, day) * (P.expo ?? 1); U.uSpace.value = spaceK; u.uAlt.value = Math.min(alt / 1000, 4e6); u.uDeep.value = deep; u.uCov.value = damp(u.uCov.value, clamp(this.coverage + w * 0.5), 0.6, dt); const d = u.uDrift.value; d.x += dt * 0.0006 * (1 + w * 2); d.y += dt * 0.0003; d.z += dt * 0.00008;
    this.stars.material.uniforms.uA.value = Math.max(night * (1 - w), spaceK); this.stars.material.uniforms.uAltK.value = spaceK; this.stars.material.uniforms.uPx.value = px; for (const b of this.bodies) b.material.uniforms.uVis.value = (0.6 + 0.4 * Math.max(night, spaceK)) * (1 - w * 0.9) * (b.fade ?? 1);
  }
  /** Once you are far enough out, home is a globe hanging off to one side, shrinking as the castle climbs. */
  setHome(alt) { const h = this.home; if (!h) return; const k = Math.log(Math.max(1, alt / 2.4e6)) / Math.log(400); h.visible = k > 0 && k < 1.9; if (!h.visible) return; h.fade = smooth(0, 0.12, k); const e = lerp(-0.34, 0.1, clamp(k)), a = -0.62 - k * 0.12; h.dir.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); this.place(h, h.dir, 0.56 * Math.pow(0.055, k) + 0.004); }
  bake(renderer, all = false) {
    const next = 1 - this.cur, cam = this.cubeCam[next]; const old = renderer.getRenderTarget(); if (cam.coordinateSystem !== renderer.coordinateSystem) { cam.coordinateSystem = renderer.coordinateSystem; cam.updateCoordinateSystem(); cam.updateMatrixWorld(true); }
    for (let i = 0; i < (all ? 6 : 1); i++) { renderer.setRenderTarget(this.rt[next], this.face); renderer.render(this.bakeScene, cam.children[this.face]); if (++this.face === 6) { this.face = 0; this.cur = next; U.uSkyC.value = this.rt[next].texture; if (all) break; } }
    renderer.setRenderTarget(old);
  }
}
