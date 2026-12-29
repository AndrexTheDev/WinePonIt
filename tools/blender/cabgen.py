"""Parametric sound-system cabinet generator for WinePonIt — v2 (reference-faithful).

Built from a systematic study of the three reference illustrations
(see tools/RESEARCH.md § "Reference grammar"):

  * rectilinear colour-block baffles (rasta red/yellow/green columns + strips,
    amber panels with rasta corner flashes, dark cabs with thin rasta stripes)
    separated by dark seam lines
  * round woofers with 4 diagonal mounting ears + bolts, dark rubber surround
    (torus), recessed cone, dome dust cap (gold / white / dark)
  * square / rectangular horns: coloured faceplate + funnel walls (inner colour)
    + dark throat + bullet
  * sub scoops: round perforated ports + 2x2 bank of square flared ports with
    cross braces
  * hardware: chunky rounded corner protectors with bolts, recessed side/top
    handles, rocker switches, rotary knobs, LED bar, speakon plates
  * optional hanging cables (side loop)

Coordinate system (Blender): X left/right (centred), front baffle at y = 0,
body extends to +Y (depth), Z up from 0 at the cabinet bottom.
"""
import math

from glib import (
    Solid, box, box_c, wedge, revolve, cylinder_z, annulus_z, torus_z,
    sphere_cap_z, ring_quads, quad, tri, frustum_quads, poly_prism, tube,
    mat_rot_x, mat_rot_y, mat_rot_z, hexcol, slug,
)

# ---------------------------------------------------------------------------
# Palette (sRGB → linear; sampled from the references, see RESEARCH.md)
# ---------------------------------------------------------------------------

C = {
    'red':        hexcol('#b3261e'),
    'red_dk':     hexcol('#7d1a14'),
    'yellow':     hexcol('#f0c020'),
    'yellow_dk':  hexcol('#a8831a'),
    'green':      hexcol('#2f7d3f'),
    'green_dk':   hexcol('#1d4f2a'),
    'gold':       hexcol('#d9a520'),
    'gold_dk':    hexcol('#8f6a12'),
    'amber':      hexcol('#c98f1c'),
    'amber_dk':   hexcol('#9a6b14'),
    'black':      hexcol('#17171a'),
    'black2':     hexcol('#0f0f11'),
    'panel':      hexcol('#1d1f24'),
    'panel_lt':   hexcol('#2a2d34'),
    'seam':       hexcol('#0a0a0c'),
    'metal':      hexcol('#b6bac0'),
    'metal_dk':   hexcol('#5f6570'),
    'metal_lt':   hexcol('#d7dbe0'),
    'cone':       hexcol('#2a2c34'),
    'cone_lt':    hexcol('#3a3e48'),
    'rubber':     hexcol('#18181b'),
    'port':       hexcol('#060608'),
    'white':      hexcol('#f2f0e6'),
    'cream':      hexcol('#e8dfc4'),
    'wood':       hexcol('#7a5630'),
    'wood_dk':    hexcol('#4d351d'),
    'blue':       hexcol('#1c3d6e'),
    'navy':       hexcol('#141d2c'),
    'ice':        hexcol('#8fd3e6'),
    'ice_dk':     hexcol('#15384a'),
    'orange':     hexcol('#e2711d'),
    'led':        hexcol('#ffffff'),
    'led_g':      hexcol('#57e07a'),
    'led_r':      hexcol('#ff4d4d'),
    'led_y':      hexcol('#ffe066'),
    'grille':     hexcol('#2a2c33'),
}


# ---------------------------------------------------------------------------
# Colour schemes
# ---------------------------------------------------------------------------
# body        side / back / top colour
# layout      baffle colour-block layout key (see baffle_blocks)
# cap         dust cap colour: gold | white | dark
# horn_frame  horn faceplate colour variant (driver GLB suffix)
# horn_inner  horn funnel colour name in C
# trim        corner/handle metal colour name in C
# glow        LED colour name (or None)
# accent      UI palette accent (hex string for JS)

SCHEMES = {
    'rasta':   dict(body='green',  layout='rasta_a',    cap='gold',  horn_frame='red',    horn_inner='green',  trim='metal', glow=None,    accent='#ff2d75'),
    'rasta_g': dict(body='red',    layout='rasta_b',    cap='white', horn_frame='green',  horn_inner='red',    trim='metal', glow=None,    accent='#2f9e57'),
    'rasta_y': dict(body='black',  layout='rasta_c',    cap='dark',  horn_frame='yellow', horn_inner='dark',   trim='metal', glow=None,    accent='#f0c020'),
    'gold':    dict(body='black',  layout='amber_a',    cap='gold',  horn_frame='yellow', horn_inner='amber',  trim='metal', glow=None,    accent='#d9a520'),
    'amber':   dict(body='green',  layout='amber_b',    cap='white', horn_frame='gold',   horn_inner='green',  trim='metal', glow=None,    accent='#c98f1c'),
    'comic':   dict(body='black',  layout='comic',      cap='dark',  horn_frame='green',  horn_inner='dark',   trim='metal_lt', glow=None, accent='#9bd13a'),
    'black':   dict(body='panel',  layout='dark',       cap='dark',  horn_frame='dark',   horn_inner='dark',   trim='metal_dk', glow='led', accent='#9aa4b2'),
    'wood':    dict(body='wood',   layout='wood',       cap='gold',  horn_frame='dark',   horn_inner='dark',   trim='metal_dk', glow=None,   accent='#c98f1c'),
    'ice':     dict(body='navy',   layout='ice',        cap='white', horn_frame='dark',   horn_inner='ice_dk', trim='metal_dk', glow='ice',  accent='#4fc3ff'),
    'mono':    dict(body='black',  layout='mono',       cap='white', horn_frame='dark',   horn_inner='dark',   trim='metal_lt', glow=None,   accent='#e6e6e6'),
    'yard_r':  dict(body='red',    layout='amber_red',  cap='white',  horn_frame='red',    horn_inner='green',  trim='metal', glow=None,    accent='#b3261e'),
    'yard_g':  dict(body='green',  layout='amber_green',cap='white',  horn_frame='green',  horn_inner='red',    trim='metal', glow=None,    accent='#2f7d3f'),
}


def colname(scheme, key):
    v = scheme.get(key)
    if v is None:
        return None
    return C[v] if v in C else hexcol(v)


