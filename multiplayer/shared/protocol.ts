/**
 * Stage 8.0 多人連線協定（JSON over WebSocket / WSS）。
 *
 * 原則：伺服器是最終權威。客戶端只送「輸入」（方向＋步數），從不送位置、速度、傷害、金幣、道具或能力值。
 * 位置以公分整數、朝向以千分之一弧度整數傳送，減少封包大小。
 */
/**
 * 只在開發／測試伺服器存在的地圖（正式伺服器不開放；遊戲畫面不會收到）：
 * - jytest：Stage 8.7 星廢垃圾場 80 m 獨立測試平地（junkyardTest＋dev）
 * - junkyard：Stage 8.7R3 星廢垃圾場正式地圖（B 的地形與出生點；junkyardTest＋dev＋MP_JUNKYARD_MAP=official）。
 *   地圖代碼沿用 B 已經使用的 "junkyard"；公開傳送門關閉，正式開放由 A 統一安排。
 */
export type DevMapId = "jytest" | "junkyard";
/** Stage 8.8：伺服器版本資訊（/health、/metrics、welcome）。commit／branch 沒有設定時是 "local" */
export interface BuildInfo {
  commit: string;
  branch: string;
  startedAt: string;
  proto: number;
  /** 伺服器接受的最低客戶端協定版本 */
  minClientProto: number;
  /** 伺服器支援的選填功能（見 server/build.ts） */
  features: string[];
}
export type MapId = GameMapId | DevMapId;
/** 遊戲畫面（客戶端場景）有的地圖 */
export type GameMapId = "village" | "starsprout";
export const isGameMapId = (v: unknown): v is GameMapId => v === "village" || v === "starsprout";
export const isDevMapId = (v: unknown): v is DevMapId => v === "jytest" || v === "junkyard";
export type Gender = "male" | "female";

/** 角色外觀（與單機版 gameSave.ts 的 Appearance 相同欄位；伺服器用 parseAppearance 驗證，不合法值回到預設） */
export interface AppearanceWire {
  hair: string;
  hairColor: string | null;
  weapon: "sword" | "staff";
}

/** 動作事件（純外觀同步；Stage 8.2 前戰鬥仍在各自客戶端，伺服器不採用任何傷害或血量數值） */
export type ActKind = "attack" | "hurt" | "death";

/** 動畫代碼：0 Idle、1 Run；2 以後保留給 Stage 8.1+（Attack／Hurt／Death／Jump） */
/** Sit（Stage 9.4c）：坐下休息中（伺服器有 "rest" 功能才會送；舊前端不認得這個值，會當成站著不動） */
export const ANIM = Object.freeze({ Idle: 0, Run: 1, Attack: 2, Hurt: 3, Death: 4, Jump: 5, Sit: 6 });
export type AnimCode = (typeof ANIM)[keyof typeof ANIM];
export const ANIM_NAME: readonly string[] = ["Idle", "Run", "Attack", "Hurt", "Death", "Jump", "Sit"];

/** 一段相同方向的輸入：[方向 x（-127..127）, 方向 z（-127..127）, 步數] */
export type InputRun = [number, number, number];

