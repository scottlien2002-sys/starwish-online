/**
 * Stage 8.2／8.3：星芽原野多人模式的客戶端戰鬥（伺服器權威）。
 *
 * 客戶端只做三件事：
 *   1. 送「攻擊哪一隻／施放哪個技能」的請求（伺服器驗證冷卻、距離、目標、武器）
 *   2. 把伺服器的怪物狀態套到 Claude A 的怪物框架（ai:false：不在本機跑 AI；位置、血量、攻擊、死亡、重生都照伺服器）
 *   3. 依伺服器事件播放動作與 Claude C 的特效、傷害數字（自己完整特效；其他玩家由 VfxBudget 依距離／品質簡化）
 * 傷害、暴擊、命中、經驗、金幣、掉落一律以伺服器結果為準，客戶端不計算。
 */
import { Color3, MeshBuilder, StandardMaterial, Vector3, type Mesh, type Scene } from "@babylonjs/core";
import type { MonsterController } from "../monsters/framework/index.ts";
import { ANIM, type CombatEvent } from "../../multiplayer/shared/protocol.ts";
import type { NetClient, RemoteMonster, ServerLoot } from "../../multiplayer/client/NetClient.ts";
import { VfxSystem, type Projectile } from "../combat-vfx/fx/VfxSystem.ts";
import { DamageNumbers } from "../combat-vfx/fx/DamageNumbers.ts";
import { WeaponTrail } from "../combat-vfx/fx/WeaponTrail.ts";
import { PALETTES } from "../combat-vfx/fx/palette.ts";
import { skillById, type FxKey, type SkillDef, type SkillEvent } from "../combat-vfx/core/skills.ts";
import { SkillTimeline, type ClipTiming } from "../combat-vfx/core/timeline.ts";
import { VFX_QUALITY, type VfxTier } from "../combat-vfx/core/quality.ts";
import { CombatAudio } from "../combat-vfx/fx/CombatAudio.ts";
import type { SfxKey } from "../combat-vfx/core/skills.ts";
import type { FieldCombatFx } from "../game/fieldCombatFx.ts";
import type { WeaponRig } from "../combat-vfx/weapons.ts";
import { CombatEventDedupe } from "./mpEventDedupe.ts";

export interface FieldHost {
  scene: Scene;
  hudRoot: HTMLElement;
  surface(x: number, z: number): number;
  monsters: MonsterController[];
  /** 本人畫面位置與朝向 */
  me(): { x: number; z: number; yaw: number };
  /** 其他玩家畫面位置（沒有模型時 null） */
  remotePose(pid: number): { x: number; z: number; yaw: number } | null;
  /** 播放本人動作（攻擊動作由本機先播，伺服器拒絕時不影響數值） */
  playAttack(targetInstanceId: string | null): void;
  playHurt(): void;
  toast(msg: string, ms: number): void;
  /** 本人的武器（殘影用；沒有時不畫殘影） */
  weapon(): WeaponRig | null;
  lite: boolean;
  /** Stage 8.4：Claude A 的原野戰鬥表現（命中、受傷紅框、重生光柱）。有的話共用它的特效與傷害數字系統 */
  fx?: FieldCombatFx | null;
  /** 其他玩家播技能動作（C 的技能片段）；false＝沒有片段 */
  remoteSkill?(pid: number, clip: string, t: number): boolean;
  remoteSkillEnd?(pid: number): void;
  /** 畫面右方向（音效左右聲道） */
  rightDir?(): { x: number; z: number };
  /**
   * Stage 8.7（A）：自己的施放由 A 用 C 的 CombatFx 播放（完整特效、拖尾、投射物外觀、n75 技能動作）。
   * 回傳 true＝A 已接手，這裡就不再畫自己的施放畫面（避免同一次施放畫兩次）；命中與數字仍由這裡依伺服器 hit 事件畫。
   */
  selfCast?(def: SkillDef, clip: ClipTiming, rate: number, c: number, targetNid: number): boolean;
  /** 自己的施放結束（end）或被伺服器中斷（cancel，cancelled＝true） */
  selfCastEnd?(c: number, cancelled: boolean): void;
  /** Stage 8.7R：伺服器決定的施放方向（cast.y，弧度）→ 本人轉向 */
  faceYaw?(yaw: number): void;
  /** Stage 8.7：Boss 施放被伺服器取消（bcancel） */
  bossCancel?(bc: number): void;
  /** Stage 9.4c：裝備掉落物的名稱（裝備 id → 名稱；不認得 → null） */
  equipName?(defId: string): string | null;
}

const ITEM_LABEL: Record<string, string> = { seed: "種子", egg: "孵化蛋", birdEgg: "鳥蛋", monsterMaterial: "怪物材料", shopFeed: "商店飼料", gold: "金幣" };
const MON_LABEL: Record<string, string> = {};

interface ActiveCast {
  c: number;
  pid: number;
  self: boolean;
  def: SkillDef | null;
  tl: SkillTimeline | null;
  yaw: number;
  targetNid: number;
  x: number;
  z: number;
  trail: WeaponTrail | null;
  trailEnd: number;
  age: number;
  dur: number;
  /** 自己的施放由 A 的 CombatFx 播放（selfCast） */
  viaHost: boolean;
  /** 伺服器已送 end，等畫面時間軸播完再收尾 */
  serverEnded?: boolean;
}

interface LootView {
  mesh: Mesh;
  born: number;
  requested: number;
  /** Stage 9.4c：裝備（撿到、背包滿了要提示） */
  eq: boolean;
  defId: string;
  /** 已經提示過「裝備背包已滿」（同一件只提示一次） */
  fullTold: boolean;
}

/**
 * Stage 8.6R：伺服器目標驗證錯誤代碼＝A 的 Target Lock v1（src/game/targetLock.ts 的 TARGET_ERROR_TEXT，文字相同）。
 * A 整合時可直接改成 import A 的 TARGET_ERROR_TEXT。
 */
const TARGET_ERROR_TEXT: Record<string, string> = {
  no_target: "請先選擇目標",
  invalid_target: "無效的技能目標",
  out_of_range: "目標距離過遠",
  target_dead: "目標已失效，無法施放",
};

