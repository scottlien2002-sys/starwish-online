import{t}from"./shaderStore-D-XQlhUT.js";var e=`boundingBoxRendererUboDeclaration`,n=`#ifdef WEBGL2
uniform vec4 color;uniform mat4 world;uniform mat4 viewProjection;
#ifdef MULTIVIEW
uniform mat4 viewProjectionR;
#endif
#else
layout(std140,column_major) uniform;uniform BoundingBoxRenderer {vec4 color;mat4 world;mat4 viewProjection;mat4 viewProjectionR;};
#endif
`;t.IncludesShadersStore[e]||(t.IncludesShadersStore[e]=n);var r={name:e,shader:n};export{r as t};