# Stage 8.8-P3-B：星芽村「實際模型 vs 碰撞資料」比較（Claude B，只讀）
# 模型：public/models/village-p3/<建築>_hq.glb（世界座標烘焙、沒有節點變換；Babylon 匯入 glTF 時 x 取負）
# 碰撞：tools/diag/village-corner/export-colliders.mts 匯出的 layout.ts 資料（遊戲與伺服器共用同一份）
# 取「身體高度」（地板 +0.05～+2.0 m）的頂點，轉到碰撞矩形的本地座標，比較：
#   - 模型在本地 x／z 的實際範圍（取 0.5%／99.5% 百分位，排除少數裝飾點）vs 碰撞半寬／半深
#   - 模型超出碰撞矩形多少（角色看起來會穿進模型）、碰撞矩形比模型大多少（看不見的牆）
#   - 牆角：碰撞矩形四角附近 1.5 m 內的模型點最遠位置
# 用法：python3 model_vs_collider.py <colliders.json> <glb 資料夾> <輸出資料夾>
import json, struct, sys, math, os
import numpy as np

col = json.load(open(sys.argv[1]))
glbdir = sys.argv[2]
outdir = sys.argv[3]
os.makedirs(outdir, exist_ok=True)

def glb_vertices(path):
    f = open(path, 'rb').read()
    jl = struct.unpack('<I', f[12:16])[0]
    j = json.loads(f[20:20 + jl])
    bin_off = 20 + jl + 8
    out = {}
    for mi, m in enumerate(j['meshes']):
        name = m.get('name', f'mesh{mi}')
        pts = []
        for p in m['primitives']:
            a = j['accessors'][p['attributes']['POSITION']]
            bv = j['bufferViews'][a['bufferView']]
            assert a['componentType'] == 5126 and a['type'] == 'VEC3'
            stride = bv.get('byteStride', 12)
            start = bin_off + bv.get('byteOffset', 0) + a.get('byteOffset', 0)
            raw = np.frombuffer(f, dtype=np.uint8, count=stride * (a['count'] - 1) + 12, offset=start)
            arr = np.lib.stride_tricks.as_strided(raw.view(np.uint8), shape=(a['count'], 12), strides=(stride, 1)).copy().view('<f4').reshape(-1, 3)
            pts.append(arr)
        out[name] = np.concatenate(pts)
    return out

def to_local(b, x, z):
    c, s = math.cos(b['rot']), math.sin(b['rot'])
    dx, dz = x - b['x'], z - b['z']
    return dx * c - dz * s, dx * s + dz * c

