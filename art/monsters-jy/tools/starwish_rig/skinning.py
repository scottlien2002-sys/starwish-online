"""Skin-weight building blocks + linear blend skinning. Species rules live in each monster's config."""
import numpy as np
from scipy.sparse import coo_matrix, diags
from .mathx import ss

def seg_dist(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1), t

def polyline_param(P, pts, extend_start=False):
    """closest arc-length parameter of points P on a polyline (optionally extended before its start)."""
    seglen = np.linalg.norm(np.diff(pts, axis=0), axis=1); cum = np.r_[0, np.cumsum(seglen)]
    best = np.full(len(P), np.inf); s = np.zeros(len(P))
    for i in range(len(pts) - 1):
        d, t = seg_dist(P, pts[i], pts[i + 1])
        if i == 0 and extend_start:
            ab = pts[1] - pts[0]; tt = ((P - pts[0]) @ ab) / (ab @ ab); neg = tt < 0
            t = np.where(neg, tt, t); d = np.where(neg, np.linalg.norm(P - (pts[0] + tt[:, None] * ab), axis=1), d)
        b = d < best; best[b] = d[b]; s[b] = cum[i] + t[b] * seglen[i]
    return s, best, cum

def chain_weights(s, knots, half):
    """partition of unity over len(knots)+1 bones along parameter s with smoothstep blends at the knots."""
    nb = len(knots) + 1; w = np.zeros((len(s), nb))
    up = [ss((s - (k - h)) / (2 * h)) for k, h in zip(knots, half)]
    for b in range(nb):
        w[:, b] = (up[b - 1] if b > 0 else 1.0) * ((1 - up[b]) if b < nb - 1 else 1.0)
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)

def adjacency(inv, idx):
    n = inv.max() + 1; t3 = inv[idx.reshape(-1, 3)]
    e = np.r_[t3[:, [0, 1]], t3[:, [1, 2]], t3[:, [2, 0]]]
    A = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    A = ((A + A.T) > 0).astype(float)
    return diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A

def smooth_masked(Wt, Lp, allow, locked, iters):
    """Laplacian smoothing that never gives a bone to a vertex where `allow` is False."""
    W0 = Wt.copy()
    for _ in range(iters):
        Ws = np.where(allow, 0.5 * Wt + 0.5 * (Lp @ Wt), 0)
        Ws[locked] = W0[locked]
        Wt = Ws / np.maximum(Ws.sum(1, keepdims=True), 1e-9)
    return Wt

def finalize(Wt, max_infl=4, min_w=0.015):
    """top-N influences, drop tiny weights, normalise and quantise to 8 bits (sum exactly 255/255)."""
    order = np.argsort(-Wt, axis=1)[:, :max_infl]
    wv = np.take_along_axis(Wt, order, 1); wv[wv < min_w] = 0; wv /= wv.sum(1, keepdims=True)
    q = np.round(wv * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    wv = q / 255.0; joints = order.astype(np.uint16); joints[wv == 0] = 0
    return joints, wv

def lbs(pos, nrm, joints, weights, Wpose, invbind):
    S = Wpose @ invbind
    M = np.einsum('vk,vkab->vab', weights, S[joints])
    p = np.einsum('vab,vb->va', M[:, :3, :3], pos) + M[:, :3, 3]
    n = np.einsum('vab,vb->va', M[:, :3, :3], nrm); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    return p, n

def rigidify(Wt, mask_groups):
    """make each vertex group move as one rigid piece: every vertex gets the group's mean weights.
    Use for hard ornaments (stars, crystals, buckles) sitting on a deforming surface."""
    for m in mask_groups:
        if m.any(): Wt[m] = Wt[m].mean(0)
    return Wt

def pieces(mask, inv, idx, min_size=1):
    """connected pieces (on the welded surface) of a per-welded-vertex mask -> list of welded masks"""
    from scipy.sparse.csgraph import connected_components
    n = inv.max() + 1; t = inv[idx.reshape(-1, 3)]
    e = np.r_[t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]; e = e[mask[e[:, 0]] & mask[e[:, 1]]]
    k, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)), directed=False)
    out = []
    for i in np.unique(lab[mask]):
        m = mask & (lab == i)
        if m.sum() >= min_size: out.append(m)
    return out

