// 星芽村 V3：Tripo 原始 GLB → 遊戲用 HQ／Lite／遠距 GLB（Node＋glTF-Transform；沿用星廢垃圾場 V3 的流程與參數）
// 用法（repo 根目錄）：
//   node --experimental-strip-types tools/village-v3-budgets.ts > /tmp/v3-budgets.json
//   node tools/village-v3/process.mjs art/village-v3/raw public/models/village-v3 /tmp/v3-budgets.json [只處理的主幹正規式] [--floaters]
// - 原始檔不修改（只讀）；檔名依資產目錄（Starwish_Village_<ID>_<名稱>_RAW.glb）對應遊戲主幹 vl_<id>_<名稱>
// - 解 meshopt 壓縮與量化 → （選用）移除懸空碎片 → 依預算減面（meshoptimizer，誤差上限 1.2%）→ 貼圖：底色／法線依目錄（JPEG）
// - 移除金屬度／粗糙度、遮蔽貼圖（遊戲端用與村莊一致的光照材質，見 VillageV3Assets.ts）
// - 座標保持原始模型座標：尺寸、底面中心、朝向由遊戲端依 assetCatalog.ts 自動貼合；正面不在 +Z 時在 manifest 填 yawFix
// - 完成後更新 <輸出資料夾>/manifest.json（保留既有 yawFix），遊戲只載入 manifest 列出的資產
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const removeFloat = process.argv.includes("--floaters");
const [rawDir, outDir, budgetsPath, onlyRe] = args;
mkdirSync(outDir, { recursive: true });
const budgets = JSON.parse(readFileSync(budgetsPath, "utf8"));
const RAW_MAP = Object.fromEntries(Object.entries(budgets).map(([stem, b]) => [b.raw, stem]));
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

function triCount(doc) {
  let n = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  return n;
}

/** 移除懸空的小碎片：三角形連通塊中，面數 < 1.5% 且與其他部分最近距離 > tol 的塊 */
function removeFloaters(doc, tol) {
  let removed = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION").getArray();
      const idxA = prim.getIndices().getArray();
      const nv = pos.length / 3;
      // 以位置合併頂點（UV 接縫處的重複頂點視為相連）
      const q = (v) => Math.round(v / (tol * 0.25));
      const key = new Map();
      const rep = new Uint32Array(nv);
      for (let i = 0; i < nv; i++) {
        const k = `${q(pos[i * 3])},${q(pos[i * 3 + 1])},${q(pos[i * 3 + 2])}`;
        let r = key.get(k);
        if (r === undefined) {
          r = i;
          key.set(k, i);
        }
        rep[i] = r;
      }
      const parent = new Int32Array(nv).map((_, i) => i);
      const find = (a) => {
        while (parent[a] !== a) a = parent[a] = parent[parent[a]];
        return a;
      };
      const unite = (a, b) => {
        a = find(a);
        b = find(b);
        if (a !== b) parent[a] = b;
      };
      for (let t = 0; t < idxA.length; t += 3) {
        unite(rep[idxA[t]], rep[idxA[t + 1]]);
        unite(rep[idxA[t]], rep[idxA[t + 2]]);
      }
      const comp = new Map();
      for (let t = 0; t < idxA.length; t += 3) {
        const c = find(rep[idxA[t]]);
        const a = comp.get(c) ?? [];
        a.push(t);
        comp.set(c, a);
      }
      const total = idxA.length / 3;
      const small = [...comp.entries()].filter(([, ts]) => ts.length < total * 0.015);
      // 其他部分的頂點空間索引
      const cell = tol * 2;
      const grid = new Map();
      const compOfV = new Int32Array(nv).fill(-1);
      for (const [c, ts] of comp) for (const t of ts) for (let j = 0; j < 3; j++) compOfV[idxA[t + j]] = c;
      for (let i = 0; i < nv; i++) {
        const k = `${Math.floor(pos[i * 3] / cell)},${Math.floor(pos[i * 3 + 1] / cell)},${Math.floor(pos[i * 3 + 2] / cell)}`;
        const a = grid.get(k) ?? [];
        a.push(i);
        grid.set(k, a);
      }
      const drop = new Set();
      for (const [c, ts] of small) {
        let touching = false;
        outer: for (const t of ts) {
          for (let j = 0; j < 3; j++) {
            const v = idxA[t + j];
            const cx = Math.floor(pos[v * 3] / cell), cy = Math.floor(pos[v * 3 + 1] / cell), cz = Math.floor(pos[v * 3 + 2] / cell);
            for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
              for (const u of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
                if (compOfV[u] === c || compOfV[u] === -1) continue;
                const d = Math.hypot(pos[u * 3] - pos[v * 3], pos[u * 3 + 1] - pos[v * 3 + 1], pos[u * 3 + 2] - pos[v * 3 + 2]);
                if (d < tol) {
                  touching = true;
                  break outer;
                }
              }
            }
          }
        }
        if (!touching) drop.add(c);
      }
      if (!drop.size) continue;
      const keep = [];
      for (const [c, ts] of comp) if (!drop.has(c)) for (const t of ts) keep.push(idxA[t], idxA[t + 1], idxA[t + 2]);
      for (const c of drop) removed += comp.get(c).length;
      const acc = prim.getIndices();
      acc.setArray(nv > 65535 ? new Uint32Array(keep) : new Uint16Array(keep));
    }
  }
  return removed;
}

