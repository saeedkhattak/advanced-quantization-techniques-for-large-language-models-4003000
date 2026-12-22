// Renderer, light, sky, snow, fur, particles and the final image. No model or picture files: everything is made by code.
import * as THREE from 'three';
export { THREE };
export const V2 = THREE.Vector2, V3 = THREE.Vector3, Q4 = THREE.Quaternion, Color = THREE.Color;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
export const damp = (a, b, k, dt) => mix(b, a, Math.exp(-k * dt)), rr = (a, b) => a + Math.random() * (b - a);
export const LOW = matchMedia('(pointer:coarse)').matches && !/[?&]hq/.test(location.search);
export const canvas = document.getElementById('c');
export const R = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
R.autoClear = false; R.info.autoReset = true; R.toneMapping = THREE.NoToneMapping; R.outputColorSpace = THREE.LinearSRGBColorSpace; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap;
export const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 1, .1, 900);
scene.fog = new THREE.Fog(0, 1, 2);

/* ------------------------------------------------------------ shared noise + atmosphere */
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const noiseT = (() => { const N = 256, d = new Uint8Array(N * N * 4); for (let i = 0; i < d.length; i++) d[i] = rnd() * 256; const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })();
export const MOON = new V3(-.30, .33, -1).normalize();
export const U = { uT: { value: 0 }, uN: { value: noiseT }, uM: { value: MOON }, uHeart: { value: 1 }, uWarm: { value: new Color(1, .33, .07) }, uDawn: { value: 0 }, uFlash: { value: 0 }, uTrail: { value: null }, uFireP: { value: new V3(0, 1, 0) }, uFireI: { value: 0 }, uHeartP: { value: new V3(0, 6, -9) } };
export const NOISE = `uniform sampler2D uN;uniform float uT,uDawn;uniform vec3 uM;
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture2D(uN,(i+f+.5)/256.).r;}
vec3 ns3(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture2D(uN,(i+f+.5)/256.).rgb-.5;}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.;a*=.5;}return s;}
vec3 haze(vec3 d){float m=max(dot(d,uM),0.);vec3 z=mix(vec3(.0045,.011,.028),vec3(.05,.10,.19),uDawn),h=mix(vec3(.016,.036,.072),vec3(.50,.27,.20),uDawn);
 return mix(h,z,smoothstep(-.02,.55,d.y))+mix(vec3(.085,.15,.25),vec3(.9,.45,.2),uDawn)*pow(m,14.)*.7+vec3(.018,.036,.064)*pow(m,3.);}
`;
Object.assign(THREE.ShaderChunk, {
  fog_pars_vertex: `varying vec3 vWP;`,
  fog_vertex: `vWP=cameraPosition+transpose(mat3(viewMatrix))*mvPosition.xyz;`,
  fog_pars_fragment: `varying vec3 vWP;\n#ifndef NOISED\n#define NOISED\n${NOISE}\n#endif
vec3 airF(vec3 c,vec3 wp){vec3 v=wp-cameraPosition;float d=length(v);vec3 r=v/d;float k=.115;float hy=abs(r.y)<1e-3?1.:(1.-exp(-k*r.y*d))/(k*r.y*d);float od=.0030*d+.0085*exp(-k*max(cameraPosition.y,0.))*d*hy;float f=exp(-max(od-.05,0.));return c*f+haze(r)*(1.-f);}`,
  fog_fragment: `{vec3 k=gl_FragColor.rgb;if(!(dot(k,k)>=0.&&dot(k,k)<1e6))k=vec3(0.);gl_FragColor.rgb=airF(min(k,vec3(70.)),vWP);}`
});

