/**
 * Stage 8.8 Final R1（Claude D）：A 的兩項觀察（Final_Requests §3-1、§3-2）。
 *
 * §3-1：A 觀察「村莊裡「村莊裡伺服器的自身數值 mp、maxMp 是 0（原野、垃圾場是 40）」。
 * 原因：沒有戰鬥的地圖用 Room 的 statsOf，只送 7 項（沒有 mp、maxMp）；NetClient 缺值時當成 0。
 * 修正後村莊也送 9 項；換地圖前後魔力相同。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import { buildVegetation, VEG_HQ, VEG_LITE } from "../../src/maps/starsprout/vegetation.ts";
import { StarsproutTerrain } from "../../src/maps/starsprout/terrain.ts";
import { propExclusions } from "../../src/maps/starsprout/props.ts";

test("村莊的自身數值也帶魔力（mp／maxMp 與原野相同，不是 0）", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "村莊魔力", devMap: "village" } as never);
  try {
    await a.online();
    await a.until(() => !!a.c.self, 3000, "self stats");
    const p = srv.playerOf(a.c.characterId!)!;
    assert.ok(p.cs.maxMp > 0, "伺服器的角色本來就有魔力");
    assert.equal(a.c.self!.maxMp, p.cs.maxMp, "村莊 maxMp＝伺服器值");
    assert.equal(a.c.self!.mp, Math.floor(p.cs.mp), "村莊 mp＝伺服器值");
    // 伺服器端魔力改變時，村莊也會更新（statsDirty → ps）
    p.cs.mp = Math.max(0, p.cs.maxMp - 7);
    p.cs.statsDirty = true;
    await sleep(300);
    assert.equal(a.c.self!.mp, Math.floor(p.cs.mp), "村莊 mp 跟著伺服器更新");
  } finally {
    a.stop();
    await srv.stop();
  }
});

/**
 * §3-2：前端 Lite 用 VEG_LITE 建植被碰撞，伺服器固定用 VEG_HQ。實測兩者的碰撞完全相同（密度只影響草、花的外觀，不影響碰撞），
 * 所以原野的回拉不是這個原因。這個測試確保之後植被設定改動時，兩邊碰撞仍一致。
 */
test("原野植被碰撞：Lite 與 HQ 完全相同（前端 Lite 的移動預測與伺服器一致）", () => {
  const terrain = new StarsproutTerrain();
  const ex = propExclusions();
  const key = (c: unknown) => JSON.stringify(c);
  const hq = buildVegetation(terrain, VEG_HQ, undefined, ex).colliders.map(key);
  const lite = buildVegetation(terrain, VEG_LITE, undefined, ex).colliders.map(key);
  assert.ok(hq.length > 100, `有植被碰撞（${hq.length}）`);
  assert.deepEqual(lite, hq);
});
