/**
 * Stage 9.4b 裝備：單機版的操作層（純邏輯，可單元測試）。
 * 把 equipment.ts 的規則函式接到「一份角色存檔」上：裝備狀態、錢包、亂數、存檔時機。
 * 多人模式不使用這一層（裝備要由伺服器保管，9.4c）；多人模式下 WorldSession 不套用裝備能力、不掉落、鐵匠不營業。
 *
 * 生效的能力：基礎能力（攻擊、防禦、生命）與詞條的攻擊 %、防禦 %、生命、攻速；
 * 命中率、暴擊率、格擋率詞條從 Stage 9.4b-2 起接進單機戰鬥（bonus() → src/core/combatRules.ts 的 combatRates）。
 */
import { EQUIP_SLOTS, type EquipSlot } from "../core/gameSave.ts";
import { credit, type WalletState } from "./wallet.ts";
import type { EquipUi } from "./equipUi.ts";
import {
  addEquip,
  applyEquipment,
  appraisalCost,
  appraiseLocal,
  buyEquipLocal,
  EQUIP_FAIL_TEXT,
  equipBonus,
  equipSellPrice,
  equipText,
  findEquipDef,
  rollEquipDrop,
  takeOff,
  wear,
  wearBlocked,
  type AffixStat,
  type EquipAffix,
  type EquipBonus,
  type EquipCfg,
  type EquipDef,
  type EquipFail,
  type EquipItem,
  type EquipState,
  type LocalAppraiseResult,
  type LocalEquipBuyResult,
} from "./equipment.ts";

/**
 * 戰鬥規則還沒有接的詞條（鑑定得出來，但目前沒有效果）。
 * Stage 9.4b-2 起命中／暴擊／格擋已接進單機戰鬥（src/core/combatRules.ts）→ 現在是空的；保留這個清單給之後新增的詞條用。
 */
export const PENDING_AFFIX_STATS: readonly AffixStat[] = Object.freeze([]);
export const isPendingAffix = (a: EquipAffix | null): boolean => !!a && PENDING_AFFIX_STATS.includes(a.stat);

/** 商店的商品說明不需要「未鑑定」（買到的都是未鑑定，另外用一行說明） */
const UNAPPRAISED_SUFFIX = "　未鑑定";
const offerText = (t: string): string => (t.endsWith(UNAPPRAISED_SUFFIX) ? t.slice(0, -UNAPPRAISED_SUFFIX.length) : t);

export const SLOT_LABEL: Readonly<Record<EquipSlot, string>> = Object.freeze({ weapon: "武器", headwear: "頭飾", clothes: "衣服", pants: "褲子", shoes: "鞋子", earrings: "耳環", back: "背部" });

/** 畫面用的一件裝備 */
export interface EquipView {
  uid: string;
  def: string;
  name: string;
  slot: EquipSlot;
  level: number;
  /** 「星芽之劍　Lv.5　攻擊 +12　攻速 +6」 */
  text: string;
  appraised: boolean;
  /** 詞條已鑑定但戰鬥還沒套用（命中／暴擊／格擋） */
  affixPending: boolean;
  worn: boolean;
  /** 現在能不能穿（null＝可以；穿在身上的也是 null） */
  wearFail: EquipFail | null;
  appraiseCost: number | null;
  sellPrice: number | null;
}

export interface EquipOfferView {
  def: string;
  name: string;
  slot: EquipSlot;
  level: number;
  text: string;
  price: number | null;
}

export type EquipSellResult = { ok: true; paid: number; gold: number; repeated: boolean } | { ok: false; fail: EquipFail | "sell_unset"; message: string };

export interface LocalEquipmentOpts {
  /** 角色目前的等級與武器種類（劍／杖） */
  level(): number;
  weapon(): string;
  /** 0～1 的亂數（鑑定用；單機用存檔的亂數） */
  rand(): number;
  /** 資料有變動（存檔、更新畫面） */
  changed(): void;
}

export class LocalEquipment implements EquipUi {
  readonly cfg: EquipCfg;
  /** 單機：資料在存檔（EquipUi） */
  readonly remote = false;
  readonly state: EquipState;
  private readonly wallet: WalletState;
  private readonly o: LocalEquipmentOpts;

