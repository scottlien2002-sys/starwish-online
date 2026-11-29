"""Build M010 V1.0. usage: python3 -m monsters.m010_scrap_hound.build <out_dir>"""
import sys
from starwish_rig import pipeline2 as PL
from . import config as C, weights as WM, clips as K

def _reg(m, info): return {k: v[m['inv']] for k, v in info['regions'].items()}

def contact_sets(m, info):
    r = _reg(m, info)
    return {k: r['paw_' + k] & (m['pos'][:, 1] < 0.02) for k in C.LIMBS}

def groups(m, info):
    r = _reg(m, info); L = list(C.LIMBS)
    import numpy as np
    any_ = lambda p: np.any([r[p + k] for k in L], 0)
    return {'armour+goggles (rigid)': r['armour'], 'paws': any_('paw_'), 'leg cuffs (rigid)': any_('cuff_'), 'legs': any_('leg_'),
            'head': r['head'], 'jaw': r['jaw'], 'ears': r['ear_L'] | r['ear_R'], 'body fur': r['body'], 'tail': r['tail']}

def main(out):
    return PL.build(C, WM, K, out, 'M010_ScrapHound_Rig_V1', contact_sets, groups,
                    {'origin': 'ground, centre of the four paws', 'heightM': C.TARGET_HEIGHT_M, 'lengthM': round(0.981 * C.SCALE, 2),
                     'collisionRadiusM': 0.6, 'class': 'normal', 'level': '15', 'element': 'wood'}, death_window=(0.22, 0.78))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