// ---------------- 客戶端 → 伺服器 ----------------
export interface HelloMsg {
  t: "hello";
  v: number;
  name?: string;
  gender?: Gender;
  /** 重新連線用的工作階段憑證 */
  resume?: string;
  /** 只有伺服器開啟開發模式時才接受（測試直接出生在原野） */
  devMap?: MapId;
  /** 新角色的外觀（只在建立角色時採用；之後以伺服器資料為準） */
  ap?: AppearanceWire;
  /** Stage 8.5：帳號登入憑證（/auth/login 取得）。有帶時用帳號登入，角色必須屬於這個帳號 */
  auth?: string;
  /** Stage 8.5：要使用的角色 id（帳號下的角色；沒帶時用第一個角色，沒有角色就建立一個） */
  cid?: string;
  /**
   * Stage 8.8 Final R1：前端支援的選填功能。目前只有 "junkyard"（前端能載入垃圾場）。
   * 舊前端（RC2 302d528）不送 → 伺服器不讓它進垃圾場（北端傳送門對它無效；存檔在垃圾場時回村莊），避免畫面與伺服器地圖不一致
   */
  cf?: string[];
  /**
   * Stage 8.8 P2R1：同一個頁面重連時帶上一次 welcome 的 rg（連線世代）。
   * 伺服器看到 rg 比目前的世代舊 → 這個分頁已經被別的分頁接手過 → 拒絕（replaced），不會把新分頁搶回去。
   * 新開的頁面（重新整理、新分頁）沒有 rg，照舊可以接手。
   */
  rg?: number;
}
export interface InputMsg {
  t: "in";
  /** 地圖世代：換地圖後遞增；伺服器丟棄舊地圖世代的輸入 */
  e: number;
  /** 這個封包第一步的序號 */
  s: number;
  d: InputRun[];
}
export interface PingMsg {
  t: "ping";
  c: number;
}
/**
 * 需要防重送的指令（Stage 8.1+ 的攻擊、撿取、使用道具都走這裡）
 * Stage 9.3（伺服器 build.features 有 "shop" 才支援；細節見 server/shop.ts）：
 * - shop：商店目錄 → data { rules, offers:[{ o 商品代碼, i 道具 id, n 名稱, ic 圖示, p 價格, h 回復量, lv 最低等級 }] }
 * - buy { o 商品代碼, n 數量 }：只在星芽村商會掌櫃附近；成功 → data { i, n, cost, gold, have }，之後送 inv
 * - use { i 道具 id }：成功 → data { i, healed, hp, left, until 冷卻結束的伺服器時間 ms }；冷卻中 → err "cooldown"＋data.until
 * 客戶端不送價格、回復量、冷卻；送了也會被忽略。
 * Stage 9.4c 裝備（細節見 server/equip.ts；伺服器 build.features 有 "equip" 才支援——前端看到這個旗標才開放多人模式的鐵匠鋪與裝備背包）：
 * - eqshop：鐵匠鋪目錄與自己的裝備 → data { bagSize, appraisalCost, sellRate, offers:[{ d 裝備 id, n, s 欄位, lv, p 價格, st 能力種類, b 基礎能力 }], items:[{ u, d, v, a?, w? }] }
 * - eqbuy { d }、eqappr { u }、eqsell { u }：只在星芽村鐵匠巴爾克附近；成功後送 inv
 * - eqwear { u }、eqoff { s 欄位 }：任何地圖；等級、武器種類由伺服器檢查
 * 客戶端不送價格與詞條；送了也會被忽略。裝備暫時不能交易（trade 回 equip_not_tradable）。
 * Stage 9.4c 坐下休息（伺服器 build.features 有 "rest" 才支援；其他玩家從玩家狀態的動畫代碼 ANIM.Sit 看到坐姿）：
 * - rest { on: true／false }：坐下／站起。失敗 err＝down／busy／combat（和單機 RestFail 相同）；成功 data { on: 1／0 }
 * - 回血由伺服器結算（坐下 2 秒後每秒 3% 最大生命）；移動、出手、施放、被打（含格擋）、倒地、換地圖會站起來；自己的狀態在 snap.ps 第 10 項
 */
export interface CmdMsg {
  t: "cmd";
  id: string;
  k: string;
  p?: unknown;
}
export interface ResyncMsg {
  t: "resync";
}
/** 動作：攻擊／受擊／倒地（y＝當下朝向，毫弧度；只用於顯示） */
export interface ActMsg {
  t: "act";
  k: ActKind;
  y?: number;
}
/** 與洛恩對話中（h=1，對話期間每 3 秒重送）／結束（h=0）：伺服器決定洛恩是否停下、面向誰 */
export interface RoanMsg {
  t: "roan";
  h: 0 | 1;
}
export type ClientMsg = HelloMsg | InputMsg | PingMsg | CmdMsg | ResyncMsg | ActMsg | RoanMsg;

// ---------------- 伺服器 → 客戶端 ----------------
/** 玩家固定資料（只在加入或完整同步時送） */
export interface PlayerMeta {
  id: number;
  n: string;
  g: Gender;
  ap: AppearanceWire;
}
/** 玩家動態狀態：[id, x 公分, z 公分, yaw 毫弧度, 動畫, 速度 公分/秒, 連線中 1/0, 單次動作代碼, 單次動作序號] */
export type PlayerTuple = [number, number, number, number, number, number, number, number, number];