/* ------------------------------------------------------------ surfaces */
const PAL = [['#16161a', .82, 0], ['#b9ab92', .52, 0], ['#15110f', .28, 0], ['#040303', 1, 0], ['#8b929c', .30, 1], ['#24170f', .66, 0], ['#b77a2e', .28, 1], ['#2b2522', .9, 0], ['#aab2bc', .18, 1]].map(([c, r, m]) => [new Color(c), r, m]);
const raw = Uint8Array.from(atob(MODELS.data), c => c.charCodeAt(0)).buffer; MODELS.data = null;
export function geo(name) {
  const p = MODELS.parts[name], N = p.n; let o = p.o; const pad = n => (n + 3) & ~3; const u = new Uint16Array(raw, o, N * 3); o += pad(N * 6); const na = new Int8Array(raw, o, N * 4), nb = new Uint8Array(raw, o, N * 4); o += N * 4; const mf = new Uint8Array(raw, o, N * 2); o += pad(N * 2);
  const si = new Uint8Array(raw, o, N * 4); o += N * 4; const sw = new Uint8Array(raw, o, N * 4); o += N * 4; const ix = new Uint32Array(raw, o, p.t * 3);
  const P = new Float32Array(N * 3), C = new Float32Array(N * 3), S = new Float32Array(N * 4), nn = new Int8Array(N * 4);
  for (let i = 0; i < N; i++) { for (let k = 0; k < 3; k++) { P[i * 3 + k] = p.lo[k] + u[i * 3 + k] / 65535 * (p.hi[k] - p.lo[k]); nn[i * 4 + k] = na[i * 4 + k]; } const [c, r, m] = PAL[mf[i * 2]]; c.toArray(C, i * 3); S.set([r, m, mf[i * 2 + 1] / 255, nb[i * 4 + 3] / 255], i * 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('aS', new THREE.BufferAttribute(S, 4)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(new THREE.BufferAttribute(ix, 1)); return g;
}
/* one physically based material for everything solid; the shader adds pores, scratches, cracks, frost and hidden light */
export function surface({ scale = 1, bump = 1, snow = 0, fur = 0, wet = 0, heat = 0, side = THREE.FrontSide, len = .5 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side, envMapIntensity: 1 }); const uh = { value: 0 }, ud = { value: 0 }; m.userData.dis = ud;
  m.userData.hit = uh; m.defines = { ...m.defines, ...(fur ? { FUR: fur } : {}) }; if (fur) { m.alphaToCoverage = true; }
  m.customProgramCacheKey = () => 's' + [scale, bump, snow, fur, heat, len].join();
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, { uHit: uh, uDis: ud });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aS;varying vec4 vS;varying vec3 vB,vBN;varying float vF;uniform float uT;`)
      .replace('#include <begin_vertex>', `vec3 transformed=position;vS=aS;vB=position;vBN=normal;vF=0.;
#ifdef FUR
 vF=(float(gl_InstanceID)+1.)/float(FUR);float wv=sin(uT*1.7+position.y*1.3+position.x)*.5+sin(uT*2.9+position.z*2.)*.3;transformed+=(normalize(normal+vec3(.10*wv,-.62*vF-.12,-.22*vF+.06*wv)))*vF*aS.z*${len.toFixed(3)};
#endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#define NOISED\n${NOISE}varying vec4 vS;varying vec3 vB,vBN;varying float vF;uniform float uHit,uHeart,uDis;uniform vec3 uWarm,uHeartP;float gAO,gH;
vec3 tri(vec3 p,vec3 n){n=abs(n);n/=n.x+n.y+n.z;return ns3(p.yz)*n.x+ns3(p.zx+31.)*n.y+ns3(p.xy+57.)*n.z;}
float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
 float dz=0.;if(uDis>0.){dz=(fbm(vWP.xy*.9+vWP.z*.6)*.6+ns(vWP.xy*7.+vWP.z*5.)*.25+vWP.y*.055)-uDis*1.55+.0;if(dz<0.)discard;}
 vec3 bp=vB*${(scale).toFixed(3)};vec3 t1=tri(bp*2.,vBN),t2=tri(bp*7.,vBN),t3=tri(bp*23.,vBN);gH=t1.x*.5+t2.y*.35+t3.z*.25;gAO=vS.w;
#ifdef FUR
 vec3 q=vB*vec3(36.,36.,36.)*${(scale).toFixed(2)};q+=tri(vB*1.7,vBN)*3.;vec3 id=floor(q);float hs=h3(id),dd=length(fract(q)-.5);float cl=ns(vB.xy*3.+vB.z*2.);float ln=mix(.45,1.,hs)*(.55+.6*cl);float al=smoothstep(.0,.16,ln-vF)*smoothstep(.62-.42*vF,.46-.42*vF,dd-.06);if(vS.z<.03||al<.12)discard;diffuseColor.a=al;
 diffuseColor.rgb=mix(vec3(.0035,.0032,.004),mix(vec3(.030,.027,.028),vec3(.085,.070,.060),hs*hs),vF*vF);gAO=mix(.12,1.,vF)*(.35+.65*vS.w);
#else
 float gr=clamp(.5+gH*1.4,0.,1.);diffuseColor.rgb*=mix(.40,1.35,gr)*mix(.25,1.,vS.w*vS.w);
#endif`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=clamp(vS.x+gH*.55*(1.-.35*vS.y),.09,1.);
#ifdef FUR
 roughnessFactor=.62;
#endif`)
      .replace('#include <metalnessmap_fragment>', fur ? 'float metalnessFactor=0.;' : 'float metalnessFactor=vS.y;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
 vec3 wN=normalize(transpose(mat3(viewMatrix))*normal);
#ifdef FUR
 normal=normalize(normal+mat3(viewMatrix)*((vec3(h3(id+1.),h3(id+2.),h3(id+3.))-.5)*1.1+tri(vB*2.6,vBN)*1.5));
#else
 float cu=mix(1.,.34,vS.y);normal=normalize(normal+mat3(viewMatrix)*((t1*.55+t2*.60+t3*.42)*${bump.toFixed(2)}*cu));
#endif
 float sn=${snow.toFixed(2)}*smoothstep(.42,.80,wN.y+gH*.55)*smoothstep(.35,.8,vS.w);
#ifdef FUR
 sn*=smoothstep(.45,.95,vF)*.24;
#endif
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.70,.82),sn);roughnessFactor=mix(roughnessFactor,.7,sn);metalnessFactor*=1.-sn;`)
      .replace('#include <aomap_fragment>', `float ao=gAO;reflectedLight.indirectDiffuse*=ao;reflectedLight.indirectSpecular*=ao*ao;reflectedLight.directSpecular*=mix(.3,1.,ao);reflectedLight.directDiffuse*=mix(.45,1.,ao);`)
      .replace('#include <opaque_fragment>', `vec3 Vw=normalize(cameraPosition-vWP);float bk=pow(max(dot(-Vw,uM),0.),2.);
#ifdef FUR
 outgoingLight+=vec3(.42,.60,.95)*pow(1.-clamp(dot(wN,Vw),0.,1.),2.5)*(.05+.55*bk)*vF*vF*(.3+.7*vS.w)*(.4+.6*smoothstep(-.3,.6,dot(wN,uM)+.3));
#endif
 {vec3 hv=uHeartP-vWP;float hd=dot(hv,hv);outgoingLight+=diffuseColor.rgb*uWarm*uHeart*${heat.toFixed(2)}*max(dot(normal,mat3(viewMatrix)*normalize(hv))*.7+.3,0.)*16./(hd*hd*.9+.55);}
 if(uDis>0.)outgoingLight+=uWarm*(smoothstep(.10,.0,dz)*9.+smoothstep(.4,.0,dz)*.5);
 outgoingLight+=uWarm*uHit*(.55*pow(1.-clamp(dot(wN,Vw),0.,1.),2.5)+.015+max(gH,0.)*.35);
#include <opaque_fragment>`);
  };
  return m;
}
export const std = (color, rough, metal, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });

/* ------------------------------------------------------------ light */
export const moon = new THREE.DirectionalLight(new Color(.62, .78, 1.0), 5.2); moon.castShadow = true; moon.shadow.mapSize.setScalar(LOW ? 1024 : 2048); Object.assign(moon.shadow.camera, { left: -15, right: 15, top: 16, bottom: -9, near: 5, far: 90 }); moon.shadow.bias = -.0006; moon.shadow.normalBias = .035; moon.shadow.radius = 2.2; scene.add(moon, moon.target);
export const fill = new THREE.DirectionalLight(new Color(.34, .50, .82), .62); fill.position.set(6, 7, 12); scene.add(fill);
export const fire = new THREE.PointLight(new Color(1, .42, .12), 0, 26, 1.7); scene.add(fire);
export const heartL = new THREE.PointLight(new Color(1, .30, .06), 0, 22, 1.8); scene.add(heartL);

