"""Standard preview set rendered from an exported GLB (shared by M006/M007; M004/M005 keep their own scripts).
run(glb, out, job, P) with P = dict(tag, cen, ort, close_cen, close_ort, hit, death_cen, multi_ort, multi_cen, multi_span)"""
import os
import numpy as np
from PIL import Image
from . import render as RD
from .raster import grid

Q3 = (0.8, 0.18, 0.58); SIDE = (1, 0.05, 0)

def run(glb, out, job, P):
    os.makedirs(out, exist_ok=True)
    c = RD.load(glb); CEN, ORT, TAG = P['cen'], P['ort'], P['tag']

    def loop_frames(clip, reps=1, hold=0, fps=30):
        T = c['clips'][clip]; loop = clip in ('Idle', 'Move', 'Run')
        if loop:
            fr = [(i / fps) % T for i in range(int(round(reps * T * fps)))]
            return fr + [fr[-1]] * hold
        n = int(round(T * fps)); fr = [min(i / fps, T) for i in range(n + 1)]
        return fr * reps + [fr[-1]] * hold

    if job == 'video':
        import imageio.v2 as imageio
        w = imageio.get_writer(f'{out}/{TAG}_seven_clips.mp4', fps=30, codec='libx264', quality=8, macro_block_size=8)
        for clip, reps, hold in [('Idle', 1, 0), ('Move', 4, 0), ('Run', 6, 0), ('Attack', 2, 8), ('Hurt', 2, 6),
                                 ('Death', 1, 20), ('Respawn', 1, 8), ('Idle', 1, 0)]:
            for t in loop_frames(clip, reps, hold):
                pn = RD.pose(c, clip, t)
                a = RD.shot(c, [pn], Q3, size=(400, 400), center=CEN, ortho=ORT, label=f'{clip}  t={t:.2f}s')
                b = RD.shot(c, [pn], SIDE, size=(400, 400), center=CEN, ortho=ORT, label='side')
                g = Image.new('RGB', (800, 400)); g.paste(a, (0, 0)); g.paste(b, (400, 0)); w.append_data(np.asarray(g))
        w.close()

    if job == 'multi':
        import imageio.v2 as imageio
        specs = [('Idle', 0.0), ('Move', 0.13), ('Run', 0.05), ('Attack', 0.0), ('Hurt', 0.0), ('Death', 0.0)]
        xs = np.linspace(-P['multi_span'], P['multi_span'], len(specs))
        w = imageio.get_writer(f'{out}/{TAG}_multi_instance_test.mp4', fps=30, codec='libx264', quality=8, macro_block_size=8)
        stills = []
        for f in range(120):
            t = f / 30; items = []
            for (clip, off), x in zip(specs, xs):
                T = c['clips'][clip]; loop = clip in ('Idle', 'Move', 'Run')
                tt = (t + off) % T if loop else min((t + off) % (T + 0.6), T)
                items.append(RD.pose(c, clip, tt, root_offset=(x, 0, 0)))
            im = RD.shot(c, items, (0.25, 0.35, 1), size=(960, 400), center=P['multi_cen'], ortho=P['multi_ort'],
                         label='6 instances, one GLB: ' + ' | '.join(s[0] for s in specs) + f'   t={t:.2f}s', grid_extent=2 * P['multi_span'] + 1)
            w.append_data(np.asarray(im))
            if f in (0, 20, 50): stills.append(im)
        w.close()
        g = Image.new('RGB', (960, 1200)); [g.paste(s, (0, 400 * i)) for i, s in enumerate(stills)]; g.save(f'{out}/08_multi_instance_frames.png')

    if job == 'sheets':
        for clip, view, n, name in [('Move', SIDE, 12, '03_Move_side_12steps.png'), ('Move', (0.75, 0.12, 0.65), 12, '03b_Move_feet_closeup.png'),
                                    ('Run', SIDE, 12, '04_Run_side_12steps.png'), ('Run', (0.75, 0.12, 0.65), 12, '04b_Run_feet_closeup.png')]:
            T = c['clips'][clip]; kw = dict(center=P['close_cen'], ortho=P['close_ort']) if 'closeup' in name else dict(center=CEN, ortho=ORT)
            ims = [RD.shot(c, [RD.pose(c, clip, i * T / n)], view, size=(300, 300), label=f'{clip} t={i*T/n:.3f}s', **kw) for i in range(n)]
            grid(ims, 6).save(f'{out}/{name}')
        pn = RD.pose(c, 'Idle', 0)
        views = {'front': (0, 0.12, 1), 'front-left': (0.7, 0.15, 0.7), 'left': (1, 0.08, 0), 'back-left': (0.7, 0.15, -0.7),
                 'back': (0, 0.12, -1), 'back-right': (-0.7, 0.15, -0.7), 'right': (-1, 0.08, 0), 'front-right': (-0.7, 0.15, 0.7)}
        grid([RD.shot(c, [pn], v, center=CEN, ortho=ORT, label='Idle t=0 - ' + k) for k, v in views.items()], 4).save(f'{out}/01_turntable_360.png')
        for clip, n, nm in [('Idle', 12, '02_Idle_frames.png'), ('Attack', 18, '05_Attack_frames.png'), ('Hurt', 9, '09_Hurt_frames.png'),
                            ('Death', 12, '10_Death_frames.png'), ('Respawn', 12, '12_Respawn_frames.png')]:
            T = c['clips'][clip]
            grid([RD.shot(c, [RD.pose(c, clip, i * T / (n - 1))], Q3, size=(300, 300), center=CEN, ortho=ORT,
                          label=f'{clip} t={i*T/(n-1):.3f}s') for i in range(n)], 6).save(f'{out}/{nm}')
        hit = P['hit']
        ims = [RD.shot(c, [RD.pose(c, 'Attack', hit)], v, size=(360, 360), center=CEN, ortho=ORT, label=f'Attack HIT {hit:.2f}s - ' + k)
               for k, v in [('left', SIDE), ('front', (0, 0.12, 1)), ('front-right', (-0.7, 0.2, 0.7))]]
        grid(ims, 3).save(f'{out}/06_Attack_hit_pose.png')
        if 'attack_keys' in P:
            ims = [RD.shot(c, [RD.pose(c, 'Attack', t)], (-0.9, 0.15, 0.45), size=(320, 320), center=CEN, ortho=ORT, label=f'{k} {t:.2f}s')
                   for k, t in P['attack_keys']]
            grid(ims, len(ims)).save(f'{out}/07_Attack_phases.png')
        T = c['clips']['Death']
        ims = [RD.shot(c, [RD.pose(c, 'Death', T)], v, size=(360, 360), center=P['death_cen'], ortho=ORT, label='Death END (held) - ' + k)
               for k, v in [('front', (0, 0.12, 1)), ('left', (1, 0.15, 0)), ('top', (0.01, 1, 0.05))]]
        grid(ims, 3).save(f'{out}/11_Death_end_pose.png')
    print('done', job)
