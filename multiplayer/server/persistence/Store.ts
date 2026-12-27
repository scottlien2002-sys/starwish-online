/**
 * 角色資料持久層介面。
 * - 本機原型：MemoryStore（伺服器重開即清空，只用於開發測試）。
 * - 正式版：PostgreSQL（db/schema.sql，Stage 8.1 接上；需要時才申請資料庫主機）。
 * 版本控制：每次寫入都要帶 expectedVersion，與資料庫目前版本不同就拒絕（樂觀鎖），避免兩台伺服器或舊連線覆蓋新資料。
 * 工作階段鎖：同一角色同時只允許一個連線（lockEpoch 遞增，舊連線的寫入一律無效）。
 * ⚠ 單機版 localStorage 存檔不會被匯入成線上可信資料；線上角色一律由伺服器建立。
 */
import { randomBytes, randomUUID, createHash } from "node:crypto";
import type { AppearanceWire, Gender, MapId } from "../../shared/protocol.ts";

export interface CharacterRecord {
  id: string;
  /** Stage 8.5：所屬帳號（訪客角色為 null） */
  accountId: string | null;
  /** 資料區：test（測試伺服器）／prod（未來正式）。不同資料區的資料互相看不到 */
  realm: string;
  name: string;
  gender: Gender;
  appearance: AppearanceWire;
  level: number;
  exp: number;
  /** 金幣（伺服器權威；只能透過 changeGold 冪等異動） */
  gold: number;
  /** 裝備欄：slot → 道具 uid */
  equipment: Record<string, string>;
  map: MapId;
  x: number | null;
  z: number | null;
  yaw: number;
  version: number;
  lockEpoch: number;
  updatedAt: number;
}

export type SaveResult = { ok: true; version: number } | { ok: false; reason: "conflict" | "not_found" | "stale_lock"; current?: number };

/** 背包道具（每件 UUID；Stage 8.3 起由伺服器產生與異動） */
export interface InventoryItem {
  uid: string;
  defId: string;
  qty: number;
  state: "owned" | "listed" | "consumed";
  /** bag＝背包、storage＝倉庫 */
  location: "bag" | "storage";
  version: number;
  /** Stage 9.4c：裝備才有（eq＝1 表示這是一件裝備；affix＝鑑定詞條，沒有＝未鑑定；src＝來源）。一般道具沒有這個欄位 */
  attrs?: EquipAttrs;
}

/** Stage 9.4c：裝備的附加資料（存在 items.attrs） */
export interface EquipAttrs {
  eq: 1;
  affix?: { stat: string; value: number };
  src?: string;
}
/** 購買／鑑定裝備：balance＝異動後金幣、item＝異動後的那一件 */
export type EquipGoldResult = { ok: true; balance: number; item: InventoryItem; dup?: boolean } | { ok: false; err: string; dup?: boolean };
/** 裝備紀錄（已定案：掉落、鑑定紀錄分開儲存） */
export type EquipLogKind = "drop" | "appraise";
export interface EquipLogEntry {
  kind: EquipLogKind;
  uid: string;
  defId: string;
  /** drop：來源（怪物 id 等）；appraise：「stat:value」 */
  detail: string;
}

/**
 * Stage 9.6 第 4 段：任務獎勵（由伺服器的任務設定決定後傳入；客戶端不能指定內容）。
 * gold＝金幣、items＝可堆疊道具（藥水）、equip＝未鑑定的裝備（每個代號一件）。經驗不在這裡（由伺服器在記憶體加、照原本的方式存檔）。
 */
export interface QuestRewardGrant {
  gold: number;
  items: { defId: string; qty: number }[];
  equip: string[];
}
/** 領取任務獎勵：balance＝領完的金幣、equip＝這一次拿到的裝備。失敗（stale_lock／bad_request／stack_full／bag_full）都不記在冪等帳上 */
export type QuestClaimResult = { ok: true; balance: number; equip: InventoryItem[]; dup?: boolean } | { ok: false; err: string };

export type GoldResult = { ok: true; balance: number; dup?: boolean } | { ok: false; err: string; dup?: boolean };

export type ItemResult = { ok: true; item?: InventoryItem; dup?: boolean } | { ok: false; err: string; dup?: boolean };

/** Stage 9.3 商店購買（扣款＋給可堆疊道具，同一個交易）：balance＝購買後金幣、have＝購買後這種道具的持有數量 */
export type BuyResult = { ok: true; balance: number; have: number; dup?: boolean } | { ok: false; err: string; dup?: boolean };
/** Stage 9.3 使用可堆疊道具 1 個：left＝使用後剩下的數量 */
export type UseItemResult = { ok: true; left: number; dup?: boolean } | { ok: false; err: string; dup?: boolean };

