"""M012 垃圾堆巨人 clips — a slow, heavy stone bin-golem. The bin never bends: weight is shown by the whole torso
rocking over the stomping feet, by arms that swing like pendulums and by impact shakes (junk in the top rides along).
- Move: heavy stomp walk; Run: lumbering charge (shorter period, higher lift, arms pumping) — separate gait
- Attack (wood): heave both fists overhead, double-fist ground slam (hit 0.78 s), hold, recover
- Hurt: rocks back on its heels; Death: knees buckle, topples forward onto its fists and face, settles
- Respawn: pushes itself up from a crouch, raises one fist, lands exactly on Idle(0)."""
import numpy as np
from starwish_rig.mathx import seg, damp, ss, rot, m2q
from starwish_rig.skeleton import Pose
from .config import SK

TAU = 2 * np.pi
X, Y, Z = np.eye(3)
LEGS = ['L', 'R']
TOE = {k: SK.tail[SK.idx[SK.limbs[k].end]].copy() for k in LEGS}
CLIPS = {'Idle': (3.0, True, 30), 'Move': (1.1, True, 60), 'Run': (0.76, True, 60), 'Attack': (1.9, False, 60),
         'Hurt': (0.6, False, 60), 'Death': (2.0, False, 60), 'Respawn': (1.6, False, 60)}
ATTACK_HIT_TIME = 0.78
MOVE_SPEED = 0.60
RUN_SPEED = 1.30

class Ctx(Pose):
    def __init__(self): super().__init__(SK)
    def r(self, name, axis, ang): self.rot_world(name, axis, ang)
    def leg(self, k, toe, pitch=0.0):
        return self.solve_limb(k, toe, pitch, lateral=self.axis('Root', 0), pivot_in_root_frame=True)

def body(c, down=0.0, fwd=0.0, side=0.0, pitch=0.0, yaw=0.0, roll=0.0):
    Xw, Yw, Zw = c.axis('Root', 0), c.axis('Root', 1), c.axis('Root', 2)
    c.move_world('Body', -down * Yw + fwd * Zw + side * Xw)
    c.r('Body', Xw, pitch); c.r('Body', Yw, yaw); c.r('Body', Zw, roll)

def arms(c, R=(0.0, 0.0, 0.0), L=(0.0, 0.0, 0.0), fist_R=0.0, fist_L=0.0):
    """per arm: (swing forward about lateral X, raise sideways, elbow bend) in Root axes"""
    Xw, Zw = c.axis('Root', 0), c.axis('Root', 2)
    c.r('UpperArm_R', Xw, -R[0]); c.r('UpperArm_R', Zw, -R[1]); c.r('Forearm_R', Xw, -R[2]); c.r('Fist_R', Xw, -fist_R)
    c.r('UpperArm_L', Xw, -L[0]); c.r('UpperArm_L', Zw, L[1]); c.r('Forearm_L', Xw, -L[2]); c.r('Fist_L', Xw, -fist_L)

def plant(c, pitch=None):
    for k in LEGS: c.leg(k, TOE[k], 0.0 if pitch is None else pitch.get(k, 0.0))

def _mix(base, k, extra):
    out = {}
    for key in set(base) | set(extra):
        bv = base.get(key, 0.0); ev = extra.get(key, 0.0)
        if isinstance(bv, tuple) or isinstance(ev, tuple):
            bt = bv if isinstance(bv, tuple) else (bv,) * len(ev); et = ev if isinstance(ev, tuple) else (ev,) * len(bt)
            out[key] = tuple(k * a + b for a, b in zip(bt, et))
        else: out[key] = k * bv + ev
    return out

