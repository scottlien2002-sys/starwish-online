"""Junkyard build (starwish_rig 1.2): like pipeline.build but HQ and Lite come from DIFFERENT decimated meshes that share
one skeleton and one set of baked clips. Weights are computed on each mesh with the monster's own rules.
A monster package provides: config (SK, PASCAL, ASSET_ID, VERSION, TRANSLATED, load_mesh(q) with q in {'hq','lite'}),
weights.compute(mesh) [+ optional post(mesh, J, W, info)], clips (CLIPS, CLIP_FN, MOVE_SPEED, RUN_SPEED, ATTACK_HIT_TIME,
death, DEATH_LIFT, idle, respawn)."""
import os, json, hashlib
import numpy as np
from . import bake as B, gltf_write as GW, gltf_read as GR, qa
from .skinning import lbs
from .pipeline import calibrate_death

# decimated sources already carry 1024 / 512 / 1024 JPEG (HQ copies them byte-for-byte); Lite gets 512 / 256 / 512.
GW.LITE_TEX.clear(); GW.LITE_TEX.update({0: (512, 88), 1: (256, 85), 2: (512, 90)})

def joint_diff(a, b, clips, samples=7):
    """max difference (mm / rad-ish) of the joint world matrices of two GLBs for every clip (they must share the skeleton)."""
    out = {}
    for an in clips:
        T = GR.clip_durations(a)[an]; worst = 0.0
        for t in np.linspace(0, T, samples):
            wa = GR.eval_pose(a['j'], a['binb'], an, t); wb = GR.eval_pose(b['j'], b['binb'], an, t)
            for ja, jb in zip(a['joints'], b['joints']):
                worst = max(worst, float(np.abs(wa(ja) - wb(jb)).max()))
        out[an] = round(1000 * worst, 3)
    return out

