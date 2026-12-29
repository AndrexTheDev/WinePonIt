"""Validate the generated GLBs and write a CI report (plain python, no deps).

    python3 tools/blender/ci_report.py > tools/reports/build_assets.txt
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))


def read_glb_json(path):
    with open(path, 'rb') as fh:
        magic, ver, length = struct.unpack('<4sII', fh.read(12))
        assert magic == b'glTF', path
        clen, ctype = struct.unpack('<I4s', fh.read(8))
        assert ctype == b'JSON', path
        return json.loads(fh.read(clen)), length


def stats(path):
    js, length = read_glb_json(path)
    accs = js.get('accessors', [])
    tris = 0
    has_color = False
    for m in js.get('meshes', []):
        for p in m.get('primitives', []):
            if 'indices' in p:
                tris += accs[p['indices']]['count'] // 3
            elif 'POSITION' in p.get('attributes', {}):
                tris += accs[p['attributes']['POSITION']]['count'] // 3
            if 'COLOR_0' in p.get('attributes', {}):
                has_color = True
    anims = []
    for a in js.get('animations', []):
        dur = 0.0
        for s in a.get('samplers', []):
            mx = accs[s['input']].get('max')
            if mx:
                dur = max(dur, mx[0])
        anims.append((a.get('name'), round(dur, 2)))
    return dict(
        bytes=length, tris=tris, color=has_color,
        meshes=len(js.get('meshes', [])), nodes=len(js.get('nodes', [])),
        skins=len(js.get('skins', [])), anims=anims,
    )


def main():
    models = os.path.join(ROOT, 'public', 'models')
    manifest_path = os.path.join(models, 'manifest.json')
    lines = []
    fails = []
    lines.append('== WinePonIt asset validation ==')
    if not os.path.exists(manifest_path):
        print('FAIL: manifest.json missing')
        sys.exit(1)
    manifest = json.load(open(manifest_path))

    cab_dir = os.path.join(models, 'cabinets')
    cab_files = sorted(f for f in os.listdir(cab_dir) if f.endswith('.glb'))
    total_bytes = 0
    cab_tris = []
    for f in cab_files:
        st = stats(os.path.join(cab_dir, f))
        total_bytes += st['bytes']
        cab_tris.append(st['tris'])
        if not st['color']:
            fails.append(f'{f}: no COLOR_0')
        if st['tris'] > 4000:
            fails.append(f'{f}: {st["tris"]} tris (> budget 4000)')
    lines.append(f'cabinets: {len(cab_files)} GLBs, {total_bytes/1024:.0f} KB, '
                 f'tris min/median/max {min(cab_tris)}/{sorted(cab_tris)[len(cab_tris)//2]}/{max(cab_tris)}')

    drv_dir = os.path.join(models, 'drivers')
    drv_files = sorted(f for f in os.listdir(drv_dir) if f.endswith('.glb'))
    drv_bytes = 0
    for f in drv_files:
        st = stats(os.path.join(drv_dir, f))
        drv_bytes += st['bytes']
        if not st['color']:
            fails.append(f'driver {f}: no COLOR_0')
        lines.append(f'driver {f[:-4]:10s} {st["tris"]:5d} tris  {st["bytes"]/1024:5.1f} KB  '
                     f'nodes={st["nodes"]}')
    lines.append(f'drivers: {len(drv_files)} GLBs, {drv_bytes/1024:.0f} KB')

    dancer = os.path.join(models, 'dancers', 'dancer_rig.glb')
    if os.path.exists(dancer):
        st = stats(dancer)
        lines.append(f'dancer rig: {st["bytes"]/1024:.0f} KB, {st["tris"]} tris, skins={st["skins"]}, '
                     f'{len(st["anims"])} clips')
        lines.append('clips: ' + ', '.join(f'{n}({d}s)' for n, d in st['anims']))
        if st['skins'] < 1:
            fails.append('dancer_rig.glb: no skin')
        if len(st['anims']) < 10:
            fails.append(f'dancer_rig.glb: only {len(st["anims"])} clips')
    else:
        fails.append('dancer_rig.glb missing')

    lines.append(f'kinds={len(manifest["kinds"])} schemes={len(manifest["schemes"])} '
                 f'drivers={len(manifest["drivers"])} stacks={len(manifest["stacks"])}')

    prev_dir = os.path.join(ROOT, 'docs', 'models')
    if os.path.isdir(prev_dir):
        pngs = sorted(f for f in os.listdir(prev_dir) if f.endswith('.png'))
        lines.append(f'previews: {len(pngs)} PNGs in docs/models')

    lines.append('')
    if fails:
        lines.append('RESULT: FAIL')
        lines += ['  - ' + x for x in fails]
    else:
        lines.append('RESULT: OK (all checks passed)')
    print('\n'.join(lines))
    if fails:
        sys.exit(1)


if __name__ == '__main__':
    main()
