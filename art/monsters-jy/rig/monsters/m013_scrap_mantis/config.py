"""M013 廢鐵鐮螂 Scrap Mantis (Lv19, dark; elite status still to be confirmed) — measured on the decimated Tripo source.
Body plan (checked limb by limb on the mesh: six separate appendages leave the body):
- head with a horn, two gold antennae and violet glowing eyes; thorax; a big blue-plated abdomen with moss on top
- 2 SCYTHES (front): gold-armoured upper arm rising from the thorax to an elbow at ~0.48 m-units, then a long curved
  violet blade hanging forward-down; in the source the blade tips rest on the ground ahead of the head
- 4 walking legs (middle + rear pairs): coxa from the body, short femur up to a high knee, long tibia down and out,
  pointed foot. Rear knees sit high beside the abdomen.
Everything is armour plate: every segment is rigid and split off its neighbours."""
import os
import numpy as np
from starwish_rig.skeleton import Skeleton, Limb

ASSET_ID = 'm013_scrap_mantis'
PASCAL = 'ScrapMantis'
VERSION = '1.0'
SRC = os.environ.get('JY_MID', '/tmp/jy/mid')
SOURCE_FORWARD = '+X'
YAW_DEG = 0.0
HEIGHT_UNITS = 0.812
TARGET_HEIGHT_M = 1.90            # spec
SCALE = TARGET_HEIGHT_M / HEIGHT_UNITS
P = lambda x, y, z: np.array([x, y, z], float) * SCALE
LEG = {   # coxa start, femur start (hip), tibia start (knee), foot start (ankle), toe; L side (+X), R mirrored
    'ML': [(0.10, 0.30, -0.02), (0.215, 0.285, -0.03), (0.275, 0.305, -0.035), (0.345, 0.10, 0.025), (0.374, 0.004, 0.045)],
    'BL': [(0.10, 0.36, -0.19), (0.20, 0.42, -0.27), (0.245, 0.472, -0.30), (0.367, 0.14, -0.333), (0.405, 0.004, -0.349)],
}
LEG['MR'] = [(-a, b, c) for a, b, c in LEG['ML']]; LEG['BR'] = [(-a, b, c) for a, b, c in LEG['BL']]
SCY = {'L': [(0.14, 0.42, 0.17), (0.222, 0.48, 0.295), (0.232, 0.005, 0.452)], 'R': [(-0.14, 0.42, 0.17), (-0.222, 0.48, 0.29), (-0.229, 0.005, 0.452)]}
BONES = [('Root', None, P(0, 0, 0), P(0, 0, 0.15)),
         ('Body', 'Root', P(0, 0.33, -0.08), P(0, 0.45, 0.10)),
         ('Head', 'Body', P(0, 0.47, 0.12), P(0, 0.66, 0.30)),
         ('Abdomen', 'Body', P(0, 0.42, -0.13), P(0, 0.58, -0.46))]
for s in 'LR':
    a = SCY[s]; BONES += [(f'ScytheArm_{s}', 'Body', P(*a[0]), P(*a[1])), (f'ScytheBlade_{s}', f'ScytheArm_{s}', P(*a[1]), P(*a[2]))]
SEGN = ('Coxa', 'Femur', 'Tibia', 'Foot')
for k, pts in LEG.items():
    BONES += [(f'{SEGN[0]}_{k}', 'Body', P(*pts[0]), P(*pts[1]))]
    for i in (1, 2, 3):
        BONES += [(f'{SEGN[i]}_{k}', f'{SEGN[i - 1]}_{k}', P(*pts[i]), P(*pts[i + 1]))]

def _pole(pts):   # sign of the knee's z offset from the hip->ankle line (insect knees bend up/out, not fore/aft)
    h, kn, a = (np.array(p) for p in pts[1:4]); d = (a - h) / np.linalg.norm(a - h); v = (kn - h) - np.dot(kn - h, d) * d
    return 1 if v[2] >= 0 else -1
LIMBS = {k: Limb(f'Coxa_{k}', f'Femur_{k}', f'Tibia_{k}', f'Foot_{k}', 1 if k[1] == 'L' else -1, _pole(LEG[k]), contact_fwd=0.0)
         for k in LEG}
SK = Skeleton(BONES, LIMBS, identity_frames=['Root'])
TRANSLATED = ['Root', 'Body']

def load_mesh(q='hq'):
    from starwish_rig import mesh as M
    path = os.path.join(SRC, f'M013_ScrapMantis_{q}.glb')
    s = M.load_source(path); y0 = (s['pos'] @ M.canonical_rotation(SOURCE_FORWARD, YAW_DEG).T)[:, 1].min()
    return M.prepare(path, SOURCE_FORWARD, YAW_DEG, np.array([0.0, y0, 0.0]), SCALE)

# Insect legs sprawl sideways: the femurs point almost along X, so the default bone roll reference (+X) is degenerate
# for them and the IK twist would flip. Leg bones use +Z (forward) as roll reference instead; the IK is called with the
# Root's Z axis as `lateral`, which reproduces exactly these rest frames.
from starwish_rig.mathx import frame_from_y, m2q
def _reroll(sk, names, xref):
    for nm in names:
        i = sk.idx[nm]; sk.rest_wrot[i] = frame_from_y(sk.tail[i] - sk.head[i], xref)
    lr, lp = [], []
    for i in range(len(sk.names)):
        p = sk.parent[i]
        if p < 0: lr.append(m2q(sk.rest_wrot[i])); lp.append(sk.head[i].copy())
        else: lr.append(m2q(sk.rest_wrot[p].T @ sk.rest_wrot[i])); lp.append(sk.rest_wrot[p].T @ (sk.head[i] - sk.head[p]))
    sk.rest_lrot = np.array(lr); sk.rest_lpos = np.array(lp)
_reroll(SK, [f'{s}_{k}' for k in LEG for s in ('Femur', 'Tibia', 'Foot')], (0.0, 0.0, 1.0))
