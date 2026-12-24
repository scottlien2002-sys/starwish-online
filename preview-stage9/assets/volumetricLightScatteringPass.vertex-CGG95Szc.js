import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as r}from"./bonesDeclaration-D5-69uyR.js";import{n,t as i}from"./bakedVertexAnimation-BmwoCbU4.js";import{t as a}from"./morphTargetsVertexGlobalDeclaration-BNUpdTH1.js";import{t as o}from"./morphTargetsVertexDeclaration-BonLMl_a.js";import{t as s}from"./instancesDeclaration-DPV1rhO2.js";import{t as c}from"./morphTargetsVertexGlobal-C4Opvk1k.js";import{t as l}from"./morphTargetsVertex-Bgo1c-cP.js";import{t as u}from"./instancesVertex-C5Ya7XO7.js";import{t as d}from"./bonesVertex-BYnyoWKk.js";var f=t({volumetricLightScatteringPassVertexShader:()=>g}),p=`volumetricLightScatteringPassVertexShader`,m=`attribute vec3 position;
#include<bonesDeclaration>
#include<bakedVertexAnimationDeclaration>
#include<morphTargetsVertexGlobalDeclaration>
#include<morphTargetsVertexDeclaration>[0..maxSimultaneousMorphTargets]
#include<instancesDeclaration>
uniform mat4 viewProjection;uniform vec2 depthValues;
#if defined(ALPHATEST) || defined(NEED_UV)
varying vec2 vUV;uniform mat4 diffuseMatrix;
#ifdef UV1
attribute vec2 uv;
#endif
#ifdef UV2
attribute vec2 uv2;
#endif
#endif
#define CUSTOM_VERTEX_DEFINITIONS
void main(void)
{vec3 positionUpdated=position;
#if (defined(ALPHATEST) || defined(NEED_UV)) && defined(UV1)
vec2 uvUpdated=uv;
#endif
#if (defined(ALPHATEST) || defined(NEED_UV)) && defined(UV2)
vec2 uv2Updated=uv2;
#endif
#include<morphTargetsVertexGlobal>
#include<morphTargetsVertex>[0..maxSimultaneousMorphTargets]
#include<instancesVertex>
#include<bonesVertex>
#include<bakedVertexAnimation>
gl_Position=viewProjection*finalWorld*vec4(positionUpdated,1.0);
#if defined(ALPHATEST) || defined(BASIC_RENDER)
#ifdef UV1
vUV=vec2(diffuseMatrix*vec4(uvUpdated,1.0,0.0));
#endif
#ifdef UV2
vUV=vec2(diffuseMatrix*vec4(uv2Updated,1.0,0.0));
#endif
#endif
}
`;e.ShadersStore[p]||(e.ShadersStore[p]=m);var h=[r,n,a,o,s,c,l,u,d,i];for(let t of h)e.IncludesShadersStore[t.name]||(e.IncludesShadersStore[t.name]=t.shader);var g={name:p,shader:m};export{f as t};