"""Pure-python procedural geometry helpers for the WinePonIt speaker cabinets.

No bpy / bmesh imports here on purpose: the geometry can be unit-tested and
previewed without Blender.  `to_bmesh()` / `to_object()` bridge to Blender.

Conventions (Blender coordinates, Z up):
    X = left / right (centred)
    Y = depth: front face at y = 0, cabinet body extends to +Y (behind)
    Z = up: 0 at the cabinet bottom

glTF export with export_yup=True maps (x, y, z)_blender -> (x, z, -y)_gltf, so
the front face ends up at +Z in three.js (towards the viewer) - exactly what
`to_gltf()` returns for the manifests.
"""
import math
import re

# ---------------------------------------------------------------------------
# Colour helpers
# ---------------------------------------------------------------------------

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexcol(h, a=1.0):
    """'#rrggbb' (sRGB) -> linear RGBA tuple (what glTF COLOR_0 expects)."""
    h = h.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), a)


def tint(col, k):
    """Multiply an RGBA tuple's rgb by k (keeps alpha)."""
    return (min(1.0, col[0] * k), min(1.0, col[1] * k), min(1.0, col[2] * k), col[3])


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(4))


# ---------------------------------------------------------------------------
# Solid: a bag of vertices + coloured faces
# ---------------------------------------------------------------------------

class Solid:
    """A mergeable soup of vertices and coloured (possibly smooth) faces."""

    def __init__(self):
        self.v = []  # [(x, y, z)]
        self.f = []  # [(indices, color, smooth)]

    # -- merge ------------------------------------------------------------
    def merge(self, other, offset=(0.0, 0.0, 0.0), rot=None, scale=None):
        """Append `other` transformed: scale -> rot (3x3) -> translate."""
        i0 = len(self.v)
        sx, sy, sz = scale if scale else (1.0, 1.0, 1.0)
        for (x, y, z) in other.v:
            x, y, z = x * sx, y * sy, z * sz
            if rot is not None:
                x, y, z = rot(x, y, z)
            self.v.append((x + offset[0], y + offset[1], z + offset[2]))
        for (idx, col, smooth) in other.f:
            self.f.append((tuple(i + i0 for i in idx), col, smooth))
        return self

    def transformed(self, offset=(0.0, 0.0, 0.0), rot=None, scale=None):
        """Return a transformed copy: scale -> rot (3x3 callable) -> translate."""
        out = Solid()
        sx, sy, sz = scale if scale else (1.0, 1.0, 1.0)
        for (x, y, z) in self.v:
            x, y, z = x * sx, y * sy, z * sz
            if rot is not None:
                x, y, z = rot(x, y, z)
            out.v.append((x + offset[0], y + offset[1], z + offset[2]))
        out.f = list(self.f)
        return out

    # -- orientation fix ----------------------------------------------------
    def signed_volume(self):
        vol = 0.0
        for (idx, _c, _s) in self.f:
            if len(idx) < 3:
                continue
            p0 = self.v[idx[0]]
            for k in range(1, len(idx) - 1):
                p1 = self.v[idx[k]]
                p2 = self.v[idx[k + 1]]
                # p0 . (p1 x p2)
                vol += (
                    p0[0] * (p1[1] * p2[2] - p1[2] * p2[1])
                    + p0[1] * (p1[2] * p2[0] - p1[0] * p2[2])
                    + p0[2] * (p1[0] * p2[1] - p1[1] * p2[0])
                )
        return vol / 6.0

    def flip(self):
        self.f = [(tuple(reversed(idx)), c, s) for (idx, c, s) in self.f]

    def orient_closed(self):
        """Flip the whole solid if its signed volume is negative (closed solids only)."""
        if self.signed_volume() < 0:
            self.flip()
        return self

    # -- stats --------------------------------------------------------------
    def tri_count(self):
        return sum(max(0, len(idx) - 2) for (idx, _c, _s) in self.f)

    def bounds(self):
        xs = [p[0] for p in self.v]
        ys = [p[1] for p in self.v]
        zs = [p[2] for p in self.v]
        return (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))


# ---------------------------------------------------------------------------
# Small vector / rotation helpers
# ---------------------------------------------------------------------------

