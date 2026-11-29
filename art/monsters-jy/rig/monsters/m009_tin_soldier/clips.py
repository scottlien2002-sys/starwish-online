"""M009 鐵罐機兵 clips — a stiff little wind-up toy soldier. The can never bends: personality comes from the whole can
rocking on its stubby legs (waddle roll), clockwork arm swings and claw snaps.
Attack (fire): wind the right claw back, then a straight clockwork punch with a forward hop (hit 0.50 s).
Death: sparks out, tips backwards and lands on its back, legs and arms limp. Respawn: springs up and salutes into Idle(0)."""
import numpy as np
from starwish_rig.mathx import seg, damp, ss, rot, m2q
from starwish_rig.skeleton import Pose
from .config import SK

TAU = 2 * np.pi
X, Y, Z = np.eye(3)
LEGS = ['L', 'R']
TOE = {k: SK.tail[SK.idx[SK.limbs[k].end]].copy() for k in LEGS}
CLIPS = {'Idle': (2.0, True, 30), 'Move': (0.56, True, 60), 'Run': (0.32, True, 90), 'Attack': (1.2, False, 60),
         'Hurt': (0.5, False, 90), 'Death': (1.4, False, 60), 'Respawn': (1.0, False, 60)}
ATTACK_HIT_TIME = 0.50
MOVE_SPEED = 0.45
RUN_SPEED = 1.3

class Ctx(Pose):
    def __init__(self): super().__init__(SK)
    def r(self, name, axis, ang): self.rot_world(name, axis, ang)
    def leg(self, k, toe, pitch=0.0):
        return self.solve_limb(k, toe, pitch, lateral=self.axis('Root', 0), pivot_in_root_frame=True)

def body(c, down=0.0, fwd=0.0, side=0.0, pitch=0.0, yaw=0.0, roll=0.0):
    Xw, Yw, Zw = c.axis('Root', 0), c.axis('Root', 1), c.axis('Root', 2)
    c.move_world('Body', -down * Yw + fwd * Zw + side * Xw)
    c.r('Body', Xw, pitch); c.r('Body', Yw, yaw); c.r('Body', Zw, roll)

def arms(c, R=(0.0, 0.0, 0.0), L=(0.0, 0.0, 0.0), hand_R=0.0, hand_L=0.0):
    """(swing fwd(+)/back about lateral X, raise sideways, elbow bend) per arm, world axes of the Root"""
    Xw, Yw, Zw = c.axis('Root', 0), c.axis('Root', 1), c.axis('Root', 2)
    c.r('UpperArm_R', Xw, -R[0]); c.r('UpperArm_R', Zw, -R[1]); c.r('Forearm_R', Xw, -R[2]); c.r('Hand_R', Xw, -hand_R)
    c.r('UpperArm_L', Xw, -L[0]); c.r('UpperArm_L', Zw, L[1]); c.r('Forearm_L', Xw, -L[2]); c.r('Hand_L', Xw, -hand_L)

def plant(c, pitch=None):
    for k in LEGS: c.leg(k, TOE[k], 0.0 if pitch is None else pitch.get(k, 0.0))

def _mix(base, k, extra):
    out = {}
    for key in set(base) | set(extra):
        bv = base.get(key, 0.0); ev = extra.get(key, 0.0)
        if isinstance(bv, tuple) or isinstance(ev, tuple):
            bt = bv if isinstance(bv, tuple) else (bv,) * len(ev); et = ev if isinstance(ev, tuple) else (ev,) * len(bt)
            out[key] = tuple(k * x + y for x, y in zip(bt, et))
        else:
            out[key] = k * bv + ev
    return out

