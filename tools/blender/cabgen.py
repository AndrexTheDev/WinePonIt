"""Parametric sound-system cabinet generator for WinePonIt.

Encodes the design grammar extracted from the three reference illustrations
(see tools/RESEARCH.md):

  * color-blocked/rasta baffles (red / yellow / green bands, diagonal bands)
  * round woofers with visible ribbed cone + gold or white dust cap + bezel
  * square/rectangular horn mouths and compression tweeters
  * bass-reflex ports (round or slotted), recessed handles, input plates
  * steel corner protectors, black seam lines, optional slatted grilles

Every cabinet is built from *modules* so the same code makes all variants:

    sub18, kick15, mid12, top12, line, horncab, tweeter, scoop

Driver geometry is NOT baked into the cabinet mesh: each cabinet records
`driver slots` (type + position) and the drivers are exported once per type
(drivers/*.glb) so three.js can instance and animate them.

Coordinate system (Blender): X left/right (centred), front face at y = 0,
body extends to +Y (depth), Z up from 0 at the cabinet bottom.
"""
import math
from glib import (
    Solid, box, box_c, wedge, revolve, cylinder_z, annulus_z, torus_z,
    sphere_cap_z, ring_quads, quad, tri, revolve as rev, hexcol, tint, mix,
    mat_rot_x, rot_xyz, slug, to_gltf,
)

# ---------------------------------------------------------------------------
# Palette — sampled / inspired by the references (see tools/RESEARCH.md)
# ---------------------------------------------------------------------------

C = {
    'black':       hexcol('#14161a'),
    'panel':       hexcol('#1c1f25'),
    'panel_dark':  hexcol('#0b0c0f'),
    'outline':     hexcol('#050607'),
    'red':         hexcol('#b41f1f'),
    'red_dk':      hexcol('#7a1414'),
    'yellow':      hexcol('#e6b11d'),
    'yellow_dk':   hexcol('#a97e12'),
    'green':       hexcol('#1e7a37'),
    'green_dk':    hexcol('#145226'),
    'cream':       hexcol('#e7ddc4'),
    'wood':        hexcol('#6f4d2c'),
    'wood_dk':     hexcol('#49311c'),
    'metal':       hexcol('#9aa1aa'),
    'metal_dk':    hexcol('#59606a'),
    'metal_lt':    hexcol('#c3c9d1'),
    'cone':        hexcol('#0b0c0f'),
    'cone_rib':    hexcol('#181a1f'),
    'cap_gold':    hexcol('#eab224'),
    'cap_white':   hexcol('#efece0'),
    'cap_silver':  hexcol('#c6cbd2'),
    'grille':      hexcol('#2b2f36'),
    'port':        hexcol('#050506'),
    'neon_cyan':   hexcol('#25dcff'),
    'neon_pink':   hexcol('#ff2d75'),
    'neon_amber':  hexcol('#ffb020'),
    'neon_lime':   hexcol('#b6ff2d'),
    'deep_blue':   hexcol('#0e1622'),
}

# ---------------------------------------------------------------------------
# Colour schemes (cabinet "skins")
# ---------------------------------------------------------------------------

SCHEMES = {
    # body colour, front pattern, trim, accent (trim strips), glow (LED colour or None)
    'rasta':   dict(body='red',    pattern=('v', ['yellow', 'green', 'red']),     trim='metal', accent='yellow', glow=None, cap='cap_gold'),
    'rasta_g': dict(body='green',  pattern=('v', ['yellow', 'red', 'green']),     trim='metal', accent='yellow', glow=None, cap='cap_gold'),
    'rasta_y': dict(body='yellow', pattern=('v', ['red', 'green', 'yellow']),     trim='metal', accent='green',  glow=None, cap='cap_gold'),
    'gold':    dict(body='black',  pattern=('h', ['yellow', 'black']),            trim='metal', accent='yellow', glow=None, cap='cap_gold'),
    'black':   dict(body='black',  pattern=('n', ['panel']),                      trim='metal_dk', accent='metal', glow='neon_cyan', cap='cap_silver'),
    'wood':    dict(body='wood',   pattern=('n', ['panel_dark']),                 trim='metal_dk', accent='metal', glow=None, cap='cap_gold'),
    'cream':   dict(body='cream',  pattern=('h', ['red', 'cream']),               trim='metal', accent='red',    glow=None, cap='cap_white'),
    'ice':     dict(body='deep_blue', pattern=('n', ['panel']),                   trim='metal_dk', accent='neon_cyan', glow='neon_cyan', cap='cap_silver'),
    'vector':  dict(body='black',  pattern=('v', ['yellow', 'black']),            trim='yellow', accent='yellow', glow='neon_pink', cap='cap_gold'),
    'vector_r': dict(body='black', pattern=('v', ['red', 'black']),               trim='red',    accent='red',    glow='neon_pink', cap='cap_gold'),
    'mono':    dict(body='panel',  pattern=('n', ['grille']),                     trim='metal_dk', accent='metal', glow=None, cap='cap_silver'),
}


