"""Assemble cabinets + drivers into complete stacks (pure python, no Blender).

Stack presets may contain rows of several cabinets (e.g. twin subs), each with
an x offset; `stack_layout` normalises both formats to:
    [{z, h, items: [{kind, x, w, h, d}]}, ...] + total height.
"""
import cabgen
from glib import Solid


def driver_to_front(solid, dx, dz, z_base, face_y=-0.017):
    """Transform a driver Solid (built facing +Z, local x/y/z-out) to cabinet front.

    local (x, y, z) -> world (x + dx, -z + face_y, y + z_base + dz)
    """
    out = Solid()
    for (x, y, z) in solid.v:
        out.v.append((x + dx, -z + face_y, y + z_base + dz))
    out.f = list(solid.f)
    return out


def stack_layout(stack_id):
    """→ (levels, height); level = {kind list items: (kind, x, dims), z, h}."""
    out = []
    z = 0.0
    for row in cabgen.stack_levels(stack_id):
        h = max(cabgen.KINDS[it[0]]['h'] for it in row)
        items = []
        ov = cabgen.STACK_SCHEMES.get(stack_id, {})
        for it in row:
            k, x = it[0], it[1]
            sc = it[2] if len(it) > 2 else ov.get(k)
            K = cabgen.KINDS[k]
            items.append(dict(kind=k, x=x, w=K['w'], h=K['h'], d=K['d'], scheme=sc))
        out.append(dict(z=z, h=h, items=items))
        z += h
    return out, z


DEFAULT_SCHEMES = {
    'sub18': 'rasta', 'scoop': 'yard_k', 'kick15': 'gold', 'mid15': 'yard_m',
    'mid12': 'yard_m', 'mid_narrow': 'rasta', 'top12': 'blacktop', 'horncab': 'black',
    'tweeter': 'black', 'tweeter_r': 'top_g', 'bullet_cab': 'top_k',
    'hornbanner': 'top_rh', 'line': 'black', 'tweeter_c': 'comic_g',
    'hornrow': 'comic_g', 'hornpair': 'top_r',
    'pro_top': 'gl_black', 'pro_mid': 'gl_black', 'air_top': 'gl_violet',
    'air_bass': 'gl_violet', 'hyperfold': 'gl_black', 'sub21': 'gl_orange',
    'line_pro': 'gl_orange', 'hornbig': 'horn_r', 'mid_duo': 'comic_v', 'sub2x2': 'comic_sub',
}


def build_stack_solids(stack_id, schemes=None, include_static_drivers=True):
    """Assemble a stack → (parts, height, slots)."""
    levels, height = stack_layout(stack_id)
    parts = []
    slots = []
    ci = 0
    for lvl in levels:
        for it in lvl['items']:
            kind = it['kind']
            x0 = it['x']
            z_base = lvl['z']
            scheme_id = (schemes[ci % len(schemes)] if schemes else None) or it.get('scheme') or DEFAULT_SCHEMES.get(kind, 'black')
            if scheme_id not in cabgen.SCHEMES:
                scheme_id = 'black'
            scheme = cabgen.SCHEMES[scheme_id]
            b = cabgen.build_cabinet(kind, scheme_id)
            body = b['body']
            for j in range(len(body.v)):
                x, y, z = body.v[j]
                body.v[j] = (x + x0, y, z + z_base)
            parts.append(body)
            g = b['glow']
            if g.v:
                for j in range(len(g.v)):
                    x, y, z = g.v[j]
                    g.v[j] = (x + x0, y, z + z_base)
                parts.append((g, True))
            ctx = cabgen.driver_ctx(scheme)
            for (dt, dx, dz) in b['drivers']:
                vkey = cabgen.driver_variant_for(dt, scheme)
                slots.append(dict(driver=dt, variant=vkey, kind=kind, x=dx + x0, z=dz,
                                  y=z_base + dz, cabinet=ci, scheme=scheme_id))
                if include_static_drivers:
                    d = cabgen.build_driver(dt, vkey, ctx)
                    for pname in ('frame', 'cone', 'cap'):
                        part = d.get(pname)
                        if part is None or not part.v:
                            continue
                        parts.append(driver_to_front(part, dx + x0, dz, z_base))
            ci += 1
    return parts, height, slots
