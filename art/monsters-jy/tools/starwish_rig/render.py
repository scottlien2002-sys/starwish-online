"""Preview rendering from an exported GLB (software rasteriser; not Babylon lighting)."""
import io
import numpy as np
from PIL import Image, ImageDraw
from . import gltf_read as R
from .raster import render, look_at, project_points, grid

def load(path, tex_size=1024):
    c = R.check(path)
    im = c['j']['images'][0]; bv = c['j']['bufferViews'][im['bufferView']]
    c['tex'] = Image.open(io.BytesIO(c['binb'][bv['byteOffset']:bv['byteOffset'] + bv['byteLength']])).convert('RGB').resize((tex_size, tex_size))
    c['nrm_rest'] = c['N'] / np.linalg.norm(c['N'], axis=1, keepdims=True)
    c['clips'] = R.clip_durations(c)
    return c

def pose(c, clip, t, root_offset=None):
    world = R.eval_pose(c['j'], c['binb'], clip, t)
    Mj = np.array([world(n) for n in c['joints']]) @ c['IBM']
    M = np.einsum('vk,vkab->vab', c['WT'], Mj[c['JN']])
    p = np.einsum('vab,vb->va', M[:, :3, :3], c['P']) + M[:, :3, 3]
    n = np.einsum('vab,vb->va', M[:, :3, :3], c['nrm_rest']); n /= np.linalg.norm(n, axis=1, keepdims=True)
    if root_offset is not None: p = p + np.asarray(root_offset)
    return p, n

def shot(c, items, view, size=(360, 360), center=(0, 0.42, -0.1), ortho=0.62, label=None, bg=(46, 52, 70), grid_step=0.1, grid_extent=2.0):
    """items: list of (pos, nrm) for one or several instances (drawn in one z-buffer)."""
    ce = np.array(center, float); v = np.array(view, float); v /= np.linalg.norm(v); eye = ce + v * 6
    W, H = size; V = look_at(eye, ce)
    bgim = Image.new('RGB', size, bg); d = ImageDraw.Draw(bgim)
    proj = (None, None, None, V, W, H, ortho)
    for k in np.arange(-grid_extent, grid_extent + 1e-6, grid_step):
        for a, b in [([k, 0, -grid_extent], [k, 0, grid_extent]), ([-grid_extent, 0, k], [grid_extent, 0, k])]:
            q = project_points(np.array([a, b], float), proj); d.line([*q[0], *q[1]], fill=(78, 92, 108), width=1)
    P = np.concatenate([p for p, n in items]); N = np.concatenate([n for p, n in items])
    nv = len(c['P']); I = np.concatenate([c['IDX'] + k * nv for k in range(len(items))])
    UV = np.concatenate([c['UV']] * len(items))
    im, _ = render(P, N, UV, I, c['tex'], eye, ce, size=size, ortho=ortho, bg_image=bgim)
    if label:
        d = ImageDraw.Draw(im); d.rectangle([0, 0, size[0], 15], fill=(20, 22, 30)); d.text((4, 2), label, fill=(235, 235, 235))
    return im

def frames(dur, fps=30):
    n = int(round(dur * fps)); return [min(i / fps, dur) for i in range(n + 1)]

def sheet(c, clip, view, step, path, cols=6, **kw):
    ims = []
    for t in frames(c['clips'][clip])[::step]:
        ims.append(shot(c, [pose(c, clip, t)], view, label=f'{clip} t={t:.3f}s', **kw))
    grid(ims, cols).save(path)
