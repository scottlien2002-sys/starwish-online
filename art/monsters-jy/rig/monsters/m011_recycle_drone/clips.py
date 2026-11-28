"""M011 回收無人機 clips — a hovering scrap-collector drone. It never touches the ground while alive: Idle/Move/Run/
Attack/Hurt hover with the bottom at HOVER_M. The propeller spins about the shaft in every clip (whole revolutions per
looping clip, so loops are seamless); the engine may override the Propeller bone if it wants a constant spin.
- Move: nose-down cruise with a gentle bank sway; Run: steep dive-forward sprint, faster prop, claws tucked
- Attack (light): rears back and charges the eye-light (wind-up glow is FX), lunges and snaps both claws shut (hit 0.55 s)
- Hurt: knocked back and wobbling; Death: sputters, prop spins down, drops to the floor, bounces and tips onto its side
- Respawn: lifts off from the floor, prop spins up, settles exactly on Idle(0)."""
import numpy as np
from starwish_rig.mathx import seg, damp, ss, rot, m2q
from starwish_rig.skeleton import Pose
from .config import SK, HOVER_M

TAU = 2 * np.pi
X, Y, Z = np.eye(3)
CLIPS = {'Idle': (2.0, True, 30), 'Move': (1.0, True, 30), 'Run': (0.6, True, 60), 'Attack': (1.3, False, 60),
         'Hurt': (0.5, False, 60), 'Death': (1.6, False, 60), 'Respawn': (1.5, False, 60)}
ATTACK_HIT_TIME = 0.55
MOVE_SPEED = 1.0
RUN_SPEED = 2.6
REV = {'Idle': 10, 'Move': 6, 'Run': 5}          # whole propeller revolutions per loop (5 / 6 / 8.3 rev/s)
EXTRA_META = {'hoverHeightM': HOVER_M, 'propeller': {'bone': 'Propeller', 'axis': 'bone local +Y (shaft)', 'idleRevPerSec': 5.0,
              'note': 'clips already spin it; the engine may drive this bone itself for a constant spin'},
              'groundContact': 'only in Death (lying) and the first frames of Respawn'}

class Ctx(Pose):
    def __init__(self): super().__init__(SK)
    def r(self, name, axis, ang): self.rot_world(name, axis, ang)

def body(c, hover=HOVER_M, fwd=0.0, side=0.0, pitch=0.0, yaw=0.0, roll=0.0, prop=0.0):
    c.move_world('Body', np.array([side, hover, fwd]))
    c.r('Body', X, pitch); c.r('Body', Y, yaw); c.r('Body', Z, roll)
    c.r('Propeller', c.axis('Body', 1), prop)

def arms(c, L=(0.0, 0.0, 0.0), R=(0.0, 0.0, 0.0), open_=(0.0, 0.0)):
    """per arm: (swing forward about the socket axis, raise outward, elbow tuck); open_: claw opening (rad) L, R"""
    for s, sg, (sw, up, tk), op in (('L', 1, L, open_[0]), ('R', -1, R, open_[1])):
        Xb, Zb = c.axis('Body', 0), c.axis('Body', 2)
        c.r(f'Arm_{s}', Xb, -sw); c.r(f'Arm_{s}', Zb, sg * up); c.r(f'Forearm_{s}', Zb, -sg * tk)
        Zf = c.axis(f'Forearm_{s}', 2)
        c.r(f'ClawIn_{s}', Zf, -sg * op); c.r(f'ClawOut_{s}', Zf, sg * op)

# ------------------------------------------------------------------ Idle: bob, drift, claws click
def _idle_p(t):
    w = TAU * t / 2.0
    b = dict(hover=HOVER_M + 0.025 * np.sin(w), fwd=0.01 * np.sin(w + 1.0), side=0.012 * np.sin(w * 0.5 + 0.3),
             pitch=0.04 * np.sin(w + 0.6), roll=0.05 * np.sin(w * 0.5), yaw=0.08 * np.sin(w * 0.5 + 1.2),
             prop=TAU * REV['Idle'] * t / 2.0)
    click = np.exp(-((t - 0.7) / 0.05) ** 2) + np.exp(-((t - 1.55) / 0.05) ** 2)
    a = dict(L=(0.08 * np.sin(w + 0.5), 0.05 + 0.03 * np.sin(w), 0.05), R=(-0.08 * np.sin(w + 0.5), 0.05 + 0.03 * np.sin(w + 1), 0.05),
             open_=(0.10 + 0.20 * click, 0.10 + 0.20 * click))
    return b, a
def idle(t):
    c = Ctx(); b, a = _idle_p(t); body(c, **b); arms(c, **a); return c
IDLE0 = _idle_p(0.0)

def move(t):
    c = Ctx(); w = TAU * t / 1.0
    body(c, hover=HOVER_M + 0.02 * np.sin(2 * w), pitch=0.16 + 0.02 * np.sin(2 * w), roll=0.06 * np.sin(w), yaw=0.03 * np.sin(w + 0.5),
         side=0.015 * np.sin(w), prop=TAU * REV['Move'] * t / 1.0)
    arms(c, L=(-0.25, 0.10, 0.15 + 0.05 * np.sin(w)), R=(-0.25, 0.10, 0.15 - 0.05 * np.sin(w)), open_=(0.05, 0.05)); return c

