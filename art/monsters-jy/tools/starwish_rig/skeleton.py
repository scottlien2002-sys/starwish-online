"""Skeleton definition, FK, pose context and two-bone limb IK (species-independent).

A monster supplies a bone list [(name, parent, head, tail), ...] in metres (glTF frame: +Y up, +Z forward,
+X = creature's LEFT) and an optional limb table. Bone local axes follow Blender: +Y along the bone,
+X as close to world +X (lateral) as possible, so sagittal bending is a rotation about local X."""
import numpy as np
from dataclasses import dataclass
from .mathx import qmul, qaxis, q2m, m2q, rot, frame_from_y

@dataclass
class Limb:
    girdle: str        # shoulder blade / hip / wing root (moves with the body)
    upper: str         # IK bone 1
    lower: str         # IK bone 2
    end: str           # rigid end effector (paw / foot / hand); its TAIL is the contact point
    side: int          # +1 left (+X), -1 right
    pole: int          # +1 knee bends forward (+Z), -1 elbow points back
    contact_fwd: float = 0.008   # pivot for heel-lift sits this far ahead of the end-bone tail, on the floor

class Skeleton:
    def __init__(self, bones, limbs=None, identity_frames=()):
        self.bones = bones
        self.names = [b[0] for b in bones]
        self.idx = {n: i for i, n in enumerate(self.names)}
        self.parent = [self.idx[b[1]] if b[1] else -1 for b in bones]
        for i, p in enumerate(self.parent):
            assert p < i, 'bones must be listed parent-first (%s)' % self.names[i]
        self.head = np.array([b[2] for b in bones], float)
        self.tail = np.array([b[3] for b in bones], float)
        self.length = np.linalg.norm(self.tail - self.head, axis=1)
        self.limbs = limbs or {}
        n = len(bones)
        self.rest_wrot = np.array([frame_from_y(self.tail[i] - self.head[i]) for i in range(n)])
        for name in identity_frames:                      # e.g. Root, floating helpers
            self.rest_wrot[self.idx[name]] = np.eye(3)
        self.rest_lrot, self.rest_lpos = [], []
        for i in range(n):
            p = self.parent[i]
            if p < 0:
                self.rest_lrot.append(m2q(self.rest_wrot[i])); self.rest_lpos.append(self.head[i].copy())
            else:
                self.rest_lrot.append(m2q(self.rest_wrot[p].T @ self.rest_wrot[i]))
                self.rest_lpos.append(self.rest_wrot[p].T @ (self.head[i] - self.head[p]))
        self.rest_lrot = np.array(self.rest_lrot); self.rest_lpos = np.array(self.rest_lpos)
        self.rest_pole = {}
        for k, L in self.limbs.items():
            h, kn, a = self.head[self.idx[L.upper]], self.head[self.idx[L.lower]], self.head[self.idx[L.end]]
            d = (a - h) / np.linalg.norm(a - h)
            v = (kn - h) - np.dot(kn - h, d) * d
            if np.linalg.norm(v) < 1e-5 or np.sign(v[2]) != L.pole:
                v = np.array([0, 0, L.pole], float) - d[2] * L.pole * d
            self.rest_pole[k] = v / np.linalg.norm(v)
        self.desc = [set() for _ in range(n)]
        for j in range(n):
            p = self.parent[j]
            while p >= 0:
                self.desc[p].add(j); p = self.parent[p]

    def rest_world(self):
        M = np.zeros((len(self.names), 4, 4))
        for i in range(len(self.names)):
            M[i] = np.eye(4); M[i, :3, :3] = self.rest_wrot[i]; M[i, :3, 3] = self.head[i]
        return M

    def inverse_bind(self):
        return np.linalg.inv(self.rest_world())

