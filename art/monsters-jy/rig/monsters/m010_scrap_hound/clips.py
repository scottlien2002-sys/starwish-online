"""M010 廢材獵犬 clips — a scrappy junkyard wolf-dog. Fur moves softly, scrap armour rides rigidly on the spine.
- Idle: alert guard stance, breathing, ear twitches, slow tail wag, sniffs left/right
- Move: brisk trot (diagonal pairs); Run: rotary half-bound with a real flight phase (separate gait, not Move sped up)
- Attack (wood): crouch and growl, pounce forward and snap the jaw shut on the target (hit 0.58 s), shake, back off
- Hurt: yelp recoil to the side; Death: legs buckle, rolls onto its right side, tail drops; Respawn: gets up, full-body
  shake, lands exactly on Idle(0)."""
import numpy as np
from starwish_rig.mathx import seg, damp, rot, m2q, ss
from starwish_rig.skeleton import Pose
from starwish_rig.archetypes import quadruped as Q
from .config import SK

TAU = 2 * np.pi
X, Y, Z = np.eye(3)
NAMES = Q.QuadNames(ears=('Ear_L', 'Ear_R'), tail=('Tail_01', 'Tail_02', 'Tail_03', 'Tail_04'))
LEGS = list(SK.limbs)
TOE = {k: SK.tail[SK.idx[SK.limbs[k].end]].copy() for k in LEGS}
CLIPS = {'Idle': (3.0, True, 30), 'Move': (0.60, True, 60), 'Run': (0.42, True, 90), 'Attack': (1.4, False, 60),
         'Hurt': (0.5, False, 60), 'Death': (1.3, False, 60), 'Respawn': (1.2, False, 60)}
ATTACK_HIT_TIME = 0.58
MOVE_SPEED = 0.70
RUN_SPEED = 1.80

class Ctx(Pose):
    def __init__(self): super().__init__(SK)
    def leg(self, leg, toe, pitch=0.0):
        return self.solve_limb(leg, toe, pitch, lateral=self.axis('Root', 0), pivot_in_root_frame=True)

def body(c, sh=(0.0, 0.0), hip=(0.0, 0.0), jaw=0.0, **kw):
    Q.body(c, NAMES, girdle={'FL': sh[0], 'FR': sh[1], 'BL': hip[0], 'BR': hip[1]}, **kw)
    if jaw: c.rot_world('Jaw', c.axis('Head', 0), jaw)        # jaw>0 opens (lower jaw drops)

def plant(c, pitch=None):
    for k in LEGS: c.leg(k, TOE[k], 0.0 if pitch is None else pitch.get(k, 0.0))

def _scale(p, k):
    return {a: (tuple(k * v for v in b) if isinstance(b, tuple) else k * b) for a, b in p.items()}
def _add(p, **kw):
    out = dict(p)
    for a, b in kw.items():
        if a in out and isinstance(b, tuple): out[a] = tuple(u + v for u, v in zip(out[a], b))
        else: out[a] = out.get(a, 0.0) + b
    return out

# ------------------------------------------------------------------ Idle
IDLE_T = 3.0
def _idle_p(t):
    w = TAU * t / IDLE_T; br = np.sin(2 * w)
    sniff = np.sin(w) * np.sin(w * 0.5) ** 2
    twL = np.exp(-((t - 0.9) / 0.06) ** 2); twR = np.exp(-((t - 2.1) / 0.06) ** 2)
    return dict(down=0.004 * (0.5 - 0.5 * np.cos(2 * w)), roll=0.008 * np.sin(w), spine_pitch=-0.006 * br, chest_pitch=-0.010 * br,
                neck_pitch=0.015 * br, head_pitch=-0.02 * br, head_yaw=0.16 * sniff, head_roll=0.05 * sniff,
                ears=(0.25 * twL, 0.25 * twR), ears_out=(0.05 * br + 0.10 * twL, 0.05 * br + 0.10 * twR),
                tail=(0.04 * np.sin(2 * w), 0.05 * np.sin(2 * w - 0.5), 0.05 * np.sin(2 * w - 1.0), 0.05 * np.sin(2 * w - 1.5)),
                tail_yaw=(0.12 * np.sin(2 * w), 0.16 * np.sin(2 * w - 0.6), 0.18 * np.sin(2 * w - 1.2), 0.18 * np.sin(2 * w - 1.8)))
