/**
 * Stage 9.3 消耗品（藥水）：純邏輯，單機與多人伺服器共用同一份規則與同一組函式。
 * - 定義與價格在 economy.json（test.consumables；正式區塊未定案 → 價格 null、不能購買）
 * - 使用條件：有庫存、沒有倒地、生命未滿（魔力藥水：魔力未滿）、等級足夠、共用冷卻結束
 * - Stage 9.5 第 4 段：魔力藥水（mana > 0 的品項）。和治療藥水共用同一個冷卻；快捷鍵先補生命、生命是滿的才補魔力
 * - 單機：數量存在 GameSave.consumables；購買用錢包的 transact（扣款與給物同時成功或同時不變、requestId 冪等）
 * - 多人：數量、金幣、冷卻都在伺服器（CharacterStore.buyItem／useItem），前端只送「買哪個、用哪個」
 * 設計與理由：docs/autonomous/GAME_DESIGN_DOCUMENT.md §藥水與 NPC 商店
 */
import { transact, type WalletState } from "./wallet.ts";

export interface ConsumableDef {
  id: string;
  name: string;
  icon: string;
  /** 回復的生命（固定值；超過上限的部分不計）。魔力藥水是 0 */
  heal: number;
  /** Stage 9.5：回復的魔力（固定值；超過上限的部分不計）。沒有這一項或 0＝治療藥水 */
  mana?: number;
  /** 使用與購買的最低等級 */
  minLevel: number;
  /** null＝價格未定案（不能購買） */
  price: number | null;
}

export interface ConsumableRules {
  /** 所有藥水共用的冷卻（秒） */
  cooldownSeconds: number;
  /** 每種藥水最多持有 */
  maxStack: number;
  /** 單次購買上限 */
  maxPerPurchase: number;
}

export interface ConsumableCfg {
  rules: ConsumableRules;
  items: ConsumableDef[];
}

export const EMPTY_CONSUMABLES: ConsumableCfg = Object.freeze({ rules: Object.freeze({ cooldownSeconds: 20, maxStack: 99, maxPerPurchase: 99 }), items: [] as ConsumableDef[] }) as ConsumableCfg;

/** 持有數量：id → 數量（只有設定裡存在的 id；整數 0～maxStack） */
export type ConsumableBag = Record<string, number>;

export const shopOfferId = (id: string): string => `shop:${id}`;

export function findConsumable(cfg: ConsumableCfg, id: string): ConsumableDef | undefined {
  return cfg.items.find((d) => d.id === id);
}
export function consumableByOffer(cfg: ConsumableCfg, offerId: string): ConsumableDef | undefined {
  return cfg.items.find((d) => shopOfferId(d.id) === offerId);
}

/** 讀存檔：不認得的 id 丟掉；數量不合法 → 0；超過上限 → 上限 */
export function parseConsumableBag(v: unknown, cfg: ConsumableCfg): ConsumableBag {
  const src = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: ConsumableBag = {};
  for (const d of cfg.items) {
    const n = Number(src[d.id]);
    out[d.id] = Number.isFinite(n) && n > 0 ? Math.min(cfg.rules.maxStack, Math.floor(n)) : 0;
  }
  return out;
}

/** Stage 9.5：是不是魔力藥水 */
export const isManaPotion = (d: ConsumableDef): boolean => (d.mana ?? 0) > 0;

/** 商品說明用的效果文字 */
export const potionEffectText = (d: ConsumableDef): string => (isManaPotion(d) ? `回復 ${d.mana} 魔力` : `回復 ${d.heal} 生命`);

/** 拿掉魔力藥水的設定（連到沒有 manaPotion 功能的舊伺服器時用：不顯示買不到、用不了的東西） */
export function withoutManaPotions(cfg: ConsumableCfg): ConsumableCfg {
  return { rules: cfg.rules, items: cfg.items.filter((d) => !isManaPotion(d)) };
}

export type UseFail = "unknown_item" | "none_left" | "down" | "hp_full" | "mp_full" | "level_low" | "cooldown";
export const USE_FAIL_TEXT: Readonly<Record<UseFail, string>> = Object.freeze({
  unknown_item: "沒有這種道具。",
  none_left: "沒有藥水了，到星芽村的星願商會購買。",
  down: "倒地中不能使用。",
  hp_full: "生命已滿。",
  mp_full: "魔力已滿。",
  level_low: "等級不足，還不能使用。",
  cooldown: "藥水冷卻中。",
});