# ---------------------------------------------------------------------------
# Baffle colour-block layouts  →  [(x0, x1, z0, z1, colour_name), ...]
# Region covers x in [-w/2, w/2], z in [0, h] with small seam gaps.
# ---------------------------------------------------------------------------

GAP = 0.008  # seam gap between panels


def _cols(w, h, cols):
    """Vertical columns: cols = [(colour, frac), ...] filling the face."""
    x = -w / 2
    out = []
    for cname, frac in cols:
        x1 = x + w * frac
        out.append((x + GAP / 2, x1 - GAP / 2, GAP / 2, h - GAP / 2, cname))
        x = x1
    return out


def baffle_blocks(layout, w, h, scheme=None):
    """Return (blocks, main_cx) — blocks covering the baffle + centre x of the
    main driver panel (so the driver sits in the big panel, not on a seam)."""
    out = []
    body_c = (scheme or {}).get('body', 'black')
    # --- ref C subs: amber face with red/green border columns + rasta flashes
    if layout in ('amber_red', 'amber_green'):
        side_c = 'red' if layout == 'amber_red' else 'green'
        b = w * 0.085
        out.append((-w / 2 + GAP / 2, -w / 2 + b, GAP / 2, h - GAP / 2, side_c))
        out.append((w / 2 - b, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, side_c))
        # top & bottom frame strips in the side colour
        t = 0.045
        out.append((-w / 2 + b + GAP / 2, w / 2 - b - GAP / 2, h - t, h - GAP / 2, side_c))
        out.append((-w / 2 + b + GAP / 2, w / 2 - b - GAP / 2, GAP / 2, GAP / 2 + t, side_c))
        out.append((-w / 2 + b + GAP / 2, w / 2 - b - GAP / 2, GAP / 2 + t + GAP / 2, h - t - GAP / 2, 'amber'))
        return out, 0.0

    # --- ref C mid cabs: yellow driver panel, coloured band, dark braced-port base
    if layout == 'split':
        band = body_c
        zt = h * 0.56
        zb = h * 0.66
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, zb + GAP / 2, h - GAP / 2, 'yellow'))
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, zt + GAP / 2, zb - GAP / 2, band))
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, zt - GAP / 2, 'black2'))
        return out, 0.0
    # --- A-sub style: red column | green strip | yellow main, green top/bottom
    if layout in ('rasta_a', 'rasta_b', 'rasta_c'):
        if layout == 'rasta_a':   # A reference: red left, green strip, yellow main
            left, strip, main, top, bot = 'red', 'green', 'yellow', 'green', 'green'
        elif layout == 'rasta_b':  # green main, yellow strip, red left
            left, strip, main, top, bot = 'red', 'yellow', 'green', 'yellow', 'red'
        else:                      # yellow main, green strip, red left (yellow-dominant)
            left, strip, main, top, bot = 'red', 'green', 'yellow', 'green', 'green'
        xl = -w / 2 + w * 0.20
        xs = xl + w * 0.075
        out.append((-w / 2 + GAP / 2, xl - GAP / 2, GAP / 2, h - GAP / 2, left))
        out.append((xl + GAP / 2, xs - GAP / 2, GAP / 2, h * 0.30, strip))
        out.append((xl + GAP / 2, xs - GAP / 2, h * 0.30, h - h * 0.14, top))
        out.append((xs + GAP / 2, w / 2 - GAP / 2, h * 0.86, h - GAP / 2, top))
        out.append((xs + GAP / 2, w / 2 - GAP / 2, GAP / 2, h * 0.10, bot))
        out.append((xs + GAP / 2, w / 2 - GAP / 2, h * 0.10 + GAP / 2, h * 0.86 - GAP / 2, main))
        main_cx = (xs + w / 2) / 2
        return out, main_cx

    # --- amber / gold panels (C reference): main amber, yellow band, corner flashes
    if layout in ('amber_a', 'amber_b'):
        main = 'amber' if layout == 'amber_a' else 'green'
        band = 'yellow' if layout == 'amber_a' else 'yellow'
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h * 0.42, main))
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, h * 0.42 + GAP / 2, h * 0.50 - GAP / 2, band))
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, h * 0.50 + GAP / 2, h - GAP / 2, main))
        if layout == 'amber_b':
            out.append((-w / 2 + GAP / 2, -w / 2 + w * 0.10, GAP / 2, h * 0.42 - GAP / 2, 'red'))
            out.append((w / 2 - w * 0.10, w / 2 - GAP / 2, GAP / 2, h * 0.42 - GAP / 2, 'green'))
        return out, 0.0

    # --- dark cabs with thin rasta stripes near the top (A top cabinets)
    if layout == 'dark':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'panel'))
        return out, 0.0

    if layout == 'comic':   # B reference: yellow face with green border frame, black edge
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'green'))
        b = 0.045
        out.append((-w / 2 + b, w / 2 - b, b, h - b, 'yellow'))
        return out, 0.0

    if layout == 'wood':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'wood'))
        return out, 0.0

    if layout == 'ice':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'ice_dk'))
        out.append((w * 0.5 - 0.14, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'ice'))
        return out, -0.04

    if layout == 'mono':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'black2'))
        return out, 0.0

    # fallback
    out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'panel'))
    return out, 0.0


# ---------------------------------------------------------------------------
# Hardware modules
# ---------------------------------------------------------------------------

def bolt(S, x, z, y=-0.008, r=0.008, color=None):
    """Small bolt head on the front face (13 tris)."""
    c = color or C['metal_lt']
    S.merge(cylinder_z(r, 0.0, 0.007, 5, c, False), offset=(x, y, z), rot=mat_rot_x(90))


