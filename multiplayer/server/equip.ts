/**
 * Stage 9.4c 裝備（伺服器權威）——第 2 段：指令的規則層。**還沒有接到 GameServer 的指令分派**（下一段）。
 * - 規則、價格、鑑定費用與機率：src/config/equipment.json＋affixes.json（和單機同一份表、同一組函式 src/economy/equipment.ts）
 * - 客戶端只送「買哪一種」「鑑定／賣／穿哪一件（uid）」「脫哪一格」；價格、詞條、能不能穿都由伺服器決定
 * - 買、鑑定、賣：必須在星芽村、站在鐵匠師傅巴爾克附近（互動半徑＋網路寬容）；扣款與給物／寫詞條是 CharacterStore 的同一個交易＋requestId 冪等
 * - 鑑定的亂數在伺服器擲；每件只能鑑定一次（資料層保證）
 * - 穿、脫：任何地圖都可以；檢查等級與武器種類；穿在身上的不佔裝備背包；脫下時背包滿了不能脫
 * - 能力：bonus(characterId) 回傳身上裝備的加成（快取；穿、脫、鑑定後更新），給戰鬥用（FieldCombat 下一段接）
 */
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";
import { EQUIP_SLOTS, type EquipSlot } from "../../src/core/gameSave.ts";
import { appraisalCost, equipBonus, equipSellPrice, findEquipDef, newEquipState, rollAffix, type EquipAffix, type EquipBonus, type EquipCfg, type EquipDef, type EquipState } from "../../src/economy/equipment.ts";
import type { CharacterStore, InventoryItem } from "./persistence/Store.ts";
import type { CmdOut } from "./shop.ts";

const SMITH = NPC_SPOTS.find((n) => n.id === "smith")!;
export const EQUIP_SHOP_RULES = Object.freeze({ npc: Object.freeze({ x: SMITH.x, z: SMITH.z }), maxDistance: SMITH.interactR + 3 });

/** 指令需要的玩家狀態（ServerPlayer 的子集，方便單獨測試） */
export interface EquipPlayer {
  characterId: string;
  lockEpoch: number;
  x: number;
  z: number;
  down: boolean;
  appearance: { weapon: string };
  cs: { level: number; gold: number; statsDirty: boolean };
}

const ridOk = (id: string): boolean => /^[A-Za-z0-9_-]{4,56}$/.test(id);
const isSlot = (s: unknown): s is EquipSlot => typeof s === "string" && (EQUIP_SLOTS as readonly string[]).includes(s);

/** 給前端的一件裝備（短欄位名，和其他指令一致）：u＝uid、d＝裝備 id、v＝版本、a＝詞條（沒有＝未鑑定）、w＝穿在哪一格 */
export interface EquipWire {
  u: string;
  d: string;
  v: number;
  a?: EquipAffix;
  w?: EquipSlot;
}

export class EquipService {
  readonly stats = { buys: 0, appraisals: 0, sells: 0, wears: 0, takeOffs: 0, rejected: 0 };
  private readonly bonusCache = new Map<string, EquipBonus>();
  private readonly wornCache = new Map<string, number>();
  private readonly store: CharacterStore;
  private readonly cfg: EquipCfg;
  private readonly rand: () => number;

  constructor(store: CharacterStore, cfg: EquipCfg, rand: () => number) {
    this.store = store;
    this.cfg = cfg;
    this.rand = rand;
  }

  private reject(err: string): CmdOut {
    this.stats.rejected++;
    return { ok: false, err };
  }

  private atSmith(p: EquipPlayer, map: string): string | null {
    if (map !== "village") return "shop_village_only";
    if (Math.hypot(p.x - EQUIP_SHOP_RULES.npc.x, p.z - EQUIP_SHOP_RULES.npc.z) > EQUIP_SHOP_RULES.maxDistance) return "too_far";
    if (p.down) return "down";
    return null;
  }

  /** 這位角色的裝備（只算 attrs.eq 的道具、這份設定認得的種類、詞條合法的）。worn＝角色的裝備欄指到的那一件（要放對欄位） */
  private async load(characterId: string): Promise<{ items: InventoryItem[]; st: EquipState; wornUids: Set<string> } | null> {
    const rec = await this.store.get(characterId);
    if (!rec) return null;
    const items = (await this.store.listItems(characterId)).filter((i) => i.attrs?.eq === 1 && i.state === "owned" && i.location === "bag" && !!findEquipDef(this.cfg, i.defId));
    const st = newEquipState();
    const wornUids = new Set<string>();
    for (const s of EQUIP_SLOTS) {
      const it = items.find((i) => i.uid === rec.equipment[s]);
      if (it && findEquipDef(this.cfg, it.defId)!.slot === s) {
        st.worn[s] = { uid: it.uid, def: it.defId, affix: this.affixOf(it), plus: 0 };
        wornUids.add(it.uid);
      }
    }
    for (const it of items) if (!wornUids.has(it.uid)) st.bag.push({ uid: it.uid, def: it.defId, affix: this.affixOf(it), plus: 0 });
    return { items, st, wornUids };
  }

