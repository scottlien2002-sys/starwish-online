/**
 * Stage 8.7（Claude D）：星廢垃圾場「獨立測試場景」jytest 的地形（伺服器與客戶端預測共用）。
 * 不是正式地圖：80 × 80 m 平地＋3 塊測試岩石。正式垃圾場地圖（Claude B 開發中）完成後換成 B 的地形、碰撞與出生區。
 */
export const JY_ARENA = Object.freeze({
  half: 40,
  margin: 1,
  rocks: Object.freeze([
    Object.freeze({ x: -6, z: 4, r: 1.2 }),
    Object.freeze({ x: 8, z: -10, r: 1.5 }),
    Object.freeze({ x: 20, z: 18, r: 2.0 }),
  ]),
  /** 玩家出生點（場景南側） */
  playerSpawn: Object.freeze({ x: 0, z: -30, yaw: 0 }),
});

/** 場景內（邊界內縮 margin）＝可行走 */
export function jyWalkable(x: number, z: number): boolean {
  const lim = JY_ARENA.half - JY_ARENA.margin;
  return Math.abs(x) <= lim && Math.abs(z) <= lim;
}