/* ------------------------------------------------------------ sky: a huge low moon behind torn cloud */
const skyF = NOISE + `varying vec3 d;uniform float uEnv,uFlash;void main(){vec3 r=normalize(d);vec3 c=haze(r);float m=dot(r,uM);
 vec3 a=normalize(cross(uM,vec3(0.,1.,0.))),b=cross(a,uM);vec2 q=vec2(dot(r,a),dot(r,b));float R=.150,l=length(q)/R;
 vec2 p=r.xz/(r.y+.16);float w=fbm(p*.9+3.);float cl=fbm(p*vec2(1.5,2.6)+w*1.7+vec2(uT*.012,uT*.004));cl=smoothstep(.40,.86,cl+.10*w);
 if(uEnv<.5){float st=texture2D(uN,(floor(p*190.)+.5)/256.).g;vec2 sf=fract(p*190.)-.5;c+=vec3(.75,.88,1.)*step(.988,st)*smoothstep(.30,.0,length(sf))*(st-.985)*70.*smoothstep(.02,.35,r.y)*(1.-cl)*(1.-uDawn)*smoothstep(1.05,1.5,l);
  if(m>0.&&l<1.02){float z=sqrt(max(1.-l*l,0.));vec2 s=q/R/(1.+z*.35)*2.6;float mare=smoothstep(.36,.66,fbm(s*.95+11.)),cr=fbm(s*5.+2.),rays=fbm(vec2(atan(s.y+1.3,s.x-.4)*7.,3.));float al=mix(1.,.42,mare)*(.70+.55*cr)*(.88+.22*rays);c=mix(c,mix(vec3(1.05,1.16,1.30),vec3(3.2,1.9,1.0),uDawn)*al*(.45+.75*pow(z,.45)),smoothstep(1.006,.992,l)*(1.-.35*cl));}}
 else c+=vec3(1.6,2.1,2.9)*4.5*smoothstep(1.3,.9,l)*step(0.,m);
 c+=mix(vec3(.24,.37,.56),vec3(1.2,.6,.3),uDawn)*(exp(-max(l-1.,0.)*3.6)*.22+exp(-max(l-1.,0.)*1.1)*.10);
 float edge=pow(max(m,0.),7.);vec3 cc=mix(vec3(.012,.022,.045),vec3(.26,.38,.55),edge*(.25+.9*(1.-cl)));cc=mix(cc,vec3(.9,.42,.25)*(.2+edge),uDawn*.8);c=mix(c,cc,cl*.78*smoothstep(.0,.14,r.y));
 c+=uFlash*vec3(.3,.4,.6);if(r.y<0.&&uEnv>.5)c=mix(vec3(.055,.085,.135),vec3(.3,.22,.2),uDawn)*1.2;gl_FragColor=vec4(c,1.);}`;
export const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...U, uEnv: { value: 0 } }, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}', fragmentShader: skyF });
export const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
const pm = new THREE.PMREMGenerator(R); let envRT; export function bakeEnv() { const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { ...U, uEnv: { value: 1 } }, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: skyF }); s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 24), m)); envRT?.dispose(); envRT = pm.fromScene(s, .02, .1, 100); scene.environment = envRT.texture; } bakeEnv();

/* ------------------------------------------------------------ land */
const gh = (() => { const d = noiseT.image.data; return (x, y) => { const X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y, s = t => t * t * (3 - 2 * t), a = (i, j) => d[(((Y + j) & 255) * 256 + ((X + i) & 255)) * 4] / 255; return mix(mix(a(0, 0), a(1, 0), s(u)), mix(a(0, 1), a(1, 1), s(u)), s(v)); }; })();
export const ground = (x, z) => { const r = Math.hypot(x, z + 5), k = ss(9, 34, r); return (gh(x * .11 + 5, z * .11) - .5) * mix(.35, 3.6, k) + (gh(x * .32, z * .32 + 9) - .5) * mix(.16, .9, k) + k * 1.1; };
const TR = 1024, TS = 44, tc = document.createElement('canvas'); tc.width = tc.height = TR; const tx = tc.getContext('2d'); tx.fillStyle = '#000'; tx.fillRect(0, 0, TR, TR); const tt = new THREE.CanvasTexture(tc); tt.colorSpace = THREE.NoColorSpace; tt.flipY = false; U.uTrail.value = tt;
export const clearTrail = () => { tx.globalCompositeOperation = 'source-over'; tx.fillStyle = '#000'; tx.fillRect(0, 0, TR, TR); tt.needsUpdate = true; };
export function press(x, z, r, d = 1, sx = 1) { const u = (x / TS + .5) * TR, v = ((z + 5) / TS + .5) * TR, q = r / TS * TR; tx.globalCompositeOperation = 'lighten'; tx.save(); tx.translate(u, v); tx.scale(sx, 1); const g = tx.createRadialGradient(0, 0, q * .15, 0, 0, q); const c = Math.round(255 * d); g.addColorStop(0, `rgb(${c},0,0)`); g.addColorStop(.62, `rgb(${c * .8 | 0},0,0)`); g.addColorStop(1, 'rgb(0,0,0)'); tx.fillStyle = g; tx.beginPath(); tx.arc(0, 0, q, 0, 7); tx.fill(); tx.restore(); tt.needsUpdate = true; }
{ const N = LOW ? 150 : 240, g = new THREE.PlaneGeometry(2, 2, N, N); g.rotateX(-Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = t => Math.sign(t) * (Math.abs(t) * 24 + Math.abs(t) ** 3.2 * 130); const x = f(p.getX(i)), z = f(p.getZ(i)) - 5; p.setXYZ(i, x, ground(x, z), z); } g.computeVertexNormals();
  const m = std('#c9d6ea', .72, 0); m.onBeforeCompile = s => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform sampler2D uTrail;varying vec3 vB;`).replace('#include <begin_vertex>', `vec3 transformed=position;vB=position;vec2 tu=vec2(position.x,position.z+5.)/${TS}.+.5;if(tu.x>0.&&tu.x<1.&&tu.y>0.&&tu.y<1.)transformed.y-=texture2D(uTrail,tu).r*.20;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#define NOISED\n${NOISE}varying vec3 vB;uniform sampler2D uTrail;float gT;`)
      .replace('#include <normal_fragment_maps>', `vec2 g=vB.xz;vec3 wn=normalize(transpose(mat3(viewMatrix))*normal);float dist=length(cameraPosition-vWP);
 vec2 e=vec2(.10,0.);float w0=fbm(g*vec2(.8,2.1)+ns(g*.5)*2.);vec2 rp=vec2(fbm((g+e.xy)*vec2(.8,2.1)+ns((g+e.xy)*.5)*2.)-w0,fbm((g+e.yx)*vec2(.8,2.1)+ns((g+e.yx)*.5)*2.)-w0)/.10*.11;
 vec2 tu=vec2(g.x,g.y+5.)/${TS}.+.5;float px=1.5/${TR}.;float t0=texture2D(uTrail,tu).r;vec2 td=vec2(texture2D(uTrail,tu+vec2(px,0.)).r-texture2D(uTrail,tu-vec2(px,0.)).r,texture2D(uTrail,tu+vec2(0.,px)).r-texture2D(uTrail,tu-vec2(0.,px)).r);gT=t0;
 vec3 gr=ns3(g*46.)*.30*exp(-dist*.10)+ns3(g*11.)*.16*exp(-dist*.03);wn=normalize(wn+vec3(-rp.x,0.,-rp.y)*exp(-dist*.02)+vec3(td.x,0.,td.y)*1.9+gr+vec3(ns3(g*9.).xz,0.).xzy*t0*.6);normal=normalize(mat3(viewMatrix)*wn);
 diffuseColor.rgb*=mix(1.,.62,t0)*(.90+.2*w0);`)
      .replace('#include <opaque_fragment>', `{vec3 V=normalize(cameraPosition-vWP);vec2 c=floor(vB.xz*70.);vec3 r=texture2D(uN,(c+.5)/256.).rgb;vec3 sn=normalize(vec3(r.x-.5,.55,r.y-.5));float sp=pow(max(dot(sn,normalize(V+uM)),0.),190.)*step(.55,r.z);outgoingLight+=vec3(.8,.92,1.)*sp*5.*exp(-dist*.13)*step(.02,reflectedLight.directDiffuse.b);
 float gz=pow(max(dot(reflect(-V,wn),uM),0.),9.);outgoingLight+=vec3(.20,.30,.44)*gz*.35*step(.02,reflectedLight.directDiffuse.b);outgoingLight+=reflectedLight.directDiffuse*vec3(.02,.06,.12);}
#include <opaque_fragment>`); };
  const land = new THREE.Mesh(g, m); land.receiveShadow = true; land.frustumCulled = false; scene.add(land); }
