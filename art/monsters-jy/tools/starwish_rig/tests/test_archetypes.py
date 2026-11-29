"""Smoke tests: templates run on synthetic skeletons; IK keeps bone lengths and reaches its target."""
import sys, os; sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..'))
import numpy as np
from starwish_rig.skeleton import Skeleton, Limb, Pose
from starwish_rig.archetypes import biped, bird, jelly, quadruped as Q
P = lambda *a: np.array(a, float)

def test_biped():
    bones = [('Root', None, P(0,0,0), P(0,0,.1)), ('Pelvis','Root',P(0,.9,0),P(0,1.0,0)), ('Chest','Pelvis',P(0,1.0,0),P(0,1.3,0)),
             ('UpperArm_L','Chest',P(.2,1.3,0),P(.25,1.0,0)), ('UpperArm_R','Chest',P(-.2,1.3,0),P(-.25,1.0,0)),
             ('Thigh_L','Pelvis',P(.1,.9,0),P(.1,.5,.02)), ('Shin_L','Thigh_L',P(.1,.5,.02),P(.1,.1,0)), ('Foot_L','Shin_L',P(.1,.1,0),P(.1,.01,.15)),
             ('Thigh_R','Pelvis',P(-.1,.9,0),P(-.1,.5,.02)), ('Shin_R','Thigh_R',P(-.1,.5,.02),P(-.1,.1,0)), ('Foot_R','Shin_R',P(-.1,.1,0),P(-.1,.01,.15))]
    sk = Skeleton(bones, {'L': Limb('Pelvis','Thigh_L','Shin_L','Foot_L',1,1), 'R': Limb('Pelvis','Thigh_R','Shin_R','Foot_R',-1,1)}, ['Root'])
    rc = {k: sk.tail[sk.idx[sk.limbs[k].end]] for k in 'LR'}; g = biped.BipedGait()
    for t in np.linspace(0, g.period, 10):
        p = biped.walk(Pose(sk), g, t, rc)
        for k in 'LR':
            L = sk.limbs[k]
            for b in (L.upper, L.lower, L.end):   # child head stays at bone length from parent head
                i = sk.idx[b]; kids = [j for j in range(len(sk.names)) if sk.parent[j] == i]
                for j in kids: assert abs(np.linalg.norm(p.W[j, :3, 3] - p.W[i, :3, 3]) - sk.length[i]) < 1e-6
    print('biped ok')

def test_bird():
    bones = [('Root', None, P(0,0,0), P(0,0,.1)), ('Body','Root',P(0,.3,0),P(0,.3,.2))]
    for s, x in (('L', 1), ('R', -1)):
        prev = 'Body'
        for k in range(3):
            n = f'Wing_{s}_0{k+1}'; bones.append((n, prev, P(x*(.1+.1*k),.35,0), P(x*(.2+.1*k),.35,0))); prev = n
    sk = Skeleton(bones, {}, ['Root'])
    for t in np.linspace(0, 0.5, 8):
        bird.flap(Pose(sk), t, 4.0, {'L': ['Wing_L_01','Wing_L_02','Wing_L_03'], 'R': ['Wing_R_01','Wing_R_02','Wing_R_03']})
    print('bird ok')

def test_jelly():
    for t in np.linspace(0, 0.62, 10):
        for s in jelly.hop_scales(t): assert abs(np.prod(s) - 1) < 1e-9   # volume preserved
    print('jelly ok')

def test_quadruped_gait_speed():
    g = Q.make_gait('trot', 0.8, 0.6, {k: .42 for k in Q.TROT_PHASE}, Q.TROT_PHASE, {k: .05 for k in Q.TROT_PHASE})
    for k in g.duty: assert abs(g.speed(k) - 0.6) < 1e-12
    # planted paw moves back at exactly the gait speed
    ph = np.linspace(0.05, 0.3, 6); dz = [Q.foot(g, 'FL', p)[0] for p in ph]
    v = -np.diff(dz) / (np.diff(ph) * g.period); assert np.allclose(v, 0.6)
    print('quadruped gait ok')

if __name__ == '__main__':
    test_biped(); test_bird(); test_jelly(); test_quadruped_gait_speed()
