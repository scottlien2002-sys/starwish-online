/**
 * Stage 9.6 第 4 段：任務（伺服器權威）。設計見 docs/autonomous/PLAN_9_6_QUESTS.md 第 7、7.1 節。
 * - 規則與任務內容：和單機同一份（src/quests/questRules.ts、src/config/quests.json 的測試區塊；正式區塊是空的 → 沒有任務）。
 * - 進度只由伺服器的事件增加：打倒怪物（和經驗同一個判定）、商會買藥水成功、qtalk（伺服器檢查人在星芽村、站在那個 NPC 附近）；
 *   等級、穿著件數、所在地圖由伺服器自己的狀態決定。客戶端不能回報進度。
 * - 領獎：金幣、藥水、未鑑定的裝備、領完之後的任務狀態是 CharacterStore.claimQuestReward 的同一個交易；
 *   requestId 固定是 quest-<任務代號> → 同一個角色同一個任務一輩子只發一次（即使任務狀態被舊資料蓋回去）。
 *   經驗在資料層成功之後才加（由 GameServer 套用）；重複的領取（dup）不再給經驗——寧可少給一次，不重複給。
 * - 任務狀態放在記憶體（進線時讀一次）；有變化設 dirty，由 GameServer 定期呼叫 flush 寫回（帶工作階段鎖）。
 *   同一個角色的讀取、存檔、領獎排成一列依序執行，舊的存檔不會蓋掉新的領獎結果。
 */
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";
import { claimQuest, findQuest, objectiveNeed, parseQuestState, questEvent, syncQuests, type QuestCfg, type QuestChange, type QuestContext, type QuestEvent, type QuestState } from "../../src/quests/questRules.ts";
import type { CharacterStore } from "./persistence/Store.ts";
import type { CmdOut } from "./shop.ts";

/** 和 NPC 說話可以離多遠（和商店相同：互動半徑＋網路延遲寬容 3 m） */
export const QUEST_TALK_MARGIN = 3;

/** 指令需要的玩家狀態（ServerPlayer 的子集，方便單獨測試） */
export interface QuestPlayer {
  characterId: string;
  lockEpoch: number;
  x: number;
  z: number;
  down: boolean;
  cs: { gold: number; statsDirty: boolean };
}

/** 給前端的通知：acc＝新接的任務；prog＝目標進度（o＝第幾個目標、n／need、c＝這一次讓任務變成可以領獎） */
export type QuestNote = { k: "acc"; q: string } | { k: "prog"; q: string; o: number; n: number; need: number; c?: 1 };
/** 給前端的任務狀態（和單機存檔相同的形狀） */
export interface QuestWire {
  active: Record<string, number[]>;
  done: string[];
}

export type QuestCmdOut = CmdOut & { notes?: QuestNote[]; exp?: number };

const cloneState = (st: QuestState): QuestState => ({ active: Object.fromEntries(Object.entries(st.active).map(([k, v]) => [k, [...v]])), done: [...st.done] });

export class QuestService {
  readonly stats = { loads: 0, accepted: 0, progress: 0, talks: 0, claims: 0, claimDups: 0, rejected: 0, saves: 0, saveFailed: 0 };
  private readonly states = new Map<string, { st: QuestState; dirty: boolean }>();
  private readonly chains = new Map<string, Promise<void>>();
  private readonly store: CharacterStore;
  readonly cfg: QuestCfg;
  private readonly limits: { maxStack: number; bagMax: number };

  constructor(store: CharacterStore, cfg: QuestCfg, limits: { maxStack: number; bagMax: number }) {
    this.store = store;
    this.cfg = cfg;
    this.limits = limits;
  }

  /** 有沒有任務內容（正式設定是空的 → 沒有任務） */
  get enabled(): boolean {
    return this.cfg.quests.length > 0;
  }

  /** 同一個角色的資料庫操作依序執行（讀取、存檔、領獎） */
  private enqueue<T>(characterId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(characterId) ?? Promise.resolve();
    const next = prev.then(fn);
    const tail: Promise<void> = next.then(() => {}, () => {});
    this.chains.set(characterId, tail);
    void tail.then(() => {
      if (this.chains.get(characterId) === tail) this.chains.delete(characterId);
    });
    return next;
  }

  private reject(err: string): QuestCmdOut {
    this.stats.rejected++;
    return { ok: false, err };
  }

