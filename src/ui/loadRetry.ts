/**
 * Stage 8.8-P2-R1：程式分塊（動態載入的 JS）下載失敗時自動重新整理。
 *
 * 公開網址實測（run 47304776401）：GitHub Pages 對分塊檔偶發回 503，例如 `assets/StarsproutVegetation-*.js`。
 * 瀏覽器得到「Failed to fetch dynamically imported module」後，畫面就停在「載入失敗」，玩家無法進入遊戲。
 * 瀏覽器會記住失敗的模組，同一頁重試 import 仍會失敗，所以改用整頁重新整理：
 *   - 最多自動重試 2 次（1.5 秒、4 秒後）；2 分鐘內的失敗累計，避免無限重整
 *   - 重試網址移除 &newgame=1，避免重新整理時又清掉剛建立的存檔
 *   - 用「重新整理」（location.reload），不用一般跳轉：WebKit 模擬實測（run 47315695176）一般跳轉會沿用
 *     記憶體快取裡的失敗結果，503 只發生 1 次也會連續失敗；重新整理會要求瀏覽器重新驗證子資源
 *   - 超過次數：保留錯誤訊息並顯示「重新載入」按鈕
 * 只處理「下載程式失敗」這一類錯誤；其他錯誤照原樣顯示。
 */
export const LOAD_RETRY_KEY = "starwish.loadRetry";
export const LOAD_RETRY_MAX = 2;
export const LOAD_RETRY_WINDOW_MS = 120_000;

/** Chrome／Safari／Firefox 的分塊下載失敗訊息，以及 Vite 預先載入失敗 */
export function isChunkLoadError(msg: string): boolean {
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading chunk [^ ]+ failed|Load failed/i.test(msg);
}

export function retryUrl(href: string): string {
  const u = new URL(href);
  u.searchParams.delete("newgame");
  return u.toString();
}

/** 這次失敗之後可以自動重試嗎？回傳第幾次重試（1 起算），不能重試回傳 0 */
export function nextRetry(prev: { n: number; at: number } | null, now: number): number {
  const n = prev && now - prev.at < LOAD_RETRY_WINDOW_MS ? prev.n : 0;
  return n < LOAD_RETRY_MAX ? n + 1 : 0;
}

export function readRetry(): { n: number; at: number } | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(LOAD_RETRY_KEY) ?? "null") as { n?: number; at?: number } | null;
    return v && typeof v.n === "number" && typeof v.at === "number" ? { n: v.n, at: v.at } : null;
  } catch {
    return null;
  }
}

export function writeRetry(n: number, at: number): void {
  try {
    window.sessionStorage.setItem(LOAD_RETRY_KEY, JSON.stringify({ n, at }));
  } catch {
    // 私密瀏覽等無法存取：只會少了次數上限的保護，按鈕仍可手動重試
  }
}

/** 先把網址換成不含 newgame 的版本，再整頁重新整理（重新驗證快取，不沿用失敗的分塊） */
export function reloadForRetry(): void {
  try {
    history.replaceState(history.state, "", retryUrl(location.href));
  } catch {
    // 換不了網址也照樣重新整理
  }
  location.reload();
}
