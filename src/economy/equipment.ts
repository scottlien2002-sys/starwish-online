/**
 * Stage 9.4a 裝備：規則與資料層（純邏輯；單機與之後的多人伺服器共用同一份設定與同一組函式）。
 *
 * 已定案（使用者；docs/CORE_RULES.md）：
 *   - 每 5 等一階（Lv.5／10／15／20）；7 個欄位（武器、頭飾、衣服、褲子、鞋子、耳環、背部）；沒有稀有度、沒有套裝
 *   - 每件只有一條鑑定詞條；詞條種類與數值在 src/config/affixes.json（不可更改）
 *   - 鑑定紀錄、強化紀錄、掉落紀錄分開儲存
 * 製作端設計（未定案；src/config/equipment.json 的 test 區塊；理由見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §裝備）：
 *   - 各階基礎能力、NPC 價格、掉落率、鑑定費用、鑑定機率
 *   - 能力合成順序：(等級基礎 + 裝備固定值) × (1 + 詞條百分比合計)；生命是固定值相加；攻速相加後不超過 160
 * 正式區塊（official）的數值是 null → 不能購買、不能鑑定、不掉落（不自行假設數值）。
 *
 * 這一段（9.4a）還沒有接到遊戲畫面、戰鬥與伺服器；9.4b 接單機（背包、裝備欄、鐵匠鋪、掉落、戰鬥能力），9.4c 伺服器權威。
 * 強化（+1～+10）的成功率與材料尚未設計：plus 欄位先保留，固定為 0，不參與計算。
 */
import { EQUIP_SLOTS, type EquipSlot } from "../core/gameSave.ts";
import { clampAttackSpeed, CORE_RULES } from "../core/rules.ts";
import type { AffixConfig, AffixEntry } from "../config/validate.ts";
import { transact, type WalletState } from "./wallet.ts";

export type EquipKind = "weapon" | "armor";
export type EquipMode = "official" | "test";
/** 基礎能力種類：武器＝攻擊（百分點，與等級成長同單位）；防具＝防禦；飾品＝生命 */
export type BaseStat = "attack" | "defense" | "maxHp";
export type AffixStat = "attackSpeed" | "attack" | "hitRate" | "critRate" | "defense" | "maxHp" | "blockRate";

export interface RawEquipmentConfig {
  tiers: { tier: number; level: number; name: string }[];
  slots: { slot: EquipSlot; kind: EquipKind; variants: { id: string; name: string }[]; stat: BaseStat; base: number[] | null; price: number[] | null }[];
  rules: { bagSize: number; npcBuyRate: number | null };
  appraisal: { cost: number[] | null; statWeights: Record<EquipKind, number[]> | null; valueWeights: Record<string, number[]> | null };
  drops: { normal: number | null; elite: number | null; boss: number | null };
  test: {
    slots: Record<EquipSlot, { base: number[]; price: number[] }>;
    rules: { bagSize: number; npcBuyRate: number };
    appraisal: { cost: number[]; statWeights: Record<EquipKind, number[]>; valueWeights: Record<string, number[]> };
    drops: { normal: number; elite: number; boss: number };
  };
}

export interface EquipDef {
  /** 例：t1_weapon_sword、t3_clothes */
  id: string;
  name: string;
  slot: EquipSlot;
  kind: EquipKind;
  /** 1～4 */
  tier: number;
  /** 可裝備等級（5／10／15／20） */
  level: number;
  /** 武器種類（劍／杖）；防具是空字串 */
  variant: string;
  stat: BaseStat;
  /** null＝基礎能力未定案（正式區塊） */
  base: number | null;
  /** null＝價格未定案（不能購買） */
  price: number | null;
}

export interface EquipCfg {
  mode: EquipMode;
  defs: EquipDef[];
  bagSize: number;
  npcBuyRate: number | null;
  /** 各階鑑定費用；null＝未定案（不能鑑定） */
  appraisalCost: number[] | null;
  /** 詞條（種類與數值來自 affixes.json；權重來自 equipment.json，未定案時是 null） */
  affixes: Record<EquipKind, { stat: AffixStat; label: string; unit: "flat" | "percent"; values: number[]; statWeight: number | null; valueWeights: number[] | null }[]>;
  drops: { normal: number | null; elite: number | null; boss: number | null };
  missing: string[];
}

