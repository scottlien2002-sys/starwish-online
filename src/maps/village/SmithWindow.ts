/**
 * Stage 9.4b 鐵匠鋪視窗（鐵匠師傅・巴爾克）：購買裝備、鑑定、出售。這裡只有畫面；資料與規則在 EquipUi——
 * 單機＝LocalEquipment（存檔，立刻有結果）、多人＝MpEquipment（Stage 9.4c：伺服器，等回覆的期間按鈕先停用）。
 * iPhone 直向可操作：寬度 min(94vw, 460px)、內容可捲動、按鈕至少 44 px、右上角關閉。
 * 每次送出帶唯一 requestId（重複點擊不會重複扣款或重複入帳）。
 * 強化（+1～+10）尚未設計，這裡不提供。
 */
import { settle, type EquipUi, type MaybePromise } from "../../economy/equipUi.ts";

export type SmithTab = "buy" | "appraise" | "sell";

const CSS = `
.sw{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 10px);transform:translateX(-50%);width:min(94vw,460px);max-height:calc(100% - 20px);max-height:calc(100dvh - 20px);
display:none;flex-direction:column;box-sizing:border-box;padding:12px 12px 10px;border-radius:18px;z-index:60;color:#fbf6ea;font:15px/1.5 -apple-system,'PingFang TC','Noto Sans TC',sans-serif;
background:radial-gradient(120% 80% at 50% 0%,rgba(96,66,52,.97),rgba(40,26,22,.97));border:2px solid #e8c46e;box-shadow:0 10px 40px rgba(0,0,0,.5);touch-action:pan-y;-webkit-user-select:none;user-select:none}
.sw.open{display:flex}.sw *{box-sizing:border-box}
.sw-head{flex:none;display:flex;align-items:center;gap:10px}.sw-title{flex:1;min-width:0}.sw-name{font-weight:700;color:#f3d68b;font-size:17px}.sw-sub{font-size:12px;opacity:.8}
.sw-x{flex:none;width:44px;height:44px;border-radius:12px;border:1.5px solid rgba(232,196,110,.8);background:rgba(255,255,255,.06);color:#fbf6ea;font-size:22px;padding:0}
.sw-tabs{flex:none;display:flex;gap:6px;margin:8px 0 6px}.sw-tab{flex:1;min-height:44px;border-radius:10px;border:1.5px solid rgba(232,196,110,.5);background:rgba(255,255,255,.05);color:#fbf6ea;font:inherit;font-size:14px}
.sw-tab.on{background:rgba(232,196,110,.28);border-color:#e8c46e;font-weight:700}
.sw-msg{flex:none;min-height:20px;font-size:13px;color:#ffe9b0}
.sw-body{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
.sw-item{display:flex;align-items:center;gap:8px;padding:7px 8px;margin:6px 0;border-radius:12px;background:rgba(255,255,255,.07)}
.sw-item .sw-t{flex:1;min-width:0;font-size:14px}.sw-item small{opacity:.75}
.sw-item button{flex:none;min-width:84px;min-height:44px;border-radius:12px;border:1.5px solid #e8c46e;background:linear-gradient(180deg,#f3d68b,#d9a94a);color:#2a2040;font:700 14px -apple-system,'PingFang TC',sans-serif}
.sw-item button:disabled{opacity:.45}
.sw-tier{margin:8px 0 0;font-size:13px;color:#f3d68b}
`;

export class SmithWindow {
  readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly msgEl: HTMLDivElement;
  private readonly goldEl: HTMLSpanElement;
  private tab: SmithTab = "buy";
  private seq = 0;
  msg = "";
  /** 最近一次操作的結果（測試用） */
  lastResult: Record<string, unknown> | null = null;

  private readonly eq: EquipUi;
  private readonly gold: () => number;
  private readonly onClose: () => void;
  /** 多人：正在等伺服器回覆的操作數（> 0 時按鈕停用，避免同一件按兩次） */
  private pending = 0;

