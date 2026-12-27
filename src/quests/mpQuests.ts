/**
 * Stage 9.6 第 5 段：多人模式的任務（純邏輯，可單元測試）。資料全部在伺服器（multiplayer/server/quest.ts）：
 * - 讀：伺服器送來的任務狀態（quest 訊息；和單機存檔相同的形狀）→ 用同一份任務設定與 parseQuestState 整理後顯示。
 * - 進度由伺服器記（打倒怪物、買藥水、穿脫、升級、換地圖都是伺服器自己的事件）；這裡的 kill／bought／sync 不做事。
 *   只有「和 NPC 說話」要告訴伺服器（qtalk；伺服器檢查人在星芽村、站在那個 NPC 旁邊）。
 * - 領獎：送 qclaim。伺服器回覆之前先回「領取中」（這一個任務暫時不顯示成可以領取）；結果用通知送出：
 *   claimed（成功）或 failed（失敗的原因）。逾時用同一個請求編號再送一次（伺服器同一個編號只處理一次）。
 * 畫面用的介面（view／tracker／claim／npcMarks／signature／on）和單機的 LocalQuests 相同 → 任務分頁、HUD 追蹤不用分單機、多人。
 * 伺服器沒有 quest 功能（舊伺服器）→ enabled 是 false，畫面和原本一樣沒有任務。
 */
import {
  findQuest, newQuestState, objectiveNeed, objectiveText, parseQuestState, questComplete, questNpcMarks, questTracker, QUEST_FAIL_TEXT,
  type QuestCfg, type QuestDef, type QuestReward, type QuestState, type QuestTrackerLine,
} from "./questRules.ts";
import { QUEST_NAMES, type QuestNotice, type QuestView } from "./localQuests.ts";

/** 伺服器的 quest 訊息（multiplayer/shared/protocol.ts 的 QuestMsg）裡這裡用到的部分 */
export interface MpQuestMsg {
  q: unknown;
  ev?: readonly ({ k: "acc"; q: string } | { k: "prog"; q: string; o: number; n: number; need: number; c?: 1 })[];
}

export interface MpQuestPort {
  /** 伺服器有沒有任務功能（build.features 的 "quest"） */
  readonly supported: boolean;
  /** 最後一次收到的任務狀態（還沒收到＝null） */
  state(): unknown;
  level(): number;
  request(kind: string, payload: unknown, requestId?: string): Promise<{ ok: boolean; data?: unknown; err?: string; id?: string }>;
  itemName(id: string): string;
  equipName(id: string): string;
}

/** 伺服器的拒絕原因 → 畫面文字（任務規則的原因和單機同一份；其餘是多人才有的） */
export const MP_QUEST_FAIL_TEXT: Readonly<Record<string, string>> = Object.freeze({
  ...QUEST_FAIL_TEXT,
  pending: "正在向伺服器領取獎勵…",
  quest_off: "這個多人伺服器沒有任務。",
  not_here: "這張地圖不能領取任務獎勵。",
  stale_lock: "這個角色已經在其他地方登入，請重新整理。",
  bad_request: "領取失敗，請再試一次。",
  timeout: "伺服器沒有回應，請再試一次。",
  rate: "操作太快，請稍候再試。",
  offline: "連線中斷，重新連線後再試。",
});

export class MpQuests {
  readonly cfg: QuestCfg;
  private readonly port: MpQuestPort;
  private readonly listeners: ((n: QuestNotice) => void)[] = [];
  /** 已經送出、還沒有回覆的領取 */
  private readonly pending = new Set<string>();
  private lastRaw: unknown = undefined;
  private cached: QuestState = newQuestState();
  /** 這個頁面累計（測試與診斷用） */
  readonly stats = { accepted: 0, progress: 0, claimed: 0, claimFails: 0, claimsSent: 0, talksSent: 0, talkFails: 0 };

  constructor(cfg: QuestCfg, port: MpQuestPort) {
    this.cfg = cfg;
    this.port = port;
  }

  /** 有任務內容、而且伺服器有任務功能 */
  get enabled(): boolean {
    return this.cfg.quests.length > 0 && this.port.supported;
  }

  /** 伺服器的任務狀態（同一份訊息只整理一次） */
  get state(): QuestState {
    const raw = this.port.state();
    if (raw !== this.lastRaw) {
      this.lastRaw = raw;
      this.cached = parseQuestState(raw, this.cfg);
    }
    return this.cached;
  }

  on(fn: (n: QuestNotice) => void): void {
    this.listeners.push(fn);
  }
  private emit(n: QuestNotice): void {
    for (const fn of this.listeners) fn(n);
  }

  /** 收到伺服器的 quest 訊息：把這一次發生的事變成通知（新任務、目標進度） */
  onServer(msg: MpQuestMsg): void {
    if (!this.enabled) return;
    for (const e of msg.ev ?? []) {
      const def = findQuest(this.cfg, e.q);
      if (!def) continue;
      if (e.k === "acc") {
        this.stats.accepted++;
        this.emit({ kind: "accepted", id: def.id, title: def.title });
      } else if (e.k === "prog") {
        const o = def.objectives[e.o];
        if (!o) continue;
        this.stats.progress++;
        this.emit({ kind: "progress", id: def.id, title: def.title, text: objectiveText(o, e.n, QUEST_NAMES), completed: e.c === 1 });
      }
    }
  }

