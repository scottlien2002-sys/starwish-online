// 星芽村 V3 匯入架構測試用「替代模型」產生器（只供測試；輸出到暫存資料夾，絕不放進 public/ 或 Pages）
// 每個 Tripo 資產一個 RAW GLB，故意做成：
//  - 與目錄尺寸「比例相同、絕對大小不同」（測試自動縮放）
//  - 原點偏移、外層節點有縮放（測試烘焙階層、底面中心校正）
//  - +Z 面有一個 nose 小方塊（測試正面朝向）
//  - 64×64 底色貼圖（測試貼圖處理）
// 用法：node --experimental-strip-types tools/village-v3/make-standins.mjs <輸出資料夾>
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";
import { V3_TRIPO_ASSETS } from "../../src/maps/village/v3/assetCatalog.ts";

const out = process.argv[2];
if (!out) throw new Error("需要輸出資料夾");
mkdirSync(out, { recursive: true });
const io = new NodeIO();

function boxPrim(doc, buf, mat, w, h, d, cx, cy, cz) {
  const x = w / 2, z = d / 2, y0 = cy, y1 = cy + h;
  const F = [
    [[0, 0, 1], [[-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]]],
    [[0, 0, -1], [[x, y0, -z], [-x, y0, -z], [-x, y1, -z], [x, y1, -z]]],
    [[1, 0, 0], [[x, y0, z], [x, y0, -z], [x, y1, -z], [x, y1, z]]],
    [[-1, 0, 0], [[-x, y0, -z], [-x, y0, z], [-x, y1, z], [-x, y1, -z]]],
    [[0, 1, 0], [[-x, y1, z], [x, y1, z], [x, y1, -z], [-x, y1, -z]]],
    [[0, -1, 0], [[-x, y0, -z], [x, y0, -z], [x, y0, z], [-x, y0, z]]],
  ];
  const pos = [], nor = [], uv = [], idx = [];
  F.forEach(([n, q], f) => {
    q.forEach((p, i) => { pos.push(p[0] + cx, p[1], p[2] + cz); nor.push(...n); uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0); });
    const b = f * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  return doc.createPrimitive()
    .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(new Float32Array(nor)).setBuffer(buf))
    .setAttribute("TEXCOORD_0", doc.createAccessor().setType("VEC2").setArray(new Float32Array(uv)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint16Array(idx)).setBuffer(buf))
    .setMaterial(mat);
}

let n = 0;
for (const a of V3_TRIPO_ASSETS) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 180 - (n * 13) % 120, b: 120 + (n * 29) % 120 } } }).png().toBuffer();
  const tex = doc.createTexture("base").setImage(new Uint8Array(png)).setMimeType("image/png");
  const mat = doc.createMaterial("standin").setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(0.8);
  const k = 0.37 + (n % 5) * 0.11; // 故意與目錄尺寸不同
  const { w, d, h } = a.size;
  const ox = 1.3, oz = -0.7, oy = 0.4; // 原點偏移
  const main = doc.createMesh("body").addPrimitive(boxPrim(doc, buf, mat, w * k, h * k, d * 0.85 * k, ox, oy, oz - d * 0.075 * k));
  const nose = doc.createMesh("nose").addPrimitive(boxPrim(doc, buf, mat, w * 0.2 * k, h * 0.3 * k, d * 0.15 * k, ox, oy, oz + d * 0.425 * k));
  const root = doc.createNode("tripo_root").setScale([2, 2, 2]); // 外層縮放（測試烘焙）
  const inner = doc.createNode("tripo_inner").setScale([0.5, 0.5, 0.5]);
  inner.addChild(doc.createNode("standin_body").setMesh(main)).addChild(doc.createNode("standin_nose").setMesh(nose));
  root.addChild(inner);
  doc.createScene("s").addChild(root);
  await io.write(join(out, a.raw), doc);
  n++;
}
console.log(`替代模型 ${n} 個 → ${out}`);