export class MpFieldCombat {
  readonly client: NetClient;
  private readonly host: FieldHost;
  readonly vfx: VfxSystem;
  readonly dmg: DamageNumbers;
  private readonly byNid = new Map<number, MonsterController>();
  private readonly seen = new Map<number, { attackId: number; state: string }>();
  private readonly casts = new Map<number, ActiveCast>();
  private readonly projectiles: { p: Projectile; targetNid: number; origNid: number; life: number; sky: boolean; self: boolean }[] = [];
  private readonly lootViews = new Map<string, LootView>();
  private clips: Record<string, ClipTiming> = {};
  private time = 0;
  private nextLocalAttack = 0;
  private readonly mats = new Map<string, StandardMaterial>();
  readonly tier: VfxTier;
  readonly audio: CombatAudio | null;
  private readonly ownsFx: boolean;
  /** 統計（測試介面） */
  readonly stats = { attacksSent: 0, attacksOk: 0, attacksRejected: 0, skillsSent: 0, skillsOk: 0, hitsShown: 0, castsShown: 0, remoteCastsShown: 0, picksSent: 0, picksOk: 0, picksRejected: 0, monsterHitsTaken: 0, damageDealt: 0, lastReject: "", displacementsShown: 0, duplicateEventsIgnored: 0, castsCancelled: 0, ownNumbers: 0, duplicateDeathsIgnored: 0, duplicateExpIgnored: 0, cdFromServer: 0, cdMissing: 0, serverYawUsed: 0, expEvents: 0, expTotal: 0, equipLootSeen: 0, equipPicked: 0 };
  /** 死亡／經驗去重（m＋l、sm＋sl；只保留最近 256 筆） */
  private readonly onceKeys = new Set<string>();
  private onceKey(k: string): boolean {
    if (this.onceKeys.has(k)) return false;
    this.onceKeys.add(k);
    if (this.onceKeys.size > 256) this.onceKeys.delete(this.onceKeys.values().next().value!);
    return true;
  }
  /**
   * Stage 8.7 技能列冷卻遮罩：自己的 cast 事件帶的 cd（伺服器的冷卻長度，毫秒，從 st 起算）。
   * 值＝冷卻結束的伺服器時間（毫秒）。伺服器沒送 cd 時不記錄（不自己假造冷卻時間）
   */
  readonly cooldownUntil = new Map<string, { until: number; total: number }>();
  /** 剩餘冷卻（秒）與總長；沒有伺服器資料時回傳 null */
  cooldown(skill: string): { left: number; total: number } | null {
    const c = this.cooldownUntil.get(skill);
    // Stage 8.8：D 8.7R2 的 NetClient 合併了 welcome／map 的 cds、自己的 cast.cd、skill_cooldown 拒絕的 until
    // （重新整理、重連、換地圖後也有）。總長只有 cast 事件才有：沒有時用剩餘時間當總長（遮罩從滿格開始倒數），不假造長度
    const nc = this.client as { cooldownUntil?: Map<string, number> };
    const srvUntil = nc.cooldownUntil instanceof Map ? nc.cooldownUntil.get(skill) : undefined;
    const until = srvUntil ?? c?.until;
    if (until === undefined) return null;
    const now = this.client.serverNow();
    const left = Math.max(0, (until - now) / 1000);
    if (c && Math.abs(c.until - until) < 2) return { left, total: c.total / 1000 };
    const known = this.cdTotalSeen.get(skill);
    const total = known ?? Math.max(left, this.cdFirstLeft.get(skill) ?? 0);
    if (!known && !this.cdFirstLeft.has(skill) && left > 0) this.cdFirstLeft.set(skill, left);
    if (left <= 0) this.cdFirstLeft.delete(skill);
    return { left, total };
  }
  /** 看過的伺服器冷卻總長（秒，來自 cast.cd） */
  private readonly cdTotalSeen = new Map<string, number>();
  /** 沒有總長時第一次看到的剩餘秒數（遮罩用） */
  private readonly cdFirstLeft = new Map<string, number>();
  /** Stage 8.7：星隕外觀落點（x,z）與當時目標位置（tx,tz）；測試用來確認外觀落點＝伺服器判定位置 */
  /** 星隕外觀統計（d＝這裡的簡化畫面；a＝A 的 CombatFx） */
  /** Stage 8.7 診斷：最近的施放（自己／其他玩家、有沒有時間軸、誰畫、處理了幾個畫面事件） */
  readonly castDiag: { c: number; s: string; self: boolean; tl: boolean; viaHost: boolean; ev: number; proj: number; ended?: string }[] = [];
  readonly sky = { launchedD: 0, nullD: 0, launchedA: 0, nullA: 0, diedEarly: 0 };
  readonly skyLandings: { x: number; z: number; tx: number | null; tz: number | null; self: boolean; via: "a" | "d"; t: number }[] = [];
  private readonly dedupe = new CombatEventDedupe();
  private dedupeWelcome = 0;
  private readonly pendingCmd = new Map<string, "atk" | "sk" | "pick">();
  /** 撿取指令 → 掉落物 uid（裝備撿到／背包滿了的提示用） */
  private readonly pendingPick = new Map<string, string>();
  private readonly gender: "male" | "female";

