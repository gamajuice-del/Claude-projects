// Shared look of the whole game: one set of lighting uniforms, one painterly toon shading model.
import * as THREE from 'three';
import { fbm2, noise2, rng, clamp } from '../core/math.js';

export const U = {
  uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0.45, 0.62, -0.35).normalize() }, uSunC: { value: new THREE.Color(2.6, 2.25, 1.75) }, uAmbS: { value: new THREE.Color(0.42, 0.62, 0.86) }, uAmbG: { value: new THREE.Color(0.5, 0.42, 0.34) },
  uZen: { value: new THREE.Color(0x2f7fd0) }, uHor: { value: new THREE.Color(0xbfe4ee) }, uGlow: { value: new THREE.Color(1.0, 0.72, 0.42) }, uFog: { value: 0.0021 }, uSpace: { value: 0 }, uNight: { value: 0 }, uExpo: { value: 1.0 },
  uWind: { value: new THREE.Vector4(1, 0.3, 0.5, 0) }, uNoise: { value: null }, uShM: { value: new THREE.Matrix4() }, uShT: { value: null }, uShOn: { value: 1 }, uShTx: { value: 1 / 1024 }, uSkyC: { value: null }, uGround: { value: null }, uGroundK: { value: new THREE.Vector2(1 / 520, 0) }, uSea: { value: 0 }, uWet: { value: 0 }, uFrenzy: { value: 0 },
};

let noiseTex;
// One 256x256 tiling texture feeds every procedural detail: R soft fbm, G billows, B fine grain, A strokes.
export function makeNoise() {
  if (noiseTex) return noiseTex; const N = 256, d = new Uint8Array(N * N * 4), r = rng(11), cells = 12, pts = [];
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) pts.push([x + r(), y + r(), 0.75 + r() * 0.5]);
  const wor = (u, v, k) => { const X = Math.floor(u), Y = Math.floor(v); let m = 9; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = (((X + i) % k) + k) % k, cy = (((Y + j) % k) + k) % k, p = pts[(cy % cells) * cells + (cx % cells)]; const dx = X + i + (p[0] % 1) - u, dy = Y + j + (p[1] % 1) - v; m = Math.min(m, (dx * dx + dy * dy) * p[2]); } return Math.sqrt(m); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4; const f = fbm2(u * 4, v * 4, 5, 4);
    const b = (1 - wor(u * 6, v * 6, 6)) * 0.55 + (1 - wor(u * 12, v * 12, 12)) * 0.3 + noise2(u * 24, v * 24, 24) * 0.15;
    d[i] = clamp(0.5 + f * 0.95) * 255; d[i + 1] = clamp(b * 1.05) * 255; d[i + 2] = clamp(0.5 + (r() - 0.5) * 0.55 + noise2(u * 64, v * 64, 64) * 0.6) * 255; d[i + 3] = clamp(0.5 + fbm2(u * 3 + f * 0.4, v * 14, 4, 0) * 0.0 + (noise2(u * 6, v * 22 + 0, 0) * 0 + fbm2(u * 6, v * 6, 3, 6)) * 1.1) * 255;
  }
  noiseTex = new THREE.DataTexture(d, N, N); noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping; noiseTex.magFilter = THREE.LinearFilter; noiseTex.minFilter = THREE.LinearMipmapLinearFilter; noiseTex.generateMipmaps = true; noiseTex.anisotropy = 4; noiseTex.needsUpdate = true; U.uNoise.value = noiseTex; return noiseTex;
}

export const GLSL = {
  uniforms: `
uniform float uTime,uFog,uSpace,uNight,uExpo,uShOn,uShTx,uSea,uWet,uFrenzy; uniform vec3 uSun,uSunC,uAmbS,uAmbG,uZen,uHor,uGlow; uniform vec4 uWind; uniform sampler2D uNoise;`,
  // Cloudless sky colour. Fog uses the same function, so distant things melt into the exact sky behind them.
  sky: `
vec3 skyBase(vec3 d){ float h=max(d.y,0.); float s=max(dot(d,uSun),0.); vec3 c=mix(uHor,uZen,1.-exp(-h*3.2)); float low=exp(-h*5.);
 c+=uGlow*(pow(s,5.)*.22*(.35+low)+pow(s,40.)*.35); c=mix(c,uHor*1.06,exp(-h*22.)*.5); return c; }`,
  tone: `
vec3 tone(vec3 c){ c*=uExpo; c=max(vec3(0.),c-.002); vec3 a=c*(c*2.35+.12)/(c*(c*2.2+.62)+.16); float l=dot(a,vec3(.299,.587,.114)); a=mix(vec3(l),a,1.12); return pow(clamp(a,0.,1.),vec3(.4545)); }
float dith(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))))-.5; }`,
  shadow: `
uniform highp sampler2DShadow uShT; varying vec4 vSh;
float sunShadow(){ if(uShOn<.5) return 1.; vec3 p=vSh.xyz; vec2 e=abs(p.xy*2.-1.); float edge=smoothstep(.86,1.,max(e.x,e.y)); if(edge>=1.||p.z>=1.) return 1.; float z=p.z;
 vec2 t=vec2(uShTx*1.1); float s=texture(uShT,vec3(p.xy+t*vec2(-.6,-1.),z))+texture(uShT,vec3(p.xy+t*vec2(1.,-.6),z))+texture(uShT,vec3(p.xy+t*vec2(-1.,.6),z))+texture(uShT,vec3(p.xy+t*vec2(.6,1.),z)); return mix(s*.25,1.,edge); }`,
};

