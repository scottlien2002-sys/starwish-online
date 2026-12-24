import { EventBus } from "../core/events.ts";

export type HudEvents = {
  /** W1 只回饋按壓；W2 接上戰鬥系統 */
  skillPressed: { slot: SkillSlot };
};

export type SkillSlot = "attack" | "skill1" | "skill2" | "skill3" | "potion" | "rest";

/** Stage 9.3 藥水快捷鍵的顯示狀態 */
export interface PotionButtonState {
  /** 全部藥水的數量 */
  count: number;
  /** 冷卻還剩幾秒（≤ 0＝可以用） */
  cooldownLeft: number;
}

export interface BarValues {
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  exp: number;
  expToNext: number;
}

/**
 * 手機 HUD（DOM 疊在 canvas 上）。
 * 版面原則：狀態列在左上、系統資訊在右上、搖桿區在左下、技能在右下，四區互不重疊，皆避開安全區。
 */
export class Hud {
  readonly events = new EventBus<HudEvents>();
  readonly joystickZone: HTMLDivElement;
  private readonly root: HTMLElement;
  private readonly fpsEl: HTMLSpanElement;
  private readonly levelEl: HTMLSpanElement;
  private readonly bars: Record<"hp" | "mp" | "exp", { fill: HTMLDivElement; text: HTMLSpanElement }>;

  constructor(root: HTMLElement) {
    this.root = root;
    root.innerHTML = `
      <div class="hud-status" data-layout="status-panel">
        <div class="hud-name"><span class="hud-level">Lv.1</span> 初心者</div>
        ${barHtml("hp", "HP")}
        ${barHtml("mp", "MP")}
        ${barHtml("exp", "EXP")}
      </div>
      <div class="hud-system" data-layout="system-panel">
        <span class="hud-fps">-- FPS</span>
        <span class="hud-build">W1</span>
      </div>
      <div class="hud-joystick-zone" data-layout="joystick-zone" aria-label="移動搖桿"></div>
      <div class="hud-skills" aria-label="技能按鈕">
        <button class="skill-btn skill-attack" data-slot="attack" data-layout="btn-attack" aria-label="普通攻擊">攻擊</button>
        <button class="skill-btn skill-1" data-slot="skill1" data-layout="btn-skill1" aria-label="技能一">技1</button>
        <button class="skill-btn skill-2" data-slot="skill2" data-layout="btn-skill2" aria-label="技能二">技2</button>
        <button class="skill-btn skill-3" data-slot="skill3" data-layout="btn-skill3" aria-label="技能三">技3</button>
      </div>
      <div class="hud-toast" role="status"></div>
    `;

    this.joystickZone = must(root.querySelector<HTMLDivElement>(".hud-joystick-zone"));
    this.fpsEl = must(root.querySelector<HTMLSpanElement>(".hud-fps"));
    this.levelEl = must(root.querySelector<HTMLSpanElement>(".hud-level"));
    this.bars = {
      hp: barRefs(root, "hp"),
      mp: barRefs(root, "mp"),
      exp: barRefs(root, "exp"),
    };

    for (const btn of root.querySelectorAll<HTMLButtonElement>(".skill-btn")) this.bind(btn);
  }

