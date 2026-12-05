// 把 D 的 diag-village-walk.ts 輸出（≥1 m 校正前 45 幀）做歸因：本機預測與伺服器位置的地面高度、最近的高度邊界／碰撞物
import { readFileSync } from "node:fs";
import { groundHeight, standable, BOX_COLLIDERS, MAX_STEP, bearingOf } from "../../../src/maps/village/layout.ts";
import { nearestCliff } from "./candidate.ts";
const log = readFileSync(process.argv[2], "utf8").split("\n");
let cur: string | null = null; const blocks: { head: string; lines: string[] }[] = [];
for (const l of log) { if (l.startsWith("===")) { blocks.push({ head: l, lines: [] }); cur = l; } else if (cur && l.includes("loc(")) blocks.at(-1)!.lines.push(l); }
for (const b of blocks) {
  console.log(`\n${b.head}`);
  let first: string | null = null, lastSame = "", crossings = 0;
  const rows = b.lines.map((l) => {
    const m = l.match(/^(\d+) loc\(([-\d.]+),([-\d.]+)\).*?moved=(\d+)cm.*?srv\(([-\d.]+),([-\d.]+)\) dir\(([-\d.]+),([-\d.]+)\)/)!;
    const [t, lx, lz, mv, sx, sz, dx, dz] = m.slice(1).map(Number);
    const hl = groundHeight(lx, lz), hs = groundHeight(sx, sz);
    return { t, lx, lz, mv, sx, sz, dx, dz, hl, hs };
  });
  const mism = rows.filter((r) => Math.abs(r.hl - r.hs) > MAX_STEP);
  const stuck = rows.filter((r) => r.mv === 0);
  const r0 = rows.find((r) => r.mv === 0) ?? rows.at(-1)!;
  const cl = nearestCliff(r0.lx, r0.lz, 0.2);
  const nb = BOX_COLLIDERS.map((c) => ({ id: c.kind, d: Math.hypot(r0.lx - c.x, r0.lz - c.z) - Math.hypot(c.hw, c.hd) })).sort((a, b) => a.d - b.d)[0];
  console.log(`幀數 ${rows.length}；本機 0 移動幀 ${stuck.length}；本機與伺服器「不同高度層」的幀 ${mism.length}`);
  console.log(`第一個 0 移動點 本機 (${r0.lx}, ${r0.lz}) 高度 ${r0.hl}，同幀伺服器 (${r0.sx}, ${r0.sz}) 高度 ${r0.hs}；方位 ${bearingOf(r0.lx, r0.lz).toFixed(1)}°、r ${Math.hypot(r0.lx, r0.lz).toFixed(2)}；搖桿 (${r0.dx}, ${r0.dz})`);
  console.log(`最近斷崖邊 ${cl ? `${cl.id} ${(cl.d * 100).toFixed(1)} cm` : "（20 cm 內沒有）"}；最近建築／物件 ${nb.id}（中心距−對角半長 ${nb.d.toFixed(2)} m）`);
  const last = rows.at(-1)!;
  console.log(`最後一幀 本機 (${last.lx}, ${last.lz}) h=${last.hl}｜伺服器 (${last.sx}, ${last.sz}) h=${last.hs}`);
}