  /** 資料庫裡的詞條必須是這種裝備允許的種類與數值，否則當成未鑑定（不會憑空多出能力） */
  private affixOf(it: InventoryItem): EquipAffix | null {
    const def = findEquipDef(this.cfg, it.defId);
    const a = it.attrs?.affix;
    const entry = def && a ? this.cfg.affixes[def.kind].find((e) => e.stat === a.stat) : undefined;
    return entry && a && entry.values.includes(a.value) ? { stat: entry.stat, value: a.value } : null;
  }

  private wire(l: { items: InventoryItem[]; st: EquipState }): EquipWire[] {
    return l.items.map((i) => {
      const a = this.affixOf(i);
      const slot = EQUIP_SLOTS.find((s) => l.st.worn[s]?.uid === i.uid);
      return { u: i.uid, d: i.defId, v: i.version, ...(a ? { a } : {}), ...(slot ? { w: slot } : {}) };
    });
  }

  /** 身上裝備的加成（戰鬥用）。沒有快取時讀一次資料庫；穿、脫、鑑定後自動更新 */
  async bonus(characterId: string): Promise<EquipBonus> {
    const hit = this.bonusCache.get(characterId);
    if (hit) return hit;
    return this.refresh(characterId);
  }
  /** 已經算好的加成（同步；還沒算過＝null → 呼叫端先用沒有裝備的能力） */
  cachedBonus(characterId: string): EquipBonus | null {
    return this.bonusCache.get(characterId) ?? null;
  }
  async refresh(characterId: string): Promise<EquipBonus> {
    const l = await this.load(characterId);
    const b = equipBonus(this.cfg, l?.st ?? newEquipState());
    if (this.bonusCache.size > 4000) {
      this.bonusCache.clear();
      this.wornCache.clear();
    }
    this.bonusCache.set(characterId, b);
    this.wornCache.set(characterId, l ? l.wornUids.size : 0);
    return b;
  }
  /** Stage 9.6：身上穿著幾件裝備（和 bonus 同一次讀取算出來的；任務的「穿著 N 件」目標用）。還沒算過＝0 */
  wornCount(characterId: string): number {
    return this.wornCache.get(characterId) ?? 0;
  }
  /** 玩家離線時清掉快取 */
  forget(characterId: string): void {
    this.bonusCache.delete(characterId);
    this.wornCache.delete(characterId);
  }

  /** 鐵匠鋪目錄＋自己的裝備（價格以這裡為準）。只列自己武器種類的武器 */
  async catalog(p: EquipPlayer): Promise<CmdOut> {
    const l = await this.load(p.characterId);
    if (!l) return this.reject("bad_request");
    const offers = this.cfg.defs.filter((d) => d.price !== null && (d.kind !== "weapon" || d.variant === p.appearance.weapon)).map((d) => ({ d: d.id, n: d.name, s: d.slot, lv: d.level, p: d.price, st: d.stat, b: d.base }));
    return { ok: true, data: { bagSize: this.cfg.bagSize, appraisalCost: this.cfg.appraisalCost, sellRate: this.cfg.npcBuyRate, offers, items: this.wire(l) } };
  }

  async buy(p: EquipPlayer, map: string, id: string, payload: Record<string, unknown>): Promise<CmdOut> {
    if (!ridOk(id) || typeof payload.d !== "string" || payload.d.length > 48) return this.reject("bad_request");
    const where = this.atSmith(p, map);
    if (where) return this.reject(where);
    const def = findEquipDef(this.cfg, payload.d);
    if (!def) return this.reject("unknown_item");
    if (def.price === null) return this.reject("price_unset");
    const r = await this.store.buyEquip(p.characterId, `eqbuy-${id}`, def.id, def.price, this.cfg.bagSize);
    if (!r.ok) return this.reject(r.err === "insufficient_gold" ? "not_enough_gold" : r.err);
    if (!r.dup) this.stats.buys++;
    p.cs.gold = r.balance;
    p.cs.statsDirty = true;
    return { ok: true, data: { u: r.item.uid, d: def.id, v: r.item.version, cost: def.price, gold: r.balance } };
  }