const defId = (tier: number, slot: EquipSlot, variant: string): string => `t${tier}_${slot}${variant ? `_${variant}` : ""}`;

export function resolveEquipment(mode: EquipMode, raw: RawEquipmentConfig, affix: AffixConfig): EquipCfg {
  const t = mode === "test" ? raw.test : null;
  const defs: EquipDef[] = [];
  for (const tier of raw.tiers) {
    for (const s of raw.slots) {
      const base = t ? t.slots[s.slot].base : s.base;
      const price = t ? t.slots[s.slot].price : s.price;
      for (const v of s.variants) {
        defs.push({
          id: defId(tier.tier, s.slot, v.id),
          name: `${tier.name}${v.name}`,
          slot: s.slot, kind: s.kind, tier: tier.tier, level: tier.level, variant: v.id, stat: s.stat,
          base: base ? (base[tier.tier - 1] ?? null) : null,
          price: price ? (price[tier.tier - 1] ?? null) : null,
        });
      }
    }
  }
  const ap = t ? t.appraisal : raw.appraisal;
  const group = (kind: EquipKind, entries: AffixEntry[]): EquipCfg["affixes"][EquipKind] =>
    entries.map((e, i) => ({
      stat: e.stat as AffixStat, label: e.label, unit: e.unit, values: [...e.values],
      statWeight: ap.statWeights ? (ap.statWeights[kind][i] ?? null) : null,
      valueWeights: ap.valueWeights ? (ap.valueWeights[String(e.values.length)] ?? null) : null,
    }));
  const cfg: EquipCfg = {
    mode, defs,
    bagSize: (t ? t.rules : raw.rules).bagSize,
    npcBuyRate: (t ? t.rules : raw.rules).npcBuyRate,
    appraisalCost: ap.cost ? [...ap.cost] : null,
    affixes: { weapon: group("weapon", affix.weapon), armor: group("armor", affix.armor) },
    drops: { ...(t ? t.drops : raw.drops) },
    missing: [],
  };
  if (defs.some((d) => d.base === null)) cfg.missing.push("裝備基礎能力");
  if (defs.some((d) => d.price === null)) cfg.missing.push("裝備價格");
  if (cfg.appraisalCost === null) cfg.missing.push("裝備鑑定費用");
  if ([...cfg.affixes.weapon, ...cfg.affixes.armor].some((a) => a.statWeight === null || a.valueWeights === null)) cfg.missing.push("裝備鑑定機率");
  if (cfg.drops.normal === null || cfg.drops.elite === null || cfg.drops.boss === null) cfg.missing.push("裝備掉落率");
  if (cfg.npcBuyRate === null) cfg.missing.push("裝備 NPC 收購價");
  return cfg;
}