const VERT = /* glsl */`
${GLSL.uniforms}
attribute vec4 aux; varying vec3 vP,vN,vC,vO; varying vec4 vA; varying vec4 vSh; uniform mat4 uShM; uniform vec4 uTint; uniform float uPop;
#ifdef BILL
attribute vec4 inst;
#endif
VERT_PRE
void main(){
 vec3 p=position; vec3 n=normal; vA=aux; vC=color; vO=position;
 #ifdef USE_INSTANCING
 mat4 m=modelMatrix*instanceMatrix;
 #ifdef USE_INSTANCING_COLOR
 TINT_RULE
 #endif
 #else
 mat4 m=modelMatrix;
 #endif
 VERT_MID
 vec4 w=m*vec4(p,1.);
 #ifdef SWAY
 { float ph=w.x*.13+w.z*.17+aux.y*6.28; float g=texture2D(uNoise,w.xz*.006-uWind.xy*uTime*.022).r; float a=aux.x*(uWind.z*(.35+1.5*g)); w.xz+=uWind.xy*a*(.6+.25*sin(uTime*2.1+ph)); w.y+=a*.18*sin(uTime*2.7+ph*1.3); w.xz+=vec2(sin(uTime*3.3+ph*2.),cos(uTime*2.9+ph))*aux.x*.05; }
 #endif
 vec3 s2=vec3(dot(m[0].xyz,m[0].xyz),dot(m[1].xyz,m[1].xyz),dot(m[2].xyz,m[2].xyz)); vN=mat3(m)*(n/max(s2,vec3(1e-8)));
 VERT_POST
 vP=w.xyz; vSh=uShM*vec4(w.xyz+normalize(vN+1e-5)*.05,1.); gl_Position=projectionMatrix*viewMatrix*w;
}`;

const FRAG = /* glsl */`
${GLSL.uniforms}
${GLSL.sky}
${GLSL.tone}
${GLSL.shadow}
varying vec3 vP,vN,vC,vO; varying vec4 vA; uniform vec4 uTint; uniform float uGloss,uRim,uAlpha,uFlash;
FRAG_PRE
vec3 tri(vec3 p,vec3 n,float s){ vec3 b=pow(abs(n),vec3(4.)); b/=(b.x+b.y+b.z); return texture2D(uNoise,p.zy*s).rgb*b.x+texture2D(uNoise,p.xz*s).rgb*b.y+texture2D(uNoise,p.xy*s).rgb*b.z; }
void main(){
 vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N; vec3 V=cameraPosition-vP; float dst=length(V); V/=dst; vec3 alb=vC*uTint.rgb; float gloss=vA.w*uGloss, glow=vA.z, ao=1., rimK=uRim, trans=0., sparkle=0.; vec3 emis=vec3(0.);
 FRAG_MID
 float sh=sunShadow(); float ndl=dot(N,uSun);
 float band=smoothstep(-.03,.11,ndl), lit=band*mix(.78,1.,smoothstep(.25,.75,ndl))*sh;
 vec3 amb=mix(uAmbG,uAmbS,N.y*.5+.5)*ao*(.82+.18*sh);
 vec3 c=alb*(amb+uSunC*lit);
 c+=alb*uSunC*vec3(.30,.12,.05)*smoothstep(-.16,0.,ndl)*(1.-smoothstep(0.,.18,ndl))*sh;      // warm terminator, the painted-edge look
 c+=alb*uSunC*trans*sh;
 vec3 H=normalize(uSun+V); float sp=pow(max(dot(N,H),0.),mix(10.,110.,clamp(gloss,0.,1.))); c+=uSunC*smoothstep(.32,.6,sp)*gloss*.55*sh*band;
 float f=pow(1.-max(dot(N,V),0.),3.2); float rim=smoothstep(.22,.62,f)*(.3+.7*smoothstep(-.3,.6,ndl))*(.35+.65*sh); c+=(uAmbS*.55+uSunC*.32)*rim*rimK*(alb*.6+.25);
 c+=uSunC*sparkle*lit;
 c+=emis+alb*glow*(1.6+uNight*2.2);
 c=mix(c,vec3(3.,2.6,2.2),uFlash);
 FRAG_POST
 vec3 fd=-V; float fa=1.-exp(-pow(dst*uFog,1.25)); fa*=exp(-max(vP.y-8.,0.)*.0042); vec3 fc=skyBase(normalize(vec3(fd.x,max(fd.y,.015),fd.z))); c=mix(c,fc,clamp(fa,0.,.985)*(1.-uSpace));
 float bl=clamp(glow*.75+dot(emis,vec3(.25))+uFlash*.6+sparkle*.6,0.,1.); c=tone(c)+dith(gl_FragCoord.xy)/255.;
 gl_FragColor=vec4(c,FINAL_A);
}`;

