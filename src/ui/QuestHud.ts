/**
 * Stage 9.6 第 3 段：HUD 任務追蹤＋完成橫幅＋NPC 頭上的「！」（單機；DOM，疊在 canvas 上）。
 *
 * - 任務追蹤：左上狀態列正下方 2 行（〔主線〕任務名稱／還沒完成的目標與進度）。目標都完成時第二行變成「點一下領取獎勵」。
 *   點一下：可領取 → 直接領獎；還沒完成 → 打開選單的「任務」分頁。戰鬥中變淡。
 * - 完成橫幅：目標完成時畫面上方中央出現「任務完成」＋任務名稱＋獎勵；1.5 秒後才可以點（避免戰鬥中誤觸），點一下領獎；
 *   8 秒後自己收起（左上的追蹤還在）。有視窗開著（商會、鐵匠鋪、選單、對話）時先不顯示，視窗關掉才出現。
 * - NPC 記號：任務要找的 NPC 頭上一個「！」（位置由遊戲把世界座標換成畫面座標後傳進來）。
 *
 * 這個類別不碰 3D，也不改任務狀態（領獎走任務模組自己的 claim）。網址帶 &hud=classic 時遊戲不建立它（HUD 和原本完全相同）。
 */
import type { QuestTrackerLine } from "../quests/questRules.ts";

export interface QuestHudSource {
  readonly enabled: boolean;
  tracker(max?: number): QuestTrackerLine[];
  view(): { active: { id: string; title: string; reward: string; claimable: boolean }[]; next: { title: string; minLevel: number } | null };
  claim(id: string): { ok: true; title: string; reward: string } | { ok: false; message: string };
  npcMarks(): string[];
  signature(): string;
}

export interface QuestHudHooks {
  /** 點追蹤區（任務還沒完成）→ 打開選單的任務分頁 */
  openPanel(): void;
  /** 領獎之後：ok＝已經發獎（遊戲要存檔、更新 HUD）；message＝要給玩家看的文字 */
  afterClaim(ok: boolean, message: string): void;
}

/** 世界座標 → HUD 座標（px）；看不到（在鏡頭後面、太遠）回 null */
export type QuestMarkProjector = (npcId: string) => { x: number; y: number } | null;

const LINE_LABEL: Record<string, string> = { main: "主線", side: "支線" };
/** 橫幅出現後多久才可以點（毫秒） */
export const QUEST_BANNER_ARM_MS = 1500;
/** 目標完成、或視窗剛關掉之後，隔多久才出橫幅（毫秒）：商會、鐵匠鋪的視窗是互動之後才打開的，先等一下才不會被視窗蓋住 */
export const QUEST_BANNER_DELAY_MS = 400;
/** 橫幅多久後自己收起（毫秒） */
export const QUEST_BANNER_SHOW_MS = 8000;

/**
 * 追蹤區兩行的文字（純函式，單元測試用）。
 * 沒有進行中的任務、但下一個主線還要更高的等級 → 顯示「等級到 Lv.N 開放」（玩家知道接下來要升級）；都做完了 → 不顯示。
 */
export function questHudLines(t: QuestTrackerLine | undefined, next: { title: string; minLevel: number } | null = null): { title: string; text: string; claimable: boolean } | null {
  if (t) return { title: `〔${LINE_LABEL[t.line] ?? t.line}〕${t.title}`, text: t.claimable ? "點一下領取獎勵" : t.text, claimable: t.claimable };
  if (next) return { title: `〔${LINE_LABEL.main}〕${next.title}`, text: `等級到 Lv.${next.minLevel} 開放`, claimable: false };
  return null;
}

export class QuestHud {
  private readonly root: HTMLElement;
  private readonly q: QuestHudSource;
  private readonly hooks: QuestHudHooks;
  private readonly el: HTMLButtonElement;
  private readonly titleEl: HTMLSpanElement;
  private readonly textEl: HTMLSpanElement;
  private readonly banner: HTMLButtonElement;
  private readonly marks = new Map<string, HTMLDivElement>();
  private sig = "";
  private current: QuestTrackerLine | null = null;
  private placedAt = -Infinity;
  private placeKey = "";
  /** 等著顯示的橫幅（任務代號）；有視窗開著時先排著 */
  private pending: string[] = [];
  /** 橫幅上可以領取的任務；「已領取」的回饋顯示中是 null（bannerOn 仍是 true） */
  private bannerQuest: string | null = null;
  private bannerOn = false;
  private bannerAt = 0;
  private bannerUntil = 0;
  private dim = false;
  /** 最後一次「有視窗開著」或「收到完成通知」的時間 */
  private quietSince = 0;
  /** 這個頁面累計（測試與診斷用） */
  readonly stats = { banners: 0, bannerClaims: 0, trackerClaims: 0, panelOpens: 0, claimFails: 0 };