/** 設定檢查（單元測試與開機時使用）：回傳錯誤訊息，空陣列＝通過 */
export function validateEquipment(cfg: EquipCfg): string[] {
  const errors: string[] = [];
  const levels = [...new Set(cfg.defs.map((d) => d.level))].sort((a, b) => a - b);
  if (JSON.stringify(levels) !== JSON.stringify([...CORE_RULES.equipmentTierLevels])) errors.push(`裝備等級階必須是 ${CORE_RULES.equipmentTierLevels.join("／")}，目前是 ${levels.join("／")}`);
  const slots = [...new Set(cfg.defs.map((d) => d.slot))];
  if (slots.length !== EQUIP_SLOTS.length || !EQUIP_SLOTS.every((s) => slots.includes(s))) errors.push("裝備欄位必須剛好是已定案的 7 個");
  if (new Set(cfg.defs.map((d) => d.id)).size !== cfg.defs.length) errors.push("裝備 id 重複");
  for (const d of cfg.defs) {
    if (d.base !== null && !(Number.isInteger(d.base) && d.base > 0)) errors.push(`${d.id}: 基礎能力必須是正整數`);
    if (d.price !== null && !(Number.isInteger(d.price) && d.price > 0)) errors.push(`${d.id}: 價格必須是正整數`);
    if ((d.kind === "weapon") !== (d.slot === "weapon")) errors.push(`${d.id}: 只有武器欄是武器`);
  }
  // 同一個欄位：階級越高，基礎能力與價格越高
  for (const a of cfg.defs) for (const b of cfg.defs) {
    if (a.slot !== b.slot || a.variant !== b.variant || a.tier >= b.tier) continue;
    if (a.base !== null && b.base !== null && a.base >= b.base) errors.push(`${a.id}／${b.id}: 基礎能力要隨階級增加`);
    if (a.price !== null && b.price !== null && a.price >= b.price) errors.push(`${a.id}／${b.id}: 價格要隨階級增加`);
  }
  if (cfg.appraisalCost && (cfg.appraisalCost.length !== 4 || cfg.appraisalCost.some((c) => !(Number.isInteger(c) && c > 0)))) errors.push("鑑定費用必須是 4 個正整數");
  for (const k of ["weapon", "armor"] as const) for (const a of cfg.affixes[k]) {
    if (a.statWeight !== null && !(a.statWeight > 0)) errors.push(`${k}.${a.stat}: 詞條機率必須是正數`);
    if (a.valueWeights !== null && (a.valueWeights.length !== a.values.length || a.valueWeights.some((w) => !(w > 0)))) errors.push(`${k}.${a.stat}: 數值機率的個數要和數值一樣多，而且都是正數`);
  }
  for (const [k, v] of Object.entries(cfg.drops)) if (v !== null && !(v >= 0 && v <= 1)) errors.push(`掉落率 ${k} 必須在 0～1`);
  if (cfg.npcBuyRate !== null && !(cfg.npcBuyRate > 0 && cfg.npcBuyRate < 1)) errors.push("NPC 收購比例必須在 0～1 之間（不能賣得比買的貴）");
  if (!(Number.isInteger(cfg.bagSize) && cfg.bagSize >= 7)) errors.push("裝備背包至少要放得下一整套");
  return errors;
}

export const findEquipDef = (cfg: EquipCfg, id: string): EquipDef | undefined => cfg.defs.find((d) => d.id === id);

// ---------------------------------------------------------------- 物品與存檔

export interface EquipAffix {
  stat: AffixStat;
  value: number;
}
export interface EquipItem {
  /** 這一件的唯一編號（同一種裝備可以有很多件，詞條各自不同） */
  uid: string;
  def: string;
  /** null＝還沒鑑定；鑑定後永久固定 */
  affix: EquipAffix | null;
  /** 強化等級（0～10）；強化系統尚未設計，目前固定 0 */
  plus: number;
}
/** 紀錄分開儲存（已定案）：掉落、鑑定、強化各一份；各保留最近 200 筆 */
export interface EquipDropRecord { uid: string; def: string; source: string; at: number }
export interface EquipAppraisalRecord { uid: string; def: string; stat: AffixStat; value: number; cost: number; at: number }
export interface EquipEnhanceRecord { uid: string; def: string; from: number; to: number; ok: boolean; at: number }

/** 詞條數值的版本：2＝生命值詞條 +25～100（使用者 2026-12-23 調整，原本 +50～200） */
export const AFFIX_REV = 2;

export interface EquipState {
  /** 存檔裡的詞條是哪一版數值（沒有＝第 1 版，讀檔時換算） */
  affixRev: number;
  bag: EquipItem[];
  /** 欄位 → 穿著的那一件（穿上時從 bag 移到 worn，不佔背包容量） */
  worn: Record<EquipSlot, EquipItem | null>;
  nextUid: number;
  dropLog: EquipDropRecord[];
  appraisalLog: EquipAppraisalRecord[];
  enhanceLog: EquipEnhanceRecord[];
}
const LOG_KEEP = 200;
const pushLog = <T>(log: T[], e: T): void => {
  log.push(e);
  if (log.length > LOG_KEEP) log.splice(0, log.length - LOG_KEEP);
};

export function newEquipState(): EquipState {
  return { affixRev: AFFIX_REV, bag: [], worn: Object.fromEntries(EQUIP_SLOTS.map((s) => [s, null])) as Record<EquipSlot, EquipItem | null>, nextUid: 1, dropLog: [], appraisalLog: [], enhanceLog: [] };
}

