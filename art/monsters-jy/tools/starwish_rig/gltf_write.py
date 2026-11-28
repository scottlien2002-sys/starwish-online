"""GLB writer for a skinned monster: 1 mesh, 1 skin, N baked animations.
HQ  : float attributes, source textures copied byte-for-byte, float animation keys.
Lite: KHR_mesh_quantization (int16 positions with dequantisation folded into inverseBindMatrices,
      int8 normals, uint16 UVs), uint8 weights, int16 rotation keys, resized JPEG textures."""
import json, struct, io
import numpy as np
from PIL import Image

class GLB:
    def __init__(self, generator):
        self.j = {'asset': {'version': '2.0', 'generator': generator}, 'scene': 0, 'scenes': [{'nodes': []}],
                  'nodes': [], 'meshes': [], 'materials': [], 'textures': [], 'images': [], 'samplers': [],
                  'skins': [], 'animations': [], 'accessors': [], 'bufferViews': [], 'buffers': []}
        self.bin = bytearray()
    def view(self, data, target=None, stride=None):
        while len(self.bin) % 4: self.bin.append(0)
        bv = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target: bv['target'] = target
        if stride: bv['byteStride'] = stride
        self.bin += data; self.j['bufferViews'].append(bv); return len(self.j['bufferViews']) - 1
    def acc(self, arr, ctype, typ, target=None, normalized=False, minmax=False):
        arr = np.ascontiguousarray(arr); count = arr.shape[0]
        ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[typ]
        dt = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[ctype]
        a2 = arr.reshape(count, ncomp).astype(dt); stride = None
        if target == 34962 and (a2.itemsize * ncomp) % 4:       # vertex elements must be 4-byte aligned
            esize = a2.itemsize * ncomp; pad = 4 - esize % 4
            buf = np.zeros((count, esize + pad), np.uint8); buf[:, :esize] = a2.view(np.uint8).reshape(count, esize)
            data = buf.tobytes(); stride = esize + pad
        else:
            data = a2.tobytes()
        a = {'bufferView': self.view(data, target, stride), 'componentType': ctype, 'count': count, 'type': typ}
        if normalized: a['normalized'] = True
        if minmax:
            a['min'] = [float(x) if ctype == 5126 else int(x) for x in a2.min(0)]
            a['max'] = [float(x) if ctype == 5126 else int(x) for x in a2.max(0)]
        self.j['accessors'].append(a); return len(self.j['accessors']) - 1
    def write(self, path):
        while len(self.bin) % 4: self.bin.append(0)
        self.j['buffers'] = [{'byteLength': len(self.bin)}]
        for k in ['samplers', 'textures', 'images', 'skins', 'animations', 'materials']:
            if not self.j[k]: del self.j[k]
        js = json.dumps(self.j, separators=(',', ':'), ensure_ascii=False).encode()
        js += b' ' * ((4 - len(js) % 4) % 4)
        total = 28 + len(js) + len(self.bin)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, total))
            f.write(struct.pack('<I4s', len(js), b'JSON')); f.write(js)
            f.write(struct.pack('<I4s', len(self.bin), b'BIN\x00')); f.write(self.bin)
        return total

LITE_TEX = {0: (1024, 88), 1: (512, 85), 2: (1024, 92)}   # BaseColor, ORM, Normal (size, JPEG quality)

def textures(images, lite, lite_tex=LITE_TEX):
    out = []
    for i, (name, mime, data) in enumerate(images):
        if not lite: out.append((name, mime, data)); continue
        size, qual = lite_tex.get(i, (1024, 88))
        im = Image.open(io.BytesIO(data)).convert('RGB').resize((size, size), Image.LANCZOS)
        b = io.BytesIO(); im.save(b, 'JPEG', quality=qual, optimize=True, subsampling=2 if i == 0 else 0)
        out.append((name, 'image/jpeg', b.getvalue()))
    return out

