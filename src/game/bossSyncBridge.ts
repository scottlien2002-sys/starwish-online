/**
 * Stage 8.7 RC2（Claude A）：伺服器的 Boss 範圍技能 → C 的 BossCastSync（特效）＋ A 的 RiggedMonsterVisual（動作）。
 *
 * - 範圍、中心、朝向、命中時間、剩餘時間都用伺服器事件的值（D 的 NetClient.bossCastsActive()），客戶端不判定、不扣血。
 * - 晚加入、斷線重連：動作從「已經過的時間 × 倍率」接著播（RiggedMonsterVisual.playFrom），不從頭播；
 *   同一個 bc 不重播（BossCastSync 去重）。
 * - bcancel：0.18 秒淡出（C 的取消規格），動作回到待機由狀態機處理（死亡時直接播死亡）。
 * - 星廢垃圾場正式地圖還沒交接：目前遊戲裡沒有 Boss，這個模組先接好，用 ?lab=bosssync 獨立測試。
 */
import { Vector3 } from "@babylonjs/core";
import type { CombatFx } from "../combat-vfx/integration/CombatFx.ts";
import { BossCastSync } from "../combat-vfx/integration/BossCastSync.ts";
import type { BossCastInfo } from "../combat-vfx/core/bossSync.ts";
import { RiggedMonsterVisual } from "../monsters/rigged/RiggedMonsterVisual.ts";
import { M014_EXTRA } from "../monsters/rigged/riggedSpec.ts";

/** Boss 的畫面來源（多人：MpFieldCombat.monsterOf(nid)；測試頁：自己建的怪物） */
export interface BossHandle {
  x(): number;
  z(): number;
  yaw(): number;
  visual: RiggedMonsterVisual | unknown;
}

export class MpBossSync {
  readonly sync: BossCastSync;
  readonly stats = { starts: 0, playFromOk: 0, playFromMissing: 0, cancels: 0, lastClip: "", lastClipTime: 0 };
  /** 每次開始的紀錄（測試用；只保留最近 32 筆） */
  readonly log: { bc: number; skill: string; clip: string; clipTime: number; ago: number }[] = [];
  private readonly ground: (x: number, z: number) => number;

  constructor(fx: CombatFx, boss: (nid: number) => BossHandle | null | undefined, ground: (x: number, z: number) => number) {
    this.ground = ground;
    const pos = new Vector3();
    this.sync = new BossCastSync(
      fx,
      (nid) => {
        const b = boss(nid);
        if (!b) return null;
        const vis = b.visual instanceof RiggedMonsterVisual ? b.visual : null;
        return {
          position: () => pos.set(b.x(), this.ground(b.x(), b.z()), b.z()),
          yaw: () => b.yaw(),
          ...(vis ? { core: () => vis.boneWorld(M014_EXTRA.coreBone, M014_EXTRA.coreOffset) ?? pos.set(b.x(), this.ground(b.x(), b.z()) + 2.3, b.z()) } : {}),
        };
      },
      {
        onStart: (cast, clip, clipTime) => {
          this.stats.starts++;
          this.stats.lastClip = clip;
          this.stats.lastClipTime = Math.round(clipTime * 1000) / 1000;
          this.log.push({ bc: cast.bc, skill: cast.skill, clip, clipTime: this.stats.lastClipTime, ago: Math.round(cast.startedAgoS * 1000) / 1000 });
          if (this.log.length > 32) this.log.shift();
          const vis = boss(cast.nid)?.visual;
          if (vis instanceof RiggedMonsterVisual && vis.playFrom(clip, clipTime, cast.rate)) this.stats.playFromOk++;
          else this.stats.playFromMissing++;
        },
      },
    );
  }

  /** 每格（fx.advance 之後、fx.updateVisuals 之前） */
  update(casts: readonly BossCastInfo[]): void {
    this.sync.sync(casts);
  }

  /** 伺服器 bcancel */
  cancel(bc: number): void {
    this.stats.cancels++;
    this.sync.cancel(bc);
  }

  info(): Record<string, unknown> {
    return { ...this.stats, sync: { ...this.sync.stats }, active: this.sync.active(), log: this.log.slice(-8) };
  }
}
