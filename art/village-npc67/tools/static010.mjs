// NPC010 星願商會掌櫃・葛蘭特：Tripo 原檔 → 遊戲用靜態 GLB（不綁骨、不加動作；2026-11-28 使用者決定）
// 用法（在 repo 根目錄）：node art/village-npc67/tools/static010.mjs
// - 原檔 art/village-npc67/source/NPC010_Merchant.glb 只讀，不修改
// - 方向：原檔面向 +X → 轉成 +Z（與 Stage 6.7 其他 NPC 相同：x' = −z、z' = x）
// - 尺寸：頭頂（頭髮，沒有帽子）縮放到 1.36 m（與雷恩、艾德溫等成年男性一致）；腳底＝身體中央區域的最低點 → y 0
// - 輸出 public/models/village-npc67/npc_guild67_{hq,lite,far}.glb（與 6.7 相同規格）：
//   HQ 不減面、底色 1024＋法線 512；Lite 5,000 面、底色 512；遠距 2,000 面、底色 256
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { statSync, writeFileSync } from "node:fs";

const SRC = "art/village-npc67/source/NPC010_Merchant.glb";
const OUT = "public/models/village-npc67";
const TARGET = 1.36;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

const tris = (doc) => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + p.getIndices().getCount() / 3, 0), 0);

async function resize(tex, size, quality, normal) {
  const img = tex.getImage();
  const out = await sharp(img).resize({ width: size, height: size, fit: "fill", kernel: "lanczos3" }).jpeg({ quality, chromaSubsampling: normal ? "4:4:4" : "4:2:0" }).toBuffer();
  tex.setImage(new Uint8Array(out)).setMimeType("image/jpeg").setURI(normal ? "normal.jpg" : "base.jpg");
}

const report = { source: SRC, target: TARGET, outputs: [] };
for (const q of ["hq", "lite", "far"]) {
  const doc = await io.read(SRC);
  await doc.transform(dequantize());
  for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|quantization/.test(e.extensionName)) e.dispose();
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute("POSITION");
  const N = prim.getAttribute("NORMAL");
  const pos = P.getArray().slice();
  // 1) 方向 +X → +Z
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i];
    const z = pos[i + 2];
    pos[i] = -z;
    pos[i + 2] = x;
  }
  if (N) {
    const n = N.getArray().slice();
    for (let i = 0; i < n.length; i += 3) {
      const x = n[i];
      const z = n[i + 2];
      n[i] = -z;
      n[i + 2] = x;
    }
    N.setArray(n);
  }
  // 2) 腳底：身體中央區域（|x|、|z| < 0.12）的最低點；頭頂：全部最高點（頭髮）
  let ymax = -Infinity;
  let foot = Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    ymax = Math.max(ymax, pos[i + 1]);
    if (Math.abs(pos[i]) < 0.12 && Math.abs(pos[i + 2]) < 0.12) foot = Math.min(foot, pos[i + 1]);
  }
  const s = TARGET / (ymax - foot);
  // 水平置中：腳底附近（最低 8 cm）的中心
  let cx = 0;
  let cz = 0;
  let cn = 0;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 1] < foot + 0.08 / s && Math.abs(pos[i]) < 0.2 && Math.abs(pos[i + 2]) < 0.2) {
      cx += pos[i];
      cz += pos[i + 2];
      cn++;
    }
  }
  cx /= Math.max(1, cn);
  cz /= Math.max(1, cn);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = (pos[i] - cx) * s;
    pos[i + 1] = (pos[i + 1] - foot) * s;
    pos[i + 2] = (pos[i + 2] - cz) * s;
  }
  P.setArray(pos);
  // 3) 減面（HQ 不減）
  const target = q === "hq" ? Infinity : q === "lite" ? 5000 : 2000;
  if (Number.isFinite(target)) {
    await doc.transform(weld());
    let err = 0.002;
    for (let k = 0; k < 6 && tris(doc) > target; k++) {
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, (target / tris(doc)) * 0.98), error: err, lockBorder: false }));
      err = Math.min(0.02, err * 2);
    }
  }
  // 4) 材質：與 6.7 相同（金屬度 0、粗糙 0.85；保留底色、HQ 保留法線）
  for (const m of doc.getRoot().listMaterials()) {
    m.setName("npc_guild67_mat");
    m.setMetallicRoughnessTexture(null);
    m.setOcclusionTexture(null);
    m.setEmissiveTexture(null);
    m.setMetallicFactor(0);
    m.setRoughnessFactor(0.85);
    const base = m.getBaseColorTexture();
    if (base) await resize(base, q === "hq" ? 1024 : q === "lite" ? 512 : 256, 88, false);
    const nt = m.getNormalTexture();
    if (nt && q === "hq") await resize(nt, 512, 92, true);
    else m.setNormalTexture(null);
  }
  doc.getRoot().listMeshes()[0].setName(`npc_guild67_${q}`);
  doc.getRoot().listNodes()[0]?.setName(`npc_guild67_${q}`);
  await doc.transform(prune());
  const file = `${OUT}/npc_guild67_${q}.glb`;
  await io.write(file, doc);
  // 量測
  const pr = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute("POSITION");
  const a = pr.getArray();
  const mn = [Infinity, Infinity, Infinity];
  const mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], a[i + k]);
    mx[k] = Math.max(mx[k], a[i + k]);
  }
  const rec = { file: `npc_guild67_${q}.glb`, triangles: tris(doc), bytes: statSync(file).size, scale: +s.toFixed(4), min: mn.map((v) => +v.toFixed(3)), max: mx.map((v) => +v.toFixed(3)) };
  report.outputs.push(rec);
  console.log(JSON.stringify(rec));
}
writeFileSync("art/village-npc67/npc010-static.json", JSON.stringify(report, null, 1));
