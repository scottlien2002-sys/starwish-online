/*
 * Stage 8.8-P2-R1：程式分塊下載重試（Service Worker，只管本預覽資料夾）
 *
 * 公開網址實測：GitHub Pages 偶發對 assets/*.js 回 503（部署後最常見）。
 *   - 開機分塊 503 → 「載入失敗」；WebKit 會記住失敗，重新整理也一樣失敗（run 47315695176／47329980067／47343919731）
 *   - Babylon 著色器分塊 503（default.fragment、decalFragment…）→ 錯誤被吞掉，畫面永遠停在「載入中…」
 * 在瀏覽器拿到結果之前先重試：同站 GET、路徑是 assets/*.js 或 *.css、回 5xx 或連線失敗 → 最多再試 3 次
 * （0.3、1、2.5 秒後，略過快取）。其他請求一律不經過這裡。不快取、不改內容。
 */
const SW_RETRY_WAITS = [300, 1000, 2500];

function swRetryMatches(url, origin) {
  return url.origin === origin && /\/assets\/[^/]+\.(js|css)$/.test(url.pathname);
}

async function swRetryFetch(req, doFetch, sleep) {
  for (let i = 0; ; i++) {
    try {
      const res = await doFetch(req, i === 0 ? undefined : { cache: "reload" });
      if (res.status < 500 || i >= SW_RETRY_WAITS.length) return res;
    } catch (err) {
      if (i >= SW_RETRY_WAITS.length) throw err;
    }
    await sleep(SW_RETRY_WAITS[i]);
  }
}

if (typeof self !== "undefined" && typeof self.addEventListener === "function" && typeof self.skipWaiting === "function") {
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
  self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET") return;
    if (!swRetryMatches(new URL(req.url), self.location.origin)) return;
    e.respondWith(swRetryFetch(req, (r, init) => fetch(r, init), (ms) => new Promise((ok) => setTimeout(ok, ms))));
  });
}

if (typeof module !== "undefined") module.exports = { swRetryMatches, swRetryFetch, SW_RETRY_WAITS };