/** Stage 8.5：帳號（與角色資料分開；一個帳號可以有多個角色） */
export interface AccountRecord {
  id: string;
  realm: string;
  username: string;
  passHash: string;
  failedCount: number;
  lockedUntil: number | null;
  createdAt: number;
}

export interface SessionRecord {
  accountId: string;
  expiresAt: number;
}

/** 交易的一方：交出的道具（uid＋目前版本）與金幣 */
export interface TradeSide {
  characterId: string;
  items: { uid: string; version: number }[];
  gold: number;
}

export type TradeResult = { ok: true; dup?: boolean; moved: number } | { ok: false; err: string; dup?: boolean };

/** 一個帳號最多幾個角色（測試設定；正式數量待企劃） */
export const MAX_CHARACTERS_PER_ACCOUNT_TEST = 4;

export interface CharacterStore {
  readonly kind: "memory" | "postgres";
  readonly realm: string;
  /** 建立訪客角色並回傳登入憑證（原型沒有帳號系統；Stage 8.x 接正式登入） */
  createGuest(name: string, gender: Gender, appearance: AppearanceWire, now: number): Promise<{ character: CharacterRecord; token: string }>;
  saveAppearance(characterId: string, lockEpoch: number, appearance: AppearanceWire): Promise<boolean>;
  /** 背包（Stage 8.1 只建立持久化接口與測試；遊戲內背包仍是本機測試資料，8.3 改由伺服器） */
  listItems(characterId: string): Promise<InventoryItem[]>;
  grantItem(characterId: string, requestId: string, defId: string, qty: number): Promise<ItemResult>;
  consumeItem(characterId: string, requestId: string, uid: string, expectedVersion: number): Promise<ItemResult>;
  /** 存入／取出倉庫（版本檢查＋冪等） */
  moveItem(characterId: string, requestId: string, uid: string, to: "bag" | "storage", expectedVersion: number): Promise<ItemResult>;
  /** 金幣異動（冪等；餘額不能為負） */
  changeGold(characterId: string, requestId: string, delta: number, reason: string): Promise<GoldResult>;
  /**
   * Stage 9.3 商店購買（原子＋冪等）：扣 cost 金幣並把 qty 個 defId 放進背包（同一種道具疊在同一格），兩件事同時成功或同時不變。
   * 金幣不足 → insufficient_gold；買了會超過 maxStack → stack_full；同一個 requestId 重送 → 回第一次的結果（dup），不會再扣款或再給物。
   * 價格與數量由伺服器的商店設定決定後傳入，不採用客戶端送來的金額。
   */
  buyItem(characterId: string, requestId: string, defId: string, qty: number, cost: number, maxStack: number): Promise<BuyResult>;
  /** Stage 9.3 使用背包裡的可堆疊道具 1 個（原子＋冪等）；沒有 → none_left。只扣數量，效果由呼叫端套用 */
  useItem(characterId: string, requestId: string, defId: string): Promise<UseItemResult>;
  /**
   * Stage 9.4c 裝備（每一件各自一格、不堆疊；都是原子＋冪等，價格與詞條由伺服器決定後傳入）。
   * 「裝備背包」＝attrs.eq 的道具裡，在背包、沒有穿在身上的那些；bagMax＝裝備背包格數上限。
   * - buyEquip：扣 cost、給 1 件未鑑定。失敗：bad_request／bag_full／insufficient_gold
   * - grantEquip：掉落撿取（不扣款；寫一筆掉落紀錄）。失敗：bad_request／bag_full
   * - appraiseEquip：扣 cost、寫入詞條（只能一次）。失敗：not_owner／version_conflict／already_appraised／insufficient_gold
   * - sellEquip：道具消失、入帳 price。失敗：not_owner／version_conflict／equipped（穿在身上的要先脫下）
   */
  buyEquip(characterId: string, requestId: string, defId: string, cost: number, bagMax: number): Promise<EquipGoldResult>;
  grantEquip(characterId: string, requestId: string, defId: string, bagMax: number, source: string): Promise<ItemResult>;
  appraiseEquip(characterId: string, requestId: string, uid: string, expectedVersion: number, cost: number, affix: { stat: string; value: number }): Promise<EquipGoldResult>;
  sellEquip(characterId: string, requestId: string, uid: string, expectedVersion: number, price: number): Promise<GoldResult>;
  /** 掉落或鑑定紀錄（依發生順序） */
  listEquipLog(characterId: string, kind: EquipLogKind): Promise<EquipLogEntry[]>;
  /** 等級與經驗（工作階段鎖檢查） */
  saveProgress(characterId: string, lockEpoch: number, level: number, exp: number): Promise<boolean>;
  // ---------------- Stage 9.6 第 4 段：任務 ----------------
  /** 這個角色的任務狀態（原始 JSON；沒有存過＝{}；找不到角色＝null）。內容由呼叫端用 parseQuestState 整理，資料層不解讀 */
  getQuests(characterId: string): Promise<unknown>;
  /** 存任務進度（工作階段鎖檢查：舊連線不能蓋掉新連線的進度） */
  saveQuests(characterId: string, lockEpoch: number, quests: unknown): Promise<boolean>;
  /**
   * 領取任務獎勵（原子＋冪等）：金幣、藥水、未鑑定的裝備、領完之後的任務狀態，同時寫入或同時不變。
   * - 同一個 requestId 成功過 → 回第一次的結果（dup），不會再發。
   * - 放不下（藥水超過 limits.maxStack → stack_full；裝備背包空位不夠 → bag_full）、工作階段鎖不符（stale_lock）、參數不對（bad_request）
   *   → 什麼都不改、**不記帳**（騰出空位後同一個 requestId 可以再領）。
   * - 裝備寫一筆掉落紀錄（來源 source，例如 quest:m05）。
   */
  claimQuestReward(characterId: string, lockEpoch: number, requestId: string, grant: QuestRewardGrant, quests: unknown, limits: { maxStack: number; bagMax: number }, source: string): Promise<QuestClaimResult>;
  /** 裝備（只能裝自己背包裡的道具） */
  equip(characterId: string, lockEpoch: number, slot: string, uid: string | null): Promise<boolean>;
  close(): Promise<void>;
  /** 用憑證找角色（只存憑證雜湊） */
  findByToken(token: string): Promise<CharacterRecord | null>;
  /** 取得工作階段鎖：回傳新的 lockEpoch，舊的連線之後的寫入都會被拒絕 */
  acquireLock(characterId: string): Promise<number>;
  savePosition(characterId: string, expectedVersion: number, lockEpoch: number, patch: { map: MapId; x: number; z: number; yaw: number }, now: number): Promise<SaveResult>;
  get(characterId: string): Promise<CharacterRecord | null>;