def corner_caps_v2(S, w, h, d, trim, size=0.115, thick=0.018):
    """Chunky metal ball corners (references A/C): a wrap-around L shell on the
    front (pentagon plate), the side and the top/bottom, plus 3 bolts."""
    bevel = size * 0.42
    dark = C['seam']
    for sx in (-1, 1):
        for sz, zc, sgn in ((0, 0.0, 1), (1, h, -1)):
            x_edge = sx * w / 2
            # ---- front pentagon: covers the corner triangle of the baffle
            xs_in = x_edge - sx * size
            zs_in = zc + sgn * size
            pts = [
                (x_edge, zc),
                (xs_in, zc),
                (xs_in, zs_in - sgn * bevel),
                (x_edge - sx * bevel, zs_in),
                (x_edge, zs_in),
            ]
            area = 0.0
            for i in range(len(pts)):
                a, b = pts[i], pts[(i + 1) % len(pts)]
                area += a[0] * b[1] - b[0] * a[1]
            if area < 0:
                pts = pts[::-1]
            # dark backing slightly larger than the metal plate (outline seam)
            pts_big = [(px - sx * 0.005 if abs(px - x_edge) > 1e-6 else px,
                        pz - sgn * 0.005 if abs(pz - zc) > 1e-6 else pz) for (px, pz) in pts]
            ab = 0.0
            for i in range(len(pts_big)):
                a, b = pts_big[i], pts_big[(i + 1) % len(pts_big)]
                ab += a[0] * b[1] - b[0] * a[1]
            if ab < 0:
                pts_big = pts_big[::-1]
            S.merge(poly_prism(pts_big, -0.012, -0.0075, dark))
            S.merge(poly_prism(pts, -thick, -0.0105, trim))
            # ---- side plate (wraps around the corner on x = ±w/2)
            S.merge(box_c(x_edge + sx * (thick / 2 - 0.002), size / 2, zc + sgn * size / 2,
                          thick, size + 0.006, size + 0.006, trim))
            # ---- top / bottom plate
            S.merge(box_c(x_edge - sx * size / 2, size / 2, zc + sgn * (thick / 2 - 0.002),
                          size + 0.006, size + 0.006, thick, trim))
            # ---- bolts: front (2), side (1), top/bottom (1)
            bolt(S, x_edge - sx * size * 0.30, zc + sgn * size * 0.30, y=-thick - 0.004, r=0.010, color=trim)
            bolt(S, x_edge - sx * size * 0.72, zc + sgn * size * 0.72, y=-thick - 0.004, r=0.010, color=trim)
            S.merge(cylinder_z(0.0085, 0.0, 0.006, 5, trim, False),
                    offset=(x_edge + sx * (thick + 0.004), size * 0.5, zc + sgn * size * 0.5),
                    rot=mat_rot_z(sx * 90))
            S.merge(cylinder_z(0.0085, 0.0, 0.006, 5, trim, False),
                    offset=(x_edge - sx * size * 0.5, size * 0.5, zc + sgn * (thick + 0.004)),
                    rot=mat_rot_x(180 if sgn < 0 else 0))


def handle_side(S, x, side, y, z, w=0.22, h=0.12, color=None, d=0.5):
    """Recessed side handle (dark cup + frame + bar)."""
    color = color or C['metal_dk']
    px = x + side * 0.002
    S.merge(box_c(px, y, z, 0.012, w, h, C['seam']))
    S.merge(box_c(px + side * 0.006, y - w / 2, z, 0.02, 0.024, h + 0.024, color))
    S.merge(box_c(px + side * 0.006, y + w / 2, z, 0.02, 0.024, h + 0.024, color))
    S.merge(box_c(px + side * 0.006, y, z + h / 2, 0.02, w + 0.024, 0.024, color))
    S.merge(box_c(px + side * 0.006, y, z - h / 2, 0.02, w + 0.024, 0.024, color))
    S.merge(box_c(px + side * 0.016, y, z, 0.018, w * 0.7, 0.026, color))


def handle_top(S, w, d, h, color=None):
    color = color or C['metal_dk']
    y = d * 0.60
    S.merge(box_c(0, y, h + 0.002, w * 0.30, 0.07, 0.014, C['seam']))
    S.merge(box_c(0, y, h + 0.020, w * 0.30, 0.018, 0.024, color))
    for sx in (-1, 1):
        S.merge(box_c(sx * w * 0.16, y, h + 0.010, 0.02, 0.09, 0.028, color))


def rocker_switch(S, x, z, y=-0.009, color=None):
    """Rocker switch: dark bezel + angled rocker paddle."""
    c = color or C['cream']
    S.merge(box_c(x, y - 0.004, z, 0.036, 0.012, 0.06, C['panel']))
    S.merge(box_c(x, y - 0.012, z + 0.008, 0.024, 0.01, 0.026, c))
    S.merge(box_c(x, y - 0.010, z - 0.012, 0.024, 0.008, 0.022, C['panel_lt']))


def knob(S, x, z, y=-0.009, color=None):
    """Rotary knob with a tick ring."""
    c = color or C['panel_lt']
    S.merge(cylinder_z(0.026, 0.0, 0.008, 10, C['seam'], False), offset=(x, y - 0.004, z), rot=mat_rot_x(90))
    S.merge(cylinder_z(0.020, 0.0, 0.022, 10, c, True), offset=(x, y - 0.004, z), rot=mat_rot_x(90))
    S.merge(box_c(x, y - 0.016, z + 0.012, 0.006, 0.008, 0.014, C['white']))


def led_bar(S_glow, x, z, y=-0.012, w=0.05, h=0.012, colors=None):
    """3-segment LED bar (emissive part)."""
    cols = colors or (C['led_g'], C['led_y'], C['led_r'])
    S_glow.merge(box_c(x, y, z, w + 0.012, 0.008, h * 3 + 0.008, C['seam']))
    for i, cc in enumerate(cols):
        S_glow.merge(box_c(x, y - 0.005, z + (i - 1) * (h + 0.002), w, 0.006, h, cc))


def speakon_plate(S, x, z, y=-0.009, jacks=None):
    """Input plate with speakon/RCA-style jacks (rings coloured like the refs)."""
    jacks = jacks or (('led_g', -0.03), ('led_r', -0.06), ('metal_lt', -0.09))
    top = 0.02
    S.merge(box_c(x, y - 0.004, z, 0.075, 0.010, 0.13, C['panel']))
    for cname, dz in jacks:
        zz = z + 0.045 + dz
        S.merge(annulus_z(0.011, 0.018, 0.0, 0.010, 8, C[cname], True),
                offset=(x, y - 0.008, zz), rot=mat_rot_x(90))
        S.merge(cylinder_z(0.011, 0.0, 0.006, 8, C['port'], False),
                offset=(x, y - 0.008, zz), rot=mat_rot_x(90))
    _ = top


