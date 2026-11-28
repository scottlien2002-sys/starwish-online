"""M010 廢材獵犬 Scrap Hound (Lv15, wood) — measured on the decimated Tripo source (closed-mouth regeneration).
Body plan: brown wolf-dog, goggles on the forehead, big upright ears, fluffy chest ruff; scrap armour on the back
(two exhaust pipes, a side gear disc, a blue plate, orange shoulder plate, a rear pipe running into the tail root),
moss and leaves on the back, metal cuffs on all four legs, bushy tail curled up. Short sturdy legs.
The source already faces +Z. The stance is modelled as is (right fore paw ~9 cm ahead of the left one)."""
import os
import numpy as np
from starwish_rig.skeleton import Skeleton, Limb

ASSET_ID = 'm010_scrap_hound'
PASCAL = 'ScrapHound'
VERSION = '1.0'
SRC = os.environ.get('JY_MID', '/tmp/jy/mid')
SOURCE_FORWARD = '+Z'
YAW_DEG = 0.0
HEIGHT_UNITS = 0.685              # ground to ear tips
TARGET_HEIGHT_M = 1.00            # spec: 1.0 m tall, body ~1.4 m long
SCALE = TARGET_HEIGHT_M / HEIGHT_UNITS
P = lambda x, y, z: np.array([x, y, z], float) * SCALE

LEG = {  # girdle start, upper start, lower start, end start, toe (model units, measured column centres)
    'FL': [(0.05, 0.38, 0.20), (0.130, 0.29, 0.140), (0.122, 0.185, 0.118), (0.145, 0.075, 0.195), (0.168, 0.004, 0.268)],
    'FR': [(-0.05, 0.38, 0.22), (-0.120, 0.29, 0.230), (-0.122, 0.185, 0.198), (-0.110, 0.075, 0.290), (-0.096, 0.004, 0.360)],
    'BL': [(0.05, 0.38, -0.16), (0.125, 0.29, -0.180), (0.126, 0.195, -0.160), (0.150, 0.080, -0.235), (0.185, 0.004, -0.150)],
    'BR': [(-0.05, 0.38, -0.14), (-0.148, 0.29, -0.150), (-0.155, 0.195, -0.123), (-0.170, 0.080, -0.198), (-0.183, 0.004, -0.110)],
}
BONES = [
    ('Root', None, P(0, 0, 0), P(0, 0, 0.15)),
    ('Pelvis', 'Root', P(0, 0.38, -0.22), P(0, 0.39, -0.06)),
    ('Spine_Mid', 'Pelvis', P(0, 0.39, -0.06), P(0, 0.40, 0.08)),
    ('Chest', 'Spine_Mid', P(0, 0.40, 0.08), P(0, 0.42, 0.24)),
    ('Neck', 'Chest', P(0, 0.42, 0.24), P(0.01, 0.48, 0.32)),
    ('Head', 'Neck', P(0.01, 0.48, 0.32), P(0.02, 0.60, 0.40)),
    ('Jaw', 'Head', P(0.01, 0.435, 0.355), P(0.02, 0.405, 0.47)),
    ('Ear_L', 'Head', P(0.06, 0.585, 0.30), P(0.09, 0.68, 0.31)),
    ('Ear_R', 'Head', P(-0.05, 0.585, 0.30), P(-0.07, 0.68, 0.32)),
    ('Tail_01', 'Pelvis', P(0, 0.41, -0.30), P(0, 0.42, -0.40)),
    ('Tail_02', 'Tail_01', P(0, 0.42, -0.40), P(0, 0.47, -0.46)),
    ('Tail_03', 'Tail_02', P(0, 0.47, -0.46), P(0, 0.55, -0.43)),
    ('Tail_04', 'Tail_03', P(0, 0.55, -0.43), P(0, 0.58, -0.34)),
]
GIRDLE = {'FL': ('Shoulder_L', 'Chest'), 'FR': ('Shoulder_R', 'Chest'), 'BL': ('Hip_L', 'Pelvis'), 'BR': ('Hip_R', 'Pelvis')}
SEG = {'FL': ('UpperArm_L', 'Forearm_L', 'Paw_FL'), 'FR': ('UpperArm_R', 'Forearm_R', 'Paw_FR'),
       'BL': ('Thigh_L', 'Shin_L', 'Paw_BL'), 'BR': ('Thigh_R', 'Shin_R', 'Paw_BR')}
for k, pts in LEG.items():
    g, par = GIRDLE[k]; u, l, e = SEG[k]
    BONES += [(g, par, P(*pts[0]), P(*pts[1])), (u, g, P(*pts[1]), P(*pts[2])), (l, u, P(*pts[2]), P(*pts[3])), (e, l, P(*pts[3]), P(*pts[4]))]
LIMBS = {   # front elbows bend backwards (-1), hind stifles forwards (+1); paw pivots on its front contact
    'FL': Limb('Shoulder_L', 'UpperArm_L', 'Forearm_L', 'Paw_FL', +1, -1, contact_fwd=0.03 * SCALE),
    'FR': Limb('Shoulder_R', 'UpperArm_R', 'Forearm_R', 'Paw_FR', -1, -1, contact_fwd=0.03 * SCALE),
    'BL': Limb('Hip_L', 'Thigh_L', 'Shin_L', 'Paw_BL', +1, +1, contact_fwd=0.03 * SCALE),
    'BR': Limb('Hip_R', 'Thigh_R', 'Shin_R', 'Paw_BR', -1, +1, contact_fwd=0.03 * SCALE),
}
SK = Skeleton(BONES, LIMBS, identity_frames=['Root'])
TRANSLATED = ['Root', 'Pelvis']

def load_mesh(q='hq'):
    from starwish_rig import mesh as M
    path = os.path.join(SRC, f'M010_ScrapHound_{q}.glb')
    s = M.load_source(path); y0 = (s['pos'] @ M.canonical_rotation(SOURCE_FORWARD, YAW_DEG).T)[:, 1].min()
    return M.prepare(path, SOURCE_FORWARD, YAW_DEG, np.array([0.0, y0, 0.0]), SCALE)
