/**
 * Stage 7 完整遊戲循環的共用狀態：一份角色存檔（GameSave）＋寵物、金幣、商會、鑑定服務。
 * 星芽村與星芽原野都透過這裡讀寫；切換地圖時先存檔再載入另一張地圖，角色、生命、裝備欄、金幣、背包、寵物都保留。
 * 設定模式：預設「測試設定」（畫面標示）；&cfg=official 使用正式設定（缺值的功能停用並提示，遊戲照常進入）。
 */
import petCfgJson from "../config/pets.json";
import economyJson from "../config/economy.json";
import { createRng, type Rng } from "../core/rng.ts";
import { GAME_SAVE_KEY, MAP_NAME, parseAppearance, parseCharName, loadGameSave, newGameSave, travel, writeGameSave, type GameSave, type Gender, type MapId } from "../core/gameSave.ts";
import { PetManager } from "../pets/PetManager.ts";
import type { PetConfig } from "../pets/petSystem.ts";
import { createPetAppraisalService, type PetAppraisalService } from "../pets/petAppraisalService.ts";
import { resolveEconomy, type Economy, type RawEconomy } from "../economy/economyConfig.ts";
import { createLocalGuildService } from "../economy/localGuildService.ts";
import { createServerGuildService } from "../economy/serverGuildService.ts";
import type { GuildMarketService } from "../maps/village/guildMarket.ts";
import { credit } from "../economy/wallet.ts";
import { claimLoot } from "../core/gameSave.ts";
import { applyDeathPenalty, expToNext, gainExp } from "../core/progression.ts";
import { parseConsumableBag, pickQuickPotion, totalPotions, useLocal, withoutManaPotions, type ConsumableCfg, type ConsumableDef, type LocalUseResult } from "../economy/consumables.ts";
import equipmentJson from "../config/equipment.json";
import affixJson from "../config/affixes.json";
import type { AffixConfig } from "../config/validate.ts";
import { applyEquipment, parseEquipState, resolveEquipment, type RawEquipmentConfig } from "../economy/equipment.ts";
import { LocalEquipment } from "../economy/localEquipment.ts";
import { MpEquipment } from "../economy/mpEquipment.ts";
import type { EquipUi } from "../economy/equipUi.ts";
import { baseStatsForLevel } from "./fieldRules.ts";
import type { CharacterStats } from "../pets/petSystem.ts";
import { MP_RULES, manaMax, manaNow, manaPay, manaSet, manaTick, skillMpCost } from "../core/skillRules.ts";
import questsJson from "../config/quests.json";
import { parseQuestState, resolveQuests, type QuestCfg, type QuestReward, type RawQuestConfig } from "../quests/questRules.ts";
import { MpQuests } from "../quests/mpQuests.ts";
import { LocalQuests, giveQuestRewardToSave, questRewardRoom } from "../quests/localQuests.ts";


export type ConfigMode = "test" | "official";

/** Stage 8.1：多人模式的本機資料（寵物、背包等介面暫存）放在獨立的鍵，不會改到單機存檔 */
function prefixedStorage(base: Storage, prefix: string): Storage {
  return {
    get length() {
      return base.length;
    },
    clear: () => {
      for (let i = base.length - 1; i >= 0; i--) {
        const k = base.key(i);
        if (k && k.startsWith(prefix)) base.removeItem(k);
      }
    },
    getItem: (k: string) => base.getItem(prefix + k),
    key: (i: number) => base.key(i),
    removeItem: (k: string) => base.removeItem(prefix + k),
    setItem: (k: string, v: string) => base.setItem(prefix + k, v),
  };
}

