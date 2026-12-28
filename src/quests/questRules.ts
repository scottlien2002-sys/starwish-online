/**
 * Stage 9.6 任務系統：規則層（純邏輯；2026-12-27。還沒有接到遊戲畫面、存檔與伺服器）。
 *
 * 設計見 docs/autonomous/PLAN_9_6_QUESTS.md。任務內容（名稱、目標、獎勵）在 src/config/quests.json 的 test 區塊，
 * 是製作端設計、不是已定案規則；正式區塊是空的 → 正式模式沒有任務（不自行假設內容）。
 *
 * 規則：
 * - 主線照設定檔的順序一個一個開放：前一個主線領完獎勵、等級到了 → 自動接下（不用找 NPC 接）。
 * - 支線：requires（如果有）領完、等級到了 → 自動接下。
 * - 進度只在任務進行中才累積。目標全部完成 → 可以領獎；領了才算完成、才開放下一個。
 * - 目標分兩類：事件型（打倒怪物、和 NPC 說話、買藥水——發生一次算一次）與狀態型（穿著幾件裝備、等級、到達地圖——看目前的狀態）。
 *   「穿著幾件裝備」脫掉會退回；「到達地圖」到過一次就算。
 * 單機與伺服器之後都用這一份（和 consumables.ts、equipment.ts 的做法相同）。
 */

export type QuestMode = "official" | "test";
export type QuestLine = "main" | "side";

export type QuestObjective =
  | { type: "talk"; npc: string }
  | { type: "kill"; monster: string; count: number }
  | { type: "buy"; count: number }
  | { type: "wear"; count: number }
  | { type: "reach"; map: string }
  | { type: "level"; level: number };

export interface QuestReward {
  exp?: number;
  gold?: number;
  /** 藥水等可以堆疊的道具（economy.json 的 consumables） */
  items?: { id: string; n: number }[];
  /** 未鑑定的裝備（equipment 的代號），每個代號一件 */
  equip?: string[];
}

export interface QuestDef {
  id: string;
  line: QuestLine;
  chapter: number;
  title: string;
  text: string;
  minLevel: number;
  /** 支線：要先領完的任務（主線不用寫，照順序） */
  requires?: string;
  objectives: QuestObjective[];
  reward: QuestReward;
}

export interface RawQuestConfig {
  schemaVersion: number;
  description?: string;
  quests: QuestDef[];
  test?: { note?: string; quests: QuestDef[] };
}

export interface QuestCfg {
  mode: QuestMode;
  quests: QuestDef[];
}

export function resolveQuests(mode: QuestMode, raw: RawQuestConfig): QuestCfg {
  const src = mode === "test" ? (raw.test?.quests ?? []) : raw.quests;
  return { mode, quests: src.map((q) => ({ ...q, objectives: q.objectives.map((o) => ({ ...o })), reward: { ...q.reward, items: q.reward.items?.map((i) => ({ ...i })), equip: q.reward.equip ? [...q.reward.equip] : undefined } })) };
}

export const findQuest = (cfg: QuestCfg, id: string): QuestDef | undefined => cfg.quests.find((q) => q.id === id);

/** 這個目標要多少才算完成 */
export function objectiveNeed(o: QuestObjective): number {
  if (o.type === "kill" || o.type === "buy" || o.type === "wear") return o.count;
  if (o.type === "level") return o.level;
  return 1;
}

