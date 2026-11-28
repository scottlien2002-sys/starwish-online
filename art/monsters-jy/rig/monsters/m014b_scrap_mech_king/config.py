"""M014 廢棄機甲王 Scrap Mech King (Lv20 BOSS, fire) — measured on the decimated Tripo source.
Body plan: huge rusted stone-and-iron mech. Pelvis block, broad upper body with a glowing orange round core in the chest,
a small head with one orange eye, a tall exhaust stack behind the left shoulder, big shoulder pods with green recycle
panels, short upper arms, enormous fists hanging to knee height, thick legs with knee pads and broad feet; moss on the
shoulders and head. Every segment is rigid plate (split at the joints)."""
import os
import numpy as np
from starwish_rig.skeleton import Skeleton, Limb

ASSET_ID = 'm014_scrap_mech_king'
CORE_SOCKET_UNITS = (0.0, 0.45, 0.176)   # chest core centre, front surface (model units) -> FX anchor
PASCAL = 'ScrapMechKing'
VERSION = '1.1'
SRC = os.environ.get('JY_MID', '/tmp/jy/mid')
SOURCE_FORWARD = '+X'
YAW_DEG = 0.0
HEIGHT_UNITS = 0.756
TARGET_HEIGHT_M = 4.50            # spec (user confirmed)
SCALE = TARGET_HEIGHT_M / HEIGHT_UNITS
P = lambda x, y, z: np.array([x, y, z], float) * SCALE
ARM = {s: [(sg * 0.30, 0.55, -0.03), (sg * 0.335, 0.42, 0.0), (sg * 0.40, 0.36, 0.03), (sg * 0.42, 0.11, 0.05)] for s, sg in (('L', 1), ('R', -1))}
LEG = {'L': [(0.15, 0.33, 0.03), (0.17, 0.215, 0.075), (0.18, 0.10, 0.04), (0.19, 0.005, 0.18)],      # left foot ~6 cm ahead (as modelled)
       'R': [(-0.15, 0.33, 0.0), (-0.17, 0.215, 0.045), (-0.18, 0.10, 0.0), (-0.19, 0.005, 0.12)]}
BONES = [('Root', None, P(0, 0, 0), P(0, 0, 0.15)),
         ('Body', 'Root', P(0, 0.30, 0), P(0, 0.37, 0)),
         ('Chest', 'Body', P(0, 0.37, 0), P(0, 0.60, 0)),
         ('Head', 'Chest', P(0, 0.56, 0.03), P(0, 0.66, 0.06))]
for s in 'LR':
    a = ARM[s]; BONES += [(f'UpperArm_{s}', 'Chest', P(*a[0]), P(*a[1])), (f'Forearm_{s}', f'UpperArm_{s}', P(*a[1]), P(*a[2])),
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
    path = os.path.join(SRC, f'M014_ScrapMechKing_{q}.glb')
    s = M.load_source(path); y0 = (s['pos'] @ M.canonical_rotation(SOURCE_FORWARD, YAW_DEG).T)[:, 1].min()
    return M.prepare(path, SOURCE_FORWARD, YAW_DEG, np.array([0.0, y0, 0.0]), SCALE)
