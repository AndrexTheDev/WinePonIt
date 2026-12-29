"""Assemble cabinets + drivers into complete stacks (pure python, no Blender)."""
import cabgen
from glib import Solid

# Driver local +Z -> world -Y (out of the front), local +Y -> world +Z (up).
_DRIVER_T = lambda x, y, z: (x, -z, y)


def driver_to_front(solid, dx, dz, z_base, face_y=-0.03):
    """Transform a driver Solid (built facing +Z) so it sits on a cabinet front."""
    out = Solid()
    for (x, y, z) in solid.v:
        nx, ny, nz = _DRIVER_T(x, y, z)
        out.v.append((nx + dx, ny + face_y, nz + z_base + dz))
    out.f = list(solid.f)
    return out


def stack_layout(stack_id):
    """Return list of (kind_id, z_bottom, dims) for a stack preset."""
    out = []
    z = 0.0
    for kind in cabgen.STACKS[stack_id]:
        dims = cabgen.KINDS[kind]
        out.append((kind, z, (dims['w'], dims['h'], dims['d'])))
        z += dims['h']
    return out, z


def build_stack_solids(stack_id, schemes=None, include_static_drivers=True):
    """Assemble a stack.

    Returns (parts, height, driver_slots):
      parts        : list of Solid / (Solid, emissive)
      height       : total stack height
      driver_slots : [{driver, kind, x, y, z, cabinet, scheme}]  (glTF coords, cabinet-local)
    """
    layout, height = stack_layout(stack_id)
    parts = []
    slots = []
    for i, (kind, z_base, dims) in enumerate(layout):
        scheme = None
        if schemes:
            scheme = schemes[i % len(schemes)]
        if scheme is None:
            scheme = {'sub18': 'rasta', 'scoop': 'rasta', 'kick15': 'gold'}.get(kind, 'black')
        b = cabgen.build_cabinet(kind, scheme)
        body = b['body']
        for j in range(len(body.v)):
            x, y, z = body.v[j]
            body.v[j] = (x, y, z + z_base)
        parts.append(body)

        g = b['glow']
        if g.v:
            for j in range(len(g.v)):
                x, y, z = g.v[j]
                g.v[j] = (x, y, z + z_base)
            parts.append((g, True))

        for (dt, dx, dz) in b['drivers']:
            slots.append(dict(driver=dt, kind=kind, x=dx, z=dz, z_base=z_base, cabinet=i, scheme=scheme))
            if include_static_drivers:
                d = cabgen.build_driver(dt)
                for pname, part in d.items():
                    if not part.v:
                        continue
                    placed = driver_to_front(part, dx, dz, z_base)
                    parts.append((placed, True) if pname == 'ring' else placed)
    return parts, height, slots
