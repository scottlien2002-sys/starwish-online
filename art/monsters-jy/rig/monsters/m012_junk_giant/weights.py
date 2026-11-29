"""M012 skin weights — stone rules: the bin torso (with the junk in its top and the chest panel) is one rigid piece on
Body; shoulder pad + upper arm, forearm cuff, fist, thigh, shin and foot are each rigid on their bone, with narrow height
blends at the joints. Whole arms are split off the bin; feet are split off the leg blocks; the leg blocks blend softly into the bin hem and fist+forearm off the upper arm so nothing stretches between the arm and the bin."""
import numpy as np
from starwish_rig.mathx import ss
from starwish_rig.skinning import finalize, pieces
from .config import SK, SCALE

U = SCALE; I = SK.idx

def band(v, lo, hi, w):
    return ss((v - lo + w) / (2 * w)) * (1 - ss((v - hi + w) / (2 * w)))

def compute(mesh):
    inv = mesh['inv']; n = inv.max() + 1
    Pw = np.zeros((n, 3)); Pw[inv] = mesh['pos']; x, y, z = (Pw / U).T; ax = np.abs(x)
    J = len(SK.names); Wt = np.zeros((n, J))
    reg = {}
    for s, sg in (('L', 1), ('R', -1)):
        arm = (sg * x > 0.245) & (y > 0.12)
        ps = pieces(arm, inv, mesh['idx']); arm = max(ps, key=lambda p: p.sum())   # only the arm itself (hem/rim bits stay on the bin)
        leg = (sg * x > 0.0) & ~arm & ((y < 0.10) | ((y < 0.215) & (sg * x > 0.05)))
        yy = y[arm]; axs = ax[arm]
        sh = np.zeros_like(yy)        # the shoulder ball pivots about its own centre and is split off the bin (no blend)
        Wt[arm, I['Body']] = sh
        Wt[arm, I[f'UpperArm_{s}']] = band(yy, 0.39, 9, 0.002) * (1 - sh)
        Wt[arm, I[f'Forearm_{s}']] = band(yy, 0.305, 0.39, 0.002) * (1 - sh)
        Wt[arm, I[f'Fist_{s}']] = band(yy, -9, 0.305, 0.002) * (1 - sh)
        yl = y[leg]
        # the thigh is hidden inside the bin: the visible studded leg block is one rigid piece on Shin, the foot on Foot
        # (top 4 cm blend softly into the bin hem: a hard cut there tore the decimated hem triangles)
        Wt[leg, I['Body']] = band(yl, 0.19, 9, 0.025); Wt[leg, I[f'Shin_{s}']] = band(yl, 0.105, 0.19, 0.025) * (yl >= 0.105)
        Wt[leg, I[f'Foot_{s}']] = (yl < 0.105).astype(float)
        reg.update({f'arm_{s}': arm & (y >= 0.31), f'fist_{s}': arm & (y < 0.30), f'leg_{s}': leg & (y >= 0.11), f'foot_{s}': leg & (y < 0.10)})
    rest = Wt.sum(1) < 0.5; Wt[rest] = 0; Wt[rest, I['Body']] = 1
    Wt /= Wt.sum(1, keepdims=True)
    reg['bin (body+junk)'] = ~np.any([reg[k] for k in list(reg)], 0)
    joints, wv = finalize(Wt)
    return joints[inv], wv[inv].astype(np.float32), dict(regions=reg)

def post(mesh, J, W, info):
    from starwish_rig.skinning import split_rigid
    nd = 0
    for s in 'LR':
        mesh, J, W, k = split_rigid(mesh, J, W, [I[f'Fist_{s}'], I[f'Forearm_{s}']], thr=0.5); nd += k
        mesh, J, W, k = split_rigid(mesh, J, W, [I[f'Fist_{s}'], I[f'Forearm_{s}'], I[f'UpperArm_{s}']], thr=0.5); nd += k
        mesh, J, W, k = split_rigid(mesh, J, W, [I[f'Foot_{s}']], thr=0.5); nd += k
    info['split_arm_vertices'] = nd
    return mesh, J, W, info