export class WorldSession {
  readonly save: GameSave;
  readonly pets: PetManager;
  readonly economy: Economy;
  readonly mode: ConfigMode;
  readonly appraisal: PetAppraisalService;
  /** 商會服務：有正式伺服器網址（&guildApi=）時用正式 API；否則用接在角色存檔上的本機服務（標示「不是真正的多人交易」） */
  readonly guild: GuildMarketService;
  readonly rng: Rng;
  /** Stage 9.4b：單機的裝備（存檔）。多人模式用 mpEquip（伺服器）；畫面一律走 equipUi */
  readonly equip: LocalEquipment;
  /**
   * Stage 9.6：任務（單機；進度在存檔）。多人模式是 null（多人用 mpQuests，資料在伺服器）；正式設定沒有任務內容 → 有物件但 enabled 是 false。
   * 事件由遊戲端呼叫（打倒怪物 kill、NPC 互動 talk）；買藥水、穿脫裝備、升級由這裡接。
   */
  private readonly soloQuests: LocalQuests | null;
  private readonly questCfg: QuestCfg;
  private mpQuestsObj: MpQuests | null = null;
  /**
   * 任務（畫面一律走這個）：單機＝存檔裡的任務；多人＝伺服器的任務（Stage 9.6 第 5 段；第一次用到時建立）。
   * 多人模式而伺服器沒有任務功能（舊伺服器）→ 有物件但 enabled 是 false，畫面和原本一樣沒有任務。
   */
  get quests(): LocalQuests | MpQuests | null {
    if (this.soloQuests) return this.soloQuests;
    const mp = this.mp;
    if (!mp) return null;
    if (!this.mpQuestsObj) {
      const q = new MpQuests(this.questCfg, {
        get supported() {
          return mp.questSupported;
        },
        state: () => mp.client.quests,
        level: () => mp.client.self?.level ?? 1,
        request: (kind, payload, requestId) => mp.client.request(kind, payload, requestId),
        itemName: (id) => this.economy.consumables.items.find((d) => d.id === id)?.name ?? id,
        equipName: (id) => this.equip.cfg.defs.find((d) => d.id === id)?.name ?? id,
      });
      mp.onQuest((msg) => q.onServer(msg));
      this.mpQuestsObj = q;
    }
    return this.mpQuestsObj;
  }
  /** 任務獎勵讓角色升級時通知遊戲畫面（重新套用能力、回滿生命） */
  onQuestLevelUp: ((levels: number) => void) | null = null;
  readonly isNew: boolean;
  private readonly storage: Storage | null;
  private saveTimer: number | null = null;
  /** 已經開始切換地圖 */
  leaving = false;
  /** Stage 8.1：多人連線（?mp=1）；單機模式為 null */
  mp: import("../net/MpWorld.ts").MpWorld | null = null;

  constructor(params: URLSearchParams) {
    this.storage = (() => {
      try {
        const ls = window.localStorage;
        return params.get("mp") === "1" ? prefixedStorage(ls, "mp81:") : ls;
      } catch {
        return null;
      }
    })();
    this.mode = params.get("cfg") === "official" ? "official" : "test";
    this.economy = resolveEconomy(this.mode, economyJson as unknown as RawEconomy);
    if (params.get("newgame") === "1" && this.storage) this.storage.removeItem(GAME_SAVE_KEY);
    const loaded = this.storage ? loadGameSave(this.storage) : null;
    this.isNew = !loaded;
    const gender: Gender = params.get("g") === "female" ? "female" : "male";
    this.save = loaded ?? newGameSave(gender, this.economy.startingGold ?? 0);
    // Stage 9.3：藥水數量依目前設定整理（不認得的 id 丟掉、超過上限截到上限）
    this.save.consumables = parseConsumableBag(this.save.consumables, this.economy.consumables);
    this.rng = createRng(Number(params.get("seed") ?? Date.now()) >>> 0);
    // Stage 9.4b：裝備依目前設定整理（不認得的裝備、不合法的詞條丟掉）；舊存檔沒有這個欄位 → 空的
    const equipCfg = resolveEquipment(this.mode, equipmentJson as unknown as RawEquipmentConfig, affixJson as unknown as AffixConfig);
    this.save.equip = parseEquipState(this.save.equip, equipCfg);
    this.equip = new LocalEquipment(equipCfg, this.save.equip, this.save.wallet, {
      level: () => this.save.character.level,
      weapon: () => this.save.character.appearance.weapon,
      // 鑑定用獨立的亂數（不用 this.rng：那一個有固定種子時每次重新整理都從頭開始，會讓「重新整理再鑑定」得到一樣的結果）
      rand: () => Math.random(),
      changed: () => {
        this.save.equipment = this.equip.wornDefs();
        this.persist();
        // Stage 9.6：任務「穿上裝備」看目前穿著幾件
        this.soloQuests?.sync();
      },
    });
    this.save.equipment = this.equip.wornDefs();
    this.pets = new PetManager(petCfgJson as unknown as PetConfig, this.rng, this.mode === "official" ? "official" : "preview", JSON.stringify(this.save.pets));
    // 寵物資料與角色存檔共用同一份物件（寵物系統的異動直接寫進角色存檔）
    this.save.pets = this.pets.save;
    this.pets.on(() => this.persistSoon());
    this.appraisal = createPetAppraisalService(this.pets, { wallet: this.save.wallet, persist: () => this.persist() });
    const api = params.get("guildApi");
    this.guild = api ? createServerGuildService({ baseUrl: api }) : createLocalGuildService({ save: this.save, pets: this.pets, economy: this.economy, persist: () => this.persist(), onPotionBought: (n) => this.soloQuests?.bought(n) });
    // Stage 9.6：任務依目前設定整理（不認得的任務、不合法的進度丟掉）；舊存檔沒有這個欄位 → 空的。多人模式不用存檔裡的任務（見 quests）
    const questCfg = resolveQuests(this.mode, questsJson as unknown as RawQuestConfig);
    this.save.quests = parseQuestState(this.save.quests, questCfg);
    this.questCfg = questCfg;
    this.soloQuests =
      params.get("mp") === "1"
        ? null
        : new LocalQuests(questCfg, this.save.quests, {
            level: () => this.save.character.level,
            worn: () => Object.values(this.equip.wornDefs()).filter((x) => !!x).length,
            map: () => this.save.character.map,
            room: (r) => this.questRewardRoom(r),
            give: (r, id) => this.giveQuestReward(r, id),
            changed: () => this.persistSoon(),
            itemName: (id) => this.economy.consumables.items.find((d) => d.id === id)?.name ?? id,
            equipName: (id) => this.equip.cfg.defs.find((d) => d.id === id)?.name ?? id,
          });
    // 進入這張地圖：接下可以接的任務、更新「到達地圖」這一類的目標
    this.soloQuests?.sync();
    if (this.isNew) this.persist();
  }

