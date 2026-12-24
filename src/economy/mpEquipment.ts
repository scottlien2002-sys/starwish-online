/**
 * Stage 9.4c 裝備：多人版的操作層（純邏輯，可單元測試）。資料全部在伺服器：
 * - 讀：伺服器送來的背包訊息（inv：eq＝1 的道具＋角色的裝備欄）→ 和伺服器 EquipService.load 相同的整理方式
 *   （只算背包裡、這份設定認得的裝備；詞條必須是這種裝備允許的種類與數值，否則當成未鑑定）
 * - 寫：只送「買哪一種」「鑑定／賣／穿哪一件」「脫哪一格」；價格、詞條、能不能穿由伺服器決定。這裡的檢查只是讓按鈕提早變灰
 * - 逾時：用同一個請求編號再送一次（伺服器同一個編號只處理一次）
 * 說明文字、能不能穿的原因、收購價的算法都和單機用同一組函式（equipment.ts）。
 */
import { EQUIP_SLOTS, type EquipSlot } from "../core/gameSave.ts";
import { appraisalCost, EQUIP_FAIL_TEXT, equipBonus, equipSellPrice, equipText, findEquipDef, newEquipState, wearBlocked, type EquipAffix, type EquipBonus, type EquipCfg, type EquipDef, type EquipFail, type EquipItem, type EquipState } from "./equipment.ts";
import type { EquipActFail, EquipAppraiseOutcome, EquipBuyOutcome, EquipSellOutcome, EquipUi, EquipWearOutcome } from "./equipUi.ts";
import { SLOT_LABEL, type EquipOfferView, type EquipView } from "./localEquipment.ts";

/** 伺服器背包訊息裡和裝備有關的部分（multiplayer/shared/protocol.ts 的 InvMsg） */
export interface MpEquipInventory {
  items: readonly { uid: string; defId: string; location: string; version: number; eq?: 1; a?: { stat: string; value: number } }[];
  gold: number;
  equipment: Readonly<Record<string, string>>;
}

export interface MpEquipPort {
  /** 伺服器有沒有裝備功能（build.features 的 "equip"） */
  readonly supported: boolean;
  inventory(): MpEquipInventory | null;
  level(): number;
  weapon(): string;
  request(kind: string, payload: unknown, requestId?: string): Promise<{ ok: boolean; data?: unknown; err?: string; id?: string }>;
}

/** 伺服器的拒絕原因 → 畫面文字（裝備規則的原因和單機同一份；其餘是多人才有的） */
export const MP_EQUIP_FAIL_TEXT: Readonly<Record<string, string>> = Object.freeze({
  ...EQUIP_FAIL_TEXT,
  shop_village_only: "只能在星芽村的鐵匠鋪交易。",
  too_far: "離鐵匠巴爾克太遠了，走近一點再試。",
  down: "倒地中不能操作裝備。",
  busy: "動作結束後再換裝備。",
  version_conflict: "這件裝備的資料剛剛變了，請再試一次。",
  equip_failed: "裝備失敗，請再試一次。",
  timeout: "伺服器沒有回應，請再試一次。",
  rate: "操作太快，請稍候再試。",
  offline: "連線中斷，重新連線後再試。",
  unsupported: "伺服器尚未更新，多人模式還不能使用裝備。",
});

/** 請求編號：伺服器只接受英數、底線、減號，4～56 個字（同一個畫面請求仍對應同一個伺服器請求） */
export function mpEquipRequestId(requestId: string): string {
  return `q${requestId.replace(/[^A-Za-z0-9_-]/g, "").slice(-40)}`.padEnd(8, "0");
}

export class MpEquipment implements EquipUi {
  readonly cfg: EquipCfg;
  readonly remote = true;
  private readonly port: MpEquipPort;
  private cacheKey: MpEquipInventory | null = null;
  private cache: EquipState = newEquipState();

  constructor(cfg: EquipCfg, port: MpEquipPort) {
    this.cfg = cfg;
    this.port = port;
  }

  private affixOf(def: EquipDef, a: { stat: string; value: number } | undefined): EquipAffix | null {
    const entry = a ? this.cfg.affixes[def.kind].find((e) => e.stat === a.stat) : undefined;
    return entry && a && entry.values.includes(a.value) ? { stat: entry.stat, value: a.value } : null;
  }

  /** 伺服器背包 → 裝備狀態（背包訊息沒有換新的就用上次算好的） */
  state(): EquipState {
    const inv = this.port.inventory();
    if (inv === this.cacheKey) return this.cache;
    const st = newEquipState();
    if (inv) {
      const items: EquipItem[] = [];
      const slotOf = new Map<string, EquipSlot>();
      for (const i of inv.items) {
        const def = i.eq === 1 && i.location === "bag" ? findEquipDef(this.cfg, i.defId) : undefined;
        if (!def) continue;
        items.push({ uid: i.uid, def: def.id, affix: this.affixOf(def, i.a), plus: 0 });
        slotOf.set(i.uid, def.slot);
      }
      const wornUids = new Set<string>();
      for (const s of EQUIP_SLOTS) {
        const it = items.find((x) => x.uid === inv.equipment[s]);
        if (it && slotOf.get(it.uid) === s) {
          st.worn[s] = it;
          wornUids.add(it.uid);
        }
      }
      st.bag = items.filter((x) => !wornUids.has(x.uid));
    }
    this.cacheKey = inv;
    this.cache = st;
    return st;
  }

