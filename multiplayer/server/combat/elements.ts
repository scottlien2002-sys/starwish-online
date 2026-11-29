/**
 * Stage 8.7（Claude D）：水、火、木、光、暗五種屬性的「伺服器判定介面」。
 *
 * - 伺服器在每一次傷害結算時呼叫 ElementRules.resolve(攻擊屬性, 防禦屬性)，得到倍率與關係（克制／被克制／無關）。
 * - **預設是 NEUTRAL_ELEMENT_RULES：倍率一律 1.0** —— 不改變任何現有傷害（正式相剋規則、倍率由 Claude A 決定）。
 * - TEST_ELEMENT_CHART 只給自動測試驗證介面（server 選項 elementRules: "test"），倍率是測試值，不是正式規則。
 * - 結果放進命中事件（hit.el／mh.el：1 克制、-1 被克制；無關時不送），客戶端可以用來選特效顏色或提示，不能用來算傷害。
 *
 * 屬性來源：
 *  - 怪物：Stage 8.7 垃圾場測試表（C 交付的 GLB extras.monster.element；Lv1～10 星芽原野怪物維持無屬性，A 的 monsterRules 未改）
 *  - 玩家：目前沒有屬性（"none"）。測試可以用 PlayerCombatState.element 設定（只在測試程式裡設定，客戶端不能送）
 */
export type ElementId = "none" | "water" | "fire" | "wood" | "light" | "dark";
export const ELEMENT_IDS: readonly ElementId[] = ["none", "water", "fire", "wood", "light", "dark"];
export const isElementId = (v: unknown): v is ElementId => typeof v === "string" && (ELEMENT_IDS as readonly string[]).includes(v);

export type ElementRelation = -1 | 0 | 1;
export interface ElementResult {
  /** 傷害倍率（乘在最終傷害上，之後取整數、至少 1） */
  mul: number;
  /** 1 攻擊方克制、-1 攻擊方被克制、0 無關 */
  rel: ElementRelation;
}

export interface ElementRules {
  readonly id: string;
  /** true＝測試規則（不是正式） */
  readonly test: boolean;
  resolve(attacker: ElementId, defender: ElementId): ElementResult;
}

/** 預設（正式版目前也用這個）：沒有任何相剋，倍率 1.0 */
export const NEUTRAL_ELEMENT_RULES: ElementRules = Object.freeze({
  id: "neutral",
  test: false,
  resolve: (): ElementResult => ({ mul: 1, rel: 0 }),
});

/**
 * 測試用相剋表（⚠️ 測試值）：水剋火、火剋木、木剋水（克制 ×1.25、被克制 ×0.8）；光、暗互剋（×1.25）。
 * 只用來驗證「伺服器在判定時有套用屬性、結果一致、事件有送出」。
 */
export const TEST_ELEMENT_CHART = Object.freeze({
  strong: 1.25,
  weak: 0.8,
  beats: { water: "fire", fire: "wood", wood: "water", light: "dark", dark: "light" } as Readonly<Record<string, ElementId>>,
});
export const TEST_ELEMENT_RULES: ElementRules = Object.freeze({
  id: "test-chart",
  test: true,
  resolve: (a: ElementId, d: ElementId): ElementResult => {
    if (a === "none" || d === "none") return { mul: 1, rel: 0 };
    if (TEST_ELEMENT_CHART.beats[a] === d) return { mul: TEST_ELEMENT_CHART.strong, rel: 1 };
    if (TEST_ELEMENT_CHART.beats[d] === a && !((a === "light" && d === "dark") || (a === "dark" && d === "light"))) return { mul: TEST_ELEMENT_CHART.weak, rel: -1 };
    return { mul: 1, rel: 0 };
  },
});

export function elementRulesOf(id: string | undefined): ElementRules {
  return id === "test" ? TEST_ELEMENT_RULES : NEUTRAL_ELEMENT_RULES;
}

/** 套用倍率：保留原本「至少 1」的規則；0 傷害（格擋、未命中）維持 0 */
export function applyElement(dmg: number, r: ElementResult): number {
  if (dmg <= 0 || r.mul === 1) return dmg;
  return Math.max(1, Math.floor(dmg * r.mul));
}