# ------------------------------------------------------------------ Idle: slow heavy breathing sway
IDLE_T = 3.0
def _idle_p(t):
    w = TAU * t / IDLE_T
    return (dict(down=0.012 * (0.5 - 0.5 * np.cos(2 * w)), roll=0.020 * np.sin(w), yaw=0.04 * np.sin(w + 0.9), pitch=0.015 * np.sin(2 * w)),
            dict(R=(0.05 * np.sin(w + 0.5), 0.03 + 0.02 * np.sin(2 * w), 0.05), L=(-0.05 * np.sin(w + 0.5), 0.03 + 0.02 * np.sin(2 * w + 0.4), 0.05),
                 fist_R=0.04 * np.sin(w), fist_L=-0.04 * np.sin(w)))
def idle(t):
    c = Ctx(); bp, ap = _idle_p(t); body(c, **bp); arms(c, **ap); plant(c); return c
IDLE0 = _idle_p(0.0)

def _foot(ph, duty, travel, lift, offset, toe_off=0.06):
    p = (ph - offset) % 1.0
    if p < duty:
        s = p / duty; return travel * (0.5 - s), 0.0, toe_off * ss((s - 0.78) / 0.22)
    s = (p - duty) / (1 - duty); sh = min(1.0, s / 0.82)
    return travel * (-0.5 + (0.5 - 0.5 * np.cos(np.pi * sh))), lift * np.sin(np.pi * s) ** 0.8, toe_off * (1 - ss(s / 0.3))

def stepper(t, g, speed, lean, arm_amp, roll_amp, bounce):
    c = Ctx(); ph = (t / g['period']) % 1.0; w = TAU * ph; sway = np.sin(w)
    travel = speed * g['duty'] * g['period']
    stomp = np.exp(-(((ph % 0.5) - 0.02) / 0.05) ** 2)          # impact dip right after each foot lands
    body(c, down=g['crouch'] - bounce * np.cos(2 * w) + 0.012 * stomp, side=0.05 * sway, roll=-roll_amp * sway,
         yaw=0.07 * np.sin(w + 0.3), pitch=lean + 0.01 * stomp)
    arms(c, R=(arm_amp * np.sin(w), 0.06, 0.15 + 0.10 * np.sin(w)), L=(-arm_amp * np.sin(w), 0.06, 0.15 - 0.10 * np.sin(w)),
         fist_R=0.08 * np.sin(w - 0.5), fist_L=-0.08 * np.sin(w - 0.5))
    for k, off in (('L', 0.0), ('R', 0.5)):
        dz, dy, p = _foot(ph, g['duty'], travel, g['lift'], off)
        c.leg(k, TOE[k] + np.array([0, dy, dz]), p)
    return c

MOVE = dict(period=1.1, duty=0.62, lift=0.07, crouch=0.03)
RUN = dict(period=0.76, duty=0.50, lift=0.10, crouch=0.05)
def move(t): return stepper(t, MOVE, MOVE_SPEED, 0.03, 0.22, 0.05, 0.015)
def run(t): return stepper(t, RUN, RUN_SPEED, 0.10, 0.45, 0.06, 0.025)

# ------------------------------------------------------------------ Attack (wood): double-fist slam, hit 0.78
def attack(t):
    c = Ctx()
    up = ss(t / 0.55) * (1 - ss((t - 0.58) / 0.18))
    dn = ss((t - 0.58) / 0.18) * (1 - ss((t - 1.20) / 0.55))
    imp = damp(t, ATTACK_HIT_TIME, freq=14.0, decay=9.0) * (t >= ATTACK_HIT_TIME) * (1 - seg(t, 1.2, 1.6))
    body(c, **_mix(IDLE0[0], 1.0, dict(down=-0.02 * up + 0.28 * dn + 0.02 * imp, fwd=-0.05 * up + 0.12 * dn, pitch=-0.16 * up + 0.48 * dn + 0.02 * imp)))
    arms(c, **_mix(IDLE0[1], 1.0, dict(R=(2.2 * up + 1.0 * dn, 0.25 * up, 0.6 * up - 0.75 * dn), L=(2.2 * up + 1.0 * dn, 0.25 * up, 0.6 * up - 0.75 * dn),
                                       fist_R=0.3 * up - 0.2 * dn, fist_L=0.3 * up - 0.2 * dn)))
    step = seg(t, 0.55, 0.75) * (1 - seg(t, 1.25, 1.7))
    c.leg('L', TOE['L'] + np.array([0, 0.10 * np.sin(np.pi * seg(t, 0.55, 0.75)) + 0.06 * np.sin(np.pi * seg(t, 1.25, 1.7)), 0.18 * step]),
          0.2 * np.sin(np.pi * seg(t, 0.55, 0.75)))
    c.leg('R', TOE['R'], 0.15 * dn)
    return c

