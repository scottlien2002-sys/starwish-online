"""Decode each Tripo source GLB (meshopt) and write a welded OBJ in the SOURCE frame (no rotation/scale),
positions welded at 1e-6, UV per corner (seams kept), for Blender decimation. Usage: python3 export_obj.py <src_dir> <out_dir>"""
import os, sys, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from starwish_rig.mesh import load_source
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True); info = {}
for fn in sorted(os.listdir(src)):
    if not fn.endswith('.glb'): continue
    s = load_source(os.path.join(src, fn)); p = s['pos'].astype(np.float64); idx = s['idx'].reshape(-1, 3)
    key = np.round(p / 1e-6).astype(np.int64)
    _, uniq, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
    with open(os.path.join(out, fn[:-4] + '.obj'), 'w') as f:
        f.write('# %s source frame\n' % fn)
        f.write(''.join('v %.7f %.7f %.7f\n' % tuple(q) for q in p[uniq]))
        f.write(''.join('vt %.7f %.7f\n' % (t[0], 1 - t[1]) for t in s['uv']))
        f.write(''.join('f %d/%d %d/%d %d/%d\n' % (inv[a] + 1, a + 1, inv[b] + 1, b + 1, inv[c] + 1, c + 1) for a, b, c in idx))
    info[fn] = dict(verts=len(p), welded=len(uniq), tris=len(idx))
    print(fn, info[fn], flush=True)
json.dump(info, open(os.path.join(out, 'export_info.json'), 'w'), indent=1)
