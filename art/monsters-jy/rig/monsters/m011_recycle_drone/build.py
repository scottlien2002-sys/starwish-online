"""Build M011 V1.0. usage: python3 -m monsters.m011_recycle_drone.build <out_dir>"""
import sys
from starwish_rig import pipeline2 as PL
from . import config as C, weights as WM, clips as K

def contact_sets(m, info): return {}

def groups(m, info):
    r = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {'body (rigid)': r['body'], 'propeller (rigid)': r['prop'], 'arms (rigid)': r['arm_L'] | r['arm_R'], 'claws (rigid)': r['claw_L'] | r['claw_R']}

def main(out):
    return PL.build(C, WM, K, out, 'M011_RecycleDrone_Rig_V1', contact_sets, groups,
                    {'origin': 'ground point under the drone (hovers HOVER_M above it)', 'heightM': C.TARGET_HEIGHT_M,
                     'collisionRadiusM': 0.45, 'class': 'normal', 'level': '16', 'element': 'light'}, death_window=(0.62, 1.6))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
