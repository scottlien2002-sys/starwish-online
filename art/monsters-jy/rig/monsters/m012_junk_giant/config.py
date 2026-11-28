"""M012 垃圾堆巨人 Junk Giant (Lv17-18, wood) — measured on the decimated Tripo source.
Body plan: a squat stone-grey trash-bin torso (green recycle panel on the chest, the bin top open and full of bottles,
cans, a gear and sprouting plants; no separate head), huge segmented stone arms hanging at the sides with moss on the
shoulders and big fists, very short legs with broad stone feet. The source is turned ~19 deg to its right; YAW_DEG
squares it (both fists / both feet level front-to-back to < 2 cm). Stone and metal: every segment is rigid, joints
blend only in narrow bands."""
import os
import numpy as np
from starwish_rig.skeleton import Skeleton, Limb

ASSET_ID = 'm012_junk_giant'
PASCAL = 'JunkGiant'
VERSION = '1.0'
SRC = os.environ.get('JY_MID', '/tmp/jy/mid')
SOURCE_FORWARD = '+X'
YAW_DEG = 19.0
HEIGHT_UNITS = 0.843
TARGET_HEIGHT_M = 2.40            # spec
SCALE = TARGET_HEIGHT_M / HEIGHT_UNITS
P = lambda x, y, z: np.array([x, y, z], float) * SCALE
ARM = {s: [(sg * 0.33, 0.46, -0.01), (sg * 0.37, 0.395, 0.0), (sg * 0.40, 0.30, 0.02), (sg * 0.41, 0.13, 0.04)] for s, sg in (('L', 1), ('R', -1))}
LEG = {s: [(sg * 0.16, 0.25, -0.01), (sg * 0.165, 0.165, 0.035), (sg * 0.17, 0.095, 0.0), (sg * 0.18, 0.005, 0.15)] for s, sg in (('L', 1), ('R', -1))}
BONES = [('Root', None, P(0, 0, 0), P(0, 0, 0.15)),
         ('Body', 'Root', P(0, 0.22, 0), P(0, 0.80, 0))]
for s in 'LR':
    a = ARM[s]; BONES += [(f'UpperArm_{s}', 'Body', P(*a[0]), P(*a[1])), (f'Forearm_{s}', f'UpperArm_{s}', P(*a[1]), P(*a[2])),
                         (f'Fist_{s}', f'Forearm_{s}', P(*a[2]), P(*a[3]))]
for s in 'LR':
    l = LEG[s]; BONES += [(f'Thigh_{s}', 'Body', P(*l[0]), P(*l[1])), (f'Shin_{s}', f'Thigh_{s}', P(*l[1]), P(*l[2])),
                         (f'Foot_{s}', f'Shin_{s}', P(*l[2]), P(*l[3]))]
LIMBS = {'L': Limb('Body', 'Thigh_L', 'Shin_L', 'Foot_L', +1, +1, contact_fwd=0.03 * SCALE),
         'R': Limb('Body', 'Thigh_R', 'Shin_R', 'Foot_R', -1, +1, contact_fwd=0.03 * SCALE)}
SK = Skeleton(BONES, LIMBS, identity_frames=['Root'])
TRANSLATED = ['Root', 'Body']

def load_mesh(q='hq'):
    from starwish_rig import mesh as M
    path = os.path.join(SRC, f'M012_JunkGiant_{q}.glb')
    s = M.load_source(path); y0 = (s['pos'] @ M.canonical_rotation(SOURCE_FORWARD, YAW_DEG).T)[:, 1].min()
    return M.prepare(path, SOURCE_FORWARD, YAW_DEG, np.array([0.0, y0, 0.0]), SCALE)
