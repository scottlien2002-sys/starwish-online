import{t}from"./shaderStore-D-XQlhUT.js";var e=`sceneFragmentDeclaration`,n=`uniform mat4 viewProjection;
#ifdef MULTIVIEW
uniform mat4 viewProjectionR;
#endif
uniform mat4 view;uniform mat4 projection;uniform vec4 vEyePosition;uniform mat4 inverseProjection;
`;t.IncludesShadersStore[e]||(t.IncludesShadersStore[e]=n);var r={name:e,shader:n};export{r as t};