function affixAllowed(cfg: EquipCfg, kind: EquipKind, a: unknown): EquipAffix | null {
  if (!a || typeof a !== "object") return null;
  const { stat, value } = a as { stat?: unknown; value?: unknown };
  const entry = cfg.affixes[kind].find((e) => e.stat === stat);
  return entry && typeof value === "number" && entry.values.includes(value) ? { stat: entry.stat, value } : null;
}
function parseItem(cfg: EquipCfg, v: unknown, seen: Set<string>, oldAffix: boolean): EquipItem | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const def = typeof o.def === "string" ? findEquipDef(cfg, o.def) : undefined;
  if (!def || typeof o.uid !== "string" || !/^e\d{1,12}$/.test(o.uid) || seen.has(o.uid)) return null;
  seen.add(o.uid);
  // 詞條必須是這種裝備（武器／防具）允許的種類與數值；不合法 → 當成未鑑定（不會憑空多出能力）
  return { uid: o.uid, def: def.id, affix: affixAllowed(cfg, def.kind, oldAffix ? upgradeAffix(o.affix) : o.affix), plus: 0 };
}

/** 第 1 版的生命值詞條（50／100／150／200）→ 減半，保留原本抽到的等級（最高還是最高） */
function upgradeAffix(a: unknown): unknown {
  const x = a as { stat?: unknown; value?: unknown } | null;
  return x && typeof x === "object" && x.stat === "maxHp" && typeof x.value === "number" ? { ...x, value: x.value / 2 } : a;
}

/** 讀存檔：不認得的裝備、重複的 uid、不合法的詞條都丟掉；穿在錯的欄位 → 放回背包（背包滿了就丟掉多的） */
export function parseEquipState(v: unknown, cfg: EquipCfg): EquipState {
  const st = newEquipState();
  if (!v || typeof v !== "object") return st;
  const o = v as Record<string, unknown>;
  const seen = new Set<string>();
  const old = o.affixRev !== AFFIX_REV;
  const worn = (o.worn && typeof o.worn === "object" ? o.worn : {}) as Record<string, unknown>;
  const extra: EquipItem[] = [];
  for (const s of EQUIP_SLOTS) {
    const it = parseItem(cfg, worn[s], seen, old);
    if (!it) continue;
    if (findEquipDef(cfg, it.def)!.slot === s) st.worn[s] = it;
    else extra.push(it);
  }
  for (const x of Array.isArray(o.bag) ? o.bag : []) {
    const it = parseItem(cfg, x, seen, old);
    if (it) st.bag.push(it);
  }
  st.bag.push(...extra);
  st.bag.length = Math.min(st.bag.length, cfg.bagSize);
  const maxUid = [...seen].reduce((m, u) => Math.max(m, Number(u.slice(1))), 0);
  const n = Math.floor(Number(o.nextUid));
  st.nextUid = Math.max(maxUid + 1, Number.isFinite(n) && n > 0 ? n : 1);
  const logs = <T>(x: unknown): T[] => (Array.isArray(x) ? (x.filter((e) => e && typeof e === "object" && typeof (e as { uid?: unknown }).uid === "string").slice(-LOG_KEEP) as T[]) : []);
  st.dropLog = logs(o.dropLog);
  st.appraisalLog = logs(o.appraisalLog);
  st.enhanceLog = logs(o.enhanceLog);
  return st;
}

export type EquipFail = "unknown_item" | "bag_full" | "level_low" | "wrong_weapon" | "price_unset" | "not_enough_gold" | "already_appraised" | "appraisal_unset" | "worn";
export const EQUIP_FAIL_TEXT: Readonly<Record<EquipFail, string>> = Object.freeze({
  unknown_item: "沒有這件裝備。",
  bag_full: "裝備背包已滿。",
  level_low: "等級不足，還不能裝備。",
  wrong_weapon: "這個職業不能使用這種武器。",
  price_unset: "這件裝備的價格尚未定案。",
  not_enough_gold: "金幣不足。",
  already_appraised: "這件裝備已經鑑定過了，詞條不能更改。",
  appraisal_unset: "鑑定的費用與機率尚未定案。",
  worn: "穿在身上的裝備要先脫下。",
});

/** 放一件新裝備進背包（未鑑定）。背包滿了 → null（呼叫端決定：掉落就留在地上、購買就拒絕） */
export function addEquip(cfg: EquipCfg, st: EquipState, defIdStr: string, source: string, now = Date.now()): EquipItem | null {
  const def = findEquipDef(cfg, defIdStr);
  if (!def || st.bag.length >= cfg.bagSize) return null;
  const it: EquipItem = { uid: `e${st.nextUid++}`, def: def.id, affix: null, plus: 0 };
  st.bag.push(it);
  pushLog(st.dropLog, { uid: it.uid, def: def.id, source, at: now });
  return it;
}

