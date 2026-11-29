/**
 * Stage 7.1 雙向傳送陣（踩入自動傳送，沒有確認視窗）：
 * - 星芽村南方傳送陣 → 星芽原野新手營地（抵達點在營地傳送陣外側 4 m）
 * - 星芽原野營地傳送陣（原本星願石的位置，取代星願石）→ 星芽村南門內側（抵達點在南方傳送陣外側 5 m）
 * 觸發半徑比畫面上的魔法陣小，要踩進陣裡才會傳送；抵達點都在觸發半徑外。
 */
import { ARRIVAL_SPOT, PORTALS } from "../maps/village/layout.ts";
import { FIELD_CAMP_ARRIVAL, FIELD_RETURN_STONE } from "../maps/village/mapLinks.ts";
import type { PortalSpec } from "./portalTrigger.ts";

const south = PORTALS.find((p) => p.id === "south")!;

export const VILLAGE_SOUTH_PORTAL: PortalSpec & { to: typeof FIELD_CAMP_ARRIVAL } = {
  id: "village-south",
  x: south.x,
  z: south.z,
  triggerR: 2.6,
  open: south.open && !!south.destination,
  to: FIELD_CAMP_ARRIVAL,
};

/** 原野營地傳送陣：畫面半徑 2.3 m（村莊南門魔法陣的 0.72 倍，避開營地物件與道路） */
export const FIELD_CAMP_PORTAL: PortalSpec & { visualR: number; to: { map: "village"; x: number; z: number; yaw: number } } = {
  id: "field-camp",
  x: FIELD_RETURN_STONE.x,
  z: FIELD_RETURN_STONE.z,
  visualR: 2.3,
  triggerR: 1.6,
  open: true,
  to: { map: "village", x: ARRIVAL_SPOT.x, z: ARRIVAL_SPOT.z, yaw: ARRIVAL_SPOT.yaw },
};

// ---------------- Stage 8.8 三地圖可玩版：星芽原野 ↔ 星廢垃圾場（沿用 B 的 junkyardPortals.ts 規格） ----------------
import { FIELD_NORTH_PORTAL, JUNKYARD_ENTRY } from "./junkyardPortals.ts";
import { JUNKYARD_ARRIVAL } from "../maps/junkyard/layout.ts";

/**
 * 原野北端傳送門（王冠遺跡後方，B 的 FIELD_NORTH_PORTAL；B 交付時 open:false＝由 A 決定開放）→ 垃圾場入口北側 10 m。
 * 單機：開放。多人：伺服器尚未有垃圾場正式地圖（D 的 jytest 只供測試）→ 伺服器判定傳送，前端不觸發（見 StarsproutGame）。
 * 傳送門外觀沿用原野既有的北端傳送門模型（StarsproutWorld）。
 */
export const FIELD_NORTH_PORTAL_OPEN: PortalSpec & { visualR: number; to: { map: "junkyard"; x: number; z: number; yaw: number }; label: string } = {
  ...FIELD_NORTH_PORTAL,
  open: true,
  to: { map: "junkyard", x: FIELD_NORTH_PORTAL.to.x, z: FIELD_NORTH_PORTAL.to.z, yaw: FIELD_NORTH_PORTAL.to.yaw },
};

/** 垃圾場入口傳送陣（南端）→ 原野北端傳送門南側 7 m；arrival＝從原野抵達垃圾場的位置 */
export const JUNKYARD_ENTRY_PORTAL: PortalSpec & { visualR: number; to: { map: "starsprout"; x: number; z: number; yaw: number }; label: string; arrival: { x: number; z: number; yaw: number } } = {
  ...JUNKYARD_ENTRY,
  to: { map: "starsprout", x: JUNKYARD_ENTRY.to.x, z: JUNKYARD_ENTRY.to.z, yaw: JUNKYARD_ENTRY.to.yaw },
  arrival: { x: JUNKYARD_ARRIVAL.x, z: JUNKYARD_ARRIVAL.z, yaw: JUNKYARD_ARRIVAL.yaw },
};
