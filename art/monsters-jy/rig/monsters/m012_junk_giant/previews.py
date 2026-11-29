"""M012 previews from the exported GLB. usage: python3 -m monsters.m012_junk_giant.previews <glb> <dir> <video|multi|sheets>"""
import sys
from starwish_rig.previews_std import run
from .clips import ATTACK_HIT_TIME
P = dict(tag='M012_V1', cen=(0, 1.2, 0.1), ort=1.55, close_cen=(0, 0.35, 0.1), close_ort=0.7, hit=ATTACK_HIT_TIME,
         death_cen=(0, 0.6, 1.0), multi_cen=(0, 1.2, 0), multi_ort=3.6, multi_span=6.0,
         attack_keys=[("ready", 0.0), ("heave", 0.3), ("overhead", 0.58), ("SLAM", ATTACK_HIT_TIME), ("hold", 1.1), ("recover", 1.6)])
if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3], P)
