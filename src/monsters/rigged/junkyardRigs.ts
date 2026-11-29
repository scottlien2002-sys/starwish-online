/**
 * Stage 8.8：星廢垃圾場 M008～M014 接進正式遊戲畫面（單機與多人共用同一份資料）。
 *
 * 資料來源（A 不另外編數值）：
 * - 動作長度、命中時間、原生速度、碰撞半徑、高度、屬性：Claude C 的 GLB 交付（D 的 JY_ANIM 逐項比對過，CI 263 項）
 * - 等級、血量、攻擊、速度、警戒、冷卻、重生、經驗、精英／Boss：D 的 JY_TEST_PARAMS
 *   ⚠️ 全部是「測試設定」（provisional／testOnly），不是正式規格；正式數值由企劃定案後替換這一份
 * - M011 用 V1.1（C：Death 從懸浮開始掉落；其餘動作與 V1 相同）；M014 用 V1.1（D 的 JY_ANIM 已是 V1.1）
 * 掉落：沿用原野既有的測試掉落（寵物系統的測試道具）；垃圾場的金幣掉落沒有任何設定值 → 不掉金幣（不自行假造）
 */
import { JY_ANIM, jyDefinition, jySpec, type JyAnim } from "../../../multiplayer/server/junkyard/junkyardTest.ts";
import type { MonsterDefinition } from "../framework/types.ts";
import type { RiggedMonsterSpec } from "./riggedSpec.ts";

const fileOverride: Readonly<Record<string, RiggedMonsterSpec["files"]>> = {
  M011: { hq: "monsters/m011/M011_RecycleDrone_Rig_V1_1_HQ.glb", lite: "monsters/m011/M011_RecycleDrone_Rig_V1_1_Lite.glb" },
};

function clientAnim(a: JyAnim): JyAnim {
  const files = fileOverride[a.code];
  return files ? { ...a, files, modelId: `${a.modelId.replace(/_v1$/, "")}_v1_1` } : a;
}

export interface JunkyardRig {
  code: string;
  spec: RiggedMonsterSpec;
  definition: MonsterDefinition;
}

export const JUNKYARD_RIGS: readonly JunkyardRig[] = JY_ANIM.map((raw) => {
  const a = clientAnim(raw);
  const s = jySpec(a);
  const d = jyDefinition(a);
  return {
    code: a.code,
    spec: Object.freeze({ ...s, label: `${a.label}${a.code === "M011" || a.code === "M014" ? " V1.1" : " V1"}（測試設定）` }),
    definition: { ...d, dropTableId: "drop_field_test", note: "Stage 8.8 垃圾場：D 的測試參數（不是正式數值）；動作資料＝C 的交付" },
  };
});

export function junkyardRigOf(code: string): JunkyardRig | undefined {
  return JUNKYARD_RIGS.find((r) => r.code === code);
}
