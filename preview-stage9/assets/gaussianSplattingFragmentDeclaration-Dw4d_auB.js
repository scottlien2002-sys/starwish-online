import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import"./logDepthFragment-DZS6btZq.js";import"./fogFragment-xbqPLRn6.js";var n=t({gaussianSplattingFragmentDeclaration:()=>a}),r=`gaussianSplattingFragmentDeclaration`,i=`vec4 gaussianColor(vec4 inColor)
{float A=-dot(vPosition,vPosition);if (A<-4.0) discard;float B=min(1.0,exp(A)*inColor.a);
#include<logDepthFragment>
vec3 color=inColor.rgb;
#ifdef FOG
#include<fogFragment>
#endif
return vec4(color,B);}
`;e.IncludesShadersStore[r]||(e.IncludesShadersStore[r]=i);var a={name:r,shader:i};export{n,a as t};