def mat_rot_x(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return lambda x, y, z: (x, y * c - z * s, y * s + z * c)


def mat_rot_y(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return lambda x, y, z: (x * c + z * s, y, -x * s + z * c)


def mat_rot_z(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return lambda x, y, z: (x * c - y * s, x * s + y * c, z)


def rot_xyz(rx=0.0, ry=0.0, rz=0.0):
    """Combined rotation: apply rz, then ry, then rx (degrees)."""
    mx, my, mz = mat_rot_x(rx), mat_rot_y(ry), mat_rot_z(rz)

    def f(x, y, z):
        x, y, z = mz(x, y, z)
        x, y, z = my(x, y, z)
        return mx(x, y, z)

    return f


# ---------------------------------------------------------------------------
# Primitives (all return Solid, in the coordinate frame they are documented for)
# ---------------------------------------------------------------------------

def box(x0, x1, y0, y1, z0, z1, color, smooth=False):
    """Axis-aligned box from bounds. Closed, outward facing."""
    s = Solid()
    s.v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),  # bottom 0..3
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),  # top    4..7
    ]
    quads = [
        (0, 3, 2, 1),  # bottom -z
        (4, 5, 6, 7),  # top    +z
        (0, 1, 5, 4),  # front  -y
        (2, 3, 7, 6),  # back   +y
        (1, 2, 6, 5),  # right  +x
        (3, 0, 4, 7),  # left   -x
    ]
    s.f = [(q, color, smooth) for q in quads]
    return s.orient_closed()


def box_c(cx, cy, cz, sx, sy, sz, color, smooth=False):
    """Box by centre + size."""
    return box(cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2,
               cz - sz / 2, cz + sz / 2, color, smooth)


def wedge(x0, x1, y0, y1f, y1b, z0, z1, color, smooth=False):
    """A box whose top back edge is pulled in (y1b at the top, y1f at the bottom).

    Used for angled scoop / monitor shapes.
    """
    s = Solid()
    s.v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1f, z0), (x0, y1f, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1b, z1), (x0, y1b, z1),
    ]
    quads = [
        (0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7),
    ]
    s.f = [(q, color, smooth) for q in quads]
    return s.orient_closed()


def revolve(profile, segs, color, smooth=True, arc=360.0, start=0.0):
    """Revolve a CLOSED profile around the Z axis.

    profile: [(r, z), ...] polygon in the r-z half plane (r >= 0).  A point with
    r == 0 collapses onto the axis.  The result is a closed solid when the
    profile touches the axis or is itself closed; call orient_closed() after.
    """
    s = Solid()
    full = abs(arc - 360.0) < 1e-6
    n = segs if full else segs + 1
    angles = [math.radians(start + arc * i / segs) for i in range(n)]

    # Build rings
    rings = []  # [ [ring vertex indices] or [single index] ]
    for (r, z) in profile:
        if r < 1e-9:
            idx = len(s.v)
            s.v.append((0.0, 0.0, z))
            rings.append([idx])
        else:
            ids = []
            for a in angles:
                ids.append(len(s.v))
                s.v.append((r * math.cos(a), r * math.sin(a), z))
            rings.append(ids)

    m = len(profile)
    for k in range(m):
        ra = rings[k]
        rb = rings[(k + 1) % m]
        for i in range(segs):
            j = (i + 1) % n if full else i + 1
            if len(ra) == 1 and len(rb) == 1:
                continue
            if len(ra) == 1:
                tri = (ra[0], rb[i], rb[j])
                s.f.append((tri, color, smooth))
            elif len(rb) == 1:
                tri = (ra[i], rb[0], ra[j])
                s.f.append((tri, color, smooth))
            else:
                s.f.append(((ra[i], rb[i], rb[j], ra[j]), color, smooth))
    s.orient_closed()
    return s


# Note on revolve winding: the loop above emits (ra[i], rb[i], rb[j], ra[j]).
# orient_closed() fixes the global orientation for closed profiles, so the
# per-quad winding just needs to be consistent around the loop, which it is.

def cylinder_z(r, z0, z1, segs, color, smooth=True, r_top=None):
    """Closed solid cylinder (or frustum) around the Z axis."""
    rt = r if r_top is None else r_top
    return revolve([(0.0, z0), (r, z0), (rt, z1), (0.0, z1)], segs, color, smooth)


