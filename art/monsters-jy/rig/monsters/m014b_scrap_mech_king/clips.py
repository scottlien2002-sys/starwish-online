"""M014 廢棄機甲王 clips (BOSS) — a colossal rusted mech. Plates never bend; weight comes from the slow torso rock
over stomping feet, pendulum fists and long impact shakes. The upper body (Chest) can twist on the pelvis.
- Move: ponderous stomp walk; Run: lumbering charge (shorter period, higher lift, fists pumping) — separate gait
- Attack (fire, BOSS SLAM): a long, readable wind-up — rears back and lifts both fists high over the head
  (telegraph window 0.15-1.35 s, see EXTRA_META.bossAttack), double-fist ground slam in front (hit 1.35 s),
  long shake, heavy recovery
- AttackCoreBlast (fire, BOSS skill 2 "魔導核心噴射", V1.1): braces (right foot back), spreads both arms open and leans
  back so the chest core is exposed while it charges (0.20-1.60 s, telegraph = forward cone), thrusts the chest
  forward and vents a fire jet from the core (1.60-2.30 s, recoil shudder), then settles back to exactly Idle(0).
- Hurt: rocks back on its heels; Death: knees buckle, topples forward onto its fists and face, settles
- Respawn: reboots — pushes itself up from a crouch, raises one fist, lands exactly on Idle(0)."""
import numpy as np
from starwish_rig.mathx import seg, damp, ss, rot, m2q
from starwish_rig.skeleton import Pose
from .config import SK

TAU = 2 * np.pi
X, Y, Z = np.eye(3)
LEGS = ['L', 'R']
TOE = {k: SK.tail[SK.idx[SK.limbs[k].end]].copy() for k in LEGS}
CLIPS = {'Idle': (3.6, True, 30), 'Move': (1.4, True, 60), 'Run': (0.96, True, 60), 'Attack': (2.6, False, 60),
         'Hurt': (0.7, False, 60), 'Death': (2.6, False, 60), 'Respawn': (2.0, False, 60),
         'AttackCoreBlast': (3.0, False, 60)}
ATTACK_HIT_TIME = 1.35
CORE_CHARGE = (0.20, 1.60)        # charge window (telegraph)
CORE_JET = (1.60, 2.30)           # fire jet window (hit window)
EXTRA_META = {}   # filled by build.py (bossAttack telegraph + impact zone measured from the clip)
MOVE_SPEED = 1.20
RUN_SPEED = 2.60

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
IDLE_T = 3.6
def _idle_p(t):
    w = TAU * t / IDLE_T
    return (dict(down=0.012 * (0.5 - 0.5 * np.cos(2 * w)), roll=0.020 * np.sin(w), yaw=0.04 * np.sin(w + 0.9), pitch=0.015 * np.sin(2 * w)),
            dict(R=(0.05 * np.sin(w + 0.5), 0.03 + 0.02 * np.sin(2 * w), 0.05), L=(-0.05 * np.sin(w + 0.5), 0.03 + 0.02 * np.sin(2 * w + 0.4), 0.05),
                 fist_R=0.04 * np.sin(w), fist_L=-0.04 * np.sin(w)))
def idle(t):
    c = Ctx(); bp, ap = _idle_p(t); body(c, **bp); arms(c, **ap); plant(c); return c
IDLE0 = _idle_p(0.0)

def _foot(ph, duty, travel, lift, offset, toe_off=0.0):   # mech feet stay flat (stomp)
    p = (ph - offset) % 1.0
    if p < duty:
        s = p / duty; return travel * (0.5 - s), 0.0, toe_off * ss((s - 0.78) / 0.22)
    s = (p - duty) / (1 - duty); sh = min(1.0, s / 0.82)
    return travel * (-0.5 + (0.5 - 0.5 * np.cos(np.pi * sh))), lift * np.sin(np.pi * s) ** 0.8, toe_off * (1 - ss(s / 0.3))