export interface WelcomeMsg {
  t: "welcome";
  v: number;
  pid: number;
  cid: string;
  token: string;
  map: MapId;
  room: string;
  resumed: boolean;
  /** Stage 8.8 P2R1：這條連線的世代（同一角色每接上一條新連線 +1）；同一頁面重連時放進 hello.rg */
  rg?: number;
  /** 伺服器儲存的角色外觀與性別（以此為準） */
  g: Gender;
  ap: AppearanceWire;
  name: string;
  /** 伺服器資料區（test／prod）；測試伺服器一律為 test */
  realm: string;
  /** Stage 8.5：1＝帳號角色（重連要帶帳號憑證＋cid）；0＝訪客角色 */
  acct?: 0 | 1;
  tick: number;
  st: number;
  /** 地圖世代 */
  e: number;
  /** 伺服器已處理到的輸入序號（重新連線時，客戶端重送序號大於此值的輸入） */
  ack: number;
  /** 自己目前的權威狀態 [x 公分, z 公分, yaw 毫弧度, 動畫] */
  me: [number, number, number, number];
  cfg: { step: number; tickHz: number; snapHz: number; speed: number; graceMs: number };
  /** Stage 8.7R2（選填）：還在冷卻中的技能 → 冷卻結束的伺服器時間（ms，與 cast.st 同一個時鐘）。新伺服器一律送（沒有就是 {}）；舊伺服器沒有這個欄位 */
  cds?: Record<string, number>;
  /** Stage 8.8（選填）：伺服器版本資訊；舊伺服器沒有 */
  build?: BuildInfo;
}
export interface SnapMsg {
  t: "snap";
  tick: number;
  /** 伺服器時間（毫秒） */
  st: number;
  /** 已處理到的輸入序號 */
  ack: number;
  /** 自己：[x 公分, z 公分, yaw 毫弧度, 動畫]；倒地中動畫為 Death */
  me: [number, number, number, number];
  /** 有變動的玩家（full=1 時為房間內全部玩家，自己除外） */
  p: PlayerTuple[];
  add?: PlayerMeta[];
  gone?: number[];
  full?: 1;
  /** 星芽村：洛恩巡邏狀態 [巡邏時間 毫秒（於 st）, 暫停中 1/0, 面向目標 x 公分, z 公分] */
  roan?: [number, number, number, number];
  /** Stage 8.2：怪物狀態（有變動的；full 時全部） */
  mon?: MonTuple[];
  /** 怪物固定資料（full 時）：[網路編號, instanceId, monsterId, 最大生命]；Stage 8.7 起可多三個：[…, 等級, 屬性, 階級 normal／elite／boss] */
  monMeta?: MonMeta[];
  /** 戰鬥／掉落事件（這個 tick 發生的） */
  ev?: CombatEvent[];
  /** 自己的戰鬥資料（有變動或 full 時）：[生命, 最大生命, 等級, 經驗, 下一級所需, 金幣, 倒地 1/0] */
  /** [hp, maxHp, level, exp, expNext, gold, down, mp?, maxMp?]（Stage 8.6 起附 MP） */
  /** Stage 9.4c 起再多一項：坐下中 1/0（舊前端不讀這一項） */
  ps?: [number, number, number, number, number, number, number] | [number, number, number, number, number, number, number, number, number] | [number, number, number, number, number, number, number, number, number, number];
}

export type MonMeta = [number, string, string, number] | [number, string, string, number, number, string, string];
/** 怪物狀態：[網路編號, x 公分, z 公分, yaw 毫弧度, 生命, 狀態代碼, 攻擊序號, 受擊序號, 目標玩家編號] */
export type MonTuple = [number, number, number, number, number, number, number, number, number];
/** 怪物狀態代碼（與 A 的怪物狀態機同名） */
export const MON_STATES = ["idle", "move", "attack", "hit", "death", "dead", "respawn"] as const;

