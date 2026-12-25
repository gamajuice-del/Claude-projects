// The sea: rolling swell, turquoise shallows, lacy foam that washes up the sand, painted sun glitter.
import * as THREE from 'three';
import { U, GLSL } from './common.js'; import { SPAN } from './terrain.js';
export class Water {
  constructor(p) {
    const R = 74, A = 132, pos = [], idx = []; for (let r = 0; r <= R; r++) { const rad = 14 + Math.pow(r / R, 2.6) * 1900; for (let a = 0; a <= A; a++) { const t = (a / A) * Math.PI * 2; pos.push(Math.cos(t) * rad, 0, Math.sin(t) * rad); } } for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) { const i = r * (A + 1) + a, j = i + A + 1; idx.push(i, i + 1, j, i + 1, j + 1, j); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.u = { ...U, uShal: { value: new THREE.Color() }, uDeepC: { value: new THREE.Color() }, uFoamC: { value: new THREE.Color(1, 1, 1) }, uLavaK: { value: 0 }, uAmp: { value: 1 }, uSurge: { value: new THREE.Vector4(0, 0, 0, 0) } };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `${GLSL.uniforms} uniform sampler2D uGround; uniform float uAmp; uniform vec4 uSurge; varying vec3 vP,vN; varying float vG,vL; varying vec4 vSh; uniform mat4 uShM;
       float gh(vec2 p){ vec2 q=p/${(SPAN * 2).toFixed(1)}+.5; return (q.x<0.||q.y<0.||q.x>1.||q.y>1.)?-14.:texture2D(uGround,q).r; }
       void main(){ vec3 p=position; float g=gh(p.xz); float dp=clamp(uSea-g,0.,14.); float m=smoothstep(.2,9.,dp)*uAmp; vec2 q=p.xz; float t=uTime; vec3 n=vec3(0.);
        #define W(dx,dz,L,A,S) { vec2 d=vec2(dx,dz); float k=6.2832/L; float f=k*dot(d,q)-S*t; p.y+=A*m*sin(f); n.xz-=d*k*A*m*cos(f); }
        W(.6,.8,46.,.42,.85) W(-.35,.94,27.,.26,1.2) W(.94,.33,17.,.13,1.7) W(.1,1.,9.5,.06,2.4)
        float sw=.17*sin(t*.62+q.x*.045)+.09*sin(t*1.05-q.x*.08+1.7); p.y+=uSea+sw*(1.-smoothstep(1.,5.,dp));
        // surge = a travelling breaker (the tide attack): x=distance, y=height, z=width
        float sd=(q.y-uSurge.x)/max(uSurge.z,.1); float hump=uSurge.y*exp(-sd*sd)*(1.-smoothstep(30.,70.,abs(q.x))); p.y+=hump; n.z+=hump*sd*2./max(uSurge.z,.1);
        vG=g; vL=length(position.xz); vec4 w=modelMatrix*vec4(p,1.); vP=w.xyz; vN=vec3(n.x,1.,n.z); vSh=uShM*w; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${GLSL.uniforms}${GLSL.sky}${GLSL.tone}${GLSL.shadow} varying vec3 vP,vN; varying float vG,vL; uniform vec3 uShal,uDeepC,uFoamC; uniform samplerCube uSkyC; uniform float uLavaK; uniform vec4 uSurge;
       void main(){ vec3 V=cameraPosition-vP; float dst=length(V); V/=dst; float dp=vP.y-vG; float t=uTime; float dt=exp(-dst*.012);
        vec2 a=texture2D(uNoise,vP.xz*.021+vec2(t*.008,t*.005)).rg-.5, b=texture2D(uNoise,vP.xz*.083-vec2(t*.013,-t*.009)).rg-.5, c2=texture2D(uNoise,vP.xz*.31+vec2(-t*.02,t*.03)).rg-.5; vec3 N=normalize(vN+vec3(a.x*.9+b.x*.75*dt+c2.x*.5*dt*dt,0.,a.y*.9+b.y*.75*dt+c2.y*.5*dt*dt)*.42); float sh=sunShadow();
        float k=1.-exp(-max(dp,0.)*.36); vec3 body=mix(uShal,uDeepC,smoothstep(.0,.95,k)); body*=.82+.36*smoothstep(.35,.7,a.x+.5); vec3 c=body*(uAmbS*.95+uSunC*(.55+.30*max(dot(N,uSun),0.))*(.4+.6*sh));
        float ca=texture2D(uNoise,vP.xz*.11+N.xz*.25+t*.012).g*texture2D(uNoise,vP.xz*.13-t*.010).g; c+=uShal*uSunC*smoothstep(.20,.34,ca)*exp(-max(dp,0.)*.8)*.30*sh;
        c+=uShal*uSunC*pow(max(dot(-V,uSun)*.5+.5,0.),3.)*max(N.z*-1.,0.)*.25;
        vec3 R=reflect(-V,N); R.y=abs(R.y)+.02; vec3 sk=textureCube(uSkyC,R).rgb; sk=sk*sk*4.; float fr=.03+.75*pow(1.-max(dot(N,V),0.),4.5); c=mix(c,sk,clamp(fr,0.,.8));
        vec3 H=normalize(uSun+V); float g=pow(max(dot(N,H),0.),260.); float gl=smoothstep(.25,.6,g*(.6+1.2*texture2D(uNoise,vP.xz*.7+t*.05).b)); c+=uSunC*gl*3.*sh;
        float bl=texture2D(uNoise,vP.xz*.16+vec2(t*.012,t*.02)).g, b2=texture2D(uNoise,vP.xz*.47-t*.01).g; float lace=smoothstep(.32,.60,bl*.6+b2*.5);
        float s1=1.-smoothstep(.0,.30,dp), wv=sin(dp*5.2-t*1.35+a.x*7.)*.5+.5, s2=smoothstep(.80,.97,wv)*(1.-smoothstep(.35,2.3,dp)); float crest=smoothstep(.34,.60,vP.y-uSea-.05)*smoothstep(3.,8.,dp)*.75; float sg=clamp(uSurge.y*.35,0.,1.)*exp(-pow((vP.z-uSurge.x-uSurge.z*.55)/max(uSurge.z*.55,.1),2.)); float foam=clamp(s1*1.15+s2*.85+crest+sg*1.6,0.,1.); foam=smoothstep(.30,.62,foam*(.55+lace*.85)); foam*=smoothstep(-.02,.03,dp);
        c=mix(c,uFoamC*(uAmbS*1.05+uSunC*.7*(.35+.65*sh)),foam*.92); c+=uShal*uLavaK*(.35+.9*smoothstep(.45,.7,bl));
        vec3 fd=-V; float fa=1.-exp(-pow(dst*uFog,1.25)); c=mix(c,skyBase(normalize(vec3(fd.x,.012,fd.z))),clamp(fa*1.05,0.,1.)*(1.-uSpace)); float al=mix(.0,1.,smoothstep(-.02,.10,dp))*mix(.42,.97,smoothstep(.05,2.6,dp)); al=max(al,foam*smoothstep(-.02,.05,dp)); al*=1.-smoothstep(1500.,1880.,vL);
        gl_FragColor=vec4(tone(c)+dith(gl_FragCoord.xy)/255.,al); }` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.set(p);
  }
  set(p) { this.u.uShal.value.set(p.water.shallow); this.u.uDeepC.value.set(p.water.deep); this.u.uFoamC.value.set(p.water.foam ?? 0xffffff); this.u.uLavaK.value = p.water.glow ?? 0; this.u.uAmp.value = p.water.amp ?? 1; }
}
