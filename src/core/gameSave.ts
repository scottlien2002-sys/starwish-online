/**
 * Stage 7 統一存檔（本機 localStorage）：角色、生命、地圖位置、裝備欄、金幣、背包、寵物、商會掛賣。
 * 切換地圖（星芽村 ↔ 星芽原野）、重新整理頁面都從這裡讀回，資料不會遺失或重複。
 * ⚠ 正式多人遊戲的金幣、物品所有權、交易必須由伺服器保管；這份本機存檔只用於單機測試版。
 */
import { newSave as newPetSave, parseSave as parsePetSave, type PetSave } from "../pets/petSystem.ts";
import type { QuestState } from "../quests/questRules.ts";
import { newWallet, parseWallet, type WalletState } from "../economy/wallet.ts";

import { sanitizeProgress } from "./progression.ts";
import { parseSavedMp } from "./skillRules.ts";
import type { EquipState } from "../economy/equipment.ts";
export const GAME_SAVE_KEY = "starwish.stage7.save.v1";
/** Stage 8.8：三地圖連續世界（星芽村 ↔ 星芽原野 ↔ 星廢垃圾場） */
export type MapId = "village" | "starsprout" | "junkyard";
export const MAP_IDS: readonly MapId[] = ["village", "starsprout", "junkyard"];
export const MAP_NAME: Readonly<Record<MapId, string>> = { village: "星芽村", starsprout: "星芽原野", junkyard: "星廢垃圾場" };
export type Gender = "male" | "female";
/** 裝備欄（企劃確認的 7 格；裝備系統尚未接入，先保留欄位） */
export const EQUIP_SLOTS = ["weapon", "headwear", "clothes", "pants", "shoes", "earrings", "back"] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];

/** 角色外觀（髮型與職業預留 6 種；目前交付的是 hair01、初心者短劍／法杖） */
export interface Appearance {
  /** 髮型編號：hair01～hair06（目前只有 hair01 有模型） */
  hair: string;
  /** 髮色（#rrggbb；null = 模型原色） */
  hairColor: string | null;
  /** 武器類型：短劍（近戰）／法杖 */
  weapon: "sword" | "staff";
}
export const HAIR_SLOTS = ["hair01", "hair02", "hair03", "hair04", "hair05", "hair06"] as const;
export function defaultAppearance(): Appearance {
  return { hair: "hair01", hairColor: null, weapon: "sword" };
}
export function parseAppearance(v: unknown): Appearance {
  const a = (v && typeof v === "object" ? v : {}) as Partial<Appearance>;
  const d = defaultAppearance();
  return {
    hair: typeof a.hair === "string" && (HAIR_SLOTS as readonly string[]).includes(a.hair) ? a.hair : d.hair,
    hairColor: typeof a.hairColor === "string" && /^#[0-9a-f]{6}$/i.test(a.hairColor) ? a.hairColor.toLowerCase() : null,
    weapon: a.weapon === "staff" ? "staff" : "sword",
  };
}

/** 角色名稱：去頭尾空白、1～12 字、不含控制字元與 <>；不合法 → null */
export function parseCharName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f<>]/g, "").trim();
  return t.length >= 1 && [...t].length <= 12 ? t : null;
}
function parseCooldowns(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (typeof t === "number" && Number.isFinite(t) && /^[a-z0-9_]{1,32}$/i.test(k)) out[k] = t;
  return out;
}

/** 數量表（id → 0～999 的整數）；格式不對的項目丟掉 */
function parseCounts(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === "number" && Number.isFinite(n) && n > 0 && /^[a-z0-9_]{1,32}$/.test(k)) out[k] = Math.min(999, Math.floor(n));
  return out;
}

export interface LocalListing {
  listingId: string;
  uid: string;
  category: "item" | "equipment" | "pet";
  price: number;
  listedAt: number;
  expiresAt: number | null;
  status: "active" | "sold" | "cancelled" | "expired";
  /** 可堆疊道具掛賣時，交給交易系統保管的數量 */
  escrowQty?: number;
}

