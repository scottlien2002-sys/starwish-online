#!/usr/bin/env python3
"""
Claude C 怪物動作複查（離線，讀 GLB 自己做蒙皮計算；不依賴 Babylon）。
對每隻怪物（Lite，與 HQ 同骨架同動作）量：
  - 穿地：每個動作 40 個時間點的蒙皮後最低點（m）
  - 循環接縫：Idle／Move／Run 第一格 vs 最後一格的最大頂點差（mm）
  - 動作切換：Idle 第 0 格 vs 各動作第 0 格／最後一格的最大頂點差（佔身高 %；遊戲用 0.12～0.15 s 交叉淡入，> 35% 時建議較長淡入）
  - 滑步：Move／Run 觸地頂點（離地 < 1.5 cm）的水平速度 vs 原生速度（in-place 動作：觸地點應以原生速度往後）
  - 命中時機：Attack 期間「最前端」（+Z 最大）與「攻擊部位最低點」出現時間 vs extras 的 hitTime
用法：python3 anim_audit.py <starwish_rig 工具資料夾> <public/models/monsters> <輸出 json>
"""
import sys, json, glob, os
import numpy as np
sys.path.insert(0, sys.argv[1])
from starwish_rig.gltf_read import check, pose_skin  # noqa: E402

root, out = sys.argv[2], sys.argv[3]
files = sorted(glob.glob(os.path.join(root, 'm0*', '*_Lite.glb')))
res = {}
for f in files:
    name = os.path.basename(f).replace('_Lite.glb', '')
    c = check(f)
    j = c['j']
    ex = None
    for n in j['nodes']:
        if 'extras' in n and 'monster' in n['extras']: ex = n['extras']['monster']
    if ex is None: ex = j['scenes'][0].get('extras', {}).get('monster') or {}
    clips = ex.get('clips', {})
    H = float(ex.get('heightM') or 1.0)
    hover = float(ex.get('hoverM') or ex.get('hoverHeightM') or 0)
    durs = {k: v['duration'] for k, v in c['anims'].items()}
    r = {'file': os.path.basename(f), 'heightM': H, 'hoverM': hover, 'clips': {}, 'transitions': {}, 'errors': c['errs']}
    idle0 = pose_skin(c, 'Idle', 0.0)
    P = {}
    for clip, d in durs.items():
        ts = np.linspace(0, d, 41)
        poses = [pose_skin(c, clip, t) for t in ts]
        P[clip] = (ts, poses)
        miny = [float(p[:, 1].min()) for p in poses]
        info = {'duration': d, 'minY': round(min(miny), 4), 'minYAt': round(float(ts[int(np.argmin(miny))]), 3)}
        if clip in ('Idle', 'Move', 'Run'):
            info['loopSeamMm'] = round(float(np.abs(poses[0] - poses[-1]).max()) * 1000, 2)
        if clip in ('Move', 'Run') and not hover:
            nat = clips.get(clip, {}).get('nativeSpeedMps')
            dt = 1 / 60
            vs = []
            for t in np.arange(0, d - dt, dt):
                a = pose_skin(c, clip, t); b = pose_skin(c, clip, t + dt)
                m = (a[:, 1] < 0.015) & (b[:, 1] < 0.015)
                if m.sum() < 3: continue
                v = (b[m] - a[m])[:, [0, 2]] / dt
                vs.append(np.median(v[:, 1]))
            if vs and nat:
                vs = np.array(vs)
                info['contactSpeedMps'] = round(float(-np.median(vs)), 3)
                info['nativeSpeedMps'] = nat
                info['slideErrMps'] = round(float(np.median(np.abs(-vs - nat))), 3)
        if clip.startswith('Attack'):
            front = [float(p[:, 2].max()) for p in poses]
            k = int(np.argmax(front))
            info['frontMaxZ'] = round(front[k], 3)
            info['frontMaxAt'] = round(float(ts[k]), 3)
            ht = clips.get(clip, {}).get('hitTime')
            if ht is not None:
                ph = pose_skin(c, clip, ht)
                info['hitTime'] = ht
                info['frontZAtHit'] = round(float(ph[:, 2].max()), 3)
                # 速度：命中前後 0.05 s 最快頂點速度（衝擊應該接近停住／反彈）
                pa = pose_skin(c, clip, max(0, ht - 0.05)); pb = pose_skin(c, clip, min(d, ht + 0.05))
                info['speedBeforeHit'] = round(float(np.linalg.norm(ph - pa, axis=1).max() / 0.05), 2)
                info['speedAfterHit'] = round(float(np.linalg.norm(pb - ph, axis=1).max() / 0.05), 2)
                # 前半部（z > 0.2·H）最低點時間：砸地類攻擊的觸地時刻
                low = []
                for t, p in zip(ts, poses):
                    m = p[:, 2] > 0.2 * H
                    low.append(float(p[m, 1].min()) if m.any() else 9)
                kl = int(np.argmin(low))
                info['frontLowestAt'] = round(float(ts[kl]), 3)
                info['frontLowestY'] = round(low[kl], 3)
        r['clips'][clip] = info
    for clip, (ts, poses) in P.items():
        if clip == 'Idle': continue
        r['transitions'][clip] = {
            'fromIdlePct': round(float(np.abs(poses[0] - idle0).max()) / H * 100, 1),
            'toIdlePct': round(float(np.abs(poses[-1] - idle0).max()) / H * 100, 1),
        }
    res[name] = r
    print(name, 'done', flush=True)
json.dump(res, open(out, 'w'), ensure_ascii=False, indent=1)
