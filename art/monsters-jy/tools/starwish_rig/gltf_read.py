"""Independent GLB reader/checker (shares no code with gltf_write). Independent GLB check: parses the written file from bytes (no shared code with the writer except the
reference rig used for comparison), validates glTF 2.0 structure rules relevant to this asset, evaluates
the animations itself (node TRS + LINEAR/slerp sampling + skinning from the file's IBMs) and compares
against the reference pose evaluator. Not a replacement for Khronos glTF-Validator or Babylon.js."""
import json, struct, io, hashlib
import numpy as np
from PIL import Image

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def parse(path):
    b = open(path, 'rb').read()
    errs = []
    magic, ver, length = struct.unpack('<4sII', b[:12])
    if magic != b'glTF' or ver != 2: errs.append('bad header')
    if length != len(b): errs.append('length mismatch %d vs %d' % (length, len(b)))
    jl, jt = struct.unpack('<I4s', b[12:20])
    if jt != b'JSON' or jl % 4: errs.append('JSON chunk')
    j = json.loads(b[20:20 + jl])
    o = 20 + jl; bl, bt = struct.unpack('<I4s', b[o:o + 8])
    if bt != b'BIN\x00' or bl % 4: errs.append('BIN chunk')
    binb = b[o + 8:o + 8 + bl]
    if j['buffers'][0]['byteLength'] > len(binb): errs.append('buffer too short')
    return j, binb, errs, len(b)

