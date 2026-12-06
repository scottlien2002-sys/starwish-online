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

/** quantizeLegal 的統計（伺服器 /metrics 用；只計數，不影響結果） */
export const quantizeStats = { calls: 0, rounded: 0, neighbor: 0, wideNeighbor: 0, layerOnly: 0, layerRejected: 0, reachRejected: 0, none: 0 };

/** 量化調整的位置與量化前位置的差距容許值（resolve 的推開誤差） */
const REACH_EPS = 0.001;

/**
 * 伺服器每 tick 把位置量化到公分（傳給客戶端的就是這個值，客戶端從它重播）。
 *
 * Stage 8.8 診斷（D，86e742c0）：單純四捨五入會把貼著碰撞邊緣的合法位置推進 0.5 公分到不合法區域，伺服器接著整 tick 退回
 * → 改成：四捨五入的點不合法時，改用相鄰公分格點中最近的合法點。
 *
 * Stage 8.8-P3-D2（B 的診斷 bd48b0d 建議 1）：只檢查「合法站立」不夠。星芽村的高台、石階邊緣沒有碰撞物，只靠
 * 「高度差 > 0.35 m 不能走」擋住，合法格點可能在邊緣另一側（瞬間上下 2 m 高台），客戶端預測還在原本那一層 → 1～1.3 m 拉回。
 * 地圖有台階規則（map.maxStep，目前只有星芽村）時，候選格點要通過：
 *   1. 合法站立：map.legal（不變）
 *   2. 同一高度層：|ground(候選) − ground(量化前)| ≤ map.maxStep
 *   3. 合法移動：從量化前位置用地圖自己的移動解算 resolve 走到候選點，必須到得了（誤差 ≤ 1 mm）
 * 候選順序：四捨五入點 → 2×2 相鄰格點 → 4×4 格點（最遠約 2.1 cm），每一圈依距離排序。
 * 安全處理：
 *   - 沒有格點同時通過 1～3 → 改取最近的「1＋2」格點（同一高度層、合法站立；不會跨層）
 *   - 仍然沒有 → 回傳 null，呼叫端退回這個 tick 開始的位置（原本的退回規則；那個位置已是同一層的合法公分格點）
 *   - 量化前位置本身不合法 → 照舊四捨五入，交給呼叫端的不合法退回（行為不變）
 * 沒有台階規則的地圖（原野、垃圾場）：與 86e742c0 完全相同。
 */
export function quantizeLegal(
  x: number,
  z: number,
  map: Pick<MapAuthority, "legal"> & Partial<Pick<MapAuthority, "resolve" | "ground" | "maxStep">>,
): { x: number; z: number } | null {
  quantizeStats.calls++;
  const rx = Math.round(x * 100) / 100;
  const rz = Math.round(z * 100) / 100;
  if (!map.legal(x, z)) return { x: rx, z: rz };
  const layered = map.maxStep !== undefined && !!map.ground;
  const h0 = layered ? map.ground!(x, z) : 0;
  const sameLayer = (cx: number, cz: number): boolean => {
    if (!layered || Math.abs(map.ground!(cx, cz) - h0) <= map.maxStep!) return true;
    quantizeStats.layerRejected++;
    return false;
  };
  const reachable = (cx: number, cz: number): boolean => {
    if (!layered || !map.resolve || (cx === x && cz === z)) return true;
    const r = map.resolve(x, z, cx, cz);
    if (Math.abs(r.x - cx) <= REACH_EPS && Math.abs(r.z - cz) <= REACH_EPS) return true;
    quantizeStats.reachRejected++;
    return false;
  };
  const fx = Math.floor(x * 100), fz = Math.floor(z * 100);
  const grid = (lo: number, hi: number, skipInner: boolean) => {
    const cand: { x: number; z: number; d: number }[] = [];
    for (let i = lo; i <= hi; i++) for (let j = lo; j <= hi; j++) {
      if (skipInner && i >= 0 && i <= 1 && j >= 0 && j <= 1) continue;
      const cx = (fx + i) / 100, cz = (fz + j) / 100;
      if (cx === rx && cz === rz) continue;
      cand.push({ x: cx, z: cz, d: Math.hypot(cx - x, cz - z) });
    }
    return cand.sort((a, b) => a.d - b.d);
  };
  let layerOnly: { x: number; z: number } | null = null;
  const pass = (cx: number, cz: number): boolean => {
    if (!map.legal(cx, cz) || !sameLayer(cx, cz)) return false;
    if (reachable(cx, cz)) return true;
    layerOnly ??= { x: cx, z: cz };
    return false;
  };
  if (pass(rx, rz)) {
    quantizeStats.rounded++;
    return { x: rx, z: rz };
  }
  for (const c of grid(0, 1, false)) if (pass(c.x, c.z)) {
    quantizeStats.neighbor++;
    return { x: c.x, z: c.z };
  }
  if (!layered) {
    quantizeStats.none++;
    return null; // 86e742c0 的行為：2×2 都不合法 → 退回
  }
  for (const c of grid(-1, 2, true)) if (pass(c.x, c.z)) {
    quantizeStats.wideNeighbor++;
    return { x: c.x, z: c.z };
  }
  if (layerOnly) {
    quantizeStats.layerOnly++;
    return layerOnly;
  }
  quantizeStats.none++;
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
