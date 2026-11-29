"""Quadruped motion recipes (production-proven on M004 風羽狐).

Method: body rhythm on the spine chain (FK) + every paw placed by two-bone IK with a rigid paw that pivots
on its front floor-contact point. Locomotion is authored IN PLACE: a planted paw sweeps backwards at exactly
the gait's ground speed, so when the engine moves the root at that speed the paw is still in the world.

Use for: 4-legged mammals / reptiles (fox, deer, wolf, boar, lizard-like). Retune per species:
leg lengths decide the stride you can reach -> the natural speed per gait; do not copy the fox numbers."""
from dataclasses import dataclass, field
import numpy as np
from ..mathx import ss

@dataclass
class Gait:
    name: str
    period: float                 # s per full cycle (one loop of the clip)
    duty: dict                    # leg -> fraction of the cycle the paw is planted
    phase: dict                   # leg -> phase offset of touchdown (0..1)
    stride: dict                  # leg -> stance travel (m) = speed * duty * period
    lift: dict                    # leg -> swing apex height (m)
    push: dict = field(default_factory=lambda: {'F': 0.55, 'B': 0.45})   # heel-off pitch at the end of stance (rad)
    curl: dict = field(default_factory=lambda: {'F': 1.10, 'B': 0.60})   # paw tuck during swing (rad)
    arrive: float = 0.86          # fraction of swing at which the paw has arrived horizontally (then sets down)
    reach_fwd: dict = field(default_factory=dict)   # leg -> extra forward shift of the whole stance window (m)

    def speed(self, leg):
        return self.stride[leg] / (self.duty[leg] * self.period)

def make_gait(name, period, speed, duty, phase, lift, **kw):
    """stride is derived from speed so every paw is exactly stationary in the world during stance."""
    stride = {k: speed * duty[k] * period for k in duty}
    return Gait(name, period, duty, phase, stride, lift, **kw)

# Footfall presets (phase of touchdown). Speeds/periods must be tuned per monster.
TROT_PHASE = {'FL': 0.0, 'BR': 0.0, 'FR': 0.5, 'BL': 0.5}                   # diagonal pairs
WALK_PHASE = {'BL': 0.0, 'FL': 0.25, 'BR': 0.5, 'FR': 0.75}                 # lateral-sequence walk
TRANSVERSE_GALLOP_PHASE = {'BL': 0.0, 'BR': 0.10, 'FL': 0.42, 'FR': 0.52}  # hinds, flight-less gap, fronts
HALF_BOUND_PHASE = {'BL': 0.0, 'BR': 0.05, 'FL': 0.40, 'FR': 0.50}

def foot(gait, leg, ph):
    """(dz, dy, pitch) offset of the paw contact point for leg at cycle phase ph."""
    F = leg[0]
    duty, stride, lift = gait.duty[leg], gait.stride[leg], gait.lift[leg]
    fwd = gait.reach_fwd.get(leg, 0.0)
    p = (ph - gait.phase[leg]) % 1.0
    if p < duty:                                          # stance: planted, sweeps back at ground speed
        s = p / duty
        dz = stride * (0.5 - s) + fwd; dy = 0.0
        pitch = gait.push[F] * ss((s - 0.70) / 0.30)      # heel-off / push-off
    else:                                                 # swing: lift, carry forward, set down
        s = (p - duty) / (1 - duty)
        sh = min(1.0, s / gait.arrive)
        dz = stride * (-0.5 + (0.5 - 0.5 * np.cos(np.pi * sh))) + fwd
        dy = lift * np.sin(np.pi * s) ** 0.9
        curl = np.sin(np.pi * min(1.0, s / 0.75)) if s < 0.75 else 0.0
        pitch = gait.push[F] * (1 - ss(s / 0.35)) + gait.curl[F] * curl * (1 - s) - 0.10 * np.exp(-((s - 0.88) / 0.07) ** 2)
    return dz, dy, pitch

def stance_phase_wave(gait, leg, ph):
    """-1 when the paw is fully forward (touchdown) ... +1 at lift-off; smooth through swing. Drives girdle swing."""
    p = (ph - gait.phase[leg]) % 1.0; d = gait.duty[leg]
    if p < d: return -1 + 2 * p / d
    s = (p - d) / (1 - d); return 1 - 2 * (0.5 - 0.5 * np.cos(np.pi * s))

@dataclass
class QuadNames:
    """bone names used by the quadruped body helper (override per monster)."""
    root: str = 'Root'; pelvis: str = 'Pelvis'; spine: str = 'Spine_Mid'; chest: str = 'Chest'
    neck: str = 'Neck'; head: str = 'Head'; ears: tuple = ('Ear_L', 'Ear_R')
    tail: tuple = ('Tail_01', 'Tail_02', 'Tail_03', 'Tail_04')
    girdles: dict = field(default_factory=lambda: {'FL': 'Shoulder_L', 'FR': 'Shoulder_R', 'BL': 'Hip_L', 'BR': 'Hip_R'})

def body(P, N, down=0.0, fwd=0.0, side=0.0, pitch=0.0, yaw=0.0, roll=0.0, spine_pitch=0.0, spine_yaw=0.0,
         chest_pitch=0.0, neck_pitch=0.0, head_pitch=0.0, head_yaw=0.0, head_roll=0.0,
         ears=(0.0, 0.0), ears_out=(0.0, 0.0), tail=None, tail_yaw=None, girdle=None):
    """Spine-chain FK in world axes of the Root. pitch>0 nose down; yaw>0 turn to the creature's left;
    roll>0 lean right; ears>0 back; tail>0 raise; girdle[leg]>0 swings the lower end backwards."""
    X, Y, Z = P.axis(N.root, 0), P.axis(N.root, 1), P.axis(N.root, 2)
    P.move_world(N.pelvis, -down * Y + fwd * Z + side * X)
    P.rot_world(N.pelvis, X, pitch); P.rot_world(N.pelvis, Y, yaw); P.rot_world(N.pelvis, Z, roll)
    P.rot_world(N.spine, X, spine_pitch); P.rot_world(N.spine, Y, spine_yaw)
    P.rot_world(N.chest, X, chest_pitch); P.rot_world(N.chest, Y, spine_yaw * 0.6)
    P.rot_world(N.neck, X, neck_pitch)
    P.rot_world(N.head, X, head_pitch); P.rot_world(N.head, Y, head_yaw); P.rot_world(N.head, Z, head_roll)
    for e, a, o, sgn in ((N.ears[0], ears[0], ears_out[0], 1), (N.ears[1], ears[1], ears_out[1], -1)):
        Xh, Zh = P.axis(N.head, 0), P.axis(N.head, 2)
        P.rot_world(e, Xh, -a); P.rot_world(e, Zh, -sgn * o)
    for k, b in enumerate(N.tail):
        if tail is not None: P.rot_world(b, X, tail[k])
        if tail_yaw is not None: P.rot_world(b, Y, tail_yaw[k])
    for leg, ang in (girdle or {}).items():
        P.rot_world(N.girdles[leg], X, ang)

def place_feet(P, gait, ph, rest_contact, legs, extra_pitch=None):
    """IK every paw for a gait phase; returns True if any leg had to be clamped (would slide)."""
    clamped = False
    for leg in legs:
        dz, dy, pitch = foot(gait, leg, ph)
        clamped |= P.solve_limb(leg, rest_contact[leg] + np.array([0, dy, dz]), pitch + (extra_pitch or {}).get(leg, 0.0))
    return clamped
