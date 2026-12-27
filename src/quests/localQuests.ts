/**
 * Stage 9.6 第 2 段：單機的任務（進度在角色存檔；純邏輯，不依賴畫面）。
 * 多人模式的任務要等伺服器那一段（PLAN_9_6_QUESTS.md 第 4 段）——多人模式不建立這個物件。
 *
 * 遊戲端在事情發生時呼叫 kill／talk／bought／sync；獎勵由 host.give 發放（WorldSession：經驗、金幣、藥水、裝備）。
 * 畫面用 view()（任務面板）與 tracker()（HUD 追蹤）；進度變化用 on() 訂閱（提示文字）。
 */
import { MONSTER_DEFINITIONS } from "../config/monsters.ts";
import { MAP_NAME, type MapId } from "../core/gameSave.ts";
import { NPC_SPOTS } from "../maps/village/layout.ts";
import { credit, type WalletState } from "../economy/wallet.ts";
import { gainExp, type Progress } from "../core/progression.ts";
import {
  claimQuest, findQuest, objectiveNeed, objectiveText, questComplete, questEvent, questNpcMarks, questTracker, syncQuests,
  type QuestCfg, type QuestChange, type QuestContext, type QuestDef, type QuestEvent, type QuestFail, type QuestNames, type QuestReward, type QuestState, type QuestTrackerLine,
} from "./questRules.ts";

/** 星廢垃圾場怪物的名稱（已定案的名稱；原野的在 MONSTER_DEFINITIONS）。單元測試會和垃圾場的地圖資料比對 */
export const JUNKYARD_MONSTER_NAME: Readonly<Record<string, string>> = Object.freeze({
  junk_slime: "垃圾史萊姆", tin_soldier: "鐵罐機兵", scrap_hound: "廢材獵犬", recycle_drone: "回收無人機", junk_giant: "垃圾堆巨人", scrap_mantis: "廢鐵鐮螂", scrap_mech_king: "廢棄機甲王",
});

export const QUEST_NAMES: QuestNames = Object.freeze({
  monster: (id: string) => MONSTER_DEFINITIONS.find((m) => m.monsterId === id)?.name ?? JUNKYARD_MONSTER_NAME[id] ?? id,
  npc: (id: string) => (NPC_SPOTS.find((n) => n.id === id)?.name ?? id).replace("（鍛造台旁）", ""),
  map: (id: string) => MAP_NAME[id as MapId] ?? id,
});

/** 獎勵放不放得下：裝備背包的空位、藥水的持有上限（放不下 → 不能領，任務留在可領取） */
export function questRewardRoom(r: QuestReward, equipFree: number, consumables: Readonly<Record<string, number>>, maxStack: number): "bag_full" | "stack_full" | null {
  if ((r.equip?.length ?? 0) > equipFree) return "bag_full";
  for (const i of r.items ?? []) if ((consumables[i.id] ?? 0) + i.n > maxStack) return "stack_full";
  return null;
}

/**
 * 把任務獎勵寫進單機存檔：金幣（同一個任務只入帳一次，金幣紀錄的種類是 questReward）、藥水、未鑑定的裝備、經驗（最後給）。
 * 回傳升了幾級（升級時魔力回滿；生命由遊戲畫面處理）。
 */
export function giveQuestRewardToSave(
  r: QuestReward,
  questId: string,
  t: { wallet: WalletState; consumables: Record<string, number>; character: Progress & { mp: number | null }; addEquip(def: string, source: string): void },
  now = Date.now(),
): number {
  if (r.gold) credit(t.wallet, `quest:${questId}`, "questReward", r.gold, questId, now);
  for (const i of r.items ?? []) t.consumables[i.id] = (t.consumables[i.id] ?? 0) + i.n;
  for (const e of r.equip ?? []) t.addEquip(e, `quest:${questId}`);
  if (!r.exp) return 0;
  const ups = gainExp(t.character, r.exp);
  if (ups > 0) t.character.mp = null;
  return ups;
}

export interface LocalQuestHost {
  level(): number;
  /** 身上穿著幾件裝備 */
  worn(): number;
  map(): string;
  /** 獎勵放不放得下（裝備背包、藥水持有上限）；null＝可以 */
  room(reward: QuestReward): "bag_full" | "stack_full" | null;
  /** 發放獎勵（經驗、金幣、藥水、裝備）。questId 用來讓金幣入帳只發生一次 */
  give(reward: QuestReward, questId: string): void;
  /** 任務狀態變了（存檔） */
  changed(): void;
  itemName(id: string): string;
  equipName(id: string): string;
}

export type QuestNotice =
  | { kind: "accepted"; id: string; title: string }
  | { kind: "progress"; id: string; title: string; text: string; completed: boolean }
  | { kind: "claimed"; id: string; title: string; reward: string }
  /** 只有多人模式會發（伺服器拒絕領取；單機的領取當下就有結果） */
  | { kind: "failed"; id: string; title: string; message: string };

export interface QuestView {
  id: string;
  line: "main" | "side";
  chapter: number;
  title: string;
  text: string;
  objectives: { text: string; now: number; need: number; done: boolean }[];
  reward: string;
  claimable: boolean;
}

export class LocalQuests {
  readonly cfg: QuestCfg;
  readonly state: QuestState;
  private readonly host: LocalQuestHost;
  private readonly listeners: ((n: QuestNotice) => void)[] = [];
  /** 這個頁面累計（測試與診斷用） */
  readonly stats = { accepted: 0, progress: 0, claimed: 0 };

  constructor(cfg: QuestCfg, state: QuestState, host: LocalQuestHost) {
    this.cfg = cfg;
    this.state = state;
    this.host = host;
  }

