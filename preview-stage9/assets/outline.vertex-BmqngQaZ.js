import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as n}from"./bonesDeclaration-D_ZgFgca.js";import{t as r}from"./bakedVertexAnimationDeclaration-CAVTdQag.js";import{t as i}from"./morphTargetsVertexGlobalDeclaration-BVI9KD3v.js";import{t as a}from"./morphTargetsVertexDeclaration-DcyJzZA6.js";import{t as o}from"./clipPlaneVertexDeclaration-BN735DBZ.js";import{t as s}from"./instancesDeclaration-CoJU6S_F.js";import{t as c}from"./logDepthDeclaration-CeoJ6Rk8.js";import{t as l}from"./morphTargetsVertexGlobal-C_VU81oR.js";import{t as u}from"./morphTargetsVertex-QgtHgRox.js";import{t as d}from"./instancesVertex-saHMtuNQ.js";import{t as f}from"./bonesVertex-B-ImduNe.js";import{t as p}from"./bakedVertexAnimation-qpMy5m3P.js";import{t as m}from"./clipPlaneVertex-Dl91bB4H.js";import{t as h}from"./logDepthVertex-CxGS6J1-.js";var g=t({outlineVertexShaderWGSL:()=>b}),_=`outlineVertexShader`,v=`attribute position: vec3f;attribute normal: vec3f;
#include<bonesDeclaration>
#include<bakedVertexAnimationDeclaration>
#include<morphTargetsVertexGlobalDeclaration>
#include<morphTargetsVertexDeclaration>[0..maxSimultaneousMorphTargets]
#include<clipPlaneVertexDeclaration>
uniform offset: f32;
#include<instancesDeclaration>
uniform viewProjection: mat4x4f;
#ifdef ALPHATEST
varying vUV: vec2f;uniform diffuseMatrix: mat4x4f; 
#ifdef UV1
attribute uv: vec2f;
#endif
#ifdef UV2
attribute uv2: vec2f;
#endif
#endif
#include<logDepthDeclaration>
#define CUSTOM_VERTEX_DEFINITIONS
@vertex
fn main(input: VertexInputs)->FragmentInputs {var positionUpdated: vec3f=vertexInputs.position;var normalUpdated: vec3f=vertexInputs.normal;
#ifdef UV1
var uvUpdated: vec2f=vertexInputs.uv;
#endif
#ifdef UV2
var uv2Updated: vec2f=vertexInputs.uv2;
#endif
#include<morphTargetsVertexGlobal>
#include<morphTargetsVertex>[0..maxSimultaneousMorphTargets]
var offsetPosition: vec3f=positionUpdated+(normalUpdated*uniforms.offset);
#include<instancesVertex>
#include<bonesVertex>
#include<bakedVertexAnimation>
var worldPos: vec4f=finalWorld*vec4f(offsetPosition,1.0);vertexOutputs.position=uniforms.viewProjection*worldPos;
#ifdef ALPHATEST
#ifdef UV1
vertexOutputs.vUV=(uniforms.diffuseMatrix*vec4f(uvUpdated,1.0,0.0)).xy;
#endif
#ifdef UV2
vertexOutputs.vUV=(uniforms.diffuseMatrix*vec4f(uv2Updated,1.0,0.0)).xy;
#endif
#endif
#include<clipPlaneVertex>
#include<logDepthVertex>
}
`;e.ShadersStoreWGSL[_]||(e.ShadersStoreWGSL[_]=v);var y=[n,r,i,a,o,s,c,l,u,d,f,p,m,h];for(let t of y)e.IncludesShadersStoreWGSL[t.name]||(e.IncludesShadersStoreWGSL[t.name]=t.shader);var b={name:_,shader:v};export{g as t};