  private bind(btn: HTMLButtonElement): void {
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add("pressed");
      this.events.emit("skillPressed", { slot: btn.dataset.slot as SkillSlot });
    });
    const release = (): void => btn.classList.remove("pressed");
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("pointerleave", release);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  private restBtn: HTMLButtonElement | null = null;

  /** 坐下／站起（單機世界模式）：用原本隱藏的技3 位置，按下仍送 skill3 */
  useRestButton(): void {
    this.restBtn = this.root.querySelector<HTMLButtonElement>(".skill-3");
    if (!this.restBtn) return;
    this.restBtn.style.display = "";
    this.setRest(false);
  }

  /**
   * Stage 9.4c：多人模式戰鬥地圖的「坐下」鍵（那裡技3 是技能鍵）。位置在藥水鍵正上方（和「寵物」同一列）；按下送 skillPressed { slot: "rest" }。
   */
  addRestButton(): void {
    if (this.restBtn) return;
    const host = this.root.querySelector<HTMLDivElement>(".hud-skills");
    if (!host) return;
    const b = document.createElement("button");
    b.className = "skill-btn skill-rest";
    b.dataset.slot = "rest";
    b.dataset.layout = "btn-rest";
    host.appendChild(b);
    this.bind(b);
    this.restBtn = b;
    this.setRest(false);
  }

  setRest(sitting: boolean): void {
    const b = this.restBtn;
    const t = sitting ? "站起" : "坐下";
    if (!b || b.textContent === t) return;
    b.textContent = t;
    b.setAttribute("aria-label", sitting ? "站起來" : "坐下休息（回復生命）");
  }

  private potionBtn: HTMLButtonElement | null = null;
  private potionKey = "";

  /**
   * Stage 9.3：藥水快捷鍵（只有世界模式的戰鬥地圖會加；舊測試頁沒有這顆按鈕，版面不變）。
   * 位置在「技1」左邊；按下送 skillPressed { slot: "potion" }。
   */
  addPotionButton(): void {
    if (this.potionBtn) return;
    const host = this.root.querySelector<HTMLDivElement>(".hud-skills");
    if (!host) return;
    const b = document.createElement("button");
    b.className = "skill-btn skill-potion";
    b.dataset.slot = "potion";
    b.dataset.layout = "btn-potion";
    b.setAttribute("aria-label", "使用治療藥水");
    b.innerHTML = `<span class="potion-icon">藥水</span><span class="potion-count">0</span>`;
    host.appendChild(b);
    this.bind(b);
    this.potionBtn = b;
    this.setPotion({ count: 0, cooldownLeft: 0 });
  }

  /** 數量與冷卻沒變就不寫 DOM */
  setPotion(v: PotionButtonState): void {
    const b = this.potionBtn;
    if (!b) return;
    const cd = v.cooldownLeft > 0 ? Math.ceil(v.cooldownLeft) : 0;
    const key = `${v.count}|${cd}`;
    if (key === this.potionKey) return;
    this.potionKey = key;
    b.classList.toggle("empty", v.count <= 0);
    b.classList.toggle("cooling", cd > 0);
    b.querySelector<HTMLSpanElement>(".potion-icon")!.textContent = cd > 0 ? `${cd}` : "藥水";
    b.querySelector<HTMLSpanElement>(".potion-count")!.textContent = `${v.count}`;
  }

  setLevel(level: number): void {
    const t = `Lv.${level}`;
    if (this.levelEl.textContent === t) return;
    this.levelEl.textContent = t;
  }

  setBars(v: BarValues): void {
    setBar(this.bars.hp, v.hp, v.maxHp);
    setBar(this.bars.mp, v.mp, v.maxMp);
    setBar(this.bars.exp, v.exp, v.expToNext, true);
  }

  setFps(fps: number): void {
    const t = `${Math.round(fps)} FPS`;
    if (this.fpsEl.textContent === t) return;
    this.fpsEl.textContent = t;
    this.fpsEl.classList.toggle("low", fps < 30);
  }

  private toastTimer: number | null = null;

  toast(message: string, ms = 2200): void {
    const el = this.root.querySelector<HTMLDivElement>(".hud-toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    // 新訊息取代舊訊息時，取消舊的隱藏計時，避免新訊息被提早收起
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      el.classList.remove("show");
      this.toastTimer = null;
    }, ms);
  }
}

function barHtml(kind: string, label: string): string {
  return `
    <div class="bar bar-${kind}">
      <div class="bar-fill"></div>
      <span class="bar-label">${label}</span>
      <span class="bar-text"></span>
    </div>`;
}

function barRefs(root: HTMLElement, kind: string): { fill: HTMLDivElement; text: HTMLSpanElement } {
  return {
    fill: must(root.querySelector<HTMLDivElement>(`.bar-${kind} .bar-fill`)),
    text: must(root.querySelector<HTMLSpanElement>(`.bar-${kind} .bar-text`)),
  };
}

/** Stage 7.4：數值沒變就不寫 DOM（原本每幀寫 6 次，觸發樣式重算） */
const barLast = new WeakMap<HTMLDivElement, string>();
function setBar(bar: { fill: HTMLDivElement; text: HTMLSpanElement }, value: number, max: number, percent = false): void {
  // Stage 9.1：經驗條在滿級（升級所需 0）時顯示 MAX
  const maxed = percent && max <= 0;
  const ratio = maxed ? 1 : max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const text = maxed ? "MAX" : percent ? `${(ratio * 100).toFixed(1)}%` : `${Math.round(value)}/${Math.round(max)}`;
  const key = `${ratio.toFixed(4)}|${text}`;
  if (barLast.get(bar.fill) === key) return;
  barLast.set(bar.fill, key);
  bar.fill.style.transform = `scaleX(${ratio})`;
  bar.text.textContent = text;
}

function must<T>(v: T | null): T {
  if (v === null) throw new Error("HUD element missing");
  return v;
}