def idle(t):
    c = Ctx(); body(c, **_idle_p(t)); plant(c); return c
IDLE0 = _idle_p(0.0)

# ------------------------------------------------------------------ Move: trot
MOVE_GAIT = Q.make_gait('trot', period=0.60, speed=MOVE_SPEED, duty={k: 0.55 for k in LEGS}, phase=Q.TROT_PHASE,
                        lift={'FL': 0.06, 'FR': 0.06, 'BL': 0.05, 'BR': 0.05},
                        push={'F': 0.30, 'B': 0.30}, curl={'F': 0.7, 'B': 0.45},
                        reach_fwd={'FL': 0.0, 'FR': 0.0, 'BL': 0.0, 'BR': 0.0})
def move(t):
    c = Ctx(); g = MOVE_GAIT; ph = (t / g.period) % 1.0; w = TAU * ph
    wave = {k: Q.stance_phase_wave(g, k, ph) for k in LEGS}
    body(c, down=0.018 - 0.010 * np.cos(2 * w), pitch=0.010 * np.sin(2 * w), roll=0.025 * np.sin(w), yaw=0.03 * np.sin(w),
         spine_yaw=0.02 * np.sin(w), neck_pitch=0.04, head_pitch=-0.03 - 0.025 * np.sin(2 * w), head_roll=-0.02 * np.sin(w),
         ears=(0.12, 0.12), ears_out=(0.06 * np.sin(2 * w - 1.0),) * 2,
         tail=(0.05, 0.05 * np.sin(2 * w - 0.8), 0.06 * np.sin(2 * w - 1.4), 0.06 * np.sin(2 * w - 2.0)),
         tail_yaw=(0.10 * np.sin(w - 0.6), 0.14 * np.sin(w - 1.2), 0.16 * np.sin(w - 1.8), 0.16 * np.sin(w - 2.4)),
         sh=(0.10 * wave['FL'], 0.10 * wave['FR']), hip=(0.08 * wave['BL'], 0.08 * wave['BR']))
    Q.place_feet(c, g, ph, TOE, LEGS)
    return c

# ------------------------------------------------------------------ Run: rotary half-bound with flight
RUN_GAIT = Q.make_gait('half_bound', period=0.42, speed=RUN_SPEED,
                       duty={'BL': 0.30, 'BR': 0.30, 'FL': 0.28, 'FR': 0.28},
                       phase={'BL': 0.0, 'BR': 0.06, 'FL': 0.44, 'FR': 0.52},
                       lift={'FL': 0.08, 'FR': 0.08, 'BL': 0.07, 'BR': 0.07},
                       push={'F': 0.45, 'B': 0.45}, curl={'F': 0.9, 'B': 0.55}, arrive=0.84,
                       reach_fwd={'FL': 0.0, 'FR': 0.0, 'BL': 0.0, 'BR': 0.0})
def _bump(ph, c, w):
    d = (ph - c + 0.5) % 1.0 - 0.5; return np.exp(-(d / w) ** 2)
