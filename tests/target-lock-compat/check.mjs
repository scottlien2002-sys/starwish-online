#!/usr/bin/env node
/**
 * Stage 8.6R（Claude D）：伺服器指定目標規則 vs Claude A 的 Target Lock（src/game/targetLock.ts）一致性檢查。
 * 不另立第二套規格：技能目標類型、普通攻擊類型、錯誤代碼、用戶端錯誤訊息文字必須與 A 的檔案完全相同。
 *
 * 用法：node tests/target-lock-compat/check.mjs [A 的 git ref，預設 origin/integration/stage76-target-lock]
 * 只讀取 A 的分支（git show），不修改。A 的分支不存在時回報 SKIP（不算通過）。
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ref = process.argv[2] ?? "origin/integration/stage76-target-lock";
let src;
let sha;
try {
  sha = execFileSync("git", ["rev-parse", "--short", ref], { cwd: root }).toString().trim();
  src = execFileSync("git", ["show", `${ref}:src/game/targetLock.ts`], { cwd: root });
} catch {
  console.log(`SKIP 找不到 A 的 ${ref}:src/game/targetLock.ts（不算通過）`);
  process.exit(2);
}
const dir = mkdtempSync(join(tmpdir(), "a-target-lock-"));
const aFile = join(dir, "targetLock.ts");
writeFileSync(aFile, src);
const A = await import(pathToFileURL(aFile).href);
const D = await import(pathToFileURL(join(root, "multiplayer/server/combat/targeting.ts")).href);

const errs = [];
const eq = (what, a, d) => {
  const ja = JSON.stringify(a);
  const jd = JSON.stringify(d);
  if (ja !== jd) errs.push(`${what}\n    A: ${ja}\n    D: ${jd}`);
};
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)));
eq("DEMO_SKILL_TARGET_TYPE", sortObj(A.DEMO_SKILL_TARGET_TYPE), sortObj(D.DEMO_SKILL_TARGET_TYPE));
eq("BASIC_ATTACK_TARGET_TYPE", A.BASIC_ATTACK_TARGET_TYPE, D.BASIC_ATTACK_TARGET_TYPE);
eq("錯誤代碼（TARGET_ERROR_TEXT 的 key）", Object.keys(A.TARGET_ERROR_TEXT).sort(), ["invalid_target", "no_target", "out_of_range", "target_dead"]);
const types = ["enemy_single", "enemy_area", "enemy_front", "self_area", "ally_single", "ally_area", "self"];
eq("needsEnemy", types.map((t) => A.needsEnemy(t)), types.map((t) => D.needsEnemy(t)));
eq("needsAlly", types.map((t) => A.needsAlly(t)), types.map((t) => D.needsAlly(t)));
// 用戶端顯示文字（src/net/MpFieldCombat.ts 內的 TARGET_ERROR_TEXT）
const client = readFileSync(join(root, "src/net/MpFieldCombat.ts"), "utf8");
const m = client.match(/const TARGET_ERROR_TEXT: Record<string, string> = \{([\s\S]*?)\};/);
const clientText = m ? Object.fromEntries([...m[1].matchAll(/(\w+): "([^"]*)"/g)].map((x) => [x[1], x[2]])) : null;
eq("用戶端錯誤訊息文字", sortObj(A.TARGET_ERROR_TEXT), clientText ? sortObj(clientText) : null);

if (errs.length) {
  console.log(`FAIL A ${sha} 與 D 的指定目標規則不一致：\n  ${errs.join("\n  ")}`);
  process.exit(1);
}
console.log(`PASS A ${sha} Target Lock：技能目標類型 ${Object.keys(A.DEMO_SKILL_TARGET_TYPE).length} 項、普通攻擊、4 個錯誤代碼、needsEnemy／needsAlly、用戶端訊息文字 一致`);