  /** 有沒有任務內容（正式設定是空的 → 沒有任務，畫面不顯示任務分頁） */
  get enabled(): boolean {
    return this.cfg.quests.length > 0;
  }

  on(fn: (n: QuestNotice) => void): void {
    this.listeners.push(fn);
  }

  private emit(n: QuestNotice): void {
    for (const fn of this.listeners) fn(n);
  }

  private ctx(): QuestContext {
    return { level: this.host.level(), worn: this.host.worn(), map: this.host.map() };
  }

  private report(accepted: readonly string[], changes: readonly QuestChange[]): void {
    for (const id of accepted) {
      const def = findQuest(this.cfg, id);
      if (!def) continue;
      this.stats.accepted++;
      this.emit({ kind: "accepted", id, title: def.title });
    }
    for (const c of changes) {
      const def = findQuest(this.cfg, c.quest);
      const o = def?.objectives[c.objective];
      if (!def || !o) continue;
      this.stats.progress++;
      this.emit({ kind: "progress", id: def.id, title: def.title, text: objectiveText(o, c.now, QUEST_NAMES), completed: c.completed });
    }
    if (accepted.length || changes.length) this.host.changed();
  }

  /** 接下現在可以接的任務、更新狀態型目標。進入地圖、升級、穿脫裝備之後呼叫 */
  sync(): void {
    if (!this.enabled) return;
    const r = syncQuests(this.cfg, this.state, this.ctx());
    this.report(r.accepted, r.changes);
  }

  private event(ev: QuestEvent): void {
    if (!this.enabled) return;
    this.report([], questEvent(this.cfg, this.state, ev));
  }
  /** 打倒一隻怪物（自己打倒、有拿到經驗的那一隻） */
  kill(monsterId: string): void {
    this.event({ type: "kill", monster: monsterId });
  }
  /** 和 NPC 互動 */
  talk(npcId: string): void {
    this.event({ type: "talk", npc: npcId });
  }
  /** 在星願商會買了幾瓶藥水 */
  bought(count: number): void {
    this.event({ type: "buy", count });
  }

  /** 領獎：發放獎勵、接下一個任務 */
  claim(id: string): { ok: true; title: string; reward: string } | { ok: false; fail: QuestFail; message: string } {
    const r = claimQuest(this.cfg, this.state, id, this.ctx(), (reward) => this.host.room(reward));
    if (!r.ok) return r;
    this.host.give(r.reward, id);
    const reward = this.rewardText(r.reward);
    this.stats.claimed++;
    this.emit({ kind: "claimed", id, title: r.def.title, reward });
    // 獎勵的經驗可能讓角色升級 → 用新的等級再同步一次（claimQuest 裡已經用舊的等級接過一次）
    const again = syncQuests(this.cfg, this.state, this.ctx());
    this.report([...r.accepted, ...again.accepted], again.changes);
    this.host.changed();
    return { ok: true, title: r.def.title, reward };
  }

  rewardText(r: QuestReward): string {
    const parts: string[] = [];
    if (r.exp) parts.push(`經驗 ${r.exp}`);
    if (r.gold) parts.push(`金幣 ${r.gold}`);
    for (const i of r.items ?? []) parts.push(`${this.host.itemName(i.id)} ×${i.n}`);
    for (const e of r.equip ?? []) parts.push(`${this.host.equipName(e)}（未鑑定）`);
    return parts.join("、");
  }

  private viewOf(def: QuestDef): QuestView {
    const p = this.state.active[def.id] ?? [];
    return {
      id: def.id, line: def.line, chapter: def.chapter, title: def.title, text: def.text,
      objectives: def.objectives.map((o, i) => ({ text: objectiveText(o, p[i] ?? 0, QUEST_NAMES), now: Math.min(objectiveNeed(o), p[i] ?? 0), need: objectiveNeed(o), done: (p[i] ?? 0) >= objectiveNeed(o) })),
      reward: this.rewardText(def.reward),
      claimable: questComplete(def, p),
    };
  }

  /** 任務面板：進行中的任務（主線在前）、已完成幾個、下一個主線（等級還沒到時顯示門檻） */
  view(): { active: QuestView[]; done: number; total: number; next: { title: string; minLevel: number } | null } {
    const active = this.cfg.quests.filter((q) => q.id in this.state.active).sort((a, b) => (a.line === b.line ? 0 : a.line === "main" ? -1 : 1)).map((q) => this.viewOf(q));
    const nextMain = active.some((q) => q.line === "main") ? null : (this.cfg.quests.find((q) => q.line === "main" && !this.state.done.includes(q.id)) ?? null);
    return { active, done: this.state.done.length, total: this.cfg.quests.length, next: nextMain ? { title: nextMain.title, minLevel: nextMain.minLevel } : null };
  }

  tracker(max = 2): QuestTrackerLine[] {
    return questTracker(this.cfg, this.state, QUEST_NAMES, max);
  }

  /** 有沒有可以領獎的任務（選單按鈕上的提示用） */
  get claimable(): number {
    return this.cfg.quests.filter((q) => questComplete(q, this.state.active[q.id])).length;
  }

  npcMarks(): string[] {
    return questNpcMarks(this.cfg, this.state);
  }

  /** 自動測試用：目前的任務狀態 */
  debug(): Record<string, unknown> {
    return { enabled: this.enabled, ...this.view(), tracker: this.tracker(), claimable: this.claimable, marks: this.npcMarks(), stats: { ...this.stats }, doneIds: [...this.state.done] };
  }

  /** 畫面要不要重畫（任務面板的簽章） */
  signature(): string {
    return JSON.stringify([this.state.active, this.state.done.length, this.host.level()]);
  }
}
