"""M011 回收無人機 Recycle Drone (Lv16, light) — measured on the decimated Tripo source.
Body plan: silver-white metal ball (two big glowing yellow eyes, recycle logo, thruster nozzle underneath), a short shaft
on top carrying ONE two-blade copper propeller, and on each side a socket -> elbow block -> down tube -> two-finger claw.
All metal: every part is rigid on its own bone and is split off its neighbour (no rubber joints).
Propeller axis (checked): the shaft is vertical (tilt < 1.5 deg) through x 0.000, z +0.030 (model units) — the Propeller
bone sits on that axis, so spinning it about its own +Y keeps the hub centred. The blades are a flat bar pitched ~25 deg
about its long axis (modelled that way); spinning the whole rigid propeller about the shaft is correct for it."""
import os
import numpy as np
from starwish_rig.skeleton import Skeleton

ASSET_ID = 'm011_recycle_drone'
PASCAL = 'RecycleDrone'
VERSION = '1.0'
SRC = os.environ.get('JY_MID', '/tmp/jy/mid')
SOURCE_FORWARD = '+X'
YAW_DEG = 0.0
HEIGHT_UNITS = 0.679
TARGET_HEIGHT_M = 0.80            # spec: 0.8 m model, hovering so the top is at ~1.4 m
HOVER_M = 0.60                    # Idle/Move/Run/Attack/Hurt hover height of the model's bottom above the ground
SCALE = TARGET_HEIGHT_M / HEIGHT_UNITS
P = lambda x, y, z: np.array([x, y, z], float) * SCALE
PROP_AXIS = (0.0, 0.030)          # (x, z) of the shaft, model units
PROP_Y = 0.575                    # hub starts here (the thin shaft below stays on Body)
ARM_Z = {'L': 0.05, 'R': -0.02}
BONES = [('Root', None, P(0, 0, 0), P(0, 0, 0.15)),
         ('Body', 'Root', P(0, 0.30, 0), P(0, 0.52, 0)),
         ('Propeller', 'Body', P(PROP_AXIS[0], PROP_Y, PROP_AXIS[1]), P(PROP_AXIS[0], 0.68, PROP_AXIS[1]))]
for s, sg in (('L', 1), ('R', -1)):
    zz = ARM_Z[s]
    BONES += [(f'Arm_{s}', 'Body', P(sg * 0.245, 0.32, zz), P(sg * 0.33, 0.32, zz)),
              (f'Forearm_{s}', f'Arm_{s}', P(sg * 0.355, 0.30, zz), P(sg * 0.365, 0.20, zz)),
              (f'ClawIn_{s}', f'Forearm_{s}', P(sg * 0.335, 0.185, zz), P(sg * 0.315, 0.06, zz)),
              (f'ClawOut_{s}', f'Forearm_{s}', P(sg * 0.395, 0.185, zz), P(sg * 0.40, 0.06, zz))]
SK = Skeleton(BONES, {}, identity_frames=['Root'])
TRANSLATED = ['Root', 'Body']

def load_mesh(q='hq'):
    from starwish_rig import mesh as M
    path = os.path.join(SRC, f'M011_RecycleDrone_{q}.glb')
    s = M.load_source(path); y0 = (s['pos'] @ M.canonical_rotation(SOURCE_FORWARD, YAW_DEG).T)[:, 1].min()
    return M.prepare(path, SOURCE_FORWARD, YAW_DEG, np.array([0.0, y0, 0.0]), SCALE)
