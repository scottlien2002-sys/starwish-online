/**
 * 診斷（Stage 9.2x-2，2026-12-22）：P3 compat「村莊 → 原野（走進南門）」在 run 50870968319 fe-new_srv-new_webkit 停在 (14.63, 17.76) 300 秒。
 * 用法：node tests/diag/village-walker-trap.ts（純邏輯，不需要瀏覽器或伺服器）
 * 結果：從高台 (13.6, 23.1) 直線走向南門 (0, −44.5)，移動速度 3～4 m/s 時會卡在 (14.5～16.0, 16.6～17.8) 的斜向邊緣來回（與 CI 停住的位置相同）；5 m/s 時 14.8 秒走到。
 * 原因：測試的走法是「直線＋3 秒沒進展就往垂直方向側移 0.9 秒、左右輪流」，在斜向的高台邊緣會回到原地；
 *       moveVillage 對斜向邊緣是「x、z 分開嘗試」，兩個方向都被擋時移動量為 0（追蹤項目「斷崖邊 0 移動帶」）。
 */
import { moveVillage } from "../../src/maps/village/layout.ts";
// 模擬 run-public-entry-diag.mjs 的 walkInto：直線走向目標；3 秒沒有進展就往垂直方向側移 0.9 秒（左右輪流）
function sim(sx: number, sz: number, speed: number, sideSec: number) {
  let x = sx, z = sz, t = 0, best = Infinity, bestAt = 0, side = 1;
  const tx = 0, tz = -44.5, dt = 0.1;
  const trail: string[] = [];
  while (t < 300) {
    const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz) || 1;
    if (l < 2.6) return { ok: true, t: +t.toFixed(1), trail };
    let ux = dx / l, uz = dz / l, dur = dt;
    if (l < best - 0.3) { best = l; bestAt = t; }
    else if (t - bestAt > 3) { ux = (-dz / l) * side; uz = (dx / l) * side; dur = sideSec; side = -side; best = Infinity; bestAt = t + dur; trail.push(`${t.toFixed(0)}s side@${x.toFixed(2)},${z.toFixed(2)}`); }
    for (let k = 0; k < Math.round(dur / 0.05); k++) { const r = moveVillage(x, z, x + ux * speed * 0.05, z + uz * speed * 0.05); x = r.x; z = r.z; }
    t += dur;
  }
  return { ok: false, at: [+x.toFixed(2), +z.toFixed(2)], trail: trail.slice(-6) };
}
for (const sp of [3, 4, 5]) for (const ss of [0.9, 0.6, 1.2]) console.log(sp, ss, JSON.stringify(sim(13.6, 23.1, sp, ss)).slice(0, 400));
