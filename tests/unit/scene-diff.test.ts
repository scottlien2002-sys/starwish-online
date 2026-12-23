import test from "node:test";
import assert from "node:assert/strict";
import { diffNames, isMonsterTempMaterial } from "../../src/game/sceneDiff.ts";

test("diffNames：多出來與少掉的名稱（同名多個照數量算）", () => {
  const d = diffNames(["a", "b", "b", "c"], ["a", "b", "d", "d"]);
  assert.deepEqual(d.added, ["d", "d"]);
  assert.deepEqual(d.removed.sort(), ["b", "c"]);
  assert.deepEqual(diffNames(["x"], ["x"]), { added: [], removed: [] });
});

test("diffNames：列出上限", () => {
  const after = Array.from({ length: 30 }, (_, i) => `m${i}`);
  assert.equal(diffNames([], after, 5).added.length, 5);
});

test("isMonsterTempMaterial：只有星露啵啵的暫時星星材質算；身體與特效材質不算", () => {
  assert.equal(isMonsterTempMaterial("BoboV38RGame_StarDim_BoboV38RGame_3"), true);
  assert.equal(isMonsterTempMaterial("BoboV38RGame_Body_3"), false);
  assert.equal(isMonsterTempMaterial("BoboV38RGame_Stars"), false);
  assert.equal(isMonsterTempMaterial("fxm_spark|#ffffff"), false);
  assert.equal(isMonsterTempMaterial("weaponTrailMat0"), false);
});
