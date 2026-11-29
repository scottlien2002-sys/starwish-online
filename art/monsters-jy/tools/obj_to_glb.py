"""Decimated OBJ (source frame) + the original GLB's textures/material -> plain single-primitive GLB (source frame).
Normals: area-weighted smooth normals on welded positions (UV seams do not split shading).
Textures resized here: HQ base 1024 / ORM 512 / normal 1024 (JPEG); the Lite GLB writer resizes again.
Usage: python3 obj_to_glb.py <obj> <source.glb> <out.glb>"""
import os, sys, io, json
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from starwish_rig.mesh import load_source
from starwish_rig.gltf_write import GLB

def read_obj(path):
    V, T, F = [], [], []
    for ln in open(path):
        if ln.startswith('v '): V.append([float(x) for x in ln.split()[1:4]])
        elif ln.startswith('vt '): T.append([float(x) for x in ln.split()[1:3]])
        elif ln.startswith('f '):
            F.append([tuple(int(a) - 1 for a in c.split('/')[:2]) for c in ln.split()[1:]])
    return np.array(V), np.array(T), F

def convert(obj, src_glb, out, tex=((1024, 90), (512, 88), (1024, 92))):
    V, T, F = read_obj(obj)
    corners = {}; pos, uv, idx = [], [], []
    for f in F:
        assert len(f) == 3
        for vi, ti in f:
            k = (vi, ti)
            if k not in corners:
                corners[k] = len(pos); pos.append(V[vi]); uv.append([T[ti][0], 1 - T[ti][1]])
            idx.append(corners[k])
    pos = np.array(pos); uv = np.array(uv, np.float32); idx = np.array(idx, np.uint32)
    vid = np.array([k[0] for k in sorted(corners, key=corners.get)])
    tri = idx.reshape(-1, 3); fn = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    acc = np.zeros((len(V), 3))
    for k in range(3): np.add.at(acc, vid[tri[:, k]], fn)
    nrm = acc[vid]; nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12
    s = load_source(src_glb)
    g = GLB('starwish_rig decimated source (Claude C)'); j = g.j
    A = {'POSITION': g.acc(pos.astype(np.float32), 5126, 'VEC3', 34962, minmax=True),
         'NORMAL': g.acc(nrm.astype(np.float32), 5126, 'VEC3', 34962), 'TEXCOORD_0': g.acc(uv, 5126, 'VEC2', 34962)}
    ind = g.acc(idx.astype(np.uint16 if idx.max() < 65535 else np.uint32), 5123 if idx.max() < 65535 else 5125, 'SCALAR', 34963)
    j['meshes'].append({'primitives': [{'attributes': A, 'indices': ind, 'material': 0}]})
    j['nodes'].append({'name': os.path.basename(out)[:-4], 'mesh': 0}); j['scenes'][0]['nodes'] = [0]
    j['samplers'].append({'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497})
    for i, (name, mime, data) in enumerate(s['images']):
        size, q = tex[i]
        im = Image.open(io.BytesIO(data)).convert('RGB').resize((size, size), Image.LANCZOS)
        b = io.BytesIO(); im.save(b, 'JPEG', quality=q, optimize=True, subsampling=2 if i == 0 else 0)
        j['images'].append({'name': name, 'mimeType': 'image/jpeg', 'bufferView': g.view(b.getvalue())})
        j['textures'].append({'source': i, 'sampler': 0})
    j['materials'].append(json.loads(json.dumps(s['material'])))
    g.write(out)
    return dict(verts=len(pos), tris=len(tri), welded=len(V))

if __name__ == '__main__':
    print(convert(*sys.argv[1:4]))