def annulus_z(r0, r1, z0, z1, segs, color, smooth=True):
    """Flat ring (washer) solid around Z."""
    return revolve([(r0, z0), (r1, z0), (r1, z1), (r0, z1)], segs, color, smooth)


def torus_z(r_major, r_minor, segs_major, segs_minor, color, smooth=True):
    """Torus lying in the XY plane (axis Z), built by revolving a circle profile."""
    prof = []
    for i in range(segs_minor):
        a = 2 * math.pi * i / segs_minor
        prof.append((r_major + r_minor * math.cos(a), r_minor * math.sin(a)))
    return revolve(prof, segs_major, color, smooth)


def sphere_cap_z(r, z_base, h, segs, rings, color, smooth=True, inward=False):
    """Spherical-ish cap (dome) from radius r at z_base up to height h.

    Profile is an ellipse quadrant: r*cos(t), z_base + h*sin(t), t in [0, pi/2],
    closed with a flat disc at z_base.
    """
    prof = [(0.0, z_base)]
    for i in range(rings + 1):
        t = (math.pi / 2) * i / rings
        prof.append((r * math.cos(t), z_base + h * math.sin(t)))
    # profile is [axis-base, r@base, ..., 0@top] -> close it
    prof[-1] = (0.0, z_base + h)
    s = revolve(prof, segs, color, smooth)
    if inward:
        s.flip()
    return s


def ring_quads(outer, inner, z_outer, z_inner, color, smooth=False, flip=False):
    """4 trapezoid quads connecting an outer rect to an inner rect (in XY).

    outer / inner: (x0, x1, y0, y1) half-extent rectangles. z may differ.
    Used for horn mouths, frames and recessed baffles.  The strip faces +Z-ish.
    """
    s = Solid()
    ox0, ox1, oy0, oy1 = outer
    ix0, ix1, iy0, iy1 = inner
    zo, zi = z_outer, z_inner

    def quad(a, b):
        i = len(s.v)
        s.v.extend(a)
        s.v.extend(b)
        s.f.append(((i, i + 4, i + 5, i + 1), color, smooth))

    # bottom edge: outer y0 from x0..x1, inner y0 from x0..x1
    quad([(ox0, oy0, zo), (ox1, oy0, zo)], [(ix0, iy0, zi), (ix1, iy0, zi)])
    # top edge: outer y1
    quad([(ox1, oy1, zo), (ox0, oy1, zo)], [(ix1, iy1, zi), (ix0, iy1, zi)])
    # left edge: x0
    quad([(ox0, oy1, zo), (ox0, oy0, zo)], [(ix0, iy1, zi), (ix0, iy0, zi)])
    # right edge: x1
    quad([(ox1, oy0, zo), (ox1, oy1, zo)], [(ix1, iy0, zi), (ix1, iy1, zi)])

    if flip:
        s.flip()
    return s


def quad(p0, p1, p2, p3, color, smooth=False, face_nz=None):
    """A single quad. If face_nz is given, the winding is flipped so the normal
    points along (0,0,face_nz)."""
    s = Solid()
    s.v = [p0, p1, p2, p3]
    s.f = [((0, 1, 2, 3), color, smooth)]
    if face_nz is not None:
        n = face_normal(p0, p1, p2)
        if n[2] * face_nz < 0:
            s.flip()
    return s


def tri(p0, p1, p2, color, smooth=False, face_nz=None):
    s = Solid()
    s.v = [p0, p1, p2]
    s.f = [((0, 1, 2), color, smooth)]
    if face_nz is not None:
        n = face_normal(p0, p1, p2)
        if n[2] * face_nz < 0:
            s.flip()
    return s


def face_normal(p0, p1, p2):
    ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
    vx, vy, vz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
    return (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)


# ---------------------------------------------------------------------------
# Phase-2 helpers: horn frustums, polygon extrusion, tubes (cables), screws
# ---------------------------------------------------------------------------