def cape_weights(P, chains, top_y, hem_y, attach_bone_weights, centre=(0.0, 0.0), blend_top=0.25):
    """Weights for a hanging cape/skirt. chains: list of (azimuth_deg, [bone_idx_upper, bone_idx_lower]) where
    azimuth is measured around +Y from +Z (front) towards +X (left): 90 = left side, 180 = back, -90 = right.
    s = 0 at the attachment line (top_y) .. 1 at the hem; the top `blend_top` stays on attach_bone_weights
    (rows given per vertex), the rest is shared between neighbouring chains by azimuth and along each chain by s.
    Returns dense (n, J) contributions to add (rows sum to 1)."""
    n = len(P); J = attach_bone_weights.shape[1]
    az = np.degrees(np.arctan2(P[:, 0] - centre[0], P[:, 2] - centre[1]))
    s = np.clip((top_y - P[:, 1]) / (top_y - hem_y), 0, 1)
    angs = np.array([c[0] for c in chains], float)
    d = np.abs((az[:, None] - angs[None, :] + 180) % 360 - 180)            # angular distance to each chain
    wa = np.maximum(0, 1 - d / 95.0) ** 2; wa /= np.maximum(wa.sum(1, keepdims=True), 1e-9)
    hang = ss((s - blend_top * 0.4) / blend_top)                            # 0 at the shoulders -> 1 below
    out = attach_bone_weights * (1 - hang)[:, None]
    for k, (a, bones) in enumerate(chains):
        seg = ss((s - 0.55) / 0.3)                                          # upper -> lower cape segment
        out[:, bones[0]] += wa[:, k] * hang * (1 - seg)
        out[:, bones[1]] += wa[:, k] * hang * seg
    return out

def split_rigid(mesh, J, W, bone, thr=0.5):
    """Detach a rigid part that the source mesh fuses to its neighbours (e.g. a weapon whose shaft is welded to a robe).
    Every triangle is assigned to the side (part / rest) of the majority of its vertices; a vertex used by triangles of
    the other side gets a duplicate carrying that side's weights. Triangles therefore never span the part and the body,
    so nothing stretches when the part moves; at the bind pose the surface is unchanged (duplicates are coincident,
    same UV / normal). Returns (mesh', J', W', n_dup). Vertex order of the original vertices is preserved."""
    bones = [bone] if np.isscalar(bone) else list(bone)                 # bones that move rigidly together (e.g. weapon + hand)
    ws = (W * np.isin(J, bones)).sum(1); part = ws >= thr
    bone = bones[0]
    tri = mesh['idx'].reshape(-1, 3).copy(); side = part[tri].sum(1) >= 2
    JJ, WW = list(J), list(W); dup = {}
    keys = ['pos', 'nrm', 'uv', 'inv', 'comp', 'src_pos']
    extra = {k: [] for k in keys}
    for f in range(len(tri)):
        for k in range(3):
            v = tri[f, k]
            if part[v] == side[f]: continue
            key = (int(v), bool(side[f]))
            if key not in dup:
                nv = len(mesh['pos']) + len(dup); dup[key] = nv
                for kk in keys: extra[kk].append(mesh[kk][v])
                if side[f]:
                    o = [u for u in tri[f] if part[u]]                 # copy the weights of the triangle's part-side vertex
                    jj, wv = J[o[0]].copy(), W[o[0]].copy()
                else:                                   # take the weights of the triangle's body-side vertices
                    o = [u for u in tri[f] if not part[u]]
                    jj, wv = J[o[0]].copy(), W[o[0]].copy()
                JJ.append(jj); WW.append(wv)
            tri[f, k] = dup[key]
    out = dict(mesh)
    for kk in keys:
        if extra[kk]: out[kk] = np.concatenate([mesh[kk], np.array(extra[kk], dtype=mesh[kk].dtype)])
    out['idx'] = tri.reshape(-1).astype(mesh['idx'].dtype)
    return out, np.array(JJ, J.dtype), np.array(WW, W.dtype), len(dup)