export interface GameSave {
  version: 1;
  createdAt: number;
  updatedAt: number;
  character: {
    gender: Gender;
    /** null = 滿血 */
    hp: number | null;
    /** Stage 9.5：魔力（null＝滿的；舊存檔沒有這個欄位 → 滿的）。上限只看等級（core/skillRules.ts 的 manaMax） */
    mp: number | null;
    map: MapId;
    x: number | null;
    z: number | null;
    yaw: number | null;
    deaths: number;
    /** Stage 7.2：等級與目前經驗（升級表為測試設定，見 core/progression.ts） */
    level: number;
    exp: number;
    /** Stage 7.2：模組化外觀（髮型、髮色、武器類型）；切換地圖保留 */
    appearance: Appearance;
    /** Stage 8.8：角色名稱（創角時輸入；舊存檔為 null → 畫面顯示「冒險者」） */
    name: string | null;
    /** Stage 8.8：職業（目前只有初心者；轉職系統尚未實作） */
    job: "novice";
    /** Stage 8.8：技能冷卻結束的實際時間（epoch ms）；換地圖、重新整理後還原（單機） */
    cooldowns: Record<string, number>;
    /** Stage 9.3：藥水共用冷卻結束的實際時間（epoch ms；0＝可以用）。不放在 cooldowns 裡（那份每次存技能冷卻時會整份重寫） */
    potionReadyAt: number;
  };
  /** 欄位 → 穿著的裝備 id（Stage 9.4b 起由 equip.worn 同步過來，給舊程式與檢查用；真正的資料在 equip） */
  equipment: Record<EquipSlot, string | null>;
  /** Stage 9.4b：裝備（背包、穿著、掉落／鑑定／強化紀錄）。舊存檔沒有這個欄位 → 空的。內容由 WorldSession 依目前設定整理（parseEquipState） */
  equip: EquipState;
  wallet: WalletState;
  pets: PetSave;
  market: { seq: number; listings: LocalListing[]; done: Record<string, unknown> };
  /** Stage 9.3：消耗品（藥水）持有數量 id → 數量；舊存檔沒有這個欄位 → {} */
  consumables: Record<string, number>;
  /** 已撿取的地上掉落物 uid（最近 300 個；防止重複領取） */
  lootClaimed: string[];
  lootSeq: number;
  /** Stage 9.6：任務（進行中的進度、已經領完獎勵的）。舊存檔沒有這個欄位 → 空的。內容由 WorldSession 依目前設定整理（parseQuestState） */
  quests: QuestState;
}

export function newGameSave(gender: Gender, startingGold: number, now = Date.now()): GameSave {
  return {
    version: 1,
    createdAt: now,
    updatedAt: now,
    character: { gender, hp: null, mp: null, map: "village", x: null, z: null, yaw: null, deaths: 0, level: 1, exp: 0, appearance: defaultAppearance(), name: null, job: "novice", cooldowns: {}, potionReadyAt: 0 },
    equipment: Object.fromEntries(EQUIP_SLOTS.map((s) => [s, null])) as Record<EquipSlot, string | null>,
    equip: { affixRev: 2, bag: [], worn: Object.fromEntries(EQUIP_SLOTS.map((s) => [s, null])) as EquipState["worn"], nextUid: 1, dropLog: [], appraisalLog: [], enhanceLog: [] },
    wallet: newWallet(startingGold),
    pets: newPetSave(),
    market: { seq: 0, listings: [], done: {} },
    consumables: {},
    lootClaimed: [],
    lootSeq: 0,
    quests: { active: {}, done: [] },
  };
}

