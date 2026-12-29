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

    # 1) every cabinet kind in its default scheme
    for kind in cabgen.KINDS:
        scheme = assemble.DEFAULT_SCHEMES.get(kind, 'black')
        b = cabgen.build_cabinet(kind, scheme)
        sc = cabgen.SCHEMES[scheme]
        parts = [b['body']]
        if b['glow'].v:
            parts.append((b['glow'], True))
        for (dt, dx, dz) in b['drivers']:
            d = cabgen.build_driver(dt, cabgen.driver_variant_for(dt, sc), cabgen.driver_ctx(sc))
            for pname in ('frame', 'cone', 'cap'):
                part = d.get(pname)
                if part is not None and part.v:
                    parts.append(assemble.driver_to_front(part, dx, dz, 0.0))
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
            size=(520, 900), eye=(2.4, -4.8 - height * 0.5, height * 0.62 + 1.0),
            target=(0, 0, height * 0.5), fov=36, ssaa=2)
        print('preview stack', sid, round(height, 2))

    # 3) driver variants sheet (one image per base type, main variants)
    for base, spec in cabgen.DRIVERS.items():
        variants = [v for (vn, bt, v) in cabgen.driver_variant_list() if bt == base]
        for v in variants:
            d = cabgen.build_driver(base, v)
            parts = [sp for sp in d.values() if sp.v]
            softrender.render_solids(
                parts, os.path.join(out, f'driver_{base}_{v}.png'),
                size=(320, 320), eye=(0.5, -0.8, 1.3), target=(0, 0, -0.02), fov=32, ssaa=2)
        print('preview driver', base, variants)


if __name__ == '__main__':
    main()
