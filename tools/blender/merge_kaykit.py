"""Merge the CC0 KayKit Mannequin_Medium character with selected Rig_Medium
animation clips into a single compact GLB.

    blender -b --factory-startup -P tools/blender/merge_kaykit.py -- \
        --mannequin /tmp/kaykit/Mannequin_Medium.glb \
        --anims /tmp/kaykit \
        --out public/models/dancers/dancer_rig.glb

Why: every Rig_Medium_*.glb in the KayKit pack repeats the same 6.9k-tri
mannequin mesh.  We keep ONE copy of the mesh + skeleton and add only the clips
the visualizer actually uses (~20 clips → one ~1 MB file).

Clips are chosen for dancehall-usable motion (no dedicated dance clips exist in
the pack; see tools/RESEARCH.md).
"""
import json
import os
import sys

# clip name -> source Rig_Medium file (without .glb)
CLIPS = {
    # grooves / idles
    'Idle_A': 'Rig_Medium_General', 'Idle_B': 'Rig_Medium_General',
    'Interact': 'Rig_Medium_General', 'Throw': 'Rig_Medium_General',
    'PickUp': 'Rig_Medium_General', 'Use_Item': 'Rig_Medium_General',
    'Hit_A': 'Rig_Medium_General', 'Hit_B': 'Rig_Medium_General',
    # party
    'Cheering': 'Rig_Medium_Simulation', 'Waving': 'Rig_Medium_Simulation',
    'Sit_Ups': 'Rig_Medium_Simulation', 'Push_Ups': 'Rig_Medium_Simulation',
    'Sit_Floor_Idle': 'Rig_Medium_Simulation',
    # moves
    'Running_A': 'Rig_Medium_MovementBasic', 'Walking_A': 'Rig_Medium_MovementBasic',
    'Jump_Idle': 'Rig_Medium_MovementBasic', 'Jump_Start': 'Rig_Medium_MovementBasic',
    'Jump_Land': 'Rig_Medium_MovementBasic', 'Jump_Full_Short': 'Rig_Medium_MovementBasic',
    'Crouching': 'Rig_Medium_MovementAdvanced', 'Dodge_Left': 'Rig_Medium_MovementAdvanced',
    'Dodge_Right': 'Rig_Medium_MovementAdvanced', 'Sneaking': 'Rig_Medium_MovementAdvanced',
    # punches / kicks / magic (dance hits)
    'Melee_Unarmed_Attack_Punch_A': 'Rig_Medium_CombatMelee',
    'Melee_Unarmed_Attack_Kick': 'Rig_Medium_CombatMelee',
    'Melee_Unarmed_Idle': 'Rig_Medium_CombatMelee',
    'Melee_2H_Attack_Spin': 'Rig_Medium_CombatMelee',
    'Melee_1H_Attack_Slice_Horizontal': 'Rig_Medium_CombatMelee',
    'Ranged_Magic_Raise': 'Rig_Medium_CombatRanged',
    'Ranged_Magic_Shoot': 'Rig_Medium_CombatRanged',
}


def parse_args():
    argv = sys.argv
    args = argv[argv.index('--') + 1:] if '--' in argv else argv[1:]
    opts = dict(mannequin=None, anims=None, out=None)
    i = 0
    while i < len(args):
        if args[i].startswith('--') and i + 1 < len(args):
            opts[args[i][2:]] = args[i + 1]
            i += 2
        else:
            i += 1
    return opts


