import { test } from "node:test";
import assert from "node:assert/strict";
import { PET_ASSETS, petAsset, petLodTier, PET_CLIPS_ALL, STAGE_INDEX } from "../../src/pets-c/petAssets.ts";
import { PetAnimState, FOLLOW_ON, FOLLOW_OFF } from "../../src/pets-c/petAnim.ts";
import { PetMotionPolicy, SNAP_JUMP_M, SNAP_FAR_M, CATCHUP_M } from "../../src/pets-c/petMotion.ts";
import { PET_FX, PET_SWAP_AT } from "../../src/pets-c/petFx.ts";
import { resolveMonsterLod, detectIOS, textureBytes } from "../../src/combat-vfx/core/monsterLodPolicy.ts";
import { FX_KEY_LIST, PALETTE_LIST } from "../../src/combat-vfx/core/classKits.ts";
import petsJson from "../../src/config/pets.json" with { type: "json" };

test("寵物資產卡：6 個（3 種 × 初始／完成體）、大小＝pets.json stageSize、檔名規則、預算", () => {
  assert.equal(PET_ASSETS.length, 6);
  const size = (petsJson as { visual: { stageSize: number[] } }).visual.stageSize;
  for (const a of PET_ASSETS) {
    assert.equal(a.heightM, size[STAGE_INDEX[a.stage]], a.id);
    assert.equal(a.sizeM[1], a.heightM, `${a.id} 高度一致`);
    assert.match(a.files.hq, new RegExp(`${a.id}_Rig_V1_HQ\\.glb$`));
    assert.match(a.files.lite, new RegExp(`${a.id}_Rig_V1_Lite\\.glb$`));
    assert.equal(a.raw.png, `${a.id}_TripoRef.png`);
    assert.equal(a.raw.glb, `${a.id}_Tripo_RAW.glb`);
    assert.ok(a.budget.liteTris < a.budget.hqTris && a.budget.hqTris <= 4000);
    assert.equal(a.clips.includes("Hatch"), a.stage === "initial", `${a.id} 孵化動作只有初始型態`);
    assert.ok(PALETTE_LIST.includes(a.palette) && PALETTE_LIST.includes(a.accent));
  }
  for (const sp of ["sprout", "wisp", "bird"] as const) for (const st of ["initial", "complete"] as const) assert.ok(petAsset(sp, st));
  assert.equal(petAsset("sprout", "juvenile"), null, "第二批（幼年、成長）還沒有");
  // pets.json 的暫定名稱沒有被改
  const labels = (petsJson as { species: { id: string; label: string }[] }).species.map((s) => s.label);
  assert.ok(labels.some((l) => l.includes("暫定")));
});

test("LOD：自己的寵物永遠 full；其他玩家 10 m 內 full、24 m 內降頻、更遠隱藏", () => {
  assert.equal(petLodTier("self", 100), "full");
  assert.equal(petLodTier("other", 5), "full");
  assert.equal(petLodTier("other", 15), "reduced");
  assert.equal(petLodTier("other", 30), "hidden");
});

