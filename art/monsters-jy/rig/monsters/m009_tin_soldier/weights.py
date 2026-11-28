"""M009 skin weights — metal rules: the can (with eyes and knob) is one rigid piece on Body; every pipe segment, claw hand
and boot is rigid on its own bone; neighbouring segments blend only in a narrow height band at the joint (the source mesh
fuses all parts into one surface, so a narrow blend keeps the joints closed without rubbery bending)."""
import numpy as np
from starwish_rig.mathx import ss
from starwish_rig.skinning import finalize, adjacency, smooth_masked
from .config import SK, SCALE, ARM, LEG

U = SCALE; I = SK.idx

def band(v, lo, hi, w):
    """1 inside [lo, hi] with smooth edges of half-width w"""
    return ss((v - lo + w) / (2 * w)) * (1 - ss((v - hi + w) / (2 * w)))

def compute(mesh):
    inv, idx = mesh['inv'], mesh['idx']; n = inv.max() + 1
    Pw = np.zeros((n, 3)); Pw[inv] = mesh['pos']; src = Pw / U; x, y, z = src.T
    J = len(SK.names); Wt = np.zeros((n, J))
    from starwish_rig.skinning import seg_dist
    arm = {}
    for s, sg in (('L', 1), ('R', -1)):
        a = np.array(ARM[s])
        d_low = np.minimum(seg_dist(src, a[1], a[2])[0], seg_dist(src, a[2], a[3])[0])
        d_up = seg_dist(src, a[0], a[1])[0]
        arm[s] = (sg * x > 0.24) & (y > 0.15) & (y < 0.64) & ((sg * x > 0.30) | ((d_low < 0.115) & (sg * x > 0.29)) | ((d_up < 0.055) & (sg * x > 0.285)))
    can = (y > 0.20) & ~arm['L'] & ~arm['R']
    leg = {s: (sg * x > 0) & ~can & ~arm[s] & (y <= 0.26) for s, sg in (('L', 1), ('R', -1))}
    Wt[can, I['Body']] = 1
    for s, sg in (('L', 1), ('R', -1)):
        m = arm[s]; ax = sg * x[m]; yy = y[m]
        sh = (1 - ss((ax - 0.285) / 0.03)) * ss((yy - 0.50) / 0.03)   # shoulder ball side only: Body -> UpperArm over 3 cm
        wU = band(yy, 0.505, 9, 0.012) * (1 - sh); wF = band(yy, 0.435, 0.505, 0.012) * (1 - sh); wH = band(yy, -9, 0.435, 0.012) * (1 - sh)
        Wt[m, I['Body']] = sh; Wt[m, I[f'UpperArm_{s}']] = wU; Wt[m, I[f'Forearm_{s}']] = wF; Wt[m, I[f'Hand_{s}']] = wH
        m = leg[s]; yy = y[m]
        Wt[m, I['Body']] = band(yy, 0.215, 9, 0.022); Wt[m, I[f'Thigh_{s}']] = band(yy, 0.135, 0.215, 0.022)
        Wt[m, I[f'Shin_{s}']] = band(yy, 0.105, 0.135, 0.010); Wt[m, I[f'Foot_{s}']] = band(yy, -9, 0.105, 0.010)
    rest = Wt.sum(1) < 0.5
    Wt[rest, I['Body']] = 1
    Wt /= Wt.sum(1, keepdims=True)
    joints, wv = finalize(Wt)
    feet = {s: leg[s] & (y < 0.06) for s in 'LR'}
    hands = {s: arm[s] & (y < 0.42) for s in 'LR'}
    regions = dict(can=can, feet_L=feet['L'], feet_R=feet['R'], hand_L=hands['L'], hand_R=hands['R'],
                   arm_L=arm['L'] & ~hands['L'], arm_R=arm['R'] & ~hands['R'], leg_L=leg['L'] & ~feet['L'], leg_R=leg['R'] & ~feet['R'])
    return joints[inv], wv[inv].astype(np.float32), dict(regions=regions)

def post(mesh, J, W, info):
    """the claw hands touch the can and the source fuses them into one surface: split each arm off the can so no triangle
    bridges an arm and the body (the shoulder ball keeps its narrow blend)."""
    from starwish_rig.skinning import split_rigid
    nd = 0
    for s in 'LR':
        mesh, J, W, k = split_rigid(mesh, J, W, [SK.idx[f'Hand_{s}'], SK.idx[f'Forearm_{s}']], thr=0.5); nd += k
    info['split_arm_vertices'] = nd
    return mesh, J, W, info
