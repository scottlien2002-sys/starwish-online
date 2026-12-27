/**
 * PostgreSQL 持久層（Stage 8.1）：角色唯一 ID、角色資料、位置、外觀／裝備造型、登入憑證、背包道具。
 * - 使用 postgres（porsager/postgres，零相依套件）連線；伺服器啟動時自動套用 db/schema.sql（可重複執行）
 * - realm：測試伺服器固定 'test'；所有查詢都加 realm 條件，測試資料不會出現在正式資料區
 * - 寫入一律檢查 version（樂觀鎖）與 lock_epoch（工作階段鎖）；道具異動與 request_ledger 在同一交易內完成
 */
import postgres from "postgres";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { parseAppearance } from "../../../src/core/gameSave.ts";
import type { AppearanceWire, Gender, MapId } from "../../shared/protocol.ts";
import { hashToken, MAX_CHARACTERS_PER_ACCOUNT_TEST, newToken, type AccountRecord, type CharacterRecord, type CharacterStore, type GoldResult, type InventoryItem, type ItemResult, type SaveResult, type SessionRecord, type TradeResult, type TradeSide, type BuyResult, type UseItemResult, type EquipGoldResult, type EquipLogEntry, type EquipLogKind, questGrantTotals, type QuestClaimResult, type QuestRewardGrant } from "./Store.ts";

type Sql = ReturnType<typeof postgres>;
type Row = Record<string, unknown>;
/** 交易內的查詢介面（sql.begin 的參數） */
type Tx = postgres.TransactionSql;

