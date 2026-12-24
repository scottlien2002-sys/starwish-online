import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as n}from"./kernelBlurVaryingDeclaration-EMjfjP-g.js";var r=`kernelBlurVertex`,i=`sampleCoord{X}=sampleCenter+delta*KERNEL_OFFSET{X};`;e.IncludesShadersStore[r]||(e.IncludesShadersStore[r]=i);var a={name:r,shader:i},o=t({kernelBlurVertexShader:()=>u}),s=`kernelBlurVertexShader`,c=`attribute vec2 position;uniform vec2 delta;varying vec2 sampleCenter;
#include<kernelBlurVaryingDeclaration>[0..varyingCount]
const vec2 madd=vec2(0.5,0.5);
#define CUSTOM_VERTEX_DEFINITIONS
void main(void) {
#define CUSTOM_VERTEX_MAIN_BEGIN
sampleCenter=(position*madd+madd);
#include<kernelBlurVertex>[0..varyingCount]
gl_Position=vec4(position,0.0,1.0);
#define CUSTOM_VERTEX_MAIN_END
}`;e.ShadersStore[s]||(e.ShadersStore[s]=c);var l=[n,a];for(let t of l)e.IncludesShadersStore[t.name]||(e.IncludesShadersStore[t.name]=t.shader);var u={name:s,shader:c};export{o as t};