import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as r}from"./helperFunctions-Dzx6TcDU.js";import{n,t as i}from"./hdrFilteringFunctions-BOQAhaUn.js";import{t as a}from"./pbrBRDFFunctions-CVBcoWPZ.js";var o=t({hdrIrradianceFilteringPixelShaderWGSL:()=>u}),s=`hdrIrradianceFilteringPixelShader`,c=`#include<helperFunctions>
#include<importanceSampling>
#include<pbrBRDFFunctions>
#include<hdrFilteringFunctions>
var inputTextureSampler: sampler;var inputTexture: texture_cube<f32>;
#ifdef IBL_CDF_FILTERING
var icdfTextureSampler: sampler;var icdfTexture: texture_2d<f32>;
#endif
uniform vFilteringInfo: vec2f;uniform hdrScale: f32;varying direction: vec3f;@fragment
fn main(input: FragmentInputs)->FragmentOutputs {var color: vec3f=irradiance(inputTexture,inputTextureSampler,input.direction,uniforms.vFilteringInfo,0.0,vec3f(1.0),input.direction
#ifdef IBL_CDF_FILTERING
,icdfTexture,icdfTextureSampler
#endif
);fragmentOutputs.color= vec4f(color*uniforms.hdrScale,1.0);}`;e.ShadersStoreWGSL[s]||(e.ShadersStoreWGSL[s]=c);var l=[r,n,a,i];for(let t of l)e.IncludesShadersStoreWGSL[t.name]||(e.IncludesShadersStoreWGSL[t.name]=t.shader);var u={name:s,shader:c};export{o as t};