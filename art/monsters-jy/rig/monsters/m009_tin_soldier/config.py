"""M009 鐵罐機兵 Tin Soldier (Lv13-14, fire) — measured on the decimated Tripo source (art/monsters-jy).
Body plan: one rigid tin can (body = head, two glowing eyes, knob on the lid), pipe-segment arms with big claw hands hanging
at the sides, short pipe legs with flat metal boots (right boot a little forward). Everything is metal: each segment is
rigid, blends only in a narrow band at the joints."""
import os
import numpy as np
from starwish_rig.skeleton import Skeleton, Limb

ASSET_ID = 'm009_tin_soldier'
PASCAL = 'TinSoldier'
VERSION = '1.0'
SRC = os.environ.get('JY_MID', '/tmp/jy/mid')
SOURCE_FORWARD = '+X'
YAW_DEG = 0.0
HEIGHT_UNITS = 0.979
TARGET_HEIGHT_M = 1.20
SCALE = TARGET_HEIGHT_M / HEIGHT_UNITS
P = lambda x, y, z: np.array([x, y, z], float) * SCALE
ARM = {'L': [(0.28, 0.57, 0.04), (0.355, 0.50, 0.06), (0.39, 0.43, 0.08), (0.40, 0.21, 0.10)],
       'R': [(-0.28, 0.57, -0.01), (-0.35, 0.49, 0.03), (-0.385, 0.43, 0.08), (-0.40, 0.21, 0.12)]}
LEG = {'L': [(0.17, 0.205, -0.01), (0.195, 0.135, 0.035), (0.21, 0.065, 0.01), (0.21, 0.005, 0.15)],    # knee a little forward: IK slack
       'R': [(-0.18, 0.205, 0.05), (-0.19, 0.135, 0.095), (-0.20, 0.065, 0.07), (-0.20, 0.005, 0.24)]}
BONES = [('Root', None, P(0, 0, 0), P(0, 0, 0.15)),
         ('Body', 'Root', P(0, 0.19, 0), P(0, 0.87, 0))]
for s in 'LR':
    a = ARM[s]; BONES += [(f'UpperArm_{s}', 'Body', P(*a[0]), P(*a[1])), (f'Forearm_{s}', f'UpperArm_{s}', P(*a[1]), P(*a[2])),
                         (f'Hand_{s}', f'Forearm_{s}', P(*a[2]), P(*a[3]))]
for s in 'LR':
    l = LEG[s]; BONES += [(f'Thigh_{s}', 'Body', P(*l[0]), P(*l[1])), (f'Shin_{s}', f'Thigh_{s}', P(*l[1]), P(*l[2])),
                         (f'Foot_{s}', f'Shin_{s}', P(*l[2]), P(*l[3]))]
LIMBS = {'L': Limb('Body', 'Thigh_L', 'Shin_L', 'Foot_L', +1, +1, contact_fwd=0.0),
         'R': Limb('Body', 'Thigh_R', 'Shin_R', 'Foot_R', -1, +1, contact_fwd=0.0)}
SK = Skeleton(BONES, LIMBS, identity_frames=['Root'])
TRANSLATED = ['Root', 'Body']

def load_mesh(q='hq'):
    from starwish_rig import mesh as M
    path = os.path.join(SRC, f'M009_TinSoldier_{q}.glb')
    s = M.load_source(path); y0 = (s['pos'] @ M.canonical_rotation(SOURCE_FORWARD, YAW_DEG).T)[:, 1].min()
    return M.prepare(path, SOURCE_FORWARD, YAW_DEG, np.array([0.0, y0, 0.0]), SCALE)
