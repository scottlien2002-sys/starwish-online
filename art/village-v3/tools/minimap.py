"""星芽村 V3：2D 小地圖底圖與資產配置圖（由 public/maps/village-v3/village_world.json 繪製，不讀遊戲畫面）。
用法（repo 根目錄）：python3 art/village-v3/tools/minimap.py [正交俯視截圖 topdown_full.png]
輸出：
- public/maps/village-v3/minimap_village_flat_1024.png  扁平示意底圖（無文字；給 A 的圓形小地圖）
- public/maps/village-v3/minimap_village_1024.jpg       正交俯視實景（有提供截圖時；同一範圍、同一座標轉換）
- art/village-v3/ref/layout_map_labeled.png             資產配置圖（2048，含資產 ID 與名稱）"""
import json, math, os, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
W = json.load(open(os.path.join(ROOT, "public", "maps", "village-v3", "village_world.json")))
M = W["minimap"]
FONT = "/usr/share/fonts/opentype/noto/NotoSansCJK-Medium.ttc"


def make(size, labels, view=None):
    """view＝(中心 X, 中心 Z, 半寬)：放大圖（例如市集區）；省略＝整個小地圖範圍"""
    cxv, czv, hv = view if view else (M["centerX"], M["centerZ"], M["half"])
    k = size / M["sizePx"] * (M["half"] / hv) ** 0.5
    S = size / (2 * hv)  # px per m

    def P(x, z):
        return ((x - (cxv - hv)) * S, ((czv + hv) - z) * S)

    def pol(b, r):
        t = math.radians(b)
        return r * math.sin(t), r * math.cos(t)

    im = Image.new("RGBA", (size, size), (120, 170, 88, 255))
    d = ImageDraw.Draw(im, "RGBA")

    def circle(x, z, r, fill, outline=None, width=1):
        cx, cy = P(x, z)
        d.ellipse([cx - r * S, cy - r * S, cx + r * S, cy + r * S], fill=fill, outline=outline, width=width)

    def poly(pts, fill, outline=None, width=1):
        d.polygon([P(x, z) for x, z in pts], fill=fill, outline=outline, width=width)

    def rbox(cx, cz, hw, hd, rot, fill, outline=None, width=1):
        c, s = math.cos(rot), math.sin(rot)
        pts = [(cx + lx * c + lz * s, cz - lx * s + lz * c) for lx, lz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
        poly(pts, fill, outline, width)

    # 可走範圍內草地（略亮）＋樹籬環（r 50.6～51.8）
    circle(0, 0, 51.8, (64, 118, 58, 255))
    circle(0, 0, 50.9, (236, 228, 208, 255))  # V3：米白矮石牆（樹籬內側）
    circle(0, 0, 50.6, (139, 190, 98, 255))
    # 北側高台（281°→44°，r 23～49）
    a0, a1 = W["platform"]["from"], W["platform"]["to"] + 360
    arc = [pol(a, 49) for a in [a0 + (a1 - a0) * i / 64 for i in range(65)]] + [pol(a, 23) for a in [a1 - (a1 - a0) * i / 64 for i in range(65)]]
    poly(arc, (222, 208, 182, 255), (150, 132, 108, 255), max(1, int(2 * k)))
    # 道路（四條，r 18～40，寬 6）
    for rd in W["roads"]:
        b, hw = rd["bearing"], rd["halfWidth"]
        t = math.radians(b)
        dx, dz, sx, sz = math.sin(t), math.cos(t), math.cos(t), -math.sin(t)
        pts = [(dx * r + sx * s * hw, dz * r + sz * s * hw) for r, s in ((rd["from"] - 1, -1), (rd["to"], -1), (rd["to"], 1), (rd["from"] - 1, 1))]
        poly(pts, (232, 220, 196, 255))
    # 石階
    for st in W["stairs"]:
        t = math.radians(st["bearing"])
        dx, dz, sx, sz = math.sin(t), math.cos(t), math.cos(t), -math.sin(t)
        hw = st["width"] / 2
        pts = [(dx * r + sx * s * hw, dz * r + sz * s * hw) for r, s in ((st["from"], -1), (st["to"], -1), (st["to"], 1), (st["from"], 1))]
        poly(pts, (205, 190, 165, 255))
        for i in range(1, 10):
            r = st["from"] + (st["to"] - st["from"]) * i / 10
            d.line([P(dx * r - sx * hw, dz * r - sz * hw), P(dx * r + sx * hw, dz * r + sz * hw)], fill=(170, 152, 128, 255), width=max(1, int(k)))
    # 環形廣場（r 18）＋噴泉
    f = W["fountain"]
    circle(0, 0, f["plazaR"], (236, 226, 204, 255), (196, 168, 110, 255), max(1, int(2 * k)))
    circle(0, 0, f["walkwayR"], None, (212, 186, 120, 255), max(1, int(2 * k)))
    circle(0, 0, f["basinR"], (126, 196, 236, 255), (240, 236, 224, 255), max(2, int(5 * k)))
    circle(0, 0, 3.0, (176, 224, 248, 255), (240, 236, 224, 255), max(1, int(3 * k)))
    circle(0, 0, 1.2, (255, 236, 150, 255))
    # 傳送門（開放：金＋藍；未開放：灰紫）
    for p in W["portals"]:
        col = (120, 186, 255, 255) if p["open"] else (176, 168, 196, 255)
        circle(p["x"], p["z"], p["radius"], (240, 234, 220, 255), (214, 178, 92, 255), max(2, int(4 * k)))
        circle(p["x"], p["z"], p["radius"] * 0.6, col)
        for q in p["pillars"]:
            circle(q["x"], q["z"], 0.45, (150, 140, 130, 255))
    # 南門
    g = W["southGate"]
    rbox(0, g["z"], g["halfW"] + 0.6, 0.35, 0, (196, 176, 140, 255))
    # 建築（屋頂色，依職業區分）
    roof = {"sword": (168, 52, 52), "knight": (44, 72, 140), "mage": (96, 60, 160), "church": (60, 100, 170), "circus": (214, 64, 64), "warehouse": (40, 96, 72), "smith": (150, 76, 50), "guild": (40, 70, 150)}
    for b in W["buildings"]:
        c = b["collider"]
        rgb = roof.get(b["id"], (120, 120, 120))
        if b["id"] == "circus":
            circle(c["x"], c["z"], min(c["halfW"], c["halfD"]), (*rgb, 255), (255, 240, 220, 255), max(2, int(3 * k)))
        else:
            rbox(c["x"], c["z"], c["halfW"], c["halfD"], c["rotRad"], (*rgb, 255), (40, 30, 30, 255), max(1, int(2 * k)))
        # 門口小三角（朝噴泉）
        dx, dz = b["door"]["x"], b["door"]["z"]
        circle(dx, dz, 0.9, (255, 222, 120, 255))
    # 委託佈告欄、鍛造台
    bd = W["board"]
    rbox(bd["x"], bd["z"], bd["w"] / 2, bd["d"] / 2, bd["rotRad"], (150, 104, 60, 255))
    fg = W["forge"]
    rbox(fg["x"], fg["z"], fg["w"] / 2, fg["d"] / 2, fg["rotRad"], (110, 90, 80, 255))
    # 長椅、燈
    for b in W["props"]["benches"]:
        circle(b["x"], b["z"], 0.55, (150, 110, 70, 255))
    for b in W["props"]["crystalLamps"]:
        circle(b["x"], b["z"], 0.5, (160, 220, 255, 255))
    for b in W["props"]["streetLamps"]:
        circle(b["x"], b["z"], 0.4, (70, 70, 80, 255))
    # V3 新增：市集攤位、推車、路標（labels 版一律畫出；小地圖底圖等正式模型整合後才畫）
    if labels or W["props"].get("marketActive"):
        for m in W["props"].get("market", []):
            rbox(m["x"], m["z"], m["halfW"], m["halfD"], m["rotRad"], (230, 120, 60, 255) if m["id"].startswith("stall") else (150, 100, 60, 255), (60, 40, 30, 255), max(1, int(2 * k)))
        for g in W["props"].get("signposts", []):
            circle(g["x"], g["z"], 0.6, (120, 80, 40, 255))
    # 樹
    for t in W["props"]["trees"]:
        r = 1.5 * t["scale"] if t["kind"] == "round" else 1.2 * t["scale"]
        circle(t["x"], t["z"], r, (46, 98, 50, 255) if t["kind"] == "round" else (38, 84, 62, 255), (30, 64, 36, 255), max(1, int(k)))
    if labels:
        font = ImageFont.truetype(FONT, int(26 * k), index=3)
        small = ImageFont.truetype(FONT, int(20 * k), index=3)

        def label(x, z, text, fnt=font, fill=(20, 20, 20, 255), dy=0):
            cx, cy = P(x, z)
            cy += dy
            bb = d.textbbox((0, 0), text, font=fnt)
            w, h = bb[2] - bb[0], bb[3] - bb[1]
            d.rectangle([cx - w / 2 - 6, cy - h / 2 - 5, cx + w / 2 + 6, cy + h / 2 + 7], fill=(255, 255, 255, 215))
            d.text((cx - w / 2, cy - h / 2 - bb[1]), text, font=fnt, fill=fill)
        for b in W["buildings"]:
            label(b["center"]["x"], b["center"]["z"], f'{ASSET_ID[b["id"]]} {b["name"]}')
        label(0, 0, "VL-LM01／02 星願之泉", small)
        for p in W["portals"]:
            label(p["x"], p["z"], f'VL-PT01 {p["name"]}' + ("（開放）" if p["open"] else "（封印 PT02）"), small, dy=int(60 * k))
        label(-12, W["southGate"]["z"], "VL-PT03 南門拱門 →", small)
        label(bd["x"], bd["z"], "VL-LM04 佈告欄", small, dy=int(30 * k))
        if view:
            for m in W["props"].get("market", []):
                off = {"stall1": (4.6, -0.6), "stall2": (4.6, -0.6), "stall3": (3.4, 1.8), "cart1": (0, 2.6)}[m["id"]]
                label(m["x"] + off[0], m["z"] + off[1], ("VL-CG05 推車" if m["id"] == "cart1" else f'VL-MK01 攤位{m["id"][-1]}'), small)
            for g in W["props"].get("signposts", []):
                label(g["x"] + (3.6 if g["id"] == "sign1" else 0.2), g["z"] + (-1.6 if g["id"] == "sign1" else 1.4), f'VL-PR05 路標{g["id"][-1]}', small)
        else:
            label(30, -58, "橘＝V3 市集攤位／推車（放大圖 market_plan）；外圈米白＝VL-WL01 矮石牆＋樹籬、VL-WL06 石柱", small)
        for n in W["npcs"]:
            cx, cy = P(n["x"], n["z"])
            d.ellipse([cx - 9 * k, cy - 9 * k, cx + 9 * k, cy + 9 * k], fill=(255, 90, 160, 255), outline=(255, 255, 255, 255), width=max(1, int(2 * k)))
        for s in W["spawnSlots"]:
            cx, cy = P(s["x"], s["z"])
            d.ellipse([cx - 5 * k, cy - 5 * k, cx + 5 * k, cy + 5 * k], fill=(255, 255, 255, 230), outline=(60, 160, 60, 255))
        # 指北與比例尺
        d.text((24 * k, 20 * k), "N ↑   E →   " + ("刻度 10 m（放大圖：星願商會周邊）" if view else "1 格 = 10 m"), font=font, fill=(20, 20, 20, 255))
        for i in range(-60, 61, 10):
            x0, _ = P(i, 0)
            d.line([(x0, size - 14 * k), (x0, size - 4 * k)], fill=(20, 20, 20, 255), width=max(1, int(2 * k)))
            _, y0 = P(0, i)
            d.line([(4 * k, y0), (14 * k, y0)], fill=(20, 20, 20, 255), width=max(1, int(2 * k)))
        if not view:
            d.text((24 * k, 60 * k), "● 粉紅＝NPC   ○ 白＝出生／復活點   ● 黃＝建築正門", font=small, fill=(20, 20, 20, 255))
    return im


ASSET_ID = {"sword": "VL-BD01", "knight": "VL-BD02", "mage": "VL-BD03", "church": "VL-BD04", "circus": "VL-BD05", "smith": "VL-BD06", "guild": "VL-BD07", "warehouse": "VL-BD08"}
if __name__ == "__main__":
    out = os.path.join(ROOT, "public", "maps", "village-v3")
    make(1024, False).save(os.path.join(out, "minimap_village_flat_1024.png"))
    os.makedirs(os.path.join(ROOT, "art", "village-v3", "ref"), exist_ok=True)
    make(2048, True).convert("RGB").save(os.path.join(ROOT, "art", "village-v3", "ref", "layout_map_labeled.png"))
    make(1400, True, (12, -31, 15)).convert("RGB").save(os.path.join(ROOT, "art", "village-v3", "ref", "market_plan.jpg"), quality=88)
    if len(sys.argv) > 1:
        Image.open(sys.argv[1]).convert("RGB").resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, "minimap_village_1024.jpg"), quality=88)
    print("ok")