const KINDS = {
  plain: { mid: `vec3 nz=tri(vO,normalize(vN),.35); alb*=.9+.2*nz.r;` },
  shell: { mid: `vec3 nz=tri(vO,normalize(vN),.9); alb*=mix(vec3(1.),vec3(.82,.78,.86),smoothstep(.52,.75,nz.g)); alb*=.94+.12*nz.r; ao=.55+.45*smoothstep(-.6,.2,N.y);` },
  sand: { mid: `
   vec3 on=normalize(vN); vec3 nz=tri(vP,on,.55), n2=tri(vP,on,2.3); float strat=sin(vP.y*9.+nz.r*5.)*.5+.5; alb*=.86+.2*nz.r+.05*strat; alb=mix(alb,alb*vec3(.80,.70,.62),smoothstep(.56,.8,nz.g)*.6);
   N=normalize(N+(n2-.5)*.38); ao=mix(.7,1.,vA.y); if(vA.x>.5){ alb=vec3(.10,.055,.04); emis=vec3(1.,.50,.16)*uNight*(.9+.35*sin(uTime*5.+vP.x*3.+vP.y*7.)); } vec3 gr=tri(vP,on,5.); float k=step(.86,gr.b)*step(.6,n2.b); float tw=pow(max(0.,sin(dot(floor(vP*70.),vec3(12.9,78.2,37.7))+dot(V,vec3(31.,47.,19.)))),24.); sparkle=k*tw*2.2*exp(-dst*.09);` },
  rock: { mid: `
   vec3 on=normalize(vN); vec3 nz=tri(vP*vec3(1.,.55,1.),on,.075), n2=tri(vP,on,.33); float st=smoothstep(.44,.62,nz.r*.6+n2.g*.4); alb*=mix(vec3(.74,.77,.86),vec3(1.1,1.05,.98),st); alb*=.86+.28*n2.r; N=normalize(N+(n2-.5)*.45);
   float moss=smoothstep(.48,.62,on.y*.62+nz.r*.42)*vA.y; alb=mix(alb,uMoss*(.55+.4*n2.r),moss); ao=.72+.28*smoothstep(-.7,.3,on.y); gloss*=.4;`, pre: `uniform vec3 uMoss;` },
  leaf: { mid: `
   float bk=max(dot(-N,uSun),0.); trans=bk*.55+pow(max(dot(-V,uSun),0.),6.)*.5; vec3 nz=texture2D(uNoise,vP.xz*.25).rgb; alb*=.82+.36*nz.r; gloss*=.5;` },
  grass: { pre: `varying float vT;`, vpre: `varying float vT;`, vmid: `vT=aux.x;`, mid: `
   N=normalize(vec3(0.,1.,0.)+N*.35); float g=texture2D(uNoise,vP.xz*.006-uWind.xy*uTime*.022).r; float wave=smoothstep(.55,.78,g); vec3 base=alb*vec3(.34,.42,.34), tip=alb*mix(vec3(.80,.84,.70),vec3(1.25,1.28,.95),wave); alb=mix(base,tip,smoothstep(0.,1.,vT)); trans=.25*vT+pow(max(dot(-V,uSun),0.),4.)*.55*vT; gloss=0.; rimK=0.;` },
  crystal: { mid: `vec3 nz=tri(vO,normalize(vN),.6); alb*=.75+.5*nz.g; trans=.35+.4*pow(max(dot(-V,uSun),0.),3.); gloss=1.; glow+=.10+.3*pow(1.-max(dot(N,V),0.),2.);` },
  holo: { mid: `
   float fr=pow(1.-max(dot(N,V),0.),1.7); float ln=.5+.5*sin(vP.y*110.-uTime*5.); emis=uTint.rgb*(.42+fr*.9+ln*.10); alb=vec3(0.);`, blend: true, a: `clamp((fr*.75+.13+ln*.08)*uAlpha*(.85+.15*sin(uTime*4.)),0.,1.)`, post: `c=emis;` },
  bubble: { mid: `
   float fz=max(dot(N,V),0.), fr=pow(1.-fz,2.2); vec3 ir=.5+.5*cos(6.2832*(fz*1.3+uTime*.08+vO.y*1.5)+vec3(0.,2.1,4.2)); vec3 rf=reflect(-V,N); float hl=smoothstep(.93,.99,dot(rf,uSun))+smoothstep(.95,.99,dot(rf,normalize(vec3(-.5,.6,.4))))*.4; emis=mix(ir,vec3(.75,.95,1.),.45)*(.35+fr*1.1)*uTint.rgb*(.45+.55*(1.-uNight*.4))+hl*2.; alb=vec3(0.);`, blend: true, a: `clamp(fr*.85+.07+hl+uFlash*.5,0.,1.)`, post: `c=emis+uFlash;` },
  lamp: { mid: `emis=alb*1.8; alb*=.2;`, post: `` },
};

