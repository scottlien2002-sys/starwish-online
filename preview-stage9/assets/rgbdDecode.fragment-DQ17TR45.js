import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as n}from"./helperFunctions-Dzx6TcDU.js";var r=t({rgbdDecodePixelShaderWGSL:()=>s}),i=`rgbdDecodePixelShader`,a=`varying vUV: vec2f;var textureSamplerSampler: sampler;var textureSampler: texture_2d<f32>;
#include<helperFunctions>
#define CUSTOM_FRAGMENT_DEFINITIONS
@fragment
fn main(input: FragmentInputs)->FragmentOutputs {fragmentOutputs.color=vec4f(fromRGBD(textureSample(textureSampler,textureSamplerSampler,input.vUV)),1.0);}`;e.ShadersStoreWGSL[i]||(e.ShadersStoreWGSL[i]=a);var o=[n];for(let t of o)e.IncludesShadersStoreWGSL[t.name]||(e.IncludesShadersStoreWGSL[t.name]=t.shader);var s={name:i,shader:a};export{r as t};