  /** Stage 8.8：沒有存檔（或 &newgame=1）→ 需要創角 */
  static needsCreation(params: URLSearchParams): boolean {
    try {
      if (params.get("newgame") === "1") return true;
      return !loadGameSave(window.localStorage);
    } catch {
      return false;
    }
  }

  /** Stage 8.8：套用創角結果（名稱、髮型、髮色；性別在建立存檔時已決定）。出生點＝星芽村星願之泉（新存檔沒有位置） */
  applyCreation(c: { name: string; hair: string; hairColor: string | null }): void {
    const ch = this.save.character;
    ch.name = parseCharName(c.name);
    ch.appearance = parseAppearance({ ...ch.appearance, hair: c.hair, hairColor: c.hairColor });
    this.persist();
  }

  get gender(): Gender {
    return this.save.character.gender;
  }

  get gold(): number {
    return this.save.wallet.balance;
  }

  /** 正式設定還缺的項目（寵物＋金幣） */
  get missing(): string[] {
    return [...this.pets.missing, ...this.economy.missing];
  }

  persist(): boolean {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    return this.storage ? writeGameSave(this.storage, this.save) : false;
  }

  /** 連續變動（寵物每秒成長）時合併成一次存檔 */
  persistSoon(): void {
    if (this.saveTimer !== null) return;
    this.saveTimer = window.setTimeout(() => this.persist(), 400);
  }

  /** Stage 9.4b：單機的裝備（存檔、本機掉落、本機戰鬥的命中／暴擊／格擋）。多人模式一律不用這一份 */
  get localEquip(): boolean {
    return !this.mp;
  }

  /** Stage 9.4c：多人模式的裝備（資料在伺服器）。第一次用到時建立 */
  private mpEquipment: MpEquipment | null = null;
  get mpEquip(): MpEquipment | null {
    const mp = this.mp;
    if (!mp) return null;
    this.mpEquipment ??= new MpEquipment(this.equip.cfg, {
      get supported() {
        return mp.equipSupported;
      },
      inventory: () => mp.client.inventory,
      level: () => mp.client.self?.level ?? 1,
      weapon: () => mp.client.appearance.weapon,
      request: (kind, payload, requestId) => mp.client.request(kind, payload, requestId),
    });
    return this.mpEquipment;
  }

  /** 裝備有沒有作用：單機一定有；多人模式要伺服器有 "equip" 功能（舊的伺服器沒有 → 鐵匠不營業、背包選單顯示尚未開放） */
  get equipActive(): boolean {
    return !this.mp || this.mp.equipSupported;
  }

  /** 鐵匠鋪視窗與背包選單用的裝備介面（單機＝存檔；多人＝伺服器） */
  get equipUi(): EquipUi {
    return this.mpEquip ?? this.equip;
  }