export interface UseContext {
  hp: number;
  maxHp: number;
  down: boolean;
  level: number;
  /** 持有數量 */
  qty: number;
  /** 冷卻還剩幾秒（≤ 0＝可以用） */
  cooldownLeft: number;
  /** Stage 9.5：魔力（魔力藥水才需要；沒有給＝當成已滿，不能用） */
  mp?: number;
  maxMp?: number;
}

/** 能不能使用；可以 → null。檢查順序固定（單機與伺服器回同一個原因） */
export function useBlocked(def: ConsumableDef | undefined, c: UseContext): UseFail | null {
  if (!def) return "unknown_item";
  if (c.qty <= 0) return "none_left";
  if (c.down || c.hp <= 0) return "down";
  if (c.level < def.minLevel) return "level_low";
  if (isManaPotion(def)) {
    if (!((c.mp ?? 0) < (c.maxMp ?? 0))) return "mp_full";
  } else if (c.hp >= c.maxHp) return "hp_full";
  if (c.cooldownLeft > 0) return "cooldown";
  return null;
}

/** 實際回復量（不超過上限） */
export function healAmount(def: ConsumableDef, hp: number, maxHp: number): number {
  return Math.max(0, Math.min(def.heal, Math.floor(maxHp - hp)));
}

/** Stage 9.5：實際回復的魔力（不超過上限；魔力可能帶小數 → 補到整數的上限為止） */
export function manaAmount(def: ConsumableDef, mp: number, maxMp: number): number {
  return Math.max(0, Math.min(def.mana ?? 0, maxMp - mp));
}

export type BuyFail = "unknown_item" | "price_unset" | "bad_qty" | "level_low" | "stack_full" | "not_enough_gold";
export const BUY_FAIL_TEXT: Readonly<Record<BuyFail, string>> = Object.freeze({
  unknown_item: "沒有這項商品。",
  price_unset: "這項商品的價格尚未定案。",
  bad_qty: "數量不正確。",
  level_low: "等級不足，還不能購買。",
  stack_full: "已經到持有上限。",
  not_enough_gold: "金幣不足。",
});

/**
 * 購買前的檢查（不改任何資料）。數量必須是 1～maxPerPurchase 的整數（不自動修正：伺服器對不合法的請求一律拒絕）；
 * 買了會超過持有上限 → 整筆拒絕（不會只買一部分）。
 */
export function buyBlocked(cfg: ConsumableCfg, def: ConsumableDef | undefined, qty: number, have: number, level: number, gold: number): { fail: BuyFail } | { cost: number } {
  if (!def) return { fail: "unknown_item" };
  if (def.price === null) return { fail: "price_unset" };
  if (!Number.isInteger(qty) || qty < 1 || qty > cfg.rules.maxPerPurchase) return { fail: "bad_qty" };
  if (level < def.minLevel) return { fail: "level_low" };
  if (have + qty > cfg.rules.maxStack) return { fail: "stack_full" };
  const cost = def.price * qty;
  if (gold < cost) return { fail: "not_enough_gold" };
  return { cost };
}

export type LocalBuyResult = { ok: true; gold: number; qty: number; have: number; cost: number; repeated: boolean } | { ok: false; fail: BuyFail; message: string };

/**
 * 單機購買：檢查 → 錢包 transact（給物成功才扣款；同一個 requestId 只處理一次，重送不會再扣款也不會再給物）。
 */
export function buyLocal(cfg: ConsumableCfg, wallet: WalletState, bag: ConsumableBag, id: string, qty: number, level: number, requestId: string, now = Date.now()): LocalBuyResult {
  const def = findConsumable(cfg, id);
  const prev = wallet.done[requestId];
  if (prev && prev.ok && def) return { ok: true, gold: wallet.balance, qty, have: bag[def.id] ?? 0, cost: -prev.amount, repeated: true };
  const chk = buyBlocked(cfg, def, qty, def ? (bag[def.id] ?? 0) : 0, level, wallet.balance);
  if ("fail" in chk) return { ok: false, fail: chk.fail, message: BUY_FAIL_TEXT[chk.fail] };
  const r = transact(wallet, requestId, "shopBuy", chk.cost, `${shopOfferId(def!.id)}×${qty}`, () => {
    bag[def!.id] = (bag[def!.id] ?? 0) + qty;
    return { ok: true, value: true };
  }, now);
  if (!r.ok) return { ok: false, fail: "not_enough_gold", message: r.message };
  return { ok: true, gold: r.balance, qty, have: bag[def!.id]!, cost: chk.cost, repeated: r.repeated };
}

