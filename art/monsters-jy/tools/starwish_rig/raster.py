"""Small numpy software rasterizer (textured, lambert + ambient) for preview / check images.
Not a substitute for Babylon.js; used only because no GPU renderer / Blender is available."""
import numpy as np
from PIL import Image, ImageDraw

def look_at(eye, target, up=(0, 1, 0)):
    eye = np.asarray(eye, float); target = np.asarray(target, float)
    f = target - eye; f /= np.linalg.norm(f)
    r = np.cross(f, up); r /= np.linalg.norm(r)
    u = np.cross(r, f)
    M = np.eye(4); M[0, :3] = r; M[1, :3] = u; M[2, :3] = -f
    M[:3, 3] = -M[:3, :3] @ eye
    return M

def render(pos, nrm, uv, idx, tex, eye, target, size=(420, 420), ortho=None, fov=30,
           light=(0.4, 0.8, 0.5), bg=(46, 52, 70), ground=None, vcolor=None, bg_image=None):
    W, H = size
    V = look_at(eye, target)
    P = np.c_[pos, np.ones(len(pos))] @ V.T
    z = -P[:, 2]
    if ortho:
        sx = P[:, 0] / ortho * (H / 2) + W / 2
        sy = -P[:, 1] / ortho * (H / 2) + H / 2
    else:
        fpx = (H / 2) / np.tan(np.radians(fov) / 2)
        sx = P[:, 0] / z * fpx + W / 2
        sy = -P[:, 1] / z * fpx + H / 2
    L = np.asarray(light, float); L /= np.linalg.norm(L)
    shade = 0.45 + 0.6 * np.clip(nrm @ L, 0, 1)
    img = np.zeros((H, W, 3), np.float32); img[:] = np.array(bg) / 255.0
    if bg_image is not None: img[:] = np.asarray(bg_image, np.float32)[:, :, :3] / 255.0
    zb = np.full((H, W), np.inf, np.float32)
    texa = np.asarray(tex, np.float32) / 255.0 if tex is not None else None
    th, tw = (texa.shape[:2] if texa is not None else (1, 1))
    tris = idx.reshape(-1, 3)
    for a, b, c in tris:
        if z[a] <= 0.01 or z[b] <= 0.01 or z[c] <= 0.01:
            continue
        x0, y0, x1, y1, x2, y2 = sx[a], sy[a], sx[b], sy[b], sx[c], sy[c]
        area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(area) < 1e-9:
            continue
        minx = max(int(np.floor(min(x0, x1, x2))), 0); maxx = min(int(np.ceil(max(x0, x1, x2))), W - 1)
        miny = max(int(np.floor(min(y0, y1, y2))), 0); maxy = min(int(np.ceil(max(y0, y1, y2))), H - 1)
        if minx > maxx or miny > maxy:
            continue
        xs, ys = np.meshgrid(np.arange(minx, maxx + 1) + 0.5, np.arange(miny, maxy + 1) + 0.5)
        w0 = ((x1 - xs) * (y2 - ys) - (x2 - xs) * (y1 - ys)) / area
        w1 = ((x2 - xs) * (y0 - ys) - (x0 - xs) * (y2 - ys)) / area
        w2 = 1 - w0 - w1
        m = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not m.any():
            continue
        zz = w0 * z[a] + w1 * z[b] + w2 * z[c]
        sub = zb[miny:maxy + 1, minx:maxx + 1]
        m &= zz < sub
        if not m.any():
            continue
        sub[m] = zz[m]
        s = (w0 * shade[a] + w1 * shade[b] + w2 * shade[c])[m]
        if vcolor is not None:
            col = (w0[m, None] * vcolor[a] + w1[m, None] * vcolor[b] + w2[m, None] * vcolor[c])
        else:
            u = (w0 * uv[a, 0] + w1 * uv[b, 0] + w2 * uv[c, 0])[m]
            v = (w0 * uv[a, 1] + w1 * uv[b, 1] + w2 * uv[c, 1])[m]
            ti = np.clip((v * th).astype(int), 0, th - 1); tj = np.clip((u * tw).astype(int), 0, tw - 1)
            col = texa[ti, tj]
        reg = img[miny:maxy + 1, minx:maxx + 1]
        reg[m] = np.clip(col * s[:, None], 0, 1)
    out = Image.fromarray((img * 255).astype(np.uint8))
    proj = (sx, sy, z, V, W, H, ortho)
    return out, proj

def project_points(pts, proj, fov=30):
    sx, sy, z, V, W, H, ortho = proj
    P = np.c_[pts, np.ones(len(pts))] @ V.T
    if ortho:
        return np.c_[P[:, 0] / ortho * (H / 2) + W / 2, -P[:, 1] / ortho * (H / 2) + H / 2]
    zz = -P[:, 2]; fpx = (H / 2) / np.tan(np.radians(fov) / 2)
    return np.c_[P[:, 0] / zz * fpx + W / 2, -P[:, 1] / zz * fpx + H / 2]

def draw_bones(img, heads, tails, proj, color=(255, 80, 60)):
    d = ImageDraw.Draw(img)
    h2 = project_points(heads, proj); t2 = project_points(tails, proj)
    for (a, b), (c, e) in zip(h2, t2):
        d.line([a, b, c, e], fill=color, width=2)
        d.ellipse([a - 2, b - 2, a + 2, b + 2], fill=(255, 255, 0))
    return img

def grid(images, cols, labels=None, pad=4, bg=(20, 22, 30)):
    w, h = images[0].size
    rows = (len(images) + cols - 1) // cols
    g = Image.new('RGB', (cols * (w + pad) + pad, rows * (h + pad + 16) + pad), bg)
    d = ImageDraw.Draw(g)
    for k, im in enumerate(images):
        r, c = divmod(k, cols)
        x = pad + c * (w + pad); y = pad + r * (h + pad + 16)
        g.paste(im, (x, y + 16))
        if labels:
            d.text((x + 2, y + 2), labels[k], fill=(230, 230, 230))
    return g
