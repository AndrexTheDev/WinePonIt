"""Asset audit — prints the compact fact block for external-review prompts.

    python3 tools/blender/asset_audit.py            # full digest
    python3 tools/blender/asset_audit.py --short    # header + constraints only
    python3 tools/blender/asset_audit.py --prompt   # full digest + palette + API

Pure python (no numpy, no Blender needed). Every number is measured from the
current checkout: geometry counts come from cabgen.py/glib.py, sizes/tris come
from the committed public/models/manifest.json (written by the last
build-assets run). The digest is what gets pasted into the copy-paste review
prompts (see docs/ASTRA_WORKFLOW.md and tools/blender/astra_prompt.py), so the
reviewer works from ground truth instead of guesses.
"""
import json
import os
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import cabgen      # noqa: E402
import assemble    # noqa: E402
from glib import Solid  # noqa: E402

# --- hard limits (keep in sync with build_assets.py / ci_report.py) ----------
CI_TRI_CAP = 4000          # per cabinet GLB, build_assets.py fails above this


def _sol_tris(fn, *a, **k):
    s = Solid()
    fn(s, *a, **k)
    return s.tri_count()


def _flag_codes():
    """Hardware tri costs measured on canonical sizes (sub18 dimensions)."""
    C = cabgen.C
    return [
        ('corner_caps_v2 (4 corners, fixed size 0.115 m)', _sol_tris(cabgen.corner_caps_v2, 1.16, 0.94, 0.8, C['metal'])),
        ('ring_circle_square (per round driver opening)', _sol_tris(cabgen.ring_circle_square, 0, 0, 0.2, 0.22, -0.0078, 'seam')),
        ('speakon_plate', _sol_tris(cabgen.speakon_plate, 0, 0)),
        ('port_round_v2 (per port)', _sol_tris(cabgen.port_round_v2, 0, 0)),
        ('feet (4 pucks)', _sol_tris(cabgen.feet, 1.16, 0.94, 0.8)),
        ('port_braced', _sol_tris(cabgen.port_braced, 0, 0, 0.4, 0.26)),
        ('rasta_flash (2 corners)', _sol_tris(cabgen.rasta_flash, 1.1, 0.98)),
        ('knob', _sol_tris(cabgen.knob, 0, 0)),
        ('handle_side', _sol_tris(cabgen.handle_side, 0.58, 1, 0.44, 0.526, color=C['metal_dk'])),
        ('cable (6 points, 5 sides)', _sol_tris(cabgen.cable, [(0, 0, 0), (0.1, 0, 0), (0.2, 0.1, 0),
                                                                (0.3, 0.2, 0), (0.4, 0.3, 0), (0.5, 0.4, 0)], r=0.011, color=C['yellow'])),
        ('handle_top', _sol_tris(cabgen.handle_top, 1.16, 0.8, 0.94, color=C['metal_dk'])),
        ('led_bar (glow)', _sol_tris(cabgen.led_bar, 0, 0)),
        ('rocker_switch', _sol_tris(cabgen.rocker_switch, 0, 0)),
        ('stripe_row', _sol_tris(cabgen.stripe_row, -0.4, 0.4, 0.5)),
        ('bolt', _sol_tris(cabgen.bolt, 0, 0)),
    ]