  /** 寵物加成之前的角色能力：等級基礎＋身上的裝備（多人模式用伺服器的等級與伺服器背包裡的裝備，和伺服器的算法相同；伺服器沒有裝備功能時只有等級基礎） */
  statsBeforePets(): CharacterStats {
    const mq = this.mpEquip;
    if (!mq) return this.equip.apply(baseStatsForLevel(this.save.character.level));
    if (!this.equipActive) return baseStatsForLevel(this.save.character.level);
    const s = applyEquipment(baseStatsForLevel(this.mp?.client.self?.level ?? this.save.character.level), mq.bonus());
    return { attack: s.attack, attackSpeed: s.attackSpeed, defense: s.defense, maxHp: s.maxHp };
  }

  /** 等級與經驗（升級表為測試設定） */
  get progress(): { level: number; exp: number; expToNext: number } {
    const c = this.save.character;
    return { level: c.level, exp: c.exp, expToNext: expToNext(c.level) };
  }

  /** 擊敗怪物得到經驗；回傳升了幾級 */
  addExp(amount: number): number {
    const ups = gainExp(this.save.character, amount);
    // Stage 9.5：升級時魔力和生命一樣回滿（多人伺服器的 applyLevelStats 也是）
    if (ups > 0) this.save.character.mp = null;
    this.persistSoon();
    // Stage 9.6：等級到了 → 接下一個任務（主線有等級門檻）
    if (ups > 0) this.soloQuests?.sync();
    return ups;
  }

  // ---------------- Stage 9.6：任務獎勵（單機；規則在 quests/localQuests.ts） ----------------
  private questRewardRoom(r: QuestReward): "bag_full" | "stack_full" | null {
    return questRewardRoom(r, this.equip.cfg.bagSize - this.equip.bagCount, this.save.consumables, this.economy.consumables.rules.maxStack);
  }
  private giveQuestReward(r: QuestReward, questId: string): void {
    const ups = giveQuestRewardToSave(r, questId, { wallet: this.save.wallet, consumables: this.save.consumables, character: this.save.character, addEquip: (def, source) => void this.equip.pickUp(def, source) });
    if (ups > 0) this.onQuestLevelUp?.(ups);
    this.persist();
  }

  /** Stage 9.2c：單機倒地時的死亡懲罰（Lv.5 以上損失 5% 升級經驗，不降級）。回傳損失的經驗 */
  applyDeathPenalty(): number {
    const lost = applyDeathPenalty(this.save.character);
    if (lost > 0) this.persistSoon();
    return lost;
  }

  // ---------------- Stage 9.5：魔力（單機；多人模式的魔力在伺服器，這裡的函式都不要用） ----------------
  /** 單機的技能要不要花魔力（多人模式由伺服器決定） */
  get manaActive(): boolean {
    return !this.mp;
  }
  get maxMana(): number {
    return manaMax(this.save.character);
  }
  get mana(): number {
    return manaNow(this.save.character);
  }
  /** 這一次坐下／這個頁面累計：花掉的、自然回復的、其中坐下多回的（測試與診斷用） */
  readonly manaStats = { spent: 0, regen: 0, restRegen: 0 };
  /** 每幀的自然回復（resting＝坐下已經開始回復）。存檔由定期的 remember 帶上，不另外寫 */
  tickMana(dt: number, resting: boolean): void {
    const c = this.save.character;
    if (c.mp === null || !(dt > 0)) return;
    const n = manaTick(c, dt, resting);
    this.manaStats.regen += n;
    if (resting) this.manaStats.restRegen += Math.max(0, n - MP_RULES.regenPerSec * dt);
  }
  canPayMana(skillId: string): boolean {
    return manaNow(this.save.character) >= skillMpCost(skillId);
  }
  payMana(skillId: string): boolean {
    if (!manaPay(this.save.character, skillId)) return false;
    this.manaStats.spent += skillMpCost(skillId);
    this.persistSoon();
    return true;
  }
  setMana(v: number): void {
    manaSet(this.save.character, v);
    this.persistSoon();
  }