def build(C, WM, K, out, stem, contact_sets_fn, groups_fn, meta_extra, death_window, ground_mask=None):
    os.makedirs(out, exist_ok=True)
    IB = C.SK.inverse_bind(); meshes = {}
    for q in ('hq', 'lite'):
        m = C.load_mesh(q); J, W, info = WM.compute(m)
        if hasattr(WM, 'post'): m, J, W, info = WM.post(m, J, W, info)
        meshes[q] = (m, J, W, info)
    m, J, W, info = meshes['hq']
    body = np.ones(len(m['pos']), bool) if ground_mask is None else ground_mask(m, info)
    if death_window is not None: calibrate_death(K, m, J, W, IB, body, death_window)
    baked = {n: B.bake(K.CLIP_FN[n], d, loop, fps) for n, (d, loop, fps) in K.CLIPS.items()}
    clips = {n: v[:3] for n, v in baked.items()}
    meta = dict({'assetId': C.ASSET_ID, 'version': C.VERSION, 'units': 'metre', 'up': '+Y', 'forward': '+Z (glTF)'}, **meta_extra)
    meta['clips'] = {n: {'duration': d, 'loop': loop} for n, (d, loop, fps) in K.CLIPS.items()}
    meta['clips']['Attack']['hitTime'] = K.ATTACK_HIT_TIME
    meta['clips']['Move']['nativeSpeedMps'] = K.MOVE_SPEED
    meta['clips']['Run']['nativeSpeedMps'] = K.RUN_SPEED
    meta['clips']['Death']['holdLastFrame'] = True
    for k, v in getattr(K, 'EXTRA_META', {}).items(): meta[k] = v
    files = {}
    for q, lite in (('HQ', False), ('Lite', True)):
        mm, JJ, WW, _ = meshes[q.lower()]
        p = os.path.join(out, f'{stem}_{q}.glb')
        GW.write_skinned_glb(p, C.SK, mm, JJ, WW, clips, lite=lite, root_name=f'{C.PASCAL}V10_{q}', mesh_name=f'Body_{q}',
                             material_name=f'{C.ASSET_ID}_Mat', translated=C.TRANSLATED, extras={'monster': dict(meta, quality=q)},
                             generator='starwish_rig 1.2 (Claude C)')
        files[q] = p
    rd = {q: GR.check(p) for q, p in files.items()}
    rep = {}
    for q, c in rd.items():
        mm, JJ, WW, ii = meshes[q.lower()]
        srcpos = ((mm['src_pos'] @ mm['R'].T) - mm['offset']) * mm['scale']
        r = {'bytes': c['size'], 'sha256': hashlib.sha256(open(files[q], 'rb').read()).hexdigest()[:16],
             'errors': c['errs'], 'warnings': c['warn'], 'triangles': len(c['IDX']) // 3, 'vertices': len(c['P']),
             'joints': len(c['joints']), 'max_influences': c['infl_max'], 'animations': c['anims'],
             'bind_vs_source_max_mm': round(1000 * float(np.abs(GR.pose_skin(c, None, 0) - srcpos).max()), 3),
             'instance_independence': qa.instance_independence(c), 'file_vs_reference_max_mm': {}}
        for n, (d, loop, fps) in K.CLIPS.items():
            worst = 0.0
            for t in np.linspace(0, d, 9):
                ref = lbs(mm['pos'], mm['nrm'], JJ, WW, K.CLIP_FN[n](0.0 if (loop and t >= d) else t).W, IB)[0]
                worst = max(worst, float(np.abs(GR.pose_skin(c, n, t) - ref).max()))
            r['file_vs_reference_max_mm'][n] = round(1000 * worst, 2)
        cs = contact_sets_fn(mm, ii)
        if cs:
            r['foot_slide'] = {f'Move@{K.MOVE_SPEED}': qa.foot_slide(c, 'Move', K.MOVE_SPEED, cs, mm['pos']),
                               f'Run@{K.RUN_SPEED}': qa.foot_slide(c, 'Run', K.RUN_SPEED, cs, mm['pos'])}
        bm = np.ones(len(mm['pos']), bool) if ground_mask is None else ground_mask(mm, ii)
        r['deformation'] = {n: qa.strain_report(mm, JJ, WW, IB, baked[n][3][::2], groups_fn(mm, ii), bm) for n in K.CLIPS}
        rep[q] = r
    rep['HQ_vs_Lite_joint_world_max_mm'] = joint_diff(rd['HQ'], rd['Lite'], list(K.CLIPS))
    rep['same_joint_and_clip_names'] = ([rd['HQ']['j']['nodes'][n]['name'] for n in rd['HQ']['joints']] ==
                                        [rd['Lite']['j']['nodes'][n]['name'] for n in rd['Lite']['joints']]) and \
        [a['name'] for a in rd['HQ']['j']['animations']] == [a['name'] for a in rd['Lite']['j']['animations']]
    rep['ik_clamped_keys'] = {n: int(sum(p.clamped for p in baked[n][3])) for n in K.CLIPS}
    rep['respawn_end_vs_idle0_joint_diff'] = float(np.abs(K.respawn(K.CLIPS['Respawn'][0]).W - K.idle(0.0).W).max())
    rep['meta'] = meta
    json.dump(rep, open(os.path.join(out, f'verify_{stem}.json'), 'w'), indent=1, ensure_ascii=False, default=float)
    return rep, files, meshes

def summary(rep):
    lines = []
    for q in ('HQ', 'Lite'):
        r = rep[q]
        lines.append(f"{q} {r['bytes']}B err {r['errors']} warn {r['warnings']} bind {r['bind_vs_source_max_mm']}mm tris {r['triangles']} "
                     f"joints {r['joints']} fileVsRef {max(r['file_vs_reference_max_mm'].values())}mm")
        if 'foot_slide' in r:
            lines.append(f'  slide ' + json.dumps({k: {l: v['max_slide_mm'] for l, v in d.items()} for k, d in r['foot_slide'].items()}))
    lines.append('HQ vs Lite joints ' + json.dumps(rep['HQ_vs_Lite_joint_world_max_mm']) + ' names ' + str(rep['same_joint_and_clip_names']))
    lines.append('clamped ' + json.dumps(rep['ik_clamped_keys']) + ' respawn ' + str(rep['respawn_end_vs_idle0_joint_diff']))
    for n, d in rep['HQ']['deformation'].items(): lines.append(f"{n} p99 {d['p99_edge_strain_%']} max {d['max_edge_strain_%']} minY {d['min_body_y_mm']}")
    return '\n'.join(lines)