  // ---------------- Stage 8.5：帳號 ----------------
  createAccount(username: string, passHash: string, now: number): Promise<{ ok: true; account: AccountRecord } | { ok: false; err: "taken" }>;
  findAccount(username: string): Promise<AccountRecord | null>;
  /** 登入失敗：累計次數，達到上限就鎖定一段時間 */
  loginFailed(accountId: string, now: number, maxFails: number, lockMs: number): Promise<void>;
  loginOk(accountId: string, now: number): Promise<void>;
  /** 登入憑證：只存 SHA-256 雜湊 */
  createSession(accountId: string, tokenHash: string, expiresAt: number, now: number): Promise<void>;
  findSession(tokenHash: string, now: number): Promise<SessionRecord | null>;
  revokeSession(tokenHash: string, now: number): Promise<void>;
  listCharacters(accountId: string): Promise<CharacterRecord[]>;
  /** 帳號下建立角色（同時發角色重連憑證）；超過上限回傳 null */
  createCharacter(accountId: string, name: string, gender: Gender, appearance: AppearanceWire, now: number): Promise<{ character: CharacterRecord; token: string } | null>;
  /**
   * 兩位玩家交易（原子）：雙方道具（版本須相符、在背包、未裝備、未掛賣）與金幣一次交換；
   * 任何一項不符全部不生效。requestId 在雙方的請求紀錄各記一筆，同一筆交易只會成交一次。
   */
  trade(requestId: string, a: TradeSide, b: TradeSide): Promise<TradeResult>;
}

/**
 * Stage 9.6：把任務獎勵整理成「金幣、每種道具的總數、裝備清單」；內容不合法回 null（記憶體版與 PostgreSQL 版共用，兩邊的檢查相同）。
 * 合法：金幣是不小於 0 的整數；道具代號不是空的、數量是正整數；裝備代號不是空的。
 */