# ------------------------------------------------------------------ Idle: ticking clockwork — small rocks, claw clicks
IDLE_T = 2.0
def _idle_p(t):
    w = TAU * t / IDLE_T; tick = np.sign(np.sin(4 * w)) * 0.5 + 0.5
    return (dict(down=0.006 * (0.5 - 0.5 * np.cos(2 * w)), roll=0.025 * np.sin(w), yaw=0.03 * np.sin(w + 0.8), pitch=0.012 * np.sin(2 * w)),
            dict(R=(0.06 * np.sin(w + 0.4), 0.02, 0.05 + 0.03 * np.sin(w)), L=(-0.06 * np.sin(w + 0.4), 0.02, 0.05 - 0.03 * np.sin(w)),
                 hand_R=0.10 * np.sin(2 * w), hand_L=-0.10 * np.sin(2 * w + 0.7)))
def idle(t):
    c = Ctx(); bp, ap = _idle_p(t); body(c, **bp); arms(c, **ap); plant(c); return c
IDLE0 = _idle_p(0.0)

def _foot(ph, duty, travel, lift, offset, toe_off=0.10):
    p = (ph - offset) % 1.0
    if p < duty:
        s = p / duty; return travel * (0.5 - s), 0.0, toe_off * ss((s - 0.75) / 0.25)
    s = (p - duty) / (1 - duty); sh = min(1.0, s / 0.85)
    return travel * (-0.5 + (0.5 - 0.5 * np.cos(np.pi * sh))), lift * np.sin(np.pi * s) ** 0.9, toe_off * (1 - ss(s / 0.3))

def stepper(t, g, speed, lean, arm_amp, roll_amp, bounce):
    c = Ctx(); ph = (t / g['period']) % 1.0; w = TAU * ph; sway = np.sin(w)
    travel = speed * g['duty'] * g['period']
    body(c, down=g['crouch'] - bounce * np.cos(2 * w), side=0.025 * sway, roll=-roll_amp * sway, yaw=0.06 * np.sin(w + 0.3), pitch=lean)
    arms(c, R=(arm_amp * np.sin(w), 0.08, 0.35 + 0.15 * np.sin(w)), L=(-arm_amp * np.sin(w), 0.08, 0.35 - 0.15 * np.sin(w)),
         hand_R=0.15 * np.sin(w), hand_L=-0.15 * np.sin(w))
    for k, off in (('L', 0.0), ('R', 0.5)):
        dz, dy, p = _foot(ph, g['duty'], travel, g['lift'], off)
        c.leg(k, TOE[k] + np.array([0, dy, dz]), p)
    return c

MOVE = dict(period=0.56, duty=0.60, lift=0.045, crouch=0.022)
RUN = dict(period=0.32, duty=0.42, lift=0.055, crouch=0.028)
def move(t): return stepper(t, MOVE, MOVE_SPEED, 0.04, 0.35, 0.09, 0.010)
def run(t): return stepper(t, RUN, RUN_SPEED, 0.10, 0.45, 0.10, 0.010)

# ------------------------------------------------------------------ Attack (fire): wind-up and straight clockwork punch (hit 0.50)
def attack(t):
    c = Ctx()
    up = ss(t / 0.32) * (1 - ss((t - 0.38) / 0.10))
    pu = ss((t - 0.38) / 0.12) * (1 - ss((t - 0.75) / 0.40))
    imp = np.exp(-((t - ATTACK_HIT_TIME) / 0.04) ** 2) * (t > 0.42)
    jig = damp(t, ATTACK_HIT_TIME, freq=30.0, decay=10.0) * (t >= ATTACK_HIT_TIME)
    hop = np.sin(np.pi * seg(t, 0.36, 0.56)) * (t < 0.56)
    body(c, **_mix(IDLE0[0], 1.0, dict(down=0.04 * up + 0.025 * pu - 0.02 * hop, fwd=-0.02 * up + 0.045 * pu, pitch=-0.10 * up + 0.16 * pu + 0.02 * jig,
                                       yaw=0.20 * up - 0.18 * pu, roll=0.025 * up)))
    arms(c, **_mix(IDLE0[1], 1.0, dict(R=(-0.9 * up + 1.55 * pu, 0.10 * up + 0.05 * pu, 1.1 * up - 0.10 * pu - 0.05 * jig),
                                       L=(0.35 * up - 0.45 * pu, 0.25 * up + 0.10 * pu, 0.5 * up + 0.3 * pu),
                                       hand_R=0.4 * up - 0.3 * pu + 0.25 * imp, hand_L=0.2 * up)))
    st = 0.08 * pu
    c.leg('R', TOE['R'] + np.array([0, 0.04 * hop, st]), 0.2 * hop)
    c.leg('L', TOE['L'] + np.array([0, 0.0, 0.01 * pu]), 0.15 * pu)
    return c

