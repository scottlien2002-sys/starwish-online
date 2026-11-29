"""Build M011 V1.1 (2026-11-29, Claude C round 10 audit fix).
V1 Death started on the floor: the generic Death floor calibration pulled EVERY frame to the floor, including the hovering
frames before the drop, so the drone popped from 0.6 m to the ground when Death began. V1.1 only calibrates inside the
fall window (and only pushes up if anything would sink below the floor before it). Everything else is identical to V1.
usage: python3 -m monsters.m011_recycle_drone.build_v11 <out_dir>"""
import sys
import numpy as np
from starwish_rig import pipeline2 as PL
from starwish_rig.skinning import lbs
from starwish_rig.mathx import seg
from . import config as C, weights as WM, clips as K, build as B1

def calibrate_death_window_only(K_, m, J, W, IB, body_mask, fall_window, compress=0.012, iters=3):
    dur, _, fps = K_.CLIPS['Death']
    ts = np.linspace(0, dur, int(round(dur * fps)) + 1); lift = np.zeros(len(ts))
    w = np.array([seg(t, *fall_window) for t in ts])
    for _ in range(iters):
        K_.DEATH_LIFT.update(t=ts, y=lift.copy())
        miny = np.array([lbs(m['pos'], m['nrm'], J, W, K_.death(t).W, IB)[0][body_mask, 1].min() for t in ts])
        inside = (ts >= fall_window[0])
        corr = np.where(inside, miny - (-compress * w), np.minimum(miny, 0.0))
        lift = lift - corr
    K_.DEATH_LIFT.update(t=ts, y=lift)

def main(out):
    PL.calibrate_death = calibrate_death_window_only
    C.VERSION = '1.1'
    return PL.build(C, WM, K, out, 'M011_RecycleDrone_Rig_V1_1', B1.contact_sets, B1.groups,
                    {'origin': 'ground point under the drone (hovers HOVER_M above it)', 'heightM': C.TARGET_HEIGHT_M,
                     'collisionRadiusM': 0.45, 'class': 'normal', 'level': '16', 'element': 'light',
                     'changes': 'V1.1: Death starts hovering and drops (V1 started on the floor); other clips identical to V1'},
                    death_window=(0.62, 1.6))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
