/**
 * 第 10 輪（Claude C）：怪物動作切換建議 — 純資料，給 A 的 RiggedMonsterVisual 參考（A 決定要不要採用；C 沒有改 A 的程式）。
 * 數字來自離線蒙皮量測 tools/monster-audit/anim_audit.py（docs/assets/monster_anim_audit_r10.json）。
 *
 * - fades：建議的交叉淡入秒數（沒有列出的照 A 現在的 normal 0.15／locomotion 0.12）。
 *   例：M013 廢鐵鐮螂 待機時鐮刀放在地上、移動時收在胸前，兩個姿勢差 1.97 m（身高的 104%），0.12 s 切換看起來像鐮刀瞬間彈起。
 * - idleResumeAt：Attack／Hurt 結束後回 Idle 時，從 Idle 的哪個時間開始播（秒）。
 *   例：M003 雲絨鳥 待機一直在拍翅；攻擊、受傷的最後一格對應拍翅週期的 0.76 s，從 0 開始播翅膀會在 0.15 s 內甩動 0.6 m。
 */
export interface MonsterAnimHint {
  fades?: Partial<Record<"idleToMove" | "moveToIdle" | "idleToRun" | "runToIdle", number>>;
  idleResumeAt?: Partial<Record<"Attack" | "Hurt", number>>;
  note: string;
}

export const MONSTER_ANIM_HINTS: Readonly<Record<string, MonsterAnimHint>> = Object.freeze({
  M003: {
    idleResumeAt: { Attack: 0.77, Hurt: 0.76 },
    note: "雲絨鳥：攻擊／受傷最後一格＝待機拍翅 0.76～0.77 s 的姿勢（差 4～8 cm）；從 Idle 0 s 開始差 58～67 cm。",
  },
  M013: {
    fades: { idleToMove: 0.3, moveToIdle: 0.3, idleToRun: 0.3, runToIdle: 0.3 },
    note: "廢鐵鐮螂：待機（鐮刀觸地）與移動／奔跑（鐮刀收在胸前）姿勢差身高的 104～118%；建議交叉淡入 0.3 s。",
  },
});

export function monsterAnimHint(monsterId: string): MonsterAnimHint | null {
  return MONSTER_ANIM_HINTS[monsterId.slice(0, 4).toUpperCase()] ?? null;
}