/* mountains */
{ const N = 260, M = 40, g = new THREE.PlaneGeometry(1, 1, N, M), p = g.attributes.position; const ridge = (x, y) => { let a = .5, s = 0, w = 1; for (let i = 0; i < 6; i++) { let n = 1 - Math.abs(gh(x, y) * 2 - 1); n *= n * w; w = clamp(n * 1.8); s += n * a; x = x * 2.03 + 3.1; y = y * 2.03 + 1.7; a *= .5; } return s; };
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) + .5, v = p.getY(i) + .5, a = mix(-1.75, 1.75, u) - .28, r = mix(150, 420, v); const x = Math.sin(a) * r, z = -Math.cos(a) * r, gap = 1 - .72 * Math.exp(-(((a + .30) / .34) ** 2)); p.setXYZ(i, x, -4 + ridge(x * .014 + 40, z * .014 + 9) * mix(6, 128, Math.sin(Math.min(v * 1.25, 1) * 1.57)) * gap, z); } g.computeVertexNormals();
  const m = std('#ffffff', .9, 0, { side: THREE.DoubleSide }); m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#define NOISED\n${NOISE}`).replace('#include <normal_fragment_maps>', `vec3 wn=transpose(mat3(viewMatrix))*normal;vec3 dn=ns3(vWP.xz*.35)+ns3(vWP.xy*.9)*.6;wn=normalize(wn+dn*.75);normal=mat3(viewMatrix)*wn;float sw=smoothstep(.46,.66,wn.y+dn.x*.35);diffuseColor.rgb=mix(vec3(.018,.022,.032),vec3(.50,.60,.76),sw);`); }; const o = new THREE.Mesh(g, m); o.frustumCulled = false; scene.add(o); }
/* pine forest */
{ const parts = [], L = 13; for (let k = 0; k < L; k++) { const y = .10 + k / L * .9, r = .235 * (1 - k / L) ** .85 + .012, n = 11, c = []; for (let i = 0; i < n; i++) { const a = i / n * 6.283 + k * 1.7, w = 6.283 / n * .62, rl = r * (.72 + .5 * rnd()), dr = .055 + .05 * rnd(); c.push([0, y + .05, 0], [Math.cos(a - w) * rl * .55, y - dr * .30, Math.sin(a - w) * rl * .55], [Math.cos(a) * rl, y - dr, Math.sin(a) * rl], [0, y + .05, 0], [Math.cos(a) * rl, y - dr, Math.sin(a) * rl], [Math.cos(a + w) * rl * .55, y - dr * .30, Math.sin(a + w) * rl * .55]); } parts.push(...c); }
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283, b = (i + 1) / 5 * 6.283, r = .014; parts.push([Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(b) * r, 0, Math.sin(b) * r], [0, .9, 0]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(parts.flat(), 3)); g.computeVertexNormals(); const m = std('#0c1512', .95, 0, { side: THREE.DoubleSide }); m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <begin_vertex>', 'vec3 transformed=position;vB=position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#define NOISED\n${NOISE}varying vec3 vB;`).replace('#include <normal_fragment_maps>', `vec3 wn=transpose(mat3(viewMatrix))*normal;float rad=length(vB.xz);float sw=smoothstep(.35,.62,abs(wn.y)*.8+ns(vWP.xz*3.+vWP.y*2.)*.45-.22);diffuseColor.rgb=mix(diffuseColor.rgb*(.35+rad*4.),vec3(.30,.38,.50),sw*.6);`); };
  const n = LOW ? 420 : 760, I = new THREE.InstancedMesh(g, m, n), M = new THREE.Matrix4(), q = new Q4(), up = new V3(0, 1, 0); for (let i = 0; i < n; i++) { const a = mix(-2.5, 2.5, rnd()) , r = 40 + rnd() ** 1.3 * 80, x = Math.sin(a) * r, z = -5 - Math.cos(a) * r, open = Math.abs(a + .28) < .20 && r < 75, h = (open ? 3.5 : 9) + rnd() * (open ? 4 : 11); q.setFromAxisAngle(up, rnd() * 6.3); M.compose(new V3(x, ground(x, z) - .3, z), q, new V3(h * (.8 + rnd() * .35), h, h * (.8 + rnd() * .35))); I.setMatrixAt(i, M); } I.frustumCulled = false; scene.add(I); }

