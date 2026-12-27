/**
 * Stage 9.3 NPC 商店與藥水（伺服器權威）。
 * - 商品、價格、回復量、冷卻、持有上限：economy.json（test.consumables；與單機同一份表、同一組檢查函式 src/economy/consumables.ts）
 * - 客戶端只送「買哪一項、幾個」「用哪一種」；金額、回復量、冷卻都由伺服器決定
 * - 購買：必須在星芽村、站在商會掌櫃附近；扣款與給物是 CharacterStore.buyItem 的同一個交易（原子＋requestId 冪等）
 * - Stage 9.5 第 4 段：魔力藥水（設定裡 mana > 0 的品項）——同一個 use 指令、同一個冷卻；回復的是伺服器的魔力。功能旗標 manaPotion
 * - 使用：先檢查（沒倒地、生命未滿／魔力未滿、等級、冷卻、有庫存）→ 冷卻先佔住（擋同時送兩次）→ CharacterStore.useItem 扣 1 個 → 補血
 *   扣完才發現已經倒地（資料庫往返期間被打倒）→ 把那 1 個退回，不補血
 */
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";
import { buyBlocked, consumableByOffer, findConsumable, healAmount, isManaPotion, manaAmount, shopOfferId, useBlocked, type ConsumableCfg } from "../../src/economy/consumables.ts";
import type { CharacterStore } from "./persistence/Store.ts";

/** 商會掌櫃的位置與可以購買的距離（互動半徑＋網路延遲寬容） */
const GUILD = NPC_SPOTS.find((n) => n.id === "guild")!;
export const SHOP_RULES = Object.freeze({ npc: Object.freeze({ x: GUILD.x, z: GUILD.z }), maxDistance: GUILD.interactR + 3 });

/** dup＝這是同一個請求重送（資料層回第一次的結果）；只給伺服器內部用（任務進度不重複算），不會送給前端 */
export type CmdOut = { ok: boolean; data?: unknown; err?: string; dup?: boolean };

/** 指令需要的玩家狀態（ServerPlayer 的子集，方便單獨測試） */
export interface ShopPlayer {
  characterId: string;
  x: number;
  z: number;
  down: boolean;
  cs: { hp: number; maxHp: number; mp: number; maxMp: number; level: number; gold: number; statsDirty: boolean };
}

/** 資料庫 request_id 的格式（^[A-Za-z0-9_-]{8,64}$）：加上前綴後仍要合法 */
const ridOk = (id: string): boolean => /^[A-Za-z0-9_-]{4,56}$/.test(id);

export class ShopService {
  /** 藥水共用冷卻：角色 → 可以再用的時間（Date.now() 毫秒）。換地圖、重連都還在；伺服器重啟後歸零 */
  private readonly readyAt = new Map<string, number>();
  readonly stats = { buys: 0, buyRejected: 0, uses: 0, useRejected: 0, refunds: 0 };
  private readonly cfg: ConsumableCfg;
  private readonly store: CharacterStore;

  constructor(store: CharacterStore, cfg: ConsumableCfg) {
    this.store = store;
    this.cfg = cfg;
  }

  /** 商店目錄（給前端顯示；價格以這裡為準） */
  catalog(): CmdOut {
    return { ok: true, data: { rules: { ...this.cfg.rules }, offers: this.cfg.items.map((d) => ({ o: shopOfferId(d.id), i: d.id, n: d.name, ic: d.icon, p: d.price, h: d.heal, m: d.mana ?? 0, lv: d.minLevel })) } };
  }

  cooldownLeftMs(characterId: string, now: number): number {
    return Math.max(0, (this.readyAt.get(characterId) ?? 0) - now);
  }