FILES = {'sword': 'sword', 'knight': 'knight', 'mage': 'mage', 'church': 'church', 'circus': 'circus', 'warehouse': 'warehouse', 'smith': 'smith', 'guild': 'guild'}
R = col['playerRadius']
rows = []
for bd in col['buildings']:
    b = next(x for x in col['boxes'] if x['kind'] == f"building:{bd['id']}")
    verts = glb_vertices(os.path.join(glbdir, f"{FILES[bd['id']]}_hq.glb"))
    allp = np.concatenate([v for k, v in verts.items() if not k.lower().endswith('glow')])
    wx, wy, wz = -allp[:, 0], allp[:, 1], allp[:, 2]
    body = (wy >= bd['floor'] + 0.05) & (wy <= bd['floor'] + 2.0)
    lx, lz = to_local(b, wx[body], wz[body])
    # 只看建築本體附近（排除遠處的地面、平台等）
    near = (np.abs(lx) < b['hw'] + 3) & (np.abs(lz) < b['hd'] + 3)
    lx, lz = lx[near], lz[near]
    q = lambda a, p: float(np.percentile(a, p))
    ext = {'lx': [q(lx, 0.5), q(lx, 99.5)], 'lz': [q(lz, 0.5), q(lz, 99.5)], 'lxAbsMax': float(np.max(np.abs(lx))), 'lzAbsMax': float(np.max(np.abs(lz)))}
    # 每個點到碰撞矩形外的距離（矩形外為正）
    ox = np.maximum(np.abs(lx) - b['hw'], 0); oz = np.maximum(np.abs(lz) - b['hd'], 0)
    outside = np.hypot(ox, oz)
    protr = float(np.percentile(outside, 99.5))
    n_out_R = int(np.sum(outside > R))  # 超出碰撞矩形超過角色半徑：角色站在合法位置也會和模型重疊
    # 四個面：模型牆面（取每個面的 5%／95% 內側）與碰撞面的距離
    faces = {}
    for nm, sel, val, lim in [('+x', lx > 0, lx, b['hw']), ('-x', lx < 0, -lx, b['hw']), ('+z', lz > 0, lz, b['hd']), ('-z', lz < 0, -lz, b['hd'])]:
        v = val[sel]
        faces[nm] = {'modelOuter99': round(float(np.percentile(v, 99)), 3), 'collider': lim, 'gapCm': round((lim - float(np.percentile(v, 99))) * 100, 1)}
    # 轉角：離碰撞矩形四角 1.5 m 內，模型點超出矩形的最大量
    corners = {}
    for sx in (1, -1):
        for sz in (1, -1):
            sel = (np.hypot(lx - sx * b['hw'], lz - sz * b['hd']) < 1.5)
            corners[f"{'+' if sx > 0 else '-'}x{'+' if sz > 0 else '-'}z"] = round(float(np.max(outside[sel])) * 100, 1) if np.any(sel) else None
    rows.append({'id': bd['id'], 'floor': bd['floor'], 'hw': b['hw'], 'hd': b['hd'], 'bodyVerts': int(len(lx)), 'extent': {k: (np.round(v, 3).tolist() if isinstance(v, list) else round(v, 3)) for k, v in ext.items()}, 'faces': faces, 'protrude99_5cm': round(protr * 100, 1), 'vertsBeyondPlayerRadius': n_out_R, 'cornerMaxProtrudeCm': corners})
    # 圖：本地座標的模型點（身體高度）＋碰撞矩形＋角色可站邊界（矩形外推半徑）
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(6, 6), dpi=110)
    ax.scatter(lx, lz, s=0.3, c='#8a6d3b', alpha=0.35, label='model verts (body height)')
    ax.add_patch(plt.Rectangle((-b['hw'], -b['hd']), 2 * b['hw'], 2 * b['hd'], fill=False, ec='#d62728', lw=1.4, label='collider box'))
    t = np.linspace(0, 2 * np.pi, 200)
    # 角色中心可到達的邊界（矩形外推 R，圓角）
    px, pz = [], []
    for sx, sz, a0 in [(1, -1, -np.pi / 2), (1, 1, 0), (-1, 1, np.pi / 2), (-1, -1, np.pi)]:
        aa = np.linspace(a0, a0 + np.pi / 2, 20)
        px += list(sx * b['hw'] + R * np.cos(aa)); pz += list(sz * b['hd'] + R * np.sin(aa))
    ax.plot(px + [px[0]], pz + [pz[0]], '--', c='#1f77b4', lw=1, label=f'player center limit (+{R} m)')
    ax.set_aspect('equal'); ax.set_title(f"{bd['id']}  collider {2*b['hw']}x{2*b['hd']} m  (local frame)"); ax.legend(loc='upper right', fontsize=7)
    ax.set_xlim(-b['hw'] - 2.5, b['hw'] + 2.5); ax.set_ylim(-b['hd'] - 2.5, b['hd'] + 2.5); ax.grid(alpha=0.2)
    fig.tight_layout(); fig.savefig(os.path.join(outdir, f"model_vs_collider_{bd['id']}.png")); plt.close(fig)

json.dump(rows, open(os.path.join(outdir, 'model_vs_collider.json'), 'w'), ensure_ascii=False, indent=1)
for r in rows:
    print(f"{r['id']:10s} hw/hd {r['hw']}/{r['hd']}  model |lx|max {r['extent']['lxAbsMax']:6.2f} |lz|max {r['extent']['lzAbsMax']:6.2f}  faces gap cm " + ' '.join(f"{k}:{v['gapCm']}" for k, v in r['faces'].items()) + f"  protrude99.5 {r['protrude99_5cm']}cm  >R {r['vertsBeyondPlayerRadius']}  corners {r['cornerMaxProtrudeCm']}")