/* ------------------------------------------------------------ falling snow, drifting powder, smoke, sparks */
const bb = (n, attrs) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n; for (const [k, s] of Object.entries(attrs)) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * s), s); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); } return g; };
{ const n = LOW ? 1500 : 3600, g = bb(n, { s: 4 }); for (let i = 0; i < n * 4; i++) g.attributes.s.array[i] = rnd(); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, uV: { value: new V3() } }, vertexShader: `attribute vec4 s;uniform float uT;varying vec2 v;varying float a;void main(){v=position.xy;vec3 B=vec3(26.,15.,26.);float f=.8+s.w*1.1;vec3 w=vec3(s.x*B.x+uT*(1.5+s.w)+sin(uT*.9+s.y*40.)*.4,s.y*B.y-uT*f,s.z*B.z+uT*.7+cos(uT*.7+s.x*40.)*.4);vec3 c=cameraPosition+vec3(0.,1.,0.)-transpose(mat3(viewMatrix))*vec3(0.,0.,9.);w=mod(w-c+B*.5,B)+c-B*.5;vec4 p=viewMatrix*vec4(w,1.);float d=-p.z;float sz=.010+.012*s.w;float near=smoothstep(3.2,1.,d);sz*=1.+near*2.2;p.xy+=position.xy*sz*vec2(1.,1.25);a=smoothstep(.35,1.2,d)*smoothstep(15.,7.,d)*mix(.75,.16,near);gl_Position=projectionMatrix*p;}`, fragmentShader: `varying vec2 v;varying float a;void main(){float k=smoothstep(1.,.2,length(v))*a;if(k<.01)discard;gl_FragColor=vec4(vec3(.52,.66,.88)*.75,k);}` }); const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 8; scene.add(o); }
export const drifts = [-46, -31, -20, -13.5, -4.5, 1.5].map((z, i) => { const w = 170 - i * 24, h = 11 - i * 1.55, m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, z: { value: i } }, vertexShader: `varying vec2 v;varying vec3 w;void main(){v=uv;vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`, fragmentShader: NOISE + `varying vec2 v;varying vec3 w;uniform vec3 uFireP,uWarm;uniform float z,uFireI;void main(){vec2 q=vec2(w.x*.10-uT*(.22+z*.05)+z*17.,w.y*.42);float n=fbm(q+fbm(q*2.+uT*.05)*.8);float a=smoothstep(.36,.90,n+.06)*pow(1.-v.y,1.6)*smoothstep(0.,.12,v.x)*smoothstep(1.,.88,v.x)*smoothstep(0.,.10,v.y);vec3 d=normalize(w-cameraPosition);float fl=uFireI/(1.+dot(uFireP-w,uFireP-w)*.6);a*=smoothstep(4.,10.,length(w-cameraPosition));gl_FragColor=vec4(haze(d)*1.35+vec3(.012,.022,.04)+uWarm*fl*.10,a*(.60-z*.075));}` })); m.position.set(0, h / 2 - .6, z); m.renderOrder = 2 + i; m.frustumCulled = false; scene.add(m); return m; });
/* soft puffs: snow bursts, breath, smoke */
const PN = LOW ? 130 : 320, pg = bb(PN, { a: 4, b: 4, c: 4 }), puffs = Array.from({ length: PN }, () => ({ l: 0, m: 1, p: new V3(), v: new V3(), s: 1, g: 1, r: 0, w: 0, c: [1, 1, 1], o: 1, y: 0, k: 1 })); let pi = 0;
const puffM = new THREE.Mesh(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U }, vertexShader: `attribute vec4 a,b,c;varying vec2 v;varying vec4 k;varying vec4 cc;varying vec3 w;void main(){v=position.xy;k=b;cc=c;float r=b.x,x=cos(r),y=sin(r);vec4 p=viewMatrix*vec4(a.xyz,1.);vec2 q=mat2(x,y,-y,x)*position.xy*a.w;p.xy+=q;w=a.xyz+transpose(mat3(viewMatrix))*vec3(q,0.);gl_Position=projectionMatrix*p;}`,
  fragmentShader: NOISE + `varying vec2 v;varying vec4 k;varying vec4 cc;varying vec3 w;uniform vec3 uFireP,uWarm,uHeartP;uniform float uFireI,uHeart;void main(){float r=length(v);float n=fbm(v*1.6+k.z*37.+k.y*.6);float a=smoothstep(1.,.25,r+(n-.45)*1.25)*cc.a;a*=smoothstep(k.y*1.15-.35,k.y*1.15+.2,n+.42);a*=smoothstep(1.6,6.5,length(cameraPosition-w));if(a<.004)discard;vec3 V=normalize(cameraPosition-w);float bk=pow(max(dot(-V,uM),0.),4.);vec3 L=vec3(.045,.075,.13)+vec3(.22,.32,.48)*(.25+bk*1.2)*(.4+.9*n)+uWarm*uFireI*.55/(1.+dot(uFireP-w,uFireP-w)*.7)+uWarm*uHeart*.7/(1.+dot(uHeartP-w,uHeartP-w)*.8);gl_FragColor=vec4(cc.rgb*L*(k.w<.5?1.:0.)+cc.rgb*(k.w<.5?0.:1.),a);}` })); puffM.frustumCulled = false; puffM.renderOrder = 9; scene.add(puffM);
