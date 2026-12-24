import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as n}from"./clipPlaneFragmentDeclaration-BnNx0cpp.js";import{t as r}from"./packingFunctions-9vjJnT4d.js";import{t as i}from"./clipPlaneFragment-O2v3zXGu.js";var a=t({depthPixelShaderWGSL:()=>l}),o=`depthPixelShader`,s=`#ifdef ALPHATEST
varying vUV: vec2f;var diffuseSamplerSampler: sampler;var diffuseSampler: texture_2d<f32>;uniform alphaCutOff: f32;uniform alphaTestFactor: f32;
#endif
#include<clipPlaneFragmentDeclaration>
varying vDepthMetric: f32;
#ifdef PACKED
#include<packingFunctions>
#endif
#ifdef STORE_CAMERASPACE_Z
varying vViewPos: vec4f;
#endif
#define CUSTOM_FRAGMENT_DEFINITIONS
@fragment
fn main(input: FragmentInputs)->FragmentOutputs {
#include<clipPlaneFragment>
#ifdef ALPHATEST
#ifdef ALPHAFROMRED
if (textureSample(diffuseSampler,diffuseSamplerSampler,input.vUV).r*uniforms.alphaTestFactor<uniforms.alphaCutOff) {discard;}
#else
if (textureSample(diffuseSampler,diffuseSamplerSampler,input.vUV).a*uniforms.alphaTestFactor<uniforms.alphaCutOff) {discard;}
#endif
#endif
#ifdef STORE_CAMERASPACE_Z
#ifdef PACKED
fragmentOutputs.color=pack(input.vViewPos.z);
#else
fragmentOutputs.color= vec4f(input.vViewPos.z,0.0,0.0,1.0);
#endif
#else
#ifdef NONLINEARDEPTH
#ifdef PACKED
fragmentOutputs.color=pack(input.position.z);
#else
fragmentOutputs.color= vec4f(input.position.z,0.0,0.0,0.0);
#endif
#else
#ifdef PACKED
fragmentOutputs.color=pack(input.vDepthMetric);
#else
fragmentOutputs.color= vec4f(input.vDepthMetric,0.0,0.0,1.0);
#endif
#endif
#endif
}`;e.ShadersStoreWGSL[o]||(e.ShadersStoreWGSL[o]=s);var c=[n,r,i];for(let t of c)e.IncludesShadersStoreWGSL[t.name]||(e.IncludesShadersStoreWGSL[t.name]=t.shader);var l={name:o,shader:s};export{a as t};