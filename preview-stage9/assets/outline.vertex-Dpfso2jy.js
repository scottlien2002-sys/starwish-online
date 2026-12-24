import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as r}from"./bonesDeclaration-D5-69uyR.js";import{n,t as i}from"./bakedVertexAnimation-BmwoCbU4.js";import{t as a}from"./morphTargetsVertexGlobalDeclaration-BNUpdTH1.js";import{t as o}from"./morphTargetsVertexDeclaration-BonLMl_a.js";import{t as s}from"./clipPlaneVertexDeclaration-CgCzhEVV.js";import{t as c}from"./instancesDeclaration-DPV1rhO2.js";import{t as l}from"./logDepthDeclaration-CAPbANd7.js";import{t as u}from"./morphTargetsVertexGlobal-C4Opvk1k.js";import{t as d}from"./morphTargetsVertex-Bgo1c-cP.js";import{t as f}from"./instancesVertex-C5Ya7XO7.js";import{t as p}from"./bonesVertex-BYnyoWKk.js";import{t as m}from"./clipPlaneVertex-C3TH8cNk.js";import{t as h}from"./logDepthVertex-BC8E5hdj.js";var g=t({outlineVertexShader:()=>b}),_=`outlineVertexShader`,v=`attribute vec3 position;attribute vec3 normal;
#include<bonesDeclaration>
#include<bakedVertexAnimationDeclaration>
#include<morphTargetsVertexGlobalDeclaration>
#include<morphTargetsVertexDeclaration>[0..maxSimultaneousMorphTargets]
#include<clipPlaneVertexDeclaration>
uniform float offset;
#include<instancesDeclaration>
uniform mat4 viewProjection;
#ifdef ALPHATEST
varying vec2 vUV;uniform mat4 diffuseMatrix;
#ifdef UV1
attribute vec2 uv;
#endif
#ifdef UV2
attribute vec2 uv2;
#endif
#endif
#include<logDepthDeclaration>
#define CUSTOM_VERTEX_DEFINITIONS
void main(void)
{vec3 positionUpdated=position;vec3 normalUpdated=normal;
#ifdef UV1
vec2 uvUpdated=uv;
#endif
#ifdef UV2
vec2 uv2Updated=uv2;
#endif
#include<morphTargetsVertexGlobal>
#include<morphTargetsVertex>[0..maxSimultaneousMorphTargets]
vec3 offsetPosition=positionUpdated+(normalUpdated*offset);
#include<instancesVertex>
#include<bonesVertex>
#include<bakedVertexAnimation>
vec4 worldPos=finalWorld*vec4(offsetPosition,1.0);gl_Position=viewProjection*worldPos;
#ifdef ALPHATEST
#ifdef UV1
vUV=vec2(diffuseMatrix*vec4(uvUpdated,1.0,0.0));
#endif
#ifdef UV2
vUV=vec2(diffuseMatrix*vec4(uv2Updated,1.0,0.0));
#endif
#endif
#include<clipPlaneVertex>
#include<logDepthVertex>
}
`;e.ShadersStore[_]||(e.ShadersStore[_]=v);var y=[r,n,a,o,s,c,l,u,d,f,p,i,m,h];for(let t of y)e.IncludesShadersStore[t.name]||(e.IncludesShadersStore[t.name]=t.shader);var b={name:_,shader:v};export{g as t};