import{t}from"./shaderStore-D-XQlhUT.js";var e=`sceneUboDeclaration`,n=`struct Scene {viewProjection : mat4x4<f32>,
#ifdef MULTIVIEW
viewProjectionR : mat4x4<f32>,
#endif 
view : mat4x4<f32>,
projection : mat4x4<f32>,
vEyePosition : vec4<f32>,
inverseProjection : mat4x4<f32>,
previousViewProjection : mat4x4<f32>,
taaJitter : vec2<f32>,};
#define SCENE_UBO
var<uniform> scene : Scene;
`;t.IncludesShadersStoreWGSL[e]||(t.IncludesShadersStoreWGSL[e]=n);var r={name:e,shader:n};export{r as t};