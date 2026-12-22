// Stage 9.2x-2(a)：E2E 在星芽村的走法（繞行點）。純邏輯：用遊戲自己的 moveVillage 模擬搖桿移動。
// 根因紀錄：P3 compat「村莊 → 原野（走進南門）」run 50870968319、51028380396 都停在 (14.63, 17.76) 300 秒（fe-new_srv-new_webkit）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { groundHeight, MAX_STEP, moveVillage, onPlatform, onStairs, PORTALS } from "../../src/maps/village/layout.ts";
import { clearLine, planVillageRoute, VillageRouteFollower } from "../e2e/village-route.ts";

const GATE = { x: 0, z: -44.5 };
const south = PORTALS.find((p) => p.id === "south")!;

/** 模擬 E2E：每 pollMs 問一次方向，遊戲以 speed（m/s）、每畫格 frameMs 移動 */
function follow(sx: number, sz: number, speed: number, pollMs: number, frameMs: number, limitS = 300) {
  const f = new VillageRouteFollower(GATE.x, GATE.z);
  let x = sx, z = sz, now = 0, maxStep = 0;
  while (now < limitS * 1000) {
    if (Math.hypot(south.x - x, south.z - z) < south.r) return { ok: true, t: now / 1000, log: f.log, maxStep };
    const a = f.aim(x, z, now);
    const hold = Math.max(a.holdMs, pollMs);
    for (let t = 0; t < hold; t += frameMs) {
      const dt = Math.min(frameMs, hold - t) / 1000;
      const h0 = groundHeight(x, z);
      const r = moveVillage(x, z, x + a.x * speed * dt, z + a.z * speed * dt);
      x = r.x;
      z = r.z;
      maxStep = Math.max(maxStep, Math.abs(groundHeight(x, z) - h0));
    }
    now += hold;
  }
  return { ok: false, at: [+x.toFixed(2), +z.toFixed(2)], log: f.log, maxStep };
}
/** 原本的走法（直線＋3 秒沒進展側移 0.9 秒）：保留作為根因的對照 */
function oldWalker(sx: number, sz: number, speed: number) {
  let x = sx, z = sz, t = 0, best = Infinity, bestAt = 0, side = 1;
  while (t < 300) {
    const dx = GATE.x - x, dz = GATE.z - z, l = Math.hypot(dx, dz) || 1;
    if (l < 2.6) return { ok: true, t };
    let ux = dx / l, uz = dz / l, dur = 0.1;
    if (l < best - 0.3) { best = l; bestAt = t; }
    else if (t - bestAt > 3) { ux = (-dz / l) * side; uz = (dx / l) * side; dur = 0.9; side = -side; best = Infinity; bestAt = t + dur; }
    for (let k = 0; k < Math.round(dur / 0.05); k++) { const r = moveVillage(x, z, x + ux * speed * 0.05, z + uz * speed * 0.05); x = r.x; z = r.z; }
    t += dur;
  }
  return { ok: false, at: [+x.toFixed(2), +z.toFixed(2)] };
}

test("根因對照：原本的直線走法從高台 (13.6, 23.1) 以 3、4 m/s 會卡在斜向高台邊緣", () => {
  for (const sp of [3, 4]) {
    const r = oldWalker(13.6, 23.1, sp);
    assert.equal(r.ok, false, `速度 ${sp}`);
    assert.ok(r.at![0]! > 14 && r.at![0]! < 16.5 && r.at![1]! > 16 && r.at![1]! < 18.5, JSON.stringify(r));
  }
});