/** 戰鬥事件（客戶端依事件播放動作、特效、傷害數字；不逐幀同步特效） */
/** Stage 8.5：每個戰鬥事件帶房間內遞增的序號 q（用戶端去重用；重新同步時重送的掉落物沒有 q） */
export type CombatEvent = CombatEventBody & { q?: number };
type CombatEventBody =
  | { k: "cast"; c: number; p: number; s: string; t: number; /** Stage 8.6：指定的玩家目標（輔助技能） */ tp?: number; /** Stage 8.6R（A §6.5）：作用中心（公分；星隕＝施放時目標位置，命中時以目標當下位置判定；旋風斬＝自己） */ cx?: number; cz?: number; x: number; z: number; y: number; st: number; r: number; dur: number; /** Stage 8.5 技能位移：伺服器驗證後的終點（公分）與位移時間（毫秒）；沒有位移時不送 */ ex?: number; ez?: number; md?: number; /** Stage 8.7（A 的技能列冷卻遮罩）：這次施放的冷卻長度（毫秒，從 st 起算；伺服器的值） */ cd?: number }
  /** mr（Stage 8.6R，ms=1 時才有）：1＝命中擲骰未中、2＝投射物放出後目標失效而消失、3＝近戰出手時目標已跑出距離（揮空） */
  | { k: "hit"; c: number; h: string; p: number; t: number; d: number; cr: 0 | 1; ms: 0 | 1; mr?: 1 | 2 | 3; /** Stage 8.7R3（選填，和 mr=3 一起送）：打不到的原因 1＝高度（不同樓層）、2＝視線被地形或牆擋住 */ bl?: 1 | 2; hp: number; kl: 0 | 1; /** Stage 8.7：屬性關係（1 克制、-1 被克制；無關不送） */ el?: 1 | -1 }
  | { k: "end"; c: number; p: number }
  /** Stage 8.6：施放被取消（目標在投射物放出／效果生效前失效、施放者離線或倒地）；why＝原因 */
  | { k: "cancel"; c: number; p: number; why: string }
  /** Stage 8.6：治療（施放者 p → 玩家 t，回復 n，治療後血量 hp） */
  /** ms=1：生效時目標失效而落空（mr：1 不在同一張地圖、2 離線、3 倒地、4 超出距離） */
  | { k: "heal"; c: number; p: number; t: number; n: number; hp: number; ms?: 1; mr?: 1 | 2 | 3 | 4 }
  /** Stage 8.6：增益（施放者 p → 玩家 t，增益 id，持續毫秒 dur） */
  | { k: "buff"; c: number; p: number; t: number; id: string; dur: number; ms?: 1; mr?: 1 | 2 | 3 | 4 }
  /** 怪物打到玩家。Stage 8.7：bc＝Boss 技能施放編號、hi＝第幾段命中（Boss 範圍技能才有）；el＝屬性關係（1 克制、-1 被克制；無關不送） */
  | { k: "mh"; m: number; p: number; d: number; b: 0 | 1; hp: number; bc?: number; hi?: number; el?: 1 | -1 }
  /**
   * Stage 8.7 Boss 範圍技能開始（攻擊「開始」時廣播一次；晚加入或重連的玩家在完整同步時會再收到一次，用 bc 去重）。
   * bc 施放編號、m 怪物、s 技能（M014_Slam／M014_CoreBlast）、st 開始的伺服器時間（毫秒）、x／z 怪物原點（公分）、y 朝向（毫弧度）、
   * r 播放倍率×1000、sh 形狀 1 圓／2 扇形、cx／cz 圓心或扇形頂點（公分）、rad 半徑（公分）、ang 扇形全角（度）、
   * tf／tu 危險範圍顯示時間（毫秒，從開始算）、hs 每段命中時間（毫秒）、dur 技能結束（毫秒）
   */
  | { k: "boss"; bc: number; m: number; s: string; st: number; x: number; z: number; y: number; r: number; sh: 1 | 2; cx: number; cz: number; rad: number; ang?: number; tf: number; tu: number; hs: number[]; dur: number }
  /** Boss 範圍技能的一段命中結算完成（i 第幾段、n 打到幾位玩家；每位玩家的傷害另外用 mh 送） */
  | { k: "bhit"; bc: number; m: number; i: number; n: number }
  /** Boss 範圍技能被取消（why：dead 死亡、interrupted 攻擊被中斷、reset 脫戰重置）；之後不會有命中 */
  | { k: "bcancel"; bc: number; m: number; why: "dead" | "interrupted" | "reset" }
  /** Boss 範圍技能正常結束 */
  | { k: "bend"; bc: number; m: number }
  /** l（Stage 8.7R）：這隻怪物的第幾條命——同一個 m＋l 只會有一次死亡 */
  | { k: "die"; m: number; by: number; l?: number }
  | { k: "loot"; u: string; i: string; n: number; x: number; z: number; o: number; ou: number; ex: number; /** Stage 9.4c：裝備掉落（i＝裝備 id、未鑑定） */ eq?: 1 }
  | { k: "lgone"; u: string; by: number }
  /** sm／sl（Stage 8.7R）：經驗來源（怪物、第幾條命）——同一位玩家同一個 sm＋sl 只會拿一次 */
  | { k: "exp"; p: number; n: number; lv: number; sm?: number; sl?: number }
  /** xl（Stage 9.2c）：這次倒地損失的經驗（死亡懲罰；0 或沒有＝沒有損失。舊前端忽略這個欄位） */
  | { k: "down"; p: number; xl?: number };
