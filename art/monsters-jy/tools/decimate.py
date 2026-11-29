"""Blender: decimate each OBJ to the HQ / Lite targets (collapse, triangulate), export OBJ with UVs."""
import bpy, sys, os, json
argv = sys.argv[sys.argv.index("--") + 1:]
src, out = argv[0], argv[1]; os.makedirs(out, exist_ok=True)
TARGET = {  # (HQ, Lite) triangles
    'M008_JunkSlime': (10000, 4500), 'M009_TinSoldier': (10000, 4500), 'M010_ScrapHound': (12000, 5000),
    'M011_RecycleDrone': (10000, 4500), 'M012_JunkGiant': (12000, 5000), 'M013_ScrapMantis': (14000, 6000),
    'M014_ScrapMechKing': (18000, 8000)}
report = {}
for fn in sorted(os.listdir(src)):
    if not fn.endswith('.obj'): continue
    key = fn[:-4]
    for lv, tgt in zip(('hq', 'lite'), TARGET[key]):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.wm.obj_import(filepath=os.path.join(src, fn))
        ob = bpy.context.selected_objects[0]; bpy.context.view_layer.objects.active = ob
        n0 = len(ob.data.polygons)
        md = ob.modifiers.new('dec', 'DECIMATE'); md.decimate_type = 'COLLAPSE'; md.ratio = min(1.0, tgt / n0)
        md.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='dec')
        ob.modifiers.new('tri', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='tri')
        n1 = len(ob.data.polygons)
        bpy.ops.wm.obj_export(filepath=os.path.join(out, f'{key}_{lv}.obj'), export_selected_objects=True, export_uv=True,
                              export_normals=False, export_materials=False, export_triangulated_mesh=True,
                              forward_axis='NEGATIVE_Z', up_axis='Y')
        report[f'{key}_{lv}'] = {'before': n0, 'after': n1}; print('DEC', key, lv, n0, '->', n1, flush=True)
json.dump(report, open(os.path.join(out, 'decimate_report.json'), 'w'), indent=1)
