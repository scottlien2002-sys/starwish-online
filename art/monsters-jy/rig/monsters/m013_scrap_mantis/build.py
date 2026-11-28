"""Build M013 V1.0. usage: python3 -m monsters.m013_scrap_mantis.build <out_dir>"""
import sys
from starwish_rig import pipeline2 as PL
from . import config as C, weights as WM, clips as K

def _r(m, info): return {k: v[m['inv']] for k, v in info['regions'].items()}
def contact_sets(m, info):
    r = _r(m, info); return {k: r['foot_' + k] & (info['J0'] == C.SK.idx[f'Foot_{k}']) & (m['pos'][:, 1] < 0.03) for k in C.LEG}
def groups(m, info):
    r = _r(m, info); return {k: v for k, v in r.items() if not k.startswith('foot_')}

def main(out):
    return PL.build(C, WM, K, out, 'M013_ScrapMantis_Rig_V1', contact_sets, groups,
                    {'origin': 'ground, centre under the thorax', 'heightM': C.TARGET_HEIGHT_M, 'collisionRadiusM': 0.85,
                     'class': 'normal (elite status to be confirmed by A)', 'level': '19', 'element': 'dark'}, death_window=(0.6, 1.6))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