  // ---------------- Stage 9.3：藥水（單機；多人模式由伺服器保管，見 MpWorld） ----------------
  private potionCfgNoMana: ConsumableCfg | null = null;
  /**
   * 這個連線用得到的藥水設定：單機＝全部；多人＝伺服器沒有 manaPotion 功能（舊伺服器）時拿掉魔力藥水。
   * 畫面上列藥水、算數量、選快捷鍵都用這一份。
   */
  get potionCfg(): ConsumableCfg {
    if (!this.mp || this.mp.manaPotionSupported) return this.economy.consumables;
    return (this.potionCfgNoMana ??= withoutManaPotions(this.economy.consumables));
  }
  /** 藥水清單與持有數量 */
  potionList(): (ConsumableDef & { qty: number })[] {
    return this.economy.consumables.items.map((d) => ({ ...d, qty: this.save.consumables[d.id] ?? 0 }));
  }
  get potionTotal(): number {
    return totalPotions(this.economy.consumables, this.save.consumables);
  }
  /** 共用冷卻還剩幾秒（實際時間，重新整理、換地圖後還在；≤ 0＝可以用） */
  potionCooldownLeft(nowMs = Date.now()): number {
    return (this.save.character.potionReadyAt - nowMs) / 1000;
  }
  /** 快捷鍵會用哪一瓶（沒有可用的 → null） */
  quickPotion(hp: number, maxHp: number): ConsumableDef | null {
    return pickQuickPotion(this.economy.consumables, this.save.consumables, this.save.character.level, hp, maxHp, this.mana, this.maxMana);
  }
  /** 使用藥水：成功才扣 1 個、進入冷卻並存檔；回傳新的生命（由呼叫端套用）。魔力藥水：魔力直接寫進存檔（Stage 9.5） */
  usePotion(id: string, c: { hp: number; maxHp: number; down: boolean }, nowMs = Date.now()): LocalUseResult {
    const until = this.save.character.potionReadyAt;
    const r = useLocal(this.economy.consumables, this.save.consumables, id, { ...c, level: this.save.character.level, mp: this.mana, maxMp: this.maxMana }, nowMs / 1000, until / 1000);
    if (r.ok) {
      if (r.restored > 0) manaSet(this.save.character, r.mp);
      this.save.character.potionReadyAt = Math.round(r.cooldownUntil * 1000);
      this.persist();
    }
    return r;
  }

  /** 撿起金幣：同一個掉落物 uid 只會入帳一次（重複領取 → false） */
  pickGold(uid: string, amount: number, monster: string): boolean {
    if (!claimLoot(this.save, uid)) return false;
    const r = credit(this.save.wallet, uid, "monsterDrop", amount, monster);
    this.persistSoon();
    return r.ok;
  }

  /** 撿起物品：同一個掉落物 uid 只會放進背包一次 */
  pickItem(uid: string, give: () => void): boolean {
    if (!claimLoot(this.save, uid)) return false;
    give();
    this.persistSoon();
    return true;
  }

  /** 前往另一張地圖：先存檔（位置、生命），再切換（重新載入頁面，避免兩個場景同時佔用 GPU 記憶體） */
  travelTo(to: { map: MapId; x: number; z: number; yaw: number }, hp: number | null, reason: "death" | "travel" = "travel"): void {
    // 之後的 pagehide／定期存檔不能再把位置寫回這張地圖
    this.leaving = true;
    // Stage 8.8-P3：讓下一頁的效能量測知道自己是怎麼來的（倒地回村／一般傳送）；只存地圖與時間，沒有個人資料
    try {
      window.sessionStorage.setItem("starwish.arrival", JSON.stringify({ reason, from: this.save.character.map, to: to.map, at: Date.now() }));
    } catch {
      // 私密瀏覽等無法存取
    }
    travel(this.save, to);
    this.save.character.hp = hp;
    // Stage 9.5：倒地復活後魔力回滿（和多人伺服器相同）；一般傳送保留目前的魔力
    if (reason === "death") this.save.character.mp = null;
    this.persist();
    // 傳送畫面（淡出＋文字），頁面切換期間不能再操作
    try {
      const o = document.createElement("div");
      o.className = "world-travel";
      o.style.cssText = "position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle,rgba(70,110,230,.55),rgba(20,24,70,.9));color:#fbf6ea;font:700 20px 'PingFang TC',system-ui,sans-serif;letter-spacing:2px;opacity:0;transition:opacity .25s;pointer-events:auto";
      o.textContent = `✦ 傳送到${MAP_NAME[to.map]}…`;
      document.body.appendChild(o);
      requestAnimationFrame(() => (o.style.opacity = "1"));
    } catch {
      // 沒有畫面（測試環境）
    }
    const q = new URLSearchParams(location.search);
    q.set("play", "world");
    q.delete("newgame");
    q.delete("g");
    location.replace(`${location.pathname}?${q.toString()}`);
  }

  /** 記錄目前位置（定期與離開頁面時） */
  remember(map: MapId, x: number, z: number, yaw: number, hp: number | null): void {
    if (this.leaving) return;
    travel(this.save, { map, x, z, yaw });
    this.save.character.hp = hp;
    this.persistSoon();
  }
}
