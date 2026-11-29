"""Generic per-monster build: weights -> optional Death floor calibration -> bake clips -> HQ/Lite GLB ->
independent checks (structure, bind pose, file-vs-reference, foot slide, strain, instance rules, HQ/Lite).
A monster package provides: config (SK, SCALE, PASCAL, ASSET_ID, VERSION, TRANSLATED, load_mesh),
weights.compute(mesh) and clips (CLIPS, CLIP_FN, MOVE_SPEED, RUN_SPEED, ATTACK_HIT_TIME, death/DEATH_LIFT, idle, respawn)."""
import os, json, hashlib
import numpy as np
from . import bake as B, gltf_write as GW, gltf_read as GR, qa
from .skinning import lbs
from .mathx import seg

def calibrate_death(K, m, J, W, IB, body_mask, fall_window, compress=0.012, iters=3):
    dur, _, fps = K.CLIPS['Death']
    ts = np.linspace(0, dur, int(round(dur * fps)) + 1); lift = np.zeros(len(ts))
    for _ in range(iters):
        K.DEATH_LIFT.update(t=ts, y=lift.copy())
        miny = np.array([lbs(m['pos'], m['nrm'], J, W, K.death(t).W, IB)[0][body_mask, 1].min() for t in ts])
        lift = lift - (miny - (-compress * np.array([seg(t, *fall_window) for t in ts])))
    K.DEATH_LIFT.update(t=ts, y=lift)

def build(C, WM, K, out, stem, contact_sets_fn, groups_fn, meta_extra, death_window, ground_mask=None):
    os.makedirs(out, exist_ok=True)
    m = C.load_mesh(); J, W, info = WM.compute(m); IB = C.SK.inverse_bind()
    if hasattr(WM, 'post'): m, J, W, info = WM.post(m, J, W, info)          # optional per-monster mesh fix-ups (e.g. split_rigid)
    body = np.ones(len(m['pos']), bool) if ground_mask is None else ground_mask(m, info)
    calibrate_death(K, m, J, W, IB, body, death_window)
    baked = {n: B.bake(K.CLIP_FN[n], d, loop, fps) for n, (d, loop, fps) in K.CLIPS.items()}
    clips = {n: v[:3] for n, v in baked.items()}
    meta = dict({'assetId': C.ASSET_ID, 'version': C.VERSION, 'units': 'metre', 'up': '+Y', 'forward': '+Z (glTF)'}, **meta_extra)
    meta['clips'] = {n: {'duration': d, 'loop': loop} for n, (d, loop, fps) in K.CLIPS.items()}
    meta['clips']['Attack']['hitTime'] = K.ATTACK_HIT_TIME
    meta['clips']['Move']['nativeSpeedMps'] = K.MOVE_SPEED
    meta['clips']['Run']['nativeSpeedMps'] = K.RUN_SPEED
    meta['clips']['Death']['holdLastFrame'] = True
    files = {}
    for lite in (False, True):
        q = 'Lite' if lite else 'HQ'; p = os.path.join(out, f'{stem}_{q}.glb')
        GW.write_skinned_glb(p, C.SK, m, J, W, clips, lite=lite, root_name=f'{C.PASCAL}V10_{q}', mesh_name=f'Body_{q}',
                             material_name=f'{C.ASSET_ID}_Mat', translated=C.TRANSLATED, extras={'monster': dict(meta, quality=q)},
                             generator='starwish_rig 1.1 (Claude C)')
        files[q] = p
    rd = {q: GR.check(p) for q, p in files.items()}
    srcpos = ((m['src_pos'] @ m['R'].T) - m['offset']) * m['scale']
    cs = contact_sets_fn(m, info); rep = {}
    for q, c in rd.items():
        r = {'bytes': c['size'], 'sha256': hashlib.sha256(open(files[q], 'rb').read()).hexdigest()[:16],
             'errors': c['errs'], 'warnings': c['warn'], 'triangles': len(c['IDX']) // 3, 'joints': len(c['joints']),
             'max_influences': c['infl_max'], 'animations': c['anims'],
             'bind_vs_source_max_mm': round(1000 * float(np.abs(GR.pose_skin(c, None, 0) - srcpos).max()), 3),
             'instance_independence': qa.instance_independence(c), 'file_vs_reference_max_mm': {}}
        for n, (d, loop, fps) in K.CLIPS.items():
            worst = 0.0
            for t in np.linspace(0, d, 9):
                ref = lbs(m['pos'], m['nrm'], J, W, K.CLIP_FN[n](0.0 if (loop and t >= d) else t).W, IB)[0]
                worst = max(worst, float(np.abs(GR.pose_skin(c, n, t) - ref).max()))
            r['file_vs_reference_max_mm'][n] = round(1000 * worst, 2)
        r['foot_slide'] = {f'Move@{K.MOVE_SPEED}': qa.foot_slide(c, 'Move', K.MOVE_SPEED, cs, m['pos']),
                           f'Run@{K.RUN_SPEED}': qa.foot_slide(c, 'Run', K.RUN_SPEED, cs, m['pos'])}
        rep[q] = r
    rep['HQ_vs_Lite_max_mm'] = qa.hq_lite_diff(rd['HQ'], rd['Lite'], list(K.CLIPS))
    rep['same_joint_and_clip_names'] = ([rd['HQ']['j']['nodes'][n]['name'] for n in rd['HQ']['joints']] ==
                                        [rd['Lite']['j']['nodes'][n]['name'] for n in rd['Lite']['joints']]) and \
        [a['name'] for a in rd['HQ']['j']['animations']] == [a['name'] for a in rd['Lite']['j']['animations']]
    rep['deformation'] = {n: qa.strain_report(m, J, W, IB, baked[n][3], groups_fn(m, info), body) for n in K.CLIPS}
    rep['ik_clamped_keys'] = {n: int(sum(p.clamped for p in baked[n][3])) for n in K.CLIPS}
    rep['respawn_end_vs_idle0_joint_diff'] = float(np.abs(K.respawn(K.CLIPS['Respawn'][0]).W - K.idle(0.0).W).max())
    json.dump(rep, open(os.path.join(out, f'verify_{stem}.json'), 'w'), indent=1, ensure_ascii=False, default=float)
    return rep, files, (m, J, W, info)

def summary(rep):
    lines = []
    for q in ('HQ', 'Lite'):
        r = rep[q]; lines.append(f"{q} {r['bytes']}B err {r['errors']} warn {r['warnings']} bind {r['bind_vs_source_max_mm']}mm "
                                 f"tris {r['triangles']} joints {r['joints']}")
    lines.append('slide ' + json.dumps({k: {l: v['max_slide_mm'] for l, v in d.items()} for k, d in rep['HQ']['foot_slide'].items()}))
    lines.append('HQ vs Lite ' + json.dumps(rep['HQ_vs_Lite_max_mm']) + ' names ' + str(rep['same_joint_and_clip_names']))
    lines.append('clamped ' + json.dumps(rep['ik_clamped_keys']) + ' respawn ' + str(rep['respawn_end_vs_idle0_joint_diff']))
    for n, d in rep['deformation'].items(): lines.append(f"{n} p99 {d['p99_edge_strain_%']} minY {d['min_body_y_mm']}")
    return '\n'.join(lines)
