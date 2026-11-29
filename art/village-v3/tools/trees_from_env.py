"""從 art/village-p3/build_env.py（種子 20261124）重現外圍樹林的位置與縮放（不需要 Blender）。
用法（repo 根目錄）：python3 art/village-v3/tools/trees_from_env.py → art/village-v3/data/trees.json"""
import json, os, sys, types
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "art", "village-p3"))
sys.modules["bpy"] = types.ModuleType("bpy")
sys.argv = ["trees_from_env.py"]
import build_env as E  # noqa: E402

rec = []
_rt, _pt = E.round_tree, E.pine_tree


def rt(mb, x, z, h0, s, rng, hq):
    rec.append(dict(kind="round", x=round(x, 2), z=round(z, 2), y=round(h0, 2), scale=round(s, 3)))
    return _rt(mb, x, z, h0, s, rng, hq)


def pt(mb, x, z, h0, s, hq):
    rec.append(dict(kind="pine", x=round(x, 2), z=round(z, 2), y=round(h0, 2), scale=round(s, 3)))
    return _pt(mb, x, z, h0, s, hq)


E.round_tree, E.pine_tree = rt, pt
out = {}
for lod in ("hq", "lite"):
    rec.clear()
    E.build(lod)
    out[lod] = list(rec)
json.dump(out, open(os.path.join(ROOT, "art", "village-v3", "data", "trees.json"), "w"))
# 同時輸出遊戲端資料（src/maps/village/v3/treeSpots.gen.ts）
L = ["// 由 art/village-v3/tools/trees_from_env.py 產生（build_env.py 種子 20261124 的外圍樹林；HQ 80 棵、Lite 64 棵）。請勿手動修改。",
     'export interface TreeSpot { kind: "round" | "pine"; x: number; z: number; y: number; scale: number }']
for k in ("hq", "lite"):
    L.append(f"export const TREE_SPOTS_{k.upper()}: readonly TreeSpot[] = [")
    L += ['  { kind: "%s", x: %s, z: %s, y: %s, scale: %s },' % (r["kind"], r["x"], r["z"], r["y"], r["scale"]) for r in out[k]]
    L.append("];")
open(os.path.join(ROOT, "src", "maps", "village", "v3", "treeSpots.gen.ts"), "w").write("\n".join(L) + "\n")
print({k: len(v) for k, v in out.items()})