const SCHEMA = new URL("../../db/schema.sql", import.meta.url);
const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function toItem(x: Row): InventoryItem {
  const base: InventoryItem = { uid: String(x.uid), defId: String(x.def_id), qty: num(x.qty), state: x.state as InventoryItem["state"], location: x.location === "storage" ? "storage" : "bag", version: num(x.version) };
  // Stage 9.4c：裝備才帶 attrs（一般道具的 attrs 是 {}，不放進回傳值，和之前相同）
  const a = x.attrs as { eq?: unknown; affix?: { stat?: unknown; value?: unknown }; src?: unknown } | null | undefined;
  if (a && typeof a === "object" && a.eq === 1) {
    const affix = a.affix && typeof a.affix.stat === "string" && Number.isFinite(Number(a.affix.value)) ? { stat: a.affix.stat, value: Number(a.affix.value) } : undefined;
    base.attrs = { eq: 1, ...(affix ? { affix } : {}), ...(typeof a.src === "string" ? { src: a.src } : {}) };
  }
  return base;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toAccount(r: Row): AccountRecord {
  return { id: String(r.id), realm: String(r.realm), username: String(r.username), passHash: String(r.pass_hash), failedCount: num(r.failed_count), lockedUntil: r.locked_until ? new Date(String(r.locked_until)).getTime() : null, createdAt: new Date(String(r.created_at)).getTime() };
}

function toRecord(r: Row): CharacterRecord {
  return {
    id: String(r.id),
    accountId: r.account_id ? String(r.account_id) : null,
    realm: String(r.realm),
    name: String(r.name),
    gender: r.gender === "female" ? "female" : "male",
    appearance: parseAppearance(r.appearance),
    level: num(r.level),
    exp: num(r.exp),
    gold: num(r.gold),
    equipment: r.equipment && typeof r.equipment === "object" ? { ...(r.equipment as Record<string, string>) } : {},
    // Stage 8.8：junkyard 也可以存（伺服器沒開放時由 GameServer 改回村莊）
    map: (r.map_id === "starsprout" || r.map_id === "junkyard" ? r.map_id : "village") as MapId,
    x: numOrNull(r.x),
    z: numOrNull(r.z),
    yaw: num(r.yaw ?? 0),
    version: num(r.version),
    lockEpoch: num(r.lock_epoch),
    updatedAt: new Date(String(r.updated_at)).getTime(),
  };
}

export interface PgOptions {
  url: string;
  realm: "test" | "prod";
  ssl?: "disable" | "prefer" | "require";
  serverId?: string;
}

export class PgStore implements CharacterStore {
  readonly kind = "postgres" as const;
  readonly realm: "test" | "prod";
  private readonly sql: Sql;
  private readonly serverId: string;

  private constructor(sql: Sql, o: PgOptions) {
    this.sql = sql;
    this.realm = o.realm;
    this.serverId = o.serverId ?? `${hostname()}:${process.pid}`;
  }

  static async open(o: PgOptions): Promise<PgStore> {
    if (o.realm !== "test" && o.realm !== "prod") throw new Error("realm must be test or prod");
    const ssl = o.ssl === "disable" ? false : (o.ssl ?? "prefer");
    const sql = postgres(o.url, { ssl: ssl as never, max: 5, idle_timeout: 30, connect_timeout: 20, onnotice: () => {} });
    // 多台伺服器同時啟動時用 advisory lock 避免同時套用結構
    await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(81810801)`;
      await tx.unsafe(readFileSync(SCHEMA, "utf8"));
    });
    return new PgStore(sql, o);
  }

  async createGuest(name: string, gender: Gender, appearance: AppearanceWire, _now: number): Promise<{ character: CharacterRecord; token: string }> {
    const token = newToken();
    const rows = await this.sql.begin(async (tx) => {
      const r = await tx`INSERT INTO characters (realm, name, gender, appearance) VALUES (${this.realm}, ${name}, ${gender}, ${tx.json(appearance as never)}) RETURNING *`;
      await tx`INSERT INTO session_tokens (token_hash, character_id) VALUES (${hashToken(token)}, ${r[0]!.id as string})`;
      return r;
    });
    return { character: toRecord(rows[0] as Row), token };
  }

  async findByToken(token: string): Promise<CharacterRecord | null> {
    const r = await this.sql`SELECT c.* FROM session_tokens t JOIN characters c ON c.id = t.character_id WHERE t.token_hash = ${hashToken(token)} AND t.revoked_at IS NULL AND c.realm = ${this.realm}`;
    return r[0] ? toRecord(r[0] as Row) : null;
  }

  async acquireLock(characterId: string): Promise<number> {
    const r = await this.sql`SELECT acquire_character_lock(${characterId}::uuid, ${this.serverId}, interval '10 minutes') AS e`;
    if (!r[0] || r[0].e === null) throw new Error("not_found");
    return num(r[0].e);
  }

  async savePosition(characterId: string, expectedVersion: number, lockEpoch: number, patch: { map: MapId; x: number; z: number; yaw: number }): Promise<SaveResult> {
    const r = await this.sql`SELECT save_position(${characterId}::uuid, ${expectedVersion}, ${lockEpoch}, ${patch.map}, ${patch.x}, ${patch.z}, ${patch.yaw}) AS v`;
    const v = r[0]?.v;
    if (v !== null && v !== undefined) return { ok: true, version: num(v) };
    const cur = await this.sql`SELECT version, lock_epoch FROM characters WHERE id = ${characterId}::uuid AND realm = ${this.realm}`;
    if (!cur[0]) return { ok: false, reason: "not_found" };
    if (num(cur[0].lock_epoch) !== lockEpoch) return { ok: false, reason: "stale_lock", current: num(cur[0].lock_epoch) };
    return { ok: false, reason: "conflict", current: num(cur[0].version) };
  }

  async get(characterId: string): Promise<CharacterRecord | null> {
    const r = await this.sql`SELECT * FROM characters WHERE id = ${characterId}::uuid AND realm = ${this.realm}`;
    return r[0] ? toRecord(r[0] as Row) : null;
  }

  async saveAppearance(characterId: string, lockEpoch: number, appearance: AppearanceWire): Promise<boolean> {
    const r = await this.sql`UPDATE characters SET appearance = ${this.sql.json(appearance as never)}, version = version + 1, updated_at = now() WHERE id = ${characterId}::uuid AND lock_epoch = ${lockEpoch} AND realm = ${this.realm} RETURNING id`;
    return r.length === 1;
  }

  async listItems(characterId: string): Promise<InventoryItem[]> {
    const r = await this.sql`SELECT i.uid, i.def_id, i.qty, i.state, i.location, i.version, i.attrs FROM items i JOIN characters c ON c.id = i.owner_id WHERE i.owner_id = ${characterId}::uuid AND c.realm = ${this.realm} AND i.state <> 'consumed' ORDER BY i.created_at`;
    return r.map((x) => toItem(x as Row));
  }

  /** 給道具（冪等）：同一 requestId 只會產生一件 */
  async grantItem(characterId: string, requestId: string, defId: string, qty: number): Promise<ItemResult> {
    return this.sql.begin(async (tx) => {
      const ins = await tx`INSERT INTO request_ledger (character_id, request_id, kind, result) VALUES (${characterId}::uuid, ${requestId}, 'grant_item', '{"pending":true}') ON CONFLICT DO NOTHING RETURNING request_id`;
      if (ins.length === 0) {
        const prev = await tx`SELECT result FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
        return { ...(prev[0]!.result as ItemResult), dup: true };
      }
      let res: ItemResult;
      if (!Number.isInteger(qty) || qty <= 0) res = { ok: false, err: "bad_request" };
      else {
        const it = await tx`INSERT INTO items (owner_id, def_id, qty) VALUES (${characterId}::uuid, ${defId}, ${qty}) RETURNING uid, def_id, qty, state, location, version`;
        res = { ok: true, item: toItem(it[0] as Row) };
      }
      await tx`UPDATE request_ledger SET result = ${tx.json(res as never)} WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
      return res;
    }) as Promise<ItemResult>;
  }

  /** 消耗道具（冪等＋版本檢查＋列鎖定） */
  async consumeItem(characterId: string, requestId: string, uid: string, expectedVersion: number): Promise<ItemResult> {
    return this.sql.begin(async (tx) => {
      const ins = await tx`INSERT INTO request_ledger (character_id, request_id, kind, result) VALUES (${characterId}::uuid, ${requestId}, 'consume_item', '{"pending":true}') ON CONFLICT DO NOTHING RETURNING request_id`;
      if (ins.length === 0) {
        const prev = await tx`SELECT result FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
        return { ...(prev[0]!.result as ItemResult), dup: true };
      }
      const it = await tx`SELECT owner_id, state, version FROM items WHERE uid = ${uid}::uuid FOR UPDATE`;
      let res: ItemResult;
      if (!it[0] || String(it[0].owner_id) !== characterId || it[0].state !== "owned") res = { ok: false, err: "not_owner" };
      else if (num(it[0].version) !== expectedVersion) res = { ok: false, err: "version_conflict" };
      else {
        await tx`UPDATE items SET state = 'consumed', version = version + 1, updated_at = now() WHERE uid = ${uid}::uuid`;
        res = { ok: true };
      }
      await tx`UPDATE request_ledger SET result = ${tx.json(res as never)} WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
      return res;
    }) as Promise<ItemResult>;
  }

  /** 存入／取出倉庫（冪等＋版本檢查＋列鎖定；裝備中的道具不能存入倉庫） */
  async moveItem(characterId: string, requestId: string, uid: string, to: "bag" | "storage", expectedVersion: number): Promise<ItemResult> {
    return this.sql.begin(async (tx) => {
      const ins = await tx`INSERT INTO request_ledger (character_id, request_id, kind, result) VALUES (${characterId}::uuid, ${requestId}, 'move_item', '{"pending":true}') ON CONFLICT DO NOTHING RETURNING request_id`;
      if (ins.length === 0) {
        const prev = await tx`SELECT result FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
        return { ...(prev[0]!.result as ItemResult), dup: true };
      }
      const it = await tx`SELECT owner_id, state, location, version FROM items WHERE uid = ${uid}::uuid FOR UPDATE`;
      const eq = await tx`SELECT equipment FROM characters WHERE id = ${characterId}::uuid FOR UPDATE`;
      const equipped = Object.values((eq[0]?.equipment ?? {}) as Record<string, string>).includes(uid);
      let res: ItemResult;
      if (!it[0] || String(it[0].owner_id) !== characterId || it[0].state !== "owned") res = { ok: false, err: "not_owner" };
      else if (num(it[0].version) !== expectedVersion) res = { ok: false, err: "version_conflict" };
      else if (it[0].location === to) res = { ok: false, err: "already_there" };
      else if (to === "storage" && equipped) res = { ok: false, err: "equipped" };
      else {
        const u = await tx`UPDATE items SET location = ${to}, version = version + 1, updated_at = now() WHERE uid = ${uid}::uuid RETURNING uid, def_id, qty, state, location, version`;
        res = { ok: true, item: toItem(u[0] as Row) };
      }
      await tx`UPDATE request_ledger SET result = ${tx.json(res as never)} WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
      return res;
    }) as Promise<ItemResult>;
  }

  /** 金幣（資料庫函式 change_gold：冪等、餘額不能為負、流水帳） */
  async changeGold(characterId: string, requestId: string, delta: number, reason: string): Promise<GoldResult> {
    const r = await this.sql`SELECT change_gold(${requestId}, ${characterId}::uuid, ${delta}, ${reason}) AS r`;
    const x = r[0]!.r as { ok: boolean; balance?: number; err?: string; dup?: boolean };
    return x.ok ? { ok: true, balance: num(x.balance), ...(x.dup ? { dup: true } : {}) } : { ok: false, err: String(x.err), ...(x.dup ? { dup: true } : {}) };
  }

  /**
   * Stage 9.3 商店購買（冪等＋原子）：request_ledger、角色金幣、金幣流水帳、道具在同一個交易內；
   * 角色列與這種道具的每一格都先鎖定（FOR UPDATE），同一角色同時送兩筆購買會排隊，不會超買或扣成負數。
   */
  async buyItem(characterId: string, requestId: string, defId: string, qty: number, cost: number, maxStack: number): Promise<BuyResult> {
    return this.sql.begin(async (tx) => {
      const ins = await tx`INSERT INTO request_ledger (character_id, request_id, kind, result) VALUES (${characterId}::uuid, ${requestId}, 'shop_buy', '{"pending":true}') ON CONFLICT DO NOTHING RETURNING request_id`;
      if (ins.length === 0) {
        const prev = await tx`SELECT result FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
        return { ...(prev[0]!.result as BuyResult), dup: true };
      }
      let res: BuyResult;
      const ch = await tx`SELECT gold FROM characters WHERE id = ${characterId}::uuid AND realm = ${this.realm} FOR UPDATE`;
      if (!ch[0] || !Number.isInteger(qty) || qty <= 0 || !Number.isInteger(cost) || cost < 0) res = { ok: false, err: "bad_request" };
      else {
        const rows = await tx`SELECT uid, qty FROM items WHERE owner_id = ${characterId}::uuid AND def_id = ${defId} AND state = 'owned' AND location = 'bag' ORDER BY created_at, uid FOR UPDATE`;
        const have = rows.reduce((a, r) => a + num(r.qty), 0);
        if (have + qty > maxStack) res = { ok: false, err: "stack_full" };
        else if (num(ch[0].gold) < cost) res = { ok: false, err: "insufficient_gold" };
        else {
          const g = await tx`UPDATE characters SET gold = gold - ${cost}, version = version + 1, updated_at = now() WHERE id = ${characterId}::uuid RETURNING gold`;
          const balance = num(g[0]!.gold);
          await tx`INSERT INTO gold_ledger (character_id, delta, balance_after, reason, request_id) VALUES (${characterId}::uuid, ${-cost}, ${balance}, ${`shop_buy:${defId}x${qty}`}, ${requestId})`;
          if (rows[0]) await tx`UPDATE items SET qty = qty + ${qty}, version = version + 1, updated_at = now() WHERE uid = ${String(rows[0].uid)}::uuid`;
          else await tx`INSERT INTO items (owner_id, def_id, qty) VALUES (${characterId}::uuid, ${defId}, ${qty})`;
          res = { ok: true, balance, have: have + qty };
        }
      }
      await tx`UPDATE request_ledger SET result = ${tx.json(res as never)} WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
      return res;
    }) as Promise<BuyResult>;
  }

  // ---------------- Stage 9.4c：裝備（每個方法一個交易；先鎖角色那一列，同一位玩家的裝備異動依序執行） ----------------
  /** 冪等：同一個 requestId 第二次起回第一次的結果。回傳 null＝第一次（呼叫端繼續做，最後用 finish 寫入結果） */
  private async ledgerBegin<T>(tx: Tx, characterId: string, requestId: string, kind: string): Promise<(T & { dup: true }) | null> {
    const ins = await tx`INSERT INTO request_ledger (character_id, request_id, kind, result) VALUES (${characterId}::uuid, ${requestId}, ${kind}, '{"pending":true}') ON CONFLICT DO NOTHING RETURNING request_id`;
    if (ins.length > 0) return null;
    const prev = await tx`SELECT result FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
    // 紀錄用的 log 欄位只留在帳上，不回給呼叫端（和第一次的回傳值相同）
    const { log: _log, logs: _logs, ...rest } = prev[0]!.result as T & { log?: unknown; logs?: unknown };
    return { ...(rest as unknown as T), dup: true };
  }
  private async ledgerFinish(tx: Tx, characterId: string, requestId: string, res: unknown): Promise<void> {
    await tx`UPDATE request_ledger SET result = ${tx.json(res as never)} WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
  }
  /** 鎖住角色並回傳金幣、身上的裝備 uid；找不到角色回 null */
  private async lockChar(tx: Tx, characterId: string): Promise<{ gold: number; worn: string[] } | null> {
    if (!UUID_RE.test(characterId)) return null;
    const ch = await tx`SELECT gold, equipment FROM characters WHERE id = ${characterId}::uuid AND realm = ${this.realm} FOR UPDATE`;
    if (!ch[0]) return null;
    const eq = ch[0].equipment && typeof ch[0].equipment === "object" ? Object.values(ch[0].equipment as Record<string, string>).map(String) : [];
    return { gold: num(ch[0].gold), worn: eq };
  }
  private async equipBagCount(tx: Tx, characterId: string, worn: string[]): Promise<number> {
    const rows = await tx`SELECT uid FROM items WHERE owner_id = ${characterId}::uuid AND state = 'owned' AND location = 'bag' AND attrs->>'eq' = '1'`;
    return rows.filter((r) => !worn.includes(String(r.uid))).length;
  }

  async buyEquip(characterId: string, requestId: string, defId: string, cost: number, bagMax: number): Promise<EquipGoldResult> {
    return this.sql.begin(async (tx) => {
      const dup = await this.ledgerBegin<EquipGoldResult>(tx, characterId, requestId, "equip_buy");
      if (dup) return dup;
      let res: EquipGoldResult;
      const ch = await this.lockChar(tx, characterId);
      if (!ch || !defId || !Number.isInteger(cost) || cost < 0) res = { ok: false, err: "bad_request" };
      else if ((await this.equipBagCount(tx, characterId, ch.worn)) >= bagMax) res = { ok: false, err: "bag_full" };
      else if (ch.gold < cost) res = { ok: false, err: "insufficient_gold" };
      else {
        const g = await tx`UPDATE characters SET gold = gold - ${cost}, version = version + 1, updated_at = now() WHERE id = ${characterId}::uuid RETURNING gold`;
        const balance = num(g[0]!.gold);
        await tx`INSERT INTO gold_ledger (character_id, delta, balance_after, reason, request_id) VALUES (${characterId}::uuid, ${-cost}, ${balance}, ${`equip_buy:${defId}`}, ${requestId})`;
        const it = await tx`INSERT INTO items (owner_id, def_id, qty, attrs) VALUES (${characterId}::uuid, ${defId}, 1, ${tx.json({ eq: 1, src: "shop" } as never)}) RETURNING uid, def_id, qty, state, location, version, attrs`;
        res = { ok: true, balance, item: toItem(it[0] as Row) };
      }
      await this.ledgerFinish(tx, characterId, requestId, res);
      return res;
    }) as Promise<EquipGoldResult>;
  }

  async grantEquip(characterId: string, requestId: string, defId: string, bagMax: number, source: string): Promise<ItemResult> {
    return this.sql.begin(async (tx) => {
      const dup = await this.ledgerBegin<ItemResult>(tx, characterId, requestId, "equip_drop");
      if (dup) return dup;
      let res: ItemResult;
      const ch = await this.lockChar(tx, characterId);
      if (!ch || !defId) res = { ok: false, err: "bad_request" };
      else if ((await this.equipBagCount(tx, characterId, ch.worn)) >= bagMax) {
        // 背包滿了不記在帳上：騰出空位後同一個掉落物可以再撿一次
        await tx`DELETE FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
        return { ok: false, err: "bag_full" };
      } else {
        const it = await tx`INSERT INTO items (owner_id, def_id, qty, attrs) VALUES (${characterId}::uuid, ${defId}, 1, ${tx.json({ eq: 1, src: source } as never)}) RETURNING uid, def_id, qty, state, location, version, attrs`;
        res = { ok: true, item: toItem(it[0] as Row), log: { kind: "drop", uid: String(it[0]!.uid), defId, detail: source } } as ItemResult;
      }
      await this.ledgerFinish(tx, characterId, requestId, res);
      if (res.ok) delete (res as { log?: unknown }).log;
      return res;
    }) as Promise<ItemResult>;
  }

  async appraiseEquip(characterId: string, requestId: string, uid: string, expectedVersion: number, cost: number, affix: { stat: string; value: number }): Promise<EquipGoldResult> {
    return this.sql.begin(async (tx) => {
      const dup = await this.ledgerBegin<EquipGoldResult>(tx, characterId, requestId, "equip_appraise");
      if (dup) return dup;
      let res: EquipGoldResult;
      const ch = await this.lockChar(tx, characterId);
      const it = ch && UUID_RE.test(uid) ? await tx`SELECT owner_id, def_id, state, version, attrs FROM items WHERE uid = ${uid}::uuid FOR UPDATE` : [];
      const attrs = (it[0]?.attrs ?? null) as { eq?: unknown; affix?: unknown } | null;
      if (!ch || !Number.isInteger(cost) || cost < 0 || !affix || typeof affix.stat !== "string" || !Number.isFinite(affix.value)) res = { ok: false, err: "bad_request" };
      else if (!it[0] || String(it[0].owner_id) !== characterId || it[0].state !== "owned" || attrs?.eq !== 1) res = { ok: false, err: "not_owner" };
      else if (num(it[0].version) !== expectedVersion) res = { ok: false, err: "version_conflict" };
      else if (attrs.affix) res = { ok: false, err: "already_appraised" };
      else if (ch.gold < cost) res = { ok: false, err: "insufficient_gold" };
      else {
        const g = await tx`UPDATE characters SET gold = gold - ${cost}, version = version + 1, updated_at = now() WHERE id = ${characterId}::uuid RETURNING gold`;
        const balance = num(g[0]!.gold);
        await tx`INSERT INTO gold_ledger (character_id, delta, balance_after, reason, request_id) VALUES (${characterId}::uuid, ${-cost}, ${balance}, ${`equip_appraise:${String(it[0].def_id)}`}, ${requestId})`;
        const up = await tx`UPDATE items SET attrs = attrs || ${tx.json({ affix: { stat: affix.stat, value: affix.value } } as never)}, version = version + 1, updated_at = now() WHERE uid = ${uid}::uuid RETURNING uid, def_id, qty, state, location, version, attrs`;
        res = { ok: true, balance, item: toItem(up[0] as Row), log: { kind: "appraise", uid, defId: String(it[0].def_id), detail: `${affix.stat}:${affix.value}` } } as EquipGoldResult;
      }
      await this.ledgerFinish(tx, characterId, requestId, res);
      if (res.ok) delete (res as { log?: unknown }).log;
      return res;
    }) as Promise<EquipGoldResult>;
  }

  async sellEquip(characterId: string, requestId: string, uid: string, expectedVersion: number, price: number): Promise<GoldResult> {
    return this.sql.begin(async (tx) => {
      const dup = await this.ledgerBegin<GoldResult>(tx, characterId, requestId, "equip_sell");
      if (dup) return dup;
      let res: GoldResult;
      const ch = await this.lockChar(tx, characterId);
      const it = ch && UUID_RE.test(uid) ? await tx`SELECT owner_id, def_id, state, location, version, attrs FROM items WHERE uid = ${uid}::uuid FOR UPDATE` : [];
      if (!ch || !Number.isInteger(price) || price < 0) res = { ok: false, err: "bad_request" };
      else if (!it[0] || String(it[0].owner_id) !== characterId || it[0].state !== "owned" || it[0].location !== "bag" || (it[0].attrs as { eq?: unknown } | null)?.eq !== 1) res = { ok: false, err: "not_owner" };
      else if (num(it[0].version) !== expectedVersion) res = { ok: false, err: "version_conflict" };
      else if (ch.worn.includes(uid)) res = { ok: false, err: "equipped" };
      else {
        await tx`UPDATE items SET state = 'consumed', version = version + 1, updated_at = now() WHERE uid = ${uid}::uuid`;
        const g = await tx`UPDATE characters SET gold = gold + ${price}, version = version + 1, updated_at = now() WHERE id = ${characterId}::uuid RETURNING gold`;
        const balance = num(g[0]!.gold);
        await tx`INSERT INTO gold_ledger (character_id, delta, balance_after, reason, request_id) VALUES (${characterId}::uuid, ${price}, ${balance}, ${`equip_sell:${String(it[0].def_id)}`}, ${requestId})`;
        res = { ok: true, balance };
      }
      await this.ledgerFinish(tx, characterId, requestId, res);
      return res;
    }) as Promise<GoldResult>;
  }

  /** 掉落、鑑定紀錄：分開存在 request_ledger 的 kind（equip_drop／equip_appraise），每筆成功的結果帶 log */
  async listEquipLog(characterId: string, kind: EquipLogKind): Promise<EquipLogEntry[]> {
    if (!UUID_RE.test(characterId)) return [];
    // Stage 9.6：任務獎勵給的裝備也算掉落紀錄（kind＝quest_claim，一筆結果可以有好幾件 → logs）
    const kinds = kind === "drop" ? ["equip_drop", "quest_claim"] : ["equip_appraise"];
    const rows = await this.sql`SELECT l.result FROM request_ledger l JOIN characters c ON c.id = l.character_id WHERE l.character_id = ${characterId}::uuid AND c.realm = ${this.realm} AND l.kind IN ${this.sql(kinds)} ORDER BY l.created_at, l.request_id`;
    const out: EquipLogEntry[] = [];
    for (const r of rows) {
      const res = r.result as { ok?: boolean; log?: EquipLogEntry; logs?: EquipLogEntry[] } | null;
      for (const log of [...(res?.log ? [res.log] : []), ...(Array.isArray(res?.logs) ? res.logs : [])]) {
        if (log && typeof log.uid === "string") out.push({ kind, uid: log.uid, defId: String(log.defId), detail: String(log.detail) });
      }
    }
    return out;
  }

  // ---------------- Stage 9.6 第 4 段：任務 ----------------
  async getQuests(characterId: string): Promise<unknown> {
    if (!UUID_RE.test(characterId)) return null;
    const r = await this.sql`SELECT quests FROM characters WHERE id = ${characterId}::uuid AND realm = ${this.realm}`;
    return r[0] ? ((r[0].quests ?? {}) as unknown) : null;
  }

  /** 不增加 version：任務進度和位置存檔互不影響（位置存檔的版本檢查不會因為任務進度多重試一次）；舊連線由 lock_epoch 擋下 */
  async saveQuests(characterId: string, lockEpoch: number, quests: unknown): Promise<boolean> {
    if (!UUID_RE.test(characterId) || !quests || typeof quests !== "object") return false;
    const r = await this.sql`UPDATE characters SET quests = ${this.sql.json(quests as never)}, updated_at = now() WHERE id = ${characterId}::uuid AND lock_epoch = ${lockEpoch} AND realm = ${this.realm} RETURNING id`;
    return r.length === 1;
  }

  /**
   * 領取任務獎勵：request_ledger、角色（金幣、任務狀態）、金幣流水帳、道具在同一個交易內；先鎖角色那一列（同一位玩家的領獎與其他裝備／商店異動依序執行）。
   * 失敗的時候把剛佔住的 request_ledger 那一列刪掉（不記帳），整個交易沒有其他寫入。
   */
  async claimQuestReward(characterId: string, lockEpoch: number, requestId: string, grant: QuestRewardGrant, quests: unknown, limits: { maxStack: number; bagMax: number }, source: string): Promise<QuestClaimResult> {
    const need = questGrantTotals(grant);
    if (!UUID_RE.test(characterId) || !need || !quests || typeof quests !== "object") return { ok: false, err: "bad_request" };
    return this.sql.begin(async (tx) => {
      // 先確認角色存在（request_ledger 有外鍵；不存在的角色直接回 bad_request）並鎖住那一列
      const ch = await tx`SELECT gold, equipment, lock_epoch FROM characters WHERE id = ${characterId}::uuid AND realm = ${this.realm} FOR UPDATE`;
      if (!ch[0]) return { ok: false, err: "bad_request" };
      const dup = await this.ledgerBegin<QuestClaimResult>(tx, characterId, requestId, "quest_claim");
      if (dup) return dup;
      const fail = async (err: string): Promise<QuestClaimResult> => {
        await tx`DELETE FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
        return { ok: false, err };
      };
      if (num(ch[0].lock_epoch) !== lockEpoch) return fail("stale_lock");
      const stacks = new Map<string, { uid: string | null; have: number }>();
      for (const [defId, qty] of need.items) {
        const rows = await tx`SELECT uid, qty FROM items WHERE owner_id = ${characterId}::uuid AND def_id = ${defId} AND state = 'owned' AND location = 'bag' ORDER BY created_at, uid FOR UPDATE`;
        const have = rows.reduce((a, r) => a + num(r.qty), 0);
        if (have + qty > limits.maxStack) return fail("stack_full");
        stacks.set(defId, { uid: rows[0] ? String(rows[0].uid) : null, have });
      }
      if (need.equip.length > 0) {
        const worn = ch[0].equipment && typeof ch[0].equipment === "object" ? Object.values(ch[0].equipment as Record<string, string>).map(String) : [];
        if ((await this.equipBagCount(tx, characterId, worn)) + need.equip.length > limits.bagMax) return fail("bag_full");
      }
      const g = await tx`UPDATE characters SET gold = gold + ${need.gold}, quests = ${tx.json(quests as never)}, version = version + 1, updated_at = now() WHERE id = ${characterId}::uuid RETURNING gold`;
      const balance = num(g[0]!.gold);
      if (need.gold > 0) await tx`INSERT INTO gold_ledger (character_id, delta, balance_after, reason, request_id) VALUES (${characterId}::uuid, ${need.gold}, ${balance}, ${`questReward:${source}`}, ${requestId})`;
      for (const [defId, qty] of need.items) {
        const st = stacks.get(defId)!;
        if (st.uid) await tx`UPDATE items SET qty = qty + ${qty}, version = version + 1, updated_at = now() WHERE uid = ${st.uid}::uuid`;
        else await tx`INSERT INTO items (owner_id, def_id, qty) VALUES (${characterId}::uuid, ${defId}, ${qty})`;
      }
      const equip: InventoryItem[] = [];
      const logs: EquipLogEntry[] = [];
      for (const defId of need.equip) {
        const it = await tx`INSERT INTO items (owner_id, def_id, qty, attrs) VALUES (${characterId}::uuid, ${defId}, 1, ${tx.json({ eq: 1, src: source } as never)}) RETURNING uid, def_id, qty, state, location, version, attrs`;
        equip.push(toItem(it[0] as Row));
        logs.push({ kind: "drop", uid: String(it[0]!.uid), defId, detail: source });
      }
      const res: QuestClaimResult = { ok: true, balance, equip };
      await this.ledgerFinish(tx, characterId, requestId, { ...res, logs });
      return res;
    }) as Promise<QuestClaimResult>;
  }

  /** Stage 9.3 使用可堆疊道具 1 個（冪等＋列鎖定）：最後 1 個用掉時那一格標成 consumed（qty 必須 > 0） */
  async useItem(characterId: string, requestId: string, defId: string): Promise<UseItemResult> {
    return this.sql.begin(async (tx) => {
      const ins = await tx`INSERT INTO request_ledger (character_id, request_id, kind, result) VALUES (${characterId}::uuid, ${requestId}, 'use_item', '{"pending":true}') ON CONFLICT DO NOTHING RETURNING request_id`;
      if (ins.length === 0) {
        const prev = await tx`SELECT result FROM request_ledger WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
        return { ...(prev[0]!.result as UseItemResult), dup: true };
      }
      const rows = await tx`SELECT i.uid, i.qty FROM items i JOIN characters c ON c.id = i.owner_id WHERE i.owner_id = ${characterId}::uuid AND c.realm = ${this.realm} AND i.def_id = ${defId} AND i.state = 'owned' AND i.location = 'bag' ORDER BY i.created_at, i.uid FOR UPDATE OF i`;
      let res: UseItemResult;
      if (!rows[0]) res = { ok: false, err: "none_left" };
      else {
        const uid = String(rows[0].uid);
        if (num(rows[0].qty) > 1) await tx`UPDATE items SET qty = qty - 1, version = version + 1, updated_at = now() WHERE uid = ${uid}::uuid`;
        else await tx`UPDATE items SET state = 'consumed', version = version + 1, updated_at = now() WHERE uid = ${uid}::uuid`;
        res = { ok: true, left: rows.reduce((a, r) => a + num(r.qty), 0) - 1 };
      }
      await tx`UPDATE request_ledger SET result = ${tx.json(res as never)} WHERE character_id = ${characterId}::uuid AND request_id = ${requestId}`;
      return res;
    }) as Promise<UseItemResult>;
  }

  async saveProgress(characterId: string, lockEpoch: number, level: number, exp: number): Promise<boolean> {
    const r = await this.sql`UPDATE characters SET level = ${level}, exp = ${exp}, version = version + 1, updated_at = now() WHERE id = ${characterId}::uuid AND lock_epoch = ${lockEpoch} AND realm = ${this.realm} RETURNING id`;
    return r.length === 1;
  }

  async equip(characterId: string, lockEpoch: number, slot: string, uid: string | null): Promise<boolean> {
    return this.sql.begin(async (tx) => {
      if (uid) {
        const it = await tx`SELECT owner_id, state, location FROM items WHERE uid = ${uid}::uuid FOR UPDATE`;
        if (!it[0] || String(it[0].owner_id) !== characterId || it[0].state !== "owned" || it[0].location !== "bag") return false;
        const r = await tx`UPDATE characters SET equipment = equipment || ${tx.json({ [slot]: uid } as never)}, version = version + 1 WHERE id = ${characterId}::uuid AND lock_epoch = ${lockEpoch} AND realm = ${this.realm} RETURNING id`;
        return r.length === 1;
      }
      const r = await tx`UPDATE characters SET equipment = equipment - ${slot}, version = version + 1 WHERE id = ${characterId}::uuid AND lock_epoch = ${lockEpoch} AND realm = ${this.realm} RETURNING id`;
      return r.length === 1;
    }) as Promise<boolean>;
  }

  /** 測試用：這個資料區的角色數 */
  async countCharacters(): Promise<number> {
    const r = await this.sql`SELECT count(*)::int AS n FROM characters WHERE realm = ${this.realm}`;
    return num(r[0]!.n);
  }

  // ---------------- Stage 8.5：帳號 ----------------
  async createAccount(username: string, passHash: string, _now: number): Promise<{ ok: true; account: AccountRecord } | { ok: false; err: "taken" }> {
    const r = await this.sql`INSERT INTO accounts (realm, username, pass_hash) VALUES (${this.realm}, ${username}, ${passHash}) ON CONFLICT DO NOTHING RETURNING *`;
    return r[0] ? { ok: true, account: toAccount(r[0] as Row) } : { ok: false, err: "taken" };
  }

  async findAccount(username: string): Promise<AccountRecord | null> {
    const r = await this.sql`SELECT * FROM accounts WHERE realm = ${this.realm} AND username = ${username}`;
    return r[0] ? toAccount(r[0] as Row) : null;
  }

  async loginFailed(accountId: string, now: number, maxFails: number, lockMs: number): Promise<void> {
    await this.sql`UPDATE accounts SET
        failed_count = CASE WHEN failed_count + 1 >= ${maxFails} THEN 0 ELSE failed_count + 1 END,
        locked_until = CASE WHEN failed_count + 1 >= ${maxFails} THEN ${new Date(now + lockMs)} ELSE locked_until END
      WHERE id = ${accountId}::uuid AND realm = ${this.realm}`;
  }

  async loginOk(accountId: string, now: number): Promise<void> {
    await this.sql`UPDATE accounts SET failed_count = 0, locked_until = NULL, last_login_at = ${new Date(now)} WHERE id = ${accountId}::uuid AND realm = ${this.realm}`;
  }

  async createSession(accountId: string, tokenHash: string, expiresAt: number, _now: number): Promise<void> {
    await this.sql`INSERT INTO account_sessions (token_hash, account_id, realm, expires_at) VALUES (${tokenHash}, ${accountId}::uuid, ${this.realm}, ${new Date(expiresAt)})`;
  }

  async findSession(tokenHash: string, now: number): Promise<SessionRecord | null> {
    const r = await this.sql`SELECT account_id, expires_at FROM account_sessions WHERE token_hash = ${tokenHash} AND realm = ${this.realm} AND revoked_at IS NULL AND expires_at > ${new Date(now)}`;
    return r[0] ? { accountId: String(r[0].account_id), expiresAt: new Date(String(r[0].expires_at)).getTime() } : null;
  }

  async revokeSession(tokenHash: string, now: number): Promise<void> {
    await this.sql`UPDATE account_sessions SET revoked_at = ${new Date(now)} WHERE token_hash = ${tokenHash} AND revoked_at IS NULL`;
  }

  async listCharacters(accountId: string): Promise<CharacterRecord[]> {
    const r = await this.sql`SELECT * FROM characters WHERE account_id = ${accountId}::uuid AND realm = ${this.realm} ORDER BY created_at`;
    return r.map((x) => toRecord(x as Row));
  }

  async createCharacter(accountId: string, name: string, gender: Gender, appearance: AppearanceWire, _now: number): Promise<{ character: CharacterRecord; token: string } | null> {
    const token = newToken();
    return this.sql.begin(async (tx) => {
      // 鎖住帳號列：同一帳號同時建立角色也不會超過上限
      const acc = await tx`SELECT id FROM accounts WHERE id = ${accountId}::uuid AND realm = ${this.realm} FOR UPDATE`;
      if (!acc[0]) return null;
      const n = await tx`SELECT count(*)::int AS n FROM characters WHERE account_id = ${accountId}::uuid AND realm = ${this.realm}`;
      if (num(n[0]!.n) >= MAX_CHARACTERS_PER_ACCOUNT_TEST) return null;
      const r = await tx`INSERT INTO characters (realm, account_id, name, gender, appearance) VALUES (${this.realm}, ${accountId}::uuid, ${name}, ${gender}, ${tx.json(appearance as never)}) RETURNING *`;
      await tx`INSERT INTO session_tokens (token_hash, character_id) VALUES (${hashToken(token)}, ${r[0]!.id as string})`;
      return { character: toRecord(r[0] as Row), token };
    });
  }

  async trade(requestId: string, a: TradeSide, b: TradeSide): Promise<TradeResult> {
    const allUids = [...a.items, ...b.items].map((x) => x.uid);
    if (!UUID_RE.test(a.characterId) || !UUID_RE.test(b.characterId) || allUids.some((u) => !UUID_RE.test(u))) return { ok: false, err: "bad_request" };
    if (a.characterId === b.characterId) return { ok: false, err: "same_character" };
    if (new Set(allUids).size !== allUids.length) return { ok: false, err: "duplicate_item" };
    for (const side of [a, b]) if (!Number.isInteger(side.gold) || side.gold < 0) return { ok: false, err: "bad_request" };
    return this.sql.begin(async (tx) => {
      const prev = await tx`SELECT result FROM request_ledger WHERE request_id = ${requestId} AND character_id IN (${a.characterId}::uuid, ${b.characterId}::uuid) LIMIT 1`;
      if (prev[0]) return { ...(prev[0].result as TradeResult), dup: true };
      // 依 id 排序上鎖：兩筆交易同時進行也不會互相等待（死結）
      const ids = [a.characterId, b.characterId].sort();
      const chars = await tx`SELECT id, gold, equipment FROM characters WHERE id IN (${ids[0]!}::uuid, ${ids[1]!}::uuid) AND realm = ${this.realm} ORDER BY id FOR UPDATE`;
      const items = allUids.length ? await tx`SELECT uid, owner_id, state, location, version, attrs FROM items WHERE uid IN ${tx(allUids)} ORDER BY uid FOR UPDATE` : [];
      const byId = new Map(chars.map((c) => [String(c.id), c]));
      const byUid = new Map(items.map((x) => [String(x.uid), x]));
      const check = (side: TradeSide): string | null => {
        const c = byId.get(side.characterId);
        if (!c) return "not_found";
        if (num(c.gold) < side.gold) return "insufficient_gold";
        const eq = Object.values((c.equipment ?? {}) as Record<string, string>);
        for (const x of side.items) {
          const it = byUid.get(x.uid);
          if (!it || String(it.owner_id) !== side.characterId || it.state !== "owned") return "not_owner";
          if (it.location !== "bag") return "not_in_bag";
          if (num(it.version) !== x.version) return "version_conflict";
          if (eq.includes(x.uid)) return "equipped";
          // Stage 9.4c：裝備（attrs.eq）暫時不能交易（已鑑定裝備能不能交易還沒有定案）
          if ((it.attrs as { eq?: unknown } | null)?.eq === 1) return "equip_not_tradable";
        }
        return null;
      };
      const err = check(a) ?? check(b);
      let res: TradeResult;
      if (err) res = { ok: false, err };
      else {
        for (const [side, to] of [[a, b.characterId], [b, a.characterId]] as const) {
          for (const x of side.items) await tx`UPDATE items SET owner_id = ${to}::uuid, version = version + 1, updated_at = now() WHERE uid = ${x.uid}::uuid`;
        }
        for (const [cid, delta] of [[a.characterId, b.gold - a.gold], [b.characterId, a.gold - b.gold]] as const) {
          const u = await tx`UPDATE characters SET gold = gold + ${delta}, version = version + 1, updated_at = now() WHERE id = ${cid}::uuid RETURNING gold`;
          if (delta !== 0) await tx`INSERT INTO gold_ledger (character_id, delta, balance_after, reason, request_id) VALUES (${cid}::uuid, ${delta}, ${u[0]!.gold as number}, 'trade', ${requestId})`;
        }
        await tx`INSERT INTO trade_log (request_id, char_a, char_b, detail) VALUES (${requestId}, ${a.characterId}::uuid, ${b.characterId}::uuid, ${tx.json({ a, b } as never)})`;
        res = { ok: true, moved: a.items.length + b.items.length };
      }
      for (const cid of [a.characterId, b.characterId]) await tx`INSERT INTO request_ledger (character_id, request_id, kind, result) VALUES (${cid}::uuid, ${requestId}, 'trade', ${tx.json(res as never)})`;
      return res;
    });
  }

  async close(): Promise<void> {
    await this.sql.end({ timeout: 5 });
  }
}