/** 設定檔檢查（給單元測試與啟動時用）：回傳問題清單，空的＝沒有問題 */
export function validateQuests(cfg: QuestCfg, known: { monsters: readonly string[]; npcs: readonly string[]; maps: readonly string[]; items: readonly string[]; equips: readonly string[]; maxLevel: number }): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  let lastMainLevel = 0;
  for (const q of cfg.quests) {
    const at = `任務 ${q.id}`;
    if (!/^[a-z][a-z0-9_]{1,31}$/.test(q.id)) out.push(`${at}：代號格式不對`);
    if (ids.has(q.id)) out.push(`${at}：代號重複`);
    ids.add(q.id);
    if (q.line !== "main" && q.line !== "side") out.push(`${at}：line 只能是 main 或 side`);
    if (!q.title || !q.text) out.push(`${at}：沒有名稱或說明`);
    if (!Number.isInteger(q.minLevel) || q.minLevel < 1 || q.minLevel > known.maxLevel) out.push(`${at}：等級門檻不對`);
    if (q.line === "main") {
      if (q.minLevel < lastMainLevel) out.push(`${at}：主線的等級門檻比前一個低`);
      lastMainLevel = q.minLevel;
      if (q.requires) out.push(`${at}：主線照順序開放，不用寫 requires`);
    } else if (q.requires && !cfg.quests.some((x) => x.id === q.requires)) out.push(`${at}：requires 指到不存在的任務`);
    if (!Array.isArray(q.objectives) || q.objectives.length < 1 || q.objectives.length > 3) out.push(`${at}：目標要 1～3 個`);
    for (const o of q.objectives ?? []) {
      const need = objectiveNeed(o);
      if (!Number.isInteger(need) || need < 1 || need > 999) out.push(`${at}：目標數量不對`);
      if (o.type === "kill" && !known.monsters.includes(o.monster)) out.push(`${at}：沒有這種怪物 ${o.monster}`);
      else if (o.type === "talk" && !known.npcs.includes(o.npc)) out.push(`${at}：沒有這個 NPC ${o.npc}`);
      else if (o.type === "reach" && !known.maps.includes(o.map)) out.push(`${at}：沒有這張地圖 ${o.map}`);
      else if (o.type === "level" && o.level > known.maxLevel) out.push(`${at}：等級目標超過上限`);
      else if (!["kill", "talk", "reach", "level", "buy", "wear"].includes(o.type)) out.push(`${at}：不認識的目標種類`);
    }
    const r = q.reward ?? {};
    for (const v of [r.exp, r.gold]) if (v !== undefined && (!Number.isInteger(v) || v < 0)) out.push(`${at}：經驗或金幣獎勵不對`);
    for (const i of r.items ?? []) if (!known.items.includes(i.id) || !Number.isInteger(i.n) || i.n < 1) out.push(`${at}：獎勵道具不對 ${i.id}`);
    for (const e of r.equip ?? []) if (!known.equips.includes(e)) out.push(`${at}：獎勵裝備不對 ${e}`);
    if (!r.exp && !r.gold && !(r.items?.length ?? 0) && !(r.equip?.length ?? 0)) out.push(`${at}：沒有獎勵`);
  }
  return out;
}

// ---------------------------------------------------------------- 狀態

/** 存檔裡的任務狀態：進行中（各目標的進度）＋已經領完獎勵的 */
export interface QuestState {
  active: Record<string, number[]>;
  done: string[];
}

export const newQuestState = (): QuestState => ({ active: {}, done: [] });

/** 狀態型目標要看的東西（呼叫端提供目前的值） */
export interface QuestContext {
  level: number;
  /** 身上穿著幾件裝備 */
  worn: number;
  /** 目前在哪張地圖 */
  map: string;
}

/** 這個任務現在能不能接（還沒接、還沒完成、前置與等級都符合） */
function available(cfg: QuestCfg, st: QuestState, q: QuestDef, level: number): boolean {
  if (st.done.includes(q.id) || q.id in st.active || level < q.minLevel) return false;
  if (q.line === "main") {
    for (const p of cfg.quests) {
      if (p === q) return true;
      if (p.line === "main" && !st.done.includes(p.id)) return false;
    }
    return false;
  }
  return !q.requires || st.done.includes(q.requires);
}

/** 讀檔：把不合法的內容整理掉（不認識的任務、已完成又在進行中、主線跳過前面的、進度超出範圍） */
export function parseQuestState(v: unknown, cfg: QuestCfg): QuestState {
  const st = newQuestState();
  if (!v || typeof v !== "object") return st;
  const raw = v as { active?: unknown; done?: unknown };
  if (Array.isArray(raw.done)) for (const id of raw.done) if (typeof id === "string" && findQuest(cfg, id) && !st.done.includes(id)) st.done.push(id);
  // 主線的已完成清單必須是從頭連續的（中間缺一個 → 後面的都不算）
  let broken = false;
  for (const q of cfg.quests) {
    if (q.line !== "main") continue;
    if (broken) st.done = st.done.filter((id) => id !== q.id);
    else if (!st.done.includes(q.id)) broken = true;
  }
  if (raw.active && typeof raw.active === "object") {
    for (const q of cfg.quests) {
      const p = (raw.active as Record<string, unknown>)[q.id];
      if (!Array.isArray(p) || st.done.includes(q.id)) continue;
      // 前置不符合（例如主線前一個還沒完成）→ 不保留
      if (q.line === "main" ? cfg.quests.some((x) => x.line === "main" && cfg.quests.indexOf(x) < cfg.quests.indexOf(q) && !st.done.includes(x.id)) : !!q.requires && !st.done.includes(q.requires)) continue;
      st.active[q.id] = q.objectives.map((o, i) => {
        const n = Number(p[i]);
        return Number.isFinite(n) ? Math.max(0, Math.min(objectiveNeed(o), Math.floor(n))) : 0;
      });
    }
  }
  return st;
}