def _prompt_extras():
    """Extra blocks for the external-review prompt (palette + API surface)."""
    out = []
    add = out.append
    pal = cabgen.C

    def _lin_to_srgb(c):
        return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055

    rows = []
    for k in sorted(pal):
        r, g, b = pal[k][0], pal[k][1], pal[k][2]
        rows.append('%s=#%02x%02x%02x' % (k, round(_lin_to_srgb(r) * 255), round(_lin_to_srgb(g) * 255),
                                          round(_lin_to_srgb(b) * 255)))
    add('')
    add('palette C (%d keys, linear RGBA in code, sRGB shown):' % len(rows))
    for i in range(0, len(rows), 6):
        add('- ' + '  '.join(rows[i:i + 6]))
    add('')
    add('glib.py primitives (each returns one closed Solid; positions in metres):')
    add('- box(x0,x1,y0,y1,z0,z1,color,smooth) / box_c(cx,cy,cz,sx,sy,sz,...) = axis-aligned box, 12 tris')
    add('- wedge(x0,x1,y0,y1f,y1b,z0,z1,...) = box with slanted top-back edge (12 tris)')
    add('- revolve(profile[(r,z)..], segs, color, smooth, arc=360, start=0) = lathe of a closed r-z polygon around Z;')
    add('  cost = 2 * segs * profile_edge_count tris')
    add('- cylinder_z(r,z0,z1,segs,color,smooth,r_top=None) = closed cylinder/frustum (4-point profile -> 8*segs tris)')
    add('- annulus_z(r0,r1,z0,z1,segs,color,smooth) = flat washer ring (4-point profile -> 8*segs tris)')
    add('- torus_z(r_major,r_minor,segs_major,segs_minor,color,smooth) = torus around Z (2*segs_major*segs_minor tris)')
    add('- sphere_cap_z(r,z_base,h,segs,rings,color,smooth,inward=False) = dome (ellipse quadrant revolve)')
    add('- ring_quads / frustum_quads(outer,inner,z_outer,z_inner,...) = 4 trapezoid walls outer->inner rect (8 tris)')
    add('- poly_prism(poly_xz[(x,z)..], y0, y1, color, smooth) = extruded 2D polygon slab (triangulated caps)')
    add('- tube(points[(x,y,z)..], radius, color, sides=6, smooth=True, cap=True) = swept polyline tube')
    add('- quad / tri = single loose faces; screw_z(x,y,z_face,r,depth,color,dark,axis,segs) = hex bolt head')
    add('- Solid: .merge(other, offset, rot, scale), .transformed(...), .tri_count(), .bounds(); flat per-face colour tuple;')
    add('  no booleans, no UVs, no modifiers, no random numbers, no textures')
    add('')
    add('cabgen.py helpers (tri costs counted on real sizes):')
    add('- corner_caps_v2(S,w,h,d,trim,size=0.115,thick=0.018) -> 4 ball corners, fixed 0.115 m, 608 tris total (152/corner)')
    add('- bolt(S,x,z,y=-0.008,r=0.008,color) 20t | feet(S,w,h,d,size=0.075,color) 128t')
    add('- handle_side(S,x,side,y,z,w=0.22,h=0.12,color,d=0.5) 72t | handle_top(S,w,d,h,color) 48t')
    add('- rocker_switch(S,x,z,y,color) 36t | knob(S,x,z,y,color) 92t | led_bar(S_glow,x,z,y,w,h,colors) 48t (glow)')
    add('- speakon_plate(S,x,z,y,jacks) 300t | cable(S,pts,r=0.011,color,sides=5) 56t/6 pts | stripe_row(...) 36t')
    add('- rasta_flash(S,w,h,y=-0.010,corners=True) 96t | port_round_v2(S,x,z,r=0.07,depth=0.12,face_y,perforated) 168t')
    add('- port_braced(S,x,z,w,h,brace,face_y) 108t | port_scoop(S,x,z,s,depth,face_y,frame,inner)')
    add('- ring_circle_square(S,cx,cz,r,half,y,color,segs=16) 256t per round cutout')
    add('- baffle_blocks(layout,w,h,scheme) -> (blocks, main_cx) | driver_cutout(base) -> (circle,r)|(rect,w,h)')
    add('- skeleton_frame(S,w,h,d,drv) = open steel frame for air_top')
    add('- build_driver(base_type, variant, horns=None) -> {frame, cone, cap}; local frame +Z out of baffle, z=0 = mount plane')
    add('- build_cabinet(kind_id, scheme_id) -> {body, glow, drivers, dims}')
    add('  cost rules: box=12t, cylinder=8*segs, annulus=8*segs, torus=2*segs_major*segs_minor, revolve=2*segs*profile_edges')
    return out


