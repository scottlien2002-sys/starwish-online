import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as n}from"./gaussianPointSplattingScan-B5Ft4U9p.js";var r=t({gpsScanAddComputeShaderWGSL:()=>s}),i=`gpsScanAddComputeShader`,a=`#include<gaussianPointSplattingScan>
@group(0) @binding(0) var<storage,read_write> cdf : array<u32>;@group(0) @binding(1) var<storage,read> blockSums : array<u32>;@compute @workgroup_size(256,1,1)
fn main(@builtin(global_invocation_id) gid : vec3u) {let i=gid.y*65535u*256u+gid.x;if (i>=arrayLength(&cdf)) {return;}
cdf[i]=gpsSaturatingAdd(cdf[i],blockSums[i/512u]);}
`;e.ShadersStoreWGSL[i]||(e.ShadersStoreWGSL[i]=a);var o=[n];for(let t of o)e.IncludesShadersStoreWGSL[t.name]||(e.IncludesShadersStoreWGSL[t.name]=t.shader);var s={name:i,shader:a};export{r as t};