/** A material in the house style. kind: plain|shell|sand|rock|leaf|grass|crystal|holo|bubble|lamp */
export function toon(kind = 'plain', o = {}) {
  const k = KINDS[kind], fin = k.blend ? k.a : o.fade ? 'uAlpha' : 'bl';
  const uniforms = { ...U, uTint: { value: new THREE.Vector4(1, 1, 1, 1) }, uGloss: { value: o.gloss ?? 1 }, uRim: { value: o.rim ?? 1 }, uAlpha: { value: 1 }, uFlash: { value: 0 }, uPop: { value: 0 }, uMoss: { value: new THREE.Color(o.moss ?? 0x6f9a3a) }, ...(o.uniforms ?? {}) };
  if (o.tint !== undefined) { const c = new THREE.Color(o.tint); uniforms.uTint.value.set(c.r, c.g, c.b, 1); }
  const m = new THREE.ShaderMaterial({
    uniforms, vertexColors: true, side: o.double ? THREE.DoubleSide : THREE.FrontSide, defines: o.sway ? { SWAY: 1 } : {},
    vertexShader: VERT.replace('VERT_PRE', (k.vpre ?? '') + (o.vpre ?? '')).replace('VERT_MID', (k.vmid ?? '') + (o.vmid ?? '')).replace('VERT_POST', o.vpost ?? '').replace('TINT_RULE', o.tintRule ?? 'vC*=instanceColor;'),
    fragmentShader: FRAG.replace('FRAG_PRE', (k.pre ?? '') + (o.pre ?? '')).replace('FRAG_MID', k.mid + (o.mid ?? '')).replace('FRAG_POST', (k.post ?? '') + (o.post ?? '')).replace('FINAL_A', fin),
  });
  if (k.blend || o.fade) { m.transparent = true; m.depthWrite = !!k.blend || !!o.depthWrite; if (k.blend) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; } else { m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; } }
  m.kind = kind; return m;
}

// Unlit additive sprites / beams that also feed the bloom channel.
export function glowMat(o = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uCol: { value: new THREE.Color(o.color ?? 0xffffff) }, uAlpha: { value: o.alpha ?? 1 }, uMap: { value: o.map ?? null }, ...(o.uniforms ?? {}) }, transparent: true, depthWrite: false, depthTest: o.depthTest ?? true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: o.normal ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor, blendSrcAlpha: o.normal ? THREE.ZeroFactor : THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `${GLSL.uniforms} varying vec2 vUv; varying vec3 vP; ${o.vpre ?? ''} void main(){ vUv=uv; vec3 p=position; ${o.vert ?? ''}
      #ifdef USE_INSTANCING
      vec4 w=modelMatrix*instanceMatrix*vec4(p,1.);
      #else
      vec4 w=modelMatrix*vec4(p,1.);
      #endif
      vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${GLSL.uniforms} varying vec2 vUv; varying vec3 vP; uniform vec3 uCol; uniform float uAlpha; uniform sampler2D uMap; ${o.fpre ?? ''} void main(){ vec3 col=uCol; float a=1.; ${o.frag ?? 'float r=length(vUv*2.-1.); a=pow(max(0.,1.-r),2.);'} gl_FragColor=vec4(col,a*uAlpha); }`,
  });
}
