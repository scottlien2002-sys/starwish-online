"""Jelly / slime recipe (DESIGN NOTE + helper; 星露啵啵 stays on its accepted animation and is NOT redone).

Body plan: Root > Body_Base > Body_Mid > Body_Top (+ accessory bones: antenna, crown, eyes stay rigid).
Method   : squash & stretch is SCALE, not bending: each body bone gets a non-uniform scale with volume
           preserved (sx = sz = 1/sqrt(sy)), driven by a damped spring so the top lags the base (wobble).
           Hops: anticipation squash -> stretch on take-off -> round in the air -> splat on landing -> wobble.
           Skin weights are vertical bands (Base/Mid/Top) with wide blends; accessories rigid on Body_Top.
Status   : the current GLB writer/reader bake rotation + translation only. The first jelly monster must add
           a 'scale' path to Pose/bake/gltf_write/gltf_read (small change) and verify it in Babylon before
           production use. This helper only produces the scale values."""
import numpy as np

def spring(t, t0, amp, freq=7.0, decay=5.0):
    """damped oscillation starting at t0 (0 before)."""
    if t < t0: return 0.0
    u = t - t0; return amp * np.exp(-decay * u) * np.cos(2 * np.pi * freq * u)

def squash(sy):
    """volume-preserving (sx, sy, sz) for a vertical scale sy."""
    s = 1.0 / np.sqrt(max(sy, 1e-3)); return np.array([s, sy, s])

def hop_scales(t, period=0.62, lag=(0.0, 0.03, 0.06)):
    """per body band (Base, Mid, Top) scale for a hop cycle; later bands lag for jelly wobble."""
    out = []
    for d in lag:
        p = ((t - d) / period) % 1.0
        sy = 1 - 0.22 * np.exp(-((p - 0.08) / 0.06) ** 2) + 0.15 * np.exp(-((p - 0.25) / 0.08) ** 2) \
             - 0.25 * np.exp(-((p - 0.90) / 0.05) ** 2)
        out.append(squash(sy))
    return out