async function resizeTex(doc, slot, size, quality) {
  for (const mat of doc.getRoot().listMaterials()) {
    const tex = slot === "base" ? mat.getBaseColorTexture() : slot === "normal" ? mat.getNormalTexture() : null;
    if (!tex) continue;
    const img = tex.getImage();
    const meta = await sharp(img).metadata();
    const out = await sharp(img).resize({ width: Math.min(size, meta.width), height: Math.min(size, meta.height), fit: "fill", kernel: "lanczos3" }).jpeg({ quality, chromaSubsampling: slot === "normal" ? "4:4:4" : "4:2:0" }).toBuffer();
    tex.setImage(new Uint8Array(out)).setMimeType("image/jpeg").setURI(`${slot}.jpg`);
  }
}

const manPath = join(outDir, "manifest.json");
const manifest = existsSync(manPath) ? JSON.parse(readFileSync(manPath, "utf8")) : { assets: {} };
manifest.assets ??= {};
const report = { files: [], removedFloaters: {}, unknownRaw: [] };
for (const f of readdirSync(rawDir).filter((x) => x.endsWith(".glb"))) if (!RAW_MAP[f]) report.unknownRaw.push(f);
const raws = readdirSync(rawDir).filter((f) => RAW_MAP[f] && (!onlyRe || new RegExp(onlyRe).test(RAW_MAP[f])));
for (const f of raws) {
  const stem = RAW_MAP[f];
  const b = budgets[stem];
  const levels = b.farTris ? ["hq", "lite", "far"] : ["hq", "lite"];
  for (const q of levels) {
    const doc = await io.read(join(rawDir, f));
    await doc.transform(dequantize());
    for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|quantization/.test(e.extensionName)) e.dispose();
    const tris0 = triCount(doc);
    const fl = removeFloat ? removeFloaters(doc, 0.006) : 0;
    if (q === "hq") report.removedFloaters[stem] = fl;
    await doc.transform(weld());
    const target = q === "hq" ? b.hqTris : q === "lite" ? b.liteTris : b.farTris;
    let err = 0.002;
    const maxErr = q === "far" ? 0.03 : 0.012;
    for (let k = 0; k < 6 && triCount(doc) > target; k++) {
      const ratio = target / triCount(doc);
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, ratio * 0.98), error: err, lockBorder: false }));
      err = Math.min(maxErr, err * 2);
    }
    for (const mat of doc.getRoot().listMaterials()) {
      mat.setMetallicRoughnessTexture(null);
      mat.setOcclusionTexture(null);
      mat.setMetallicFactor(0);
      mat.setRoughnessFactor(0.75);
    }
    await resizeTex(doc, "base", q === "hq" ? b.hqTex : q === "lite" ? b.liteTex : b.farTex, 88);
    const nSize = q === "hq" ? b.hqNormal : q === "lite" ? b.liteNormal : 0;
    if (nSize > 0) await resizeTex(doc, "normal", nSize, 92);
    else for (const mat of doc.getRoot().listMaterials()) mat.setNormalTexture(null);
    await doc.transform(prune());
    const out = join(outDir, `${stem}_${q}.glb`);
    await io.write(out, doc);
    const rec = { id: b.id, file: `${stem}_${q}.glb`, from: f, trisRaw: tris0, tris: triCount(doc), budget: target, bytes: statSync(out).size, rawBytes: statSync(join(rawDir, f)).size };
    report.files.push(rec);
    console.log(JSON.stringify(rec));
  }
  manifest.assets[stem] = { ...(manifest.assets[stem] ?? {}), files: levels };
}
writeFileSync(manPath, JSON.stringify(manifest, null, 1) + "\n");
// --report=<路徑>：測試時把報告寫到別處（避免覆蓋正式處理紀錄）
const repArg = process.argv.find((a) => a.startsWith("--report="));
writeFileSync(repArg ? repArg.slice(9) : join("art", "village-v3", "process-report.json"), JSON.stringify(report, null, 2) + "\n");
if (report.unknownRaw.length) console.warn("檔名不在資產目錄內（未處理）：", report.unknownRaw.join(", "));
