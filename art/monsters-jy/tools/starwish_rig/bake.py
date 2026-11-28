"""Clip baking: a clip is a function t -> Pose. Baked to per-joint local rotation/translation keys."""
import numpy as np

def bake(clip_fn, duration, loop, fps):
    n = int(round(duration * fps))
    times = np.linspace(0, duration, n + 1)
    rots, poss, poses = [], [], []
    for t in times:
        p = clip_fn(0.0 if (loop and t >= duration - 1e-9) else t)
        rots.append(p.rot.copy()); poss.append(p.pos.copy()); poses.append(p)
    rots = np.array(rots); poss = np.array(poss)
    for j in range(rots.shape[1]):              # keep quaternion hemisphere continuous for LINEAR/slerp
        for f in range(1, len(times)):
            if np.dot(rots[f, j], rots[f - 1, j]) < 0: rots[f, j] *= -1
    return times, rots, poss, poses