def cable(S, pts, r=0.011, color=None, sides=5):
    """Hanging cable through 3D points (tube)."""
    S.merge(tube(pts, r, color or C['yellow'], sides=sides, smooth=True, cap=True))


def stripe_row(S, x0, x1, z, y=-0.011, t=0.016, colors=('green', 'yellow', 'red')):
    """Thin horizontal rasta stripes (A top cabs)."""
    for i, cname in enumerate(colors):
        S.merge(box_c((x0 + x1) / 2, y, z - i * (t + 0.004), x1 - x0, 0.006, t, C[cname]))


def rasta_flash(S, w, h, y=-0.010):
    """Diagonal rasta corner flashes on amber/gold panels (C reference)."""
    # top-left: three diagonal strips in green/yellow/red
    cols = ('green', 'yellow', 'red')
    for i, cname in enumerate(cols):
        off = i * 0.032
        # quad strip from the top-left corner diagonal down-right
        pts_xz = [
            (-w / 2 + 0.012 + off, h - 0.012),
            (-w / 2 + 0.030 + off, h - 0.012),
            (-w / 2 + 0.26 + off, h - 0.26),
            (-w / 2 + 0.242 + off, h - 0.26),
        ]
        S.merge(poly_prism(pts_xz, y - 0.006, y, C[cname]))
        pts_xz2 = [
            (w / 2 - 0.012 - off, h - 0.012),
            (w / 2 - 0.030 - off, h - 0.012),
            (w / 2 - 0.26 - off, h - 0.26),
            (w / 2 - 0.242 - off, h - 0.26),
        ]
        S.merge(poly_prism(pts_xz2, y - 0.006, y, C[cname]))


def port_round_v2(S, x, z, r=0.07, depth=0.12, face_y=-0.008, perforated=False):
    """Round bass-reflex port / perforated grille port."""
    S.merge(annulus_z(r * 0.86, r * 1.14, 0.0, 0.012, 14, C['metal_dk'], True),
            offset=(x, face_y - 0.004, z), rot=mat_rot_x(90))
    if perforated:
        S.merge(cylinder_z(r * 0.86, -0.004, 0.004, 14, C['grille'], True),
                offset=(x, face_y - 0.004, z), rot=mat_rot_x(90))
        # dot pattern: 5 small dark dots
        for (dx, dz) in ((0, 0), (0.034, 0), (-0.034, 0), (0, 0.034), (0, -0.034)):
            S.merge(cylinder_z(0.014, 0.0, 0.007, 6, C['port'], False),
                    offset=(x + dx, face_y - 0.007, z + dz), rot=mat_rot_x(90))
    else:
        S.merge(cylinder_z(r * 0.86, -depth, 0.004, 14, C['port'], True),
                offset=(x, face_y, z), rot=mat_rot_x(90))


def port_braced(S, x, z, w, h, brace=None, face_y=-0.008):
    """Dark port recess with a coloured 2x2 cross-brace grid (ref C mid cabs)."""
    brace = brace or C['yellow']
    S.merge(box_c(x, face_y - 0.004, z, w, 0.010, h, C['port']))
    t = min(w, h) * 0.09
    # braces: vertical centre + 2 verticals at ±w/4 ... (ref C: cross + middle bars)
    S.merge(box_c(x, face_y - 0.012, z, t, 0.008, h, brace))
    for dx in (-w * 0.25, w * 0.25):
        S.merge(box_c(x + dx, face_y - 0.012, z, t * 0.8, 0.008, h, brace))
    S.merge(box_c(x, face_y - 0.012, z, w, 0.008, t, brace))
    # frame lip
    for dz in (-h / 2 - t / 2, h / 2 + t / 2):
        S.merge(box_c(x, face_y - 0.006, z + dz, w + 2 * t, 0.012, t, C['panel']))
    for dx in (-w / 2 - t / 2, w / 2 + t / 2):
        S.merge(box_c(x + dx, face_y - 0.006, z, t, 0.012, h + 2 * t, C['panel']))


def port_scoop(S, x, z, s, depth=0.30, face_y=-0.008, frame=None, inner=None):
    """Square flared scoop port (mouth frame + funnel + dark throat + cross brace)."""
    frame = frame or C['panel']
    inner = inner or C['black']
    hs = s / 2
    # frame lip around the mouth
    b = s * 0.10
    S.merge(box_c(x, face_y - 0.006, z + hs + b / 2, s + 2 * b, 0.014, b, frame))
    S.merge(box_c(x, face_y - 0.006, z - hs - b / 2, s + 2 * b, 0.014, b, frame))
    S.merge(box_c(x - hs - b / 2, face_y - 0.006, z, b, 0.014, s, frame))
    S.merge(box_c(x + hs + b / 2, face_y - 0.006, z, b, 0.014, s, frame))
    # funnel walls (inward-facing)
    outer = (x - hs, x + hs, z - hs, z + hs)
    th = s * 0.22
    innerR = (x - th, x + th, z - th, z + th)
    fy = face_y
    # frustum in the X-Z plane, going inwards along +y: map frustum_quads' Z axis to -Y
    walls = frustum_quads(outer, innerR, 0.0, -depth, inner, smooth=False, flip=True)
    # frustum was built around +Z out; rotate so +Z -> -Y (front) and translate
    walls = walls.transformed((0.0, fy, 0.0), rot=lambda px, py, pz: (px, -pz, py))
    # the above mapping: (x, y, z) -> (x, -z, y) turns local z (funnel axis) into -y (front) ✓
    S.merge(walls.transformed((x, 0.0, z)))
    # dark throat
    S.merge(box_c(x, fy + depth - 0.01, z, th * 2.1, 0.02, th * 2.1, C['port']))
    # cross brace (vertical + horizontal thin plate just inside the mouth)
    S.merge(box_c(x, fy + 0.03, z, s * 0.10, 0.05, s * 0.98, C['black']))
    S.merge(box_c(x, fy + 0.03, z, s * 0.98, 0.05, s * 0.10, C['black']))


