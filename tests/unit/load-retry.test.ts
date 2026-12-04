import { test } from "node:test";
import assert from "node:assert/strict";
import { LOAD_RETRY_MAX, LOAD_RETRY_WINDOW_MS, isChunkLoadError, nextRetry, retryUrl } from "../../src/ui/loadRetry.ts";

test("8.8-P2-R1 分塊下載失敗：辨識三種瀏覽器的訊息，其他錯誤不當成下載失敗", () => {
  assert.equal(isChunkLoadError("星願物語載入失敗：Failed to fetch dynamically imported module: https://x/assets/StarsproutVegetation-CzHhJmw4.js"), true);
  assert.equal(isChunkLoadError("Importing a module script failed."), true);
  assert.equal(isChunkLoadError("error loading dynamically imported module"), true);
  assert.equal(isChunkLoadError("無法連線多人伺服器（逾時 120 秒）"), false);
  assert.equal(isChunkLoadError("TypeError: x is undefined"), false);
});

test("8.8-P2-R1 自動重試：最多 2 次；2 分鐘後重新計算", () => {
  assert.equal(nextRetry(null, 0), 1);
  assert.equal(nextRetry({ n: 1, at: 0 }, 1000), 2);
  assert.equal(nextRetry({ n: LOAD_RETRY_MAX, at: 0 }, 1000), 0, "超過次數不再自動重整");
  assert.equal(nextRetry({ n: LOAD_RETRY_MAX, at: 0 }, LOAD_RETRY_WINDOW_MS + 1), 1);
});

test("8.8-P2-R1 重試網址：移除 newgame，其他參數保留", () => {
  const u = retryUrl("https://a.b/starwish-online/preview-stage88-p2r1/?play=world&quality=high&newgame=1&mp=1&server=wss://s/ws");
  assert.ok(!u.includes("newgame"));
  assert.ok(u.includes("quality=high") && u.includes("mp=1") && u.includes("play=world"));
});
