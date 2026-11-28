"""M008 垃圾史萊姆 clips — a gooey hopper. Everything is jelly: squash before a hop, stretch in the air, splat on landing.
The face is one rigid weight set riding the jelly. The pot lid is rigid and lags behind the body (bounces on landings, flips up on the attack, slides off on death).
Attack (water): rear back and swell, then body-slam forwards with a splash (hit 0.62 s).
All motion is translation of the jelly bones (Top / Body / bulges / Lid) — the face never stretches."""
import numpy as np
from starwish_rig.mathx import seg, damp, ss, rot
from starwish_rig.skeleton import Pose
from .config import SK, SCALE, LID_PLANE
from starwish_rig.mathx import q2m, m2q, qaxis

TAU = 2 * np.pi
X, Y, Z = np.eye(3)
CLIPS = {'Idle': (2.4, True, 30), 'Move': (0.9, True, 60), 'Run': (0.55, True, 60), 'Attack': (1.4, False, 60),
         'Hurt': (0.55, False, 60), 'Death': (1.8, False, 60), 'Respawn': (1.2, False, 60)}
ATTACK_HIT_TIME = 0.62
MOVE_SPEED = 0.6
RUN_SPEED = 1.6
EXTRA_META = {'kind': 'jelly (no feet)', 'contact': 'whole base; no foot-slide test (hops)'}

KEYS = ('root_y', 'root_z', 'top_dy', 'top_dz', 'top_dx', 'body_dy', 'body_dz', 'bul', 'bulF', 'bulB', 'bulLR', 'rim_dy',
        'lid_up', 'lid_tilt_x', 'lid_tilt_z', 'lid_dx', 'face_up', 'face_dz')

def P(**kw):
    p = {k: 0.0 for k in KEYS}; p.update(kw); return p

def mix(a, b, u):
    return {k: a[k] * (1 - u) + b[k] * u for k in KEYS}

def add(a, b, k=1.0):
    return {key: a[key] + k * b[key] for key in KEYS}

class Ctx(Pose):
    def __init__(self): super().__init__(SK)

def apply(p):
    """build a pose from jelly parameters (metres / radians)."""
    c = Ctx()
    c.move_world('Root', [0, p['root_y'], p['root_z']])
    c.move_world('Body', [0, p['body_dy'], p['body_dz']])
    c.move_world('Top', [p['top_dx'], p['top_dy'], p['top_dz']])
    b = p['bul']
    c.move_world('Bulge_F', [0, 0, b + p['bulF']]); c.move_world('Bulge_B', [0, 0, -(b + p['bulB'])])
    c.move_world('Bulge_L', [b + p['bulLR'], 0, 0]); c.move_world('Bulge_R', [-(b + p['bulLR']), 0, 0])
    c.move_world('Rim', [0, p['rim_dy'], 0])
    c.move_world('Lid', [p['lid_dx'], p['lid_up'], 0])
    c.rot_world('Lid', X, p['lid_tilt_x']); c.rot_world('Lid', Z, p['lid_tilt_z'])
    return c

# ------------------------------------------------------------------ Idle: slow wobbling breath, lid rocks a little
IDLE_T = 2.4
def idle_p(t):
    w = TAU * t / IDLE_T
    return P(top_dy=-0.018 * (0.5 - 0.5 * np.cos(w)), bul=0.010 * (0.5 - 0.5 * np.cos(w)), top_dx=0.006 * np.sin(w + 0.7),
             top_dz=0.008 * np.sin(2 * w), lid_tilt_x=0.04 * np.sin(w - 0.9), lid_tilt_z=0.03 * np.sin(2 * w - 0.5),
             face_up=0.004 * np.sin(w - 0.4), rim_dy=0.002 * np.sin(2 * w))
def idle(t): return apply(idle_p(t))
IDLE0 = idle_p(0.0)

# ------------------------------------------------------------------ hop (Move / Run share the gait, Run is bigger and leaning)
def hop_p(ph, height, lean, squash):
    """ph 0..1: 0-.22 squash, .22-.34 push-off stretch, .34-.76 airborne, .76-.86 landing splat, .86-1 settle"""
    sq = np.sin(np.pi * seg(ph, 0.0, 0.30)) * (ph < 0.30)
    st = np.sin(np.pi * seg(ph, 0.20, 0.50)) * ((ph > 0.20) & (ph < 0.50))
    air = np.clip((ph - 0.30) / 0.46, 0, 1); airborne = (ph > 0.30) & (ph < 0.76)
    yy = height * 4 * air * (1 - air) if airborne else 0.0
    land = np.exp(-((ph - 0.80) / 0.05) ** 2); jig = damp(ph, 0.80, freq=40.0, decay=12.0) * (ph >= 0.80)
    return P(root_y=yy, top_dy=-squash * sq + 0.7 * squash * st - 1.1 * squash * land + 0.012 * jig,
             bul=0.6 * squash * sq - 0.35 * squash * st + 0.7 * squash * land - 0.006 * jig,
             top_dz=lean * (0.5 + 0.5 * st) - 0.4 * lean * land, body_dz=0.4 * lean,
             lid_up=0.012 * land + 0.006 * jig + 0.006 * st, lid_tilt_x=-0.05 * st + 0.06 * land,
             lid_tilt_z=0.03 * np.sin(TAU * ph), face_up=-0.004 * land, rim_dy=-0.004 * st)