test("動作狀態：Idle⇄Follow 有遲滯；餵食 Eat→Happy→回基本循環；優先順序；缺動作時不播", () => {
  const a = new PetAnimState({ Eat: 1.0, Happy: 0.5, Evolve: 2.0 });
  assert.equal(a.update(0.1, 0).clip, "Idle");
  assert.equal(a.update(0.1, FOLLOW_ON + 0.05).clip, "Follow");
  assert.equal(a.update(0.1, (FOLLOW_ON + FOLLOW_OFF) / 2).clip, "Follow", "中間速度不切換");
  assert.equal(a.update(0.1, FOLLOW_OFF - 0.05).clip, "Idle");
  assert.ok(a.trigger("Eat"));
  assert.equal(a.update(0.1, 0).clip, "Eat");
  assert.equal(a.trigger("Happy"), false, "Eat 播放中不接受較低優先");
  assert.ok(a.trigger("Evolve"), "進化可以打斷");
  assert.equal(a.update(0.1, 0).clip, "Evolve");
  for (let i = 0; i < 21; i++) a.update(0.1, 0);
  assert.equal(a.clip, "Idle");
  const b = new PetAnimState({ Eat: 0.3, Happy: 0.3 });
  b.trigger("Eat");
  const seq: string[] = [];
  for (let i = 0; i < 10; i++) { const o = b.update(0.1, 0); if (o.started) seq.push(o.clip); }
  assert.deepEqual(seq, ["Eat", "Happy", "Idle"]);
  const c = new PetAnimState({}, (x) => x !== "Hatch");
  assert.equal(c.trigger("Hatch"), false, "完成體沒有孵化動作");
  assert.deepEqual(PET_CLIPS_ALL, ["Idle", "Follow", "Happy", "Eat", "Evolve", "Hatch"]);
});

test("跟隨規則：瞬間移動、太遠、換地圖都重新出現；落後時追趕", () => {
  const p = new PetMotionPolicy();
  assert.equal(p.step({ x: 0, z: 0 }, null, "village").reason, "map", "第一格＝出現");
  assert.equal(p.step({ x: 0.1, z: 0 }, { x: 0.5, z: 0 }, "village").snap, false);
  const c = p.step({ x: 0.2, z: 0 }, { x: 0.2 + CATCHUP_M + 0.5, z: 0 }, "village");
  assert.equal(c.snap, false);
  assert.ok(c.gain > 1, "落後超過 1.5 m 追趕");
  assert.equal(p.step({ x: 0.2 + SNAP_JUMP_M + 1, z: 0 }, { x: 0.2, z: 0 }, "village").reason, "teleport");
  const far = p.step({ x: 5.4, z: 0 }, { x: 5.4 + SNAP_FAR_M + 1, z: 0 }, "village");
  assert.equal(far.reason, "far");
  assert.equal(p.step({ x: 5.4, z: 0 }, { x: 5.6, z: 0 }, "starsprout").reason, "map");
  assert.ok(p.events.filter((e) => e.kind === "reappear").length === 4);
});

test("寵物特效：只用現有特效；孵化／進化在光爆那一刻換外觀", () => {
  for (const steps of Object.values(PET_FX)) for (const s of steps) assert.ok(FX_KEY_LIST.includes(s.key), s.key);
  assert.ok(PET_FX.hatch.some((s) => Math.abs(s.at - PET_SWAP_AT.hatch!) < 0.06 && s.key === "starBurst"));
  assert.ok(PET_FX.evolve.some((s) => Math.abs(s.at - PET_SWAP_AT.evolve!) < 0.06 && s.key === "starBurst"));
});

test("怪物 HQ／Lite：iPhone 暫定一律 Lite；網址參數優先；桌機高畫質 HQ", () => {
  assert.equal(resolveMonsterLod({ quality: "high", isIOS: true }).lod, "lite");
  assert.equal(resolveMonsterLod({ quality: "high", isIOS: true, override: "hq" }).lod, "hq");
  assert.equal(resolveMonsterLod({ quality: "high", isIOS: true, family: "junkyard" }).lod, "hq", "垃圾場 Lite 會減面，iPhone 用 HQ");
  assert.equal(resolveMonsterLod({ quality: "low", isIOS: true, family: "junkyard", override: "lite" }).lod, "lite");
  assert.equal(resolveMonsterLod({ quality: "high", isIOS: false }).lod, "hq");
  assert.equal(resolveMonsterLod({ quality: "medium", isIOS: false }).lod, "lite");
  assert.ok(detectIOS("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", 5));
  assert.ok(detectIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), "iPadOS 桌面模式");
  assert.ok(!detectIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0));
  assert.equal(textureBytes(2048, 2048), 22369621);
});