  constructor(root: HTMLElement, q: QuestHudSource, hooks: QuestHudHooks) {
    this.root = root;
    this.q = q;
    this.hooks = hooks;
    this.el = document.createElement("button");
    this.el.type = "button";
    this.el.className = "hud-quest";
    this.el.dataset.layout = "quest-tracker";
    this.el.setAttribute("aria-label", "任務追蹤");
    this.titleEl = document.createElement("span");
    this.titleEl.className = "hq-title";
    this.textEl = document.createElement("span");
    this.textEl.className = "hq-text";
    this.el.append(this.titleEl, this.textEl);
    this.el.style.display = "none";
    this.banner = document.createElement("button");
    this.banner.type = "button";
    this.banner.className = "hud-quest-banner";
    this.banner.setAttribute("role", "status");
    root.append(this.el, this.banner);
    const stop = (e: Event): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    // 和技能鍵一樣在按下時處理（pointerdown 不往下傳，不會轉動鏡頭或點到怪物）
    this.el.addEventListener("pointerdown", (e) => {
      stop(e);
      this.tapTracker();
    });
    this.banner.addEventListener("pointerdown", (e) => {
      stop(e);
      this.tapBanner();
    });
    for (const b of [this.el, this.banner]) b.addEventListener("contextmenu", stop);
    this.update(false, false, performance.now());
  }

  /** 目標完成的通知（任務模組的 progress／completed）→ 排一個橫幅 */
  notifyCompleted(questId: string): void {
    if (!this.pending.includes(questId) && this.bannerQuest !== questId) this.pending.push(questId);
    this.quietSince = performance.now();
  }

  /**
   * 每一格呼叫（內容沒變就不寫 DOM）。
   * dim＝戰鬥中（追蹤區變淡）；busy＝有視窗開著（橫幅先不出現）；now＝performance.now()
   */
  update(dim: boolean, busy: boolean, now: number): void {
    const sig = this.q.enabled ? this.q.signature() : "";
    if (sig !== this.sig) {
      this.sig = sig;
      const t = this.q.enabled ? this.q.tracker(1)[0] : undefined;
      this.current = t ?? null;
      const lines = questHudLines(t, this.q.enabled ? this.q.view().next : null);
      this.el.style.display = lines ? "" : "none";
      if (lines) {
        this.titleEl.textContent = lines.title;
        this.textEl.textContent = lines.text;
        this.el.classList.toggle("claimable", lines.claimable);
        this.el.classList.toggle("locked", !t);
        this.el.dataset.quest = t?.id ?? "";
      }
      // 橫幅上的任務已經不是「可領取」（在選單裡領掉了）→ 收起
      if (this.bannerQuest && !this.claimableNow(this.bannerQuest)) this.hideBanner();
      this.pending = this.pending.filter((id) => this.claimableNow(id));
    }
    if (dim !== this.dim) {
      this.dim = dim;
      this.el.classList.toggle("dim", dim);
    }
    if (now - this.placedAt > 1000) this.place(now);
    if (busy) this.quietSince = now;
    if (this.bannerOn) {
      if (this.bannerQuest && !this.banner.classList.contains("armed") && now - this.bannerAt >= QUEST_BANNER_ARM_MS) this.banner.classList.add("armed");
      if (now >= this.bannerUntil) this.hideBanner();
    } else if (!busy && this.pending.length > 0 && now - this.quietSince >= QUEST_BANNER_DELAY_MS) this.showBanner(this.pending.shift()!, now);
  }

  /** 追蹤區貼在狀態列正下方、同寬（狀態列的大小由樣式決定，橫向與直向不同）；每秒最多量一次 */
  private place(now: number): void {
    this.placedAt = now;
    const status = this.root.querySelector<HTMLElement>(".hud-status");
    if (!status) return;
    const r = status.getBoundingClientRect();
    const rr = this.root.getBoundingClientRect();
    // Stage 9.6 第 5 段：多人模式的連線狀態列（.mp-bar，固定在狀態列下面那一排）如果和追蹤區同一欄 → 追蹤區排在它下面，不疊在一起
    const bar = document.querySelector<HTMLElement>(".mp-bar");
    const br = bar ? bar.getBoundingClientRect() : null;
    const below = br && br.height > 0 && br.left < r.right && br.right > r.left && br.bottom > r.bottom ? br.bottom : r.bottom;
    const key = `${Math.round(r.left - rr.left)}|${Math.round(below - rr.top)}|${Math.round(r.width)}`;
    if (key === this.placeKey || r.width <= 0) return;
    this.placeKey = key;
    this.el.style.left = `${Math.round(r.left - rr.left)}px`;
    this.el.style.top = `${Math.round(below - rr.top) + 6}px`;
    this.el.style.width = `${Math.round(r.width)}px`;
  }