# ------------------------------------------------------------------ Hurt: knocked back, rattles
def hurt(t):
    c = Ctx(); k = seg(t, 0.0, 0.06)
    e = (damp(t, 0.06, freq=16.0, decay=8.0) if t >= 0.06 else k) * (1 - seg(t, 0.38, 0.5))
    body(c, **_mix(IDLE0[0], 1.0, dict(fwd=-0.03 * e, pitch=-0.18 * e, roll=0.06 * e, down=0.01 * e)))
    arms(c, **_mix(IDLE0[1], 1.0, dict(R=(0.3 * e, 0.25 * e, 0.25 * e), L=(0.3 * e, 0.25 * e, 0.25 * e), hand_R=0.2 * e, hand_L=0.2 * e)))
    plant(c); return c

# ------------------------------------------------------------------ Death: shudder, tip over backwards onto its back
DEATH_LIFT = {'t': None, 'y': None}
def _lift(t): return 0.0 if DEATH_LIFT['t'] is None else float(np.interp(t, DEATH_LIFT['t'], DEATH_LIFT['y']))
def death(t):
    c = Ctx()
    sh = np.sin(TAU * 14 * t) * np.sin(np.pi * seg(t, 0.0, 0.35))
    f = ss((t - 0.25) / 0.70)
    bounce = damp(t, 0.95, freq=16.0, decay=8.0) * (t >= 0.95) * 0.06
    pivz = min(-0.14, min(TOE['L'][2], TOE['R'][2]) - 0.30)
    ang = -1.50 * f + bounce
    Rx = rot(X, ang); piv = np.array([0, 0, pivz * 0.6]); i = SK.idx['Root']
    c.rot[i] = m2q(Rx); c.pos[i] = piv - Rx @ piv + np.array([0, _lift(t), 0.0]); c.fk()
    body(c, roll=0.04 * sh + 0.10 * f, yaw=0.03 * sh)
    arms(c, R=(0.2 * sh + 0.9 * f, 0.6 * f, 0.2 * f), L=(-0.2 * sh + 0.7 * f, 0.8 * f, 0.4 * f), hand_R=0.4 * f, hand_L=0.3 * f)
    Xw = c.axis('Root', 0)
    for k, sg in (('L', 1), ('R', -1)):                      # legs go limp (FK): fold up a little, boots tip
        c.r(f'Thigh_{k}', Xw, -0.6 * f); c.r(f'Shin_{k}', Xw, 0.5 * f); c.r(f'Foot_{k}', Xw, 0.4 * f)
        c.r(f'Thigh_{k}', c.axis('Root', 2), sg * 0.15 * f)
    return c

# ------------------------------------------------------------------ Respawn: pops up from a crouch, snappy salute -> Idle(0)
def respawn(t):
    c = Ctx(); u = 1 - ss(t / 0.45); sal = np.sin(np.pi * seg(t, 0.40, 0.90))
    k = 1 - u
    body(c, **_mix(IDLE0[0], k, dict(down=0.05 * u, pitch=0.12 * u - 0.03 * sal)))
    arms(c, **_mix(IDLE0[1], k, dict(R=(0.3 * u + 1.0 * sal, 0.3 * sal, 0.4 * u + 1.5 * sal), L=(0.3 * u, 0.0, 0.4 * u), hand_R=0.3 * sal)))
    plant(c); return c

CLIP_FN = {'Idle': idle, 'Move': move, 'Run': run, 'Attack': attack, 'Hurt': hurt, 'Death': death, 'Respawn': respawn}
