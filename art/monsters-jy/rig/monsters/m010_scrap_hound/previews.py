"""M010 previews from the exported GLB. usage: python3 -m monsters.m010_scrap_hound.previews <glb> <dir> <video|multi|sheets>"""
import sys
from starwish_rig.previews_std import run
from .clips import ATTACK_HIT_TIME
P = dict(tag='M010_V1', cen=(0, 0.45, 0.0), ort=0.85, close_cen=(0, 0.15, 0.1), close_ort=0.45, hit=ATTACK_HIT_TIME,
         death_cen=(-0.3, 0.3, 0), multi_cen=(0, 0.6, 0), multi_ort=2.0, multi_span=3.4,
         attack_keys=[("ready", 0.0), ("crouch", 0.36), ("pounce", 0.50), ("BITE", ATTACK_HIT_TIME), ("shake", 0.70), ("back off", 1.1)])
if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3], P)
