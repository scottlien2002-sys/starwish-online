import { BOX_COLLIDERS, CIRCLE_COLLIDERS, PLAYER_RADIUS, WALK_RADIUS } from "../../../src/maps/village/layout.ts";
const corners = (b: any) => [[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx,sz]) => { const c=Math.cos(b.rot), s=Math.sin(b.rot); const lx=sx*b.hw, lz=sz*b.hd; return [+(b.x+lx*c+lz*s).toFixed(3), +(b.z-lx*s+lz*c).toFixed(3)]; });
for (const b of BOX_COLLIDERS) console.log(b.kind.padEnd(22), "c", b.x.toFixed(2), b.z.toFixed(2), "hw/hd", b.hw, b.hd, "rotDeg", +(b.rot*180/Math.PI).toFixed(2), "corners", JSON.stringify(corners(b)));
console.log("circles", CIRCLE_COLLIDERS.length, "boxes", BOX_COLLIDERS.length, "R", PLAYER_RADIUS, "walk", WALK_RADIUS);
