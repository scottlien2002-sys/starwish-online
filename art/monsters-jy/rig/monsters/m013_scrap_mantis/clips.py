"""M013 廢鐵鐮螂 clips — a predatory scrap-metal mantis. Rigid plates everywhere; motion comes from the joints.
- Idle: scythe tips resting on the ground as modelled, slow body sway, head tilts (predator watching)
- Move: four-legged alternating-tripod-style stalk (diagonal pairs) with the scythes lifted and folded in front;
  Run: fast skitter, lower body, longer stride, scythes tucked tight
- Attack (dark): rears up and raises both scythes high, then slashes both down into the ground ahead (hit 0.62 s)
- Hurt: jolts back, scythes flinch open; Death: legs give way, body drops onto its belly and rolls onto its left side,
  scythes fall slack; Respawn: pushes up, scythes flourish, lands exactly on Idle(0)."""
import numpy as np
from starwish_rig.mathx import seg, damp, ss, rot, m2q
from starwish_rig.skeleton import Pose
from .config import SK

TAU = 2 * np.pi
X, Y, Z = np.eye(3)
LEGS = list(SK.limbs)
TOE = {k: SK.tail[SK.idx[SK.limbs[k].end]].copy() for k in LEGS}
CLIPS = {'Idle': (3.0, True, 30), 'Move': (0.72, True, 60), 'Run': (0.44, True, 60), 'Attack': (1.5, False, 60),
         'Hurt': (0.5, False, 90), 'Death': (1.6, False, 60), 'Respawn': (1.4, False, 60)}
ATTACK_HIT_TIME = 0.62
MOVE_SPEED = 1.0
RUN_SPEED = 2.4

class Ctx(Pose):
    def __init__(self): super().__init__(SK)
    def r(self, name, axis, ang): self.rot_world(name, axis, ang)
    def leg(self, k, toe, pitch=0.0):
        return self.solve_limb(k, toe, pitch, lateral=self.axis('Root', 2), pivot_in_root_frame=True)

def body(c, down=0.0, fwd=0.0, side=0.0, pitch=0.0, yaw=0.0, roll=0.0, head_pitch=0.0, head_yaw=0.0, head_roll=0.0, abd=0.0, abd_yaw=0.0):
    Xw, Yw, Zw = c.axis('Root', 0), c.axis('Root', 1), c.axis('Root', 2)
    c.move_world('Body', -down * Yw + fwd * Zw + side * Xw)
    c.r('Body', Xw, pitch); c.r('Body', Yw, yaw); c.r('Body', Zw, roll)
    c.r('Head', c.axis('Body', 0), head_pitch); c.r('Head', c.axis('Body', 1), head_yaw); c.r('Head', c.axis('Body', 2), head_roll)
    c.r('Abdomen', c.axis('Body', 0), abd); c.r('Abdomen', c.axis('Body', 1), abd_yaw)

def scythes(c, L=(0.0, 0.0, 0.0), R=(0.0, 0.0, 0.0)):
    """per side: (arm raise, blade fold, spread). raise/fold > 0 lift the blade tip forward-up; spread > 0 outward."""
    for s, sg, (a, b, sp) in (('L', 1, L), ('R', -1, R)):
        Xb, Zb = c.axis('Body', 0), c.axis('Body', 2)
        c.r(f'ScytheArm_{s}', Xb, -a); c.r(f'ScytheArm_{s}', Zb, sg * sp)
        c.r(f'ScytheBlade_{s}', c.axis(f'ScytheArm_{s}', 0) * 0 + Xb, -b)

def plant(c):
    for k in LEGS: c.leg(k, TOE[k])

def _mixd(base, k, extra):
    return {key: k * base.get(key, 0.0) + extra.get(key, 0.0) for key in set(base) | set(extra)}

IDLE_T = 3.0
def _idle_p(t):
    w = TAU * t / IDLE_T; look = np.sin(w) * np.sin(0.5 * w) ** 2
    return (dict(down=0.006 * (0.5 - 0.5 * np.cos(2 * w)), roll=0.015 * np.sin(w), yaw=0.03 * np.sin(w + 0.4), pitch=0.01 * np.sin(2 * w),
                 head_yaw=0.25 * look, head_roll=0.10 * look, head_pitch=0.04 * np.sin(2 * w), abd=0.03 * np.sin(2 * w + 0.6), abd_yaw=0.03 * np.sin(w)),
            dict(L=(0.03 + 0.03 * np.sin(2 * w), 0.02 + 0.02 * np.sin(2 * w + 0.5), 0.0), R=(0.03 + 0.03 * np.sin(2 * w + 0.4), 0.02 + 0.02 * np.sin(2 * w + 0.9), 0.0)))
def idle(t):
    c = Ctx(); bp, sp = _idle_p(t); body(c, **bp); scythes(c, **sp); plant(c); return c
IDLE0 = _idle_p(0.0)

PHASE = {'ML': 0.0, 'BR': 0.0, 'MR': 0.5, 'BL': 0.5}
def _foot(ph, duty, travel, lift):
    if ph < duty:
        s = ph / duty; return travel * (0.5 - s), 0.0
    s = (ph - duty) / (1 - duty); sh = min(1.0, s / 0.85)
    return travel * (-0.5 + (0.5 - 0.5 * np.cos(np.pi * sh))), lift * np.sin(np.pi * s) ** 0.8