  constructor(eq: EquipUi, gold: () => number, onClose: () => void) {
    this.eq = eq;
    this.gold = gold;
    this.onClose = onClose;
    if (!document.getElementById("sw-css")) {
      const st = document.createElement("style");
      st.id = "sw-css";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const root = document.createElement("div");
    root.className = "sw smith-window";
    root.setAttribute("role", "dialog");
    for (const ev of ["pointerdown", "pointermove", "pointerup", "touchstart", "touchmove", "touchend", "wheel"]) root.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    root.innerHTML = `<div class="sw-head"><div class="sw-title"><div class="sw-name">鐵匠師傅・巴爾克</div><div class="sw-sub">裝備販售・鑑定・收購　<span class="sw-gold"></span></div></div><button type="button" class="sw-x" aria-label="關閉">×</button></div>
<div class="sw-tabs"><button type="button" class="sw-tab" data-tab="buy">購買</button><button type="button" class="sw-tab" data-tab="appraise">鑑定</button><button type="button" class="sw-tab" data-tab="sell">出售</button></div>
<div class="sw-msg"></div><div class="sw-body"></div>`;
    this.root = root;
    this.body = root.querySelector<HTMLDivElement>(".sw-body")!;
    this.msgEl = root.querySelector<HTMLDivElement>(".sw-msg")!;
    this.goldEl = root.querySelector<HTMLSpanElement>(".sw-gold")!;
    root.querySelector<HTMLButtonElement>(".sw-x")!.addEventListener("click", () => this.close());
    for (const b of root.querySelectorAll<HTMLButtonElement>(".sw-tab")) b.addEventListener("click", () => this.show(b.dataset.tab as SmithTab));
    document.body.appendChild(root);
  }

  get isOpen(): boolean {
    return this.root.classList.contains("open");
  }
  get where(): SmithTab | "closed" {
    return this.isOpen ? this.tab : "closed";
  }

  open(tab: SmithTab = "buy"): void {
    this.msg = "";
    this.root.classList.add("open");
    this.show(tab);
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.classList.remove("open");
    this.onClose();
  }

  show(tab: SmithTab): void {
    if (this.tab !== tab) this.body.scrollTop = 0;
    this.tab = tab;
    this.render();
  }

  private rid(kind: string): string {
    return `smith:${kind}:${Date.now().toString(36)}:${++this.seq}`;
  }

  /** 單機立刻有結果（回傳 boolean，和原本一樣）；多人要等伺服器（回傳 Promise，等待期間按鈕停用） */
  private run<T extends { ok: boolean }>(v: MaybePromise<T>, done: (r: T) => void): MaybePromise<boolean> {
    if (!(v instanceof Promise)) {
      done(v);
      this.render();
      return v.ok;
    }
    this.pending++;
    this.msg = "處理中…";
    this.render();
    return settle(
      v.catch((): T => ({ ok: false, fail: "error", message: "操作失敗，請再試一次。" }) as unknown as T),
      (r) => {
        this.pending--;
        done(r);
        this.render();
        return r.ok;
      },
    );
  }

  buy(def: string, requestId = this.rid("buy")): MaybePromise<boolean> {
    return this.run(this.eq.buy(def, requestId), (r) => {
      this.lastResult = { action: "buy", def, ...r };
      this.msg = r.ok ? `買了${this.eq.cfg.defs.find((d) => d.id === def)?.name ?? ""}（未鑑定），花了 ${r.cost} 金幣` : r.message;
    });
  }

  appraise(uid: string, requestId = this.rid("appraise")): MaybePromise<boolean> {
    return this.run(this.eq.appraise(uid, requestId), (r) => {
      const it = [...this.eq.bag(), ...this.eq.worn().flatMap((w) => (w.item ? [w.item] : []))].find((x) => x.uid === uid);
      this.lastResult = { action: "appraise", uid, ...r };
      this.msg = r.ok ? `鑑定結果：${r.text ?? it?.text ?? ""}（永久固定）${it?.affixPending ? "｜這個詞條戰鬥尚未生效" : ""}` : r.message;
    });
  }

  sell(uid: string, requestId = this.rid("sell")): MaybePromise<boolean> {
    return this.run(this.eq.sell(uid, requestId), (r) => {
      this.lastResult = { action: "sell", uid, ...r };
      this.msg = r.ok ? `賣出，得到 ${r.paid} 金幣` : r.message;
    });
  }

  private item(parent: HTMLElement, html: string, label: string, enabled: boolean, act: string, fn: () => void): void {
    const d = document.createElement("div");
    d.className = "sw-item";
    d.innerHTML = `<div class="sw-t">${html}</div>`;
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.disabled = !enabled || this.pending > 0;
    b.dataset.a = act;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      fn();
    });
    d.appendChild(b);
    parent.appendChild(d);
  }

  render(): void {
    const eq = this.eq;
    const gold = this.gold();
    for (const b of this.root.querySelectorAll<HTMLButtonElement>(".sw-tab")) b.classList.toggle("on", b.dataset.tab === this.tab);
    this.goldEl.textContent = `💰 ${gold}｜裝備背包 ${eq.bagCount}／${eq.cfg.bagSize}`;
    this.msgEl.textContent = this.msg;
    const keep = this.body.scrollTop;
    this.body.innerHTML = "";
    const note = (t: string): void => {
      const d = document.createElement("div");
      d.className = "sw-tier";
      d.innerHTML = t;
      this.body.appendChild(d);
    };
    if (this.tab === "buy") {
      note(`<small>買到的裝備都是未鑑定；等級不夠可以先買、到等級才能穿。${eq.cfg.mode === "test" ? "價格是測試設定。" : ""}${eq.remote ? "多人模式：裝備與金幣都在伺服器。" : ""}</small>`);
      let lv = 0;
      for (const o of eq.offers()) {
        if (o.level !== lv) {
          lv = o.level;
          note(`Lv.${lv} 裝備`);
        }
        this.item(this.body, `${o.text}<br><small>${o.price === null ? "價格尚未定案" : `${o.price} 金幣`}</small>`, "購買", o.price !== null && gold >= o.price && !eq.bagFull, `buy:${o.def}`, () => this.buy(o.def));
      }
    } else if (this.tab === "appraise") {
      note("<small>每件裝備只能鑑定一次，得到一條詞條，永久固定。穿在身上的也可以鑑定。命中、暴擊、格擋詞條在戰鬥中有效（基礎命中 95%、暴擊 10%、格擋 0%，詞條直接相加）。</small>");
      const list = [...eq.worn().flatMap((w) => (w.item ? [w.item] : [])), ...eq.bag()].filter((x) => !x.appraised);
      if (!list.length) note("沒有還沒鑑定的裝備。");
      for (const it of list) this.item(this.body, `${it.text}${it.worn ? "　<small>穿著中</small>" : ""}<br><small>${it.appraiseCost === null ? "鑑定費用尚未定案" : `鑑定費 ${it.appraiseCost} 金幣`}</small>`, "鑑定", it.appraiseCost !== null && gold >= it.appraiseCost, `appraise:${it.uid}`, () => this.appraise(it.uid));
    } else {
      note("<small>收購價是商店價的 3 成；鑑定過的不加價。穿在身上的要先脫下才能賣。</small>");
      const list = eq.bag();
      if (!list.length) note("裝備背包是空的。");
      for (const it of list) this.item(this.body, `${it.text}<br><small>${it.sellPrice === null ? "收購價格尚未定案" : `收購 ${it.sellPrice} 金幣`}</small>`, "出售", it.sellPrice !== null, `sell:${it.uid}`, () => this.sell(it.uid));
    }
    this.body.scrollTop = keep;
  }

  /** 測試用：目前畫面摘要 */
  state(): Record<string, unknown> {
    const x = this.root.querySelector<HTMLButtonElement>(".sw-x")!.getBoundingClientRect();
    return { open: this.isOpen, tab: this.where, msg: this.msg, last: this.lastResult, pending: this.pending, remote: this.eq.remote, buttons: [...this.body.querySelectorAll<HTMLButtonElement>("button")].map((b) => ({ a: b.dataset.a, disabled: b.disabled })), closeBtn: { w: x.width, h: x.height, inView: x.left >= 0 && x.top >= 0 && x.right <= window.innerWidth && x.bottom <= window.innerHeight }, hScroll: document.documentElement.scrollWidth - window.innerWidth };
  }
}