export function parseGameSave(json: string | null): GameSave | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<GameSave>;
    if (v.version !== 1 || !v.character || !v.wallet || !v.pets) return null;
    const base = newGameSave(v.character.gender === "female" ? "female" : "male", 0, Number(v.createdAt) || Date.now());
    const c = v.character;
    const map: MapId = (MAP_IDS as readonly string[]).includes(String(c.map)) ? (c.map as MapId) : "village";
    return {
      ...base,
      updatedAt: Number(v.updatedAt) || base.updatedAt,
      character: {
        gender: base.character.gender,
        hp: typeof c.hp === "number" && c.hp > 0 ? c.hp : null,
        mp: parseSavedMp(c.mp),
        map,
        x: typeof c.x === "number" ? c.x : null,
        z: typeof c.z === "number" ? c.z : null,
        yaw: typeof c.yaw === "number" ? c.yaw : null,
        deaths: Math.max(0, Math.floor(Number(c.deaths) || 0)),
        ...sanitizeProgress(c.level, c.exp),
        appearance: parseAppearance(c.appearance),
        name: parseCharName(c.name),
        job: "novice",
        cooldowns: parseCooldowns(c.cooldowns),
        potionReadyAt: typeof c.potionReadyAt === "number" && Number.isFinite(c.potionReadyAt) && c.potionReadyAt > 0 ? c.potionReadyAt : 0,
      },
      equipment: { ...base.equipment, ...(v.equipment ?? {}) },
      // 內容在這裡不驗證（需要裝備設定）；WorldSession 建立時用 parseEquipState 整理，不認得的丟掉
      equip: v.equip && typeof v.equip === "object" ? (v.equip as EquipState) : base.equip,
      wallet: parseWallet(v.wallet),
      pets: parsePetSave(JSON.stringify(v.pets)),
      market: v.market && Array.isArray(v.market.listings) ? { seq: Number(v.market.seq) || 0, listings: v.market.listings, done: v.market.done ?? {} } : base.market,
      consumables: parseCounts(v.consumables),
      lootClaimed: Array.isArray(v.lootClaimed) ? v.lootClaimed.slice(-300) : [],
      lootSeq: Math.max(0, Math.floor(Number(v.lootSeq) || 0)),
      // 內容在這裡不驗證（需要任務設定）；WorldSession 建立時用 parseQuestState 整理
      quests: v.quests && typeof v.quests === "object" ? (v.quests as QuestState) : base.quests,
    };
  } catch {
    return null;
  }
}

export interface SaveStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export function loadGameSave(storage: SaveStorage): GameSave | null {
  try {
    return parseGameSave(storage.getItem(GAME_SAVE_KEY));
  } catch {
    return null;
  }
}

export function writeGameSave(storage: SaveStorage, save: GameSave, now = Date.now()): boolean {
  save.updatedAt = now;
  try {
    storage.setItem(GAME_SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

/** 地上掉落物的唯一編號（存檔內遞增，不會重複） */
export function nextLootUid(save: GameSave): string {
  save.lootSeq += 1;
  return `loot:${save.lootSeq}`;
}

/** 記錄已撿取；回傳 false = 這個掉落物已經被撿過（重複領取） */
export function claimLoot(save: GameSave, uid: string): boolean {
  if (save.lootClaimed.includes(uid)) return false;
  save.lootClaimed.push(uid);
  if (save.lootClaimed.length > 300) save.lootClaimed.splice(0, save.lootClaimed.length - 300);
  return true;
}

/** 切換地圖：記錄目的地與位置（之後由該地圖讀取） */
export function travel(save: GameSave, to: { map: MapId; x: number; z: number; yaw: number }): void {
  save.character.map = to.map;
  save.character.x = to.x;
  save.character.z = to.z;
  save.character.yaw = to.yaw;
}

/** 全部物品的唯一編號（檢查重複用）：背包個體、可堆疊道具、寵物 */
export function allUids(save: GameSave): string[] {
  const out: string[] = [];
  for (const b of save.pets.bag ?? []) out.push(b.id);
  for (const p of save.pets.pets) out.push(`pet:${p.id}`);
  return out;
}