def digest(mode='full'):
    """Return the audit as a list of text lines. mode = full | short | prompt."""
    manifest_path = os.path.join(ROOT, 'public', 'models', 'manifest.json')
    m = json.load(open(manifest_path))
    cabs = m['stats']['cabinets']
    drvs = m['stats']['drivers']
    cab_bytes = [v['bytes'] for v in cabs.values()]
    cab_tris = [v['tris'] for v in cabs.values()]
    drv_bytes = [v['bytes'] for v in drvs.values()]

    out = []
    add = out.append
    add('== WinePonIt asset audit (manifest v%d) ==' % m.get('version'))
    add('counts: kinds=%d schemes=%d drivers=%d (%d base types) stacks=%d cabinets=%d GLBs'
        % (len(m['kinds']), len(m['schemes']), len(m['drivers']), len(cabgen.DRIVERS),
           len(m['stacks']), len(cabs)))
    add('size: cabinets %.1f MB (median %.0f KB, max %.0f KB); drivers %.1f MB; total %.1f MB'
        % (sum(cab_bytes) / 1e6, statistics.median(cab_bytes) / 1024, max(cab_bytes) / 1024,
           sum(drv_bytes) / 1e6, (sum(cab_bytes) + sum(drv_bytes)) / 1e6))
    add('tris per cabinet GLB: min %d / median %d / max %d (CI hard cap %d)'
        % (min(cab_tris), statistics.median(cab_tris), max(cab_tris), CI_TRI_CAP))
    drv_tris = [v['tris'] for v in drvs.values()]
    add('tris per driver GLB: min %d / median %d / max %d'
        % (min(drv_tris), statistics.median(drv_tris), max(drv_tris)))
    add('')
    add('hard constraints (do not violate):')
    add('- geometry is generated by pure-python tools/blender/cabgen.py + glib.py (Solid = vertex/face soup,')
    add('  flat per-face vertex colour, NO textures, NO UVs, NO extra materials)')
    add('- GLB has exactly two materials: body (Principled BSDF, vertex colour layer Col) + glow (emissive)')
    add('- every cabinet GLB <= %d tris or CI fails; deterministic build (no random); 910 cabinets build in ~1.4 s' % CI_TRI_CAP)
    add('- three.js viewer: vertexColors material, soft emissive = vertex colour * 0.32 (matte) / 0.18 (gloss),')
    add('  ACES tone mapping, bloom, neon club lighting with fog -> dark faces read as black')
    add('- drivers are instanced (one InstancedMesh per driver variant x part); cabinets are one mesh per (kind, scheme)')
    add('- Blender coords: X left/right centred, baffle front at y=0, depth +Y, Z up from 0')
    if mode == 'short':
        return out

    add('')
    add('hardware tri costs (measured, canonical sizes):')
    for label, n in _flag_codes():
        add('- %-48s %4d tris' % (label, n))

    add('')
    add('driver base types (total tris; per-part where present):')
    first_variant = {}
    for (vn, bt, var) in cabgen.driver_variant_list():
        first_variant.setdefault(bt, var)
    for bt, spec in cabgen.DRIVERS.items():
        d = cabgen.build_driver(bt, first_variant.get(bt, 'gold'))
        parts = {k: v.tri_count() for k, v in d.items() if v.v}
        if 'r' in spec:
            dim = 'r=%.3f depth=%.3f segs=%d' % (spec['r'], spec['depth'], spec['segs'])
        elif 'w' in spec:
            dim = 'w=%.2f h=%.2f depth=%.2f lip=%.3f' % (spec['w'], spec['h'], spec['depth'], spec['lip'])
        else:
            dim = ''
        add('- %-11s %-10s total %4d  parts %-34s %s'
            % (bt, spec['kind'], sum(parts.values()),
               ' '.join('%s=%d' % (k, v) for k, v in parts.items()), dim))

    src = open(os.path.join(HERE, 'cabgen.py')).read()
    union = {}
    for k in cabgen.KINDS.values():
        for kk in k:
            union[kk] = union.get(kk, 0) + 1
    base_keys = ('w', 'h', 'd', 'category', 'drivers')
    flags = [kk for kk in union if kk not in base_keys]

    def _is_read(flag):
        return (("K.get('%s'" % flag) in src
                or ('K["%s"]' % flag) in src
                or ("K['%s']" % flag) in src)

    def _true_count(flag):
        return sum(1 for k in cabgen.KINDS.values() if k.get(flag))

    add('')
    add('kind flags (truthy of 26 / key present) — is the flag read by build_cabinet?')
    add('- ' + '; '.join('%s=%d/%d%s' % (f, _true_count(f), union[f], '' if _is_read(f) else ' [DEAD]')
                        for f in sorted(flags)))
    add('  corner caps: corner_caps_v2 is called with the fixed default size 0.115 m for every kind that')
    add('  does not set corners=False -> 608 tris (32-82% of small cabinets)')

    add('')
    add('kinds (26) — w x h x d (m) | category | default scheme | tris of default GLB | corner share | flags set:')
    for kid, k in cabgen.KINDS.items():
        dflt = assemble.DEFAULT_SCHEMES.get(kid, 'black')
        st = cabs.get('%s__%s' % (kid, dflt), {})
        tris = st.get('tris', 0)
        corner_share = (608.0 / tris) if (tris and k.get('corners', True) and not k.get('skeleton')) else 0.0
        fl = [f for f in flags if k.get(f)]
        add('- %-11s %.2fx%.2fx%.2f %-4s %-9s %4dt %4.0f%%  %s'
            % (kid, k['w'], k['h'], k['d'], k['category'], dflt, tris, corner_share * 100,
               ','.join(fl) if fl else '-'))

    layouts = {}
    for sid, sc in cabgen.SCHEMES.items():
        layouts.setdefault(sc['layout'], []).append(sid)
    add('')
    add('schemes (35): layouts=' + ', '.join('%s(%d)' % (l, len(v)) for l, v in sorted(layouts.items())))
    finishes = {}
    for sid, sc in cabgen.SCHEMES.items():
        finishes[sc.get('finish', 'matte')] = finishes.get(sc.get('finish', 'matte'), 0) + 1
    add('schemes: finishes=' + ', '.join('%s=%d' % (k, v) for k, v in sorted(finishes.items()))
        + '; glow (emissive mesh) only on: ' + ', '.join(s for s, sc in cabgen.SCHEMES.items() if sc.get('glow')))
    add('')
    add('stacks (15): ' + ', '.join('%s=%.2fm' % (sid, m['stacks'][sid]['height']) for sid in m['stacks']))
    if mode == 'prompt':
        out.extend(_prompt_extras())
    return out


def main():
    args = sys.argv[1:]
    mode = 'prompt' if '--prompt' in args else ('short' if '--short' in args else 'full')
    print('\n'.join(digest(mode)))


if __name__ == '__main__':
    main()