export function puff(p, v, { s = .5, g = 1.5, m = 1.4, o = .6, c = [1, 1, 1], y = 0, k = 1.6, glow = 0 } = {}) { const q = puffs[pi = (pi + 1) % PN]; q.p.copy(p); q.v.copy(v); q.l = q.m = m * rr(.8, 1.2); q.s = s * rr(.75, 1.3); q.g = g; q.o = o; q.c = c; q.y = y; q.k = k; q.r = rr(0, 6); q.w = rr(-.5, .5); q.id = Math.random(); q.glow = glow; }
/* streaks: sparks, embers, thrown snow */
const SN = LOW ? 260 : 700, sg = bb(SN, { a: 4, b: 3, c: 4 }), sparks = Array.from({ length: SN }, () => ({ l: 0, m: 1, p: new V3(), v: new V3(), s: .01, c: [1, 1, 1], y: -9, k: .4, w: 0 })); let si = 0;
const sparkM = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: `attribute vec4 a,c;attribute vec3 b;varying vec2 v;varying vec4 cc;void main(){v=position.xy;cc=c;vec4 p=viewMatrix*vec4(a.xyz,1.);vec3 d=mat3(viewMatrix)*b;vec2 t=d.xy;float L=length(t)*(1.-.72*c.a);float ns0=smoothstep(.7,2.8,-p.z);t=L>1e-4?normalize(t):vec2(0.,1.);vec2 n=vec2(-t.y,t.x);p.xy+=(n*position.x*a.w+t*position.y*(a.w+L*.5))*ns0;gl_Position=projectionMatrix*p;}`, fragmentShader: `varying vec2 v;varying vec4 cc;void main(){float k=smoothstep(1.,.0,abs(v.x))*smoothstep(1.,.3,abs(v.y));gl_FragColor=vec4(cc.rgb*k,cc.a*k);}` })); sparkM.frustumCulled = false; sparkM.renderOrder = 10; scene.add(sparkM);
export function spark(p, v, { s = .012, m = .8, c = [5, 1.9, .4], y = -9, k = .6, w = 0, a = 0 } = {}) { const q = sparks[si = (si + 1) % SN]; q.p.copy(p); q.v.copy(v); q.l = q.m = m * rr(.6, 1.3); q.s = s * rr(.6, 1.4); q.c = c; q.y = y; q.k = k; q.w = w; q.a = a; }
export function stepFx(dt) {
  const { a, b, c } = pg.attributes; puffs.forEach((q, i) => { if (q.l > 0) { q.l -= dt; q.v.multiplyScalar(Math.exp(-q.k * dt)); q.v.y += q.y * dt; q.p.addScaledVector(q.v, dt); q.p.x += dt * .5; q.r += q.w * dt; } const t = 1 - clamp(q.l / q.m), o = q.l > 0 ? q.o * ss(0, .08, t) * (1 - t * t) : 0; a.array.set([q.p.x, q.p.y, q.p.z, o ? q.s * (1 + q.g * (1 - (1 - t) ** 2)) : 0], i * 4); b.array.set([q.r, t, q.id || 0, q.glow || 0], i * 4); c.array.set([...q.c, o], i * 4); }); a.needsUpdate = b.needsUpdate = c.needsUpdate = true;
  const A = sg.attributes; sparks.forEach((q, i) => { if (q.l > 0) { q.l -= dt; q.v.multiplyScalar(Math.exp(-q.k * dt)); q.v.y += q.y * dt; if (q.w) { q.v.x += Math.sin(q.p.y * 3 + i) * q.w * dt; q.v.z += Math.cos(q.p.x * 3 + i) * q.w * dt; } q.p.addScaledVector(q.v, dt); const h = ground(q.p.x, q.p.z); if (q.p.y < h) { q.p.y = h; q.v.multiplyScalar(.2); } } const t = clamp(q.l / q.m), e = q.l > 0 ? Math.min(1, t * 2.5) : 0; A.a.array.set([q.p.x, q.p.y, q.p.z, q.l > 0 ? q.s : 0], i * 4); A.b.array.set([q.v.x * .02, q.v.y * .02, q.v.z * .02], i * 3); A.c.array.set([q.c[0] * e, q.c[1] * e * (q.a ? 1 : t), q.c[2] * e * (q.a ? 1 : t * t), q.a * e], i * 4); }); A.a.needsUpdate = A.b.needsUpdate = A.c.needsUpdate = true;
}
export const thin = k => puffs.forEach(q => q.o *= k);
export const clearFx = () => { puffs.forEach(q => q.l = 0); sparks.forEach(q => q.l = 0); };