def read_acc(j, binb, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); n = NC[a['type']]
    stride = bv.get('byteStride', dt.itemsize * n)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    need = stride * (a['count'] - 1) + dt.itemsize * n
    assert off + need <= bv.get('byteOffset', 0) + bv['byteLength'], 'accessor %d out of view' % i
    raw = np.frombuffer(binb, np.uint8, count=stride * a['count'] - (stride - dt.itemsize * n), offset=off)
    raw = np.lib.stride_tricks.as_strided(np.frombuffer(binb, dt, offset=off, count=(stride * (a['count'] - 1)) // dt.itemsize + n),
                                          shape=(a['count'], n), strides=(stride, dt.itemsize)).copy()
    x = raw.astype(np.float64)
    if a.get('normalized'):
        x = {np.int8: lambda v: np.maximum(v / 127, -1), np.uint8: lambda v: v / 255, np.int16: lambda v: np.maximum(v / 32767, -1),
             np.uint16: lambda v: v / 65535}[CT[a['componentType']]](x)
    return x, raw

def q2m(q):
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                     [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

def slerp(a, b, u):
    d = np.dot(a, b)
    if d < 0: b = -b; d = -d
    if d > 0.9995: r = a + u * (b - a); return r / np.linalg.norm(r)
    th = np.arccos(d); return (np.sin((1 - u) * th) * a + np.sin(u * th) * b) / np.sin(th)

def sample(times, vals, t, rot):
    if t <= times[0]: return vals[0]
    if t >= times[-1]: return vals[-1]
    k = np.searchsorted(times, t) - 1; u = (t - times[k]) / (times[k + 1] - times[k])
    return slerp(vals[k], vals[k + 1], u) if rot else vals[k] * (1 - u) + vals[k + 1] * u

def check(path):
    j, binb, errs, size = parse(path)
    warn = []
    used = set(j.get('extensionsUsed', [])); req = set(j.get('extensionsRequired', []))
    if not req <= used: errs.append('extensionsRequired not subset of extensionsUsed')
    # bufferViews / alignment
    for i, bv in enumerate(j['bufferViews']):
        if bv.get('byteOffset', 0) + bv['byteLength'] > len(binb): errs.append('bufferView %d out of buffer' % i)
        if bv.get('target') == 34962 and bv.get('byteOffset', 0) % 4: errs.append('vertex view %d misaligned' % i)
        if 'byteStride' in bv and (bv['byteStride'] % 4 or not 4 <= bv['byteStride'] <= 252): errs.append('stride %d' % i)
    for i, a in enumerate(j['accessors']):
        try: read_acc(j, binb, i)
        except AssertionError as e: errs.append(str(e))
    # node graph
    parents = {}
    for i, n in enumerate(j['nodes']):
        for c in n.get('children', []):
            if c in parents: errs.append('node %d has two parents' % c)
            parents[c] = i
    for r in j['scenes'][0]['nodes']:
        if r in parents: errs.append('scene root %d has a parent' % r)
    prim = j['meshes'][0]['primitives'][0]; A = prim['attributes']
    mesh_nodes = [i for i, n in enumerate(j['nodes']) if 'mesh' in n]
    for mn in mesh_nodes:
        if mn in parents: warn.append('NODE_SKINNED_MESH_NON_ROOT on node %d' % mn)
    # attribute legality (core + KHR_mesh_quantization)
    legal = {'POSITION': {5126} | ({5120, 5121, 5122, 5123} if 'KHR_mesh_quantization' in used else set()),
             'NORMAL': {5126} | ({5120, 5122} if 'KHR_mesh_quantization' in used else set()),
             'TEXCOORD_0': {5126, 5121, 5123} | ({5120, 5122} if 'KHR_mesh_quantization' in used else set()),
             'JOINTS_0': {5121, 5123}, 'WEIGHTS_0': {5126, 5121, 5123}}
    for k, ai in A.items():
        if j['accessors'][ai]['componentType'] not in legal[k]: errs.append('illegal componentType for ' + k)
    pa = j['accessors'][A['POSITION']]
    if 'min' not in pa or 'max' not in pa: errs.append('POSITION min/max missing')
    P, Praw = read_acc(j, binb, A['POSITION'])
    if not (np.allclose(Praw.min(0), pa['min']) and np.allclose(Praw.max(0), pa['max'])): errs.append('POSITION min/max wrong')
    N, _ = read_acc(j, binb, A['NORMAL']); UV, _ = read_acc(j, binb, A['TEXCOORD_0'])
    JN, _ = read_acc(j, binb, A['JOINTS_0']); WT, _ = read_acc(j, binb, A['WEIGHTS_0'])
    IDXS, _ = read_acc(j, binb, prim['indices']); IDXS = IDXS.astype(int).ravel()
    nv = len(P)
    if IDXS.max() >= nv: errs.append('index out of range')
    skin = j['skins'][0]; joints = skin['joints']; nj = len(joints)
    if JN.max() >= nj: errs.append('joint index out of range')
    wsum = WT.sum(1)
    if np.abs(wsum - 1).max() > 2e-3: errs.append('weights not normalised (max err %.4f)' % np.abs(wsum - 1).max())
    infl = (WT > 0).sum(1)
    # joints referenced with zero weight must still be valid; same joint twice with weight > 0?
    dup = sum(len(set(JN[v][WT[v] > 0])) != (WT[v] > 0).sum() for v in range(nv))
    if dup: errs.append('%d vertices reference the same joint twice' % dup)
    IBM, _ = read_acc(j, binb, skin['inverseBindMatrices'])
    IBM = IBM.reshape(-1, 4, 4).transpose(0, 2, 1)
    for k in range(nj):
        if abs(IBM[k][3] - [0, 0, 0, 1]).max() > 1e-6: errs.append('IBM %d last row' % k)
    # images
    img_info = []
    for im in j['images']:
        bv = j['bufferViews'][im['bufferView']]
        data = binb[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
        I = Image.open(io.BytesIO(data)); I.load()
        img_info.append((im['name'][:10], im['mimeType'], I.size, len(data), hashlib.sha256(data).hexdigest()[:12]))
    # animations
    anims = {}
    for a in j['animations']:
        tmax = 0; nch = len(a['channels']); bad_q = 0
        for ch in a['channels']:
            s = a['samplers'][ch['sampler']]
            T, _ = read_acc(j, binb, s['input']); T = T.ravel()
            if np.any(np.diff(T) <= 0): errs.append('non-increasing times in ' + a['name'])
            ia = j['accessors'][s['input']]
            if 'min' not in ia: errs.append('anim input min/max missing')
            V, _ = read_acc(j, binb, s['output'])
            if len(V) != len(T): errs.append('sampler count mismatch')
            if ch['target']['path'] == 'rotation':
                bad_q += int((np.abs(np.linalg.norm(V, axis=1) - 1) > 2e-3).sum())
            tmax = max(tmax, T[-1])
        anims[a['name']] = dict(channels=nch, duration=round(float(tmax), 4), non_unit_quats=bad_q)
    return dict(j=j, binb=binb, errs=errs, warn=warn, size=size, P=P, N=N, UV=UV, JN=JN.astype(int), WT=WT, IDX=IDXS,
                IBM=IBM, joints=joints, infl_max=int(infl.max()), anims=anims, images=img_info)

def eval_pose(j, binb, anim_name, t):
    nodes = j['nodes']
    T = {i: np.array(n.get('translation', [0, 0, 0]), float) for i, n in enumerate(nodes)}
    R = {i: np.array(n.get('rotation', [0, 0, 0, 1]), float) for i, n in enumerate(nodes)}
    if anim_name:
        a = [x for x in j['animations'] if x['name'] == anim_name][0]
        for ch in a['channels']:
            s = a['samplers'][ch['sampler']]
            tt, _ = read_acc(j, binb, s['input']); vv, _ = read_acc(j, binb, s['output'])
            v = sample(tt.ravel(), vv, t, ch['target']['path'] == 'rotation')
            (R if ch['target']['path'] == 'rotation' else T)[ch['target']['node']] = v
    parents = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []): parents[c] = i
    W = {}
    def world(i):
        if i in W: return W[i]
        L = np.eye(4); L[:3, :3] = q2m(R[i]); L[:3, 3] = T[i]
        W[i] = world(parents[i]) @ L if i in parents else L
        return W[i]
    return world

def skin_file(c, world):
    Mj = np.array([world(n) for n in c['joints']]) @ c['IBM']
    M = np.einsum('vk,vkab->vab', c['WT'], Mj[c['JN']])
    return np.einsum('vab,vb->va', M[:, :3, :3], c['P']) + M[:, :3, 3]


def pose_skin(c, anim_name, t):
    """skinned positions of the file at time t of an animation (None = bind pose)"""
    return skin_file(c, eval_pose(c['j'], c['binb'], anim_name, t))

def clip_durations(c):
    return {a['name']: max(float(read_acc(c['j'], c['binb'], s['input'])[0].max()) for s in a['samplers'])
            for a in c['j']['animations']}