export function questComplete(def: QuestDef, progress: readonly number[] | undefined): boolean {
  return !!progress && def.objectives.every((o, i) => (progress[i] ?? 0) >= objectiveNeed(o));
}

export interface QuestChange {
  quest: string;
  objective: number;
  now: number;
  need: number;
  /** 這一次讓整個任務變成可以領獎 */
  completed: boolean;
}

/**
 * 接下現在可以接的任務，並更新狀態型目標（等級、穿著件數、到達地圖）。
 * 等級改變、穿脫裝備、換地圖、領完獎勵之後都要呼叫。回傳新接的任務與進度變化。
 */
export function syncQuests(cfg: QuestCfg, st: QuestState, ctx: QuestContext): { accepted: string[]; changes: QuestChange[] } {
  const accepted: string[] = [];
  for (const q of cfg.quests) {
    if (!available(cfg, st, q, ctx.level)) continue;
    st.active[q.id] = q.objectives.map(() => 0);
    accepted.push(q.id);
  }
  const changes: QuestChange[] = [];
  for (const q of cfg.quests) {
    const p = st.active[q.id];
    if (!p) continue;
    const was = questComplete(q, p);
    q.objectives.forEach((o, i) => {
      const need = objectiveNeed(o);
      let now = p[i] ?? 0;
      if (o.type === "level") now = Math.max(0, Math.min(need, Math.floor(ctx.level)));
      else if (o.type === "wear") now = Math.max(0, Math.min(need, Math.floor(ctx.worn)));
      else if (o.type === "reach") now = now >= 1 || ctx.map === o.map ? 1 : 0;
      else return;
      if (now !== p[i]) {
        p[i] = now;
        changes.push({ quest: q.id, objective: i, now, need, completed: false });
      }
    });
    if (!was && questComplete(q, p)) {
      const last = changes.filter((c) => c.quest === q.id).at(-1);
      if (last) last.completed = true;
    }
  }
  return { accepted, changes };
}

export type QuestEvent = { type: "kill"; monster: string } | { type: "talk"; npc: string } | { type: "buy"; count: number };

/** 事件型目標：打倒怪物、和 NPC 說話、買藥水。只有進行中的任務會累積；已經滿了不再增加 */
export function questEvent(cfg: QuestCfg, st: QuestState, ev: QuestEvent): QuestChange[] {
  const changes: QuestChange[] = [];
  for (const q of cfg.quests) {
    const p = st.active[q.id];
    if (!p) continue;
    const was = questComplete(q, p);
    let touched: QuestChange | null = null;
    q.objectives.forEach((o, i) => {
      const need = objectiveNeed(o);
      const cur = p[i] ?? 0;
      if (cur >= need) return;
      let add = 0;
      if (ev.type === "kill" && o.type === "kill" && o.monster === ev.monster) add = 1;
      else if (ev.type === "talk" && o.type === "talk" && o.npc === ev.npc) add = 1;
      else if (ev.type === "buy" && o.type === "buy" && Number.isInteger(ev.count) && ev.count > 0) add = ev.count;
      if (!add) return;
      p[i] = Math.min(need, cur + add);
      touched = { quest: q.id, objective: i, now: p[i]!, need, completed: false };
      changes.push(touched);
    });
    if (touched && !was && questComplete(q, p)) (touched as QuestChange).completed = true;
  }
  return changes;
}

export type QuestFail = "unknown_quest" | "not_active" | "not_complete" | "bag_full" | "stack_full";
export const QUEST_FAIL_TEXT: Readonly<Record<QuestFail, string>> = Object.freeze({
  unknown_quest: "沒有這個任務。",
  not_active: "這個任務不在進行中。",
  not_complete: "任務目標還沒完成。",
  bag_full: "裝備背包滿了，先清出空位再領取獎勵。",
  stack_full: "藥水已經到持有上限，先用掉一些再領取獎勵。",
});

/**
 * 領獎：任務移到「已完成」，回傳獎勵（由呼叫端發放），並接下接著開放的任務。
 * canTake：呼叫端檢查獎勵放不放得下（裝備背包、藥水持有上限）；回傳原因＝不能領，任務留在可領取。
 * 注意：獎勵的經驗可能讓角色升級 → 呼叫端發完獎勵後要用新的等級再呼叫一次 syncQuests。
 */