/* ------------------------------------------------------------ the final image */
const HF = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
const rt = new THREE.WebGLRenderTarget(4, 4, { ...HF, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }), down = [], up = [], ray = new THREE.WebGLRenderTarget(4, 4, { ...HF, depthBuffer: false }), dof = new THREE.WebGLRenderTarget(4, 4, { ...HF, depthBuffer: false });
for (let i = 0; i < 6; i++) { down.push(new THREE.WebGLRenderTarget(4, 4, { ...HF, depthBuffer: false })); up.push(new THREE.WebGLRenderTarget(4, 4, { ...HF, depthBuffer: false })); }
const qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), qm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); qm.frustumCulled = false; qs.add(qm);
const pass = (f, u) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: u, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 v;' + f }), blit = (m, t) => { qm.material = m; R.setRenderTarget(t); R.render(qs, qc); };
const pD = pass(`uniform sampler2D t;uniform vec2 p;uniform float f;void main(){vec3 c=vec3(0.);float w=0.;for(int i=0;i<13;i++){vec2 o=i<4?vec2(i%2,i/2)*2.-1.:vec2((i-4)%3,(i-4)/3)*2.-2.;float k=i<4?.125:(i==8?.125:.055);vec3 s=min(texture2D(t,v+o*p).rgb,vec3(60.));if(f>.5)k/=1.+max(s.r,max(s.g,s.b));c+=s*k;w+=k;}gl_FragColor=vec4(c/w,1.);}`, { t: { value: null }, p: { value: new V2() }, f: { value: 0 } });
const pU = pass(`uniform sampler2D t,b;uniform vec2 p;uniform float k;void main(){vec3 c=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)c+=texture2D(t,v+vec2(x,y)*p).rgb*(x==0?2.:1.)*(y==0?2.:1.)/16.;gl_FragColor=vec4(texture2D(b,v).rgb+c*k,1.);}`, { t: { value: null }, b: { value: null }, p: { value: new V2() }, k: { value: 1 } });
const pR = pass(`uniform sampler2D t,z,uN;uniform vec2 s;uniform float k,asp;void main(){vec2 d=(s-v)/36.;vec2 p=v+d*texture2D(uN,gl_FragCoord.xy/256.).r;vec3 c=vec3(0.);float w=1.;for(int i=0;i<36;i++){float sk=step(.99999,texture2D(z,p).r);vec2 q=(p-s)*vec2(asp,1.);c+=min(texture2D(t,p).rgb,vec3(1.2))*sk*w*exp(-dot(q,q)*9.);w*=.965;p+=d;}gl_FragColor=vec4(c/36.*k,1.);}`, { t: { value: null }, z: { value: rt.depthTexture }, uN: { value: noiseT }, s: { value: new V2() }, k: { value: 1 }, asp: { value: 1 } });
const LZ = `uniform sampler2D z;uniform vec2 nf;float lz(vec2 u){float d=texture2D(z,u).r*2.-1.;return 2.*nf.x*nf.y/(nf.y+nf.x-d*(nf.y-nf.x));}uniform vec2 fo;float coc(float d){return clamp((abs(d-fo.x)-fo.x*.10-.4)/d,0.,1.)*fo.y;}`;
const pF = pass(LZ + `uniform sampler2D t,uN;uniform vec2 px;void main(){float c0=coc(lz(v)),a=texture2D(uN,gl_FragCoord.xy/256.).r*6.283;vec4 s=vec4(texture2D(t,v).rgb,1.);for(int i=1;i<28;i++){float r=sqrt(float(i)/28.)*16.,g=float(i)*2.39996+a;vec2 o=vec2(cos(g),sin(g))*r;float cc=coc(lz(v+o*px))*16.;float w=smoothstep(r-1.5,r+.5,max(cc,min(c0*16.,cc+4.)));s+=vec4(min(texture2D(t,v+o*px).rgb,vec3(9.))*w,w);}gl_FragColor=vec4(s.rgb/s.a,1.);}`, { t: { value: rt.texture }, z: { value: rt.depthTexture }, uN: { value: noiseT }, nf: { value: new V2(.1, 900) }, fo: { value: new V2(8, 0) }, px: { value: new V2() } });
export const F = { tS: { value: null }, tB: { value: null }, tR: { value: ray.texture }, uN: { value: noiseT }, uT: U.uT, px: { value: new V2() }, ca: { value: .00022 }, ex: { value: 1.5 }, fade: { value: 0 }, flash: { value: 0 }, bars: { value: 0 }, sat: { value: 1 }, hurt: { value: 0 }, focus: pF.uniforms.fo };
const pX = pass(`uniform sampler2D tS,tB,tR,uN;uniform float uT,ca,ex,fade,flash,sat,hurt;uniform vec2 px;
vec3 agx(vec3 c){c=mat3(.842479062,.0423282422,.0423756549,.0784335999,.878468636,.0784336,.0792237451,.0791661274,.879142973)*max(c,1e-6);c=clamp((log2(c)+11.6)/16.,0.,1.);vec3 x2=c*c,x4=x2*x2;c=15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+.4298*x2+.1191*c-.00232;
 float l=dot(c,vec3(.2126,.7152,.0722));c=pow(max(c,0.),vec3(1.32));c=l*0.+mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.36*sat);c=mat3(1.19687900512,-.0528968517,-.0529716355,-.0980208811,1.15190312991,-.0980434501,-.0990297441,-.0989611768,1.15107367264)*c;return clamp(c,0.,1.);}
void main(){vec2 q=v-.5;float r2=dot(q,q);vec2 o=q*r2*ca*24.;vec3 c=vec3(texture2D(tS,v+o).r,texture2D(tS,v).g,texture2D(tS,v-o).b);vec3 n=(texture2D(tS,v+vec2(px.x,0.)).rgb+texture2D(tS,v-vec2(px.x,0.)).rgb+texture2D(tS,v+vec2(0.,px.y)).rgb+texture2D(tS,v-vec2(0.,px.y)).rgb)*.25;c=max(c+clamp(c-n,-.25,.25)*.35,0.);
 c+=texture2D(tB,v).rgb*.075+texture2D(tR,v).rgb*vec3(.62,.80,1.05)*.55;c*=ex*(1.-1.05*r2);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(1.2,.25,.15),hurt*smoothstep(.05,.5,r2));c+=flash*vec3(1.,.72,.46)*(.05+1.0*exp(-r2*14.));c=agx(c);c=mix(c,c*c*(3.-2.*c),.38);
 float g=texture2D(uN,gl_FragCoord.xy/256.+fract(uT*vec2(13.7,7.3))).r-.5;c+=g*.030*(1.-c);gl_FragColor=vec4(c*(1.-fade),1.);}`, F);
