"""M013 previews from the exported GLB. usage: python3 -m monsters.m013_scrap_mantis.previews <glb> <dir> <video|multi|sheets>"""
import sys
from starwish_rig.previews_std import run
from .clips import ATTACK_HIT_TIME
P = dict(tag='M013_V1', cen=(0, 0.9, 0.1), ort=1.25, close_cen=(0, 0.3, 0.1), close_ort=0.7, hit=ATTACK_HIT_TIME,
         death_cen=(0.4, 0.4, 0), multi_cen=(0, 0.9, 0), multi_ort=3.0, multi_span=5.0,
         attack_keys=[("ready", 0.0), ("rear up", 0.3), ("raised", 0.46), ("SLASH", ATTACK_HIT_TIME), ("hold", 0.9), ("recover", 1.3)])
if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3], P)