# ---------------------------------------------------------------------------
# Driver slot types
# ---------------------------------------------------------------------------
# Round woofers: r = cone radius (m).  cap variants gold/white/dark exported.
DRIVERS = {
    'driver18': dict(kind='round', r=0.225, depth=0.11, ears=0.22, segs=18),
    'driver15': dict(kind='round', r=0.185, depth=0.095, ears=0.22, segs=16),
    'driver12': dict(kind='round', r=0.150, depth=0.080, ears=0.22, segs=14),
    'driver10': dict(kind='round', r=0.120, depth=0.065, ears=0.22, segs=12),
    'bullet':   dict(kind='bullet', r=0.045, depth=0.04, segs=10),
    'horn_sm':  dict(kind='horn', w=0.44, h=0.15, depth=0.18, throat=0.32, segs=0, lip=0.026),
    'horn_md':  dict(kind='horn', w=0.40, h=0.155, depth=0.22, throat=0.30, segs=0, lip=0.026),
    'horn_lg':  dict(kind='horn', w=0.70, h=0.30, depth=0.30, throat=0.30, segs=0, lip=0.030),
    'horn_tweet': dict(kind='horn', w=0.15, h=0.15, depth=0.13, throat=0.26, segs=0, lip=0.022, tweet=True),
    'horn_round': dict(kind='roundhorn', r=0.115, depth=0.14, segs=14),
}

CAP_VARIANTS = ('gold', 'white', 'dark')
HORN_VARIANTS = ('red', 'green', 'yellow', 'dark', 'gold')

CAP_COL = {'gold': 'gold', 'white': 'white', 'dark': 'cone_lt'}
HORN_FRAME_COL = {'red': 'red', 'green': 'green', 'yellow': 'yellow', 'dark': 'panel', 'gold': 'gold'}


def driver_variant_list():
    """All (variant_name, base_type, variant) tuples to export."""
    out = []
    for t, spec in DRIVERS.items():
        if spec['kind'] == 'round':
            for cap in CAP_VARIANTS:
                out.append((f'{t}_{cap}', t, cap))
        elif spec['kind'] == 'horn':
            for hf in HORN_VARIANTS:
                out.append((f'{t}_{hf}', t, hf))
        elif spec['kind'] == 'bullet':
            for cap in ('gold', 'dark'):
                out.append((f'{t}_{cap}', t, cap))
        elif spec['kind'] == 'roundhorn':
            for hf in ('red', 'green', 'yellow', 'gold', 'dark'):
                out.append((f'{t}_{hf}', t, hf))
    return out


def driver_variant_for(slot_type, scheme):
    """Resolve the variant suffix ('gold', 'red', …) for a slot under a scheme."""
    spec = DRIVERS[slot_type]
    if spec['kind'] == 'round':
        return scheme.get('cap', 'gold')
    if spec['kind'] == 'horn':
        return scheme.get('horn_frame', 'dark')
    if spec['kind'] == 'bullet':
        return 'gold' if scheme.get('cap') == 'gold' else 'dark'
    if spec['kind'] == 'roundhorn':
        return scheme.get('horn_frame', 'red')
    return 'dark'


def driver_glb_name(slot_type, scheme):
    return f'{slot_type}_{driver_variant_for(slot_type, scheme)}'


# ---------------------------------------------------------------------------
# Driver geometry (local frame: +Z out of the baffle, centred, z=0 mounting plane)
# ---------------------------------------------------------------------------

