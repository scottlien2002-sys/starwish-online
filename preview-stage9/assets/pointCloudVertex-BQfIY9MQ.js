import{t}from"./shaderStore-D-XQlhUT.js";var e=`pointCloudVertex`,n=`#if defined(POINTSIZE) && !defined(WEBGPU)
gl_PointSize=pointSize;
#endif
`;t.IncludesShadersStore[e]||(t.IncludesShadersStore[e]=n);var r={name:e,shader:n};export{r as t};