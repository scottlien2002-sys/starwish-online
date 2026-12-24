import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../../multiplayer/server/persistence/Store.ts";
import { runEquipStoreContract } from "../../multiplayer/tests/equip-store-contract.ts";

/**
 * Stage 9.4c（第 1 段，資料層）：裝備在伺服器的儲存操作——記憶體版。
 * PostgreSQL 版跑同一份檢查（multiplayer/tests/pg.test.ts，只有 CI 有資料庫）。這一段還沒有接任何伺服器指令。
 */
test("裝備資料層（記憶體版）：購買、掉落撿取、鑑定一次、出售、背包上限、冪等、紀錄分開", async () => {
  const r = await runEquipStoreContract(new MemoryStore("test"), "mem");
  assert.deepEqual(r, { gold: 225, equips: 3, drops: 2, appraisals: 1 });
});
