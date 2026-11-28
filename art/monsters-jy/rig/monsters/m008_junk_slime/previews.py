"""M008 previews from the exported GLB. usage: python3 -m monsters.m008_junk_slime.previews <glb> <dir> <video|multi|sheets>"""
import sys
from starwish_rig.previews_std import run
from .clips import ATTACK_HIT_TIME
P = dict(tag='M008_V1', cen=(0, 0.42, 0.05), ort=0.80, close_cen=(0, 0.25, 0.1), close_ort=0.6, hit=ATTACK_HIT_TIME,
         death_cen=(0.15, 0.25, 0.1), multi_cen=(0, 0.5, 0), multi_ort=2.0, multi_span=3.6,
         attack_keys=[('ready', 0.0), ('rear back', 0.42), ('slam', 0.54), ('HIT', ATTACK_HIT_TIME), ('splat', 0.75), ('recover', 1.1)])
if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3], P)
