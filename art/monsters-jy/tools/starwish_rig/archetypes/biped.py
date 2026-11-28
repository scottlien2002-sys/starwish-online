"""Biped recipe (TEMPLATE — runnable on a synthetic skeleton, not yet used on a production monster).

Body plan: Root > Pelvis > Spine > Chest > Neck > Head, Clavicle_L/R > UpperArm > LowerArm > Hand,
           Thigh_L/R (parent Pelvis) > Shin > Foot (+ optional Toe). Limbs: legs = Limb(girdle='Pelvis'...).
Method   : legs by two-bone IK with a rigid foot that rolls heel->toe (the end-bone tail = toe contact point);
           pelvis bobs twice per cycle and shifts over the stance foot; arms are FK, counter-swinging the legs;
           chest counter-rotates the pelvis yaw. Use for 2-legged monsters (carrot king, crown hammer rabbit, goblins).
Retune   : leg length -> stride/speed; heavy/boss bipeds use low lift, long duty (0.6-0.7) and big pelvis drop."""
from dataclasses import dataclass
import numpy as np
from ..mathx import ss

@dataclass
class BipedGait:
    period: float = 0.9       # s per two steps
    speed: float = 1.0        # m/s -> stance travel = speed * duty * period
    duty: float = 0.6
    lift: float = 0.06
    toe_off: float = 0.5      # heel lift at end of stance (rad)
    arm_swing: float = 0.35   # rad
    def stride(self): return self.speed * self.duty * self.period

def foot(g, ph, offset):
    p = (ph - offset) % 1.0; S = g.stride()
    if p < g.duty:
        s = p / g.duty; return S * (0.5 - s), 0.0, g.toe_off * ss((s - 0.65) / 0.35)
    s = (p - g.duty) / (1 - g.duty)
    return S * (-0.5 + (0.5 - 0.5 * np.cos(np.pi * min(1, s / 0.85)))), g.lift * np.sin(np.pi * s), \
        g.toe_off * (1 - ss(s / 0.3)) - 0.15 * np.exp(-((s - 0.9) / 0.08) ** 2)   # toe up before heel strike

def walk(P, g, t, rest_contact, legs=('L', 'R'), names=None):
    """P: skeleton.Pose with limbs named 'L'/'R'. names: dict of body bone names."""
    n = dict(root='Root', pelvis='Pelvis', chest='Chest', arms=('UpperArm_L', 'UpperArm_R'))
    n.update(names or {})
    ph = (t / g.period) % 1.0; w = 2 * np.pi * ph
    X, Y = P.axis(n['root'], 0), P.axis(n['root'], 1)
    P.move_world(n['pelvis'], -0.02 * (0.5 + 0.5 * np.cos(2 * w)) * Y + 0.015 * np.sin(w) * X)   # bob + weight shift
    P.rot_world(n['pelvis'], Y, 0.06 * np.sin(w)); P.rot_world(n['chest'], Y, -0.10 * np.sin(w))
    for side, arm, off in zip(legs, n['arms'], (0.0, 0.5)):
        dz, dy, pitch = foot(g, ph, off)
        P.solve_limb(side, rest_contact[side] + np.array([0, dy, dz]), pitch)
        P.rot_world(arm, X, g.arm_swing * np.cos(2 * np.pi * (ph - off)))    # arm opposite to its own-side leg
    return P