/** 能不能穿（不改資料）。weapon＝角色目前使用的武器種類（劍／杖）；武器種類不同不能穿 */
export function wearBlocked(cfg: EquipCfg, st: EquipState, uid: string, level: number, weapon: string): EquipFail | null {
  const it = st.bag.find((x) => x.uid === uid);
  const def = it ? findEquipDef(cfg, it.def) : undefined;
  if (!it || !def) return "unknown_item";
  if (level < def.level) return "level_low";
  if (def.kind === "weapon" && def.variant !== weapon) return "wrong_weapon";
  return null;
}

/** 穿上：原本那一格的裝備換回背包（一進一出，背包不會因此變滿） */
export function wear(cfg: EquipCfg, st: EquipState, uid: string, level: number, weapon: string): { ok: true; slot: EquipSlot; replaced: EquipItem | null } | { ok: false; fail: EquipFail; message: string } {
  const fail = wearBlocked(cfg, st, uid, level, weapon);
  if (fail) return { ok: false, fail, message: EQUIP_FAIL_TEXT[fail] };
  const i = st.bag.findIndex((x) => x.uid === uid);
  const it = st.bag[i]!;
  const slot = findEquipDef(cfg, it.def)!.slot;
  const old = st.worn[slot];
  if (old) st.bag[i] = old;
  else st.bag.splice(i, 1);
  st.worn[slot] = it;
  return { ok: true, slot, replaced: old };
}

/** 脫下：背包滿了就不能脫 */
export function takeOff(cfg: EquipCfg, st: EquipState, slot: EquipSlot): { ok: true; item: EquipItem } | { ok: false; fail: EquipFail; message: string } {
  const it = st.worn[slot];
  if (!it) return { ok: false, fail: "unknown_item", message: EQUIP_FAIL_TEXT.unknown_item };
  if (st.bag.length >= cfg.bagSize) return { ok: false, fail: "bag_full", message: EQUIP_FAIL_TEXT.bag_full };
  st.worn[slot] = null;
  st.bag.push(it);
  return { ok: true, item: it };
}

// ---------------------------------------------------------------- 鑑定

function pickWeighted(weights: readonly number[], r: number): number {
  const total = weights.reduce((s, w) => s + w, 0);
  let x = Math.min(Math.max(r, 0), 0.999999999) * total;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i]!;
    if (x < 0) return i;
  }
  return weights.length - 1;
}

/** 抽一條詞條（r1 決定種類、r2 決定數值；都是 0～1）。機率未定案 → null */
export function rollAffix(cfg: EquipCfg, kind: EquipKind, r1: number, r2: number): EquipAffix | null {
  const list = cfg.affixes[kind];
  if (list.some((a) => a.statWeight === null || a.valueWeights === null)) return null;
  const a = list[pickWeighted(list.map((x) => x.statWeight!), r1)]!;
  return { stat: a.stat, value: a.values[pickWeighted(a.valueWeights!, r2)]! };
}

export const appraisalCost = (cfg: EquipCfg, def: EquipDef): number | null => (cfg.appraisalCost ? (cfg.appraisalCost[def.tier - 1] ?? null) : null);

export type LocalAppraiseResult = { ok: true; affix: EquipAffix; cost: number; gold: number; repeated: boolean } | { ok: false; fail: EquipFail; message: string };

/**
 * 單機鑑定（背包裡或穿在身上的都可以）：檢查 → 錢包 transact（抽到詞條才扣款；同一個 requestId 只處理一次）。
 * 已鑑定的不能重抽（每件只有一條、永久固定）。亂數由呼叫端提供（單機用存檔的亂數、伺服器用伺服器的亂數）。
 */
