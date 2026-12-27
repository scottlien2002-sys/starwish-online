/**
 * Stage 8.8：伺服器版本資訊（A 的需求：claude/Starwish_Stage8_8_Version_and_DuplicateLogin_Request_A_to_D.md）。
 * /health、/metrics、welcome 都帶同一份 build，前端與驗證流程可以直接比對「伺服器實際執行的 commit」。
 *
 * 來源：Render 執行期提供的 RENDER_GIT_COMMIT、RENDER_GIT_BRANCH；CI 或其他環境可用 MP_BUILD_COMMIT、MP_BUILD_BRANCH。
 * 沒有設定時回 "local"（不得失敗）。只放 commit、分支、啟動時間、協定與功能清單——不放密鑰、資料庫連線字串或主機資訊。
 */
import { PROTOCOL_VERSION } from "../shared/constants.ts";
import type { BuildInfo } from "../shared/protocol.ts";

/**
 * 伺服器支援的選填功能（前端用來判斷能不能使用；舊伺服器沒有這個清單）：
 * - cds：welcome／map 帶冷卻中的技能（8.7R2）
 * - cdUntil：skill_cooldown 拒絕時 data.until（8.7R2）
 * - reach：高度／視線判斷，hit.bl、data.why＝height_blocked／los_blocked（8.7R3）
 * - lifeDedupe：die.l、exp.sm／sl（8.7R）
 * - bossSync：Boss 範圍技能事件（8.7）
 * - shop：NPC 商店與藥水指令 shop／buy／use（9.3）；沒有這一項的伺服器，前端不顯示藥水商品與藥水鍵
 * - equip：裝備伺服器權威（9.4c）：eqshop／eqbuy／eqappr／eqsell／eqwear／eqoff、背包訊息的裝備欄位、戰鬥套用裝備與詞條、怪物掉裝備
 * - rest：坐下休息（9.4c）：rest 指令、伺服器回血、snap.ps 第 10 項、其他玩家的 ANIM.Sit
 * - skillMp：六個展示技能要花魔力（9.5；和單機同一份表 src/core/skillRules.ts）、村莊也回復魔力、坐下時魔力另外多回；沒有這一項的伺服器技能不花魔力
 * - manaPotion：魔力藥水（9.5 第 4 段）
 * - quest：任務伺服器權威（9.6 第 4 段）：quest／qtalk／qclaim 指令；前端在 hello.cf 帶 quest 時，任務狀態有變化會收到 quest 訊息
 * - junkyard：伺服器開放正式垃圾場（只有設定 MP_JUNKYARD_OPEN 的整合環境才會列出）
 */
export const BASE_FEATURES = ["cds", "cdUntil", "reach", "lifeDedupe", "bossSync", "shop", "equip", "rest", "skillMp", "manaPotion", "quest"] as const;

const COMMIT_RE = /^[0-9a-f]{7,40}$/i;
const BRANCH_RE = /^[\w./-]{1,100}$/;

export function buildInfo(env: NodeJS.ProcessEnv = process.env, startedAt = new Date(), extraFeatures: readonly string[] = []): BuildInfo {
  const rawCommit = env.RENDER_GIT_COMMIT ?? env.MP_BUILD_COMMIT ?? "";
  const rawBranch = env.RENDER_GIT_BRANCH ?? env.MP_BUILD_BRANCH ?? "";
  return {
    commit: COMMIT_RE.test(rawCommit) ? rawCommit.toLowerCase() : "local",
    branch: BRANCH_RE.test(rawBranch) ? rawBranch : "local",
    startedAt: startedAt.toISOString(),
    proto: PROTOCOL_VERSION,
    minClientProto: PROTOCOL_VERSION,
    features: [...BASE_FEATURES, ...extraFeatures],
  };
}
