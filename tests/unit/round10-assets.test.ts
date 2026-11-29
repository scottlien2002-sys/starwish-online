import { test } from "node:test";
import assert from "node:assert/strict";
import { FIELD_ATTACK_FX, JUNKYARD_ATTACK_FX, attackFxFor, monsterAttackFxFor, fxPaletteOf, ELEMENT_PALETTE } from "../../src/combat-vfx/core/monsterFx.ts";
import { CLASS_SHOWCASE, SHOWCASE_CLIPS, classPalette } from "../../src/combat-vfx/core/classShowcase.ts";
import { CLASS_KITS, FX_KEY_LIST, SFX_KEY_LIST, PALETTE_LIST, validateSkillDef } from "../../src/combat-vfx/core/classKits.ts";
import { CLASS_VFX } from "../../src/combat-vfx/core/classes.ts";
import { MONSTER_ANIM_HINTS, monsterAnimHint } from "../../src/combat-vfx/core/monsterAnimHints.ts";
import { elementForLevel } from "../../src/combat-vfx/core/monsterRules.ts";

// 動作檔 extras.monster.clips.Attack（public/models/monsters/m002～m007；M001＝V3.8R 規則 0.50 s）
const GLB_ATTACK = { M001: { hit: 0.5, dur: 1.0 }, M002: { hit: 0.55, dur: 1.3 }, M003: { hit: 0.52, dur: 1.1 }, M004: { hit: 0.5, dur: 1.2 }, M005: { hit: 0.5, dur: 1.2 }, M006: { hit: 0.55, dur: 1.3 }, M007: { hit: 1.05, dur: 2.0 } } as const;

test("星芽原野 M001～M007 攻擊特效：無屬性、命中時間＝動作檔、特效與音效都是現有的", () => {
  assert.deepEqual(Object.keys(FIELD_ATTACK_FX).sort(), Object.keys(GLB_ATTACK).sort());
  const elementColours = new Set(Object.values(ELEMENT_PALETTE));
  for (const [id, d] of Object.entries(FIELD_ATTACK_FX)) {
    assert.equal(d.element, "none", id);
    assert.ok(d.palette && !elementColours.has(d.palette), `${id} 要有顏色，而且不是屬性色`);
    assert.ok(d.palette !== "leaf" && d.palette !== "ember" && d.palette !== "tide" && d.palette !== "umbra" && d.palette !== "radiant", `${id} 不用屬性色`);
    const g = GLB_ATTACK[id as keyof typeof GLB_ATTACK];
    assert.equal(d.hitTime, g.hit, id);
    if (d.windup) assert.ok(d.windup.at >= 0 && d.windup.at < d.hitTime && d.windup.at + d.windup.duration <= g.dur, id);
    for (const k of [...d.impact, ...(d.ground ?? []), ...(d.windup ? [d.windup.key] : [])]) assert.ok(FX_KEY_LIST.includes(k), `${id} ${k}`);
    assert.ok(SFX_KEY_LIST.includes(d.sfx), `${id} ${d.sfx}`);
    assert.equal(d.telegraph, undefined, `${id}：原野沒有伺服器 Boss 預警，配方不自己畫危險範圍`);
  }
  assert.equal(elementForLevel(10), "neutral", "Lv1～10 無屬性規則沒有改");
});

test("attackFxFor 維持原本行為（只有垃圾場）；monsterAttackFxFor 原野＋垃圾場都有", () => {
  assert.equal(attackFxFor("M002"), null);
  assert.equal(attackFxFor("M013")?.id, "M013");
  assert.equal(monsterAttackFxFor("m007_crown_hammer_rabbit")?.id, "M007");
  assert.equal(monsterAttackFxFor("M014")?.id, "M014");
  assert.equal(monsterAttackFxFor("M099"), null);
  assert.deepEqual(Object.keys(JUNKYARD_ATTACK_FX).sort(), ["M008", "M009", "M010", "M011", "M012", "M013", "M014"], "垃圾場配方沒有變（D 的比對測試讀這個）");
  assert.equal(fxPaletteOf(JUNKYARD_ATTACK_FX.M013!), "umbra");
  assert.equal(fxPaletteOf(FIELD_ATTACK_FX.M002!), "meadow");
  assert.equal(FIELD_ATTACK_FX.M007!.side, 0.34, "王冠重錘兔錘頭落點偏右 0.34 m（Babylon 座標）");
});

test("六大職業：主色各不相同、招牌特效存在、展示技能都通過檢查器", () => {
  const pals = CLASS_KITS.map((k) => k.palette);
  assert.equal(new Set(pals).size, 6, `六職業主色不能重複：${pals.join(",")}`);
  for (const p of pals) assert.ok(PALETTE_LIST.includes(p));
  for (const c of CLASS_VFX) assert.equal(c.palette, CLASS_KITS.find((k) => k.id === c.id)!.palette, `${c.id} classes.ts 與 classKits.ts 顏色一致`);
  assert.equal(CLASS_SHOWCASE.length, 18);
  for (const kit of CLASS_KITS) {
    const list = CLASS_SHOWCASE.filter((s) => s.cls === kit.id);
    assert.equal(list.length, 3, kit.id);
    for (const s of list) {
      assert.equal(s.skill.palette, classPalette(kit.id));
      assert.ok(s.signature.length >= 1 && s.signature.every((k) => FX_KEY_LIST.includes(k)));
      const used = new Set<string>();
      for (const e of s.skill.events) { if (e.kind === "fx" || e.kind === "projectile") used.add(e.fx); if (e.kind === "hit") for (const k of e.hit.fx) used.add(k); }
      for (const k of s.signature) assert.ok(used.has(k), `${s.skill.id} 招牌特效 ${k} 有用到`);
      const v = validateSkillDef(s.skill, SHOWCASE_CLIPS[s.skill.draft.category]);
      assert.ok(v.ok, `${s.skill.id}: ${v.errors.join("；")}`);
      assert.ok(s.skill.draft.tbd.includes("name") && s.skill.draft.tbd.includes("damage") || s.skill.draft.template === "buff", `${s.skill.id} 名稱／數值標示未定案`);
    }
  }
  // 每個職業至少有一個別的職業沒有用到的招牌特效（形狀辨識，不只換色）
  const sig = new Map(CLASS_KITS.map((k) => [k.id, new Set(CLASS_SHOWCASE.filter((s) => s.cls === k.id).flatMap((s) => s.signature))]));
  for (const [id, keys] of sig) {
    const othersKeys = new Set([...sig].filter(([o]) => o !== id).flatMap(([, v]) => [...v]));
    assert.ok([...keys].some((k) => !othersKeys.has(k)), `${id} 至少一個獨有的招牌特效：${[...keys].join(",")}`);
  }
});

test("怪物動作切換建議：只有量測到問題的怪物（M003、M013）", () => {
  assert.deepEqual(Object.keys(MONSTER_ANIM_HINTS).sort(), ["M003", "M013"]);
  assert.ok(monsterAnimHint("m003_cloud_fluff_bird")?.idleResumeAt?.Attack);
  assert.equal(monsterAnimHint("M013")?.fades?.idleToMove, 0.3);
  assert.equal(monsterAnimHint("M008"), null);
});
