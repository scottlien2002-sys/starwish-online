/**
 * 診斷（2026-12-27，run 52039972530 n75 chromium「A、B 同時各打各的鎖定目標」）：
 * 測試在外面的迴圈每一圈才更新一次移動方向（driveOverride 會一直保持到下一圈），CI 很慢時一圈 1～3 秒，
 * 角色在兩次更新之間會走過頭。這支用伺服器同一份移動規則（stepMove＋原野碰撞）重現「外面的迴圈」與「頁面內每一格更新」兩種走法。
 * 用法：node tests/diag/mp-two-targets-walker.ts
 */
import { getMap } from "../../multiplayer/shared/maps.ts";
import { stepMove, type MoveState } from "../../multiplayer/shared/sim.ts";
import { quantizeDir, ANIM } from "../../multiplayer/shared/protocol.ts";
import { STEP } from "../../multiplayer/shared/constants.ts";

const map = getMap("starsprout");
const target = { x: -32.61, z: -54.92 };
const REACH = 1.7;

/** fps：頁面幀率（每格最多累積 0.25 秒的移動，和 NetClient.update 相同）；loopSec：測試迴圈一圈的時間；inPage：每一格都重新決定方向 */
export function run(start: { x: number; z: number }, fps: number, loopSec: number, inPage: boolean, limit = 72): { reached: boolean; t: number; detours: number; minD: number; endD: number } {
  const s: MoveState = { x: start.x, z: start.z, yaw: 0, speed: 0, anim: ANIM.Idle };
  let dir = { x: 0, z: 0 };
  let t = 0, nextLoop = 0, best = Infinity, bestAt = 0, side = 1, detours = 0, detourUntil = -1, minD = Infinity;
  const frame = 1 / fps;
  const decide = (): boolean => {
    const dx = target.x - s.x, dz = target.z - s.z, d = Math.hypot(dx, dz);
    if (t < detourUntil) return false;
    if (d < best - 0.3) { best = d; bestAt = t; }
    if (d > REACH && t - bestAt > 3) {
      dir = { x: (-dz / d) * side, z: (dx / d) * side };
      detourUntil = t + 0.9;
      side = -side; detours++; best = Infinity; bestAt = t + 0.9;
      return false;
    }
    const stuckNear = detours >= 2 && d <= REACH + 1.5;
    if (d > REACH && !stuckNear) { dir = { x: dx / d, z: dz / d }; return false; }
    dir = { x: 0, z: 0 };
    return d <= REACH;
  };
  while (t < limit) {
    if (inPage || t >= nextLoop) {
      if (decide()) return { reached: true, t, detours, minD, endD: Math.hypot(target.x - s.x, target.z - s.z) };
      nextLoop = t + loopSec;
    }
    const [qx, qz] = quantizeDir(dir.x, dir.z);
    let acc = Math.min(frame, 0.25);
    while (acc >= STEP) { acc -= STEP; stepMove(s, qx, qz, map); }
    t += frame;
    minD = Math.min(minD, Math.hypot(target.x - s.x, target.z - s.z));
  }
  return { reached: false, t, detours, minD, endD: Math.hypot(target.x - s.x, target.z - s.z) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const starts = [{ x: -33.6, z: -53.6 }, { x: -27.7, z: -51.4 }, { x: -26.4, z: -48.1 }, { x: -40, z: -60 }, { x: -25, z: -60 }];
  for (const inPage of [false, true]) for (const fps of [1, 2, 3, 6]) for (const loopSec of [0.5, 1, 2, 3]) {
    const rs = starts.map((st) => run(st, fps, loopSec, inPage));
    console.log(`${inPage ? "頁面內" : "外面迴圈"} fps=${fps} loop=${loopSec}s →`, rs.map((r) => `${r.reached ? "到 " + r.t.toFixed(0) + "s" : "沒到(剩" + r.endD.toFixed(1) + "m,繞" + r.detours + ")"}`).join(" | "));
  }
}
