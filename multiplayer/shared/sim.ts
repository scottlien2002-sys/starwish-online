/**
 * 一步移動模擬（伺服器權威計算與客戶端預測共用同一個函式，保證結果一致）。
 * 規則與單機版 VillageGame／StarsproutGame 每幀移動相同：
 *   速度 = MOVE_SPEED × 推動量；推動量 ≤ 0.05 不移動；碰撞用地圖原本的解算函式；朝移動方向平滑轉身。
 */
import { turnTowards } from "../../src/actors/movement.ts";
import { MOVE_DEADZONE, MOVE_SPEED, STEP, TURN_SHARPNESS } from "./constants.ts";
import { ANIM, dequantizeDir, type AnimCode } from "./protocol.ts";
import type { MapAuthority } from "./maps.ts";

export interface MoveState {
  x: number;
  z: number;
  yaw: number;
  /** 這一步實際移動速度（公尺／秒） */
  speed: number;
  anim: AnimCode;
}

export function stepMove(s: MoveState, qx: number, qz: number, map: MapAuthority): void {
  const d = dequantizeDir(qx, qz);
  const amt = Math.min(1, Math.hypot(d.x, d.z));
  if (amt <= MOVE_DEADZONE) {
    s.speed = 0;
    s.anim = ANIM.Idle;
    return;
  }
  const ux = d.x / amt;
  const uz = d.z / amt;
  const dist = MOVE_SPEED * amt * STEP;
  let r = map.resolve(s.x, s.z, s.x + ux * dist, s.z + uz * dist);
  // Stage 8.8 診斷（D）：碰撞解算偶爾停在 legal() 不承認的位置（貼牆滑動時）。伺服器原本在 tick 結束才檢查、整 tick 退回，
  // 客戶端預測沒有這一步 → 貼牆走時伺服器卡住、客戶端繼續滑，延遲越大拉回越多（CI 1～1.8 m）。改成每一步就檢查，兩邊一致。
  if (!map.legal(r.x, r.z) && map.legal(s.x, s.z)) r = { x: s.x, z: s.z };
  s.speed = Math.hypot(r.x - s.x, r.z - s.z) / STEP;
  s.x = r.x;
  s.z = r.z;
  // 朝向正規化到 (-π, π]，避免長時間轉圈後數值無限增大（伺服器與客戶端同一步驟，結果一致）
  const y = turnTowards(s.yaw, ux, uz, TURN_SHARPNESS, STEP);
  s.yaw = Math.atan2(Math.sin(y), Math.cos(y));
  s.anim = s.speed > 0.05 ? ANIM.Run : ANIM.Idle;
}

/**
 * 伺服器每 tick 把位置量化到公分（傳給客戶端的就是這個值，客戶端從它重播）。
 * Stage 8.8 診斷（D）：單純四捨五入會把貼著碰撞邊緣的合法位置推進 0.5 公分到不合法區域，伺服器接著整 tick 退回 → 貼牆卡住。
 * 改成：四捨五入的點不合法時，改用相鄰公分格點中最近的合法點；都不合法才回傳 null（呼叫端照舊退回）。
 */
export function quantizeLegal(x: number, z: number, map: Pick<MapAuthority, "legal">): { x: number; z: number } | null {
  const rx = Math.round(x * 100) / 100;
  const rz = Math.round(z * 100) / 100;
  if (map.legal(rx, rz) || !map.legal(x, z)) return { x: rx, z: rz };
  const xs = [Math.floor(x * 100) / 100, Math.ceil(x * 100) / 100];
  const zs = [Math.floor(z * 100) / 100, Math.ceil(z * 100) / 100];
  const cand: { x: number; z: number; d: number }[] = [];
  for (const cx of xs) for (const cz of zs) cand.push({ x: cx, z: cz, d: Math.hypot(cx - x, cz - z) });
  cand.sort((a, b) => a.d - b.d);
  for (const c of cand) if (map.legal(c.x, c.z)) return { x: c.x, z: c.z };
  return null;
}

/** 把同方向的連續步驟壓成 [qx, qz, n] */
export function runLength(steps: readonly [number, number][]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const [x, z] of steps) {
    const last = out[out.length - 1];
    if (last && last[0] === x && last[1] === z && last[2] < 255) last[2]++;
    else out.push([x, z, 1]);
  }
  return out;
}
