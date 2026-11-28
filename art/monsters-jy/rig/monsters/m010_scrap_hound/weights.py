"""M010 skin weights. Fur parts (torso, neck, ruff, tail, ears' roots) blend softly; every piece of scrap armour is RIGID
on one bone: the two back exhaust pipes and the blue side plates (Spine_Mid), the orange shoulder plates (Chest), the
side gear discs and the rear pipe into the tail (Pelvis), the goggles (Head), the leg cuffs (lower leg bone), the paws
(paw bone). The source mesh is one welded surface, so the pieces are cut out by measured boxes."""
import numpy as np
from starwish_rig.mathx import ss
from starwish_rig.skinning import chain_weights, polyline_param, seg_dist, adjacency, smooth_masked, finalize, rigidify
from .config import SK, SCALE, LEG

U = SCALE; I = SK.idx; TAU = 2 * np.pi
TAIL_C = (0.47, -0.385)                       # (y, z) centre of the tail curl, model units
TAIL_PHI0 = float(np.arctan2(0.41 - TAIL_C[0], -0.30 - TAIL_C[1]))   # direction of the tail root
SEGS = {'FL': ('Shoulder_L', 'UpperArm_L', 'Forearm_L', 'Paw_FL'), 'FR': ('Shoulder_R', 'UpperArm_R', 'Forearm_R', 'Paw_FR'),
        'BL': ('Hip_L', 'Thigh_L', 'Shin_L', 'Paw_BL'), 'BR': ('Hip_R', 'Thigh_R', 'Shin_R', 'Paw_BR')}

def box(x, y, z, xr, yr, zr):
    return (x >= xr[0]) & (x <= xr[1]) & (y >= yr[0]) & (y <= yr[1]) & (z >= zr[0]) & (z <= zr[1])

