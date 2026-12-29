"""Render documentation previews of the generated cabinets + stacks.

Uses the pure-python z-buffer rasterizer (tools/blender/softrender.py) — no
GPU, no Blender needed.  Run:  python3 tools/blender/preview_assets.py --out docs/models
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import cabgen      # noqa: E402
import assemble    # noqa: E402
import softrender  # noqa: E402


def main():
    out = os.path.join(HERE, '..', '..', 'docs', 'models')
    args = sys.argv[1:]
    if '--out' in args:
        out = args[args.index('--out') + 1]
    out = os.path.abspath(out)
    os.makedirs(out, exist_ok=True)

    # 1) every cabinet kind in a default scheme
    default_scheme = {
        'sub18': 'rasta', 'kick15': 'gold', 'mid12': 'rasta_y', 'top12': 'black',
        'line': 'black', 'horncab': 'black', 'tweeter': 'black', 'scoop': 'rasta',
    }
    for kind in cabgen.KINDS:
        b = cabgen.build_cabinet(kind, default_scheme.get(kind, 'black'))
        parts = [b['body']]
        if b['glow'].v:
            parts.append((b['glow'], True))
        for (dt, dx, dz) in b['drivers']:
            d = cabgen.build_driver(dt)
            for pname, part in d.items():
                if not part.v:
                    continue
                placed = assemble.driver_to_front(part, dx, dz, 0.0)
                parts.append((placed, True) if pname == 'ring' else placed)
        w, h, dd = b['dims']
        softrender.render_solids(
            parts, os.path.join(out, f'cab_{kind}.png'),
            size=(420, 420), eye=(w * 1.9, -dd * 2.6 - h, h * 0.9 + 0.4),
            target=(0, dd * 0.35, h * 0.5), fov=32, ssaa=2)
        print('preview cabinet', kind)

    # 2) all stack presets
    for sid in cabgen.STACKS:
        parts, height, _slots = assemble.build_stack_solids(sid)
        softrender.render_solids(
            parts, os.path.join(out, f'stack_{sid}.png'),
            size=(480, 860), eye=(2.3, -4.6 - height * 0.35, height * 0.62 + 1.0),
            target=(0, 0, height * 0.5), fov=34, ssaa=2)
        print('preview stack', sid, round(height, 2))

    # 3) driver sheet
    for did in cabgen.DRIVERS:
        d = cabgen.build_driver(did)
        parts = [((sp), k == 'ring') for k, sp in d.items() if sp.v]
        softrender.render_solids(
            parts, os.path.join(out, f'driver_{did}.png'),
            size=(360, 360), eye=(0.5, -0.8, 1.3), target=(0, 0, 0), fov=32, ssaa=2)
        print('preview driver', did)


if __name__ == '__main__':
    main()
