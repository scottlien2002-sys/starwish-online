/** 2026-11-29 共用卡通材質：美術分類（metadata）白名單規則 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { artClassOf, setArtClass, toonAllowedNode } from "../../src/render/starwishToon.ts";

type N = { name: string; parent: N | null; metadata: unknown };
const node = (name: string, parent: N | null = null, metadata: unknown = null): N => ({ name, parent, metadata });

test("未分類一律不套用（白名單）", () => {
  const n = node("Material_0_mesh", node("__root__"));
  assert.equal(artClassOf(n), null);
  assert.equal(toonAllowedNode(n), false);
});

test("最近的祖先分類優先：地圖下的 NPC 不套用", () => {
  const map = node("village");
  setArtClass(map, "env");
  const npc = node("npc_root", map);
  setArtClass(npc, "npc");
  const body = node("body", node("rig", npc));
  assert.equal(artClassOf(body), "npc");
  assert.equal(toonAllowedNode(body), false);
  assert.equal(toonAllowedNode(node("wall", map)), true);
});

test("保留既有 metadata，並讀取 glTF extras.swArt", () => {
  const n = node("x", null, { keep: 1 });
  setArtClass(n, "building");
  assert.deepEqual(n.metadata, { keep: 1, swArt: "building" });
  const g = node("tripo_node", null, { gltf: { extras: { swArt: "landmark" } } });
  assert.equal(artClassOf(node("child", g)), "landmark");
});

test("名稱不影響分類（名稱像角色但標記為建築仍套用；名稱像建築但標記為怪物不套用）", () => {
  const a = node("npc_house_wall");
  setArtClass(a, "building");
  assert.equal(toonAllowedNode(a), true);
  const b = node("castle_stone");
  setArtClass(b, "monster");
  assert.equal(toonAllowedNode(b), false);
});
