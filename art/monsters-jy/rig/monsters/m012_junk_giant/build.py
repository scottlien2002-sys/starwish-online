"""Build M012 V1.0. usage: python3 -m monsters.m012_junk_giant.build <out_dir>"""
import sys
from starwish_rig import pipeline2 as PL
from . import config as C, weights as WM, clips as K

def contact_sets(m, info):
    reg = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {k: reg['foot_' + k] & (m['pos'][:, 1] < 0.02) for k in ('L', 'R')}

def groups(m, info):
    r = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {'bin (body+junk)': r['bin (body+junk)'], 'feet': r['foot_L'] | r['foot_R'], 'fists': r['fist_L'] | r['fist_R'],
            'arms': r['arm_L'] | r['arm_R'], 'legs': r['leg_L'] | r['leg_R']}

def main(out):
    return PL.build(C, WM, K, out, 'M012_JunkGiant_Rig_V1', contact_sets, groups,
                    {'origin': 'ground, centre between the feet', 'heightM': C.TARGET_HEIGHT_M, 'class': 'normal', 'level': '17-18', 'collisionRadiusM': 1.0,
                     'element': 'wood'}, death_window=(0.45, 1.2))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