class Pose:
    """Mutable pose: per-joint local rotation + translation, world matrices kept in sync."""
    def __init__(self, sk):
        self.sk = sk; self.rot = sk.rest_lrot.copy(); self.pos = sk.rest_lpos.copy(); self.clamped = False
        self.W = self.fk()

    def fk(self):
        sk = self.sk; n = len(sk.names); W = np.zeros((n, 4, 4))
        for i in range(n):
            L = np.eye(4); L[:3, :3] = q2m(self.rot[i]); L[:3, 3] = self.pos[i]
            W[i] = L if sk.parent[i] < 0 else W[sk.parent[i]] @ L
        self.W = W
        return W

    def _refresh_from(self, i):
        sk = self.sk
        for j in [i] + sorted(sk.desc[i]):
            p = sk.parent[j]
            L = np.eye(4); L[:3, :3] = q2m(self.rot[j]); L[:3, 3] = self.pos[j]
            self.W[j] = L if p < 0 else self.W[p] @ L

    def set_world_rot(self, name, R):
        i = self.sk.idx[name]; p = self.sk.parent[i]
        Rp = self.W[p, :3, :3] if p >= 0 else np.eye(3)
        self.rot[i] = m2q(Rp.T @ R); self._refresh_from(i)

    def rot_world(self, name, axis, ang):
        """rotate a joint about a WORLD axis on top of its current orientation"""
        if abs(ang) < 1e-12: return
        i = self.sk.idx[name]
        self.set_world_rot(name, rot(axis, ang) @ self.W[i, :3, :3])

    def move_world(self, name, d):
        i = self.sk.idx[name]; p = self.sk.parent[i]
        Rp = self.W[p, :3, :3] if p >= 0 else np.eye(3)
        self.pos[i] = self.pos[i] + Rp.T @ np.asarray(d, float); self._refresh_from(i)

    def set_world_transform(self, name, R, t):
        """place a joint at an absolute world rotation/position (e.g. helpers that must stay in world space)"""
        i = self.sk.idx[name]; p = self.sk.parent[i]
        Wp = self.W[p] if p >= 0 else np.eye(4)
        self.rot[i] = m2q(Wp[:3, :3].T @ R); self.pos[i] = Wp[:3, :3].T @ (np.asarray(t, float) - Wp[:3, 3])
        self._refresh_from(i)

    def axis(self, name, k):
        return self.W[self.sk.idx[name], :3, k]

    def solve_limb(self, limb, contact_target, end_pitch=0.0, lateral=None, contact_pivot=True, root='Root',
                   pivot_in_root_frame=False):
        """Two-bone IK. contact_target = world position for the end-bone TAIL (toe) when end_pitch = 0.
        end_pitch rotates the rigid end bone about the body-lateral axis around its front floor-contact
        point (positive = heel up / toe down). Bone lengths never change; returns True if out of reach."""
        sk = self.sk; L = sk.limbs[limb]
        iu, il, ie, ig = sk.idx[L.upper], sk.idx[L.lower], sk.idx[L.end], sk.idx[L.girdle]
        lat = self.axis(root, 0) if lateral is None else lateral
        Rrel = rot(lat, end_pitch)
        Rend = Rrel @ sk.rest_wrot[ie]
        c_off = np.array([0.0, -sk.tail[ie][1], L.contact_fwd]) if contact_pivot else np.zeros(3)
        if pivot_in_root_frame:       # body tipped over (death/roll): measure the pivot offset in the body frame
            Rroot = self.W[sk.idx[root], :3, :3]
            c_off = Rroot @ c_off; Rend = Rrel @ Rroot @ sk.rest_wrot[ie]
        # (default False keeps M004 V1.1 bit-identical)
        tail = np.asarray(contact_target, float) + c_off - Rrel @ c_off
        ankle = tail - Rend[:, 1] * sk.length[ie]
        h = self.W[iu, :3, 3]; L1, L2 = sk.length[iu], sk.length[il]
        v = ankle - h; d = np.linalg.norm(v); dirv = v / d
        reach = 0.999 * (L1 + L2); clamped = d > reach
        d = np.clip(d, abs(L1 - L2) + 1e-4, reach)
        Rg = self.W[ig, :3, :3] @ sk.rest_wrot[ig].T
        n = Rg @ sk.rest_pole[limb]; n = n - np.dot(n, dirv) * dirv
        if np.linalg.norm(n) < 1e-6:
            f = self.axis(root, 2); n = L.pole * f - np.dot(L.pole * f, dirv) * dirv
        n /= np.linalg.norm(n)
        x = (L1*L1 - L2*L2 + d*d) / (2*d); y = np.sqrt(max(L1*L1 - x*x, 0))
        knee = h + dirv * x + n * y; ank = h + dirv * d
        self.set_world_rot(L.upper, frame_from_y(knee - h, lat))
        self.set_world_rot(L.lower, frame_from_y(ank - knee, lat))
        self.set_world_rot(L.end, Rend)
        self.clamped = self.clamped or clamped
        return clamped