  private gold(): number {
    return this.port.inventory()?.gold ?? 0;
  }

  private view(it: EquipItem, worn: boolean): EquipView {
    const def = findEquipDef(this.cfg, it.def)!;
    return {
      uid: it.uid,
      def: def.id,
      name: def.name,
      slot: def.slot,
      level: def.level,
      text: equipText(this.cfg, it),
      appraised: !!it.affix,
      affixPending: false,
      worn,
      wearFail: worn ? null : wearBlocked(this.cfg, this.state(), it.uid, this.port.level(), this.port.weapon()),
      appraiseCost: it.affix ? null : appraisalCost(this.cfg, def),
      sellPrice: worn ? null : equipSellPrice(this.cfg, def),
    };
  }

  bag(): EquipView[] {
    return this.state().bag.map((it) => this.view(it, false));
  }
  worn(): { slot: EquipSlot; label: string; item: EquipView | null }[] {
    const st = this.state();
    return EQUIP_SLOTS.map((s) => ({ slot: s, label: SLOT_LABEL[s], item: st.worn[s] ? this.view(st.worn[s]!, true) : null }));
  }
  get bagCount(): number {
    return this.state().bag.length;
  }
  get bagFull(): boolean {
    return this.state().bag.length >= this.cfg.bagSize;
  }

  /** 和伺服器的目錄相同：有價格的、自己武器種類的武器＋防具 */
  offers(): EquipOfferView[] {
    const weapon = this.port.weapon();
    return this.cfg.defs
      .filter((d) => d.price !== null && (d.kind !== "weapon" || d.variant === weapon))
      .map((d) => ({ def: d.id, name: d.name, slot: d.slot, level: d.level, text: equipText(this.cfg, { def: d.id, affix: null }).replace(/　未鑑定$/, ""), price: d.price }));
  }

  bonus(): EquipBonus {
    return equipBonus(this.cfg, this.state());
  }

  signature(): unknown {
    const st = this.state();
    const sig = (x: EquipItem | null): unknown => (x ? [x.uid, x.affix?.stat ?? "", x.affix?.value ?? 0] : 0);
    return [this.port.level(), this.gold(), st.bag.map(sig), EQUIP_SLOTS.map((s) => sig(st.worn[s]))];
  }

  private fail(err: string | undefined): EquipActFail {
    const e = err ?? "error";
    return { ok: false, fail: e, message: MP_EQUIP_FAIL_TEXT[e] ?? `操作失敗（${e}）。` };
  }

  private async ask(kind: string, payload: unknown, requestId?: string): Promise<{ ok: boolean; data?: unknown; err?: string }> {
    if (!this.port.supported) return { ok: false, err: "unsupported" };
    const r = await this.port.request(kind, payload, requestId);
    return r.err === "timeout" ? this.port.request(kind, payload, r.id ?? requestId) : r;
  }

  async buy(defId: string, requestId: string): Promise<EquipBuyOutcome> {
    const r = await this.ask("eqbuy", { d: defId }, mpEquipRequestId(requestId));
    if (!r.ok) return this.fail(r.err);
    return { ok: true, cost: Number((r.data as { cost?: unknown } | undefined)?.cost ?? 0) };
  }

  async appraise(uid: string, requestId: string): Promise<EquipAppraiseOutcome> {
    const r = await this.ask("eqappr", { u: uid }, mpEquipRequestId(requestId));
    if (!r.ok) return this.fail(r.err);
    const d = (r.data ?? {}) as { d?: unknown; a?: { stat: string; value: number }; cost?: unknown };
    const def = typeof d.d === "string" ? findEquipDef(this.cfg, d.d) : undefined;
    return { ok: true, cost: Number(d.cost ?? 0), ...(def ? { text: equipText(this.cfg, { def: def.id, affix: this.affixOf(def, d.a) }) } : {}) };
  }

  async sell(uid: string, requestId: string): Promise<EquipSellOutcome> {
    const r = await this.ask("eqsell", { u: uid }, mpEquipRequestId(requestId));
    if (!r.ok) return this.fail(r.err);
    return { ok: true, paid: Number((r.data as { price?: unknown } | undefined)?.price ?? 0) };
  }

  async wear(uid: string): Promise<EquipWearOutcome> {
    // 等級與武器種類先在這裡擋（原因和伺服器相同），不用白跑一趟
    const local: EquipFail | null = wearBlocked(this.cfg, this.state(), uid, this.port.level(), this.port.weapon());
    if (local && local !== "unknown_item") return this.fail(local);
    const r = await this.ask("eqwear", { u: uid });
    return r.ok ? { ok: true } : this.fail(r.err);
  }

  async takeOff(slot: EquipSlot): Promise<EquipWearOutcome> {
    const r = await this.ask("eqoff", { s: slot });
    return r.ok ? { ok: true } : this.fail(r.err);
  }
}