export function questGrantTotals(g: QuestRewardGrant): { gold: number; items: [string, number][]; equip: string[] } | null {
  if (!g || !Number.isInteger(g.gold) || g.gold < 0 || !Array.isArray(g.items) || !Array.isArray(g.equip)) return null;
  const items = new Map<string, number>();
  for (const i of g.items) {
    if (!i || typeof i.defId !== "string" || !i.defId || !Number.isInteger(i.qty) || i.qty <= 0) return null;
    items.set(i.defId, (items.get(i.defId) ?? 0) + i.qty);
  }
  for (const e of g.equip) if (typeof e !== "string" || !e) return null;
  return { gold: g.gold, items: [...items], equip: [...g.equip] };
}

export const hashToken = (t: string): string => createHash("sha256").update(t).digest("hex");
export const newToken = (): string => randomBytes(24).toString("base64url");

export class MemoryStore implements CharacterStore {
  readonly kind = "memory" as const;
  readonly realm: string;
  private readonly chars = new Map<string, CharacterRecord>();
  private readonly tokens = new Map<string, string>();
  private readonly items = new Map<string, InventoryItem & { owner: string }>();
  private readonly ledger = new Map<string, ItemResult | GoldResult | TradeResult | BuyResult | UseItemResult | EquipGoldResult | QuestClaimResult>();
  /** Stage 9.6：任務狀態（JSON 字串；不放進 CharacterRecord——那個物件到處被複製） */
  private readonly quests = new Map<string, string>();
  private readonly equipLog: (EquipLogEntry & { owner: string })[] = [];
  private readonly accounts = new Map<string, AccountRecord>();
  private readonly sessions = new Map<string, SessionRecord & { revoked: boolean }>();

  constructor(realm = "test") {
    this.realm = realm;
  }

  async createGuest(name: string, gender: Gender, appearance: AppearanceWire, now: number): Promise<{ character: CharacterRecord; token: string }> {
    const c: CharacterRecord = { id: randomUUID(), accountId: null, realm: this.realm, name, gender, appearance: { ...appearance }, level: 1, exp: 0, gold: 0, equipment: {}, map: "village", x: null, z: null, yaw: 0, version: 1, lockEpoch: 0, updatedAt: now };
    this.chars.set(c.id, c);
    const token = newToken();
    this.tokens.set(hashToken(token), c.id);
    return { character: { ...c }, token };
  }

  async findByToken(token: string): Promise<CharacterRecord | null> {
    const id = this.tokens.get(hashToken(token));
    const c = id ? this.chars.get(id) : undefined;
    return c ? { ...c } : null;
  }

  async acquireLock(characterId: string): Promise<number> {
    const c = this.chars.get(characterId);
    if (!c) throw new Error("not_found");
    c.lockEpoch++;
    return c.lockEpoch;
  }

  async savePosition(characterId: string, expectedVersion: number, lockEpoch: number, patch: { map: MapId; x: number; z: number; yaw: number }, now: number): Promise<SaveResult> {
    const c = this.chars.get(characterId);
    if (!c) return { ok: false, reason: "not_found" };
    if (c.lockEpoch !== lockEpoch) return { ok: false, reason: "stale_lock", current: c.lockEpoch };
    if (c.version !== expectedVersion) return { ok: false, reason: "conflict", current: c.version };
    Object.assign(c, patch);
    c.version++;
    c.updatedAt = now;
    return { ok: true, version: c.version };
  }

  async get(characterId: string): Promise<CharacterRecord | null> {
    const c = this.chars.get(characterId);
    return c ? { ...c, equipment: { ...c.equipment } } : null;
  }

  async saveAppearance(characterId: string, lockEpoch: number, appearance: AppearanceWire): Promise<boolean> {
    const c = this.chars.get(characterId);
    if (!c || c.lockEpoch !== lockEpoch) return false;
    c.appearance = { ...appearance };
    c.version++;
    return true;
  }

  async listItems(characterId: string): Promise<InventoryItem[]> {
    return [...this.items.values()].filter((i) => i.owner === characterId && i.state !== "consumed").map((i) => this.view(i));
  }