export interface MapChangeMsg {
  t: "map";
  map: MapId;
  room: string;
  /** 新的地圖世代 */
  e: number;
  /** 傳送前最後處理的輸入序號；之後的舊地圖輸入全部作廢 */
  ack: number;
  me: [number, number, number, number];
  /** Stage 8.7R2（選填）：換地圖後還在冷卻中的技能（同 welcome.cds） */
  cds?: Record<string, number>;
}
export interface PongMsg {
  t: "pong";
  c: number;
  s: number;
}
export interface CmdResultMsg {
  t: "res";
  id: string;
  ok: boolean;
  data?: unknown;
  err?: string;
  /** 1 = 這是重送請求，回傳的是第一次的結果，沒有重新執行 */
  dup?: 1;
}
export interface ErrorMsg {
  t: "err";
  code: "proto" | "bad_msg" | "rate" | "full" | "auth" | "replaced" | "server" | "auth_required" | "not_your_character" | "character_limit";
  msg: string;
}
/** 背包（只送給本人） */
export interface InvMsg {
  t: "inv";
  /** eq＝1：裝備（Stage 9.4c）；a＝鑑定詞條（沒有＝未鑑定）。一般道具沒有這兩個欄位 */
  items: { uid: string; defId: string; qty: number; location: "bag" | "storage"; version: number; eq?: 1; a?: { stat: string; value: number } }[];
  gold: number;
  equipment: Record<string, string>;
}
/** Stage 8.5 交易通知（測試介面，尚無正式交易畫面）：對方提出交易、交易完成、取消或過期 */
export interface TradeMsg {
  t: "trade";
  ev: "offer" | "done" | "cancel";
  tid: string;
  /** 提出交易的玩家 pid／名字 */
  from: number;
  name?: string;
  items?: { uid: string; defId: string; qty: number; version: number }[];
  gold?: number;
  reason?: string;
}

/**
 * Stage 9.6 第 4 段：任務狀態（只送給本人，而且只送給 hello.cf 帶 "quest" 的前端——舊前端不會收到）。
 * q＝目前的狀態（和單機存檔相同的形狀：active＝進行中任務各目標的進度、done＝領完獎勵的）；
 * ev＝這一次發生的事：acc＝新接的任務；prog＝目標進度（o＝第幾個目標、n／need、c＝1 表示任務變成可以領獎）。
 * 進線、重連時送一次（沒有 ev）；之後有變化才送。指令：quest（讀狀態）、qtalk { npc }、qclaim { q }。
 */
export interface QuestMsg {
  t: "quest";
  q: { active: Record<string, number[]>; done: string[] };
  ev?: ({ k: "acc"; q: string } | { k: "prog"; q: string; o: number; n: number; need: number; c?: 1 })[];
}

export type ServerMsg = WelcomeMsg | SnapMsg | MapChangeMsg | PongMsg | CmdResultMsg | ErrorMsg | InvMsg | TradeMsg | QuestMsg;

// ---------------- 量化 ----------------
export const toCm = (m: number): number => Math.round(m * 100);
export const fromCm = (cm: number): number => cm / 100;
export const toMrad = (r: number): number => Math.round(r * 1000);
export const fromMrad = (m: number): number => m / 1000;

/** 方向量化成 -127..127 的整數；長度超過 1 先正規化（斜向不加速） */
export function quantizeDir(x: number, z: number): [number, number] {
  const l = Math.hypot(x, z);
  const s = l > 1 ? 1 / l : 1;
  return [Math.round(x * s * 127), Math.round(z * s * 127)];
}
export function dequantizeDir(qx: number, qz: number): { x: number; z: number } {
  let x = qx / 127;
  let z = qz / 127;
  const l = Math.hypot(x, z);
  if (l > 1) {
    x /= l;
    z /= l;
  }
  return { x, z };
}