def write_skinned_glb(path, sk, mesh, joints, weights, clips, *, lite, root_name, mesh_name, material_name,
                      translated, extras, generator='starwish_rig'):
    """clips: ordered dict name -> (times, rots[T,J,4], poss[T,J,3]); translated: joint names with translation keys."""
    g = GLB(generator); j = g.j; nj = len(sk.names)
    j['nodes'].append({'name': root_name, 'children': [], 'extras': extras})
    jn = {}
    for i in range(nj):
        n = {'name': sk.names[i]}
        if np.linalg.norm(sk.rest_lpos[i]) > 0: n['translation'] = [float(x) for x in sk.rest_lpos[i]]
        if abs(sk.rest_lrot[i][3] - 1) > 1e-9: n['rotation'] = [float(x) for x in sk.rest_lrot[i]]
        j['nodes'].append(n); jn[i] = len(j['nodes']) - 1
    for i in range(nj):
        p = sk.parent[i]
        (j['nodes'][0]['children'] if p < 0 else j['nodes'][jn[p]].setdefault('children', [])).append(jn[i])
    mesh_node = len(j['nodes']); j['nodes'].append({'name': mesh_name, 'mesh': 0, 'skin': 0})
    j['scenes'][0]['nodes'] = [0, mesh_node]          # skinned mesh at scene root (no NODE_SKINNED_MESH_NON_ROOT)
    pos = mesh['pos'].astype(np.float64); nrm = mesh['nrm']; uv = mesh['uv']; idx = mesh['idx']
    IB = sk.inverse_bind(); A = {}
    if not lite:
        A['POSITION'] = g.acc(pos, 5126, 'VEC3', 34962, minmax=True)
        A['NORMAL'] = g.acc(nrm, 5126, 'VEC3', 34962)
        A['TEXCOORD_0'] = g.acc(uv, 5126, 'VEC2', 34962)
        A['JOINTS_0'] = g.acc(joints, 5121 if nj < 256 else 5123, 'VEC4', 34962)
        A['WEIGHTS_0'] = g.acc(weights, 5126, 'VEC4', 34962)
    else:
        lo, hi = pos.min(0), pos.max(0); sc = (hi - lo).max() / 2.0; ctr = (hi + lo) / 2
        qpos = np.round((pos - ctr) / sc * 32767).clip(-32767, 32767).astype(np.int16)
        D = np.eye(4); D[:3, :3] *= sc; D[:3, 3] = ctr
        IB = np.array([ib @ D for ib in IB])                  # dequantisation folded into the IBMs
        A['POSITION'] = g.acc(qpos, 5122, 'VEC3', 34962, normalized=True, minmax=True)
        qn = np.round(nrm / np.linalg.norm(nrm, axis=1, keepdims=True) * 127).clip(-127, 127).astype(np.int8)
        A['NORMAL'] = g.acc(qn, 5120, 'VEC3', 34962, normalized=True)
        A['TEXCOORD_0'] = g.acc(np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16), 5123, 'VEC2', 34962, normalized=True)
        A['JOINTS_0'] = g.acc(joints, 5121 if nj < 256 else 5123, 'VEC4', 34962)
        qw = np.round(weights * 255).astype(np.int32); qw[:, 0] += 255 - qw.sum(1)
        A['WEIGHTS_0'] = g.acc(qw.astype(np.uint8), 5121, 'VEC4', 34962, normalized=True)
        j['extensionsUsed'] = ['KHR_mesh_quantization']; j['extensionsRequired'] = ['KHR_mesh_quantization']
    ind = g.acc(idx.astype(np.uint16 if idx.max() < 65535 else np.uint32), 5123 if idx.max() < 65535 else 5125, 'SCALAR', 34963)
    j['meshes'].append({'name': mesh_name, 'primitives': [{'attributes': A, 'indices': ind, 'material': 0}]})
    j['samplers'].append({'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497})
    for name, mime, data in textures(mesh['images'], lite):
        j['images'].append({'name': name, 'mimeType': mime, 'bufferView': g.view(data)})
        j['textures'].append({'source': len(j['images']) - 1, 'sampler': 0})
    mat = json.loads(json.dumps(mesh['material'])); mat['name'] = material_name; j['materials'].append(mat)
    ibm = g.acc(np.array([b.T.reshape(16) for b in IB]), 5126, 'MAT4')
    j['skins'].append({'name': root_name + '_Skin', 'inverseBindMatrices': ibm,
                       'joints': [jn[i] for i in range(nj)], 'skeleton': jn[0]})
    tr = [sk.idx[n] for n in translated]
    for name, (times, rots, poss) in clips.items():
        tacc = g.acc(times.astype(np.float32), 5126, 'SCALAR', minmax=True)
        S, C = [], []
        for i in range(nj):
            r = rots[:, i, :]
            racc = g.acc(np.round(r * 32767).astype(np.int16), 5122, 'VEC4', normalized=True) if lite \
                else g.acc(r.astype(np.float32), 5126, 'VEC4')
            S.append({'input': tacc, 'output': racc, 'interpolation': 'LINEAR'})
            C.append({'sampler': len(S) - 1, 'target': {'node': jn[i], 'path': 'rotation'}})
            if i in tr:
                S.append({'input': tacc, 'output': g.acc(poss[:, i, :].astype(np.float32), 5126, 'VEC3'), 'interpolation': 'LINEAR'})
                C.append({'sampler': len(S) - 1, 'target': {'node': jn[i], 'path': 'translation'}})
        j['animations'].append({'name': name, 'samplers': S, 'channels': C})
    return g.write(path)