def compute(mesh, smooth_iters=10):
    inv, idx = mesh['inv'], mesh['idx']; n = inv.max() + 1
    Pw = np.zeros((n, 3)); Pw[inv] = mesh['pos']; src = Pw / U; x, y, z = src.T; ax = np.abs(x)
    J = len(SK.names); Wt = np.zeros((n, J))
    # ---- tail (fur): the bushy tail curls up over itself, so it is parameterised by the sweep angle around the curl
    # centre instead of the closest point on the bone chain (closest-point jumps between the inner and outer coil)
    tail = (z < -0.315) & (y > 0.26)
    tb = ['Tail_01', 'Tail_02', 'Tail_03', 'Tail_04']
    def sweep(yy, zz): return np.mod(TAIL_PHI0 - np.arctan2(yy - TAIL_C[0], zz - TAIL_C[1]), TAU)
    sv = sweep(y[tail], z[tail]); sv = np.where(sv > 5.6, 0.0, sv)
    knots = [float(sweep(SK.head[I[b]][1] / U, SK.head[I[b]][2] / U)) for b in tb[1:]]
    tw = chain_weights(sv, [0.25] + knots, [0.25, 0.35, 0.35, 0.35])
    # ---- legs: nearest column below the body
    keys = list(LEG); col = []
    for k in keys:
        a = np.array(LEG[k])
        d = np.min([seg_dist(np.c_[x, y, z], a[i], a[i + 1])[0] for i in (1, 2, 3)], 0)
        col.append(d)
    col = np.array(col).T; near = np.argmin(col, 1); dn = col[np.arange(n), near]
    leg = {}; skirt = {}
    for i, k in enumerate(keys):
        sg = 1 if k[1] == 'L' else -1
        leg[k] = (near == i) & (np.sign(x) == sg) & (y < 0.31) & (dn < np.where(y < 0.10, 0.12, np.where((k[0] == 'B') & (y < 0.245), 0.125, 0.075))) & ~tail
        skirt[k] = (near == i) & (np.sign(x) == sg) & (y < 0.34) & (dn < 0.14) & ~tail
    anyleg = np.any([leg[k] for k in keys], 0)
    # ---- head / neck surface
    d = 0.55 * (y - 0.45) + 0.83 * (z - 0.305)
    h = ss((d + 0.025) / 0.07) * (y > 0.33)
    jaw = (z > 0.36) & (y < 0.425 + 0.25 * (z - 0.40)) & (y > 0.33) & (ax < 0.10)
    jw = ss((z - 0.37) / 0.05) * (1 - ss((y - (0.415 + 0.25 * (z - 0.40))) / 0.02))
    ears = {}
    for e in ('Ear_L', 'Ear_R'):
        dd, t = seg_dist(src, SK.head[I[e]] / U, SK.tail[I[e]] / U)
        sg = 1 if e[-1] == 'L' else -1
        ears[e] = (dd < 0.07) & (y > 0.56) & (sg * x > 0.0), t
    goggles = (h > 0.5) & (y > 0.48) & (y < 0.60) & (z > 0.28) & ~ears['Ear_L'][0] & ~ears['Ear_R'][0]
    # ---- torso bands
    torso = ~tail
    bw = chain_weights(z, [-0.13, 0.08], [0.09, 0.09])
    neckf = ss((z - 0.20) / 0.10) * ss((y - 0.30) / 0.08)
    for b, nm in enumerate(['Pelvis', 'Spine_Mid', 'Chest']):
        Wt[torso, I[nm]] = bw[torso, b] * (1 - neckf[torso])
    Wt[torso, I['Neck']] = neckf[torso]
    Wt = Wt * (1 - h)[:, None]; Wt[:, I['Head']] += h
    Wt[jaw] = 0; Wt[jaw, I['Jaw']] = jw[jaw]; Wt[jaw, I['Head']] = 1 - jw[jaw]
    for e, (m, t) in ears.items():
        fe = ss((t[m] - 0.10) / 0.30); Wt[m] = 0; Wt[m, I[e]] = fe; Wt[m, I['Head']] = 1 - fe
    Wt[goggles] = 0; Wt[goggles, I['Head']] = 1
    Wt[tail] = 0
    for b, nm in enumerate(['Pelvis'] + tb): Wt[tail, I[nm]] = tw[:, b]
    # ---- legs: torso -> girdle -> upper -> lower -> paw by height along each column
    for k in keys:
        g, u, l, e = SEGS[k]; a = np.array(LEG[k]); m = leg[k]; yy = y[m]
        share = 1 - ss((yy - 0.27) / 0.05)
        cw = chain_weights(yy, [a[3][1] - 0.01, a[2][1]], [0.012, 0.03])     # paw | lower | upper (low -> high)
        row = np.zeros((m.sum(), J)); row[:, I[e]] = cw[:, 0]; row[:, I[l]] = cw[:, 1]; row[:, I[u]] = cw[:, 2]
        Wt[m] = row * share[:, None] + Wt[m] * (1 - share[:, None])
    # ---- scrap armour: rigid boxes
    pieces = []
    def piece(mask, bone):
        mask = mask & ~anyleg & ~tail
        if mask.any(): Wt[mask] = 0; Wt[mask, I[bone]] = 1; pieces.append((mask, bone))
    piece(box(x, y, z, (-0.16, 0.16), (0.44, 0.60), (-0.07, 0.16)) & (y > 0.44 + 0.0 * z), 'Spine_Mid')   # exhaust pipes
    piece(box(ax, y, z, (0.125, 0.30), (0.29, 0.44), (-0.04, 0.13)), 'Spine_Mid')                          # blue plates
    piece(box(ax, y, z, (0.115, 0.30), (0.26, 0.43), (0.135, 0.26)), 'Chest')                               # shoulder plates
    piece(box(ax, y, z, (0.135, 0.30), (0.20, 0.42), (-0.25, -0.05)), 'Pelvis')                             # gear discs
    piece(box(x, y, z, (-0.10, 0.10), (0.31, 0.46), (-0.33, -0.17)) & ~(z < -0.315), 'Pelvis')           # rear pipe
    cuffs = {}
    for k in keys:
        a = np.array(LEG[k]); m = leg[k] & (y > a[3][1] + 0.02) & (y < a[3][1] + 0.075)
        cuffs[k] = m
    Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
    allow = Wt > 0
    for nm in ['Pelvis', 'Spine_Mid', 'Chest', 'Neck', 'Head']:
        allow[torso & (~anyleg | (y > 0.24)), I[nm]] = True
    for k in keys:
        g, u, l, e = SEGS[k]
        allow[skirt[k] & ~leg[k], I[g]] = True; allow[skirt[k] & ~leg[k], I[u]] = True
        for b in SEGS[k]: allow[:, I[b]] &= skirt[k] | (Wt[:, I[b]] > 0)
    locked = goggles.copy()
    for m, _ in pieces: locked |= m
    for k in keys:
        a = np.array(LEG[k]); locked |= leg[k] & (y < a[3][1] - 0.012)
    Wt = smooth_masked(Wt, adjacency(inv, idx), allow, locked, smooth_iters)
    Wt = rigidify(Wt, [cuffs[k] for k in keys if cuffs[k].any()])
    joints, wv = finalize(Wt)
    armour = np.any([m for m, _ in pieces], 0) | goggles
    paws = {k: leg[k] & (y < np.array(LEG[k])[3][1] - 0.012) for k in keys}
    regions = dict(tail=tail, head=(h > 0.5) & ~armour, jaw=jaw, ear_L=ears['Ear_L'][0], ear_R=ears['Ear_R'][0], armour=armour,
                   body=torso & (h <= 0.5) & ~armour,
                   **{'paw_' + k: paws[k] for k in keys}, **{'cuff_' + k: cuffs[k] for k in keys},
                   **{'leg_' + k: leg[k] & ~paws[k] & ~cuffs[k] for k in keys})
    return joints[inv], wv[inv].astype(np.float32), dict(regions=regions, Wfull=Wt)