export function appraiseLocal(cfg: EquipCfg, wallet: WalletState, st: EquipState, uid: string, requestId: string, rand: () => number, now = Date.now()): LocalAppraiseResult {
  const it = st.bag.find((x) => x.uid === uid) ?? EQUIP_SLOTS.map((s) => st.worn[s]).find((x) => x?.uid === uid) ?? null;
  const def = it ? findEquipDef(cfg, it.def) : undefined;
  const no = (fail: EquipFail): LocalAppraiseResult => ({ ok: false, fail, message: EQUIP_FAIL_TEXT[fail] });
  if (!it || !def) return no("unknown_item");
  const prev = wallet.done[requestId];
  if (prev && prev.ok && it.affix) return { ok: true, affix: it.affix, cost: -prev.amount, gold: wallet.balance, repeated: true };
  if (it.affix) return no("already_appraised");
  const cost = appraisalCost(cfg, def);
  if (cost === null || rollAffix(cfg, def.kind, 0, 0) === null) return no("appraisal_unset");
  if (wallet.balance < cost) return no("not_enough_gold");
  const r = transact(wallet, requestId, "appraisal", cost, `equip:${def.id}:${it.uid}`, () => {
    const a = rollAffix(cfg, def.kind, rand(), rand());
    if (!a) return { ok: false, message: EQUIP_FAIL_TEXT.appraisal_unset };
    it.affix = a;
    return { ok: true, value: a };
  }, now);
  if (!r.ok) return no("not_enough_gold");
  pushLog(st.appraisalLog, { uid: it.uid, def: def.id, stat: it.affix!.stat, value: it.affix!.value, cost, at: now });
  return { ok: true, affix: it.affix!, cost, gold: r.balance, repeated: r.repeated };
}

// ---------------------------------------------------------------- 買賣

export const equipOfferId = (id: string): string => `equip:${id}`;

export function buyEquipBlocked(cfg: EquipCfg, st: EquipState, def: EquipDef | undefined, gold: number): { fail: EquipFail } | { cost: number } {
  if (!def) return { fail: "unknown_item" };
  if (def.price === null) return { fail: "price_unset" };
  if (st.bag.length >= cfg.bagSize) return { fail: "bag_full" };
  if (gold < def.price) return { fail: "not_enough_gold" };
  return { cost: def.price };
}

export type LocalEquipBuyResult = { ok: true; item: EquipItem | null; cost: number; gold: number; repeated: boolean } | { ok: false; fail: EquipFail; message: string };

/** 單機購買一件（未鑑定）：等級不夠也可以先買（穿的時候才檢查等級） */
export function buyEquipLocal(cfg: EquipCfg, wallet: WalletState, st: EquipState, defIdStr: string, requestId: string, now = Date.now()): LocalEquipBuyResult {
  const def = findEquipDef(cfg, defIdStr);
  const prev = wallet.done[requestId];
  if (prev && prev.ok && def) return { ok: true, item: null, cost: -prev.amount, gold: wallet.balance, repeated: true };
  const chk = buyEquipBlocked(cfg, st, def, wallet.balance);
  if ("fail" in chk) return { ok: false, fail: chk.fail, message: EQUIP_FAIL_TEXT[chk.fail] };
  const r = transact(wallet, requestId, "shopBuy", chk.cost, equipOfferId(def!.id), () => {
    const it = addEquip(cfg, st, def!.id, "shop", now);
    return it ? { ok: true, value: it } : { ok: false, message: EQUIP_FAIL_TEXT.bag_full };
  }, now);
  if (!r.ok) return { ok: false, fail: r.reason === "failed" ? "bag_full" : "not_enough_gold", message: r.message };
  return { ok: true, item: r.value, cost: chk.cost, gold: r.balance, repeated: r.repeated };
}

/** NPC 收購價（商店價 × 收購比例，至少 1）；價格或比例未定案 → null（不收購）。鑑定過的詞條不加價（沒有稀有度） */
export function equipSellPrice(cfg: EquipCfg, def: EquipDef): number | null {
  if (def.price === null || cfg.npcBuyRate === null) return null;
  return Math.max(1, Math.floor(def.price * cfg.npcBuyRate));
}

// ---------------------------------------------------------------- 掉落

/** 怪物等級 → 掉落的裝備階級：Lv.1～5 → 1 階（Lv.5 裝備）、6～10 → 2 階、11～15 → 3 階、16～20 → 4 階 */
export function dropTierForMonsterLevel(level: number): number {
  return Math.max(1, Math.min(4, Math.ceil(Math.max(1, Math.floor(level)) / CORE_RULES.equipmentTierLevelStep)));
}

