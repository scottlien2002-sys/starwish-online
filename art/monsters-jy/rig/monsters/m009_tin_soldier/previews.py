"""M009 previews from the exported GLB. usage: python3 -m monsters.m009_tin_soldier.previews <glb> <dir> <video|multi|sheets>"""
import sys
from starwish_rig.previews_std import run
from .clips import ATTACK_HIT_TIME
P = dict(tag='M009_V1', cen=(0, 0.60, 0.05), ort=0.85, close_cen=(0, 0.15, 0.1), close_ort=0.45, hit=ATTACK_HIT_TIME,
         death_cen=(0, 0.3, -0.4), multi_cen=(0, 0.6, 0), multi_ort=2.0, multi_span=3.4,
         attack_keys=[('ready', 0.0), ('wind-up', 0.32), ('punch', 0.44), ('HIT', ATTACK_HIT_TIME), ('hold', 0.7), ('recover', 1.0)])
if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3], P)
