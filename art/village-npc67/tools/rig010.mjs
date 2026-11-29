// NPC010 星願商會掌櫃・葛蘭特：Tripo 綁骨版（含 4 個日常動作）→ 遊戲用 GLB（2026-11-29 使用者交付）
// 用法（在 repo 根目錄）：node art/village-npc67/tools/rig010.mjs
// - 原檔 art/village-npc67/source/NPC010_Merchant_Rigged.glb 只讀，不修改（原檔名 male_scholar_3d_model.glb）
// - 原檔已面向 +Z、腳底 y 0、高 0.98（Tripo 單位尺寸）→ 只在 Armature 根節點等比縮放到頭頂 1.36 m（與靜態版相同）
// - 動作改名對應遊戲：fold_arms→Idle（抱臂待機，17 秒循環）、agree→Talk（點頭附和）、greet_02→Act（待機時偶爾播一次）
// - greet_01 不放進遊戲檔：它是「往前走約 2 m 再打招呼」的位移動作（Hip 前移），原地播放會走出去再瞬間跳回；
//   原檔仍保留，之後做 NPC 小範圍走動時可再使用
//   沒有轉身動作 → 轉向玩家時沿用目前動作，只轉整個角色
// - 輸出 public/models/village-npc67/npc_guild67_{hq,lite,far}.glb：
//   HQ 不減面、底色 1024＋法線 512；Lite 5,000 面、底色 512；遠距 2,000 面、底色 256；三級同一套骨架與動作；不帶金屬粗糙度貼圖（遊戲用 StandardMaterial）
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, resample, simplify, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { statSync, writeFileSync } from "node:fs";

const SRC = "art/village-npc67/source/NPC010_Merchant_Rigged.glb";
const OUT = "public/models/village-npc67";
const TARGET = 1.36;
const RENAME = { fold_arms: "Idle", agree: "Talk", greet_02: "Act" };
const SKIP = new Set(["greet_01"]);
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const tris = (doc) => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + p.getIndices().getCount() / 3, 0), 0);
async function resize(tex, size, quality, normal) {
  const out = await sharp(tex.getImage()).resize({ width: size, height: size, fit: "fill", kernel: "lanczos3" }).jpeg({ quality, chromaSubsampling: normal ? "4:4:4" : "4:2:0" }).toBuffer();
  tex.setImage(new Uint8Array(out)).setMimeType("image/jpeg").setURI(normal ? "normal.jpg" : "base.jpg");
}
const report = { source: SRC, target: TARGET, rename: RENAME, outputs: [] };
for (const q of ["hq", "lite", "far"]) {
  const doc = await io.read(SRC);
  const root = doc.getRoot();
  const prim = root.listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute("POSITION");
  const ymax = P.getMax([])[1];
  const s = TARGET / ymax;
  const arm = root.listScenes()[0].listChildren().find((n) => n.getName() === "Armature");
  if (!arm) throw new Error("no Armature root");
  const sc = arm.getScale();
  arm.setScale([sc[0] * s, sc[1] * s, sc[2] * s]);
  const t = arm.getTranslation();
  arm.setTranslation([t[0] * s, t[1] * s, t[2] * s]);
  for (const a of root.listAnimations()) {
    if (SKIP.has(a.getName())) {
      for (const c of a.listChannels()) c.getSampler().dispose();
      a.dispose();
      continue;
    }
    const n = RENAME[a.getName()];
    if (!n) throw new Error(`unexpected animation ${a.getName()}`);
    a.setName(n);
    // 動畫若直接動到 Armature 根節點的縮放，會蓋掉上面的縮放 → 移除這類通道
    for (const c of a.listChannels()) if (c.getTargetNode() === arm && c.getTargetPath() === "scale") c.dispose();
  }
  const mat = prim.getMaterial();
  const mr = mat.getMetallicRoughnessTexture();
  mat.setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(1);
  if (mr) mr.dispose();
  if (q === "far") {
    const nt = mat.getNormalTexture();
    mat.setNormalTexture(null);
    if (nt) nt.dispose();
  }
  const target = q === "hq" ? 0 : q === "lite" ? 5000 : 2000;
  if (target) {
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: target / tris(doc), error: 0.02, lockBorder: false }));
  }
  // 動作資料瘦身：移除整段不變、且等於骨骼靜止值的位移／縮放通道（Tripo 每根骨都輸出 T/R/S）；再去掉多餘關鍵影格（誤差 1e-4）
  let dropped = 0;
  for (const a of doc.getRoot().listAnimations()) {
    for (const c of a.listChannels()) {
      const path = c.getTargetPath();
      if (path !== "translation" && path !== "scale") continue;
      const node = c.getTargetNode();
      const out = c.getSampler().getOutput().getArray();
      const rest = path === "scale" ? node.getScale() : node.getTranslation();
      let same = true;
      for (let i = 0; i < out.length && same; i += 3) for (let k = 0; k < 3; k++) if (Math.abs(out[i + k] - rest[k]) > (path === "scale" ? 1e-3 : 1e-3 * Math.max(0.01, Math.hypot(...rest)))) { same = false; break; }
      if (same) { c.getSampler().dispose(); c.dispose(); dropped++; }
    }
  }
  // 遠距：手指、臉部骨骼不播動作（停在靜止姿勢；18 m 外看不出）
  if (q === "far") {
    for (const a of doc.getRoot().listAnimations())
      for (const c of a.listChannels()) if (/Pinky|Ring|Mid\d|Index|Thumb|Facial|Eye/.test(c.getTargetNode().getName())) { c.getSampler().dispose(); c.dispose(); dropped++; }
  }
  await doc.transform(resample({ tolerance: q === "far" ? 1e-3 : 4e-4 }), dedup(), prune());
  // 旋轉關鍵影格改存 16 位元正規化整數（glTF 2.0 本身支援，Babylon 可讀；精度約 3e-5）
  for (const a of doc.getRoot().listAnimations())
    for (const c of a.listChannels()) {
      if (c.getTargetPath() !== "rotation") continue;
      const acc = c.getSampler().getOutput();
      if (acc.getArray() instanceof Int16Array) continue;
      const f = acc.getArray();
      const i16 = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) i16[i] = Math.round(Math.max(-1, Math.min(1, f[i])) * 32767);
      acc.setArray(i16).setNormalized(true);
    }
  const base = mat.getBaseColorTexture();
  await resize(base, q === "hq" ? 1024 : q === "lite" ? 512 : 256, q === "hq" ? 86 : 82, false);
  const nrm = mat.getNormalTexture();
  if (nrm) await resize(nrm, 512, 85, true);
  const file = `${OUT}/npc_guild67_${q}.glb`;
  writeFileSync(file, await io.writeBinary(doc));
  const pr = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  report.outputs.push({ file, tris: tris(doc), verts: pr.getAttribute("POSITION").getCount(), joints: doc.getRoot().listSkins()[0].listJoints().length, animations: doc.getRoot().listAnimations().map((a) => a.getName()), bytes: statSync(file).size, droppedChannels: dropped, channels: doc.getRoot().listAnimations().reduce((n, a) => n + a.listChannels().length, 0), scale: +s.toFixed(4) });
}
writeFileSync("art/village-npc67/npc010-rigged.json", JSON.stringify(report, null, 1) + "\n");
console.log(JSON.stringify(report.outputs));