def stepper(t, g, speed, lean, arm_amp, roll_amp, bounce):
    c = Ctx(); ph = (t / g['period']) % 1.0; w = TAU * ph; sway = np.sin(w)
    travel = speed * g['duty'] * g['period']
    stomp = np.exp(-(((ph % 0.5) - 0.02) / 0.05) ** 2)          # impact dip right after each foot lands
    body(c, down=g['crouch'] - bounce * np.cos(2 * w) + 0.03 * stomp, side=0.05 * sway, roll=-roll_amp * sway,
         yaw=0.07 * np.sin(w + 0.3), pitch=lean + 0.01 * stomp)
    arms(c, R=(arm_amp * np.sin(w), 0.06, 0.15 + 0.10 * np.sin(w)), L=(-arm_amp * np.sin(w), 0.06, 0.15 - 0.10 * np.sin(w)),
         fist_R=0.08 * np.sin(w - 0.5), fist_L=-0.08 * np.sin(w - 0.5))
    for k, off in (('L', 0.0), ('R', 0.5)):
        dz, dy, p = _foot(ph, g['duty'], travel, g['lift'], off)
        c.leg(k, TOE[k] + np.array([0, dy, dz]), p)
    return c

MOVE = dict(period=1.4, duty=0.62, lift=0.16, crouch=0.08)
RUN = dict(period=0.96, duty=0.50, lift=0.24, crouch=0.14)
def move(t): return stepper(t, MOVE, MOVE_SPEED, 0.03, 0.22, 0.04, 0.03)
def run(t): return stepper(t, RUN, RUN_SPEED, 0.10, 0.40, 0.05, 0.05)

# ------------------------------------------------------------------ Attack (fire, BOSS): long wind-up, double-fist slam, hit 1.35
def attack(t):
    c = Ctx()
    up = ss((t - 0.15) / 0.85) * (1 - ss((t - 1.12) / 0.23))          # rear back + lift fists (0.15 -> 1.0), hold, drop
    dn = ss((t - 1.12) / 0.23) * (1 - ss((t - 1.90) / 0.65))
    quiver = np.sin(TAU * 9 * t) * seg(t, 0.75, 1.10) * (1 - seg(t, 1.10, 1.14))   # strain at the top of the wind-up
    imp = damp(t, ATTACK_HIT_TIME, freq=11.0, decay=6.0) * (t >= ATTACK_HIT_TIME) * (1 - seg(t, 1.9, 2.3))
    body(c, **_mix(IDLE0[0], 1.0, dict(down=0.05 * up + 0.55 * dn + 0.04 * imp, fwd=-0.12 * up + 0.24 * dn,
                                       pitch=-0.20 * up + 0.48 * dn + 0.02 * imp + 0.01 * quiver)))
    c.r('Chest', c.axis('Root', 0), -0.12 * up + 0.10 * dn)
    arms(c, **_mix(IDLE0[1], 1.0, dict(R=(2.3 * up + 1.0 * dn, 0.30 * up, 0.5 * up - 0.75 * dn), L=(2.3 * up + 1.0 * dn, 0.30 * up, 0.5 * up - 0.75 * dn),
                                       fist_R=0.3 * up - 0.2 * dn, fist_L=0.3 * up - 0.2 * dn)))
    step = seg(t, 1.0, 1.3) * (1 - seg(t, 1.95, 2.5))
    c.leg('L', TOE['L'] + np.array([0, 0.25 * np.sin(np.pi * seg(t, 1.0, 1.3)) + 0.15 * np.sin(np.pi * seg(t, 1.95, 2.5)), 0.55 * step]),
          0.2 * np.sin(np.pi * seg(t, 1.0, 1.3)))
    c.leg('R', TOE['R'], 0.15 * dn)
    return c

def hurt(t):
    c = Ctx(); k = seg(t, 0.0, 0.08)
    e = (damp(t, 0.08, freq=7.0, decay=6.0) if t >= 0.08 else k) * (1 - seg(t, 0.52, 0.7))
    body(c, **_mix(IDLE0[0], 1.0, dict(fwd=-0.09 * e, pitch=-0.10 * e, roll=0.04 * e, down=0.04 * e)))
    arms(c, **_mix(IDLE0[1], 1.0, dict(R=(-0.3 * e, 0.2 * e, 0.2 * e), L=(-0.3 * e, 0.2 * e, 0.2 * e))))
    plant(c); return c

