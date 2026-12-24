import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as r}from"./bonesDeclaration-D5-69uyR.js";import{n,t as i}from"./bakedVertexAnimation-BmwoCbU4.js";import{t as a}from"./clipPlaneVertexDeclaration-CgCzhEVV.js";import{t as o}from"./fogVertexDeclaration-a_xW5qa8.js";import{t as s}from"./instancesDeclaration-DPV1rhO2.js";import{t as c}from"./instancesVertex-C5Ya7XO7.js";import{t as l}from"./bonesVertex-BYnyoWKk.js";import{t as u}from"./clipPlaneVertex-C3TH8cNk.js";import{t as d}from"./fogVertex-DJlSdpAv.js";import{t as f}from"./vertexColorMixing-D3MUHiEy.js";var p=t({colorVertexShader:()=>_}),m=`colorVertexShader`,h=`attribute vec3 position;
#ifdef VERTEXCOLOR
attribute vec4 color;
#endif
#include<bonesDeclaration>
#include<bakedVertexAnimationDeclaration>
#include<clipPlaneVertexDeclaration>
#include<fogVertexDeclaration>
#ifdef FOG
uniform mat4 view;
#endif
#include<instancesDeclaration>
uniform mat4 viewProjection;
#ifdef MULTIVIEW
uniform mat4 viewProjectionR;
#endif
#if defined(VERTEXCOLOR) || defined(INSTANCESCOLOR) && defined(INSTANCES)
varying vec4 vColor;
#endif
#define CUSTOM_VERTEX_DEFINITIONS
void main(void) {
#define CUSTOM_VERTEX_MAIN_BEGIN
#ifdef VERTEXCOLOR
vec4 colorUpdated=color;
#endif
#include<instancesVertex>
#include<bonesVertex>
#include<bakedVertexAnimation>
vec4 worldPos=finalWorld*vec4(position,1.0);
#ifdef MULTIVIEW
if (gl_ViewID_OVR==0u) {gl_Position=viewProjection*worldPos;} else {gl_Position=viewProjectionR*worldPos;}
#else
gl_Position=viewProjection*worldPos;
#endif
#include<clipPlaneVertex>
#include<fogVertex>
#include<vertexColorMixing>
#define CUSTOM_VERTEX_MAIN_END
}`;e.ShadersStore[m]||(e.ShadersStore[m]=h);var g=[r,n,a,o,s,c,l,i,u,d,f];for(let t of g)e.IncludesShadersStore[t.name]||(e.IncludesShadersStore[t.name]=t.shader);var _={name:m,shader:h};export{p as t};