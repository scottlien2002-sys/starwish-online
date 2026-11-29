"""Quality checks: edge strain per region, floor penetration, foot-contact slide (from the GLB itself),
multi-instance independence (structural), and HQ/Lite equivalence."""
import numpy as np
from . import gltf_read as R
from .skinning import lbs

def edges(idx, pos, min_len=0.003):
    t = idx.reshape(-1, 3)
    E = np.unique(np.sort(np.r_[t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]], 1), axis=0)
    L0 = np.linalg.norm(pos[E[:, 0]] - pos[E[:, 1]], axis=1); k = L0 > min_len
    return E[k], L0[k]

def strain_report(mesh, J, W, IB, poses, groups, body_mask):
    E, L0 = edges(mesh['idx'], mesh['pos'])
    ge = {g: m[E[:, 0]] & m[E[:, 1]] for g, m in groups.items()}
    mx = {g: 0.0 for g in groups}; p99 = {g: 0.0 for g in groups}; miny = []
    for P in poses:
        p, _ = lbs(mesh['pos'], mesh['nrm'], J, W, P.W, IB)
        r = np.abs(np.linalg.norm(p[E[:, 0]] - p[E[:, 1]], axis=1) / L0 - 1)
        for g in groups:
            if ge[g].any():
                mx[g] = max(mx[g], float(r[ge[g]].max())); p99[g] = max(p99[g], float(np.percentile(r[ge[g]], 99)))
        miny.append(float(p[body_mask, 1].min()))
    return {'p99_edge_strain_%': {g: round(100 * v, 1) for g, v in p99.items()},
            'max_edge_strain_%': {g: round(100 * v, 1) for g, v in mx.items()},
            'min_body_y_mm': round(1000 * min(miny), 1), 'end_body_y_mm': round(1000 * miny[-1], 1)}

def foot_slide(c, clip, speed, contact_sets, rest_pos, hz=240, on_tol=0.0005):
    """Reads the GLB, plays a looping in-place clip at `hz`, treats the body as moving forward at `speed`
    and reports, per contact set, the largest world-space drift of any vertex while it touches the floor."""
    T = R.clip_durations(c)[clip]; ts = np.arange(0, T, 1.0 / hz)
    P = np.array([R.pose_skin(c, clip, t) for t in ts])
    out = {}
    for name, msk in contact_sets.items():
        dy = P[:, msk, 1] - rest_pos[msk, 1]; z = P[:, msk, 2]; on = dy < on_tol
        worst = 0.0
        for v in range(on.shape[1]):
            o = on[:, v]
            if o.all() or not o.any(): continue
            k0 = int(np.argmin(o))                      # start scanning at an airborne sample (cyclic runs)
            order = np.r_[k0:len(ts), 0:k0]; tt = np.r_[ts[k0:], ts[:k0] + T]
            run = []
            for oi, ti in zip(order, tt):
                if on[oi, v]: run.append(z[oi, v] + speed * ti)
                elif run: worst = max(worst, np.ptp(run)); run = []
            if run: worst = max(worst, np.ptp(run))
        out[name] = {'max_slide_mm': round(1000 * worst, 2), 'contact_fraction': round(float(on.any(1).mean()), 2),
                     'max_lift_mm': round(1000 * float(dy.min(1).max()), 1)}
    return out

def instance_independence(c):
    """Structural requirements for engine-side cloning (Babylon instantiateModelsToScene):
    every channel targets a joint of the single skin, nothing targets the mesh node or the scene root."""
    j = c['j']; joints = set(c['joints']); bad = []
    for a in j['animations']:
        for ch in a['channels']:
            if ch['target']['node'] not in joints: bad.append((a['name'], ch['target']['node']))
    mesh_nodes = [i for i, n in enumerate(j['nodes']) if 'mesh' in n]
    return {'skins': len(j.get('skins', [])), 'mesh_nodes': len(mesh_nodes), 'channels_outside_skeleton': bad,
            'all_clips_key_every_joint_rotation': all(
                {ch['target']['node'] for ch in a['channels'] if ch['target']['path'] == 'rotation'} == joints
                for a in j['animations'])}

def hq_lite_diff(a, b, clips, samples=7):
    d = {}
    for an in clips:
        T = R.clip_durations(a)[an]
        d[an] = round(1000 * max(float(np.abs(R.pose_skin(a, an, t) - R.pose_skin(b, an, t)).max())
                                 for t in np.linspace(0, T, samples)), 3)
    return d