def run(t):
    c = Ctx(); w = TAU * t / 0.6
    body(c, hover=HOVER_M + 0.015 * np.sin(2 * w), pitch=0.32 + 0.02 * np.sin(2 * w), roll=0.04 * np.sin(w), side=0.01 * np.sin(w),
         prop=TAU * REV['Run'] * t / 0.6)
    arms(c, L=(-0.55, 0.05, 0.35), R=(-0.55, 0.05, 0.35), open_=(0.0, 0.0)); return c

# ------------------------------------------------------------------ Attack (light): rear back, lunge, claw snap at 0.55
def _prop_angle(t, rps0, rps1, t0, t1):
    """integrated angle for a spin rate ramp rps0->rps1 over [t0, t1] (constant outside)"""
    if t <= t0: return TAU * rps0 * t
    if t >= t1: return TAU * (rps0 * t0 + 0.5 * (rps0 + rps1) * (t1 - t0) + rps1 * (t - t1))
    u = (t - t0) / (t1 - t0); return TAU * (rps0 * t0 + (rps0 * u + 0.5 * (rps1 - rps0) * u * u) * (t1 - t0))
def attack(t):
    c = Ctx()
    wu = seg(t, 0.0, 0.38); lu = seg(t, 0.40, 0.55); rc = seg(t, 0.75, 1.25)
    back = wu * (1 - lu) * (1 - rc); go = lu * (1 - rc)
    snap = seg(t, 0.50, 0.56); jit = damp(t, ATTACK_HIT_TIME, freq=24.0, decay=10.0) * (t >= ATTACK_HIT_TIME) * (1 - rc)
    body(c, hover=HOVER_M + 0.06 * back - 0.04 * go, fwd=-0.08 * back + 0.22 * go, pitch=-0.30 * back + 0.35 * go + 0.03 * jit,
         roll=0.02 * jit, prop=_prop_angle(t, 5.0, 9.0, 0.0, 0.38) if t < 0.9 else _prop_angle(0.9, 5.0, 9.0, 0.0, 0.38) + TAU * 7 * (t - 0.9))
    o = (0.75 * wu * (1 - snap) + 0.05 * rc)
    arms(c, L=(0.55 * back + 0.9 * go, 0.35 * back + 0.05 * go, -0.2 * back + 0.1 * go),
         R=(0.55 * back + 0.9 * go, 0.35 * back + 0.05 * go, -0.2 * back + 0.1 * go), open_=(o, o))
    return c

def hurt(t):
    c = Ctx(); k = seg(t, 0.0, 0.06)
    e = (damp(t, 0.06, freq=10.0, decay=7.0) if t >= 0.06 else k) * (1 - seg(t, 0.38, 0.5))
    body(c, hover=HOVER_M - 0.05 * abs(e), fwd=-0.08 * e, pitch=-0.35 * e, roll=0.25 * e, yaw=0.15 * e, prop=TAU * 4.0 * t)
    arms(c, L=(0.4 * e, 0.4 * abs(e), 0.0), R=(0.4 * e, 0.4 * abs(e), 0.0), open_=(0.5 * abs(e), 0.5 * abs(e))); return c

# ------------------------------------------------------------------ Death: sputter, drop, bounce, tip onto the side
DEATH_LIFT = {'t': None, 'y': None}
def _lift(t): return 0.0 if DEATH_LIFT['t'] is None else float(np.interp(t, DEATH_LIFT['t'], DEATH_LIFT['y']))
def death(t):
    c = Ctx()
    sp = seg(t, 0.0, 0.35); fall = ss((t - 0.30) / 0.32)
    bnc = 0.07 * np.exp(-((t - 0.78) / 0.07) ** 2) + 0.02 * np.exp(-((t - 0.98) / 0.05) ** 2)
    tip = ss((t - 0.70) / 0.45)
    shake = np.sin(TAU * 13 * t) * np.sin(np.pi * sp)
    h = HOVER_M * (1 - fall) + bnc
    prop = TAU * (5.0 * t - 2.0 * max(0.0, t - 0.2) ** 2) if t < 1.45 else TAU * (5.0 * 1.45 - 2.0 * 1.25 ** 2)
    body(c, hover=h + _lift(t), side=0.04 * tip, pitch=0.12 * shake - 0.15 * fall, roll=0.10 * shake - 1.30 * tip, yaw=0.3 * fall, prop=prop)
    arms(c, L=(0.3 * fall, 0.6 * tip, 0.4 * fall), R=(0.3 * fall, 0.2 * fall, 0.4 * fall), open_=(0.5 * fall, 0.6 * fall))
    return c

def respawn(t):
    c = Ctx(); up = ss((t - 0.15) / 0.85); g = 1 - up
    b0, a0 = IDLE0
    # prop spins up from 0 to the Idle rate (5 rev/s) and lands on angle 0 (mod 2pi) at the end
    prop = _prop_angle(t, 0.0, 5.0, 0.0, 0.6)       # 0 -> 5 rev/s by 0.6 s; exactly 6 revolutions at 1.5 s = Idle(0)
    body(c, hover=b0['hover'] * up, fwd=b0['fwd'] * up, side=b0['side'] * up, pitch=b0['pitch'] * up + 0.10 * np.sin(np.pi * up) * g,
         roll=b0['roll'] * up, yaw=b0['yaw'] * up, prop=prop)
    a = {k: (tuple(up * v for v in a0[k])) for k in a0}
    a['open_'] = tuple(v + 0.3 * np.sin(np.pi * seg(t, 0.9, 1.3)) for v in a['open_'])
    arms(c, **a); return c

CLIP_FN = {'Idle': idle, 'Move': move, 'Run': run, 'Attack': attack, 'Hurt': hurt, 'Death': death, 'Respawn': respawn}