  constructor(client: NetClient, host: FieldHost, gender: "male" | "female") {
    this.client = client;
    this.host = host;
    this.gender = gender;
    this.tier = host.fx?.tier ?? (host.lite ? "low" : "medium");
    // A 的戰鬥表現已建立特效與傷害數字系統 → 共用（不建立第二套 GlowLayer／物件池）
    this.ownsFx = !host.fx;
    this.vfx = host.fx?.vfx ?? new VfxSystem(host.scene, this.tier);
    this.dmg = host.fx?.numbers ?? new DamageNumbers(host.scene, host.hudRoot, VFX_QUALITY[this.tier].damageNumbers);
    // 戰鬥音效（Claude C Stage 3）：第一次觸控後才能播放（瀏覽器規定）；&sfx=0 關閉
    // Stage 8.7：有 A 的 CombatFx 時共用它的音效（不建立第二套 CombatAudio）
    this.audio = new URLSearchParams(location.search).get("sfx") === "0" ? null : (host.fx?.audio ?? new CombatAudio());
    if (this.audio && !host.fx) {
      this.audio.setEnvironment("bright");
      const unlock = (): void => this.audio?.unlock();
      window.addEventListener("pointerdown", unlock, { passive: true });
      window.addEventListener("touchstart", unlock, { passive: true });
      window.addEventListener("keydown", unlock);
    }
    for (const m of host.monsters) MON_LABEL[m.instance.definition.monsterId] = m.instance.definition.name;
    client.opts.onCombat = (e) => this.onEvent(e);
    void fetch(`${import.meta.env.BASE_URL}combat-vfx/novice_combat_${gender}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ clips: Record<string, ClipTiming> }>) : { clips: {} }))
      .then((j) => (this.clips = j.clips ?? {}))
      .catch(() => undefined);
  }

  /** 怪物對應：伺服器 instanceId（star_dew_bobo#1…）＝本機 instanceId（同樣的出生順序） */
  private mapMonsters(list: RemoteMonster[]): void {
    if (this.byNid.size === list.length && list.every((m) => this.byNid.has(m.nid))) return;
    this.byNid.clear();
    for (const r of list) {
      const mc = this.host.monsters.find((m) => m.instance.instanceId === r.instanceId);
      if (mc) this.byNid.set(r.nid, mc);
    }
  }

  monsterOf(nid: number): MonsterController | undefined {
    return this.byNid.get(nid);
  }

  // ---------------- Stage 8.6R：接 A 的 Target Lock（src/game/targetLock.ts） ----------------
  /**
   * A 的 LockedTarget → 伺服器請求。多人模式的 id 對應（A 規格 §1「由 D 對應」）：
   *  - enemy：用戶端怪物的 instanceId（A 點選得到的）或怪物 nid 字串 → 送 t＝nid
   *  - ally：玩家 pid 字串 → 送 tp＝pid
   *  - self：送 tp＝自己的 pid
   * 回傳 null＝這個鎖定在多人畫面上已不存在（請當作 target_dead 處理）。
   */
  refOf(locked: { kind: "enemy" | "ally" | "self"; id: string } | null): { t?: number; tp?: number } | null {
    if (!locked) return {};
    if (locked.kind === "self") return { tp: this.client.pid };
    if (locked.kind === "ally") {
      const pid = Number(locked.id);
      return Number.isInteger(pid) && pid > 0 ? { tp: pid } : null;
    }
    const n = /^\d+$/.test(locked.id) ? Number(locked.id) : this.nidOf(locked.id);
    return n > 0 && this.byNid.has(n) ? { t: n } : null;
  }

  /** A 的 TargetResolver.state() 多人版：怪物用伺服器快照（血量、存活）、玩家用遠端快照（倒地＝不存活） */
  targetState(locked: { kind: "enemy" | "ally" | "self"; id: string }): { x: number; z: number; r: number; alive: boolean; present: boolean } | null {
    if (locked.kind === "self") {
      const me = this.host.me();
      return { x: me.x, z: me.z, r: 0.35, alive: !this.client.self?.down, present: true };
    }
    if (locked.kind === "ally") {
      const rp = this.client.remotes().find((x) => x.id === Number(locked.id));
      if (!rp) return null;
      return { x: rp.x, z: rp.z, r: 0.35, alive: rp.anim !== ANIM.Death, present: true };
    }
    const ref = this.refOf(locked);
    const mc = ref?.t ? this.byNid.get(ref.t) : undefined;
    if (!mc) return null;
    const q = mc.instance.currentPosition;
    return { x: q.x, z: q.z, r: mc.instance.definition.bodyRadius ?? 0.5, alive: mc.instance.isAlive, present: true };
  }

  /** A 驗證通過後呼叫：技能（含輔助）用鎖定目標施放；self_area／self 技能 locked 可為 null。回傳指令編號，結果看 onCommandResult */
  castLocked(skillId: string, locked: { kind: "enemy" | "ally" | "self"; id: string } | null): string | null {
    if (this.client.state !== "online" || this.client.self?.down) return null;
    const ref = this.refOf(locked);
    if (!ref) {
      this.host.toast(TARGET_ERROR_TEXT.target_dead!, 1000);
      return null;
    }
    const me = this.host.me();
    const id = this.client.command("sk", { s: skillId, ...ref, y: Math.round(Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw)) * 1000) });
    this.pendingCmd.set(id, "sk");
    this.stats.skillsSent++;
    return id;
  }

  /** A 驗證通過後呼叫：普通攻擊（enemy_single） */
  attackLocked(locked: { kind: "enemy" | "ally" | "self"; id: string }): string | null {
    if (this.time < this.nextLocalAttack || this.client.state !== "online" || this.client.self?.down) return null;
    const ref = this.refOf(locked);
    if (!ref?.t) {
      this.host.toast(TARGET_ERROR_TEXT[locked.kind === "enemy" ? "target_dead" : "invalid_target"]!, 1000);
      return null;
    }
    const id = this.client.command("atk", { t: ref.t });
    this.pendingCmd.set(id, "atk");
    this.stats.attacksSent++;
    this.nextLocalAttack = this.time + 0.3;
    return id;
  }

  nidOf(instanceId: string): number {
    for (const [nid, m] of this.byNid) if (m.instance.instanceId === instanceId) return nid;
    return 0;
  }

  // ---------------- 每幀 ----------------
  update(dt: number, now: number): void {
    this.time += dt;
    const list = this.client.monsters();
    this.mapMonsters(list);
    for (const r of list) {
      const mc = this.byNid.get(r.nid);
      if (!mc) continue;
      this.applyServerMonster(mc, r, now);
      const p = mc.instance.currentPosition;
      p.y = this.host.surface(p.x, p.z);
      mc.update(dt, now, null);
      p.y = this.host.surface(p.x, p.z);
    }
    this.updateCasts(dt);
    this.updateProjectiles(dt);
    this.updateLoot(dt);
    if (this.ownsFx) {
      this.vfx.update(dt);
      this.dmg.update(dt);
    }
  }

  /** 音效：自己全音量；其他玩家 0.3、依畫面左右 pan、28 m 以外不播（C 的多人規則） */
  private sfx(key: SfxKey, self: boolean, x: number, z: number, gain = 1): void {
    const a = this.audio;
    if (!a) return;
    if (self) return a.play(key, gain);
    const me = this.host.me();
    const dx = x - me.x;
    const dz = z - me.z;
    if (Math.hypot(dx, dz) > 28) return;
    const r = this.host.rightDir?.() ?? { x: 1, z: 0 };
    a.play(key, 0.3 * gain, Math.max(-0.8, Math.min(0.8, (dx * r.x + dz * r.z) / 8)));
  }

  private applyServerMonster(mc: MonsterController, r: RemoteMonster, now: number): void {
    const inst = mc.instance;
    const prev = this.seen.get(r.nid) ?? { attackId: r.attackId, state: r.state };
    const serverAlive = r.state !== "death" && r.state !== "dead" && r.state !== "respawn";
    // 位置、朝向：伺服器插值結果
    inst.currentPosition.x = r.x;
    inst.currentPosition.z = r.z;
    inst.yaw = r.yaw;
    if (!serverAlive && inst.isAlive) {
      inst.currentHp = 0;
      inst.sm.request("death");
    } else if (serverAlive && !inst.isAlive) {
      // 伺服器已重生：本機死亡動作播完就重生；還在播就直接回待機（以伺服器為準）
      if (!inst.respawn().accepted) inst.sm.resetToIdle();
      this.host.fx?.respawn(r.x, this.host.surface(r.x, r.z), r.z, Math.max(0.8, (inst.definition.bodyRadius ?? 0.5) * 1.6));
    }
    if (r.maxHp > 0) inst.serverMaxHp = r.maxHp; // Stage 9.2a：生命上限以伺服器為準（前端與伺服器平衡值不同時血條仍然正確）
    inst.currentHp = r.hp;
    if (serverAlive) {
      if (r.attackId !== prev.attackId && r.state === "attack") inst.sm.request("attack");
      else if (r.state === "move" || r.state === "idle") inst.setLocomotion(r.state === "move");
    }
    mc.speedOverride = r.state === "move" ? Math.max(1, inst.definition.moveSpeed * 0.8) : 0;
    this.seen.set(r.nid, { attackId: r.attackId, state: r.state });
    void now;
  }

  // ---------------- 輸入 ----------------
  /**
   * 普通攻擊（舊介面）：Stage 8.7 起只打 setTarget 指定的怪物；沒有指定就提示「請先選擇目標」。
   * 不再自動選最近的怪物（A 的 Target Lock 規則）。遊戲畫面改用 attackLocked。
   */
  attack(_range = 2.5): boolean {
    if (this.selected?.kind !== "monster") {
      this.host.toast(TARGET_ERROR_TEXT.no_target!, 1000);
      return false;
    }
    const mc = this.byNid.get(this.selected.nid);
    const id = this.attackLocked({ kind: "enemy", id: String(this.selected.nid) });
    if (id) this.host.playAttack(mc?.instance.instanceId ?? null);
    return id !== null;
  }

  /** 展示技能（非正式職業技能）：短劍 → 三段連擊；法杖 → 魔法彈 */
  /**
   * Stage 8.6 指定目標：由 Claude A 的目標選取介面設定（怪物 nid 或玩家 pid）。
   * 設定後技能一律送這個目標；目標失效不會自動改選別的（伺服器也會拒絕／取消）。
   * 尚未設定時暫時沿用 8.4 的「距離內最近的怪物」，等 A 的選取介面接上後移除。
   */
  selected: { kind: "monster"; nid: number } | { kind: "player"; pid: number } | null = null;
  setTarget(t: { kind: "monster"; nid: number } | { kind: "player"; pid: number } | null): void {
    this.selected = t;
  }

  /** Stage 8.6：用指定目標施放任何技能（攻擊／輔助）；回傳指令編號，結果看伺服器回應 */
  castAt(skillId: string, target: { kind: "monster"; nid: number } | { kind: "player"; pid: number }): string | null {
    if (this.client.state !== "online" || this.client.self?.down) return null;
    const me = this.host.me();
    const id = this.client.command("sk", { s: skillId, ...(target.kind === "monster" ? { t: target.nid } : { tp: target.pid }), y: Math.round(Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw)) * 1000) });
    this.pendingCmd.set(id, "sk");
    this.stats.skillsSent++;
    return id;
  }

  skill(weapon: "sword" | "staff"): boolean {
    if (this.client.state !== "online" || this.client.self?.down) return false;
    // Stage 8.5：網址 &mpskill=leap_slam／charge_burst／whirlwind 可換成其他展示技能（測試用；正式六職業技能未定案）
    const pick = typeof location !== "undefined" ? new URLSearchParams(location.search).get("mpskill") : null;
    const chosen = pick ? skillById(pick) : undefined;
    const def = chosen && chosen.weapon === weapon ? chosen : skillById(weapon === "staff" ? "staff_cast" : "triple_slash");
    if (!def) return false;
    if (this.selected?.kind === "monster") {
      const sel = this.byNid.get(this.selected.nid);
      if (!sel || !sel.instance.isAlive) {
        this.host.toast("目標已失效，請重新選取", 1000);
        return false;
      }
      return this.castAt(def.id, this.selected) !== null;
    }
    // Stage 8.7：已移除 8.4／8.6 的暫用退路「沒有選取目標時打最近的怪」（A 的 Target Lock：一定要先選目標）
    if (def.id === "whirlwind") return this.castLocked(def.id, null) !== null;
    this.host.toast(TARGET_ERROR_TEXT.no_target!, 1000);
    return false;
  }

  /** 指令結果（MpWorld 轉來） */
  onCommandResult(id: string, ok: boolean, err?: string): void {
    const k = this.pendingCmd.get(id);
    if (!k) return;
    this.pendingCmd.delete(id);
    if (k === "atk") {
      ok ? this.stats.attacksOk++ : this.stats.attacksRejected++;
      if (!ok && err && TARGET_ERROR_TEXT[err]) this.host.toast(TARGET_ERROR_TEXT[err]!, 900);
    }
    else if (k === "sk") {
      if (ok) this.stats.skillsOk++;
      else this.host.toast(TARGET_ERROR_TEXT[err ?? ""] ?? (err === "skill_cooldown" ? "技能冷卻中" : err === "no_mp" ? "魔力不足" : err === "wrong_weapon" ? "目前的武器不能使用這個技能" : `技能無法使用（${err}）`), 900);
    } else if (k === "pick") {
      ok ? this.stats.picksOk++ : this.stats.picksRejected++;
      // Stage 9.4c：裝備——撿到時提示名稱；裝備背包滿了留在地上（同一件只提示一次，之後 6 秒再試一次）
      const uid = this.pendingPick.get(id);
      this.pendingPick.delete(id);
      const v = uid ? this.lootViews.get(uid) : undefined;
      if (v?.eq && ok) {
        this.stats.equipPicked++;
        this.host.toast(`撿到 ${this.lootLabel(v.defId)}（未鑑定）`, 1400);
      } else if (v?.eq && err === "bag_full") {
        v.requested = this.time + 4;
        if (!v.fullTold) {
          v.fullTold = true;
          this.host.toast("裝備背包已滿，撿不起來", 1400);
        }
      }
    }
    if (!ok && err) this.stats.lastReject = `${k}:${err}`;
  }

  // ---------------- 伺服器事件 ----------------
  private onEvent(e: CombatEvent): void {
    // Stage 8.5：同一個戰鬥事件只畫一次（重複的事件忽略；扣血一律以伺服器為準）。重連後重設（伺服器可能已重啟）
    if (this.client.welcomeCount !== this.dedupeWelcome) {
      this.dedupeWelcome = this.client.welcomeCount;
      this.dedupe.reset();
    }
    if (!this.dedupe.accept(e)) {
      this.stats.duplicateEventsIgnored++;
      return;
    }
    const me = this.client.pid;
    switch (e.k) {
      case "cast": {
        const def = e.s === "attack" ? null : skillById(e.s) ?? null;
        const clip = def ? this.clips[def.clip] : undefined;
        const self = e.p === me;
        const tl = def && clip ? new SkillTimeline(def, clip, e.r / 1000) : null;
        if (self) {
          if (typeof e.cd === "number" && e.cd > 0) {
            this.cooldownUntil.set(e.s, { until: e.st + e.cd, total: e.cd });
            this.cdTotalSeen.set(e.s, e.cd / 1000);
            this.cdFirstLeft.delete(e.s);
            this.stats.cdFromServer++;
          } else if (e.s !== "attack") this.stats.cdMissing++;
          // Stage 8.7R：方向由伺服器決定（cast.y）→ 自己的角色也轉向伺服器的方向，所有人看到的一致
          this.host.faceYaw?.(e.y / 1000);
          this.stats.serverYawUsed++;
        }
        // Stage 8.7：自己的施放交給 A（C 的 CombatFx＋n75 技能動作）；A 接手時這裡只保留施放資料（命中時找特效用）
        const viaHost = !!(self && def && clip && this.host.selfCast?.(def, clip, e.r / 1000, e.c, e.t));
        let trail: WeaponTrail | null = null;
        const w = self && !viaHost ? this.host.weapon() : null;
        if (self && w && def?.weapon === "sword") trail = new WeaponTrail(this.host.scene, w.base, w.tip, VFX_QUALITY[this.tier].trailSegments, VFX_QUALITY[this.tier].trailLife, null);
        this.castDiag.push({ c: e.c, s: e.s, self, tl: !!tl, viaHost, ev: 0, proj: 0 });
        if (this.castDiag.length > 30) this.castDiag.shift();
        this.casts.set(e.c, { c: e.c, pid: e.p, self, def, tl: viaHost ? null : tl, yaw: e.y / 1000, targetNid: e.t, x: e.x / 100, z: e.z / 100, trail, trailEnd: -1, age: 0, dur: e.dur / 1000, viaHost });
        // Stage 8.5 技能位移：伺服器已驗證終點（ex/ez）；自己在位移期間不送移動輸入，位置由快照平滑追上
        if (self && e.md) this.client.holdInput(e.md + 60);
        if (e.md) this.stats.displacementsShown++;
        if (self) this.stats.castsShown++;
        else this.stats.remoteCastsShown++;
        if (!def) this.sfx("swish", self, e.x / 100, e.z / 100, 0.8);
        return;
      }
      case "end": {
        const c = this.casts.get(e.c);
        const dg = this.castDiag.find((x) => x.c === e.c);
        if (dg) dg.ended = `end@${c ? c.age.toFixed(2) : "-"}`;
        if (c?.viaHost) this.host.selfCastEnd?.(e.c, false);
        // Stage 8.7：伺服器的 end 可能比畫面時間軸早到（網路延遲、手機畫面掉格時遊戲時間變慢）。
        // 以前收到 end 就刪掉這次施放 → 還沒播到的投射物（星隕、魔法彈）外觀整個不見。
        // 現在時間軸還沒播完就先標記，等時間軸播完（最多 dur＋3 秒）再收尾；命中、傷害仍只看伺服器的 hit 事件
        if (c && c.tl && !c.tl.done) {
          c.serverEnded = true;
          return;
        }
        if (c) this.finishCast(c);
        return;
      }
      case "hit": {
        const mc = this.byNid.get(e.t);
        if (!mc) return;
        const q = mc.instance.currentPosition;
        const at = new Vector3(q.x, this.host.surface(q.x, q.z) + Math.min(1.4, (mc.instance.definition.height ?? 1) * 0.45), q.z);
        const self = e.p === me;
        const cast = this.casts.get(e.c);
        const owner = self ? "self" : "other";
        const dist = this.distToMe(q.x, q.z);
        if (e.ms) {
          // mr：1＝命中擲骰未中（顯示 MISS）；2＝目標失效、投射物落空；3＝近戰揮空（A §7：落空不顯示數字）
          if (self && (e.mr ?? 1) === 1) {
            if (this.host.fx) this.host.fx.text("miss", at, "MISS");
            else this.dmg.show(at.add(new Vector3(0, 0.35, 0)), "MISS", "miss");
          }
          return;
        }
        const spec = cast?.def ? findHit(cast.def, e.h) : null;
        const keys: FxKey[] = spec?.fx ?? ["hitFlash", "hitSpark"];
        const sfx: SfxKey = e.cr ? "crit" : spec?.sfx ?? (mc.instance.definition.level >= 9 ? "hitHeavy" : "hit");
        if (self && this.host.fx) {
          // Stage 8.7：自己的命中走 A 的 CombatFx（與單人同一套：命中特效、音效、震動、傷害數字＝伺服器的值；HUD 設定照樣生效）
          this.host.fx.hit(at, keys, { damage: e.d, crit: e.cr === 1, palette: cast?.def?.palette ?? "steel", sfx, shake: spec?.shake });
          this.stats.ownNumbers++;
        } else {
          this.vfx.hitFx(at, keys, self && e.cr === 1, { owner, palette: cast?.def?.palette ?? "steel", distance: dist });
          this.sfx(sfx, self, q.x, q.z);
          // 傷害數字只顯示自己造成的（Stage 8.6；其他玩家造成的只畫命中特效）
          if (self) {
            this.dmg.show(at.add(new Vector3(0, 0.35, 0)), e.d, e.cr ? "crit" : "normal");
            this.stats.ownNumbers++;
          }
        }
        this.stats.hitsShown++;
        if (self) this.stats.damageDealt += e.d;
        // 受擊回饋（0 傷害：只播受擊閃光，血量用伺服器的值）
        if (e.d > 0 && mc.instance.isAlive && !e.kl) {
          const hp = mc.instance.currentHp;
          mc.instance.receiveDamage(0, this.time, "normal");
          mc.instance.currentHp = hp;
        }
        return;
      }
      case "mh": {
        if (e.p !== me) return;
        this.stats.monsterHitsTaken++;
        const p = this.host.me();
        if (this.host.fx && !e.b) this.host.fx.playerHurt(p.x, this.host.surface(p.x, p.z), p.z, e.d);
        else if (this.host.fx) this.host.fx.text("block", new Vector3(p.x, this.host.surface(p.x, p.z) + 1.55, p.z), "格擋");
        else this.dmg.show(new Vector3(p.x, this.host.surface(p.x, p.z) + 1.9, p.z), e.b ? "格擋" : e.d, "player");
        if (e.d > 0 && e.hp > 0) this.host.playHurt();
        const mc = this.byNid.get(e.m);
        this.host.toast(e.hp === 0 ? "你倒下了…（伺服器判定）" : `受到${mc?.instance.definition.name ?? "怪物"}攻擊 -${e.d}`, 900);
        return;
      }
      case "die": {
        // Stage 8.7R：同一隻怪的同一條命（m＋l）只處理一次死亡（重連補送、q 重設後也不重播）
        if (e.l !== undefined && !this.onceKey(`d${e.m}:${e.l}`)) {
          this.stats.duplicateDeathsIgnored++;
          return;
        }
        const mc = this.byNid.get(e.m);
        if (mc && e.by === me) this.host.toast(`擊敗${mc.instance.definition.name}！`, 1200);
        // Stage 8.7：怪物死亡特效（C 的塵環＋星光碎片；與單人相同）。伺服器 die 事件只會到一次（去重）
        if (mc && this.host.fx) {
          const q = mc.instance.currentPosition;
          this.host.fx.death(q.x, q.z, Math.max(0.8, Math.min(1.8, (mc.instance.definition.height ?? 1) / 0.9)));
        }
        return;
      }
      case "exp":
        if (e.sm !== undefined && e.sl !== undefined && e.p === me && !this.onceKey(`x${e.sm}:${e.sl}`)) {
          this.stats.duplicateExpIgnored++;
          return;
        }
        // 診斷用（E2E）：自己收到幾次經驗事件、合計多少（之後被打倒扣經驗也看得出「有沒有拿到過」）
        if (e.p === me) {
          this.stats.expEvents++;
          this.stats.expTotal += e.n;
        }
        if (e.p === me) this.host.toast(`經驗 +${e.n}${this.client.self && e.lv > this.client.self.level ? `・升級！Lv.${e.lv}` : ""}`, 1300);
        return;
      case "loot":
        this.spawnLoot({ uid: e.u, defId: e.i, qty: e.n, x: e.x / 100, z: e.z / 100, ownerPid: e.o, ownerUntil: e.ou, expiresAt: e.ex, ...(e.eq === 1 ? { eq: true } : {}) });
        return;
      case "lgone": {
        const v = this.lootViews.get(e.u);
        if (v) {
          v.mesh.dispose();
          this.lootViews.delete(e.u);
        }
        return;
      }
      case "down":
        // Stage 9.2c：死亡懲罰由伺服器結算，這裡只顯示
        if (e.p === this.client.pid && (e.xl ?? 0) > 0) this.host.toast(`倒地：損失 ${e.xl} 經驗（Lv.5 以上，升級所需的 5%；不會降級）`, 2600);
        return;
      case "bcancel":
        // Stage 8.7：Boss 施放取消 → C 的 BossCastSync 0.18 秒淡出（A 的整合程式處理）
        this.host.bossCancel?.(e.bc);
        return;
      case "cancel": {
        // Stage 8.6：伺服器取消施放（目標在放出前失效等）→ 停止這次施放的畫面，不播命中
        const c = this.casts.get(e.c);
        if (c && !c.self) this.host.remoteSkillEnd?.(c.pid);
        // 自己的施放：A 停止 C 的特效（SkillFxHandle.cancel）與技能動作
        if (e.p === me) this.host.selfCastEnd?.(e.c, true);
        c?.trail?.dispose();
        this.casts.delete(e.c);
        this.stats.castsCancelled++;
        if (e.p === me) this.host.toast("施放中斷", 900);
        return;
      }
      case "heal": {
        // 治療數字：只有施放者與被治療者看得到
        if (e.p !== me && e.t !== me) return;
        if (e.ms) return; // 生效時目標失效：效果落空（不顯示 +0）
        const pos = e.t === me ? this.host.me() : this.host.remotePose(e.t);
        if (pos && this.host.fx) this.host.fx.text("heal", new Vector3(pos.x, this.host.surface(pos.x, pos.z) + 1.55, pos.z), e.n);
        else if (pos) this.dmg.show(new Vector3(pos.x, this.host.surface(pos.x, pos.z) + 1.9, pos.z), `+${e.n}`, "heal");
        return;
      }
      case "buff":
        if (e.t === me && !e.ms) this.host.toast("獲得守護（測試）", 900);
        return;
    }
  }

  private distToMe(x: number, z: number): number {
    const me = this.host.me();
    return Math.hypot(x - me.x, z - me.z);
  }

  private casterPos(c: ActiveCast): { x: number; z: number; yaw: number } {
    if (c.self) return this.host.me();
    return this.host.remotePose(c.pid) ?? { x: c.x, z: c.z, yaw: c.yaw };
  }

  private finishCast(c: ActiveCast): void {
    if (!c.self) this.host.remoteSkillEnd?.(c.pid);
    c.trail?.dispose();
    this.casts.delete(c.c);
  }

  private updateCasts(dt: number): void {
    for (const c of [...this.casts.values()]) {
      c.age += dt;
      if (c.age > c.dur + 3 || (c.serverEnded && (!c.tl || c.tl.done))) {
        this.finishCast(c);
        continue;
      }
      c.trail?.update(dt);
      if (c.trailEnd >= 0 && c.tl && c.tl.t >= c.trailEnd) {
        c.trail?.stop();
        c.trailEnd = -1;
      }
      if (!c.tl || c.tl.done) continue;
      for (const f of c.tl.advance(dt)) {
        const dg = this.castDiag.find((x) => x.c === c.c);
        if (dg) {
          dg.ev++;
          if (f.event.kind === "projectile") dg.proj++;
        }
        this.runVisual(c, f.event, f.end);
      }
      // 其他玩家：播 C 的技能動作，時間＝技能時間軸（與伺服器命中時間同一個時鐘）
      if (!c.self && c.def) this.host.remoteSkill?.(c.pid, c.def.clip, c.tl.t);
    }
  }

  /** 技能畫面事件（特效、投射物、殘影）。傷害、命中由伺服器的 hit 事件決定，這裡不結算 */
  private runVisual(c: ActiveCast, ev: SkillEvent, end?: number): void {
    const def = c.def!;
    const pos = this.casterPos(c);
    const dist = this.distToMe(pos.x, pos.z);
    const owner = c.self ? "self" : "other";
    const fwd = new Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
    const gy = this.host.surface(pos.x, pos.z);
    const base = new Vector3(pos.x, gy, pos.z);
    const tgt = this.byNid.get(c.targetNid);
    const tpos = tgt ? new Vector3(tgt.instance.currentPosition.x, this.host.surface(tgt.instance.currentPosition.x, tgt.instance.currentPosition.z) + 0.6, tgt.instance.currentPosition.z) : null;
    switch (ev.kind) {
      case "trail":
        if (c.trail) {
          c.trail.setColor(PALETTES[ev.palette ?? def.palette].main);
          c.trail.start();
          c.trailEnd = end ?? (c.tl?.t ?? 0) + 0.2;
        }
        return;
      case "fx": {
        const at = ev.anchor === "target" ? tpos ?? base.add(fwd.scale(4)) : ev.anchor === "front" ? base.add(fwd.scale(ev.forward ?? 0.6)).addInPlaceFromFloats(0, 0.55, 0) : ev.anchor === "weapon" ? base.add(new Vector3(0, 1.0, 0)).addInPlace(fwd.scale(0.3)) : base.clone();
        this.vfx.spawn(ev.fx, at, { owner, palette: ev.palette ?? def.palette, yaw: c.yaw, scale: ev.scale, duration: ev.duration, distance: dist });
        return;
      }
      case "sfx":
        this.sfx(ev.sfx, c.self, pos.x, pos.z);
        return;
      case "projectile": {
        let from: Vector3;
        let dir: Vector3;
        if (ev.from === "sky") {
          const dest = tpos ?? base.add(fwd.scale(6));
          from = dest.add(new Vector3(-2.2, 9, -1.5));
          dir = dest.subtract(from);
        } else {
          from = base.add(fwd.scale(0.6)).addInPlaceFromFloats(0, ev.from === "weapon" ? 1.0 : 0.55, 0);
          dir = ev.fx === "swordWave" || !tpos ? fwd.clone() : tpos.subtract(from);
        }
        const p = this.vfx.launch(ev.fx, from, dir, ev.speed, { owner, palette: ev.palette ?? def.palette, distance: dist });
        if (ev.from === "sky") p ? this.sky.launchedD++ : this.sky.nullD++;
        // 星隕（從天而降）也追同一個目標：伺服器以命中當下的目標位置判定（D 8.6R §4），外觀落點要一致
        if (p) this.projectiles.push({ p, targetNid: ev.homing || ev.from === "sky" ? c.targetNid : 0, origNid: c.targetNid, life: ev.maxRange / ev.speed + (ev.from === "sky" ? 0.8 : 0.3), sky: ev.from === "sky", self: c.self });
        return;
      }
      default:
        return;
    }
  }

  /** 星隕落地紀錄（A 的 CombatFx 外觀也呼叫這裡） */
  recordLanding(x: number, z: number, nid: number, self: boolean, via: "a" | "d"): void {
    const t = nid ? this.byNid.get(nid)?.instance.currentPosition : undefined;
    this.skyLandings.push({ x: +x.toFixed(2), z: +z.toFixed(2), tx: t ? +t.x.toFixed(2) : null, tz: t ? +t.z.toFixed(2) : null, self, via, t: +this.time.toFixed(2) });
    if (this.skyLandings.length > 40) this.skyLandings.shift();
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const P = this.projectiles[i]!;
      P.life -= dt;
      if (!P.p.alive) {
        if (P.sky) {
          this.sky.diedEarly++;
          this.recordLanding(P.p.pos.x, P.p.pos.z, P.origNid, P.self, "d");
        }
        this.projectiles.splice(i, 1);
        continue;
      }
      const t = P.targetNid ? this.byNid.get(P.targetNid) : undefined;
      // 目標死亡：不再追（魔法彈落空、星隕落在最後位置）；之後重生的怪物不算原本的目標
      if (P.targetNid && (!t || !t.instance.isAlive)) P.targetNid = 0;
      if (t && P.targetNid) {
        const q = t.instance.currentPosition;
        const dest = new Vector3(q.x, this.host.surface(q.x, q.z) + (P.sky ? 0 : 0.6), q.z);
        // 星隕：每格直接對準目標目前的位置（k＝1），落地時才不會落後移動中的目標（CI 實測 0.35 會差到 1.9 m）
        P.p.steer(dest, P.sky ? 1 : 0.2);
        if (!P.sky && Vector3.Distance(P.p.pos, dest) < 0.45) P.life = 0;
      }
      if (P.sky && P.p.pos.y <= this.host.surface(P.p.pos.x, P.p.pos.z) + 0.15) P.life = 0;
      if (P.life <= 0) {
        if (P.sky) this.recordLanding(P.p.pos.x, P.p.pos.z, P.origNid, P.self, "d");
        P.p.dispose(true);
        this.projectiles.splice(i, 1);
      }
    }
  }

  // ---------------- 掉落物（伺服器的實體；靠近自動撿取，伺服器判定是否成功） ----------------
  private mat(defId: string): StandardMaterial {
    let m = this.mats.get(defId);
    if (!m) {
      m = new StandardMaterial(`mpLoot_${defId}`, this.host.scene);
      // Stage 9.4c：裝備共用一個材質（key＝"equip"；和單機地上的裝備一樣是淡藍色的方塊）
      const c = defId === "equip" ? new Color3(0.72, 0.82, 1) : defId === "gold" ? new Color3(1, 0.82, 0.25) : defId === "egg" || defId === "birdEgg" ? new Color3(1, 0.93, 0.78) : defId === "monsterMaterial" ? new Color3(0.62, 0.48, 0.95) : new Color3(0.55, 0.85, 0.45);
      m.diffuseColor = c;
      m.emissiveColor = c.scale(0.45);
      this.mats.set(defId, m);
    }
    return m;
  }

  private spawnLoot(l: ServerLoot): void {
    if (this.lootViews.has(l.uid)) return;
    const mesh =
      l.eq
        ? MeshBuilder.CreateBox(`mpLoot_${l.uid}`, { size: 0.2 }, this.host.scene)
        : l.defId === "gold"
        ? MeshBuilder.CreateCylinder(`mpLoot_${l.uid}`, { diameter: 0.2, height: 0.035, tessellation: 18 }, this.host.scene)
        : l.defId === "monsterMaterial"
          ? MeshBuilder.CreatePolyhedron(`mpLoot_${l.uid}`, { type: 1, size: 0.09 }, this.host.scene)
          : MeshBuilder.CreateSphere(`mpLoot_${l.uid}`, { diameter: 0.18, segments: 10 }, this.host.scene);
    if (l.defId === "gold") mesh.rotation.x = Math.PI / 2;
    mesh.material = this.mat(l.eq ? "equip" : l.defId);
    mesh.isPickable = false;
    mesh.position.set(l.x, this.host.surface(l.x, l.z) + 0.25, l.z);
    if (l.eq) this.stats.equipLootSeen++;
    this.lootViews.set(l.uid, { mesh, born: this.time, requested: -10, eq: !!l.eq, defId: l.defId, fullTold: false });
  }

  private updateLoot(dt: number): void {
    const me = this.host.me();
    const nowMs = this.client.serverNow();
    const down = !!this.client.self?.down;
    for (const [uid, v] of this.lootViews) {
      const l = this.client.loot.get(uid);
      if (!l) {
        v.mesh.dispose();
        this.lootViews.delete(uid);
        continue;
      }
      v.mesh.rotation.y += dt * 1.6;
      v.mesh.position.y = this.host.surface(l.x, l.z) + 0.25 + Math.sin((this.time - v.born) * 3) * 0.05;
      const mine = l.ownerPid === this.client.pid || nowMs >= l.ownerUntil;
      if (!down && mine && Math.hypot(l.x - me.x, l.z - me.z) <= 1.5 && this.time - v.requested > 2) {
        v.requested = this.time;
        const id = this.client.command("pick", { u: uid });
        this.pendingCmd.set(id, "pick");
        this.pendingPick.set(id, uid);
        this.stats.picksSent++;
      }
    }
    // 伺服器清單有、畫面沒有（完整同步後）→ 補畫
    for (const l of this.client.loot.values()) if (!this.lootViews.has(l.uid)) this.spawnLoot(l);
  }

  lootLabel(defId: string): string {
    return ITEM_LABEL[defId] ?? this.host.equipName?.(defId) ?? defId;
  }

  info(): Record<string, unknown> {
    return {
      ...this.stats,
      monsters: this.byNid.size,
      casts: this.casts.size,
      loot: this.lootViews.size,
      vfx: { ...this.vfx.stats },
      sharedFx: !this.ownsFx,
      skyLandings: this.skyLandings.slice(-10),
      sky: { ...this.sky },
      castDiag: this.castDiag.slice(-8),
      audio: this.audio ? { ready: this.audio.ready, played: this.audio.played } : null,
      self: this.client.self,
      monsterHp: [...this.byNid.entries()].map(([nid, m]) => [nid, m.instance.instanceId, m.instance.currentHp, m.instance.currentState]),
    };
  }

  dispose(): void {
    for (const c of this.casts.values()) c.trail?.dispose();
    for (const v of this.lootViews.values()) v.mesh.dispose();
    this.lootViews.clear();
    if (this.ownsFx) {
      this.vfx.dispose();
      this.dmg.dispose();
    }
    if (this.client.opts.onCombat) this.client.opts.onCombat = undefined;
  }
}

function findHit(def: SkillDef, id: string) {
  for (const e of def.events) if ((e.kind === "hit" || e.kind === "projectile") && e.hit.id === id) return e.hit;
  return null;
}
