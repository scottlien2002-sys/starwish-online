/**
 * Stage 9.6 第 3 段：HUD 任務追蹤的文字（純函式）。
 * 視窗操作（點追蹤區、橫幅、領獎）要有 DOM：本機用打包的測試頁檢查（QA_REPORT），遊戲裡由裝備 E2E 檢查。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { QUEST_BANNER_ARM_MS, QUEST_BANNER_SHOW_MS, questHudLines } from "../../src/ui/QuestHud.ts";
import { resolveQuests, questTracker, syncQuests, questEvent, claimQuest, type QuestState } from "../../src/quests/questRules.ts";
import { QUEST_NAMES } from "../../src/quests/localQuests.ts";
import rawQuests from "../../src/config/quests.json" with { type: "json" };

const cfg = resolveQuests("test", rawQuests as never);
const ctx = (level: number) => ({ level, worn: 0, map: "village" });

test("追蹤區：進行中的主線顯示〔主線〕名稱＋還沒完成的目標", () => {
  const st: QuestState = { active: {}, done: [] };
  syncQuests(cfg, st, ctx(1));
  const l = questHudLines(questTracker(cfg, st, QUEST_NAMES, 1)[0]);
  assert.deepEqual(l, { title: "〔主線〕星願商會的招呼", text: "和商會掌櫃說話", claimable: false });
});

test("追蹤區：目標都完成 → 第二行是「點一下領取獎勵」", () => {
  const st: QuestState = { active: {}, done: [] };
  syncQuests(cfg, st, ctx(1));
  questEvent(cfg, st, { type: "talk", npc: "guild" });
  const l = questHudLines(questTracker(cfg, st, QUEST_NAMES, 1)[0]);
  assert.equal(l?.claimable, true);
  assert.equal(l?.text, "點一下領取獎勵");
});

test("追蹤區：打怪進度照任務狀態顯示（星露啵啵 3/5）", () => {
  const st: QuestState = { active: {}, done: [] };
  syncQuests(cfg, st, ctx(1));
  questEvent(cfg, st, { type: "talk", npc: "guild" });
  assert.equal(claimQuest(cfg, st, "m01", ctx(1), () => null).ok, true);
  for (let i = 0; i < 3; i++) questEvent(cfg, st, { type: "kill", monster: "star_dew_bobo" });
  const l = questHudLines(questTracker(cfg, st, QUEST_NAMES, 1)[0]);
  assert.equal(l?.title, "〔主線〕第一場戰鬥");
  assert.match(l?.text ?? "", /星露啵啵 3\/5/);
});

test("追蹤區：沒有進行中的任務、下一個主線等級還沒到 → 顯示要幾級；都做完 → 不顯示", () => {
  assert.deepEqual(questHudLines(undefined, { title: "苔角獸出沒", minLevel: 2 }), { title: "〔主線〕苔角獸出沒", text: "等級到 Lv.2 開放", claimable: false });
  assert.equal(questHudLines(undefined, null), null);
  assert.equal(questHudLines(undefined), null);
});

test("完成橫幅：1.5 秒後才可以點、8 秒後收起（計畫書第 4 節）", () => {
  assert.equal(QUEST_BANNER_ARM_MS, 1500);
  assert.ok(QUEST_BANNER_SHOW_MS > QUEST_BANNER_ARM_MS + 3000);
});