def build_driver(base_type, variant):
    """Returns dict of Solids: frame, cone, cap (parts that exist)."""
    spec = DRIVERS[base_type]
    out = dict(frame=Solid(), cone=Solid(), cap=Solid())
    frame, cone, cap = out['frame'], out['cone'], out['cap']
    kind = spec['kind']

    if kind == 'round':
        R = spec['r']
        segs = spec['segs']
        depth = spec['depth']
        # --- frame: basket ring + 4 diagonal mounting ears with bolts
        frame.merge(annulus_z(R * 0.92, R * 1.04, -0.006, 0.008, segs, C['metal_dk'], True))
        ear_len = R * spec['ears'] * 0.75
        ear_w = R * spec['ears'] * 0.40
        for k in range(4):
            ang = math.radians(45 + 90 * k)
            cx, cy = math.cos(ang), math.sin(ang)
            rc = R * 1.04 + ear_len * 0.35
            # ear box rotated to the diagonal
            ear = box_c(0, 0, 0, ear_len, ear_w, 0.012, C['metal_dk'])
            rot = mat_rot_z(45 + 90 * k)
            frame.merge(ear.transformed((cx * rc, cy * rc, 0.0), rot=rot))
            # bolt on the ear
            bx, by = cx * (rc + ear_len * 0.18), cy * (rc + ear_len * 0.18)
            frame.merge(cylinder_z(R * 0.045, 0.0, 0.008, 5, C['metal_lt'], False)
                        .transformed((bx, by, 0.006)))
        # --- rubber surround (torus) + inner lip
        frame.merge(torus_z(R * 0.93, R * 0.085, segs, 5, C['rubber'], True)
                    .transformed((0, 0, 0.012)))
        frame.merge(annulus_z(R * 0.83, R * 0.88, -0.004, 0.010, segs, C['rubber'], True))
        # --- cone: thin ribbed shell (annulus profile, open centre for the cap)
        # outer face goes from the surround rim down to the cap seat with 2 rib
        # steps; the return path is offset back by ~1 cm so it is a closed shell.
        d_ = depth
        outer = [
            (R * 0.90, 0.004),
            (R * 0.82, -0.004),
            (R * 0.79, -0.014),
            (R * 0.70, -d_ * 0.42),
            (R * 0.67, -d_ * 0.42 - 0.010),
            (R * 0.58, -d_ * 0.70),
            (R * 0.55, -d_ * 0.70 - 0.010),
            (R * 0.38, -d_ + 0.024),
        ]
        prof = outer + [(R * 0.36, -d_ + 0.034), (R * 0.86, -0.008)]
        cone.merge(revolve(prof, segs, C['cone'], True))
        # dark back disc behind the cap seat (so nothing is see-through)
        cone.merge(cylinder_z(R * 0.40, -d_ + 0.036, -d_ + 0.028, segs, C['cone_lt'], False))
        # --- dust cap: dome + rim line
        cap_r = R * 0.31
        cap_col = C[CAP_COL.get(variant, 'gold')]
        cap.merge(sphere_cap_z(cap_r, 0.0, cap_r * 0.62, segs, 4, cap_col, True)
                  .transformed((0, 0, -depth + 0.030)))
        cap.merge(annulus_z(cap_r * 0.98, cap_r * 1.10, -depth + 0.026, -depth + 0.033, segs, C['cone_lt'], True))
        return out

    if kind == 'bullet':
        r = spec['r']
        segs = spec['segs']
        # round mini-horn: faceplate ring + flared throat + dome
        frame.merge(annulus_z(r * 1.35, r * 1.9, 0.0, 0.012, segs, C['panel'], True))
        flare = revolve([(r * 1.3, 0.010), (r * 0.62, -0.035), (r * 0.55, -0.035), (r * 1.22, 0.012)], segs, C['cone_lt'], True)
        frame.merge(flare)
        frame.merge(cylinder_z(r * 0.62, -0.05, -0.03, segs, C['port'], False))
        cap_col = C[CAP_COL.get(variant, 'dark')]
        cap.merge(sphere_cap_z(r * 0.52, 0.0, r * 0.42, segs, 3, cap_col, True).transformed((0, 0, -0.040)))
        return out

    if kind == 'horn':
        w, h, depth, throat, lip = spec['w'], spec['h'], spec['depth'], spec['throat'], spec['lip']
        fcol = C[HORN_FRAME_COL.get(variant, 'panel')]
        icol = C['green'] if variant == 'red' else (C['red'] if variant == 'green' else C['amber'])
        if variant == 'dark':
            icol = C['cone_lt']
        elif variant == 'gold':
            icol = C['gold_dk']
        hw, hh = w / 2, h / 2
        # faceplate frame (4 bars) at z = 0..0.026, proud of the baffle
        z0, z1 = 0.0, 0.026
        frame.merge(box_c(0, hh - lip / 2, (z0 + z1) / 2, w, lip, z1 - z0, fcol))
        frame.merge(box_c(0, -hh + lip / 2, (z0 + z1) / 2, w, lip, z1 - z0, fcol))
        frame.merge(box_c(-hw + lip / 2, 0, (z0 + z1) / 2, lip, h - 2 * lip, z1 - z0, fcol))
        frame.merge(box_c(hw - lip / 2, 0, (z0 + z1) / 2, lip, h - 2 * lip, z1 - z0, fcol))
        # 4 faceplate bolts
        for bx in (-hw + lip * 0.5, hw - lip * 0.5):
            for bz in (-hh + lip * 0.5, hh - lip * 0.5):
                frame.merge(cylinder_z(0.0075, 0.0, 0.006, 5, C['metal_lt'], False).transformed((bx, bz, z1)))
        # funnel walls (inward-facing) from mouth to throat
        mw, mh = hw - lip, hh - lip
        tw, th = mw * throat, mh * throat
        outer = (-mw, mw, -mh, mh)
        inner = (-tw, tw, -th, th)
        walls = frustum_quads(outer, inner, z1 - 0.002, z1 - depth, icol, smooth=False, flip=True)
        frame.merge(walls)
        # back shell so the funnel is not see-through from the sides
        back = frustum_quads((-mw * 1.01, mw * 1.01, -mh * 1.01, mh * 1.01), (-tw, tw, -th, th), z1 - 0.004, z1 - depth, icol, smooth=False, flip=False)
        frame.merge(back)
        # dark throat + bullet
        frame.merge(box_c(0, 0, z1 - depth - 0.006, tw * 2, th * 2, 0.012, C['port']))
        if spec.get('tweet'):
            bcol = C['metal_lt']
        else:
            bcol = C['cone_lt'] if variant == 'dark' else C['panel']
        cap.merge(sphere_cap_z(min(tw, th) * 0.9, 0.0, min(tw, th) * 0.55, 8, 3, bcol, True)
                  .transformed((0, 0, z1 - depth - 0.002)))
        return out

    if kind == 'roundhorn':
        # round flared horn (gold / coloured inner) with a dark bullet in the centre
        R = spec['r']
        segs = spec['segs']
        depth = spec['depth']
        fcol = C[HORN_FRAME_COL.get(variant, 'red')]
        icol = C['amber'] if variant in ('red', 'green', 'yellow') else (C['cone_lt'] if variant == 'dark' else C['gold'])
        # faceplate ring + rim
        frame.merge(annulus_z(R * 1.02, R * 1.42, 0.0, 0.024, segs, fcol, True))
        # flared inner cone (mouth at z=0.022, throat at -depth)
        fl = revolve([(R * 1.02, 0.022), (R * 1.0, 0.010), (R * 0.34, -depth), (R * 0.30, -depth),
                      (R * 0.92, 0.006)], segs, icol, True)
        frame.merge(fl)
        # dark throat
        frame.merge(cylinder_z(R * 0.34, -depth - 0.01, -depth + 0.01, segs, C['port'], False))
        # bullet
        cap.merge(sphere_cap_z(R * 0.26, 0.0, R * 0.30, 8, 3, C['cone_lt'], True).transformed((0, 0, -depth + 0.012)))
        return out

    return out


