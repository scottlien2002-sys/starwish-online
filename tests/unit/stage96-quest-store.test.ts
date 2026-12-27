import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../../multiplayer/server/persistence/Store.ts";
import { runQuestStoreContract } from "../../multiplayer/tests/quest-store-contract.ts";

/**
 * Stage 9.6 第 4 段（資料層）：任務狀態與領獎在伺服器的儲存操作——記憶體版。
 * PostgreSQL 版跑同一份檢查（multiplayer/tests/pg.test.ts，只有 CI 有資料庫）。
 */
test("任務資料層（記憶體版）：任務狀態存檔帶工作階段鎖；領獎是一次寫入（金幣、藥水、裝備、任務狀態）、冪等、放不下不記帳", async () => {
  const r = await runQuestStoreContract(new MemoryStore("test"), "mem");
  assert.deepEqual(r, { gold: 0, hp: 5, mp: 2, equips: 2, drops: 2, quests: { active: { m05: [0] }, done: ["m01", "m02", "m03", "m04"] } });
});