def hurt(t):
    c = Ctx(); k = seg(t, 0.0, 0.08)
    e = (damp(t, 0.08, freq=9.0, decay=7.0) if t >= 0.08 else k) * (1 - seg(t, 0.45, 0.6))
    body(c, **_mix(IDLE0[0], 1.0, dict(fwd=-0.05 * e, pitch=-0.12 * e, roll=0.05 * e, down=0.02 * e)))
    arms(c, **_mix(IDLE0[1], 1.0, dict(R=(-0.3 * e, 0.2 * e, 0.2 * e), L=(-0.3 * e, 0.2 * e, 0.2 * e))))
    plant(c); return c

# ------------------------------------------------------------------ Death: buckle and topple forward
DEATH_LIFT = {'t': None, 'y': None}
def _lift(t): return 0.0 if DEATH_LIFT['t'] is None else float(np.interp(t, DEATH_LIFT['t'], DEATH_LIFT['y']))
def death(t):
    c = Ctx()
    sh = np.sin(TAU * 9 * t) * np.sin(np.pi * seg(t, 0.0, 0.45))
    bk = ss((t - 0.20) / 0.40); f = ss((t - 0.45) / 0.75)
    bounce = damp(t, 1.20, freq=10.0, decay=8.0) * (t >= 1.20) * 0.04
    ang = 1.45 * f - bounce
    pz = max(TOE['L'][2], TOE['R'][2]) + 0.25
    Rx = rot(X, ang); piv = np.array([0, 0, pz * 0.8]); i = SK.idx['Root']
    c.rot[i] = m2q(Rx); c.pos[i] = piv - Rx @ piv + np.array([0, _lift(t) - 0.10 * bk, 0.0]); c.fk()
    body(c, roll=0.03 * sh, yaw=0.03 * sh, pitch=0.05 * bk)
    arms(c, R=(0.3 * bk + 1.3 * f, 0.4 * f, 0.4 * f), L=(0.3 * bk + 1.2 * f, 0.5 * f, 0.5 * f), fist_R=0.3 * f, fist_L=0.2 * f)
    Xw = c.axis('Root', 0)
    for k in LEGS:
        c.r(f'Thigh_{k}', Xw, 0.5 * bk - 0.2 * f); c.r(f'Shin_{k}', Xw, -0.6 * bk); c.r(f'Foot_{k}', Xw, 0.4 * bk)
    return c

def respawn(t):
    c = Ctx(); u = 1 - ss(t / 0.70); k = 1 - u
    th = np.sin(np.pi * seg(t, 0.80, 1.25))
    body(c, **_mix(IDLE0[0], k, dict(down=0.18 * u, pitch=0.35 * u - 0.05 * th, fwd=0.04 * u)))
    arms(c, **_mix(IDLE0[1], k, dict(R=(0.7 * u + 1.3 * th, 0.1 * u - 0.15 * th, 0.3 * u + 1.6 * th), L=(0.7 * u, 0.1 * u, 0.3 * u), fist_R=0.2 * th)))
    plant(c, {'L': 0.0, 'R': 0.0}); return c

CLIP_FN = {'Idle': idle, 'Move': move, 'Run': run, 'Attack': attack, 'Hurt': hurt, 'Death': death, 'Respawn': respawn}
