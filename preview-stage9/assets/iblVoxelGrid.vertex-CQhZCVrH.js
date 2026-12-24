import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as r}from"./bonesDeclaration-D5-69uyR.js";import{n,t as i}from"./bakedVertexAnimation-BmwoCbU4.js";import{t as a}from"./instancesDeclaration-DPV1rhO2.js";import{t as o}from"./morphTargetsVertexGlobalDeclaration-BNUpdTH1.js";import{t as s}from"./morphTargetsVertexDeclaration-BonLMl_a.js";import{t as c}from"./morphTargetsVertexGlobal-C4Opvk1k.js";import{t as l}from"./morphTargetsVertex-Bgo1c-cP.js";import{t as u}from"./instancesVertex-C5Ya7XO7.js";import{t as d}from"./bonesVertex-BYnyoWKk.js";var f=t({iblVoxelGridVertexShader:()=>g}),p=`iblVoxelGridVertexShader`,m=`attribute vec3 position;varying vec3 vNormalizedPosition;
#include<bonesDeclaration>
#include<bakedVertexAnimationDeclaration>
#include<instancesDeclaration>
#include<morphTargetsVertexGlobalDeclaration>
#include<morphTargetsVertexDeclaration>[0..maxSimultaneousMorphTargets]
uniform mat4 invWorldScale;uniform mat4 viewMatrix;void main(void) {vec3 positionUpdated=position;
#include<morphTargetsVertexGlobal>
#include<morphTargetsVertex>[0..maxSimultaneousMorphTargets]
#include<instancesVertex>
#include<bonesVertex>
#include<bakedVertexAnimation>
vec4 worldPos=finalWorld*vec4(positionUpdated,1.0);gl_Position=viewMatrix*invWorldScale*worldPos;vNormalizedPosition.xyz=gl_Position.xyz*0.5+0.5;
#ifdef IS_NDC_HALF_ZRANGE
gl_Position.z=gl_Position.z*0.5+0.5;
#endif
}`;e.ShadersStore[p]||(e.ShadersStore[p]=m);var h=[r,n,a,o,s,c,l,u,d,i];for(let t of h)e.IncludesShadersStore[t.name]||(e.IncludesShadersStore[t.name]=t.shader);var g={name:p,shader:m};export{f as t};