  async buy(p: ShopPlayer, map: string, id: string, payload: Record<string, unknown>): Promise<CmdOut> {
    const reject = (err: string): CmdOut => {
      this.stats.buyRejected++;
      return { ok: false, err };
    };
    if (!ridOk(id) || typeof payload.o !== "string" || payload.o.length > 48) return reject("bad_request");
    if (map !== "village") return reject("shop_village_only");
    if (Math.hypot(p.x - SHOP_RULES.npc.x, p.z - SHOP_RULES.npc.z) > SHOP_RULES.maxDistance) return reject("too_far");
    if (p.down) return reject("down");
    const def = consumableByOffer(this.cfg, payload.o);
    const qty = payload.n === undefined ? 1 : (payload.n as number);
    const rec = await this.store.get(p.characterId);
    if (!rec) return reject("bad_request");
    const have = (await this.store.listItems(p.characterId)).filter((i) => def && i.defId === def.id && i.location === "bag").reduce((a, i) => a + i.qty, 0);
    // 先用和單機相同的函式檢查（回同樣的原因）；真正的保證在 buyItem 的交易裡（金幣、上限都會再檢查一次）
    const chk = buyBlocked(this.cfg, def, qty, have, p.cs.level, rec.gold);
    if ("fail" in chk) return reject(chk.fail);
    const r = await this.store.buyItem(p.characterId, `buy-${id}`, def!.id, qty, chk.cost, this.cfg.rules.maxStack);
    if (!r.ok) return reject(r.err === "insufficient_gold" ? "not_enough_gold" : r.err);
    if (!r.dup) this.stats.buys++;
    p.cs.gold = r.balance;
    p.cs.statsDirty = true;
    return { ok: true, data: { i: def!.id, n: qty, cost: chk.cost, gold: r.balance, have: r.have }, ...(r.dup ? { dup: true } : {}) };
  }

  async use(p: ShopPlayer, id: string, payload: Record<string, unknown>, now: number): Promise<CmdOut> {
    const reject = (err: string, data?: unknown): CmdOut => {
      this.stats.useRejected++;
      return { ok: false, err, ...(data !== undefined ? { data } : {}) };
    };
    if (!ridOk(id) || typeof payload.i !== "string" || payload.i.length > 32) return reject("bad_request");
    const def = findConsumable(this.cfg, payload.i);
    const left = this.cooldownLeftMs(p.characterId, now);
    // 庫存由 useItem 在交易裡判定；這裡先檢查不需要資料庫的條件
    const fail = useBlocked(def, { hp: p.cs.hp, maxHp: p.cs.maxHp, mp: p.cs.mp, maxMp: p.cs.maxMp, down: p.down, level: p.cs.level, qty: 1, cooldownLeft: left / 1000 });
    if (fail) return reject(fail, fail === "cooldown" ? { until: now + left } : undefined);
    // 冷卻先佔住：同一位玩家同時送兩個不同 requestId 的使用，第二個會被冷卻擋下
    const until = now + this.cfg.rules.cooldownSeconds * 1000;
    this.readyAt.set(p.characterId, until);
    if (this.readyAt.size > 4000) for (const [k, t] of this.readyAt) if (t <= now) this.readyAt.delete(k);
    const r = await this.store.useItem(p.characterId, `use-${id}`, def!.id);
    if (!r.ok) {
      // 沒有扣到道具 → 不進冷卻
      if (this.readyAt.get(p.characterId) === until) this.readyAt.delete(p.characterId);
      return reject(r.err);
    }
    if (p.down || p.cs.hp <= 0) {
      // 扣完才倒地：退回 1 個（cost 0 的購買；上限 +1 避免剛好滿格時退不回去），不補血、不進冷卻
      await this.store.buyItem(p.characterId, `refund-${id}`, def!.id, 1, 0, this.cfg.rules.maxStack + 1);
      if (this.readyAt.get(p.characterId) === until) this.readyAt.delete(p.characterId);
      this.stats.refunds++;
      return reject("down");
    }
    // 魔力藥水補魔力（資料庫往返期間自然回復滿了 → 補 0，藥水照樣用掉；和治療藥水在往返期間被補滿時相同）
    const mana = isManaPotion(def!);
    const healed = mana ? 0 : healAmount(def!, p.cs.hp, p.cs.maxHp);
    const restored = mana ? manaAmount(def!, p.cs.mp, p.cs.maxMp) : 0;
    p.cs.hp += healed;
    p.cs.mp += restored;
    p.cs.statsDirty = true;
    this.stats.uses++;
    // 治療藥水的回覆和 9.3 相同；魔力藥水多帶 restored、mp
    return { ok: true, data: mana ? { i: def!.id, healed, hp: p.cs.hp, restored, mp: Math.floor(p.cs.mp), left: r.left, until } : { i: def!.id, healed, hp: p.cs.hp, left: r.left, until } };
  }
}
