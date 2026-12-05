# Stage 8.8-P3-B：星芽村碰撞可視化（俯視）。只讀診斷資料，輸出 PNG。
# 用法：python3 plot.py <lab資料夾> <輸出資料夾>
#   lab 資料夾需要：vc-colliders.json、vc-scan1.json（碰撞物掃描）、vc-edges1.json（斷崖邊掃描，可省略）、
#                  vc-div-base.json（拉回重現）、d-village-walk-attrib.json（D 實際伺服器軌跡，可省略）
import json, math, os, sys
import numpy as np
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Polygon, Circle, Wedge, Rectangle

lab, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
L = lambda f: json.load(open(os.path.join(lab, f))) if os.path.exists(os.path.join(lab, f)) else None
col = L('vc-colliders.json'); scan = L('vc-scan1.json'); edges = L('vc-edges1.json'); div = L('vc-div-base.json'); dtr = L('d-village-walk-attrib.json')
P = col['platform']; R = col['playerRadius']

def box_corners(b):
    c, s = math.cos(b['rot']), math.sin(b['rot'])
    return [(b['x'] + lx * c + lz * s, b['z'] - lx * s + lz * c) for lx, lz in [(-b['hw'], -b['hd']), (b['hw'], -b['hd']), (b['hw'], b['hd']), (-b['hw'], b['hd'])]]

def polar(bearing, r):
    t = math.radians(bearing); return r * math.sin(t), r * math.cos(t)

def ground(x, z):
    # 與 layout.ts groundHeight 相同的判定（只供上色）
    r = math.hypot(x, z); b = (math.degrees(math.atan2(x, z)) % 360 + 360) % 360
    span = (P['to'] - P['from'] + 360) % 360
    if P['r0'] <= r <= P['r1'] and (b - P['from'] + 360) % 360 <= span: return P['height']
    for s in col['stairs']:
        t = math.radians(s); dx, dz = math.sin(t), math.cos(t)
        along, side = x * dx + z * dz, x * dz - z * dx
        if abs(side) <= col['stairWidth'] / 2 and col['stairFrom'] <= along < P['r0']:
            return P['height'] * (along - col['stairFrom']) / (P['r0'] - col['stairFrom'])
    return 0.0

def draw_base(ax, xlim, zlim, fine=False):
    # 高度底圖（地面 0／高台 2／石階斜坡）
    n = 500 if fine else 400
    xs = np.linspace(*xlim, n); zs = np.linspace(*zlim, n)
    H = np.array([[ground(x, z) for x in xs] for z in zs])
    ax.imshow(H, extent=[*xlim, *zlim], origin='lower', cmap='Greys', vmin=-1.5, vmax=3.5, alpha=0.55, interpolation='nearest')
    ax.add_patch(Circle((0, 0), col['walkRadius'], fill=False, ec='#555', lw=0.8, ls=':'))
    for b in col['boxes']:
        poly = box_corners(b)
        ax.add_patch(Polygon(poly, closed=True, fc='#d62728' if b['kind'].startswith('building') else '#ff7f0e', alpha=0.25, ec='#a00', lw=0.8))
        # 角色中心可到達邊界（外推 R）
        cx = [p[0] for p in poly]; cz = [p[1] for p in poly]
        if not fine: ax.text(b['x'], b['z'], b['kind'].replace('building:', ''), fontsize=6, ha='center', va='center', color='#600')
    for c in col['circles']:
        ax.add_patch(Circle((c['x'], c['z']), c['r'], fc='#9467bd', alpha=0.35, ec='#5b2a86', lw=0.5))
    ax.set_xlim(*xlim); ax.set_ylim(*zlim); ax.set_aspect('equal'); ax.grid(alpha=0.15)
    ax.set_xlabel('x (m)'); ax.set_ylabel('z (m)')

# ---------- 1. 全村 ----------
fig, ax = plt.subplots(figsize=(11, 11), dpi=110)
draw_base(ax, (-52, 52), (-52, 52))
if scan:
    hs = scan['hitsSample']; ax.scatter([h['x'] for h in hs], [h['z'] for h in hs], s=14, c='#ff00ff', marker='x', label=f"collider stuck (forge–smith slot) {scan['hits']}")
if edges:
    hs = edges['hitsSample']; ax.scatter([h['x'] for h in hs], [h['z'] for h in hs], s=2, c='#00a0ff', alpha=0.5, label=f"cliff-edge stuck band ({edges['hits']} step tests)")
if div:
    big = div['big']; ax.scatter([b['cl']['x'] for b in big], [b['cl']['z'] for b in big], s=28, facecolors='none', edgecolors='#e60000', lw=1.2, label=f">=1 m snapback (offline, {div['ge1m']}/{div['windows']} windows)")
