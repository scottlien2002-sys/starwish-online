/**
 * 2026-11-29 星廢垃圾場伺服器地圖權威資料（Claude B → D）
 * - 不依賴 Babylon（伺服器可直接載入）
 * - 抵達點、傳送陣、怪物出生點都合法且可從抵達點走到
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createJunkyardAuthority, junkyardParity } from "../../src/maps/junkyard/authority.ts";
import { SPAWNS, JUNKYARD_ARRIVAL } from "../../src/maps/junkyard/layout.ts";
import { pushOut, WalkGrid } from "../../src/maps/junkyard/terrain.ts";

const grid = new WalkGrid();
const A = createJunkyardAuthority("junkyard", grid);

test("模組相依不含 Babylon（伺服器可用）", () => {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/^import\s[^;]*?from\s+"([^"]+)"/gms)) {
      const spec = m[1]!;
      assert.ok(!spec.startsWith("@babylonjs"), `${file} 引用 ${spec}`);
      if (spec.startsWith(".")) visit(resolve(dirname(file), spec));
    }
  };
  visit(resolve("src/maps/junkyard/authority.ts"));
  assert.ok(seen.size >= 6);
});

test("抵達點（多人錯開 6 格）合法、離傳送陣夠遠（不會一到就被送回）", () => {
  for (let i = 0; i < 6; i++) {
    const s = A.spawn(i);
    assert.ok(A.legal(s.x, s.z), `spawn(${i}) (${s.x},${s.z}) 不合法`);
    for (const p of A.portals) assert.ok(Math.hypot(s.x - p.x, s.z - p.z) > p.armR, "抵達點在傳送陣觸發範圍內");
  }
  const p = A.portals[0]!;
  assert.equal(p.to.map, "starsprout");
  assert.ok(A.legal(p.x, p.z + p.triggerR + 0.5), "傳送陣前方可站");
});

test("怪物出生點：數量＝各區上限、在區內、可站（半徑 0.8）、彼此 ≥ 2.5 m", () => {
  const capSum = SPAWNS.reduce((a, s) => a + s.cap, 0);
  assert.equal(A.monsterSpawnPoints.length, capSum);
  for (const s of SPAWNS) {
    const pts = A.monsterSpawnPoints.filter((p) => p.zone === s.id);
    assert.equal(pts.length, s.cap, `${s.id} 點數`);
    for (const p of pts) {
      assert.equal(p.monster, s.monster);
      assert.ok(Math.hypot(p.x - s.x, p.z - s.z) <= s.r, `${s.id} 點在區外`);
      assert.ok(A.terrainQuery.canStand(p.x, p.z, s.boss ? 0.3 : 0.8), `${s.id} (${p.x},${p.z}) 不可站`);
    }
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) assert.ok(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.z - pts[j]!.z) >= 2.5);
  }
});

test("從抵達點可走到每個出生區、Boss 戰鬥場與傳送陣（0.5 m 格＋碰撞＋坡度）", () => {
  const n = grid.n;
  const half = (n - 1) * 0.25;
  const idx = (x: number, z: number): number => Math.round((z + half) / 0.5) * n + Math.round((x + half) / 0.5);
  const ok = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = -half + i * 0.5;
      const z = -half + j * 0.5;
      if (grid.walk[j * n + i] && !pushOut(x, z, 0.3).hit) ok[j * n + i] = 1;
    }
  const seen = new Uint8Array(n * n);
  const q: number[] = [idx(JUNKYARD_ARRIVAL.x, JUNKYARD_ARRIVAL.z)];
  seen[q[0]!] = 1;
  const MAXD = Math.tan((35 * Math.PI) / 180) * 0.5 * 1.15;
  while (q.length) {
    const k = q.pop()!;
    for (const d of [1, -1, n, -n]) {
      const k2 = k + d;
      if (k2 < 0 || k2 >= n * n || seen[k2] || !ok[k2]) continue;
      if (Math.abs(grid.heights[k2]! - grid.heights[k]!) > Math.max(0.35, MAXD)) continue;
      seen[k2] = 1;
      q.push(k2);
    }
  }
  const reach = (x: number, z: number, r: number): boolean => {
    for (let dz = -r; dz <= r; dz += 0.5) for (let dx = -r; dx <= r; dx += 0.5) if (seen[idx(x + dx, z + dz)]) return true;
    return false;
  };
  for (const s of SPAWNS) assert.ok(reach(s.x, s.z, Math.min(3, s.r)), `出生區 ${s.id} 走不到`);
  for (const p of A.monsterSpawnPoints) assert.ok(reach(p.x, p.z, 1), `出生點 ${p.zone} (${p.x},${p.z}) 走不到`);
  assert.ok(reach(A.arena.x, A.arena.z - A.arena.r + 3, 2), "Boss 戰鬥場走不到");
  const p = A.portals[0]!;
  assert.ok(reach(p.x, p.z, p.triggerR), "傳送陣走不到");
});

test("resolve 與客戶端同一個移動函式：不會走進碰撞物或不可走格", () => {
  let x = JUNKYARD_ARRIVAL.x;
  let z = JUNKYARD_ARRIVAL.z;
  const r = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const rnd = r(7);
  for (let i = 0; i < 4000; i++) {
    const a = rnd() * Math.PI * 2;
    const q = A.resolve(x, z, x + Math.cos(a) * 0.17, z + Math.sin(a) * 0.17);
    x = q.x;
    z = q.z;
    assert.ok(grid.walkable(x, z), `走到不可走格 (${x},${z})`);
  }
});

test("一致性核對值＝docs/maps/junkyard_server_map.json（地形、碰撞、出生點、傳送門、移動行為有任何改動都會被發現；改動後請重新匯出）", () => {
  const doc = JSON.parse(readFileSync("docs/maps/junkyard_server_map.json", "utf8")) as { parity: unknown };
  assert.deepEqual(junkyardParity(A, grid), doc.parity);
});

test("打包檔 docs/maps/junkyard_authority.bundle.mjs 與原始碼結果相同（給 D 在正式地圖合併前核對用）", async () => {
  const m = (await import("../../docs/maps/junkyard_authority.bundle.mjs")) as { WalkGrid: new () => WalkGrid; createJunkyardAuthority: typeof createJunkyardAuthority; junkyardParity: typeof junkyardParity };
  const g2 = new m.WalkGrid();
  assert.deepEqual(m.junkyardParity(m.createJunkyardAuthority("junkyard", g2), g2), junkyardParity(A, grid));
});