# ------------------------------------------------------------------ Death: buckle and topple forward
DEATH_LIFT = {'t': None, 'y': None}
def _lift(t): return 0.0 if DEATH_LIFT['t'] is None else float(np.interp(t, DEATH_LIFT['t'], DEATH_LIFT['y']))
def death(t):
    c = Ctx()
    sh = np.sin(TAU * 8 * t) * np.sin(np.pi * seg(t, 0.0, 0.6))
    bk = ss((t - 0.25) / 0.50); f = ss((t - 0.60) / 0.95)
    bounce = damp(t, 1.55, freq=8.0, decay=7.0) * (t >= 1.55) * 0.04
    ang = 1.45 * f - bounce
    pz = max(TOE['L'][2], TOE['R'][2]) + 0.45
    Rx = rot(X, ang); piv = np.array([0, 0, pz * 0.8]); i = SK.idx['Root']
    c.rot[i] = m2q(Rx); c.pos[i] = piv - Rx @ piv + np.array([0, _lift(t) - 0.19 * bk, 0.0]); c.fk()
    body(c, roll=0.03 * sh, yaw=0.03 * sh, pitch=0.05 * bk)
    arms(c, R=(0.3 * bk + 1.3 * f, 0.4 * f, 0.4 * f), L=(0.3 * bk + 1.2 * f, 0.5 * f, 0.5 * f), fist_R=0.3 * f, fist_L=0.2 * f)
    Xw = c.axis('Root', 0)
    for k in LEGS:
        c.r(f'Thigh_{k}', Xw, 0.5 * bk - 0.2 * f); c.r(f'Shin_{k}', Xw, -0.6 * bk); c.r(f'Foot_{k}', Xw, 0.4 * bk)
    return c

def respawn(t):
    c = Ctx(); u = 1 - ss(t / 0.90); k = 1 - u
    th = np.sin(np.pi * seg(t, 1.0, 1.6))
    body(c, **_mix(IDLE0[0], k, dict(down=0.34 * u, pitch=0.35 * u - 0.05 * th, fwd=0.08 * u)))
    arms(c, **_mix(IDLE0[1], k, dict(R=(0.7 * u + 1.3 * th, 0.1 * u - 0.15 * th, 0.3 * u + 1.6 * th), L=(0.7 * u, 0.1 * u, 0.3 * u), fist_R=0.2 * th)))
    plant(c, {'L': 0.0, 'R': 0.0}); return c


# ------------------------------------------------------------------ AttackCoreBlast (BOSS skill 2): charge core, fire jet
def attack_core(t):
    c = Ctx()
    c0, c1 = CORE_CHARGE; j0, j1 = CORE_JET
    ch = ss((t - c0) / 0.6)                                   # open up / lean back
    rel = ss((t - j0) / 0.10)                                 # release: thrust forward
    rec = ss((t - j1) / (3.0 - j1 - 0.05))                    # recovery to Idle(0)
    hold = ch * (1 - rel)
    jet = rel * (1 - rec)
    hum = np.sin(TAU * 7 * t) * seg(t, 0.9, c1) * (1 - rel)   # building tremble at the end of the charge
    kick = damp(t, j0, freq=9.0, decay=5.0) * (t >= j0) * (1 - rec)
    shud = np.sin(TAU * 16 * t) * jet                         # jet recoil shudder
    brace = ss((t - 0.05) / 0.35) * (1 - rec)
    body(c, **_mix(IDLE0[0], 1.0, dict(down=0.10 * brace + 0.02 * hum, fwd=-0.10 * hold + 0.10 * jet - 0.06 * kick,
                                       pitch=-0.10 * hold + 0.10 * jet - 0.05 * kick + 0.006 * shud, roll=0.004 * shud)))
    Xr = c.axis('Root', 0)
    c.r('Chest', Xr, -0.14 * hold + 0.12 * jet + 0.01 * hum)
    c.r('Head', c.axis('Chest', 0), 0.10 * hold - 0.05 * jet)
    arms(c, **_mix(IDLE0[1], 1.0, dict(R=(-0.45 * hold - 0.25 * jet, 0.55 * hold + 0.45 * jet, 0.55 * hold + 0.3 * jet),
                                       L=(-0.45 * hold - 0.25 * jet, 0.55 * hold + 0.45 * jet, 0.55 * hold + 0.3 * jet),
                                       fist_R=-0.3 * (hold + jet), fist_L=-0.3 * (hold + jet))))
    st = brace
    c.leg('R', TOE['R'] + np.array([0, 0.18 * np.sin(np.pi * seg(t, 0.05, 0.40)) + 0.15 * np.sin(np.pi * seg(t, j1 + 0.05, 2.85)), -0.30 * st]), 0.0)
    c.leg('L', TOE['L'], 0.0)
    return c

CLIP_FN = {'Idle': idle, 'Move': move, 'Run': run, 'Attack': attack, 'Hurt': hurt, 'Death': death, 'Respawn': respawn, 'AttackCoreBlast': attack_core}
