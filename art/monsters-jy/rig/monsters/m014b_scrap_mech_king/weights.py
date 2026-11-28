"""M014 skin weights — every segment RIGID on one bone and split off its neighbours: pelvis (Body), upper body with the
chest core and the exhaust stack (Chest), head (Head), shoulder pod + upper arm, elbow block, fist, thigh, knee/shin,
foot. Joint cuts follow measured heights; loose bits that a cut leaves behind join the nearest bone."""
import numpy as np
from starwish_rig.skinning import finalize, pieces, seg_dist
from .config import SK, SCALE

U = SCALE; I = SK.idx

def compute(mesh):
    inv, idx = mesh['inv'], mesh['idx']; n = inv.max() + 1
    Pw = np.zeros((n, 3)); Pw[inv] = mesh['pos']; src = Pw / U; x, y, z = src.T; ax = np.abs(x)
    owner = np.full(n, I['Chest'])
    owner[y < 0.37] = I['Body']
    head = (ax < 0.11) & (y > 0.555) & (z > -0.06)
    owner[head] = I['Head']
    reg = {}
    for s, sg in (('L', 1), ('R', -1)):
        arm = (sg * x > 0.24) & (y > 0.09) & (y < 0.66) | ((sg * x > 0.20) & (y > 0.44) & (y < 0.66))
        ps = pieces(arm, inv, idx); arm = max(ps, key=lambda p: p.sum())
        leg = (sg * x > 0.05) & (y < 0.30) & ~arm
        owner[arm & (y >= 0.42)] = I[f'UpperArm_{s}']
        owner[arm & (y < 0.42) & (y >= 0.365)] = I[f'Forearm_{s}']
        owner[arm & (y < 0.365)] = I[f'Fist_{s}']
        owner[leg & (y >= 0.215)] = I[f'Thigh_{s}']
        owner[leg & (y < 0.215) & (y >= 0.10)] = I[f'Shin_{s}']
        owner[leg & (y < 0.10)] = I[f'Foot_{s}']
        reg.update({f'arm_{s}': arm & (y >= 0.365), f'fist_{s}': arm & (y < 0.365), f'leg_{s}': leg & (y >= 0.10), f'foot_{s}': leg & (y < 0.10)})
    # islands: every bone keeps only its main island; stray bits go to the nearest other bone segment
    D = np.stack([seg_dist(src, SK.head[j] / U, SK.tail[j] / U)[0] for j in range(len(SK.names))], 1); D[:, I['Root']] = 9
    for j in range(1, len(SK.names)):
        isl = sorted(pieces(owner == j, inv, idx), key=lambda p: -p.sum())
        for p in isl[1:]:
            if p.sum() > 40: continue
            d = D[p].copy(); d[:, j] = 9; owner[p] = np.argmin(d, 1)
    nm = np.array(SK.names)[owner]
    reg = {k: v & np.isin(nm, [f'UpperArm_{k[-1]}', f'Forearm_{k[-1]}', f'Fist_{k[-1]}', f'Thigh_{k[-1]}', f'Shin_{k[-1]}', f'Foot_{k[-1]}'])
           for k, v in reg.items()}
    reg.update({'pelvis': owner == I['Body'], 'upper body (core, stack)': owner == I['Chest'], 'head': owner == I['Head']})
    Wt = np.zeros((n, len(SK.names))); Wt[np.arange(n), owner] = 1
    joints, wv = finalize(Wt)
    return joints[inv], wv[inv].astype(np.float32), dict(regions=reg, owner=owner)

def post(mesh, J, W, info):
    from starwish_rig.skinning import split_rigid
    nd = 0
    groups = []
    for s in 'LR':
        groups += [[f'Fist_{s}'], [f'Fist_{s}', f'Forearm_{s}'], [f'Fist_{s}', f'Forearm_{s}', f'UpperArm_{s}'],
                   [f'Foot_{s}'], [f'Foot_{s}', f'Shin_{s}'], [f'Foot_{s}', f'Shin_{s}', f'Thigh_{s}']]
    groups += [['Head']]
    for g in groups:
        mesh, J, W, k = split_rigid(mesh, J, W, [I[b] for b in g], thr=0.5); nd += k
    # pelvis / upper body (with everything hanging on it) last
    up = ['Chest', 'Head'] + [f'{b}_{s}' for s in 'LR' for b in ('UpperArm', 'Forearm', 'Fist')]
    mesh, J, W, k = split_rigid(mesh, J, W, [I[b] for b in up], thr=0.5); nd += k
    info['split_vertices'] = nd; info['J0'] = J[:, 0].copy()
    return mesh, J, W, info
