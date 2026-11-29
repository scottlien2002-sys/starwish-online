"""M008 垃圾史萊姆 Junk Slime (Lv11-12, water) — measured on the decimated Tripo source (art/monsters-jy).
Body plan: purple translucent jelly dome sitting in a wide puddle, a rusty pot lid tilted on its top (rigid, own bone),
a cute face on the front, small junk (nuts, gears, gems, bottle caps) embedded in the lower front.
No limbs: the jelly is driven by translated bones (squash / stretch / bulge) — no scale channel needed."""
import os
import numpy as np
from starwish_rig.skeleton import Skeleton

HERE = os.path.dirname(os.path.abspath(__file__))
ASSET_ID = 'm008_junk_slime'
PASCAL = 'JunkSlime'
VERSION = '1.0'
SRC = os.environ.get('JY_MID', '/tmp/jy/mid')
SOURCE_FORWARD = '+X'
YAW_DEG = 0.0
CX, CZ = -0.015, -0.06                 # dome axis (source units, rotated frame)
HEIGHT_UNITS = 0.636                   # ground -> top of the lid knob
TARGET_HEIGHT_M = 0.90
SCALE = TARGET_HEIGHT_M / HEIGHT_UNITS
OFFSET = (CX, None, CZ)

P = lambda x, y, z: np.array([x, y, z], float) * SCALE    # offset frame (dome axis at x=z=0, ground y=0)
LID_PLANE = np.array([0.164, 0.52, 0.048, 0.526, 0.828, 0.192])     # raw rotated frame: centre + normal (fitted)
LID_C = LID_PLANE[:3] - np.array([CX, 0, CZ])                       # lid centre (measured, offset frame)
BONES = [
    ('Root',    None,    P(0, 0, 0),        P(0, 0, 0.15)),
    ('Base',    'Root',  P(0, 0.02, 0),     P(0, 0.12, 0)),
    ('Body',    'Base',  P(0, 0.12, 0),     P(0, 0.30, 0)),
    ('Top',     'Body',  P(0, 0.30, 0),     P(0, 0.46, 0)),
    ('Lid',     'Top',   P(*LID_C),         P(*(LID_C + [0, 0.10, 0]))),
    ('Bulge_L', 'Body',  P(0.30, 0.20, 0),  P(0.40, 0.20, 0)),
    ('Bulge_R', 'Body',  P(-0.30, 0.20, 0), P(-0.40, 0.20, 0)),
    ('Bulge_F', 'Body',  P(0, 0.18, 0.26),  P(0, 0.18, 0.36)),
    ('Bulge_B', 'Body',  P(0, 0.20, -0.28), P(0, 0.20, -0.38)),
    ('Rim',     'Base',  P(0, 0.01, 0),     P(0, 0.01, 0.10)),     # puddle spread (translated up/down only)
]
SK = Skeleton(BONES, {}, identity_frames=['Root'])
TRANSLATED = ['Root', 'Base', 'Body', 'Top', 'Lid', 'Bulge_L', 'Bulge_R', 'Bulge_F', 'Bulge_B', 'Rim']

def load_mesh(q='hq'):
    from starwish_rig import mesh as M
    path = os.path.join(SRC, f'M008_JunkSlime_{q}.glb')
    s = M.load_source(path); y0 = (s['pos'] @ M.canonical_rotation(SOURCE_FORWARD, YAW_DEG).T)[:, 1].min()
    return M.prepare(path, SOURCE_FORWARD, YAW_DEG, np.array([CX, y0, CZ]), SCALE)