def main():
    opts = parse_args()
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)

    # --- import the mannequin (mesh + skeleton) ---
    bpy.ops.import_scene.gltf(filepath=opts['mannequin'])
    arm = None
    meshes = []
    for ob in list(bpy.data.objects):
        if ob.type == 'ARMATURE':
            arm = ob
        elif ob.type == 'MESH':
            meshes.append(ob)
    print('[merge] mannequin: armature =', arm.name if arm else None, 'meshes =', [m.name for m in meshes])
    assert arm is not None, 'no armature in mannequin glb'

    # height check
    dg = bpy.context.evaluated_depsgraph_get()
    zmax = max((ob.matrix_world @ v.co).z for ob in meshes for v in ob.data.vertices)
    print('[merge] mannequin height (blender units):', round(zmax, 3))

    # --- import animation files, harvest actions, discard their meshes ---
    actions = {}
    for fn in sorted(set(CLIPS.values())):
        path = os.path.join(opts['anims'], fn + '.glb')
        before_obj = set(bpy.data.objects)
        before_act = set(bpy.data.actions)
        bpy.ops.import_scene.gltf(filepath=path)
        new_objs = set(bpy.data.objects) - before_obj
        new_acts = set(bpy.data.actions) - before_act
        # Blender names imported actions "<Clip>_<ArmatureName>[.001]"
        for act in sorted(new_acts, key=lambda a: a.name):
            base = act.name.split('_Rig_Medium')[0].split('.')[0]
            if base in CLIPS and CLIPS[base] == fn and base not in actions:
                act.use_fake_user = True
                actions[base] = act
        # delete the imported armature + meshes (keep actions)
        for ob in new_objs:
            bpy.data.objects.remove(ob, do_unlink=True)
    print('[merge] harvested actions:', len(actions), sorted(actions.keys()))
    missing = [c for c in CLIPS if c not in actions]
    if missing:
        print('[merge] WARNING missing clips:', missing)

    # --- attach actions to the mannequin armature via NLA tracks ---
    if arm.animation_data is None:
        arm.animation_data_create()
    ad = arm.animation_data
    ad.action = None
    # clear existing tracks (the mannequin glb has none, but be safe)
    for tr in list(ad.nla_tracks):
        ad.nla_tracks.remove(tr)
    # IMPORTANT: slot handling for Blender 4.4+; in 4.2 actions have no slots.
    for name, act in sorted(actions.items()):
        track = ad.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, int(act.frame_range[0]), act)
        strip.name = name
        track.mute = False
    arm.animation_data.action = None

    # --- drop importer helper objects (bone-shape icospheres etc.) ---
    for ob in list(bpy.data.objects):
        if ob.type == 'MESH' and not ob.name.startswith('Mannequin'):
            bpy.data.objects.remove(ob, do_unlink=True)

    # --- export ---
    os.makedirs(os.path.dirname(opts['out']), exist_ok=True)
    for ob in bpy.data.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = arm
    kwargs = dict(
        filepath=opts['out'],
        export_format='GLB',
        use_selection=True,
        export_apply=False,          # keep skinning!
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_nla_strips=True,
        export_force_sampling=True,
        export_frame_range=False,
        export_optimize_animation_size=True,
        export_anim_single_armature=True,
        export_skins=True,
        export_cameras=False,
        export_lights=False,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs, export_nla_strips_merged_animation_name='', export_bake_animation=False)
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)

    # --- report ---
    import struct
    with open(opts['out'], 'rb') as fh:
        fh.read(12)
        clen, _ = struct.unpack('<I4s', fh.read(8))
        js = json.loads(fh.read(clen))
    accs = js['accessors']
    anims = []
    for a in js.get('animations', []):
        dur = 0
        for s in a['samplers']:
            mx = accs[s['input']].get('max')
            if mx:
                dur = max(dur, mx[0])
        anims.append((a.get('name'), round(dur, 2)))
    tris = sum(accs[p['indices']]['count'] // 3 for m in js.get('meshes', []) for p in m['primitives'] if 'indices' in p)
    print('[merge] exported', opts['out'], os.path.getsize(opts['out']) // 1024, 'KB,',
          len(js.get('meshes', [])), 'meshes,', tris, 'tris,', len(js.get('skins', [])), 'skins')
    print('[merge] animations:', anims)


if __name__ == '__main__':
    main()