def walker(t, period, speed, duty, lift, down, pitch, fold, bob):
    c = Ctx(); ph = (t / period) % 1.0; w = TAU * ph
    body(c, down=down - bob * np.cos(2 * w), roll=0.02 * np.sin(w), yaw=0.04 * np.sin(w), pitch=pitch,
         head_pitch=-0.03 * np.cos(2 * w), head_yaw=-0.04 * np.sin(w), abd=0.04 * np.cos(2 * w), abd_yaw=-0.06 * np.sin(w))
    scythes(c, L=(fold[0] + 0.04 * np.sin(w), fold[1], 0.0), R=(fold[0] - 0.04 * np.sin(w), fold[1], 0.0))
    travel = speed * duty * period
    for k in LEGS:
        dz, dy = _foot((ph - PHASE[k]) % 1.0, duty, travel, lift)
        c.leg(k, TOE[k] + np.array([0, dy, dz]))
    return c
def move(t): return walker(t, 0.72, 1.0, 0.60, 0.07, 0.04, 0.03, (0.45, 1.70), 0.012)
def run(t): return walker(t, 0.44, 2.4, 0.52, 0.09, 0.02, 0.04, (0.60, 2.00), 0.012)

SLASH_FOLD = 0.25
def attack(t):
    c = Ctx()
    up = ss(t / 0.42) * (1 - ss((t - 0.48) / 0.12)); sl = ss((t - 0.48) / 0.14) * (1 - ss((t - 0.95) / 0.45))
    jit = damp(t, ATTACK_HIT_TIME, freq=20.0, decay=10.0) * (t >= ATTACK_HIT_TIME) * (1 - seg(t, 0.95, 1.3))
    body(c, **_mixd(IDLE0[0], 1.0, dict(down=-0.05 * up, fwd=-0.06 * up + 0.08 * sl, pitch=-0.30 * up + 0.06 * sl + 0.02 * jit,
                                        head_pitch=-0.15 * up + 0.20 * sl, abd=0.20 * up - 0.10 * sl)))
    scythes(c, L=(0.9 * up - 0.05 * sl, 1.9 * up + SLASH_FOLD * sl, 0.25 * up - 0.06 * sl), R=(0.9 * up - 0.05 * sl, 1.9 * up + SLASH_FOLD * sl, 0.25 * up - 0.06 * sl))
    plant(c); return c

def hurt(t):
    c = Ctx(); k = seg(t, 0.0, 0.06)
    e = (damp(t, 0.06, freq=12.0, decay=8.0) if t >= 0.06 else k) * (1 - seg(t, 0.36, 0.5))
    body(c, **_mixd(IDLE0[0], 1.0, dict(down=0.03 * e, fwd=-0.04 * e, pitch=-0.10 * e, roll=0.06 * e, head_pitch=-0.25 * e, head_yaw=0.15 * e, abd=-0.10 * e)))
    scythes(c, L=(0.25 * abs(e), 0.4 * abs(e), 0.25 * abs(e)), R=(0.25 * abs(e), 0.4 * abs(e), 0.25 * abs(e)))
    plant(c); return c

DEATH_LIFT = {'t': None, 'y': None}
def _lift(t): return 0.0 if DEATH_LIFT['t'] is None else float(np.interp(t, DEATH_LIFT['t'], DEATH_LIFT['y']))
def death(t):
    c = Ctx()
    sh = np.sin(TAU * 11 * t) * np.sin(np.pi * seg(t, 0.0, 0.40))
    dr = ss((t - 0.25) / 0.40); tip = ss((t - 0.65) / 0.55)
    Rz = rot(Z, 1.10 * tip); i = SK.idx['Root']; piv = np.array([0.60, 0, 0])
    c.rot[i] = m2q(Rz); c.pos[i] = piv - Rz @ piv + np.array([0, _lift(t), 0]); c.fk()
    body(c, down=0.55 * dr, pitch=0.04 * sh + 0.10 * dr, roll=0.05 * sh, head_pitch=0.35 * dr, head_roll=0.25 * tip, abd=-0.15 * dr)
    scythes(c, L=(0.15 * dr, -0.1 * dr, 0.35 * dr), R=(0.25 * dr, 0.2 * dr, 0.5 * tip))
    Xw = c.axis('Root', 0)
    for k in LEGS:           # legs go slack (FK): femurs splay up, tibias fold in
        sg = 1 if k[1] == 'L' else -1
        c.r(f'Femur_{k}', c.axis('Root', 2), -sg * 0.35 * dr); c.r(f'Tibia_{k}', c.axis('Root', 2), sg * 0.6 * dr)
    return c

def respawn(t):
    c = Ctx(); u = 1 - ss(t / 0.6); k = 1 - u
    fl = np.sin(np.pi * seg(t, 0.55, 1.15))
    body(c, **_mixd(IDLE0[0], k, dict(down=0.25 * u, pitch=0.12 * u - 0.10 * fl, head_pitch=0.2 * u - 0.15 * fl)))
    scythes(c, L=(IDLE0[1]['L'][0] * k + 0.5 * fl + 0.30 * u, IDLE0[1]['L'][1] * k + 1.2 * fl + 0.9 * u, 0.15 * fl),
            R=(IDLE0[1]['R'][0] * k + 0.5 * fl + 0.30 * u, IDLE0[1]['R'][1] * k + 1.2 * fl + 0.9 * u, 0.15 * fl))
    plant(c); return c

CLIP_FN = {'Idle': idle, 'Move': move, 'Run': run, 'Attack': attack, 'Hurt': hurt, 'Death': death, 'Respawn': respawn}