/* where the bits are lost: 32, 16, 8, 4, 2, 1. A wave of the new look spreads from the hit */
const fin = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
export const Bits = { t: { value: fin.texture }, uN: { value: noiseT }, res: { value: new V2() }, dpr: { value: 1 }, A: { value: 0 }, B: { value: 0 }, wc: { value: new V2(.5, .5) }, wr: { value: 9 }, up: { value: 0 }, ab: { value: 0 } };
const pQ = pass(`uniform sampler2D t,uN;uniform vec2 res,wc;uniform float dpr,wr,up,ab;uniform int A,B;
float bay(vec2 p){ivec2 i=ivec2(mod(p,8.));int x=i.x^i.y,r=0;for(int k=0;k<3;k++){r|=((x>>k)&1)<<(5-2*k);r|=((i.y>>k)&1)<<(4-2*k);}return (float(r)+.5)/64.;}
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}vec3 px(vec2 f){return texture2D(t,f/res).rgb;}
vec3 cell(vec2 q,float b){vec2 o=vec2(b*.25);return .25*(px(q+o)+px(q-o)+px(q+vec2(o.x,-o.y))+px(q+vec2(-o.x,o.y)));}
const vec3 P16[16]=vec3[16](vec3(.02,.03,.07),vec3(.05,.09,.19),vec3(.10,.18,.33),vec3(.20,.33,.52),vec3(.42,.57,.75),vec3(.72,.82,.92),vec3(.97,.97,.95),vec3(.13,.06,.05),vec3(.34,.14,.07),vec3(.68,.28,.08),vec3(.95,.50,.14),vec3(1.,.78,.36),vec3(1.,.95,.75),vec3(.30,.03,.06),vec3(.62,.10,.10),vec3(.21,.20,.24));
const vec3 P4[4]=vec3[4](vec3(.03,.05,.12),vec3(.22,.40,.64),vec3(.95,.47,.13),vec3(.99,.94,.80));
vec3 look(int lv,vec2 f){if(lv==0){vec2 d=(f/res-.5);d*=dot(d,d)*ab*.10;return vec3(texture2D(t,f/res+d).r,texture2D(t,f/res).g,texture2D(t,f/res-d).b);}
 float b=floor((lv==1?2.:lv==2?4.:lv==3?6.:lv==4?5.:3.)*dpr+.5);vec2 g=floor(f/b),q=(g+.5)*b;float th=bay(g)-.5;vec3 c=cell(q,b);
 if(lv==1)return floor(c*vec3(11.,14.,11.)+.5+th*.9)/vec3(11.,14.,11.);
 if(lv==2){c=mix(vec3(lum(c)),c,1.3)*1.05;return clamp(floor(c*vec3(7.,7.,3.)+.5+th)/vec3(7.,7.,3.),0.,1.);}
 float s=b;float gx=lum(px(q+vec2(s,0.)))-lum(px(q-vec2(s,0.))),gy=lum(px(q+vec2(0.,s)))-lum(px(q-vec2(0.,s))),ed=min(length(vec2(gx,gy)),.7);
 if(lv==3){c=mix(vec3(lum(c)),c,1.2);c=c*1.08+th*.13;vec3 o=P16[0];float m=9.;for(int i=0;i<16;i++){vec3 e=(c-P16[i])*vec3(1.,1.2,.9);float d=dot(e,e);if(d<m){m=d;o=P16[i];}}return o;}
 float l=lum(c),w=c.r-c.b;if(lv==4){float k=l+th*.16-max(ed-.12,0.)*.5;if(w+th*.18>.14)return l+th*.2>.66?P4[3]:l+th*.12>.24?P4[2]:P4[0];return k<.27?P4[0]:k<.66?P4[1]:P4[3];}
 l=smoothstep(.24,.74,l+max(w,0.)*.45);l=l<.42?l*.45+max(ed-.07,0.)*2.6:l-max(ed-.10,0.)*.9;return l>bay(g)*.80+.12?vec3(.96,.94,.88):vec3(.03,.035,.05);}
void main(){vec2 f=v*res,asp=vec2(res.x/res.y,1.),cb=floor(f/(18.*dpr));float jit=texture2D(uN,(cb+.5)/256.).r;int lv=B;vec3 edge=vec3(0.);
 if(wr<8.){float e=length((v-wc)*asp)+(jit-.5)*.16-wr;lv=e<0.?B:A;float k=exp(-abs(e)*(e>0.?26.:12.));if(k>.08){f+=(vec2(jit,texture2D(uN,(cb.yx+7.5)/256.).r)-.5)*k*70.*dpr;f=clamp(f,vec2(1.),res-1.);}edge=(up>.5?vec3(1.3,.80,.34):vec3(1.2,.24,.08))*pow(k,2.2)*step(.35,jit+k*.3);if(lv==5)edge=vec3(step(.62,lum(edge)*k));}
 float ek=clamp(lum(edge),0.,1.);gl_FragColor=vec4(mix(look(lv,f),lv==5?vec3(1.):up>.5?vec3(1.,.86,.55):vec3(1.,.42,.12),ek),1.);}`, Bits);
export let W = 4, H = 4; export function resize(w = innerWidth, h = innerHeight, dpr, k = 1) { dpr ??= Math.min(devicePixelRatio, LOW ? 1.35 : 1.6); R.setPixelRatio(dpr); R.setSize(w, h, false); W = w; H = h; Bits.res.value.set(Math.floor(w * dpr), Math.floor(h * dpr)); Bits.dpr.value = dpr; const x = Math.round(w * dpr * k), y = Math.round(h * dpr * k); fin.setSize(x, y); rt.setSize(x, y); dof.setSize(x, y); for (let i = 0; i < 6; i++) { down[i].setSize(Math.max(x >> i + 1, 2), Math.max(y >> i + 1, 2)); up[i].setSize(Math.max(x >> i + 1, 2), Math.max(y >> i + 1, 2)); } ray.setSize(x >> 2, y >> 2); F.px.value.set(1 / x, 1 / y); pF.uniforms.px.value.set(y / 1080 / x, y / 1080 / y); cam.aspect = w / h; cam.updateProjectionMatrix(); }
const sp = new V3();
export function render() {
  moon.target.updateMatrixWorld(); sky.position.copy(cam.position); R.setRenderTarget(rt); R.clear(); R.render(scene, cam); let src = rt.texture;
  if (F.focus.value.y > .01) { pF.uniforms.nf.value.set(cam.near, cam.far); blit(pF, dof); src = dof.texture; }
  let t = src; for (let i = 0; i < 6; i++) { pD.uniforms.t.value = t; pD.uniforms.f.value = i ? 0 : 1; const w = i ? down[i - 1] : rt; pD.uniforms.p.value.set(.5 / (w.width / 2), .5 / (w.height / 2)); blit(pD, down[i]); t = down[i].texture; }
  let u = down[5]; for (let i = 4; i >= 0; i--) { pU.uniforms.t.value = u.texture; pU.uniforms.b.value = down[i].texture; pU.uniforms.p.value.set(1 / u.width, 1 / u.height); pU.uniforms.k.value = .95; blit(pU, up[i]); u = up[i]; }
  sp.copy(MOON).multiplyScalar(100).add(cam.position).project(cam); pR.uniforms.s.value.set(sp.x * .5 + .5, sp.y * .5 + .5); pR.uniforms.t.value = down[1].texture; pR.uniforms.asp.value = W / H; pR.uniforms.k.value = sp.z < 1 ? 1.5 : 0; blit(pR, ray); F.tS.value = src; F.tB.value = u.texture; if (Bits.B.value || Bits.wr.value < 8 || Bits.ab.value > .02) { blit(pX, fin); blit(pQ, null); } else blit(pX, null);
}