if dtr:
    ax.scatter([p['x'] for p in dtr], [p['z'] for p in dtr], s=90, marker='*', c='#ffd700', edgecolors='k', lw=0.6, label="D real-server >=1 m (3)")
ax.scatter([-28.805], [5.599], s=120, marker='P', c='#00c000', edgecolors='k', label="D reported x=-28.80 point")
ax.set_title('Starsprout village collision (top view): grey = height (platform 2 m / stairs), red = building boxes, purple = circle colliders')
ax.legend(loc='lower left', fontsize=8)
fig.tight_layout(); fig.savefig(os.path.join(out, 'vc_overview.png')); plt.close(fig)

# ---------- 2. D 的點：高台西端邊 281°（x≈−28.80） ----------
def zoom(name, xlim, zlim, title, extra=None):
    fig, ax = plt.subplots(figsize=(7, 7), dpi=120)
    draw_base(ax, xlim, zlim, fine=True)
    # 公分格點：依高度層上色（伺服器量化只看 standable，不看高度）
    gx = np.arange(math.ceil(xlim[0] * 100), math.floor(xlim[1] * 100) + 1) / 100
    gz = np.arange(math.ceil(zlim[0] * 100), math.floor(zlim[1] * 100) + 1) / 100
    if len(gx) * len(gz) <= 12000:
        X, Z = np.meshgrid(gx, gz)
        Hh = np.vectorize(ground)(X, Z)
        ax.scatter(X[Hh >= 1.99], Z[Hh >= 1.99], s=4, c='#2a7', marker='s', label='cm grid on platform (h=2)')
        ax.scatter(X[Hh <= 0.01], Z[Hh <= 0.01], s=4, c='#ccc', marker='s', label='cm grid on ground (h=0)')
    if extra: extra(ax)
    ax.set_title(title, fontsize=9); ax.legend(loc='upper left', fontsize=7)
    fig.tight_layout(); fig.savefig(os.path.join(out, name)); plt.close(fig)

def d_point(ax):
    # 卡死帶：邊線低處 0～16 mm（往東沿邊、稍往高台推時三種嘗試都跨過斷崖）
    t = math.radians(281); ex, ez = math.sin(t), math.cos(t); nx, nz = ez, -ex
    a0 = -28.84 / ex; a1 = -28.76 / ex
    poly = [(a * ex, a * ez) for a in (a0, a1)] + [(a * ex - nx * 0.016, a * ez - nz * 0.016) for a in (a1, a0)]
    ax.add_patch(Polygon(poly, closed=True, fc='#ff0000', alpha=0.35, ec='r', lw=0.5, label='stuck band (~1.6 cm, eastward slide)'))
    ax.plot([a0 * ex, a1 * ex], [a0 * ez, a1 * ez], 'k-', lw=1.2, label='platform end edge (bearing 281°)')
    ax.annotate('quantize to cm:\n(-28.8002, 5.5972) h=0 -> (-28.80, 5.60) h=2', xy=(-28.80, 5.60), xytext=(-28.835, 5.62), fontsize=7, arrowprops=dict(arrowstyle='->', lw=0.7))
zoom('vc_zoom_D_point_edge281.png', (-28.84, -28.76), (5.56, 5.64), 'D point: platform west end edge 281° (not a building corner)\ncm grid colours = height level; red = 0-movement band', d_point)

def forge(ax):
    if scan:
        hs = [h for h in scan['hitsSample'] if 'forge' in h['obj'] or 'smith' in h['obj']]
        ax.scatter([h['x'] for h in hs], [h['z'] for h in hs], s=10, c='#ff00ff', marker='x', label='stuck samples (legal-reject)')
zoom('vc_zoom_forge_smith_slot.png', (-24.2, -20.2), (-11.0, -6.5), 'Forge vs smith wall: 50 cm slot (< 60 cm player)\nboth ends are dead-end notches', forge)

def stairs(ax):
    if dtr:
        ax.scatter([p['x'] for p in dtr], [p['z'] for p in dtr], s=120, marker='*', c='#ffd700', edgecolors='k', label='D real-server >=1 m start of stall')
    if div:
        big = [b for b in div['big'] if -22 < b['cl']['x'] < -9 and 9 < b['cl']['z'] < 20]
        ax.scatter([b['cl']['x'] for b in big], [b['cl']['z'] for b in big], s=24, facecolors='none', edgecolors='r', label='offline >=1 m (client pos)')
        ax.scatter([b['sv']['x'] for b in big], [b['sv']['z'] for b in big], s=18, marker='^', c='#1f77b4', label='offline >=1 m (server pos)')
zoom('vc_zoom_stairs_297_332.png', (-22, -9), (9, 20), 'Stairs 297° / 332° and inner arc r=23: where D real-server snapbacks occurred', stairs)
print('ok', os.listdir(out))
