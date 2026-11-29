"""Build M009 V1.0. usage: python3 -m monsters.m009_tin_soldier.build <out_dir>"""
import sys
from starwish_rig import pipeline2 as PL
from . import config as C, weights as WM, clips as K

def contact_sets(m, info):
    reg = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {k: reg['feet_' + k] & (m['pos'][:, 1] < 0.02) for k in ('L', 'R')}

def groups(m, info):
    r = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {'can (body/face)': r['can'], 'feet': r['feet_L'] | r['feet_R'], 'hands': r['hand_L'] | r['hand_R'],
            'arms': r['arm_L'] | r['arm_R'], 'legs': r['leg_L'] | r['leg_R']}

def main(out):
    return PL.build(C, WM, K, out, 'M009_TinSoldier_Rig_V1', contact_sets, groups,
                    {'origin': 'ground, centre between the boots', 'heightM': C.TARGET_HEIGHT_M, 'class': 'normal', 'level': '13-14',
                     'element': 'fire'}, death_window=(0.25, 0.95))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