def run(t):
    c = Ctx(); g = RUN_GAIT; ph = (t / g.period) % 1.0
    hind = _bump(ph, 0.17, 0.11); front = _bump(ph, 0.63, 0.11); fly1 = _bump(ph, 0.40, 0.08); fly2 = _bump(ph, 0.90, 0.08)
    down = 0.03 + 0.02 * (hind + front) - 0.015 * (fly1 + fly2)
    pitch = -0.06 * hind + 0.07 * front - 0.02 * fly1 + 0.02 * fly2
    wave = {k: Q.stance_phase_wave(g, k, ph) for k in LEGS}
    body(c, down=down, pitch=pitch, roll=0.012 * np.sin(TAU * ph), spine_pitch=-0.035 * fly1 + 0.035 * fly2,
         chest_pitch=0.015 * (fly2 - fly1), neck_pitch=-0.10 - 0.5 * pitch, head_pitch=0.06 - 0.5 * pitch,
         ears=(0.45, 0.45), ears_out=(0.05 * np.sin(TAU * ph - 1.3),) * 2,
         tail=(-0.15 + 0.08 * np.sin(TAU * ph - 1.0), 0.08 * np.sin(TAU * ph - 1.6), 0.08 * np.sin(TAU * ph - 2.2),
               0.08 * np.sin(TAU * ph - 2.8)),
         sh=(0.22 * wave['FL'], 0.22 * wave['FR']), hip=(0.16 * wave['BL'], 0.16 * wave['BR']))
    Q.place_feet(c, g, ph, TOE, LEGS)
    return c

# ------------------------------------------------------------------ Attack (wood): crouch, pounce and bite, hit 0.58 s
def attack(t):
    c = Ctx()
    cr = seg(t, 0.0, 0.38)                       # crouch & growl
    lu = seg(t, 0.40, 0.56)                      # pounce
    bk = seg(t, 0.80, 1.30)                      # back off to stance
    snap = np.exp(-((t - ATTACK_HIT_TIME) / 0.035) ** 2)
    shake = np.sin(TAU * 7 * seg(t, ATTACK_HIT_TIME, 0.80)) * np.sin(np.pi * seg(t, ATTACK_HIT_TIME, 0.80))
    crouch = cr * (1 - lu) * (1 - bk); lunge = lu * (1 - bk)
    growl = 0.010 * np.sin(TAU * 18 * t) * crouch
    jaw = 0.22 * seg(t, 0.36, 0.52) * (1 - seg(t, 0.54, 0.60)) + 0.06 * crouch * (1 - lu)
    body(c, down=0.045 * crouch - 0.02 * np.sin(np.pi * lu) * (1 - bk) + 0.01 * lunge, fwd=-0.03 * crouch + 0.10 * lunge,
         pitch=0.06 * crouch - 0.06 * np.sin(np.pi * lu) + 0.05 * lunge + 0.03 * snap, spine_pitch=0.02 * crouch,
         neck_pitch=0.10 * crouch - 0.04 * lunge, head_pitch=-0.10 * crouch + 0.10 * lunge + 0.12 * snap + growl,
         head_yaw=0.10 * shake, head_roll=0.20 * shake, jaw=jaw,
         ears=(0.55 * crouch + 0.35 * lunge, 0.55 * crouch + 0.35 * lunge), ears_out=(0.15 * crouch,) * 2,
         tail=(-0.25 * crouch + 0.1 * lunge, -0.06 * crouch, 0.0, 0.04 * crouch),
         tail_yaw=(0.08 * shake, 0.12 * shake, 0.14 * shake, 0.14 * shake),
         sh=(-0.15 * lunge, -0.15 * lunge), hip=(0.10 * lunge, 0.10 * lunge))
    for k, off in (('FL', 0.0), ('FR', 0.03)):
        st = seg(t, 0.40 + off, 0.56 + off); bb = seg(t, 0.85 + off, 1.20 + off)
        dz = 0.10 * st * (1 - bb); dy = 0.05 * np.sin(np.pi * st) + 0.03 * np.sin(np.pi * bb)
        c.leg(k, TOE[k] + np.array([0, dy, dz]), 0.5 * np.sin(np.pi * st) + 0.4 * np.sin(np.pi * bb))
    for k, off in (('BL', 0.0), ('BR', 0.03)):
        st = seg(t, 0.52 + off, 0.68 + off); bb = seg(t, 0.95 + off, 1.28 + off)
        dz = 0.05 * st * (1 - bb); dy = 0.03 * np.sin(np.pi * st) + 0.025 * np.sin(np.pi * bb)
        c.leg(k, TOE[k] + np.array([0, dy, dz]), 0.35 * np.sin(np.pi * st) + 0.3 * np.sin(np.pi * bb) + 0.25 * lu * (1 - st))
    return c

