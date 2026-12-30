"""Blender asset builder for WinePonIt speaker cabinets.

Run inside Blender (headless):

    blender -b --factory-startup -P tools/blender/build_assets.py -- --out public/models

or with the `bpy` python module:

    python tools/blender/build_assets.py --out public/models

Outputs
    <out>/cabinets/<kind>__<scheme>.glb   one mesh per cabinet (vertex coloured)
    <out>/drivers/<driver>.glb            frame / ring / cone / cap nodes
    <out>/manifest.json                   dims, driver slots, stack presets, stats
    tools/blender/reports/build_report.json  validation report (tris, bounds, checks)

Geometry comes from cabgen.py (pure python); this file only bridges to Blender
and validates the exported GLBs.
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import cabgen  # noqa: E402
import assemble  # noqa: E402
from glib import Solid, hexcol, to_gltf  # noqa: E402


# --- which (kind, scheme) combos are exported --------------------------------

# Schemes that make sense for each cabinet kind (keeps the asset count sane and
# guarantees every scheme works everywhere).
ALL_SCHEMES = list(cabgen.SCHEMES.keys())


def export_pairs():
    return [(kind, scheme) for kind in cabgen.KINDS for scheme in ALL_SCHEMES]


def export_driver_variants():
    return cabgen.driver_variant_list()


# --- Blender helpers ---------------------------------------------------------

def reset_scene():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_materials():
    """Two materials per object: vertex-coloured body and emissive glow."""
    import bpy
    mats = {}
    m = bpy.data.materials.new('body')
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
    bsdf.inputs['Roughness'].default_value = 0.68
    bsdf.inputs['Metallic'].default_value = 0.0
    # vertex colour -> base colour
    vc = m.node_tree.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    m.node_tree.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    mats['body'] = m

    g = bpy.data.materials.new('glow')
    g.use_nodes = True
    gb = g.node_tree.nodes['Principled BSDF']
    gb.inputs['Base Color'].default_value = (0.02, 0.02, 0.02, 1)
    gb.inputs['Emission Color'].default_value = (1, 1, 1, 1)
    gb.inputs['Emission Strength'].default_value = 1.0
    mats['glow'] = g
    return mats


def solid_to_object(solid, name, material, mats):
    """Solid -> Blender object with vertex colours and a material."""
    import bpy
    from glib import to_object
    ob = to_object(solid, name, material=None)
    ob.data.materials.append(material)
    return ob


def export_glb(path, objects):
    """Export the given objects to a GLB (selection only, vertex colours on)."""
    import bpy
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kwargs = dict(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=False,
        export_tangents=False,
        export_materials='EXPORT',
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )
    # Blender 4.x: vertex colour export flag (name differs slightly across 4.x)
    try:
        bpy.ops.export_scene.gltf(**kwargs, export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True)
    except TypeError:
        try:
            bpy.ops.export_scene.gltf(**kwargs, export_colors=True)
        except TypeError:
            bpy.ops.export_scene.gltf(**kwargs)


# --- GLB validation (pure python) -------------------------------------------

def read_glb_json(path):
    with open(path, 'rb') as fh:
        magic, ver, _length = struct.unpack('<4sII', fh.read(12))
        assert magic == b'glTF', path
        clen, ctype = struct.unpack('<I4s', fh.read(8))
        assert ctype == b'JSON'
        return json.loads(fh.read(clen))


def glb_stats(path):
    js = read_glb_json(path)
    accs = js.get('accessors', [])
    tris = 0
    for mesh in js.get('meshes', []):
        for prim in mesh.get('primitives', []):
            if 'indices' in prim:
                tris += accs[prim['indices']]['count'] // 3
            elif 'POSITION' in prim['attributes']:
                tris += accs[prim['attributes']['POSITION']]['count'] // 3
    has_color = any('COLOR_0' in p.get('attributes', {}) for m in js.get('meshes', []) for p in m['primitives'])
    has_uv = any('TEXCOORD_0' in p.get('attributes', {}) for m in js.get('meshes', []) for p in m['primitives'])
    minmax = None
    for mesh in js.get('meshes', []):
        for prim in mesh.get('primitives', []):
            a = accs[prim['attributes']['POSITION']]
            mn, mx = a.get('min'), a.get('max')
            if mn is None:
                continue
            if minmax is None:
                minmax = [list(mn), list(mx)]
            else:
                minmax[0] = [min(minmax[0][i], mn[i]) for i in range(3)]
                minmax[1] = [max(minmax[1][i], mx[i]) for i in range(3)]
    return dict(tris=tris, color=has_color, uv=has_uv, minmax=minmax,
                nodes=[n.get('name') for n in js.get('nodes', [])],
                materials=[m.get('name') for m in js.get('materials', [])],
                bytes=os.path.getsize(path))


# --- manifest ----------------------------------------------------------------

def driver_slot_gltf(slot):
    """Slot (cabinet-local blender coords) -> glTF (x, up, out)."""
    return [round(slot['x'], 4), round(slot['z_base'] + slot['z'], 4), 0.03]


def build_manifest(report):
    kinds = {}
    # driver slots depend on the scheme's baffle layout (the main panel centre
    # moves with the colour-block grid), so they are resolved per scheme.
    for kid, k in cabgen.KINDS.items():
        kinds[kid] = dict(w=k['w'], h=k['h'], d=k['d'], category=k['category'],
                          schemes=list(cabgen.SCHEMES.keys()))
        slots_by_scheme = {}
        for sid, sc in cabgen.SCHEMES.items():
            blocks, main_cx = cabgen.baffle_blocks(sc['layout'], k['w'], k['h'], sc)
            slots = []
            for (dt, dx, dz) in k['drivers']:
                x = main_cx if dx == 'main' else dx
                slots.append(dict(type=dt, variant=cabgen.driver_glb_name(dt, sc),
                                  pos=[round(x, 4), round(dz, 4)]))
            slots_by_scheme[sid] = slots
        kinds[kid]['driversByScheme'] = slots_by_scheme
        kinds[kid]['drivers'] = slots_by_scheme['black']
    stacks = {}
    for sid in cabgen.STACKS:
        levels, height = assemble.stack_layout(sid)
        out_levels = []
        for lvl in levels:
            out_levels.append(dict(
                z=round(lvl['z'], 4), h=round(lvl['h'], 4),
                items=[dict(kind=it['kind'], x=round(it['x'], 4), w=it['w'], h=it['h'], d=it['d'],
                            scheme=it.get('scheme'))
                       for it in lvl['items']]))
        stacks[sid] = dict(levels=out_levels, height=round(height, 4))
    drivers = {}
    for (vname, base_type, variant) in cabgen.driver_variant_list():
        drivers[vname] = dict(base=base_type, variant=variant, kind=cabgen.DRIVERS[base_type]['kind'])
    return dict(
        version=2,
        generator='tools/blender/build_assets.py',
        kinds=kinds,
        schemes={sid: dict(body=sc['body'], layout=sc['layout'], cap=sc['cap'],
                           hornFrame=sc['horn_frame'], glow=sc.get('glow'), accent=sc.get('accent'),
                           finish=sc.get('finish', 'matte'))
                 for sid, sc in cabgen.SCHEMES.items()},
        drivers=drivers,
        stacks=stacks,
        stats=report,
    )


# --- main --------------------------------------------------------------------

def main():
    # parse args after '--'
    argv = sys.argv
    args = argv[argv.index('--') + 1:] if '--' in argv else argv[1:]
    out_dir = os.path.join(HERE, '..', '..', 'public', 'models')
    only = 'all'
    i = 0
    while i < len(args):
        if args[i] == '--out':
            out_dir = args[i + 1]
            i += 2
        elif args[i] == '--only':
            only = args[i + 1]
            i += 2
        else:
            i += 1
    out_dir = os.path.abspath(out_dir)

    import bpy  # noqa: F401  (ensures we are inside Blender)

    reset_scene()
    mats = make_materials()
    report = dict(cabinets={}, drivers={}, checks=[])

    # ---- cabinets -----------------------------------------------------------
    if only in ('all', 'cabinets'):
        for (kind, scheme) in export_pairs():
            b = cabgen.build_cabinet(kind, scheme)
            body_ob = solid_to_object(b['body'], f'{kind}__{scheme}__body', mats['body'], mats)
            objs = [body_ob]
            if b['glow'].v:
                glow_ob = solid_to_object(b['glow'], f'{kind}__{scheme}__glow', mats['glow'], mats)
                objs.append(glow_ob)
            path = os.path.join(out_dir, 'cabinets', f'{kind}__{scheme}.glb')
            export_glb(path, objs)
            st = glb_stats(path)
            report['cabinets'][f'{kind}__{scheme}'] = st
            # clean up the scene for the next cabinet
            for ob in objs:
                bpy.data.objects.remove(ob, do_unlink=True)

    # ---- drivers ------------------------------------------------------------
    if only in ('all', 'drivers'):
        base_ctx = dict(cap='white', horn_frame='red', horn_inner='green',
                        bullet_plate='frame_grey', bullet='chassis')
        for (vname, base_type, variant) in export_driver_variants():
            # 'fromscheme' fallbacks use a neutral default ctx for the standalone GLB
            d = cabgen.build_driver(base_type, variant, base_ctx)
            objs = []
            for part in ('frame', 'ring', 'cone', 'cap'):
                src = d.get(part)
                if src is None or not src.v:
                    continue
                # Driver local frame: +Z = out of the baffle, +Y = up.
                # Blender -> glTF (export_yup) maps (x,y,z) -> (x, z, -y), so a
                # Blender vertex (x, -z, y) lands at glTF (x, y, z) = (right, up, out).
                solid = Solid()
                for (x, y, z) in src.v:
                    solid.v.append((x, -z, y))
                solid.f = list(src.f)
                mat = mats['glow'] if part == 'ring' else mats['body']
                ob = solid_to_object(solid, f'{vname}__{part}', mat, mats)
                objs.append(ob)
            if not objs:
                continue
            path = os.path.join(out_dir, 'drivers', f'{vname}.glb')
            export_glb(path, objs)
            st = glb_stats(path)
            report['drivers'][vname] = st
            for ob in objs:
                bpy.data.objects.remove(ob, do_unlink=True)

    # ---- validation checks ----------------------------------------------------
    checks = []
    for key, st in report['cabinets'].items():
        if not st['color']:
            checks.append(f'FAIL {key}: missing COLOR_0')
        if st['tris'] > 4000:
            checks.append(f'FAIL {key}: {st["tris"]} tris > 4000 budget')
    for key, st in report['drivers'].items():
        if not st['color']:
            checks.append(f'FAIL driver {key}: missing COLOR_0')
    report['checks'] = checks
    report['ok'] = len([c for c in checks if c.startswith('FAIL')]) == 0

    # ---- manifest + report files ----------------------------------------------
    manifest = build_manifest({
        'cabinets': {k: dict(tris=v['tris'], bytes=v['bytes']) for k, v in report['cabinets'].items()},
        'drivers': {k: dict(tris=v['tris'], bytes=v['bytes']) for k, v in report['drivers'].items()},
    })
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, 'manifest.json'), 'w') as fh:
        json.dump(manifest, fh, indent=1)
    os.makedirs(os.path.join(HERE, 'reports'), exist_ok=True)
    with open(os.path.join(HERE, 'reports', 'build_report.json'), 'w') as fh:
        json.dump(report, fh, indent=1)

    # summary
    cab_tris = sorted(v['tris'] for v in report['cabinets'].values())
    drv_tris = sorted(v['tris'] for v in report['drivers'].values())
    if cab_tris:
        print(f'[build_assets] cabinets: {len(cab_tris)} files, tris min/median/max '
              f'{cab_tris[0]}/{cab_tris[len(cab_tris)//2]}/{cab_tris[-1]}')
    if drv_tris:
        print(f'[build_assets] drivers: {len(drv_tris)} files, tris min/max {drv_tris[0]}/{drv_tris[-1]}')
    print(f'[build_assets] checks: {"OK" if report["ok"] else checks}')
    total_bytes = sum(v['bytes'] for v in report['cabinets'].values()) + sum(v['bytes'] for v in report['drivers'].values())
    print(f'[build_assets] total size {total_bytes/1024:.0f} KB')


if __name__ == '__main__':
    main()
