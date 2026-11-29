"""Source model loading: meshopt/quantized or plain GLB -> canonical metres frame, welded topology, parts."""
import json, struct
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from . import meshopt

def load_source(path):
    """Single-primitive source GLB (Tripo/gltfpack style). Returns pos, nrm, uv, idx, images, material."""
    j, bin0 = meshopt.read_glb(path)
    if 'EXT_meshopt_compression' in j.get('extensionsUsed', []):
        f = meshopt.load_fox(path)            # generic for 1 mesh / POSITION+NORMAL+TEXCOORD_0 + indices
        return dict(pos=f['pos'], nrm=f['nrm'], uv=f['uv'], idx=f['idx'], images=f['images'],
                    material=j['materials'][0], json=j)
    return load_plain(path, j, bin0)

_CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
_NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def read_accessor(j, bin0, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
    dt = np.dtype(_CT[a['componentType']]); nc = _NC[a['type']]
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0); stride = v.get('byteStride', dt.itemsize * nc)
    raw = np.frombuffer(bin0, dtype=np.uint8, count=stride * (a['count'] - 1) + dt.itemsize * nc, offset=off)
    out = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], dt.itemsize * nc), strides=(stride, 1)).copy()
    return out.view(dt).reshape(a['count'], nc)

def load_plain(path, j, bin0):
    """Plain (uncompressed) single-primitive GLB, e.g. a Tripo auto-rig export. Uses the BIND pose
    vertex positions only; any skin/animation in the source is ignored (we build our own skeleton)."""
    pr = j['meshes'][0]['primitives'][0]; at = pr['attributes']
    pos = read_accessor(j, bin0, at['POSITION']).astype(np.float64)
    nrm = read_accessor(j, bin0, at['NORMAL']).astype(np.float32)
    uv = read_accessor(j, bin0, at['TEXCOORD_0']).astype(np.float32)
    idx = read_accessor(j, bin0, pr['indices']).ravel().astype(np.uint32) if 'indices' in pr else np.arange(len(pos), dtype=np.uint32)
    images = []
    for im in j.get('images', []):
        bv = j['bufferViews'][im['bufferView']]
        images.append((im.get('name', ''), im['mimeType'], bin0[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]))
    return dict(pos=pos, nrm=nrm, uv=uv, idx=idx, images=images, material=j['materials'][pr.get('material', 0)], json=j)

def weld(pos, idx, tol=1e-4):
    u, inv = np.unique(np.round(pos / tol).astype(np.int64), axis=0, return_inverse=True)
    inv = inv.ravel(); t = inv[idx.reshape(-1, 3)]; n = len(u)
    e = np.r_[t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]
    k, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)), directed=False)
    return inv, lab[inv], k

def canonical_rotation(source_forward, yaw_deg):
    """rotation taking the source model to glTF canonical (+Z forward, +Y up), then an extra yaw."""
    if source_forward == '+X':
        R0 = np.array([[0, 0, -1], [0, 1, 0], [1, 0, 0]], float)
    elif source_forward == '+Z':
        R0 = np.eye(3)
    elif source_forward == '-Z':
        R0 = np.diag([-1.0, 1, -1])
    elif source_forward == '-X':
        R0 = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], float)
    else:
        raise ValueError(source_forward)
    a = np.radians(yaw_deg); c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]) @ R0

def prepare(path, source_forward, yaw_deg, offset, scale):
    """offset is in the rotated source units (subtracted before scaling); scale -> metres."""
    s = load_source(path)
    R = canonical_rotation(source_forward, yaw_deg)
    pos = ((s['pos'] @ R.T) - np.asarray(offset)) * scale
    inv, comp, k = weld(s['pos'], s['idx'])
    return dict(pos=pos.astype(np.float32), nrm=(s['nrm'] @ R.T).astype(np.float32), uv=s['uv'], idx=s['idx'],
                inv=inv, comp=comp, ncomp=k, images=s['images'], material=s['material'], R=R,
                offset=np.asarray(offset, float), scale=scale, src_pos=s['pos'])