# ---------------------------------------------------------------------------
# Cabinet blueprints
# ---------------------------------------------------------------------------
# drivers: [(type, x, z)] — x relative to the main panel centre if rel='main'
KINDS = {
    'sub18': dict(
        w=1.16, h=0.94, d=0.80, category='sub',
        drivers=[('driver18', 'main', 0.56)],
        corners=True, side_handles=True, top_handle=True,
        switches=True, speakon=True, cables=True, panel_bolts=True,
    ),
    'kick15': dict(
        w=0.96, h=0.74, d=0.62, category='sub',
        drivers=[('driver15', 'main', 0.40)],
        ports=[('round', 0.24, 0.12, 0.065), ('round', -0.24, 0.12, 0.065)],
        corners=True, side_handles=True, top_handle=True,
        knobs=True, switches=True, panel_bolts=True,
    ),
    'scoop': dict(
        w=1.10, h=0.98, d=0.86, category='sub',
        drivers=[('driver18', 'main', 0.68)],
        round_ports=[(-0.42, 0.42, 0.048), (0.42, 0.42, 0.048)],
        scoop_ports=dict(xs=(-0.21, 0.21), zs=(0.13, 0.30), size=0.30),
        corners=True, side_handles=True, top_handle=True,
        panel_bolts=True,
    ),
    'mid15': dict(
        w=0.90, h=0.78, d=0.56, category='mid',
        drivers=[('driver15', -0.04, 0.40), ('bullet', 0.30, 0.63)],
        corners=True, side_handles=True, knobs=True, switches=True,
        stripes=True,
    ),
    'mid12': dict(
        w=0.84, h=0.58, d=0.50, category='mid',
        drivers=[('driver12', -0.03, 0.32), ('bullet', 0.29, 0.48)],
        corners=True, side_handles=True, knobs=True, stripes=True,
    ),
    'top12': dict(
        w=0.80, h=0.64, d=0.50, category='top',
        drivers=[('horn_md', 0.0, 0.50), ('driver10', 0.0, 0.22)],
        corners=True, top_handle=True, stripes=True,
    ),
    'line': dict(
        w=0.98, h=0.42, d=0.50, category='line',
        drivers=[('driver10', -0.24, 0.21), ('driver10', 0.24, 0.21)],
        corners=True, side_handles=True,
    ),
    'horncab': dict(
        w=0.92, h=0.50, d=0.54, category='top',
        drivers=[('horn_lg', 0.0, 0.25)],
        corners=True, side_handles=True,
    ),
    'tweeter': dict(
        w=0.78, h=0.24, d=0.28, category='top',
        drivers=[('horn_tweet', -0.27, 0.12), ('horn_tweet', -0.09, 0.12),
                 ('horn_tweet', 0.09, 0.12), ('horn_tweet', 0.27, 0.12)],
        corners=False, stripes=False,
    ),
    # narrow tall mid cab (reference C: 4 across), driver top + braced ports bottom
    'mid_narrow': dict(
        w=0.56, h=0.72, d=0.46, category='mid',
        drivers=[('driver12', 0.0, 0.50)],
        braced_ports=dict(x=0.0, z=0.20, w=0.40, h=0.26),
        corners=True, side_handles=False,
    ),
    # single round gold horn (reference A: green cabs with one round horn)
    'tweeter_r': dict(
        w=0.44, h=0.34, d=0.30, category='top',
        drivers=[('horn_round', 0.0, 0.17)],
        corners=False, stripes=False,
    ),
    # bullet tweeter pair on a dark plate (reference A centre-top)
    'bullet_cab': dict(
        w=0.50, h=0.24, d=0.30, category='top',
        drivers=[('bullet', -0.115, 0.12), ('bullet', 0.115, 0.12)],
        corners=False, stripes=False,
    ),
    # banner horn (reference A centre: wide rectangular horn on red)
    'hornbanner': dict(
        w=0.56, h=0.30, d=0.36, category='top',
        drivers=[('horn_sm', 0.0, 0.15)],
        corners=False, stripes=False,
    ),
}

# Stack presets (bottom → top)
# Stack presets (bottom → top).  A level is either a kind id, or a list of
# (kind, x_offset) for multi-cabinet rows (twin subs etc.).  `schemes` is the
# per-level/per-cabinet colour scheme list used by the default look.
STACKS = {
    'soundsystem': [
        ('sub18', 0), ('kick15', 0), ('mid15', 0), ('top12', 0), ('horncab', 0), ('tweeter', 0),
    ],
    'dub': [
        ('sub18', 0), ('scoop', 0), ('kick15', 0), ('mid15', 0), ('top12', 0), ('horncab', 0),
    ],
    'festival': [
        ('sub18', 0), ('sub18', 0), ('line', 0), ('line', 0), ('line', 0), ('tweeter', 0),
    ],
    'rasta': [
        ('sub18', 0), ('mid15', 0),
        [('mid12', -0.44), ('mid12', 0.44)],
        ('top12', 0), ('horncab', 0), ('tweeter', 0),
    ],
    'bank': [
        ('sub18', 0), ('kick15', 0), ('mid12', 0), ('top12', 0),
    ],
    'club': [
        ('kick15', 0), ('top12', 0),
    ],
    'scoop': [
        ('scoop', 0), ('mid15', 0), ('top12', 0), ('tweeter', 0),
    ],
    # Reference A tower (rasta painterly): sub → mid → twin dark mids → top cluster
    'yard': [
        ('sub18', 0), ('mid15', 0),
        [('mid12', -0.45), ('mid12', 0.45)],
        [('tweeter_r', 0.27), ('bullet_cab', -0.27)],
        [('tweeter_r', 0.27), ('hornbanner', -0.27)],
        ('tweeter', 0),
    ],
    # Reference C symmetric twin-sub stack (front view): twin scoops → 4 narrow
    # mids → horn row → 2 tweeter rows → top tweeter 4-pack
    'symmetric': [
        [('scoop', -0.60), ('scoop', 0.60)],
        [('mid_narrow', -0.87), ('mid_narrow', -0.29), ('mid_narrow', 0.29), ('mid_narrow', 0.87)],
        [('horncab', -0.48), ('horncab', 0.48)],
        [('tweeter', -0.40), ('tweeter', 0.40)],
        ('tweeter', 0),
    ],
    # Reference B comic double sub wall: twin subs → grille mids → horns → tweeters
    'wall': [
        [('kick15', -0.52), ('kick15', 0.52)],
        [('top12', -0.44), ('top12', 0.44)],
        [('line', -0.52), ('line', 0.52)],
        [('hornbanner', -0.30), ('hornbanner', 0.30)],
        [('tweeter', -0.42), ('tweeter', 0.42)],
    ],
}


def stack_levels(stack_id):
    """Normalise a stack preset → list of levels, each a list of (kind, x)."""
    out = []
    for lvl in STACKS[stack_id]:
        if isinstance(lvl, tuple):
            out.append([lvl])
        else:
            out.append(list(lvl))
    return out


def _scheme_or(scheme_id):
    return SCHEMES.get(scheme_id, SCHEMES['black'])


# ---------------------------------------------------------------------------
# Cabinet builder
# ---------------------------------------------------------------------------