def col(scheme, role):
    v = scheme.get(role)
    if v is None:
        return None
    if isinstance(v, str):
        return C[v] if v in C else hexcol(v)
    return v


# ---------------------------------------------------------------------------
# 2D polygon clipping (for diagonal colour bands on the baffle)
# ---------------------------------------------------------------------------

def clip_poly(poly, a, b, c):
    """Keep the part of polygon where a*x + b*z + c >= 0 (x,z tuples)."""
    out = []
    n = len(poly)
    for i in range(n):
        p = poly[i]
        q = poly[(i + 1) % n]
        dp = a * p[0] + b * p[1] + c
        dq = a * q[0] + b * q[1] + c
        if dp >= 0:
            out.append(p)
        if (dp >= 0) != (dq >= 0):
            t = dp / (dp - dq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def poly_to_solid(poly, y, color, facing=-1):
    """Extrude a 2D polygon (x,z) into a thin quad at depth y, facing -Y (front)."""
    s = Solid()
    for (x, z) in poly:
        s.v.append((x, y, z))
    idx = tuple(range(len(poly)))
    s.f.append((idx, color, False))
    # orientation: normal should point to -Y
    if len(poly) >= 3:
        n = _normal(s.v[0], s.v[1], s.v[2])
        if n[1] * facing < 0:
            s.flip()
    return s


def _normal(p0, p1, p2):
    ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
    vx, vy, vz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
    return (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)


# ---------------------------------------------------------------------------
# Shared modules
# ---------------------------------------------------------------------------

def front_pattern(w, h, scheme, mode=None):
    """Return list of (poly2d, color) covering the baffle rectangle.

    poly2d are (x,z) points with x in [-w/2, w/2], z in [0, h].
    """
    x0, x1 = -w / 2, w / 2
    pat_mode, cols = scheme['pattern']
    if mode:
        pat_mode, cols = mode
    rect = [(x0, 0), (x1, 0), (x1, h), (x0, h)]
    out = []

    if pat_mode == 'n':
        out.append((rect, C[cols[0]]))
        return out
    if pat_mode == 'v':  # vertical stripes
        n = len(cols)
        for i, cname in enumerate(cols):
            xa = x0 + (x1 - x0) * i / n
            xb = x0 + (x1 - x0) * (i + 1) / n
            out.append(([(xa, 0), (xb, 0), (xb, h), (xa, h)], C[cname]))
        return out
    if pat_mode == 'h':  # horizontal stripes
        n = len(cols)
        for i, cname in enumerate(cols):
            za = h * i / n
            zb = h * (i + 1) / n
            out.append(([(x0, za), (x1, za), (x1, zb), (x0, zb)], C[cname]))
        return out
    if pat_mode == 'diag':
        # diagonal band across the baffle (colour list: [base, band])
        base, band = cols[0], cols[1]
        t = 0.16 * (x1 - x0)  # band thickness along x
        slope = 1.15
        # line: z - slope*(x - x0) - off = 0
        off = h * 0.12
        # band between (z - slope*(x-x0) - off) in [0, t]
        band_poly = clip_poly(rect, -1, 0, 0)  # copy
        band_poly = clip_poly(rect, -slope, 1, -(off * 1.0 - slope * (-x0)))
        band_poly = clip_poly(band_poly, slope, -1, (off + t * slope) + slope * (-x0) * 0 + 0)
        # simpler & robust: compute band as region between two parallel lines:
        #   L0: z - slope*(x - x0) = off        (lower edge)
        #   L1: z - slope*(x - x0) = off + t    (upper edge)
        # keep L0 side of L0 (>=) and L1 side of L1 (<=)
        band = clip_poly(rect, -slope, 1, off - slope * (-x0) * 0 + slope * x0 - slope * x0)
        # (recompute cleanly below)
        def line_val(x, z):
            return z - slope * (x - x0) - off

        def clip_fn(poly, lo=None, hi=None):
            p = poly
            if lo is not None:  # keep line_val >= lo  ->  z - slope*x - (off + slope*(-x0)) - lo >= 0
                p = clip_poly(p, -slope, 1, -(off - slope * x0) - lo)
            if hi is not None:  # keep line_val <= hi
                p = clip_poly(p, slope, -1, (off - slope * x0) + hi)
            return p

        band = clip_fn(rect, lo=0.0, hi=t)
        below = clip_fn(rect, hi=0.0)
        above = clip_fn(rect, lo=t)
        if below:
            out.append((below, C[base]))
        if band:
            out.append((band, C[band]))
        if above:
            out.append((above, C[base]))
        return out
    # fallback
    out.append((rect, C[cols[0]]))
    return out


def corner_caps(S, w, h, d, color, size=0.075, thick=0.018):
    """8 steel corner protectors: each made of 3 small plates (top/bottom + 2 sides)."""
    hx, hz = w / 2, h
    for sx in (-1, 1):
        for sz, zc, dz in ((0, 0.0, 1), (1, h, -1)):
            # corner cap occupies the outer corner at (sx*hx, 0..depth, zc)
            for (sy, y0, y1) in ((0, 0.0, size), (1, d - size, d)):
                # plate on the face (front at y=0 / back at y=d), wrapping x
                pass
            # plate hugging the side (x = ±hx), from front to size
            S.merge(box_c(sx * hx, size / 2, zc + dz * size / 2, thick, size, size, color))
            # plate on the front/back face (y = 0 or d), wrapping x
            for yc in (thick / 2 - 0.001, d - thick / 2 + 0.001):
                S.merge(box_c(sx * (hx - size / 2), yc, zc + dz * size / 2, size, thick, size, color))


def handle_side(S, x, y, z, side, w=0.20, h=0.11, color=None, dark=None):
    """Recessed side handle: dark cup + bar + two end blocks."""
    color = color or C['metal_dk']
    dark = dark or C['panel_dark']
    # cup (dark inset)
    S.merge(box_c(x + side * 0.004, y, z, 0.012, w, h, dark))
    # frame: 2 vertical end blocks + 2 horizontal rails
    S.merge(box_c(x + side * 0.012, y - w / 2, z, 0.02, 0.022, h + 0.02, color))
    S.merge(box_c(x + side * 0.012, y + w / 2, z, 0.02, 0.022, h + 0.02, color))
    S.merge(box_c(x + side * 0.010, y, z + h / 2 - 0.008, 0.016, w, 0.016, color))
    S.merge(box_c(x + side * 0.010, y, z - h / 2 + 0.008, 0.016, w, 0.016, color))
    # bar
    S.merge(box_c(x + side * 0.022, y, z, 0.018, w * 0.72, 0.022, color))


def handle_top(S, w, d, h, color=None):
    """Recessed carry handle on the top face near the back edge."""
    color = color or C['metal_dk']
    dark = C['panel_dark']
    y = d * 0.62
    S.merge(box_c(0, y, h + 0.002, w * 0.34, 0.055, 0.012, dark))
    S.merge(box_c(0, y, h + 0.016, w * 0.34, 0.016, 0.018, color))
    for sx in (-1, 1):
        S.merge(box_c(sx * w * 0.17, y, h + 0.008, 0.018, 0.07, 0.02, color))


def input_plate(S, x, z, color_metal=None, color_dark=None):
    """Small recessed connector plate with two jack sockets."""
    color_metal = color_metal or C['metal']
    color_dark = color_dark or C['panel_dark']
    S.merge(box_c(x, -0.006, z, 0.15, 0.014, 0.10, color_dark))
    S.merge(box_c(x, -0.013, z, 0.13, 0.006, 0.08, color_metal))
    for dx, dz, ringc in ((-0.04, 0.012, C['red']), (0.0, 0.012, C['yellow']),
                          (0.04, 0.012, C['green'])):
        S.merge(cylinder_z(0.014, 0, 0.012, 8, ringc, True),
                offset=(x + dx, -0.016, z + dz), rot=mat_rot_x(90))
        S.merge(cylinder_z(0.007, 0.004, 0.016, 8, color_dark, True),
                offset=(x + dx, -0.018, z + dz), rot=mat_rot_x(90))


def port_round(S, x, z, r=0.075, depth=0.12, face_y=0.0):
    """Round bass-reflex port: flange ring + dark tube going inwards."""
    # mat_rot_x(90): (x, y, z) -> (x, -z, y): local +z (the annulus axis) maps to
    # world -y = out of the front baffle.
    S.merge(annulus_z(r * 0.82, r * 1.12, 0, 0.014, 16, C['metal_dk'], True),
            offset=(x, face_y - 0.004, z), rot=mat_rot_x(90))
    S.merge(cylinder_z(r * 0.82, -depth, 0.004, 16, C['port'], True),
            offset=(x, face_y, z), rot=mat_rot_x(90))


def port_slot(S, x0, x1, z0, z1, depth=0.14, face_y=0.0, color=None):
    """Slot bass-reflex port: recessed rectangular mouth with dark tunnel."""
    color = color or C['panel_dark']
    outer = (x0, x1, z0, z1)
    ix0, ix1, iz0, iz1 = x0 + 0.02, x1 - 0.02, z0 + 0.02, z1 - 0.02
    # front frame lip (4 thin plates)
    S.merge(box_c((x0 + x1) / 2, face_y - 0.006, z1 + 0.01, x1 - x0 + 0.04, 0.02, 0.02, C['metal_dk']))
    S.merge(box_c((x0 + x1) / 2, face_y - 0.006, z0 - 0.01, x1 - x0 + 0.04, 0.02, 0.02, C['metal_dk']))
    S.merge(box_c(x0 - 0.01, face_y - 0.006, (z0 + z1) / 2, 0.02, 0.02, z1 - z0 + 0.04, C['metal_dk']))
    S.merge(box_c(x1 + 0.01, face_y - 0.006, (z0 + z1) / 2, 0.02, 0.02, z1 - z0 + 0.04, C['metal_dk']))
    # tunnel walls (4 quads going back) + back wall
    S.merge(quad((x0, face_y, z0), (x1, face_y, z0), (x1, face_y + depth, z0), (x0, face_y + depth, z0),
                 color, face_nz=1))
    S.merge(quad((x0, face_y, z1), (x1, face_y, z1), (x1, face_y + depth, z1), (x0, face_y + depth, z1),
                 color, face_nz=-1))
    S.merge(quad((x0, face_y, z0), (x0, face_y, z1), (x0, face_y + depth, z1), (x0, face_y + depth, z0),
                 C['port']))
    S.merge(quad((x1, face_y, z0), (x1, face_y, z1), (x1, face_y + depth, z1), (x1, face_y + depth, z0),
                 C['port']))
    S.merge(quad((x0, face_y + depth, z0), (x1, face_y + depth, z0), (x1, face_y + depth, z1),
                 (x0, face_y + depth, z1), C['port'], face_nz=-1))
    _ = (outer, ix0, ix1, iz0, iz1)


def grille_slats(S, x0, x1, z0, z1, color=None, dark=None, n=5, y=-0.012):
    """Slatted speaker grille panel with visible gaps."""
    color = color or C['grille']
    dark = dark or C['panel_dark']
    S.merge(box_c((x0 + x1) / 2, y + 0.004, (z0 + z1) / 2, x1 - x0, 0.006, z1 - z0, dark))
    gap = (z1 - z0) / (2 * n + 1)
    for i in range(n):
        zc = z0 + gap * (2 * i + 1)
        S.merge(box_c((x0 + x1) / 2, y - 0.004, zc, x1 - x0, 0.012, gap * 0.86, color))


def seam_lines(S, w, h, d, color=None, t=0.012):
    """Thin black outline lines along the front baffle edges (the reference's bold outlines)."""
    color = color or C['outline']
    S.merge(box_c(0, -0.004, h - t / 2, w, 0.008, t, color))
    S.merge(box_c(0, -0.004, t / 2, w, 0.008, t, color))
    S.merge(box_c(-w / 2 + t / 2, -0.004, h / 2, t, 0.008, h, color))
    S.merge(box_c(w / 2 - t / 2, -0.004, h / 2, t, 0.008, h, color))


def glow_strip(S, x0, x1, z, h=0.022, y=-0.014):
    """An emissive LED strip across the front."""
    S.merge(box_c((x0 + x1) / 2, y, z, x1 - x0, 0.012, h, C['neon_white']))


C['neon_white'] = hexcol('#ffffff')


def badge(S, x, z, w=0.12, h=0.045, color=None, textcolor=None):
    """Small brand badge plate."""
    color = color or C['metal']
    textcolor = textcolor or C['panel_dark']
    S.merge(box_c(x, -0.012, z, w, 0.01, h, color))
    S.merge(box_c(x, -0.018, z, w * 0.62, 0.006, h * 0.4, textcolor))


# ---------------------------------------------------------------------------
# Cabinet blueprints
# ---------------------------------------------------------------------------
# features: dict of flags; drivers: list of (type, x, z, extra)
#   driver types are resolved in DRIVERS below (radius etc.)

KINDS = {
    # id: dimensions, baffle style, driver slots, features
    'sub18': dict(
        w=1.16, h=0.96, d=0.86, category='sub',
        drivers=[('driver18', 0.0, 0.63)],
        ports=[('slot', -0.44, -0.04, 0.04, 0.30), ('slot', 0.04, 0.44, 0.04, 0.30),
               ],
        corners=True, top_handle=True, side_handles=True, plate=False, seam=True,
        badge=True,
    ),
    'kick15': dict(
        w=0.98, h=0.76, d=0.68, category='sub',
        drivers=[('driver15', 0.0, 0.45)],
        ports=[('round', -0.26, 0.12, 0.065), ('round', 0.26, 0.12, 0.065)],
        corners=True, top_handle=True, side_handles=True, plate=True, seam=True,
    ),
    'mid12': dict(
        w=0.84, h=0.64, d=0.56, category='mid',
        drivers=[('driver12', 0.0, 0.36)],
        ports=[],
        corners=True, top_handle=False, side_handles=True, plate=False, seam=True,
        grille=dict(x0=-0.40, x1=0.40, z0=0.06, z1=0.62, n=6),
    ),
    'top12': dict(
        w=0.78, h=0.62, d=0.55, category='top',
        drivers=[('horn_sq', 0.0, 0.16), ('driver10', 0.0, 0.42)],
        ports=[],
        corners=True, top_handle=True, side_handles=False, plate=False, seam=True,
    ),
    'line': dict(
        w=0.96, h=0.42, d=0.52, category='line',
        drivers=[('driver10', -0.24, 0.21), ('driver10', 0.24, 0.21)],
        ports=[],
        corners=True, top_handle=False, side_handles=True, plate=False, seam=True,
    ),
    'horncab': dict(
        w=0.88, h=0.46, d=0.62, category='top',
        drivers=[('horn_rect', 0.0, 0.23)],
        ports=[],
        corners=True, top_handle=False, side_handles=True, plate=False, seam=True,
    ),
    'tweeter': dict(
        w=0.74, h=0.20, d=0.28, category='top',
        drivers=[('tweeter', -0.24, 0.10), ('tweeter', -0.08, 0.10),
                 ('tweeter', 0.08, 0.10), ('tweeter', 0.24, 0.10)],
        ports=[],
        corners=False, top_handle=False, side_handles=False, plate=False, seam=True,
    ),
    'scoop': dict(
        w=1.06, h=0.86, d=0.92, category='sub',
        drivers=[('driver18', 0.0, 0.60)],
        ports=[],
        corners=True, top_handle=True, side_handles=True, plate=True, seam=True,
        mouth=dict(x0=-0.42, x1=0.42, z0=0.05, z1=0.26, depth=0.55),
    ),
}


# Driver DB: type -> radius, kind (round/horn/tweeter), shape params
DRIVERS = {
    'driver18': dict(kind='round', r=0.225, cap_r=0.30, depth=0.10, screws=6, segs=20, ring='neon_white', glow=True),
    'driver15': dict(kind='round', r=0.185, cap_r=0.30, depth=0.085, screws=6, segs=18, ring='neon_white', glow=True),
    'driver12': dict(kind='round', r=0.15,  cap_r=0.30, depth=0.07, screws=6, segs=16, ring='neon_white', glow=True),
    'driver10': dict(kind='round', r=0.125, cap_r=0.30, depth=0.06, screws=4, segs=14, ring='metal_lt', glow=False),
    'tweeter':  dict(kind='tweeter', r=0.055, depth=0.05, segs=10, ring='metal_lt', glow=False),
    'horn_sq':  dict(kind='horn',   w=0.46, h=0.17, depth=0.24, throat=0.42, lip=0.016, segs=0, ring='metal_dk', glow=False),
    'horn_rect': dict(kind='horn',  w=0.72, h=0.30, depth=0.34, throat=0.34, lip=0.018, segs=0, ring='metal_dk', glow=False),
    'horn_line': dict(kind='horn',  w=0.70, h=0.26, depth=0.30, throat=0.30, lip=0.016, segs=0, ring='metal_dk', glow=False),
}


# ---------------------------------------------------------------------------
# Driver geometry (exported once per type; local frame: XY plane, +Z out)
# ---------------------------------------------------------------------------

def build_driver(dtype):
    """Returns dict of Solids: frame (static), ring (glow), cone (moves), cap (moves).

    Local frame: driver faces +Z, centred at origin (x=0, y=0 = centre), z=0 at
    the mounting plane.  In the cabinet the driver is rotated so local +Z -> -Y
    (out of the front face).
    """
    spec = DRIVERS[dtype]
    out = dict(frame=Solid(), ring=Solid(), cone=Solid(), cap=Solid())
    kind = spec['kind']
    frame, ring, cone, cap = out['frame'], out['ring'], out['cone'], out['cap']
    ring_col = C[spec.get('ring', 'neon_white')]

    if kind == 'round':
        r = spec['r']
        segs = spec['segs']
        zf = 0.0  # mounting plane
        # --- frame: flat basket ring, mounting screws, dark rubber surround
        frame.merge(annulus_z(r * 0.86, r * 1.14, zf - 0.012, zf + 0.004, segs, C['metal_dk'], True))
        ns = spec['screws']
        for i in range(ns):
            a = 2 * math.pi * (i + 0.5) / ns
            sx, sy = math.cos(a) * r * 1.05, math.sin(a) * r * 1.05
            frame.merge(cylinder_z(0.016, zf, zf + 0.012, 6, C['metal_lt'], False).merge(
                Solid(), offset=(sx, sy, 0)))
        # rubber surround (dark half-round roll)
        frame.merge(torus_z(r * 1.0, r * 0.075, segs, 5, C['cone_rib']).merge(
            Solid(), offset=(0, 0, zf + 0.014)))
        # --- ring (glow): thin LED circle just outside the surround
        ring.merge(annulus_z(r * 1.08, r * 1.155, zf + 0.002, zf + 0.010, segs, ring_col, True))
        # --- cone: closed funnel from surround edge down to the axis (no gaps)
        r_out, r_in0 = r * 0.86, r * 0.30
        z_back = -spec['depth']
        prof = [
            (0.0, z_back + 0.016),
            (r_in0 - 0.004, z_back + 0.014),
            (r_out, zf + 0.006),
            (r_out - 0.010, zf + 0.004),
            (r_in0, z_back + 0.020),
            (0.0, z_back + 0.020),
        ]
        cone.merge(revolve(prof, segs, C['cone'], False))
        # --- dust cap: dome
        cap_r = r * spec['cap_r']
        cap.merge(sphere_cap_z(cap_r, 0.0, cap_r * 0.55, segs, 5, C['cap_gold'], True).merge(
            Solid(), offset=(0, 0, z_back + 0.014)))
        return out

    if kind == 'tweeter':
        r = spec['r']
        segs = spec['segs']
        frame.merge(annulus_z(r * 1.5, r * 2.3, -0.01, 0.006, segs, C['metal_dk'], True))
        frame.merge(torus_z(r * 1.3, r * 0.2, segs, 5, C['cone_rib']).merge(
            Solid(), offset=(0, 0, 0.008)))
        ring.merge(annulus_z(r * 1.9, r * 2.15, 0.004, 0.010, segs, ring_col, True))
        cone.merge(revolve([(0.0, -0.020), (r * 0.38, -0.020), (r * 1.1, 0.004), (r * 1.05, 0.004),
                            (r * 0.42, -0.024), (0.0, -0.024)], segs, C['cone'], False))
        cap.merge(sphere_cap_z(r * 0.62, 0.0, r * 0.5, segs, 3, C['cap_silver'], True).merge(
            Solid(), offset=(0, 0, -0.018)))
        return out

    if kind == 'horn':
        # rectangular horn: mouth frame (glow lip) + horn walls (frame) + throat driver
        w, h, depth, throat, lip = spec['w'], spec['h'], spec['depth'], spec['throat'], spec['lip']
        hw, hh = w / 2, h / 2
        tube = max(0.02, throat * min(w, h) * 0.5)
        # frame: the horn walls from mouth (z=+lip) back to throat (z=-depth)
        ox0, ox1, oy0, oy1 = -hw, hw, -hh, hh
        ix0, ix1, iy0, iy1 = -tube, tube, -tube, tube
        frame.merge(ring_quads((ox0, ox1, oy0, oy1), (ix0, ix1, iy0, iy1), lip, -depth, C['cone'], smooth=False))
        # make them double-facing: add an inner shell slightly inside with flipped winding
        frame.merge(ring_quads((ox0 * 0.97, ox1 * 0.97, oy0 * 0.97, oy1 * 0.97),
                               (ix0, ix1, iy0, iy1), lip - 0.004, -depth, C['cone_rib'], flip=True))
        # throat end: dark disc + compression driver dome
        frame.merge(box_c(0, 0, -depth - 0.01, tube * 2, tube * 2, 0.02, C['port']))
        frame.merge(cylinder_z(tube * 0.7, -depth, -depth + 0.03, 12, C['metal_dk'], True).merge(
            Solid(), rot=mat_rot_x(90)))
        # glow lip: frame around the mouth
        lw = lip
        ring.merge(box_c(0, hh, lip * 0.5, w + lw * 2, lw, lw, ring_col))
        ring.merge(box_c(0, -hh, lip * 0.5, w + lw * 2, lw, lw, ring_col))
        ring.merge(box_c(-hw, 0, lip * 0.5, lw, h + lw * 2, lw, ring_col))
        ring.merge(box_c(hw, 0, lip * 0.5, lw, h + lw * 2, lw, ring_col))
        # cone/cap stay empty for horns (no moving cone)
        return out

    return out


# ---------------------------------------------------------------------------
# Cabinet builder
# ---------------------------------------------------------------------------

def build_cabinet(kind_id, scheme_id):
    """Build one cabinet. Returns dict:
        body: Solid  (painted parts)
        glow: Solid  (LED stripes; emissive at runtime)
        drivers: [ (dtype, x, z) ]  (slots, local cabinet frame: x across, z up)
        dims: (w,h,d)
    """
    K = KINDS[kind_id]
    S_scheme = SCHEMES[scheme_id]
    w, h, d = K['w'], K['h'], K['d']
    body = Solid()
    glow = Solid()

    body_col = col(S_scheme, 'body')
    trim_col = col(S_scheme, 'trim')
    accent_col = col(S_scheme, 'accent')
    glow_col = col(S_scheme, 'glow')

    # ---- main box (slightly inset from the baffle plane so panels sit proud)
    baffle_t = 0.02
    body.merge(box(-w / 2, w / 2, baffle_t, d, 0.0, h, body_col))

    # ---- side/top/bottom panels: body colour; a coloured stripe band on the sides
    # (seen in the references: sides carry the rasta colours too)
    pat_mode = S_scheme['pattern'][0]
    if pat_mode in ('v', 'h'):
        cols = S_scheme['pattern'][1]
        if len(cols) >= 2:
            # 2 horizontal accent bands on both sides (top third / bottom third)
            band_h = 0.09
            for sx in (-1, 1):
                x = sx * (w / 2 + 0.004)
                body.merge(box_c(x, d * 0.5, h - 0.05, 0.012, d * 0.9, band_h, C[cols[1]]))
                body.merge(box_c(x, d * 0.5, 0.05, 0.012, d * 0.9, band_h, C[cols[0]]))

    # ---- front baffle with colour pattern
    for poly, c in front_pattern(w, h, S_scheme):
        body.merge(poly_to_solid(poly, -0.001, c, facing=-1))

    # ---- accent trim strips at top/bottom edges of the baffle
    body.merge(box_c(0, -0.006, h - 0.012, w * 0.995, 0.014, 0.024, accent_col))
    if not K.get('mouth'):
        body.merge(box_c(0, -0.006, 0.012, w * 0.995, 0.014, 0.024, accent_col))

    # ---- cutout panel around the drivers (a slightly darker "motor board" area
    #      only when no pattern is painted — keeps the driver reading clean)
    # (skipped: drivers cover the middle)

    # ---- ports
    for port in K.get('ports', []):
        if port[0] == 'slot':
            _, x0, x1, z0, z1 = port
            port_slot(body, x0, x1, z0, z1, depth=0.16, face_y=-0.002)
        elif port[0] == 'round':
            _, px, pz, pr = port
            port_round(body, px, pz, r=pr, depth=0.14, face_y=-0.002)

    # ---- big scoop mouth
    if K.get('mouth'):
        m = K['mouth']
        port_slot(body, m['x0'], m['x1'], m['z0'], m['z1'], depth=m['depth'], face_y=-0.002)

    # ---- grille (slats)
    if K.get('grille'):
        g = K['grille']
        grille_slats(body, g['x0'], g['x1'], g['z0'], g['z1'], color=C['grille'], n=g['n'])

    # ---- hardware
    if K.get('corners'):
        corner_caps(body, w, h, d, trim_col)
    if K.get('top_handle'):
        handle_top(body, w, d, h, color=trim_col)
    if K.get('side_handles'):
        for sx in (-1, 1):
            handle_side(body, sx * w / 2, d * 0.52, h * 0.56, sx, color=trim_col)
    if K.get('plate'):
        input_plate(body, -w / 2 + 0.13, h * 0.42)
    if K.get('seam'):
        seam_lines(body, w, h, d)

    # ---- badge
    if K.get('badge'):
        badge(body, w / 2 - 0.13, h - 0.075, color=trim_col)
    _ = badge_col_placeholder = None  # (no-op)

    # ---- glow strips / LED bar
    if glow_col is not None:
        # LED bar across the top front + a thin underline
        glow.merge(box_c(0, -0.016, h - 0.06, w * 0.62, 0.014, 0.022, C['neon_white']))
        glow.merge(box_c(0, -0.016, h - 0.092, w * 0.30, 0.014, 0.012, C['neon_white']))
    elif pat_mode == 'v':
        # rasta / vector schemes: a slim LED bar under the top accent
        glow.merge(box_c(0, -0.014, h - 0.045, w * 0.5, 0.012, 0.014, C['neon_white']))
    elif pat_mode == 'h' and S_scheme['body'] == 'black':
        glow.merge(box_c(0, -0.014, h - 0.05, w * 0.5, 0.012, 0.014, C['neon_white']))

    drivers = [(dt, x, z) for (dt, x, z) in K['drivers']]
    return dict(body=body, glow=glow, drivers=drivers, dims=(w, h, d), kind=kind_id, scheme=scheme_id)


# ---------------------------------------------------------------------------
# Stack presets (bottom -> top)
# ---------------------------------------------------------------------------

STACKS = {
    # classic yard sound-system: sub → kick → top → horn
    'soundsystem': ['sub18', 'kick15', 'top12', 'horncab'],
    # heavy dub stack: two subs → kick → mid → horn → tweeter
    'dub': ['sub18', 'sub18', 'kick15', 'mid12', 'horncab', 'tweeter'],
    # festival line array: subs → line array elements → tweeter bar
    'festival': ['sub18', 'sub18', 'line', 'line', 'line', 'tweeter'],
    # rasta yard: sub → mid → horn → tweeter
    'rasta': ['sub18', 'mid12', 'horncab', 'tweeter'],
    # bank / club stack: sub → kick → mid → top
    'bank': ['sub18', 'kick15', 'mid12', 'top12'],
    # small club: kick → top
    'club': ['kick15', 'top12'],
    # reggae scoop stack: scoop → mid → top → tweeter
    'scoop': ['scoop', 'mid12', 'top12', 'tweeter'],
}


if __name__ == '__main__':
    # quick self-test
    for k in KINDS:
        b = build_cabinet(k, 'rasta' if k == 'sub18' else 'black')
        (mn, mx) = b['body'].bounds()
        print(f"{k:9s} tris={b['body'].tri_count():5d} bounds x[{mn[0]:.2f},{mx[0]:.2f}] "
              f"y[{mn[1]:.2f},{mx[1]:.2f}] z[{mn[2]:.2f},{mx[2]:.2f}] drivers={b['drivers']}")
    for d_id in DRIVERS:
        dd = build_driver(d_id)
        print(d_id, {k: v.tri_count() for k, v in dd.items()})
