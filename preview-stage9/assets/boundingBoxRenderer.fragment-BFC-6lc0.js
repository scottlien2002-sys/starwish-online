import{t}from"./rolldown-runtime-P3Pd_6ND.js";import{t as e}from"./shaderStore-D-XQlhUT.js";import{t as n}from"./boundingBoxRendererUboDeclaration-SNJvXMoF.js";var r=`boundingBoxRendererFragmentDeclaration`,i=`uniform vec4 color;
`;e.IncludesShadersStore[r]||(e.IncludesShadersStore[r]=i);var a={name:r,shader:i},o=t({boundingBoxRendererPixelShader:()=>u}),s=`boundingBoxRendererPixelShader`,c=`#include<__decl__boundingBoxRendererFragment>
#define CUSTOM_FRAGMENT_DEFINITIONS
void main(void) {
#define CUSTOM_FRAGMENT_MAIN_BEGIN
gl_FragColor=color;
#define CUSTOM_FRAGMENT_MAIN_END
}`;e.ShadersStore[s]||(e.ShadersStore[s]=c);var l=[a,n];for(let t of l)e.IncludesShadersStore[t.name]||(e.IncludesShadersStore[t.name]=t.shader);var u={name:s,shader:c};export{o as t};