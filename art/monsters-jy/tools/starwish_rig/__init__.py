"""starwish_rig — Starwish Online monster rig / skin / animation / GLB toolkit (numpy, no Blender required).
Layers:
  mathx, skeleton      : quaternions, bone frames, FK, pose context, two-bone limb IK
  mesh, meshopt        : source GLB loading (incl. EXT_meshopt_compression), seam welding, parts, canonical frame
  skinning             : weight building blocks (chain weights, masks, masked smoothing, top-4 quantise), LBS
  bake                 : clip functions -> per-joint TRS keys
  gltf_write/gltf_read : GLB writer (HQ float / Lite KHR_mesh_quantization) and an independent reader/checker
  qa, render           : deformation metrics, foot-contact slide, multi-instance test, preview images/video
  archetypes/*         : motion recipes per body plan (quadruped = production-proven on M004; others = templates)
"""
__version__ = '1.1.0'
