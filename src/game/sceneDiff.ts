// 場景資源名稱比對（E2E 診斷用，純邏輯）。
// 用在「切換畫質後貼圖／材質數沒有累積」：整個場景的材質數會被怪物自己的暫時材質影響
// （星露啵啵受擊、死亡、重生時星星變暗，每隻最多 1 個 `BoboV38RGame_StarDim_*`，恢復後釋放），
// 那不是切換畫質造成的，要分開計算並把名稱記下來。

export interface NameDiff {
  added: string[];
  removed: string[];
}

/** 以「名稱＋數量」比對（同名的多個也算），回傳多出來與少掉的名稱；各自最多列 `limit` 個 */
export function diffNames(before: readonly string[], after: readonly string[], limit = 12): NameDiff {
  const count = new Map<string, number>();
  for (const n of before) count.set(n, (count.get(n) ?? 0) + 1);
  const added: string[] = [];
  for (const n of after) {
    const c = count.get(n) ?? 0;
    if (c > 0) count.set(n, c - 1);
    else added.push(n);
  }
  const removed: string[] = [];
  for (const [n, c] of count) for (let i = 0; i < c; i++) removed.push(n);
  return { added: added.slice(0, limit), removed: removed.slice(0, limit) };
}

/** 怪物自己的暫時材質（每隻最多 1 個、狀態恢復就釋放；見 BoboV38RVisual.setStarBright） */
export function isMonsterTempMaterial(name: string): boolean {
  return name.startsWith("BoboV38RGame_StarDim_");
}
