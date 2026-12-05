import { test } from "node:test";
import assert from "node:assert/strict";
import { LOAD_RETRY_MAX, LOAD_RETRY_WINDOW_MS, chunkCandidates, isChunkLoadError, nextRetry, retryUrl } from "../../src/ui/loadRetry.ts";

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

test("8.8-P2-R1 重新驗證的分塊：訊息有網址只驗那個；Safari 沒網址就用本頁載過的同站 assets/*.js", () => {
  const o = "https://a.github.io";
  const one = chunkCandidates("Failed to fetch dynamically imported module: https://a.github.io/s/preview-x/assets/StarsproutVegetation-CzHhJmw4.js", [], o);
  assert.deepEqual(one, ["https://a.github.io/s/preview-x/assets/StarsproutVegetation-CzHhJmw4.js"]);
  const many = chunkCandidates("Importing a module script failed.", [
    "https://a.github.io/s/preview-x/assets/core-B.js",
    "https://a.github.io/s/preview-x/assets/core-B.js",
    "https://a.github.io/s/preview-x/assets/env_hq.glb",
    "https://a.github.io/s/preview-x/assets/sub/x.js",
    "https://cdn.other.com/assets/y.js",
    "https://a.github.io/s/preview-x/index.html",
  ], o);
  assert.deepEqual(many, ["https://a.github.io/s/preview-x/assets/core-B.js"]);
});

test("P2-R2 同一頁重試分塊：下載失敗才重試，最多 2 次；其他錯誤直接丟出", async () => {
  const { importRetry, IMPORT_RETRY_WAITS } = await import("../../src/ui/loadRetry.ts");
  const noSleep = async () => {};
  const refreshed: (string[] | undefined)[] = [];
  const noRefresh = async (seeds?: string[]) => { refreshed.push(seeds); return 0; };
  let n = 0;
  const seen: number[] = [];
  const v = await importRetry(async () => { if (n++ < 2) throw new TypeError("Importing a module script failed."); return 7; }, (k) => seen.push(k), "src/x.ts", noSleep, noRefresh);
  assert.equal(v, 7);
  assert.deepEqual(seen, [1, 2]);
  n = 0;
  await assert.rejects(importRetry(async () => { n++; throw new TypeError("Failed to fetch dynamically imported module: https://x/a.js"); }, undefined, undefined, noSleep, noRefresh));
  assert.equal(n, IMPORT_RETRY_WAITS.length + 1, "不無限重試");
  n = 0;
  await assert.rejects(importRetry(async () => { n++; throw new Error("x is undefined"); }, undefined, undefined, noSleep, noRefresh));
  assert.equal(n, 1, "不是下載失敗就不重試");
});

test("P2-R2 找出沒載到的分塊：指定模組的靜態相依（遞迴）；不指定時找已載入分塊引用的", async () => {
  const { missingChunks, chunkPathOf } = await import("../../src/ui/loadRetry.ts");
  const man = {
    "src/game/VillageGame.ts": { file: "assets/VillageGame-a.js", imports: ["_shared-b.js", "src/veg.ts"], dynamicImports: ["src/art.ts"] },
    "_shared-b.js": { file: "assets/shared-b.js", imports: ["_babylon.js"] },
    "src/veg.ts": { file: "assets/StarsproutVegetation-c.js" },
    "_babylon.js": { file: "assets/babylon-d.js" },
    "src/art.ts": { file: "assets/Art-e.js" },
    "style.css": { file: "assets/index-f.css" },
  };
  const loaded = new Set(["assets/VillageGame-a.js", "assets/shared-b.js", "assets/babylon-d.js"]);
  assert.deepEqual(missingChunks(man, loaded, ["src/game/VillageGame.ts"]), ["assets/StarsproutVegetation-c.js"]);
  assert.deepEqual(missingChunks(man, loaded).sort(), ["assets/Art-e.js", "assets/StarsproutVegetation-c.js"]);
  assert.deepEqual(missingChunks(man, loaded, ["src/nope.ts"]), []);
  assert.equal(chunkPathOf("https://a.github.io/s/preview-x/assets/StarsproutVegetation-CzHhJmw4.js"), "assets/StarsproutVegetation-CzHhJmw4.js");
  assert.equal(chunkPathOf("https://a.github.io/s/preview-x/assets/env.glb"), null);
});

test("P2-R2 新舊版不混用：清單裡沒有本頁載過的分塊＝已部署新版 → 不下載，交給重新整理", async () => {
  const { sameBuild } = await import("../../src/ui/loadRetry.ts");
  const man = { "src/a.ts": { file: "assets/a-NEW.js" }, "src/b.ts": { file: "assets/b-NEW.js" } };
  assert.equal(sameBuild(man, new Set(["assets/a-OLD.js", "assets/b-OLD.js"])), false);
  assert.equal(sameBuild(man, new Set(["assets/a-NEW.js"])), true);
  assert.equal(sameBuild(man, new Set()), true);
});
