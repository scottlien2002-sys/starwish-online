import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as n}from"./bonesDeclaration-D_ZgFgca.js";import{t as r}from"./bakedVertexAnimationDeclaration-CAVTdQag.js";import{t as i}from"./clipPlaneVertexDeclaration-BN735DBZ.js";import{t as a}from"./fogVertexDeclaration-BG0OBQCW.js";import{t as o}from"./instancesDeclaration-CoJU6S_F.js";import{t as s}from"./instancesVertex-saHMtuNQ.js";import{t as c}from"./bonesVertex-B-ImduNe.js";import{t as l}from"./bakedVertexAnimation-qpMy5m3P.js";import{t as u}from"./clipPlaneVertex-Dl91bB4H.js";import{t as d}from"./fogVertex-CsVkdT4L.js";import{t as f}from"./vertexColorMixing-B3SbsDAn.js";var p=t({colorVertexShaderWGSL:()=>_}),m=`colorVertexShader`,h=`attribute position: vec3f;
#ifdef VERTEXCOLOR
attribute color: vec4f;
#endif
#include<bonesDeclaration>
#include<bakedVertexAnimationDeclaration>
#include<clipPlaneVertexDeclaration>
#include<fogVertexDeclaration>
#ifdef FOG
uniform view: mat4x4f;
#endif
#include<instancesDeclaration>
uniform viewProjection: mat4x4f;
#if defined(VERTEXCOLOR) || defined(INSTANCESCOLOR) && defined(INSTANCES)
varying vColor: vec4f;
#endif
#define CUSTOM_VERTEX_DEFINITIONS
@vertex
fn main(input : VertexInputs)->FragmentInputs {
#define CUSTOM_VERTEX_MAIN_BEGIN
#ifdef VERTEXCOLOR
var colorUpdated: vec4f=vertexInputs.color;
#endif
#include<instancesVertex>
#include<bonesVertex>
#include<bakedVertexAnimation>
var worldPos: vec4f=finalWorld* vec4f(vertexInputs.position,1.0);vertexOutputs.position=uniforms.viewProjection*worldPos;
#include<clipPlaneVertex>
#include<fogVertex>
#include<vertexColorMixing>
#define CUSTOM_VERTEX_MAIN_END
}`;e.ShadersStoreWGSL[m]||(e.ShadersStoreWGSL[m]=h);var g=[n,r,i,a,o,s,c,l,u,d,f];for(let t of g)e.IncludesShadersStoreWGSL[t.name]||(e.IncludesShadersStoreWGSL[t.name]=t.shader);var _={name:m,shader:h};export{p as t};