  private claimableNow(id: string): boolean {
    return this.q.view().active.some((a) => a.id === id && a.claimable);
  }

  private showBanner(id: string, now: number): void {
    const a = this.q.view().active.find((x) => x.id === id);
    if (!a || !a.claimable) return;
    this.bannerQuest = id;
    this.bannerOn = true;
    this.bannerAt = now;
    this.bannerUntil = now + QUEST_BANNER_SHOW_MS;
    this.banner.dataset.quest = id;
    this.banner.innerHTML = "";
    const l1 = document.createElement("span");
    l1.className = "hqb-title";
    l1.textContent = `任務完成　${a.title}`;
    const l2 = document.createElement("span");
    l2.className = "hqb-text";
    l2.textContent = `獎勵：${a.reward}｜點一下領取`;
    this.banner.append(l1, l2);
    this.banner.classList.remove("armed", "claimed");
    this.banner.classList.add("show");
    this.stats.banners++;
  }

  private hideBanner(): void {
    this.bannerQuest = null;
    this.bannerOn = false;
    this.banner.classList.remove("show", "armed", "claimed");
    delete this.banner.dataset.quest;
  }

  private claim(id: string, from: "banner" | "tracker", now: number): void {
    const r = this.q.claim(id);
    if (r.ok) {
      if (from === "banner") this.stats.bannerClaims++;
      else this.stats.trackerClaims++;
      // 橫幅改成「已領取」停 2.2 秒（不能再點）
      this.bannerQuest = null;
      this.bannerOn = true;
      this.bannerUntil = now + 2200;
      delete this.banner.dataset.quest;
      this.banner.innerHTML = "";
      const l1 = document.createElement("span");
      l1.className = "hqb-title";
      l1.textContent = `已領取　${r.title}`;
      const l2 = document.createElement("span");
      l2.className = "hqb-text";
      l2.textContent = r.reward;
      this.banner.append(l1, l2);
      this.banner.classList.remove("armed");
      this.banner.classList.add("show", "claimed");
      this.hooks.afterClaim(true, `任務完成：${r.title}｜${r.reward}`);
    } else {
      this.stats.claimFails++;
      this.hooks.afterClaim(false, r.message);
    }
  }

  private tapTracker(): void {
    const t = this.current;
    if (t?.claimable) this.claim(t.id, "tracker", performance.now());
    else {
      this.stats.panelOpens++;
      this.hooks.openPanel();
    }
  }

  private tapBanner(): void {
    const id = this.bannerQuest;
    if (!id || !this.banner.classList.contains("armed")) return;
    this.claim(id, "banner", performance.now());
  }

  /** NPC 頭上的「！」：ids＝要標的 NPC；project 回 null 的不顯示 */
  updateMarks(project: QuestMarkProjector): void {
    const ids = this.q.enabled ? this.q.npcMarks() : [];
    for (const [id, el] of this.marks) {
      if (!ids.includes(id)) {
        el.remove();
        this.marks.delete(id);
      }
    }
    for (const id of ids) {
      let el = this.marks.get(id);
      if (!el) {
        el = document.createElement("div");
        el.className = "hud-quest-mark";
        el.dataset.npc = id;
        el.textContent = "！";
        this.root.appendChild(el);
        this.marks.set(id, el);
      }
      const p = project(id);
      el.style.display = p ? "block" : "none";
      if (p) el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  /** 自動測試用 */
  debug(): Record<string, unknown> {
    const rect = (e: HTMLElement): number[] => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
    };
    return {
      shown: this.el.style.display !== "none",
      quest: this.current?.id ?? null,
      title: this.titleEl.textContent,
      text: this.textEl.textContent,
      claimable: this.el.classList.contains("claimable"),
      locked: this.el.classList.contains("locked"),
      dim: this.dim,
      rect: rect(this.el),
      banner: { quest: this.bannerQuest, on: this.bannerOn, show: this.banner.classList.contains("show"), armed: this.banner.classList.contains("armed"), claimed: this.banner.classList.contains("claimed"), text: this.banner.textContent, rect: rect(this.banner) },
      pending: [...this.pending],
      marks: [...this.marks.entries()].map(([id, el]) => ({ id, visible: el.style.display !== "none", rect: rect(el) })),
      stats: { ...this.stats },
    };
  }
}