  // 進度由伺服器記：這三個只是讓遊戲端不用分單機、多人
  sync(): void {}
  kill(_monsterId: string): void {}
  bought(_count: number): void {}

  /** 和 NPC 互動：有任務要找他說話才送（伺服器會再檢查距離） */
  talk(npcId: string): void {
    if (!this.enabled || !this.npcMarks().includes(npcId)) return;
    this.stats.talksSent++;
    void this.ask("qtalk", { npc: npcId }).then((r) => {
      if (!r.ok) this.stats.talkFails++;
    });
  }

  /** 逾時就用同一個請求編號再送一次（伺服器只會處理一次） */
  private async ask(kind: string, payload: unknown): Promise<{ ok: boolean; data?: unknown; err?: string }> {
    const r = await this.port.request(kind, payload);
    return r.err === "timeout" ? this.port.request(kind, payload, r.id) : r;
  }

  /**
   * 領獎：送給伺服器，先回「領取中」（ok＝false、fail＝pending）；結果之後用 claimed／failed 通知。
   * 本機先擋掉明顯不行的（不認識、不在進行中、目標沒完成、已經在領）——只是省一次往返，伺服器會再檢查。
   */
  claim(id: string): { ok: true; title: string; reward: string } | { ok: false; fail: string; message: string } {
    const no = (fail: string) => ({ ok: false as const, fail, message: MP_QUEST_FAIL_TEXT[fail] ?? `領取失敗（${fail}）` });
    if (!this.enabled) return no("quest_off");
    const def = findQuest(this.cfg, id);
    if (!def) return no("unknown_quest");
    if (this.pending.has(id)) return no("pending");
    const p = this.state.active[id];
    if (!p) return no("not_active");
    if (!questComplete(def, p)) return no("not_complete");
    this.pending.add(id);
    this.stats.claimsSent++;
    void this.ask("qclaim", { q: id }).then(
      (r) => this.claimDone(def, r.ok ? null : (r.err ?? "error")),
      () => this.claimDone(def, "offline"),
    );
    return no("pending");
  }

  private claimDone(def: QuestDef, err: string | null): void {
    this.pending.delete(def.id);
    if (err === null) {
      this.stats.claimed++;
      this.emit({ kind: "claimed", id: def.id, title: def.title, reward: this.rewardText(def.reward) });
    } else {
      this.stats.claimFails++;
      this.emit({ kind: "failed", id: def.id, title: def.title, message: MP_QUEST_FAIL_TEXT[err] ?? `領取失敗（${err}）` });
    }
  }

  rewardText(r: QuestReward): string {
    const parts: string[] = [];
    if (r.exp) parts.push(`經驗 ${r.exp}`);
    if (r.gold) parts.push(`金幣 ${r.gold}`);
    for (const i of r.items ?? []) parts.push(`${this.port.itemName(i.id)} ×${i.n}`);
    for (const e of r.equip ?? []) parts.push(`${this.port.equipName(e)}（未鑑定）`);
    return parts.join("、");
  }

  private viewOf(def: QuestDef, st: QuestState): QuestView {
    const p = st.active[def.id] ?? [];
    return {
      id: def.id, line: def.line, chapter: def.chapter, title: def.title, text: def.text,
      objectives: def.objectives.map((o, i) => ({ text: objectiveText(o, p[i] ?? 0, QUEST_NAMES), now: Math.min(objectiveNeed(o), p[i] ?? 0), need: objectiveNeed(o), done: (p[i] ?? 0) >= objectiveNeed(o) })),
      reward: this.rewardText(def.reward),
      // 已經送出領取、還沒回覆的不顯示成可以領取（按鈕變灰、橫幅收起來）
      claimable: questComplete(def, p) && !this.pending.has(def.id),
    };
  }

  /** 任務面板：和單機相同的內容 */
  view(): { active: QuestView[]; done: number; total: number; next: { title: string; minLevel: number } | null } {
    const st = this.state;
    const active = this.cfg.quests.filter((q) => q.id in st.active).sort((a, b) => (a.line === b.line ? 0 : a.line === "main" ? -1 : 1)).map((q) => this.viewOf(q, st));
    const nextMain = active.some((q) => q.line === "main") ? null : (this.cfg.quests.find((q) => q.line === "main" && !st.done.includes(q.id)) ?? null);
    return { active, done: st.done.length, total: this.cfg.quests.length, next: nextMain ? { title: nextMain.title, minLevel: nextMain.minLevel } : null };
  }

  tracker(max = 2): QuestTrackerLine[] {
    return questTracker(this.cfg, this.state, QUEST_NAMES, max).map((t) => (this.pending.has(t.id) ? { ...t, claimable: false, text: "領取中…" } : t));
  }

  get claimable(): number {
    const st = this.state;
    return this.cfg.quests.filter((q) => questComplete(q, st.active[q.id]) && !this.pending.has(q.id)).length;
  }

  npcMarks(): string[] {
    return questNpcMarks(this.cfg, this.state);
  }

  /** 自動測試用：目前的任務狀態（多一個 mp 欄位表示資料來自伺服器） */
  debug(): Record<string, unknown> {
    return { enabled: this.enabled, mp: true, ...this.view(), tracker: this.tracker(), claimable: this.claimable, marks: this.npcMarks(), stats: { ...this.stats }, doneIds: [...this.state.done], pending: [...this.pending] };
  }

  signature(): string {
    const st = this.state;
    return JSON.stringify([st.active, st.done.length, this.port.level(), [...this.pending]]);
  }
}