def build_cabinet(kind_id, scheme_id):
    """Build one cabinet → dict(body, glow, drivers, dims, kind, scheme)."""
    K = KINDS[kind_id]
    S_scheme = _scheme_or(scheme_id)
    w, h, d = K['w'], K['h'], K['d']
    body = Solid()
    glow = Solid()

    body_col = colname(S_scheme, 'body')
    trim_col = colname(S_scheme, 'trim')

    # ---- shell (sides, back, top, bottom) behind the baffle
    body.merge(box(-w / 2, w / 2, 0.026, d, 0.0, h, body_col))
    # dark seam backing across the whole face
    body.merge(box(-w / 2 + 0.004, w / 2 - 0.004, 0.0, 0.03, 0.004, h - 0.004, C['seam']))

    # ---- colour-block baffle panels (proud by 8 mm)
    blocks, main_cx = baffle_blocks(S_scheme['layout'], w, h, S_scheme)
    for (x0, x1, z0, z1, cname) in blocks:
        body.merge(box(x0, x1, -0.008, 0.002, z0, z1, C[cname]))

    # ---- rasta diagonal flashes on amber panels
    if S_scheme['layout'] in ('amber_a', 'amber_b', 'amber_red', 'amber_green'):
        rasta_flash(body, w, h)

    # ---- thin rasta stripe row (A top cabinets)
    if K.get('stripes') and S_scheme['layout'] in ('dark', 'rasta_c'):
        stripe_row(body, -w / 2 + 0.08, w / 2 - 0.08, h - 0.075)

    # ---- ports
    for port in K.get('ports', []):
        if port[0] == 'round':
            _, px, pz, pr = port
            port_round_v2(body, px, pz, r=pr, depth=0.14)
    for (px, pz, pr) in K.get('round_ports', []):
        port_round_v2(body, px, pz, r=pr, depth=0.10, perforated=True)
    bp = K.get('braced_ports')
    if bp:
        brace_col = C[S_scheme['body']] if S_scheme['body'] in ('red', 'green', 'yellow', 'amber', 'gold') else C['yellow']
        port_braced(body, bp['x'], bp['z'], bp['w'], bp['h'], brace=brace_col)
    sp = K.get('scoop_ports')
    if sp:
        if S_scheme['layout'] == 'comic':
            frame_col, inner_col = C['green'], C['green_dk']
        elif S_scheme['layout'] in ('amber_red', 'amber_green'):
            frame_col = C[S_scheme['body']]
            inner_col = C[S_scheme['body'] + '_dk']
        else:
            frame_col, inner_col = C['amber_dk'], C['cone']
        for sx_ in sp['xs']:
            for sz_ in sp['zs']:
                port_scoop(body, sx_, sz_, sp['size'], depth=0.26, frame=frame_col, inner=inner_col)

    # ---- hardware plates (left column area)
    left_x = -w / 2 + 0.145
    if K.get('switches'):
        rocker_switch(body, left_x, h * 0.72, color=C['cream'] if S_scheme['layout'] != 'rasta_c' else C['panel_lt'])
        rocker_switch(body, left_x, h * 0.60, color=C['red_dk'])
    if K.get('knobs'):
        kx = main_cx + (w / 2 - main_cx) * 0 + 0 if False else (w / 2 - 0.16)
        knob(body, kx, h * 0.42)
        knob(body, kx, h * 0.28)
    if K.get('speakon'):
        speakon_plate(body, left_x, h * 0.36)
    if S_scheme.get('glow') or K.get('switches'):
        led_bar(glow, left_x, h * 0.50 if K.get('switches') else h * 0.45, w=0.045, h=0.010)

    # ---- panel bolts on the main panel corners
    if K.get('panel_bolts'):
        bx0, bx1 = main_cx - 0.36, main_cx + 0.36
        for bxx in (bx0, bx1):
            for bzz in (0.13, h - 0.13):
                bolt(body, bxx, bzz, y=-0.008, r=0.010)

    # ---- corner caps, handles
    if K.get('corners', True):
        corner_caps_v2(body, w, h, d, trim_col)
    if K.get('side_handles'):
        for sx in (-1, 1):
            handle_side(body, sx * w / 2, sx, d * 0.55, h * 0.56, color=trim_col)
    if K.get('top_handle'):
        handle_top(body, w, d, h, color=trim_col)

    # ---- hanging cables (side loop, A reference)
    if K.get('cables'):
        side = w / 2 + 0.02
        y = d * 0.35
        pts = [(side - 0.06, -0.015, h * 0.30), (side + 0.035, 0.02, h * 0.32),
               (side + 0.045, y * 0.5, h * 0.24), (side + 0.03, y, h * 0.10),
               (side + 0.01, y * 1.3, 0.01), (side - 0.04, y * 1.5, 0.0)]
        cable(body, pts, r=0.012, color=C['yellow'])
        pts2 = [(side - 0.06, -0.015, h * 0.26), (side + 0.028, 0.03, h * 0.27),
                (side + 0.038, y * 0.6, h * 0.18), (side + 0.022, y * 1.05, h * 0.05),
                (side + 0.0, y * 1.35, -0.005)]
        cable(body, pts2, r=0.010, color=C['red'])

    # ---- optional LED accent strip (glow part) for glow schemes / dark cabs
    if S_scheme.get('glow'):
        gc = C[S_scheme['glow']]
        glow.merge(box_c(0, -0.012, h - 0.045, w * 0.55, 0.008, 0.016, gc))
        glow.merge(box_c(0, -0.012, h - 0.068, w * 0.28, 0.008, 0.009, gc))

    # ---- resolve driver slots
    drivers = [(dt, (main_cx if dx == 'main' else dx), dz) for (dt, dx, dz) in K['drivers']]
    _ = _scheme_or
    return dict(body=body, glow=glow, drivers=drivers, dims=(w, h, d), kind=kind_id, scheme=scheme_id)


if __name__ == '__main__':
    import sys
    tot = 0
    for k in KINDS:
        for sc in SCHEMES:
            b = build_cabinet(k, sc)
            tot += b['body'].tri_count()
    print('cabinets', len(KINDS) * len(SCHEMES), 'avg tris', tot // (len(KINDS) * len(SCHEMES)))
    for k in KINDS:
        b = build_cabinet(k, 'rasta')
        mn, mx = b['body'].bounds()
        print(f"{k:9s} tris={b['body'].tri_count():5d} glow={b['glow'].tri_count():3d} "
              f"bounds x[{mn[0]:.2f},{mx[0]:.2f}] y[{mn[1]:.2f},{mx[1]:.2f}] z[{mn[2]:.2f},{mx[2]:.2f}] drivers={b['drivers']}")
    for (vname, bt, var) in driver_variant_list():
        dd = build_driver(bt, var)
        print(f"{vname:18s}", {k: v.tri_count() for k, v in dd.items() if v.v})