def move(t): return apply(add(IDLE0, hop_p((t / CLIPS['Move'][0]) % 1.0, 0.07, 0.012, 0.050)))
def run(t): return apply(add(IDLE0, hop_p((t / CLIPS['Run'][0]) % 1.0, 0.12, 0.035, 0.070)))

# ------------------------------------------------------------------ Attack: rear back & swell, body-slam forwards (hit 0.62)
def attack(t):
    up = ss(t / 0.42) * (1 - ss((t - 0.46) / 0.12))                       # wind-up, held 0.42-0.46
    sl = ss((t - 0.46) / 0.16) * (1 - ss((t - 0.85) / 0.45))             # slam 0.46-0.62, recover 0.85-1.30
    imp = np.exp(-((t - ATTACK_HIT_TIME) / 0.05) ** 2) * (t > 0.55)
    jig = damp(t, ATTACK_HIT_TIME, freq=28.0, decay=8.0) * (t >= ATTACK_HIT_TIME)
    e = P(top_dy=0.07 * up - 0.09 * sl - 0.03 * imp + 0.012 * jig, top_dz=-0.06 * up + 0.10 * sl, body_dz=-0.025 * up + 0.05 * sl,
          root_z=-0.04 * up + 0.16 * sl, bul=0.015 * up + 0.035 * sl + 0.02 * imp - 0.008 * jig, bulF=-0.02 * up + 0.05 * sl, bulB=0.03 * up - 0.01 * sl,
          lid_up=0.006 * up + 0.018 * imp, lid_tilt_x=-0.06 * up + 0.10 * imp + 0.03 * sl, lid_tilt_z=0.05 * imp,
          face_up=0.02 * up - 0.01 * sl, rim_dy=0.006 * imp)
    return apply(add(IDLE0, e))

# ------------------------------------------------------------------ Hurt: squashed flat by the blow, jiggles back
def hurt(t):
    k = seg(t, 0.0, 0.06); e = (damp(t, 0.06, freq=24.0, decay=9.0) if t >= 0.06 else k) * (1 - seg(t, 0.42, 0.55))
    return apply(add(IDLE0, P(top_dy=-0.08 * e, top_dz=-0.05 * e, body_dz=-0.03 * e, bul=0.05 * e, lid_up=0.012 * e,
                              lid_tilt_x=-0.08 * e, lid_tilt_z=0.05 * e, face_up=-0.01 * e)))

# ------------------------------------------------------------------ Death: shudder, melt into the puddle, lid slides off and lands flat
DEATH_LIFT = {'t': None, 'y': None}
def _lift(t): return 0.0 if DEATH_LIFT['t'] is None else float(np.interp(t, DEATH_LIFT['t'], DEATH_LIFT['y']))
def death(t):
    """the lid stays seated on the jelly (the source dome has no surface under it): it sinks with the melting top."""
    sh = np.sin(TAU * 9 * t) * np.sin(np.pi * seg(t, 0.0, 0.45))
    melt = ss((t - 0.30) / 1.10)
    jig = damp(t, 1.40, freq=18.0, decay=9.0) * (t >= 1.40)
    e = P(top_dy=-0.26 * melt + 0.01 * sh + 0.006 * jig, body_dy=-0.04 * melt, top_dx=0.01 * sh + 0.03 * melt, bul=0.15 * melt,
          bulF=0.04 * melt, bulLR=0.02 * melt, rim_dy=-0.004 * melt, lid_tilt_z=-0.05 * melt, lid_tilt_x=0.03 * melt, lid_up=-0.012 * melt,
          face_up=-0.10 * melt - 0.45 * (-0.26 * melt), face_dz=0.06 * melt, root_y=_lift(t))
    return apply(add(mix(IDLE0, P(), melt), e))

# ------------------------------------------------------------------ Respawn: rises out of the puddle, lid drops on and wobbles -> Idle(0)
def respawn(t):
    u = 1 - ss(t / 0.75)                                                  # 1 = melted .. 0 = formed
    bounce = damp(t, 0.85, freq=20.0, decay=10.0) * (t >= 0.85) * (1 - seg(t, 1.05, 1.2))
    pop = np.sin(np.pi * seg(t, 0.55, 0.85)) * (t < 0.85)
    e = P(top_dy=-0.26 * u + 0.012 * bounce + 0.03 * pop, body_dy=-0.04 * u, top_dx=0.03 * u, bul=0.15 * u - 0.02 * pop, bulF=0.04 * u,
          bulLR=0.02 * u, lid_up=-0.012 * u + 0.015 * pop + 0.006 * bounce, lid_tilt_z=-0.05 * u + 0.05 * bounce, lid_tilt_x=0.03 * u - 0.06 * pop,
          face_up=-0.10 * u - 0.45 * (-0.26 * u), face_dz=0.06 * u)
    return apply(add(IDLE0, e))

CLIP_FN = {'Idle': idle, 'Move': move, 'Run': run, 'Attack': attack, 'Hurt': hurt, 'Death': death, 'Respawn': respawn}
