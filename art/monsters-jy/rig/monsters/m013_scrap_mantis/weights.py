"""M013 skin weights — armour-plate insect: every vertex is RIGID on one bone. The six appendages are found as the
connected pieces of the mesh outside the body (|x| > 0.20) and keep to their own chain; inside, each vertex goes to the
nearest bone segment of the body (Head / Body / Abdomen) or of the limb root it belongs to. Every limb segment is then
split off its neighbour, so joints pivot like real plate armour instead of stretching."""
import numpy as np
from starwish_rig.skinning import finalize, seg_dist, pieces
from .config import SK, SCALE, LEG, SEGN

U = SCALE; I = SK.idx
CHAINS = {**{k: [f'{s}_{k}' for s in SEGN] for k in LEG}, 'SL': ['ScytheArm_L', 'ScytheBlade_L'], 'SR': ['ScytheArm_R', 'ScytheBlade_R']}

def _which(c):
    side = 'L' if c[0] > 0 else 'R'
    if c[2] > 0.15: return 'S' + side
    return ('M' if c[2] > -0.15 else 'B') + side

def compute(mesh):
    inv, idx = mesh['inv'], mesh['idx']; n = inv.max() + 1
    Pw = np.zeros((n, 3)); Pw[inv] = mesh['pos']; src = Pw / U; x, y, z = src.T
    D = np.stack([seg_dist(src, SK.head[j] / U, SK.tail[j] / U)[0] for j in range(len(SK.names))], 1)
    D[:, I['Root']] = 9
    owner = np.full(n, -1)
    limb_mask = {}
    for p in pieces(np.abs(x) > 0.20, inv, idx):
        if p.sum() < 15:                             # loose bits (mandible tips, a decimated toe tip): nearest bone of any part
            owner[p] = np.argmin(D[p], 1); continue
        k = _which(src[p].mean(0)); limb_mask[k] = p
        cols = [I[b] for b in CHAINS[k]]
        if k[0] == 'S':                              # the whole outer scythe (gold plate + blade) is one rigid piece:
            owner[p] = I[CHAINS[k][1]]; continue      # cutting it at the elbow tore the gold plate when folding
        owner[p] = np.array(cols)[np.argmin(D[np.ix_(p, cols)], 1)]
    rest = owner < 0
    body_cols = [I['Body'], I['Head'], I['Abdomen']] + [I[c[0]] for c in CHAINS.values()]
    owner[rest] = np.array(body_cols)[np.argmin(D[np.ix_(rest, body_cols)], 1)]
    # limb roots must not grab far-away body plates: inside the body, a limb-root bone only owns vertices close to it
    for k, ch in CHAINS.items():
        j = I[ch[0]]; far = rest & (owner == j) & (D[:, j] > 0.05)
        sub = [I['Body'], I['Head'], I['Abdomen']]
        owner[far] = np.array(sub)[np.argmin(D[np.ix_(far, sub)], 1)]
    # inner ends of the limbs (scythe plate roots, rear femur roots) lie inside |x| < 0.20 and were caught by Head /
    # Abdomen: any island of a body bone that is not its main island goes to the nearest limb bone instead
    limb_cols = [I[b] for ch in CHAINS.values() for b in ch]
    for j in (I['Head'], I['Abdomen'], I['Body']):
        isl = sorted(pieces(owner == j, inv, idx), key=lambda p: -p.sum())
        for p in isl[1:]:
            owner[p] = np.array(limb_cols)[np.argmin(D[np.ix_(p, limb_cols)], 1)]
    Wt = np.zeros((n, len(SK.names))); Wt[np.arange(n), owner] = 1
    joints, wv = finalize(Wt)
    nm = np.array(SK.names)[owner]
    reg = {'head': nm == 'Head', 'thorax': nm == 'Body', 'abdomen': nm == 'Abdomen',
           'scythe arms': np.char.startswith(nm.astype(str), 'ScytheArm'), 'scythe blades': np.char.startswith(nm.astype(str), 'ScytheBlade')}
    for s in SEGN: reg['leg ' + s.lower()] = np.char.startswith(nm.astype(str), s)
    for k in LEG: reg['foot_' + k] = nm == f'Foot_{k}'
    return joints[inv], wv[inv].astype(np.float32), dict(regions=reg, owner=owner)

def post(mesh, J, W, info):
    from starwish_rig.skinning import split_rigid
    nd = 0
    for ch in CHAINS.values():                       # tip first: each sub-chain off its parent
        for i in range(len(ch) - 1, -1, -1):
            mesh, J, W, k = split_rigid(mesh, J, W, [I[b] for b in ch[i:]], thr=0.5); nd += k
    for b in ('Head', 'Abdomen'):
        mesh, J, W, k = split_rigid(mesh, J, W, [I[b]], thr=0.5); nd += k
    info['split_vertices'] = nd
    info['J0'] = J[:, 0].copy()           # per (split) vertex owner bone, for contact sets
    return mesh, J, W, info