def frustum_quads(outer, inner, z_outer, z_inner, color, smooth=False, flip=False):
    """4 trapezoid walls of a rectangular horn / scoop mouth funnel.

    outer/inner: (x0, x1, y0, y1).  outer sits at z_outer (the mouth), inner at
    z_inner (the throat, typically smaller and further back).  The walls face
    INWARD (visible when looking into the mouth from +Z) unless flip=True.
    """
    s = Solid()
    ox0, ox1, oy0, oy1 = outer
    ix0, ix1, iy0, iy1 = inner
    zo, zi = z_outer, z_inner
    # 4 corner points of outer (front) and inner (back)
    O = [(ox0, oy0, zo), (ox1, oy0, zo), (ox1, oy1, zo), (ox0, oy1, zo)]
    I = [(ix0, iy0, zi), (ix1, iy0, zi), (ix1, iy1, zi), (ix0, iy1, zi)]
    # each wall: bottom (0-1), right (1-2), top (2-3), left (3-0)
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
        i = len(s.v)
        s.v.extend([O[a], O[b], I[b], I[a]])
        # winding chosen so the normal points into the cavity
        s.f.append(((i, i + 1, i + 2, i + 3), color, smooth))
    if not flip:
        s.flip()
    return s


def triangulate_poly(poly):
    """Ear-clipping triangulation of a simple 2D polygon (list of (x, y)).

    Returns a list of index triples.  Handles concave polygons (CCW or CW).
    """
    n = len(poly)
    if n < 3:
        return []
    idx = list(range(n))
    # signed area -> orientation
    area = 0.0
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    ccw = area > 0

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    def in_tri(p, a, b, c):
        d1 = cross(a, b, p)
        d2 = cross(b, c, p)
        d3 = cross(c, a, p)
        neg = d1 < 0 or d2 < 0 or d3 < 0
        pos = d1 > 0 or d2 > 0 or d3 > 0
        return not (neg and pos)

    tris = []
    guard = 0
    while len(idx) > 3 and guard < 10000:
        guard += 1
        m = len(idx)
        found = False
        for i in range(m):
            a = idx[(i - 1) % m]
            b = idx[i]
            c = idx[(i + 1) % m]
            pa, pb, pc = poly[a], poly[b], poly[c]
            cr = cross(pa, pb, pc)
            if (cr <= 0) if ccw else (cr >= 0):
                continue  # reflex or degenerate
            ok = True
            for j in idx:
                if j in (a, b, c):
                    continue
                if in_tri(poly[j], pa, pb, pc):
                    ok = False
                    break
            if ok:
                tris.append((a, b, c) if ccw else (a, c, b))
                idx.pop(i)
                found = True
                break
        if not found:
            # fallback: fan
            for k in range(1, len(idx) - 1):
                tris.append((idx[0], idx[k], idx[k + 1]))
            idx = []
            break
    if len(idx) == 3:
        tris.append((idx[0], idx[1], idx[2]) if ccw else (idx[0], idx[2], idx[1]))
    return tris


def poly_prism(poly_xz, y0, y1, color, smooth=False):
    """Extrude a 2D polygon in the X-Z plane between y0 and y1 (a slab).

    poly_xz: [(x, z), ...] simple polygon.  Front face at y0 (normal -Y), back
    face at y1 (+Y).  Closed solid.
    """
    s = Solid()
    n = len(poly_xz)
    tris = triangulate_poly(poly_xz)
    # front (-y) and back (+y) vertices
    for (x, z) in poly_xz:
        s.v.append((x, y0, z))
    for (x, z) in poly_xz:
        s.v.append((x, y1, z))
    for (a, b, c) in tris:
        s.f.append(((a, b, c), color, smooth))            # front
        s.f.append(((n + c, n + b, n + a), color, smooth))  # back
        s.f.append(((a, c, c + n, a + n), color, smooth))
        s.f.append(((b, a, a + n, b + n), color, smooth))
        s.f.append(((c, b, b + n, c + n), color, smooth))
    # orient: compute volume; if negative flip
    try:
        if s.signed_volume() < 0:
            s.flip()
    except Exception:
        pass
    return s