  async grantItem(characterId: string, requestId: string, defId: string, qty: number): Promise<ItemResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as ItemResult | undefined;
    if (prev) return { ...prev, dup: true };
    let r: ItemResult;
    if (!this.chars.has(characterId) || !Number.isInteger(qty) || qty <= 0) r = { ok: false, err: "bad_request" };
    else {
      const item = { uid: randomUUID(), defId, qty, state: "owned" as const, location: "bag" as const, version: 1, owner: characterId };
      this.items.set(item.uid, item);
      r = { ok: true, item: { uid: item.uid, defId, qty, state: "owned", location: "bag", version: 1 } };
    }
    this.ledger.set(k, r);
    return r;
  }

  async consumeItem(characterId: string, requestId: string, uid: string, expectedVersion: number): Promise<ItemResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as ItemResult | undefined;
    if (prev) return { ...prev, dup: true };
    const it = this.items.get(uid);
    let r: ItemResult;
    if (!it || it.owner !== characterId || it.state !== "owned") r = { ok: false, err: "not_owner" };
    else if (it.version !== expectedVersion) r = { ok: false, err: "version_conflict" };
    else {
      it.state = "consumed";
      it.version++;
      r = { ok: true };
    }
    this.ledger.set(k, r);
    return r;
  }

  async moveItem(characterId: string, requestId: string, uid: string, to: "bag" | "storage", expectedVersion: number): Promise<ItemResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as ItemResult | undefined;
    if (prev) return { ...prev, dup: true };
    const it = this.items.get(uid);
    let r: ItemResult;
    if (!it || it.owner !== characterId || it.state !== "owned") r = { ok: false, err: "not_owner" };
    else if (it.version !== expectedVersion) r = { ok: false, err: "version_conflict" };
    else if (it.location === to) r = { ok: false, err: "already_there" };
    else if (to === "storage" && Object.values(this.chars.get(characterId)?.equipment ?? {}).includes(uid)) r = { ok: false, err: "equipped" };
    else {
      it.location = to;
      it.version++;
      const { owner: _o, ...item } = it;
      r = { ok: true, item: { ...item } };
    }
    this.ledger.set(k, r);
    return r;
  }

  async changeGold(characterId: string, requestId: string, delta: number, _reason: string): Promise<GoldResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as GoldResult | undefined;
    if (prev) return { ...prev, dup: true };
    const c = this.chars.get(characterId);
    let r: GoldResult;
    if (!c || !Number.isInteger(delta)) r = { ok: false, err: "bad_request" };
    else if (c.gold + delta < 0) r = { ok: false, err: "insufficient_gold" };
    else {
      c.gold += delta;
      c.version++;
      r = { ok: true, balance: c.gold };
    }
    this.ledger.set(k, r);
    return r;
  }

  /** 這個角色背包裡某種道具的每一格（建立順序） */
  private stacks(characterId: string, defId: string): (InventoryItem & { owner: string })[] {
    return [...this.items.values()].filter((i) => i.owner === characterId && i.defId === defId && i.state === "owned" && i.location === "bag");
  }

  async buyItem(characterId: string, requestId: string, defId: string, qty: number, cost: number, maxStack: number): Promise<BuyResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as BuyResult | undefined;
    if (prev) return { ...prev, dup: true };
    const c = this.chars.get(characterId);
    let r: BuyResult;
    if (!c || !Number.isInteger(qty) || qty <= 0 || !Number.isInteger(cost) || cost < 0) r = { ok: false, err: "bad_request" };
    else {
      const rows = this.stacks(characterId, defId);
      const have = rows.reduce((a, i) => a + i.qty, 0);
      if (have + qty > maxStack) r = { ok: false, err: "stack_full" };
      else if (c.gold < cost) r = { ok: false, err: "insufficient_gold" };
      else {
        // 檢查全部通過後才一次寫入（單執行緒：中間不會被其他請求插入）
        c.gold -= cost;
        c.version++;
        if (rows[0]) {
          rows[0].qty += qty;
          rows[0].version++;
        } else {
          const item = { uid: randomUUID(), defId, qty, state: "owned" as const, location: "bag" as const, version: 1, owner: characterId };
          this.items.set(item.uid, item);
        }
        r = { ok: true, balance: c.gold, have: have + qty };
      }
    }
    this.ledger.set(k, r);
    return r;
  }

  async useItem(characterId: string, requestId: string, defId: string): Promise<UseItemResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as UseItemResult | undefined;
    if (prev) return { ...prev, dup: true };
    const rows = this.stacks(characterId, defId);
    let r: UseItemResult;
    if (!this.chars.has(characterId) || !rows[0]) r = { ok: false, err: "none_left" };
    else {
      const it = rows[0];
      if (it.qty > 1) it.qty -= 1;
      else it.state = "consumed";
      it.version++;
      r = { ok: true, left: rows.reduce((a, i) => a + (i.state === "owned" ? i.qty : 0), 0) };
    }
    this.ledger.set(k, r);
    return r;
  }

  async saveProgress(characterId: string, lockEpoch: number, level: number, exp: number): Promise<boolean> {
    const c = this.chars.get(characterId);
    if (!c || c.lockEpoch !== lockEpoch) return false;
    c.level = level;
    c.exp = exp;
    c.version++;
    return true;
  }

  // ---------------- Stage 9.6 第 4 段：任務 ----------------
  async getQuests(characterId: string): Promise<unknown> {
    if (!this.chars.has(characterId)) return null;
    return JSON.parse(this.quests.get(characterId) ?? "{}") as unknown;
  }

  async saveQuests(characterId: string, lockEpoch: number, quests: unknown): Promise<boolean> {
    const c = this.chars.get(characterId);
    if (!c || c.lockEpoch !== lockEpoch || !quests || typeof quests !== "object") return false;
    this.quests.set(characterId, JSON.stringify(quests));
    return true;
  }

  async claimQuestReward(characterId: string, lockEpoch: number, requestId: string, grant: QuestRewardGrant, quests: unknown, limits: { maxStack: number; bagMax: number }, source: string): Promise<QuestClaimResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as QuestClaimResult | undefined;
    if (prev) return prev.ok ? { ...prev, equip: prev.equip.map((i) => ({ ...i, ...(i.attrs ? { attrs: { ...i.attrs } } : {}) })), dup: true } : prev;
    const c = this.chars.get(characterId);
    const need = questGrantTotals(grant);
    if (!c || !need || !quests || typeof quests !== "object") return { ok: false, err: "bad_request" };
    if (c.lockEpoch !== lockEpoch) return { ok: false, err: "stale_lock" };
    for (const [defId, qty] of need.items) if (this.stacks(characterId, defId).reduce((a, i) => a + i.qty, 0) + qty > limits.maxStack) return { ok: false, err: "stack_full" };
    if (need.equip.length > 0 && this.equipBagCount(characterId) + need.equip.length > limits.bagMax) return { ok: false, err: "bag_full" };
    // 檢查全部通過後才一次寫入（單執行緒：中間不會被其他請求插入）
    c.gold += need.gold;
    c.version++;
    for (const [defId, qty] of need.items) {
      const row = this.stacks(characterId, defId)[0];
      if (row) {
        row.qty += qty;
        row.version++;
      } else {
        const item = { uid: randomUUID(), defId, qty, state: "owned" as const, location: "bag" as const, version: 1, owner: characterId };
        this.items.set(item.uid, item);
      }
    }
    const equip: InventoryItem[] = [];
    for (const defId of need.equip) {
      const item = this.newEquip(characterId, defId, source);
      this.equipLog.push({ owner: characterId, kind: "drop", uid: item.uid, defId, detail: source });
      equip.push(this.view(item));
    }
    this.quests.set(characterId, JSON.stringify(quests));
    const r: QuestClaimResult = { ok: true, balance: c.gold, equip };
    this.ledger.set(k, r);
    return { ...r, equip: equip.map((i) => ({ ...i, ...(i.attrs ? { attrs: { ...i.attrs } } : {}) })) };
  }

  // ---------------- Stage 9.4c：裝備 ----------------
  private view(i: InventoryItem & { owner: string }): InventoryItem {
    const { owner: _o, ...rest } = i;
    return { ...rest, ...(rest.attrs ? { attrs: { ...rest.attrs, ...(rest.attrs.affix ? { affix: { ...rest.attrs.affix } } : {}) } } : {}) };
  }
  /** 裝備背包裡有幾件（在背包、沒穿在身上） */
  private equipBagCount(characterId: string): number {
    const worn = new Set(Object.values(this.chars.get(characterId)?.equipment ?? {}));
    let n = 0;
    for (const i of this.items.values()) if (i.owner === characterId && i.state === "owned" && i.location === "bag" && i.attrs?.eq === 1 && !worn.has(i.uid)) n++;
    return n;
  }
  private newEquip(characterId: string, defId: string, src: string): InventoryItem & { owner: string } {
    const item = { uid: randomUUID(), defId, qty: 1, state: "owned" as const, location: "bag" as const, version: 1, owner: characterId, attrs: { eq: 1 as const, src } };
    this.items.set(item.uid, item);
    return item;
  }

  async buyEquip(characterId: string, requestId: string, defId: string, cost: number, bagMax: number): Promise<EquipGoldResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as EquipGoldResult | undefined;
    if (prev) return { ...prev, dup: true };
    const c = this.chars.get(characterId);
    let r: EquipGoldResult;
    if (!c || !defId || !Number.isInteger(cost) || cost < 0) r = { ok: false, err: "bad_request" };
    else if (this.equipBagCount(characterId) >= bagMax) r = { ok: false, err: "bag_full" };
    else if (c.gold < cost) r = { ok: false, err: "insufficient_gold" };
    else {
      c.gold -= cost;
      c.version++;
      r = { ok: true, balance: c.gold, item: this.view(this.newEquip(characterId, defId, "shop")) };
    }
    this.ledger.set(k, r);
    return r;
  }

  async grantEquip(characterId: string, requestId: string, defId: string, bagMax: number, source: string): Promise<ItemResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as ItemResult | undefined;
    if (prev) return { ...prev, dup: true };
    let r: ItemResult;
    if (!this.chars.has(characterId) || !defId) r = { ok: false, err: "bad_request" };
    else if (this.equipBagCount(characterId) >= bagMax) r = { ok: false, err: "bag_full" };
    else {
      const item = this.newEquip(characterId, defId, source);
      this.equipLog.push({ owner: characterId, kind: "drop", uid: item.uid, defId, detail: source });
      r = { ok: true, item: this.view(item) };
    }
    // 背包滿了不記在帳上：騰出空位後同一個掉落物可以再撿一次
    if (r.ok || r.err !== "bag_full") this.ledger.set(k, r);
    return r;
  }

  async appraiseEquip(characterId: string, requestId: string, uid: string, expectedVersion: number, cost: number, affix: { stat: string; value: number }): Promise<EquipGoldResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as EquipGoldResult | undefined;
    if (prev) return { ...prev, dup: true };
    const c = this.chars.get(characterId);
    const it = this.items.get(uid);
    let r: EquipGoldResult;
    if (!c || !Number.isInteger(cost) || cost < 0 || !affix || typeof affix.stat !== "string" || !Number.isFinite(affix.value)) r = { ok: false, err: "bad_request" };
    else if (!it || it.owner !== characterId || it.state !== "owned" || it.attrs?.eq !== 1) r = { ok: false, err: "not_owner" };
    else if (it.version !== expectedVersion) r = { ok: false, err: "version_conflict" };
    else if (it.attrs.affix) r = { ok: false, err: "already_appraised" };
    else if (c.gold < cost) r = { ok: false, err: "insufficient_gold" };
    else {
      c.gold -= cost;
      c.version++;
      it.attrs = { ...it.attrs, affix: { stat: affix.stat, value: affix.value } };
      it.version++;
      this.equipLog.push({ owner: characterId, kind: "appraise", uid, defId: it.defId, detail: `${affix.stat}:${affix.value}` });
      r = { ok: true, balance: c.gold, item: this.view(it) };
    }
    this.ledger.set(k, r);
    return r;
  }

  async sellEquip(characterId: string, requestId: string, uid: string, expectedVersion: number, price: number): Promise<GoldResult> {
    const k = `${characterId}\u0000${requestId}`;
    const prev = this.ledger.get(k) as GoldResult | undefined;
    if (prev) return { ...prev, dup: true };
    const c = this.chars.get(characterId);
    const it = this.items.get(uid);
    let r: GoldResult;
    if (!c || !Number.isInteger(price) || price < 0) r = { ok: false, err: "bad_request" };
    else if (!it || it.owner !== characterId || it.state !== "owned" || it.location !== "bag" || it.attrs?.eq !== 1) r = { ok: false, err: "not_owner" };
    else if (it.version !== expectedVersion) r = { ok: false, err: "version_conflict" };
    else if (Object.values(c.equipment).includes(uid)) r = { ok: false, err: "equipped" };
    else {
      it.state = "consumed";
      it.version++;
      c.gold += price;
      c.version++;
      r = { ok: true, balance: c.gold };
    }
    this.ledger.set(k, r);
    return r;
  }

  async listEquipLog(characterId: string, kind: EquipLogKind): Promise<EquipLogEntry[]> {
    return this.equipLog.filter((e) => e.owner === characterId && e.kind === kind).map(({ owner: _o, ...e }) => ({ ...e }));
  }

  async equip(characterId: string, lockEpoch: number, slot: string, uid: string | null): Promise<boolean> {
    const c = this.chars.get(characterId);
    if (!c || c.lockEpoch !== lockEpoch) return false;
    if (uid) {
      const it = this.items.get(uid);
      if (!it || it.owner !== characterId || it.state !== "owned" || it.location !== "bag") return false;
      c.equipment[slot] = uid;
    } else delete c.equipment[slot];
    c.version++;
    return true;
  }

  // ---------------- Stage 8.5：帳號 ----------------
  async createAccount(username: string, passHash: string, now: number): Promise<{ ok: true; account: AccountRecord } | { ok: false; err: "taken" }> {
    if ([...this.accounts.values()].some((a) => a.username === username)) return { ok: false, err: "taken" };
    const a: AccountRecord = { id: randomUUID(), realm: this.realm, username, passHash, failedCount: 0, lockedUntil: null, createdAt: now };
    this.accounts.set(a.id, a);
    return { ok: true, account: { ...a } };
  }

  async findAccount(username: string): Promise<AccountRecord | null> {
    const a = [...this.accounts.values()].find((x) => x.username === username);
    return a ? { ...a } : null;
  }

  async loginFailed(accountId: string, now: number, maxFails: number, lockMs: number): Promise<void> {
    const a = this.accounts.get(accountId);
    if (!a) return;
    a.failedCount++;
    if (a.failedCount >= maxFails) {
      a.lockedUntil = now + lockMs;
      a.failedCount = 0;
    }
  }

  async loginOk(accountId: string, _now: number): Promise<void> {
    const a = this.accounts.get(accountId);
    if (a) {
      a.failedCount = 0;
      a.lockedUntil = null;
    }
  }

  async createSession(accountId: string, tokenHash: string, expiresAt: number, _now: number): Promise<void> {
    this.sessions.set(tokenHash, { accountId, expiresAt, revoked: false });
  }

  async findSession(tokenHash: string, now: number): Promise<SessionRecord | null> {
    const s = this.sessions.get(tokenHash);
    return s && !s.revoked && s.expiresAt > now ? { accountId: s.accountId, expiresAt: s.expiresAt } : null;
  }

  async revokeSession(tokenHash: string, _now: number): Promise<void> {
    const s = this.sessions.get(tokenHash);
    if (s) s.revoked = true;
  }

  async listCharacters(accountId: string): Promise<CharacterRecord[]> {
    return [...this.chars.values()].filter((c) => c.accountId === accountId).map((c) => ({ ...c, equipment: { ...c.equipment } }));
  }

  async createCharacter(accountId: string, name: string, gender: Gender, appearance: AppearanceWire, now: number): Promise<{ character: CharacterRecord; token: string } | null> {
    if (!this.accounts.has(accountId)) return null;
    if ((await this.listCharacters(accountId)).length >= MAX_CHARACTERS_PER_ACCOUNT_TEST) return null;
    const r = await this.createGuest(name, gender, appearance, now);
    const c = this.chars.get(r.character.id)!;
    c.accountId = accountId;
    return { character: { ...c }, token: r.token };
  }

  async trade(requestId: string, a: TradeSide, b: TradeSide): Promise<TradeResult> {
    const ka = `${a.characterId}\u0000${requestId}`;
    const kb = `${b.characterId}\u0000${requestId}`;
    const prev = (this.ledger.get(ka) ?? this.ledger.get(kb)) as TradeResult | undefined;
    if (prev) return { ...prev, dup: true };
    const ca = this.chars.get(a.characterId);
    const cb = this.chars.get(b.characterId);
    const check = (side: TradeSide, c: CharacterRecord | undefined): string | null => {
      if (!c) return "not_found";
      if (!Number.isInteger(side.gold) || side.gold < 0) return "bad_request";
      if (c.gold < side.gold) return "insufficient_gold";
      const seen = new Set<string>();
      for (const x of side.items) {
        const it = this.items.get(x.uid);
        if (seen.has(x.uid)) return "duplicate_item";
        seen.add(x.uid);
        if (!it || it.owner !== c.id || it.state !== "owned") return "not_owner";
        if (it.location !== "bag") return "not_in_bag";
        if (it.version !== x.version) return "version_conflict";
        if (Object.values(c.equipment).includes(x.uid)) return "equipped";
        // Stage 9.4c：裝備（attrs.eq）暫時不能交易（已鑑定裝備能不能交易還沒有定案）
        if (it.attrs?.eq === 1) return "equip_not_tradable";
      }
      return null;
    };
    let r: TradeResult;
    const err = a.characterId === b.characterId ? "same_character" : (check(a, ca) ?? check(b, cb));
    if (err) r = { ok: false, err };
    else {
      // 檢查全部通過後才一次寫入（單執行緒：中間不會被其他請求插入）
      for (const [side, to] of [[a, b.characterId], [b, a.characterId]] as const) {
        for (const x of side.items) {
          const it = this.items.get(x.uid)!;
          it.owner = to;
          it.version++;
        }
      }
      ca!.gold += b.gold - a.gold;
      cb!.gold += a.gold - b.gold;
      ca!.version++;
      cb!.version++;
      r = { ok: true, moved: a.items.length + b.items.length };
    }
    this.ledger.set(ka, r);
    this.ledger.set(kb, r);
    return r;
  }

  async close(): Promise<void> {}
}