/**
 * 怪物掉落裝備（未鑑定）：r1 決定掉不掉、r2 決定哪一種（該階的每一種裝備機率相同）。掉落率未定案 → 不掉。
 * 回傳裝備 id；單機與伺服器用同一個函式（伺服器決定結果）。
 */
export function rollEquipDrop(cfg: EquipCfg, monsterLevel: number, rank: "normal" | "elite" | "boss", r1: number, r2: number): string | null {
  const rate = cfg.drops[rank];
  if (rate === null || !(r1 < rate)) return null;
  const tier = dropTierForMonsterLevel(monsterLevel);
  const pool = cfg.defs.filter((d) => d.tier === tier);
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(Math.max(0, r2) * pool.length))]!.id;
}

// ---------------------------------------------------------------- 能力

export interface EquipBonus {
  /** 固定值（基礎能力） */
  attack: number;
  defense: number;
  maxHp: number;
  /** 詞條：百分比合計（攻擊、防禦）、固定值（攻速、生命已加進 maxHp）、機率加成（百分點） */
  attackPct: number;
  defensePct: number;
  attackSpeed: number;
  hitRate: number;
  critRate: number;
  blockRate: number;
}

/** 身上所有裝備的加成合計。基礎能力未定案（正式區塊）→ 該件的基礎能力不計；未鑑定 → 沒有詞條加成 */
export function equipBonus(cfg: EquipCfg, st: EquipState): EquipBonus {
  const b: EquipBonus = { attack: 0, defense: 0, maxHp: 0, attackPct: 0, defensePct: 0, attackSpeed: 0, hitRate: 0, critRate: 0, blockRate: 0 };
  for (const s of EQUIP_SLOTS) {
    const it = st.worn[s];
    const def = it ? findEquipDef(cfg, it.def) : undefined;
    if (!it || !def) continue;
    if (def.base !== null) b[def.stat] += def.base;
    const a = it.affix;
    if (!a) continue;
    if (a.stat === "attack") b.attackPct += a.value;
    else if (a.stat === "defense") b.defensePct += a.value;
    else b[a.stat] += a.value;
  }
  return b;
}

export interface EquippedStats {
  attack: number;
  attackSpeed: number;
  defense: number;
  maxHp: number;
  /** 機率加成（百分點；加在戰鬥規則的基礎命中／暴擊／格擋上，由戰鬥規則決定上限） */
  hitRate: number;
  critRate: number;
  blockRate: number;
}

/**
 * 等級基礎能力 + 裝備 → 角色能力（寵物加成在這之後套用）。
 * 攻擊、防禦：(基礎 + 裝備固定值) × (1 + 詞條百分比合計／100)，四捨五入；生命：相加；攻速：相加後不超過 160（已定案的上限）。
 */
export function applyEquipment(base: { attack: number; attackSpeed: number; defense: number; maxHp: number }, b: EquipBonus): EquippedStats {
  return {
    attack: Math.round((base.attack + b.attack) * (1 + b.attackPct / 100)),
    attackSpeed: clampAttackSpeed(base.attackSpeed + b.attackSpeed),
    defense: Math.round((base.defense + b.defense) * (1 + b.defensePct / 100)),
    maxHp: Math.round(base.maxHp + b.maxHp),
    hitRate: b.hitRate,
    critRate: b.critRate,
    blockRate: b.blockRate,
  };
}

/** 裝備說明文字（背包、商店共用）：「星芽之劍　Lv.5　攻擊 +12　攻速 +6」；未鑑定顯示「未鑑定」 */
export function equipText(cfg: EquipCfg, it: { def: string; affix: EquipAffix | null }): string {
  const def = findEquipDef(cfg, it.def);
  if (!def) return "？";
  const statName = { attack: "攻擊", defense: "防禦", maxHp: "生命" }[def.stat];
  const a = it.affix ? cfg.affixes[def.kind].find((e) => e.stat === it.affix!.stat) : null;
  const affix = it.affix && a ? `${a.label} +${it.affix.value}${a.unit === "percent" ? "%" : ""}` : "未鑑定";
  return `${def.name}　Lv.${def.level}　${def.base === null ? "" : `${statName} +${def.base}　`}${affix}`;
}
