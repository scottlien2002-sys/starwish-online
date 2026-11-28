"""M011 skin weights — every part rigid (weight 1 on one bone), then each moving part is split off its parent so no
triangle bridges two bones: Body (ball, shaft, nozzle), Propeller (hub + blades), Arm (socket + elbow block),
Forearm (down tube + wrist hub), ClawIn / ClawOut (fingers)."""
import numpy as np
from starwish_rig.skinning import finalize
from .config import SK, SCALE, PROP_Y, PROP_AXIS

U = SCALE; I = SK.idx

def compute(mesh):
    inv = mesh['inv']; n = inv.max() + 1
    Pw = np.zeros((n, 3)); Pw[inv] = mesh['pos']; x, y, z = (Pw / U).T; ax = np.abs(x)
    J = len(SK.names); Wt = np.zeros((n, J)); Wt[:, I['Body']] = 1
    prop = (y >= PROP_Y) | ((y > 0.56) & (ax > 0.07))
    reg = dict(prop=prop)
    Wt[prop] = 0; Wt[prop, I['Propeller']] = 1
    for s, sg in (('L', 1), ('R', -1)):
        side = (sg * x > 0) & (ax > 0.245) & (y < 0.45)
        arm = side & (y >= 0.245)
        fore = side & (y < 0.245) & (y >= 0.188)
        claw = side & (y < 0.188)
        cin = claw & (ax < 0.36); cout = claw & (ax >= 0.36)
        for m, b in ((arm, f'Arm_{s}'), (fore, f'Forearm_{s}'), (cin, f'ClawIn_{s}'), (cout, f'ClawOut_{s}')):
            Wt[m] = 0; Wt[m, I[b]] = 1
        reg.update({f'arm_{s}': arm | fore, f'claw_{s}': claw})
    reg['body'] = ~prop & ~np.any([reg[k] for k in reg if k != 'prop'], 0)
    joints, wv = finalize(Wt)
    return joints[inv], wv[inv].astype(np.float32), dict(regions=reg)

def post(mesh, J, W, info):
    from starwish_rig.skinning import split_rigid
    nd = 0
    groups = [[I['Propeller']]] + [[I[f'{b}_{s}']] for s in 'LR' for b in ('ClawIn', 'ClawOut', 'Forearm', 'Arm')]
    for g in groups:
        mesh, J, W, k = split_rigid(mesh, J, W, g, thr=0.5); nd += k
    info['split_vertices'] = nd
    return mesh, J, W, info