export type LocalUseResult = { ok: true; healed: number; hp: number; restored: number; mp: number; left: number; cooldownUntil: number } | { ok: false; fail: UseFail; message: string };

/**
 * 單機使用：檢查 → 扣 1 個 → 回傳新的生命、魔力與冷卻結束時間（clock 是遊戲時間，秒）。
 * 失敗時不扣數量、不進冷卻。
 */
export function useLocal(cfg: ConsumableCfg, bag: ConsumableBag, id: string, c: Omit<UseContext, "qty" | "cooldownLeft">, clock: number, cooldownUntil: number): LocalUseResult {
  const def = findConsumable(cfg, id);
  const fail = useBlocked(def, { ...c, qty: def ? (bag[def.id] ?? 0) : 0, cooldownLeft: cooldownUntil - clock });
  if (fail) return { ok: false, fail, message: USE_FAIL_TEXT[fail] };
  const mana = isManaPotion(def!);
  const healed = mana ? 0 : healAmount(def!, c.hp, c.maxHp);
  const restored = mana ? manaAmount(def!, c.mp ?? 0, c.maxMp ?? 0) : 0;
  bag[def!.id] = (bag[def!.id] ?? 0) - 1;
  return { ok: true, healed, hp: c.hp + healed, restored, mp: (c.mp ?? 0) + restored, left: bag[def!.id]!, cooldownUntil: clock + cfg.rules.cooldownSeconds };
}

/**
 * 快捷鍵要用哪一瓶：等級夠用、有庫存的裡面，選「不浪費」的最大瓶（缺的量 ≥ 回復量）；都會浪費就用最小瓶。
 * Stage 9.5：一顆藥水鍵管兩種，順序是
 *   1. 缺的生命 ≥ 最小那瓶治療藥水回復量的一半 → 治療藥水（生命優先）
 *   2. 魔力不滿而且有魔力藥水 → 魔力藥水（只缺一點生命時不會把藥水鍵卡在「浪費一瓶治療藥水」）
 *   3. 生命不滿 → 治療藥水（最小瓶；和 9.3 相同）
 *   4. 兩種都不需要 → 回傳一瓶讓呼叫端顯示原因（「生命已滿」「魔力已滿」）
 * 沒有給 mp／maxMp＝不考慮魔力藥水（和 9.3 完全相同）。要指定哪一瓶可以從背包選單按。⚠ 製作端設計。
 */
export function pickQuickPotion(cfg: ConsumableCfg, bag: ConsumableBag, level: number, hp: number, maxHp: number, mp?: number, maxMp?: number): ConsumableDef | null {
  const usable = cfg.items.filter((d) => (bag[d.id] ?? 0) > 0 && level >= d.minLevel);
  const heals = usable.filter((d) => !isManaPotion(d)).sort((a, b) => a.heal - b.heal);
  const manas = mp === undefined || maxMp === undefined ? [] : usable.filter(isManaPotion).sort((a, b) => a.mana! - b.mana!);
  const pickHeal = (): ConsumableDef => {
    const fit = heals.filter((d) => d.heal <= maxHp - hp);
    return fit.length ? fit[fit.length - 1]! : heals[0]!;
  };
  if (heals.length && maxHp - hp >= heals[0]!.heal / 2) return pickHeal();
  if (manas.length && mp! < maxMp!) {
    const fit = manas.filter((d) => d.mana! <= maxMp! - mp!);
    return fit.length ? fit[fit.length - 1]! : manas[0]!;
  }
  if (heals.length && hp < maxHp) return pickHeal();
  // 生命不滿但沒有治療藥水（也用不到魔力藥水）→ null（呼叫端提示「沒有藥水了」）；生命是滿的 → 回一瓶讓呼叫端說明原因
  if (hp < maxHp) return null;
  return heals[0] ?? manas[0] ?? null;
}

export const totalPotions = (cfg: ConsumableCfg, bag: ConsumableBag): number => cfg.items.reduce((s, d) => s + (bag[d.id] ?? 0), 0);
