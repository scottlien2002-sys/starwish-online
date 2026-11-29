"""Build M008 V1.0. usage: python3 -m monsters.m008_junk_slime.build <out_dir>"""
import sys
from starwish_rig import pipeline2 as PL
from . import config as C, weights as WM, clips as K

def contact_sets(m, info): return {}

def groups(m, info):
    r = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {'face': r['face'], 'lid': r['lid'], 'junk': r['junk'], 'dome': r['dome'], 'puddle': r['puddle']}

def main(out):
    return PL.build(C, WM, K, out, 'M008_JunkSlime_Rig_V1', contact_sets, groups,
                    {'origin': 'ground, centre of the dome', 'heightM': C.TARGET_HEIGHT_M, 'class': 'normal', 'level': '11-12',
                     'element': 'water'}, death_window=(0.3, 1.4))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
