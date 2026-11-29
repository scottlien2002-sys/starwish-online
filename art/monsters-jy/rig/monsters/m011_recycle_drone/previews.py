"""M011 previews from the exported GLB. usage: python3 -m monsters.m011_recycle_drone.previews <glb> <dir> <video|multi|sheets>"""
import sys
from starwish_rig.previews_std import run
from .clips import ATTACK_HIT_TIME
P = dict(tag='M011_V1', cen=(0, 0.75, 0.0), ort=0.85, close_cen=(0, 0.75, 0.1), close_ort=0.6, hit=ATTACK_HIT_TIME,
         death_cen=(0, 0.35, 0), multi_cen=(0, 0.8, 0), multi_ort=2.0, multi_span=3.4,
         attack_keys=[("ready", 0.0), ("rear back", 0.36), ("lunge", 0.48), ("SNAP", ATTACK_HIT_TIME), ("hold", 0.7), ("recover", 1.1)])
if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3], P)