  /** 背包裡或穿在身上的都可以鑑定；每件一次 */
  async appraise(p: EquipPlayer, map: string, id: string, payload: Record<string, unknown>): Promise<CmdOut> {
    if (!ridOk(id) || typeof payload.u !== "string" || payload.u.length > 64) return this.reject("bad_request");
    const where = this.atSmith(p, map);
    if (where) return this.reject(where);
    const l = await this.load(p.characterId);
    const it = l?.items.find((i) => i.uid === payload.u);
    const def = it ? findEquipDef(this.cfg, it.defId) : undefined;
    if (!it || !def) return this.reject("unknown_item");
    const cost = appraisalCost(this.cfg, def);
    // 詞條在伺服器擲；重送同一個請求時資料層回第一次的結果，這裡擲出來的不會被採用
    const affix = rollAffix(this.cfg, def.kind, this.rand(), this.rand());
    if (cost === null || !affix) return this.reject("appraisal_unset");
    const r = await this.store.appraiseEquip(p.characterId, `eqappr-${id}`, it.uid, it.version, cost, affix);
    if (!r.ok) return this.reject(r.err === "insufficient_gold" ? "not_enough_gold" : r.err === "not_owner" ? "unknown_item" : r.err);
    if (!r.dup) this.stats.appraisals++;
    p.cs.gold = r.balance;
    p.cs.statsDirty = true;
    if (l!.wornUids.has(it.uid)) await this.refresh(p.characterId);
    return { ok: true, data: { u: it.uid, d: def.id, v: r.item.version, a: r.item.attrs!.affix, cost, gold: r.balance } };
  }

  /** 賣給鐵匠（商店價 × 收購比例；鑑定過的不加價）。穿在身上的要先脫下 */
  async sell(p: EquipPlayer, map: string, id: string, payload: Record<string, unknown>): Promise<CmdOut> {
    if (!ridOk(id) || typeof payload.u !== "string" || payload.u.length > 64) return this.reject("bad_request");
    const where = this.atSmith(p, map);
    if (where) return this.reject(where);
    const l = await this.load(p.characterId);
    const it = l?.items.find((i) => i.uid === payload.u);
    const def = it ? findEquipDef(this.cfg, it.defId) : undefined;
    if (!it || !def) {
      // 找不到這一件：可能是同一個請求重送（第一次已經賣掉了）→ 問資料層；是重送就回第一次的結果，不是就照常拒絕
      const again = await this.store.sellEquip(p.characterId, `eqsell-${id}`, payload.u, 0, 0);
      if (!again.ok || !again.dup) return this.reject("unknown_item");
      p.cs.gold = again.balance;
      return { ok: true, data: { u: payload.u, gold: again.balance, dup: 1 } };
    }
    if (l!.wornUids.has(it.uid)) return this.reject("worn");
    const price = equipSellPrice(this.cfg, def);
    if (price === null) return this.reject("price_unset");
    const r = await this.store.sellEquip(p.characterId, `eqsell-${id}`, it.uid, it.version, price);
    if (!r.ok) return this.reject(r.err === "equipped" ? "worn" : r.err === "not_owner" ? "unknown_item" : r.err);
    if (!r.dup) this.stats.sells++;
    p.cs.gold = r.balance;
    p.cs.statsDirty = true;
    return { ok: true, data: { u: it.uid, price, gold: r.balance } };
  }

  /** 能不能穿（和單機 wearBlocked 相同的條件與原因） */
  private wearFail(p: EquipPlayer, def: EquipDef): string | null {
    if (p.cs.level < def.level) return "level_low";
    if (def.kind === "weapon" && def.variant !== p.appearance.weapon) return "wrong_weapon";
    return null;
  }

  /** 穿上（原本那一格的換回背包：一進一出，背包不會因此變滿） */
  async wear(p: EquipPlayer, payload: Record<string, unknown>): Promise<CmdOut> {
    if (typeof payload.u !== "string" || payload.u.length > 64) return this.reject("bad_request");
    if (p.down) return this.reject("down");
    const l = await this.load(p.characterId);
    const it = l?.items.find((i) => i.uid === payload.u);
    const def = it ? findEquipDef(this.cfg, it.defId) : undefined;
    if (!it || !def) return this.reject("unknown_item");
    if (l!.wornUids.has(it.uid)) return { ok: true, data: { s: def.slot, u: it.uid } };
    const fail = this.wearFail(p, def);
    if (fail) return this.reject(fail);
    if (!(await this.store.equip(p.characterId, p.lockEpoch, def.slot, it.uid))) return this.reject("equip_failed");
    this.stats.wears++;
    p.cs.statsDirty = true;
    await this.refresh(p.characterId);
    return { ok: true, data: { s: def.slot, u: it.uid } };
  }

  /** 脫下：裝備背包滿了不能脫 */
  async takeOff(p: EquipPlayer, payload: Record<string, unknown>): Promise<CmdOut> {
    if (!isSlot(payload.s)) return this.reject("bad_request");
    if (p.down) return this.reject("down");
    const l = await this.load(p.characterId);
    if (!l) return this.reject("bad_request");
    if (!l.st.worn[payload.s]) return this.reject("unknown_item");
    if (l.st.bag.length >= this.cfg.bagSize) return this.reject("bag_full");
    if (!(await this.store.equip(p.characterId, p.lockEpoch, payload.s, null))) return this.reject("equip_failed");
    this.stats.takeOffs++;
    p.cs.statsDirty = true;
    await this.refresh(p.characterId);
    return { ok: true, data: { s: payload.s } };
  }
}
