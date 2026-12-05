/**
 * Stage 8.8-P2-R1：程式分塊（動態載入的 JS）下載失敗時自動重新整理。
 *
 * 公開網址實測（run 47304776401）：GitHub Pages 對分塊檔偶發回 503，例如 `assets/StarsproutVegetation-*.js`。
 * 瀏覽器得到「Failed to fetch dynamically imported module」後，畫面就停在「載入失敗」，玩家無法進入遊戲。
 * 瀏覽器會記住失敗的模組，同一頁重試 import 仍會失敗，所以改用整頁重新整理：
 *   - 最多自動重試 2 次（1.5 秒、4 秒後）；2 分鐘內的失敗累計，避免無限重整
 *   - 重試網址移除 &newgame=1，避免重新整理時又清掉剛建立的存檔
 *   - 用「重新整理」（location.reload），不用一般跳轉：WebKit 模擬實測（run 47315695176）一般跳轉會沿用
 *     記憶體快取裡的失敗結果，503 只發生 1 次也會連續失敗
 *   - 第 2 輪實測（run 47329980067）：WebKit 連 location.reload 也沿用失敗結果、不重新下載。
 *     所以重新整理前先用 fetch 重新驗證這一頁載過的程式分塊（cache:"no-cache"：正常的分塊只回 304，
 *     失敗的那個重新下載），把記憶體快取裡失敗的那筆換掉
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

/** 錯誤訊息裡的分塊網址（Chrome／Firefox 會附；Safari 不附） */
export function chunkUrlFromMessage(msg: string): string | null {
  const m = /(https?:\/\/\S+?\.js)\b/.exec(msg);
  return m?.[1] ?? null;
}

/** 要重新驗證的分塊：訊息有網址就只驗那個；否則用這一頁載過的同站 assets/*.js（Resource Timing） */
export function chunkCandidates(msg: string, resourceNames: string[], origin: string): string[] {
  const one = chunkUrlFromMessage(msg);
  if (one) return [one];
  const out = new Set<string>();
  for (const n of resourceNames) {
    if (n.startsWith(origin) && /\/assets\/[^/?#]+\.js(\?|#|$)/.test(n)) out.add(n);
  }
  return [...out];
}

/** 重新驗證分塊（同時最多 8 個、最多等 8 秒）；回傳嘗試的數量 */
export async function revalidateChunks(msg: string): Promise<number> {
  let names: string[] = [];
  try {
    names = performance.getEntriesByType("resource").map((e) => e.name);
  } catch {
    names = [];
  }
  const urls = chunkCandidates(msg, names, location.origin);
  let i = 0;
  const worker = async (): Promise<void> => {
    while (i < urls.length) {
      const u = urls[i++];
      if (!u) break;
      try {
        await fetch(u, { cache: "no-cache", credentials: "same-origin" });
      } catch {
        // 這次也失敗就算了，重新整理後會再試一次
      }
    }
  };
  await Promise.race([Promise.all(Array.from({ length: 8 }, worker)), new Promise((r) => setTimeout(r, 8000))]);
  // P2-R2：WebKit 的失敗分塊不在 Resource Timing 裡 → 另外用分塊清單找出沒載到的，重新下載
  const missing = await refreshMissingChunks().catch(() => 0);
  return urls.length + missing;
}

/**
 * P2-R2：同一頁重新載入失敗的分塊（不重新整理）。
 * WebKit 實驗室（本機伺服器真的回 503，不經 Playwright 攔截；run 47451456186、47452700414）：
 *   - 同一頁再 import 一次 → 成功（WebKit 沒有把失敗記在模組表裡）
 *   - 腳本呼叫 location.reload 後，WebKit 沒有重新下載那個分塊，又失敗
 * Chromium 則相反：同一頁的失敗會被記住，要重新整理才行 → 先在同一頁重試，不行再交給 fail() 的重新整理。
 * 失敗的模組圖不會執行任何模組，所以重試不會重複執行程式。只重試「下載程式失敗」這類錯誤。
 */
export const IMPORT_RETRY_WAITS = [1000, 2500];

/**
 * 第 2 輪實驗（run 47454067171）：只重新 import 上層模組也不夠，WebKit 不會重新下載失敗的子分塊；
 * 先用 fetch（略過快取）把「該載卻沒載到」的分塊重新下載一次（run 47452700414：這樣之後就能載入），再重試。
 * key：Vite 分塊清單裡的原始碼路徑（例如 "src/game/VillageGame.ts"），用來找出這次 import 需要的分塊。
 */
export async function importRetry<T>(
  load: () => Promise<T>,
  onRetry?: (n: number) => void,
  key?: string,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  refresh: (seeds?: string[]) => Promise<number> = refreshMissingChunks,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const wait = IMPORT_RETRY_WAITS[i];
      if (wait === undefined || !isChunkLoadError(msg)) throw e;
      console.warn("[import-retry]", i + 1, msg);
      onRetry?.(i + 1);
      const t0 = Date.now();
      const n = await refresh(key ? [key] : undefined).catch(() => 0);
      console.warn("[import-retry] refreshed", n, "chunks in", Date.now() - t0, "ms");
      await sleep(Math.max(0, wait - (Date.now() - t0)));
    }
  }
}

