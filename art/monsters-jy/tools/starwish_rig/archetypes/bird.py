"""Bird recipe (TEMPLATE — runnable on a synthetic skeleton, not yet used on a production monster).

Body plan: Root > Body > Neck_01..n > Head; Wing_L_01..03 / Wing_R_01..03 (shoulder, forearm, hand/primaries);
           Tail_Fan (+ optional fan spread bones); legs Thigh > Tarsus > Foot as Limbs when the bird walks or hops.
Method   : wings are pure FK — a flap is a sine per wing segment with a phase LAG towards the tip and an
           asymmetric stroke (fast downstroke ~40 %, slow upstroke ~60 %); the body counter-bobs against the
           downstroke. Floating birds (雲絨鳥 hovers 0.2-0.4 m) keep the root high and use a slow hover flap;
           ground locomotion is a two-footed HOP: both feet IK-planted, body squash before take-off.
Retune   : wing span decides flap frequency (small 4-6 Hz, large 1.5-3 Hz); never reuse quadruped legs."""
import numpy as np

def stroke(ph, down_frac=0.4):
    """-1..1 wing elevation over one flap cycle; reaches -1 (down) fast, returns slowly."""
    p = ph % 1.0
    if p < down_frac: return np.cos(np.pi * p / down_frac)
    return -np.cos(np.pi * (p - down_frac) / (1 - down_frac))

def flap(P, t, freq, chains, amp=(0.9, 0.5, 0.35), lag=0.08, fold=0.0, body='Body', root='Root', bob=0.02):
    """chains: {'L': [bones root->tip], 'R': [...]}. Rotates each segment about the body's forward axis."""
    Z, Y = P.axis(root, 2), P.axis(root, 1)
    ph = t * freq
    P.move_world(body, Y * bob * stroke(ph + 0.25))                       # body rises on the downstroke
    for side, bones in chains.items():
        sgn = 1 if side == 'L' else -1
        for k, b in enumerate(bones):
            e = stroke(ph - lag * k) * amp[min(k, len(amp) - 1)]
            P.rot_world(b, Z, -sgn * e)                                   # +elevation = wing tip up
            if fold and k > 0: P.rot_world(b, Y, sgn * fold * (0.5 - 0.5 * stroke(ph - lag * k)))   # fold on upstroke
    return P
