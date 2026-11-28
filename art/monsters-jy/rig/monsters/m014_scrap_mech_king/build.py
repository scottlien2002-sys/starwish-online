"""Build M014 V1.0. usage: python3 -m monsters.m012_junk_giant.build <out_dir>"""
import sys
from starwish_rig import pipeline2 as PL
from . import config as C, weights as WM, clips as K

def contact_sets(m, info):
    reg = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {k: reg['foot_' + k] & (info['J0'] == C.SK.idx[f'Foot_{k}']) & (m['pos'][:, 1] < 0.03) for k in ('L', 'R')}

def groups(m, info):
    r = {k: v[m['inv']] for k, v in info['regions'].items()}
    return {'pelvis': r['pelvis'], 'upper body (core, stack)': r['upper body (core, stack)'], 'head': r['head'], 'feet': r['foot_L'] | r['foot_R'], 'fists': r['fist_L'] | r['fist_R'],
            'arms': r['arm_L'] | r['arm_R'], 'legs': r['leg_L'] | r['leg_R']}

def boss_attack_meta():
    """measure where the fists land at the hit frame -> suggested danger zone for CombatFx zone('bossWarning').
    Gameplay values (damage, real radius) are A's; this only reports what the animation does."""
    import numpy as np
    c = K.attack(K.ATTACK_HIT_TIME); I = C.SK.idx; pts = []
    for s in 'LR':
        W = c.W[I[f'Fist_{s}']]; R0 = K.Ctx().W[I[f'Fist_{s}']]
        d = W[:3, :3] @ R0[:3, :3].T @ (C.SK.tail[I[f'Fist_{s}']] - C.SK.head[I[f'Fist_{s}']]); pts.append(W[:3, 3] + d)
    pts = np.array(pts); ctr = pts.mean(0)
    return {'telegraphStart': 0.15, 'windupPeakTime': 1.0, 'hitTime': K.ATTACK_HIT_TIME,
            'impactCentreM': [round(float(ctr[0]), 2), 0.0, round(float(ctr[2]), 2)],
            'fistSpanM': round(float(np.linalg.norm(pts[0] - pts[1])), 2),
            'suggestedZone': {'shape': 'circle', 'centreM': [round(float(ctr[0]), 2), 0.0, round(float(ctr[2]), 2)],
                              'radiusM': round(float(np.linalg.norm(pts[0] - pts[1]) / 2 + 1.5), 1),
                              'showFrom': 0.15, 'showUntil': K.ATTACK_HIT_TIME,
                              'note': 'suggestion from the animation only; the real radius/damage are A\'s Boss rules'}}

def main(out):
    K.EXTRA_META['bossAttack'] = boss_attack_meta()
    return PL.build(C, WM, K, out, 'M014_ScrapMechKing_Rig_V1', contact_sets, groups,
                    {'origin': 'ground, centre between the feet', 'heightM': C.TARGET_HEIGHT_M, 'class': 'BOSS', 'level': '20', 'collisionRadiusM': 2.0,
                     'element': 'fire'}, death_window=(0.6, 2.6))

if __name__ == '__main__':
    rep, files, _ = main(sys.argv[1]); print(PL.summary(rep))
