"""M008 skin weights — jelly rules.
Rigid: pot lid (Lid), the face (one uniform weight set), each embedded junk piece (rigidified on its local jelly weights).
Soft: dome on Base/Body/Top height bands + four radial bulge bones in the belly band; puddle on Base + Rim."""
import io, colorsys
import numpy as np
from PIL import Image
from starwish_rig.mathx import ss
from starwish_rig.skinning import chain_weights, adjacency, smooth_masked, finalize, rigidify, pieces
from .config import SK, SCALE, CX as C_X, CZ as C_Z, LID_PLANE

U = SCALE; I = SK.idx

def hsv_of(mesh, n):
    tex = np.asarray(Image.open(io.BytesIO(mesh['images'][0][2])).convert('RGB'), float) / 255
    H, W = tex.shape[:2]; uv = mesh['uv']
    col = tex[np.clip((uv[:, 1] * H).astype(int), 0, H - 1), np.clip((uv[:, 0] * W).astype(int), 0, W - 1)]
    hsv = np.zeros((n, 3)); hsv[mesh['inv']] = np.array([colorsys.rgb_to_hsv(*c) for c in col]); return hsv

def compute(mesh, smooth_iters=8):
    inv, idx = mesh['inv'], mesh['idx']; n = inv.max() + 1
    Pw = np.zeros((n, 3)); Pw[inv] = mesh['pos']; src = Pw / U; x, y, z = src.T
    h, s, v = hsv_of(mesh, n).T
    purple = (h > 0.66) & (h < 0.95) & (s > 0.2)
    r = np.hypot(x, z); az = np.arctan2(x, z)
    J = len(SK.names); Wt = np.zeros((n, J))
    # lid: slab around the fitted lid plane (measured: centre / normal in the raw rotated frame, see config.LID_PLANE)
    d = (src + np.array([C_X, 0, C_Z]) - LID_PLANE[:3]) @ LID_PLANE[3:]
    rr = np.linalg.norm((src + np.array([C_X, 0, C_Z]) - LID_PLANE[:3]) - np.outer(d, LID_PLANE[3:]), axis=1)
    lid = (d > -0.10) & (d < 0.075) & (rr < 0.245) & (~purple | (d > -0.06) | (v < 0.3))    # dark = the hole under the lid
    face = (z > 0.20) & (y > 0.17) & (y < 0.36) & (np.abs(x) < 0.21) & (np.abs(az) < 0.62) & ~lid
    junk = ~purple & ~lid & ~face & (y < 0.24)
    puddle = (y < 0.075) & (r > 0.30) & ~junk
    # dome bands
    bw = chain_weights(y, [0.10, 0.30], [0.06, 0.09])
    Wt[:, I['Base']] = bw[:, 0]; Wt[:, I['Body']] = bw[:, 1]; Wt[:, I['Top']] = bw[:, 2]
    # radial bulges in the belly band (y 0.08..0.34), proportional to how far out the vertex sits
    band = ss((y - 0.05) / 0.10) * (1 - ss((y - 0.26) / 0.12)) * np.clip(r / 0.32, 0, 1) ** 1.5
    dirs = {'Bulge_F': 0.0, 'Bulge_L': np.pi / 2, 'Bulge_B': np.pi, 'Bulge_R': -np.pi / 2}
    for nm, a in dirs.items():
        d = np.abs((az - a + np.pi) % (2 * np.pi) - np.pi)
        wa = np.clip(1 - d / (np.pi / 2), 0, 1) ** 2
        Wt[:, I[nm]] = 0.55 * band * wa
    # puddle: rim spreads outwards with the Rim bone, the inner part stays on Base
    pr = ss((r - 0.30) / 0.15)
    Wt[puddle] = 0; Wt[puddle, I['Base']] = 1 - 0.6 * pr[puddle]; Wt[puddle, I['Rim']] = 0.6 * pr[puddle]
    Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
    allow = Wt > 0
    allow[:, I['Lid']] = False
    allow[:, I['Rim']] &= (y < 0.12)
    Wt[lid] = 0; Wt[lid, I['Lid']] = 1
    Wt = smooth_masked(Wt, adjacency(inv, idx), allow | (lid[:, None] & (Wt > 0)), lid, smooth_iters)
    # face: one uniform weight set (the jelly bones only translate, so uniform weights = the face moves rigidly)
    # taken from the smoothed field, so its neighbours are already close to it -> no seam around the face
    groups = pieces(junk, inv, idx, 8)
    Wt = rigidify(Wt, [face])                                     # uniform face weights, then feather its surroundings
    Lp = adjacency(inv, idx)
    allow2 = np.ones_like(allow); allow2[:, I['Lid']] = lid; allow2[:, I['Rim']] = y < 0.12; allow2[puddle] = allow[puddle]; allow2[:, I['Top']] &= y > 0.12
    Wt = smooth_masked(Wt, Lp, allow2, lid | face, 12)
    Wt = rigidify(Wt, groups)
    joints, wv = finalize(Wt)
    regions = dict(lid=lid, face=face, junk=junk, puddle=puddle, dome=~(lid | face | junk | puddle))
    return joints[inv], wv[inv].astype(np.float32), dict(regions=regions)

def post(mesh, J, W, info):
    """the lid rim is welded to the jelly under it: split it off so no triangle bridges lid and dome (lid can fly off)."""
    from starwish_rig.skinning import split_rigid
    mesh, J, W, nd = split_rigid(mesh, J, W, SK.idx['Lid'])
    info['split_lid_vertices'] = nd
    return mesh, J, W, info
