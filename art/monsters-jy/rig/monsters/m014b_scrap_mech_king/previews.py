"""M014 previews from the exported GLB. usage: python3 -m monsters.m014_scrap_mech_king.previews <glb> <dir> <video|multi|sheets>"""
import sys
from starwish_rig.previews_std import run
from .clips import ATTACK_HIT_TIME
P = dict(tag='M014_V1', cen=(0, 2.25, 0.2), ort=2.8, close_cen=(0, 0.7, 0.3), close_ort=1.3, hit=ATTACK_HIT_TIME,
         death_cen=(0, 1.0, 2.0), multi_cen=(0, 2.2, 0), multi_ort=6.0, multi_span=10.0,
         attack_keys=[("ready", 0.0), ("wind-up", 0.6), ("peak", 1.05), ("SLAM", ATTACK_HIT_TIME), ("shake", 1.7), ("recover", 2.3)])
if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3], P)