  constructor(cfg: EquipCfg, state: EquipState, wallet: WalletState, opts: LocalEquipmentOpts) {
    this.cfg = cfg;
    this.state = state;
    this.wallet = wallet;
    this.o = opts;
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
      affixPending: isPendingAffix(it.affix),
      worn,
      wearFail: worn ? null : wearBlocked(this.cfg, this.state, it.uid, this.o.level(), this.o.weapon()),
      appraiseCost: it.affix ? null : appraisalCost(this.cfg, def),
      sellPrice: worn ? null : equipSellPrice(this.cfg, def),
    };
  }

  /** 背包裡的裝備（取得順序） */
  bag(): EquipView[] {
    return this.state.bag.map((it) => this.view(it, false));
  }

  /** 身上 7 格（沒穿＝null） */
  worn(): { slot: EquipSlot; label: string; item: EquipView | null }[] {
    return EQUIP_SLOTS.map((s) => ({ slot: s, label: SLOT_LABEL[s], item: this.state.worn[s] ? this.view(this.state.worn[s]!, true) : null }));
  }

  /** 舊欄位（GameSave.equipment：欄位 → 裝備 id）用的對照 */
  wornDefs(): Record<EquipSlot, string | null> {
    return Object.fromEntries(EQUIP_SLOTS.map((s) => [s, this.state.worn[s]?.def ?? null])) as Record<EquipSlot, string | null>;
  }

  get bagCount(): number {
    return this.state.bag.length;
  }
  get bagFull(): boolean {
    return this.state.bag.length >= this.cfg.bagSize;
  }

  /** 鐵匠鋪的商品：自己武器種類的武器＋防具，依階級與欄位排序；價格未定案的也列出（不能買） */
  offers(): EquipOfferView[] {
    const weapon = this.o.weapon();
    return this.cfg.defs
      .filter((d: EquipDef) => d.kind !== "weapon" || d.variant === weapon)
      .map((d) => ({ def: d.id, name: d.name, slot: d.slot, level: d.level, text: offerText(equipText(this.cfg, { def: d.id, affix: null })), price: d.price }));
  }

  buy(defId: string, requestId: string): LocalEquipBuyResult {
    const r = buyEquipLocal(this.cfg, this.wallet, this.state, defId, requestId);
    if (r.ok && !r.repeated) this.o.changed();
    return r;
  }

  appraise(uid: string, requestId: string): LocalAppraiseResult {
    const r = appraiseLocal(this.cfg, this.wallet, this.state, uid, requestId, this.o.rand);
    if (r.ok && !r.repeated) this.o.changed();
    return r;
  }

  /** 賣給 NPC（背包裡的才能賣；穿在身上的要先脫下）。同一個 requestId 只入帳一次 */
  sell(uid: string, requestId: string): EquipSellResult {
    const prev = this.wallet.done[requestId];
    if (prev && prev.ok) return { ok: true, paid: prev.amount, gold: this.wallet.balance, repeated: true };
    const no = (fail: EquipFail | "sell_unset", message: string): EquipSellResult => ({ ok: false, fail, message });
    if (EQUIP_SLOTS.some((s) => this.state.worn[s]?.uid === uid)) return no("worn", EQUIP_FAIL_TEXT.worn);
    const i = this.state.bag.findIndex((x) => x.uid === uid);
    const def = i >= 0 ? findEquipDef(this.cfg, this.state.bag[i]!.def) : undefined;
    if (i < 0 || !def) return no("unknown_item", EQUIP_FAIL_TEXT.unknown_item);
    const paid = equipSellPrice(this.cfg, def);
    if (paid === null) return no("sell_unset", "收購價格尚未定案。");
    const c = credit(this.wallet, requestId, "shopSell", paid, `equip:${def.id}:${uid}`);
    if (!c.ok) return no("unknown_item", c.message);
    this.state.bag.splice(i, 1);
    this.o.changed();
    return { ok: true, paid, gold: this.wallet.balance, repeated: false };
  }

  wear(uid: string): ReturnType<typeof wear> {
    const r = wear(this.cfg, this.state, uid, this.o.level(), this.o.weapon());
    if (r.ok) this.o.changed();
    return r;
  }

  takeOff(slot: EquipSlot): ReturnType<typeof takeOff> {
    const r = takeOff(this.cfg, this.state, slot);
    if (r.ok) this.o.changed();
    return r;
  }

  /** 怪物掉落判定（r1 掉不掉、r2 哪一種）；回傳裝備 id 或 null */
  rollDrop(monsterLevel: number, rank: "normal" | "elite" | "boss", r1: number, r2: number): string | null {
    return rollEquipDrop(this.cfg, monsterLevel, rank, r1, r2);
  }

  /** 撿起地上的裝備（未鑑定）。背包滿了 → null（留在地上） */
  pickUp(defId: string, source: string): EquipView | null {
    const it = addEquip(this.cfg, this.state, defId, source);
    if (!it) return null;
    this.o.changed();
    return this.view(it, false);
  }

  bonus(): EquipBonus {
    return equipBonus(this.cfg, this.state);
  }

  /** 會改變背包選單按鈕或版面的資料（等級到了「穿上」要亮起來） */
  signature(): unknown {
    const sig = (x: EquipItem | null): unknown => (x ? [x.uid, x.affix?.stat ?? "", x.affix?.value ?? 0] : 0);
    return [this.o.level(), this.state.bag.map(sig), Object.values(this.state.worn).map(sig)];
  }

  /** 等級基礎能力 → 加上身上的裝備（寵物加成在這之後由寵物系統套用） */
  apply(base: { attack: number; attackSpeed: number; defense: number; maxHp: number }): { attack: number; attackSpeed: number; defense: number; maxHp: number } {
    const s = applyEquipment(base, this.bonus());
    return { attack: s.attack, attackSpeed: s.attackSpeed, defense: s.defense, maxHp: s.maxHp };
  }
}
