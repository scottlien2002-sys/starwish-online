import{t}from"./shaderStore-D-XQlhUT.js";var e=`meshUboDeclaration`,n=`#ifdef WEBGL2
uniform mat4 world;uniform float visibility;
#else
layout(std140,column_major) uniform;uniform Mesh
{mat4 world;float visibility;};
#endif
#define WORLD_UBO
`;t.IncludesShadersStore[e]||(t.IncludesShadersStore[e]=n);var r={name:e,shader:n};export{r as t};