def tube(points, radius, color, sides=6, smooth=True, cap=True):
    """Sweep a polygonal tube along a 3D polyline (cables / braces).

    Uses parallel-transport frames so the tube does not twist wildly.
    """
    import math as _m
    pts = [tuple(p) for p in points]
    n = len(pts)
    s = Solid()
    if n < 2:
        return s

    def sub(a, b):
        return (a[0] - b[0], a[1] - b[1], a[2] - b[2])

    def norm(v):
        l = _m.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) or 1.0
        return (v[0] / l, v[1] / l, v[2] / l)

    def crs(a, b):
        return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])

    def dot(a, b):
        return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

    tangents = []
    for i in range(n):
        if i == 0:
            t = sub(pts[1], pts[0])
        elif i == n - 1:
            t = sub(pts[-1], pts[-2])
        else:
            t = sub(pts[i + 1], pts[i - 1])
        tangents.append(norm(t))

    # initial normal
    t0 = tangents[0]
    ref = (0.0, 0.0, 1.0) if abs(t0[2]) < 0.9 else (1.0, 0.0, 0.0)
    u = norm(crs(t0, ref))
    v = norm(crs(t0, u))
    rings = []
    for i in range(n):
        t = tangents[i]
        if i > 0:
            # parallel transport: remove component along new tangent
            u = norm(sub(u, tuple(t[k] * dot(u, t) for k in range(3))))
            v = norm(crs(t, u))
        ring = []
        for k in range(sides):
            a = 2 * _m.pi * k / sides
            ca, sa = _m.cos(a) * radius, _m.sin(a) * radius
            ring.append(len(s.v))
            s.v.append((
                pts[i][0] + u[0] * ca + v[0] * sa,
                pts[i][1] + u[1] * ca + v[1] * sa,
                pts[i][2] + u[2] * ca + v[2] * sa,
            ))
        rings.append(ring)
    for i in range(n - 1):
        ra, rb = rings[i], rings[i + 1]
        for k in range(sides):
            j = (k + 1) % sides
            s.f.append(((ra[k], ra[j], rb[j], rb[k]), color, smooth))
    if cap:
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            for k in range(1, sides - 1):
                tri_i = (ring[0], ring[k], ring[k + 1]) if not flip else (ring[0], ring[k + 1], ring[k])
                s.f.append((tri_i, color, False))
    return s


def screw_z(x, y, z_face, r, depth, color, dark, axis='-y', segs=6):
    """Small hex bolt sticking out of a face (default: out of the front, -y).

    (x, y): position in the face plane (x across, y = height z for front faces),
    z_face: the face coordinate along the axis (0.0 = baffle front for -y).
    """
    head = Solid()
    head.merge(cylinder_z(r, 0.0, depth, segs, color, False))
    head.merge(cylinder_z(r * 0.45, depth - 0.002, depth + 0.002, segs, dark, False))
    if axis == '-y':
        return head.transformed((x, z_face, y), rot=mat_rot_x(90))
    if axis == '+z':
        return head.transformed((x, y, z_face))
    if axis == '-z':
        return head.transformed((x, y, z_face), rot=mat_rot_x(180))
    return head


# ---------------------------------------------------------------------------
# Blender bridge (only imported when running inside Blender)
# ---------------------------------------------------------------------------

def to_bmesh(solid, name="mesh"):
    import bmesh
    import bpy

    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new("Col")
    vs = [bm.verts.new(p) for p in solid.v]
    bm.verts.ensure_lookup_table()
    for (idx, color, smooth) in solid.f:
        if len(set(idx)) < 3:
            continue
        try:
            f = bm.faces.new([vs[i] for i in idx])
        except ValueError:
            continue
        f.smooth = bool(smooth)
        for loop in f.loops:
            loop[col_layer] = color
    return bm


def to_object(solid, name, material=None, collection=None):
    """Create a Blender mesh object from a Solid (with vertex colours)."""
    import bpy

    bm = to_bmesh(solid, name)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.update()
    ob = bpy.data.objects.new(name, me)
    if material is not None:
        me.materials.append(material)
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


# ---------------------------------------------------------------------------
# glTF coordinate helper
# ---------------------------------------------------------------------------

def to_gltf(p):
    """Blender (x, y, z) -> glTF / three.js (x, z, -y)."""
    return (round(p[0], 4), round(p[2], 4), round(-p[1], 4))


_ID_RE = re.compile(r'[^a-z0-9_]+')


def slug(s):
    return _ID_RE.sub('_', s.lower()).strip('_')