export type ChunkManifest = Record<string, { file: string; imports?: string[]; dynamicImports?: string[] }>;

/** 資源網址 → 建置輸出的相對路徑（"assets/x.js"）；不是本站分塊回 null */
export function chunkPathOf(url: string): string | null {
  const m = /\/(assets\/[^/?#]+\.js)(?:[?#]|$)/.exec(url);
  return m?.[1] ?? null;
}

/**
 * 找出「該載卻沒載到」的分塊。
 * - seeds（原始碼路徑）：這些模組的靜態相依（遞迴）中，還沒成功載入的
 * - 沒有 seeds：已載入的分塊所直接引用（靜態＋動態）、但還沒成功載入的（著色器等延遲載入的分塊也在內）
 * loaded：已成功下載的分塊（Resource Timing；WebKit 不記錄失敗的下載，所以失敗的那個一定不在裡面）
 */
export function missingChunks(man: ChunkManifest, loaded: Set<string>, seeds?: string[], cap = 600): string[] {
  const out = new Set<string>();
  const add = (k: string): void => {
    const f = man[k]?.file;
    if (f && f.endsWith(".js") && !loaded.has(f)) out.add(f);
  };
  if (seeds?.length) {
    const seen = new Set<string>();
    const stack = [...seeds];
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k) || !man[k]) continue;
      seen.add(k);
      add(k);
      for (const d of man[k]?.imports ?? []) stack.push(d);
    }
  } else {
    for (const v of Object.values(man)) {
      if (!loaded.has(v.file)) continue;
      for (const d of [...(v.imports ?? []), ...(v.dynamicImports ?? [])]) add(d);
    }
  }
  return [...out].slice(0, cap);
}

/** 分塊清單與本頁是不是同一次建置：本頁成功載入的分塊至少有一個在清單裡（本頁還沒載入任何分塊時視為同一版） */
export function sameBuild(man: ChunkManifest, loaded: Set<string>): boolean {
  if (loaded.size === 0) return true;
  for (const v of Object.values(man)) if (loaded.has(v.file)) return true;
  return false;
}

let manifestP: Promise<ChunkManifest | null> | null = null;
function loadManifest(): Promise<ChunkManifest | null> {
  manifestP ??= fetch(new URL("./chunk-manifest.json", document.baseURI).toString(), { cache: "no-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<ChunkManifest>) : null))
    .catch(() => null);
  return manifestP;
}

/** 重新下載「該載卻沒載到」的分塊（略過快取，同時 8 個，最多等 10 秒）；回傳數量 */
export async function refreshMissingChunks(seeds?: string[]): Promise<number> {
  const man = await loadManifest();
  if (!man) return 0;
  const loaded = new Set<string>();
  try {
    for (const e of performance.getEntriesByType("resource") as PerformanceResourceTiming[]) {
      // 只算「當成程式載入且成功」的：fetch 產生的紀錄（包含我們自己的重新下載）不算；
      // 有 responseStatus 的瀏覽器（Chromium）排除 4xx／5xx（WebKit 不記錄失敗的程式載入）
      if (e.initiatorType === "fetch") continue;
      const st = (e as PerformanceResourceTiming & { responseStatus?: number }).responseStatus;
      if (typeof st === "number" && st >= 400) continue;
      const p = chunkPathOf(e.name);
      if (p) loaded.add(p);
    }
  } catch {
    // 沒有 Resource Timing：全部當成沒載到（seeds 模式下仍有上限）
  }
  // 已部署新版（清單裡完全沒有本頁載過的分塊）：不要下載新版分塊混用，直接交給重新整理換成新版
  if (!sameBuild(man, loaded)) {
    console.warn("[load-retry] chunk manifest is from a newer build; reload instead of mixing versions");
    return 0;
  }
  const files = missingChunks(man, loaded, seeds);
  let i = 0;
  const worker = async (): Promise<void> => {
    while (i < files.length) {
      const f = files[i++];
      if (!f) break;
      try {
        // no-cache：有快取的正常分塊只回 304（不重新下載內容）；失敗的那個沒有快取，會完整重新下載
        await fetch(new URL(f, document.baseURI).toString(), { cache: "no-cache", credentials: "same-origin" });
      } catch {
        // 這次也失敗：交給下一次重試或重新整理
      }
    }
  };
  await Promise.race([Promise.all(Array.from({ length: 8 }, worker)), new Promise((r) => setTimeout(r, 10000))]);
  return files.length;
}