# ------------------------------------------------------------------ Hurt: yelp recoil
def hurt(t):
    c = Ctx(); k = seg(t, 0.0, 0.07)
    e = (damp(t, 0.07, freq=11.0, decay=8.0) if t >= 0.07 else k) * (1 - seg(t, 0.38, 0.50))
    body(c, down=0.025 * e, fwd=-0.03 * e, side=0.015 * e, pitch=-0.04 * e, roll=0.05 * e, neck_pitch=-0.08 * e,
         head_pitch=-0.18 * e, head_yaw=-0.15 * e, head_roll=0.10 * e, jaw=0.10 * max(e, 0.0),
         ears=(0.6 * abs(e), 0.6 * abs(e)), tail=(-0.30 * e, -0.08 * e, 0.0, 0.05 * e))
    plant(c); return c

# ------------------------------------------------------------------ Death: buckle and roll onto the right side
DEATH_PIVOT_X = -0.20
DEATH_LIFT = {'t': None, 'y': None}
def _lift(t): return 0.0 if DEATH_LIFT['t'] is None else float(np.interp(t, DEATH_LIFT['t'], DEATH_LIFT['y']))
def death(t):
    c = Ctx()
    b = seg(t, 0.0, 0.30); f = seg(t, 0.22, 0.78); s = seg(t, 0.76, 0.92)
    Rz = rot(Z, -(1.42 * f - 0.05 * np.sin(np.pi * s))); piv = np.array([DEATH_PIVOT_X, 0, 0]); i = SK.idx['Root']
    c.rot[i] = m2q(Rz); c.pos[i] = piv - Rz @ piv + np.array([-0.06 * f, _lift(t), 0]); c.fk()
    body(c, down=0.05 * b * (1 - f), pitch=0.05 * b - 0.03 * f, neck_pitch=0.15 * b - 0.10 * f, head_pitch=0.25 * b - 0.05 * f,
         head_roll=0.25 * f, head_yaw=-0.10 * f, jaw=0.10 * f, ears=(0.6 * b, 0.6 * b), ears_out=(0.2 * f, -0.3 * f),
         tail=(-0.30 * b - 0.15 * f, -0.08 * b, 0.05 * f, 0.08 * f))
    Wr = c.W[i]
    for k in LEGS:
        local = TOE[k] + np.array([0.0, 0.03 * f, (0.03 if k[0] == 'F' else -0.03) * f])
        c.leg(k, Wr[:3, :3] @ local + Wr[:3, 3], 0.4 * f)
    return c

# ------------------------------------------------------------------ Respawn: up from a crouch, full-body shake -> Idle(0)
def respawn(t):
    c = Ctx(); u = 1 - ss(t / 0.40)
    sk = seg(t, 0.40, 0.95); shake = np.sin(TAU * 4.5 * sk) * np.sin(np.pi * sk)
    p = _scale(IDLE0, 1 - u)
    p = _add(p, down=0.06 * u, pitch=0.08 * u, neck_pitch=0.12 * u, head_pitch=0.10 * u, roll=0.03 * shake,
             head_roll=-0.30 * shake, head_yaw=0.06 * shake, ears=(0.5 * u, 0.5 * u), ears_out=(0.25 * abs(shake),) * 2,
             tail=(-0.30 * u, -0.06 * u, 0.0, 0.04 * u), tail_yaw=(0.10 * shake, 0.08 * shake, 0.06 * shake, 0.05 * shake))
    body(c, **p); plant(c); return c

CLIP_FN = {'Idle': idle, 'Move': move, 'Run': run, 'Attack': attack, 'Hurt': hurt, 'Death': death, 'Respawn': respawn}