export function claimQuest(
  cfg: QuestCfg,
  st: QuestState,
  id: string,
  ctx: QuestContext,
  canTake?: (reward: QuestReward) => "bag_full" | "stack_full" | null,
): { ok: true; def: QuestDef; reward: QuestReward; accepted: string[] } | { ok: false; fail: QuestFail; message: string } {
  const no = (fail: QuestFail) => ({ ok: false as const, fail, message: QUEST_FAIL_TEXT[fail] });
  const def = findQuest(cfg, id);
  if (!def) return no("unknown_quest");
  const p = st.active[id];
  if (!p) return no("not_active");
  // 狀態型目標以現在為準（例如「穿著 1 件」領獎前又脫掉了）
  syncQuests(cfg, st, ctx);
  if (!questComplete(def, st.active[id])) return no("not_complete");
  const blocked = canTake?.(def.reward) ?? null;
  if (blocked) return no(blocked);
  delete st.active[id];
  st.done.push(id);
  const { accepted } = syncQuests(cfg, st, ctx);
  return { ok: true, def, reward: def.reward, accepted };
}

// ---------------------------------------------------------------- 顯示用

export interface QuestNames {
  monster(id: string): string;
  npc(id: string): string;
  map(id: string): string;
}

/** 目標的文字（「星露啵啵 3/5」「和商會掌櫃說話」） */
export function objectiveText(o: QuestObjective, progress: number, names: QuestNames): string {
  const need = objectiveNeed(o);
  const n = Math.max(0, Math.min(need, progress));
  if (o.type === "kill") return `${names.monster(o.monster)} ${n}/${need}`;
  if (o.type === "talk") return `和${names.npc(o.npc)}說話${n >= 1 ? "（完成）" : ""}`;
  if (o.type === "buy") return `在星願商會買藥水 ${n}/${need}`;
  if (o.type === "wear") return `穿上裝備 ${n}/${need}`;
  if (o.type === "reach") return `前往${names.map(o.map)}${n >= 1 ? "（完成）" : ""}`;
  return `等級 ${n}/${need}`;
}

/**
 * 任務進度的提示文字（單機、多人、村莊、戰鬥地圖共用）。
 * 說話、到達地圖這一類目標的文字結尾已經有「（完成）」；整個任務完成時後面還要接「（完成！打開選單領取獎勵）」
 * → 去掉前一個，不要出現兩次「完成」（2026-12-28 在 CI 的提示記錄看到）。
 */
export function questProgressToast(text: string, completed: boolean): string {
  if (!completed) return `任務 ${text}`;
  return `任務 ${text.replace(/（完成）$/, "")}（完成！打開選單領取獎勵）`;
}

export interface QuestTrackerLine {
  id: string;
  line: QuestLine;
  title: string;
  /** 還沒完成的目標（都完成了就是「可以領取獎勵」） */
  text: string;
  claimable: boolean;
}

/** HUD 任務追蹤：進行中的任務，主線在前；max＝最多幾行 */
export function questTracker(cfg: QuestCfg, st: QuestState, names: QuestNames, max = 2): QuestTrackerLine[] {
  const out: QuestTrackerLine[] = [];
  for (const line of ["main", "side"] as const) {
    for (const q of cfg.quests) {
      const p = st.active[q.id];
      if (!p || q.line !== line) continue;
      const claimable = questComplete(q, p);
      const todo = q.objectives.map((o, i) => ({ o, n: p[i] ?? 0 })).filter((x) => x.n < objectiveNeed(x.o));
      out.push({ id: q.id, line, title: q.title, text: claimable ? "可以領取獎勵" : todo.map((x) => objectiveText(x.o, x.n, names)).join("、"), claimable });
    }
  }
  return out.slice(0, max);
}

/** 頭上要顯示「！」的 NPC：進行中的任務裡還沒完成的「說話」目標 */
export function questNpcMarks(cfg: QuestCfg, st: QuestState): string[] {
  const out: string[] = [];
  for (const q of cfg.quests) {
    const p = st.active[q.id];
    if (!p) continue;
    q.objectives.forEach((o, i) => {
      if (o.type === "talk" && (p[i] ?? 0) < 1 && !out.includes(o.npc)) out.push(o.npc);
    });
  }
  return out;
}

/** 獎勵的文字（「經驗 40、金幣 30、小治療藥水 ×3」） */
export function rewardText(r: QuestReward, itemName: (id: string) => string, equipName: (id: string) => string): string {
  const parts: string[] = [];
  if (r.exp) parts.push(`經驗 ${r.exp}`);
  if (r.gold) parts.push(`金幣 ${r.gold}`);
  for (const i of r.items ?? []) parts.push(`${itemName(i.id)} ×${i.n}`);
  for (const e of r.equip ?? []) parts.push(`${equipName(e)}（未鑑定）`);
  return parts.join("、");
}