test("路線：從高台 (13.6, 23.1) 到南門會先下石階（繞行點都在可走的地方、每一段直線可走）", () => {
  const r = planVillageRoute(13.6, 23.1, GATE.x, GATE.z);
  assert.ok(r.waypoints && r.waypoints.length >= 2 && r.waypoints.length <= 12, JSON.stringify(r));
  let px = 13.6, pz = 23.1, sawStairs = false;
  for (const w of r.waypoints) {
    assert.ok(clearLine(px, pz, w.x, w.z), `(${px}, ${pz}) → (${w.x}, ${w.z})`);
    for (let k = 0; k <= 20; k++) sawStairs ||= onStairs(px + ((w.x - px) * k) / 20, pz + ((w.z - pz) * k) / 20);
    px = w.x;
    pz = w.z;
  }
  assert.ok(sawStairs, "路線要經過石階");
  assert.deepEqual(r.waypoints.at(-1), GATE);
});

test("走法：CI 兩次停住的位置與起點，在 3、4、5 m/s × 不同取樣間隔與畫格時間都走得到南門", () => {
  for (const [sx, sz] of [[13.6, 23.1], [14.63, 17.76], [15.91, 16.63], [14.57, 17.81]] as const) {
    for (const sp of [3, 4, 5]) {
      // 畫格 16 ms（60 FPS）、200 ms（CI Chromium 約 5 FPS）、500 ms（約 2 FPS）
      for (const [poll, frame] of [[100, 16], [100, 200], [300, 500]] as const) {
        const r = follow(sx, sz, sp, poll, frame);
        assert.ok(r.ok, `從 (${sx}, ${sz}) 速度 ${sp} 取樣 ${poll} 畫格 ${frame}: ${JSON.stringify(r)}`);
        assert.ok(r.t! < 120, `花了 ${r.t} 秒`);
        assert.ok(r.maxStep <= 2 * MAX_STEP + 1e-9, `單一畫格高度變化 ${r.maxStep}`);
      }
    }
  }
});

test("走法：高台與石階上每 3 m 一個起點（站得住的位置）都走得到南門，不需要退回側移", () => {
  let n = 0;
  const fails: string[] = [];
  let sidesteps = 0;
  for (let x = -48; x <= 48; x += 3) {
    for (let z = -9; z <= 48; z += 3) {
      if (!onPlatform(x, z) && !onStairs(x, z)) continue;
      // 站得住：原地不會被碰撞物推開（不在建築或 NPC 裡）
      const here = moveVillage(x, z, x, z);
      if (Math.hypot(here.x - x, here.z - z) > 1e-6) continue;
      if (planVillageRoute(x, z, GATE.x, GATE.z).waypoints === null) { fails.push(`無路線 (${x}, ${z})`); continue; }
      n++;
      const r = follow(x, z, 4, 100, 200);
      sidesteps += r.log.sidesteps;
      if (!r.ok) fails.push(`(${x}, ${z}) → ${JSON.stringify(r.at)}`);
    }
  }
  assert.ok(n >= 120, `起點數 ${n}`);
  assert.deepEqual(fails, []);
  assert.equal(sidesteps, 0);
});

test("廣場上的起點（出生區附近）直接走得到，路線不繞遠", () => {
  for (const [x, z] of [[0, -12.5], [12.5, 0], [-12.5, 0], [10.8, -6.2], [6.3, -3.6]] as const) {
    const r = planVillageRoute(x, z, GATE.x, GATE.z);
    assert.ok(r.waypoints, `(${x}, ${z})`);
    const straight = Math.hypot(GATE.x - x, GATE.z - z);
    assert.ok(r.length! < straight * 1.35 + 2, `(${x}, ${z}) 路線 ${r.length}、直線 ${straight.toFixed(1)}`);
    assert.ok(follow(x, z, 5, 100, 200).ok);
  }
});

test("規劃不出路線（起點在碰撞物裡）回傳 null，走法退回直線", () => {
  const r = planVillageRoute(0, 0, GATE.x, GATE.z);
  assert.equal(r.waypoints, null);
  const f = new VillageRouteFollower(GATE.x, GATE.z);
  const a = f.aim(0, 0, 0);
  assert.ok(Math.abs(a.x) < 1e-9 && a.z < -0.99);
  assert.equal(f.log.noRoute, 1);
});