  private notes(accepted: readonly string[], changes: readonly QuestChange[]): QuestNote[] {
    this.stats.accepted += accepted.length;
    this.stats.progress += changes.length;
    return [...accepted.map((q): QuestNote => ({ k: "acc", q })), ...changes.map((c): QuestNote => ({ k: "prog", q: c.quest, o: c.objective, n: c.now, need: c.need, ...(c.completed ? { c: 1 as const } : {}) }))];
  }

  /** 進線時讀一次（已經在記憶體裡的不重讀：重連沿用線上的狀態）。讀到的內容用 parseQuestState 整理 */
  load(characterId: string): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    return this.enqueue(characterId, async () => {
      if (this.states.has(characterId)) return;
      const raw = await this.store.getQuests(characterId);
      this.states.set(characterId, { st: parseQuestState(raw, this.cfg), dirty: false });
      this.stats.loads++;
    });
  }

  loaded(characterId: string): boolean {
    return this.states.has(characterId);
  }
  isDirty(characterId: string): boolean {
    return this.states.get(characterId)?.dirty === true;
  }

  /** 目前的任務狀態（複製一份）；還沒讀＝空的 */
  wire(characterId: string): QuestWire {
    const e = this.states.get(characterId);
    return e ? cloneState(e.st) : { active: {}, done: [] };
  }

  /** 接下現在可以接的任務、更新狀態型目標（等級、穿著件數、到達地圖）。進線、升級、穿脫、換地圖、領獎之後呼叫 */
  sync(characterId: string, ctx: QuestContext): QuestNote[] {
    const e = this.states.get(characterId);
    if (!e) return [];
    const r = syncQuests(this.cfg, e.st, ctx);
    if (r.accepted.length || r.changes.length) e.dirty = true;
    return this.notes(r.accepted, r.changes);
  }

  private event(characterId: string, ev: QuestEvent): QuestNote[] {
    const e = this.states.get(characterId);
    if (!e) return [];
    const changes = questEvent(this.cfg, e.st, ev);
    if (changes.length) e.dirty = true;
    return this.notes([], changes);
  }
  /** 打倒一隻怪物（呼叫端：和經驗同一個判定——有造成傷害、在範圍內、拿到經驗的玩家） */
  kill(characterId: string, monsterId: string): QuestNote[] {
    return this.event(characterId, { type: "kill", monster: monsterId });
  }
  /** 在星願商會買到藥水（呼叫端：購買成功、不是重送） */
  bought(characterId: string, count: number): QuestNote[] {
    return this.event(characterId, { type: "buy", count });
  }

  /**
   * E2E 測試掛鉤（呼叫端 GameServer 的 dev_quest：只有 MP_E2E_HOOKS=1 且資料區是 test）：把「進行中」任務某一個目標的進度設成 n。
   * n 只能是 0～需要量−1 的整數——**不能直接設成完成**：完成一定要來自真正的事件（打倒怪物、說話、買藥水），領獎也照正常流程。
   * 用途：瀏覽器 E2E 測「打倒最後一隻 → 完成橫幅 → 領獎」時不用在 CI 的 2 FPS 畫面真的打 5 隻。
   */
  devSetProgress(characterId: string, payload: Record<string, unknown>): QuestCmdOut {
    if (!this.enabled) return this.reject("quest_off");
    const e = this.states.get(characterId);
    if (!e) return this.reject("not_loaded");
    const def = typeof payload.q === "string" ? findQuest(this.cfg, payload.q) : undefined;
    const prog = def ? e.st.active[def.id] : undefined;
    if (!def || !prog) return this.reject("not_active");
    const o = Number(payload.o ?? 0);
    const obj = Number.isInteger(o) ? def.objectives[o] : undefined;
    if (!obj) return this.reject("bad_objective");
    const n = Number(payload.n);
    if (!Number.isInteger(n) || n < 0 || n >= objectiveNeed(obj)) return this.reject("bad_amount");
    prog[o] = n;
    e.dirty = true;
    return { ok: true, data: { q: def.id, o, n, need: objectiveNeed(obj) } };
  }

  /** qtalk { npc }：人要在星芽村、站在那個 NPC 附近、沒有倒地。沒有任務要找他也回 ok（n＝0） */
  talk(p: QuestPlayer, map: string, payload: Record<string, unknown>): QuestCmdOut {
    if (typeof payload.npc !== "string" || payload.npc.length > 32) return this.reject("bad_request");
    const spot = NPC_SPOTS.find((n) => n.id === payload.npc);
    if (!spot) return this.reject("unknown_npc");
    if (map !== "village") return this.reject("village_only");
    if (Math.hypot(p.x - spot.x, p.z - spot.z) > spot.interactR + QUEST_TALK_MARGIN) return this.reject("too_far");
    if (p.down) return this.reject("down");
    const notes = this.event(p.characterId, { type: "talk", npc: spot.id });
    this.stats.talks++;
    return { ok: true, data: { npc: spot.id, n: notes.length }, notes };
  }

  /**
   * qclaim { q }：領取獎勵。ctx 是函式——資料庫往返前後各取一次目前的等級、穿著件數、地圖。
   * 成功時回傳 exp（還沒加；由呼叫端加到角色身上，加完再呼叫一次 sync）。
   */
  claim(p: QuestPlayer, payload: Record<string, unknown>, ctx: () => QuestContext): Promise<QuestCmdOut> {
    const id = payload.q;
    if (typeof id !== "string" || id.length > 32) return Promise.resolve(this.reject("bad_request"));
    if (!this.states.has(p.characterId)) return Promise.resolve(this.reject("quest_off"));
    return this.enqueue(p.characterId, async () => {
      const e = this.states.get(p.characterId);
      if (!e) return this.reject("quest_off");
      const def = findQuest(this.cfg, id);
      if (!def) return this.reject("unknown_quest");
      // 先在複本上領一次：規則（進行中、目標完成）通過，而且得到「領完之後的任務狀態」給資料層一起寫入
      const trial = cloneState(e.st);
      const r = claimQuest(this.cfg, trial, id, ctx());
      if (!r.ok) return this.reject(r.fail);
      const grant = { gold: def.reward.gold ?? 0, items: (def.reward.items ?? []).map((i) => ({ defId: i.id, qty: i.n })), equip: [...(def.reward.equip ?? [])] };
      const res = await this.store.claimQuestReward(p.characterId, p.lockEpoch, `quest-${id}`, grant, trial, this.limits, `quest:${id}`);
      if (!res.ok) return this.reject(res.err);
      // 資料層成功 → 套用到線上的狀態（往返期間可能有別的進度，所以不是整個換成複本；之後的 flush 會把線上的狀態再寫一次）
      const live = this.states.get(p.characterId);
      let notes: QuestNote[] = [];
      if (live) {
        delete live.st.active[id];
        if (!live.st.done.includes(id)) live.st.done.push(id);
        const s = syncQuests(this.cfg, live.st, ctx());
        live.dirty = true;
        notes = this.notes(s.accepted, s.changes);
      }
      p.cs.gold = res.balance;
      p.cs.statsDirty = true;
      if (res.dup) {
        // 這個任務的獎勵以前發過（帳上有）：只把狀態補成已完成，不再給經驗
        this.stats.claimDups++;
        return { ok: true, data: { q: id, dup: 1, gold: res.balance }, notes };
      }
      this.stats.claims++;
      const exp = def.reward.exp ?? 0;
      return { ok: true, data: { q: id, gold: res.balance, got: { exp, gold: grant.gold, items: grant.items.map((i) => ({ i: i.defId, n: i.qty })), equip: res.equip.map((i) => ({ u: i.uid, d: i.defId })) } }, notes, exp };
    });
  }

  /** 有變化就寫回資料庫（帶工作階段鎖；鎖在真正寫入的時候才讀——重連之後用新的） */
  flush(p: { characterId: string; lockEpoch: number }): Promise<void> {
    const e = this.states.get(p.characterId);
    if (!e || !e.dirty) return Promise.resolve();
    e.dirty = false;
    const snap = cloneState(e.st);
    return this.enqueue(p.characterId, async () => {
      if (await this.store.saveQuests(p.characterId, p.lockEpoch, snap)) this.stats.saves++;
      else this.stats.saveFailed++;
    });
  }

  /** 玩家離線（保留時間到）：把還沒寫的寫回去，然後從記憶體拿掉；下次進線重新讀（排在這一次存檔之後） */
  release(p: { characterId: string; lockEpoch: number }): Promise<void> {
    const pr = this.flush(p);
    this.states.delete(p.characterId);
    return pr;
  }
}
