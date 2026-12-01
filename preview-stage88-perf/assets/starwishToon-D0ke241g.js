import"./core-4Y1uEECU.js";import{n as e}from"./typeStore-Cu_sj2zM.js";import{G as t}from"./tools-BPX1hbTz.js";import{n}from"./material.detailMapConfiguration-B4qBCuYz.js";import{i as r}from"./pbrMaterial.pure-BXq4Wqwm.js";var i;(function(e){e[e.GLSL=0]=`GLSL`,e[e.WGSL=1]=`WGSL`})(i||={});var a={t1:.55,t2:1,soft:.1,amount:.8,lo:.5,mid:.8,hi:1.08,shadowTint:[.42,.4,.72],shadowLift:.1,saturation:1.1,warm:.015,contrast:1.04,specular:.35,pbrScale:1},o={village:{...a,saturation:1.06},starsprout:{...a,saturation:1.06,warm:.01,shadowTint:[.38,.42,.74],amount:.58},junkyard:{...a,saturation:1.12,warm:.012,contrast:1.06,shadowTint:[.46,.38,.7],shadowLift:.12,lo:.54,specular:.45}},s=`
#ifdef SWTOON
float swToonBand(float x){
  float w=swToonA.z;
  float b1=smoothstep(swToonA.x-w,swToonA.x+w,x);
  float b2=smoothstep(swToonA.y-w,swToonA.y+w,x);
  float banded=mix(mix(swToonB.x,swToonB.y,b1),swToonB.z,b2);
  // 超過亮階的部分保留一點原始層次（避免陽光面整片平塗）
  banded+=max(x-swToonA.y-w,0.0)*0.35;
  return mix(x,banded,swToonA.w);
}
vec3 swToonRemap(vec3 db){
  float l=dot(db,vec3(0.2126,0.7152,0.0722));
  float lt=swToonBand(l);
  vec3 c=db*(lt/max(l,1e-4));
  float shade=1.0-smoothstep(0.0,swToonA.x+swToonA.z,lt);
  return c+swToonC.rgb*(swToonC.a*shade);
}
#endif
`,c=`
#ifdef SWTOON
{
  vec3 sc=baseColor.rgb;
  float sl=dot(sc,vec3(0.2126,0.7152,0.0722));
  sc=mix(vec3(sl),sc,swToonD.x);
  sc+=vec3(swToonD.y,swToonD.y*0.35,-swToonD.y);
  sc=(sc-0.5)*swToonD.z+0.5;
  baseColor.rgb=clamp(sc,0.0,1.0);
}
#endif
`,l=`#ifdef SWTOON
{
  vec3 sc=surfaceAlbedo.rgb;
  float sl=dot(sc,vec3(0.2126,0.7152,0.0722));
  sc=mix(vec3(sl),sc,swToonD.x);
  sc+=vec3(swToonD.y,swToonD.y*0.35,-swToonD.y)*0.6;
  sc=(sc-0.5)*swToonD.z+0.5;
  surfaceAlbedo.rgb=clamp(sc,0.0,1.0);
}
diffuseBase=swToonRemap(diffuseBase*swToonB.w)/swToonB.w;
#ifdef SPECULARTERM
specularBase*=swToonD.w;
#endif
#endif
vec3 finalDiffuse=`,u=`#ifdef SWTOON
diffuseBase=swToonRemap(diffuseBase);
#ifdef SPECULARTERM
specularBase*=swToonD.w;
#endif
#endif
vec3 finalDiffuse=`,d=class extends n{profile;_on=!0;setOn(e){this._on=e,this._enable(e)}isPbr;constructor(e,t=a){super(e,`StarwishToon`,300,{SWTOON:!1}),this.profile=t,this.isPbr=e instanceof r,this._enable(!0)}getClassName(){return`StarwishToonPlugin`}isCompatible(e){return e===i.GLSL}prepareDefines(e,t,n){e.SWTOON=this._on&&g(n)}getUniforms(){return{ubo:[{name:`swToonA`,size:4,type:`vec4`},{name:`swToonB`,size:4,type:`vec4`},{name:`swToonC`,size:4,type:`vec4`},{name:`swToonD`,size:4,type:`vec4`}],fragment:`#ifdef SWTOON
uniform vec4 swToonA;
uniform vec4 swToonB;
uniform vec4 swToonC;
uniform vec4 swToonD;
#endif`}}bindForSubMesh(e,t,n,r){let i=this.profile;e.updateFloat4(`swToonA`,i.t1,i.t2,i.soft,i.amount),e.updateFloat4(`swToonB`,i.lo,i.mid,i.hi,this.isPbr?i.pbrScale:1),e.updateFloat4(`swToonC`,i.shadowTint[0],i.shadowTint[1],i.shadowTint[2],i.shadowLift),e.updateFloat4(`swToonD`,i.saturation,i.warm,i.contrast,i.specular)}getCustomCode(e,t){return e!==`fragment`||t!==void 0&&t!==i.GLSL?null:this.isPbr?{CUSTOM_FRAGMENT_DEFINITIONS:s,"!vec3 finalDiffuse=":l}:{CUSTOM_FRAGMENT_DEFINITIONS:s,CUSTOM_FRAGMENT_UPDATE_DIFFUSE:c,"!vec3 finalDiffuse=":u}}};e(`BABYLON.StarwishToonPlugin`,d);var f=new Set([`env`,`terrain`,`road`,`building`,`landmark`,`prop`,`vegetation`]);function p(e,t){if(!e)return;let n=e.metadata;n&&typeof n==`object`?n.swArt=t:e.metadata={swArt:t}}function m(e){let t=e.metadata;return!t||typeof t!=`object`?null:t.swArt??t.gltf?.extras?.swArt??null}function h(e){let t=e??null;for(let e=0;t&&e<32;e++){let e=m(t);if(e)return e;t=t.parent??null}return null}function g(e){let t=h(e);return t!==null&&f.has(t)}var _=/(player|novice|avatar|npc|monster|slime|boss|pet_|vfx|glow|spark|beam|trail|aura)/i;function v(e){if(e instanceof t){if(e.disableLighting)return!1}else if(e instanceof r){if(e._unlit)return!1}else return!1;return!e.needAlphaBlending()&&e.getBindedMeshes().some(e=>g(e))}function y(e){try{let e=new URLSearchParams(location.search).get(`toon`);if(e===`0`)return!1;if(e===`1`)return!0}catch{}return e}function b(e){let t={...e,shadowTint:[...e.shadowTint]};try{let e=new URLSearchParams(location.search).get(`toonp`);if(!e)return t;for(let n of e.split(`,`)){let[e,r]=n.split(`:`),i=Number(r);e&&e in t&&e!==`shadowTint`&&Number.isFinite(i)&&(t[e]=i)}}catch{}return t}function x(e,n){let i=[],a={...n},o=e=>e.pluginManager?.getPlugin(`StarwishToon`)?!0:v(e)?(i.push(new d(e,a)),!0):!1,s=()=>i.map(e=>e._material),c=()=>s().filter(e=>e.getBindedMeshes().some(e=>g(e))),l=()=>{for(let t of e.materials)o(t)};l();let u=new Map,p=e.onNewMaterialAddedObservable.add(e=>u.set(e,600)),m=!1,y=e.onNewMeshAddedObservable.add(()=>m=!0),b=0,x=e.onBeforeRenderObservable.add(()=>{if(m&&++b%30==0&&(m=!1,l()),u.size)for(let[t,n]of u)!e.materials.includes(t)||o(t)||n<=1?u.delete(t):u.set(t,n-1)}),S=e=>{let t=[],n=e;for(;n&&t.length<4;)t.push(n.name),n=n.parent;return t.reverse().join(`/`)};return{count:()=>c().length,names:()=>c().map(e=>`${e.name} @ ${S(e.getBindedMeshes()[0])}`),audit:()=>{let n={},i=[],a=[],o=0;for(let s of e.meshes){let e=s.material;if(!e||!(e instanceof t||e instanceof r)||e instanceof t&&e.disableLighting)continue;let c=s,l=h(c);n[l??`null`]=(n[l??`null`]??0)+1,l===null&&i.length<40&&i.push(S(c)),l!==null&&f.has(l)&&(o++,_.test(S(c))&&a.length<40&&a.push(S(c)))}return{toonMeshes:o,byClass:n,untagged:i,suspicious:a}},refresh:l,setOn:e=>{for(let t of i)t.setOn(e)},setProfile:e=>{Object.assign(a,e)},dispose:()=>{e.onNewMaterialAddedObservable.remove(p),e.onNewMeshAddedObservable.remove(y),e.onBeforeRenderObservable.remove(x);for(let e of i)e.setOn(!1)}}}export{b as a,y as i,x as n,p as r,o as t};