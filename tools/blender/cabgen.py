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
    'golden':     hexcol('#e6b31e'),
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
    'steel':      hexcol('#3c3f46'),
    'chassis':    hexcol('#c9ced6'),
    'frame_grey': hexcol('#6a6f78'),
    'horn_dk':    hexcol('#22252b'),
    # --- v6 pro palette: gloss RAL-style lacquer finishes + frame materials
    'gl_red':     hexcol('#c8102e'),
    'gl_green':   hexcol('#0a7d3b'),
    'gl_blue':    hexcol('#0057b8'),
    'gl_violet':  hexcol('#5b2a9b'),
    'gl_orange':  hexcol('#e85d04'),
    'gl_teal':    hexcol('#008c95'),
    'gl_white':   hexcol('#eceff1'),
    'gl_black':   hexcol('#101114'),
    'steel2':     hexcol('#8b929c'),
    'cloth':      hexcol('#15161a'),
    'ply':        hexcol('#c8a36a'),
    'ply_dk':     hexcol('#8f6f3e'),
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
    'comic':   dict(body='panel',  layout='comic',      cap='dark',  horn_frame='green',  horn_inner='horn_dk', trim='metal_lt', glow=None, accent='#9bd13a',
                    drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'bullet': 'fromscheme'},
                    bullet_plate='frame_grey', bullet='chassis'),
    'black':   dict(body='panel',  layout='dark',       cap='dark',  horn_frame='dark',   horn_inner='dark',   trim='metal_dk', glow='led', accent='#9aa4b2'),
    'wood':    dict(body='wood',   layout='wood',       cap='gold',  horn_frame='dark',   horn_inner='dark',   trim='metal_dk', glow=None,   accent='#c98f1c'),
    'ice':     dict(body='navy',   layout='ice',        cap='white', horn_frame='dark',   horn_inner='ice_dk', trim='metal_dk', glow='ice',  accent='#4fc3ff'),
    'mono':    dict(body='black',  layout='mono',       cap='white', horn_frame='dark',   horn_inner='dark',   trim='metal_lt', glow=None,   accent='#e6e6e6'),
    'yard_r':  dict(body='red',    layout='amber_red',  cap='white',  horn_frame='gold',   horn_inner='amber',  trim='metal', glow=None,    accent='#b3261e'),
    'yard_g':  dict(body='green',  layout='amber_green',cap='white',  horn_frame='gold',   horn_inner='amber',  trim='metal', glow=None,    accent='#2f7d3f'),
    'yard_k':  dict(body='black',  layout='amber_k',    cap='gold',  horn_frame='dark',   horn_inner='dark',   trim='metal_dk', glow=None, accent='#e0a81e'),
    'yard_m':  dict(body='green',  layout='yard_m',     cap='gold',  horn_frame='yellow', horn_inner='green',  trim='metal', glow=None,    accent='#2f7d3f',
                    controls_right=True, horn_band=True),
    'blacktop': dict(body='black', layout='black_c',    cap='gold',  horn_frame='yellow', horn_inner='amber',  trim='metal', glow=None,    accent='#e6b31e',
                     controls_right=True),
    'top_r':   dict(body='red',    layout='plain',      cap='gold',  horn_frame='red',    horn_inner='green',  trim='metal', glow=None,    accent='#b3261e',
                    drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'gold'}),
    'top_g':   dict(body='green',  layout='plain',      cap='gold',  horn_frame='green',  horn_inner='amber',  trim='metal', glow=None,    accent='#2f7d3f',
                    drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'gold'}),
    'horn_r':  dict(body='red',    layout='c_horn',    cap='dark',  horn_frame='red',    horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#b3261e',
                    drv_variant={'horn': 'fromscheme'}),
    'horn_g':  dict(body='green',  layout='c_horn',    cap='dark',  horn_frame='green',  horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#2f7d3f',
                    drv_variant={'horn': 'fromscheme'}),
    'comic_sub': dict(body='black', layout='stadium', cap='white', horn_frame='green', horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#f0c020'),
    'top_c':   dict(body='frame_grey', layout='c_grey', cap='dark', horn_frame='frame_grey', horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#8f9299',
                    drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'bullet': 'fromscheme'},
                    bullet_plate='frame_grey', bullet='chassis'),
    'comic_v': dict(body='black',  layout='green_frame', cap='dark', horn_frame='green',  horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#9bd13a',
                    drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'bullet': 'fromscheme'},
                    bullet_plate='frame_grey', bullet='chassis'),
    'top_rh':  dict(body='red',    layout='plain',      cap='gold',  horn_frame='yellow', horn_inner='gold',   trim='metal', glow=None,    accent='#b3261e',
                    drv_variant={'horn': 'fromscheme'}),
    'top_k':   dict(body='black',  layout='plain',      cap='gold',  horn_frame='dark',   horn_inner='cone_lt', trim='metal', glow=None,   accent='#8f9299',
                    drv_variant={'bullet': 'fromscheme', 'horn': 'fromscheme'},
                    bullet_plate='frame_grey', bullet='chassis'),
    'comic_g': dict(body='gold',   layout='comic_g',    cap='dark',  horn_frame='green',  horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#f0c020',
                    drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'bullet': 'fromscheme'},
                    bullet_plate='frame_grey', bullet='chassis', horn_band=True),
    'comic_r': dict(body='red',    layout='comic_r',    cap='dark',  horn_frame='yellow', horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#b3261e',
                    drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'bullet': 'fromscheme'},
                    bullet_plate='frame_grey', bullet='chassis', horn_band=True),
    # ---- v6 pro schemes: gloss RAL-style lacquer, clean pro baffle ---------
    'gl_red':   dict(body='gl_red',    layout='pro_plain', cap='dark', horn_frame='gl_red',   horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#c8102e',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'gl_green': dict(body='gl_green',  layout='pro_plain', cap='dark', horn_frame='gl_green', horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#0a7d3b',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'gl_blue':  dict(body='gl_blue',   layout='pro_plain', cap='dark', horn_frame='gl_blue',  horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#0057b8',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'gl_violet': dict(body='gl_violet', layout='pro_plain', cap='dark', horn_frame='gl_violet', horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#5b2a9b',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'gl_orange': dict(body='gl_orange', layout='pro_plain', cap='dark', horn_frame='gl_orange', horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#e85d04',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'gl_teal':  dict(body='gl_teal',   layout='pro_plain', cap='dark', horn_frame='gl_teal',  horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#008c95',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'gl_white': dict(body='gl_white',  layout='pro_plain', cap='dark', horn_frame='gl_white', horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#eceff1',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'gl_black': dict(body='gl_black',  layout='pro_plain', cap='gold', horn_frame='gl_black', horn_inner='cone_lt', trim='metal_lt', glow='led', accent='#9aa4b2',
                     finish='gloss', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
    'steel':    dict(body='steel2',    layout='pro_plain', cap='dark', horn_frame='steel2',  horn_inner='horn_dk', trim='metal_dk', glow=None, accent='#8b929c',
                     finish='steel', drv_variant={'horn': 'fromscheme', 'tweet': 'fromscheme', 'roundhorn': 'fromscheme', 'conehorn': 'fromscheme', 'bullet': 'fromscheme'},
                     bullet_plate='frame_grey', bullet='chassis'),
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


def cut_rect(rect, hole):
    """Subtract an axis-aligned hole rect from rect → list of remaining rects."""
    x0, x1, z0, z1 = rect
    hx0, hx1, hz0, hz1 = hole
    if x1 <= hx0 or x0 >= hx1 or z1 <= hz0 or z0 >= hz1:
        return [rect]
    out = []
    if z0 < hz0:
        out.append((x0, x1, z0, min(z1, hz0)))
    if z1 > hz1:
        out.append((x0, x1, max(z0, hz1), z1))
    mz0, mz1 = max(z0, hz0), min(z1, hz1)
    if x0 < hx0 and mz1 > mz0:
        out.append((x0, min(x1, hx0), mz0, mz1))
    if x1 > hx1 and mz1 > mz0:
        out.append((max(x0, hx1), x1, mz0, mz1))
    return [r for r in out if r[1] - r[0] > 1e-4 and r[3] - r[2] > 1e-4]


def ring_circle_square(S, cx, cz, r, half, y, color, segs=16):
    """Flat ring from a circle out to its bounding square (panel colour fill)."""
    for i in range(segs):
        a0 = 2 * math.pi * i / segs
        a1 = 2 * math.pi * (i + 1) / segs
        c0, s0 = math.cos(a0), math.sin(a0)
        c1, s1 = math.cos(a1), math.sin(a1)
        t0 = half / max(abs(c0), abs(s0))
        t1 = half / max(abs(c1), abs(s1))
        quad = [(cx + c0 * t0, cz + s0 * t0), (cx + c1 * t1, cz + s1 * t1),
                (cx + c1 * r, cz + s1 * r), (cx + c0 * r, cz + s0 * r)]
        S.merge(poly_prism(quad, y - 0.003, y, C[color]))


def driver_cutout(base_type):
    """Baffle opening for a driver → ('circle', r) or ('rect', w, h)."""
    spec = DRIVERS[base_type]
    k = spec['kind']
    if k == 'round':
        return ('circle', spec['r'] * 0.95)
    if k == 'bullet':
        return ('circle', spec['r'] * 1.34)
    if k == 'horn':
        return ('rect', spec['w'] - 2 * spec['lip'], spec['h'] - 2 * spec['lip'])
    if k == 'roundhorn':
        return ('circle', spec['r'] * 1.02)
    if k == 'conehorn':
        return ('circle', spec['r'] * 1.20)
    return None


def baffle_blocks(layout, w, h, scheme=None):
    """Return (blocks, main_cx) — blocks covering the baffle + centre x of the
    main driver panel (so the driver sits in the big panel, not on a seam)."""
    out = []
    body_c = (scheme or {}).get('body', 'black')
    # --- ref C subs: amber face with red/green border columns + rasta flashes
    if layout in ('amber_red', 'amber_green'):
        # ref C subs: amber driver field with a yellow horizontal band, 2x2
        # braced port bay in the side colour below, coloured frame + corners
        side_c = 'red' if layout == 'amber_red' else 'green'
        b = w * 0.075
        t = 0.040
        zb = h * 0.55          # port bay top
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, side_c))
        # inner amber field (above the port bay)
        out.append((-w / 2 + b, w / 2 - b, zb + t, h - t, 'amber'))
        # yellow horizontal band across the amber field
        out.append((-w / 2 + b, w / 2 - b, h * 0.60, h * 0.70, 'yellow'))
        # dark port bay below
        out.append((-w / 2 + b, w / 2 - b, GAP / 2 + t, zb, 'black2'))
        return out, 0.0

    # --- ref C dark twin-subs: amber centre, red/green outer columns, black sides
    if layout == 'amber_k':
        b = w * 0.085
        side_c = 'black' if (int(w * 100) // 3) % 2 == 0 else 'panel'
        out.append((-w / 2 + GAP / 2, -w / 2 + b, GAP / 2, h - GAP / 2, side_c))
        out.append((w / 2 - b, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, side_c))
        t = 0.045
        out.append((-w / 2 + b + GAP / 2, w / 2 - b - GAP / 2, h - t, h - GAP / 2, 'yellow'))
        out.append((-w / 2 + b + GAP / 2, w / 2 - b - GAP / 2, GAP / 2, GAP / 2 + t, 'yellow'))
        out.append((-w / 2 + b + GAP / 2, w / 2 - b - GAP / 2, GAP / 2 + t + GAP / 2, h - t - GAP / 2, 'amber_dk'))
        return out, 0.0

    # --- ref B mids: one yellow panel, green border, ring in the body colour
    if layout == 'green_frame':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'green'))
        b = 0.040
        out.append((-w / 2 + b, w / 2 - b, b, h - b, 'yellow'))
        return out, 0.0

    # --- ref B stadium subs: yellow face, green border
    if layout == 'stadium':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'green'))
        b = 0.045
        out.append((-w / 2 + b, w / 2 - b, b, h - b, 'yellow'))
        return out, 0.0

    # --- ref C grey horn rows: dark grey face, rasta vertical stripes at both ends
    if layout == 'c_grey':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'frame_grey'))
        for sx in (-1, 1):
            x0 = (w / 2 - 0.075) if sx > 0 else (-w / 2 + 0.045)
            for i, cc in enumerate(('green', 'yellow', 'red')):
                out.append((x0 + i * 0.016, x0 + (i + 1) * 0.016 - 0.004, GAP / 2, h - GAP / 2, cc))
        return out, 0.0

    # --- ref C red/green square horns: body-colour face, rasta stripes at the edges
    if layout == 'c_horn':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, body_c))
        for sx in (-1, 1):
            x0 = (w / 2 - 0.085) if sx > 0 else (-w / 2 + 0.050)
            for i, cc in enumerate(('green', 'yellow', 'red')):
                out.append((x0 + i * 0.018, x0 + (i + 1) * 0.018 - 0.004, GAP / 2, h - GAP / 2, cc))
        return out, 0.0

    # --- pro baffle: clean full-face lacquer with a slim trim band at the top
    if layout == 'pro_plain':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, body_c))
        return out, 0.0

    # --- plain face (top cabs: face = body colour, drivers only)
    if layout == 'plain':
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, body_c))
        return out, 0.0

    # --- ref A top cabs: black face, yellow top band, thin red line, rasta
    #     vertical stripes + dark control column on the right
    if layout == 'black_c':
        cw = 0.17
        out.append((-w / 2 + GAP / 2, w / 2 - cw - GAP / 2, GAP / 2, h - GAP / 2, 'black2'))
        out.append((-w / 2 + GAP / 2, w / 2 - cw - GAP / 2, h - 0.055, h - GAP / 2, 'yellow'))
        out.append((w / 2 - cw, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'panel_lt'))
        out.append((w / 2 - cw - 0.058, w / 2 - cw - 0.040, GAP / 2, h - GAP / 2, 'green'))
        out.append((w / 2 - cw - 0.040, w / 2 - cw - 0.022, GAP / 2, h - GAP / 2, 'yellow'))
        out.append((w / 2 - cw - 0.022, w / 2 - cw - 0.004, GAP / 2, h - GAP / 2, 'red'))
        return out, -0.06

    # --- ref A mid: green main panel, yellow top band, black control column right
    if layout == 'yard_m':
        cw = 0.17
        eg = 0.06
        mx1 = w / 2 - cw - eg
        out.append((-w / 2 + GAP / 2, mx1 - GAP / 2, GAP / 2, h - GAP / 2, 'green'))
        out.append((-w / 2 + GAP / 2, mx1 - GAP / 2, h - 0.06, h - GAP / 2, 'yellow'))
        # yellow/red vertical stripes between main field and control column
        out.append((mx1, mx1 + 0.030, GAP / 2, h - GAP / 2, 'yellow'))
        out.append((mx1 + 0.030, mx1 + 0.048, GAP / 2, h - GAP / 2, 'red'))
        out.append((w / 2 - cw - eg, w / 2 - cw, GAP / 2, h - GAP / 2, 'black2'))
        # yellow outer edge band on the right of the control column
        out.append((w / 2 - eg, w / 2 - GAP / 2, GAP / 2, h - GAP / 2, 'yellow'))
        return out, -0.11

    # --- ref B halo mids: yellow panel with a coloured frame + dark base w/ ports
    if layout in ('comic_g', 'comic_r'):
        fr = 'green' if layout == 'comic_g' else 'red'
        t = 0.05
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, h - t, h - GAP / 2, fr))
        out.append((-w / 2 + GAP / 2, w / 2 - GAP / 2, GAP / 2, GAP / 2 + t, fr))
        out.append((-w / 2 + GAP / 2, -w / 2 + t, GAP / 2 + t + GAP / 2, h - t - GAP / 2, fr))
        out.append((w / 2 - t, w / 2 - GAP / 2, GAP / 2 + t + GAP / 2, h - t - GAP / 2, fr))
        out.append((-w / 2 + t + GAP / 2, w / 2 - t - GAP / 2, GAP / 2 + t + GAP / 2, h * 0.52, 'yellow'))
        out.append((-w / 2 + t + GAP / 2, w / 2 - t - GAP / 2, h * 0.52 + GAP / 2, h - t - GAP / 2, 'black2'))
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
        if layout == 'rasta_a':   # A reference: red left, green strip, golden main
            left, strip, main, top, bot = 'red', 'green', 'golden', 'green', 'green'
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


def feet(S, w, h, d, size=0.075, color=None):
    """Rubber cabinet feet (black pucks) under the bottom edge (ref A)."""
    c = color or C['rubber']
    for sx in (-1, 1):
        for sy in (0.14, d - 0.14):
            S.merge(cylinder_z(size * 0.5, -0.024, 0.002, 8, c, False)
                    .transformed((sx * (w / 2 - 0.13), sy, 0.0)))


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


def rasta_flash(S, w, h, y=-0.010, corners=True):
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
    'driver18': dict(kind='round', r=0.245, depth=0.115, ears=0.20, segs=18),
    'driver15': dict(kind='round', r=0.205, depth=0.10, ears=0.20, segs=16),
    'driver12': dict(kind='round', r=0.165, depth=0.085, ears=0.20, segs=14),
    'driver10': dict(kind='round', r=0.130, depth=0.070, ears=0.20, segs=12),
    'bullet':   dict(kind='bullet', r=0.045, depth=0.04, segs=10),
    'horn_sm':  dict(kind='horn', w=0.44, h=0.15, depth=0.18, throat=0.32, segs=0, lip=0.026),
    'horn_md':  dict(kind='horn', w=0.26, h=0.235, depth=0.20, throat=0.30, segs=0, lip=0.026),
    'horn_lg':  dict(kind='horn', w=0.70, h=0.30, depth=0.30, throat=0.30, segs=0, lip=0.030),
    'horn_tweet': dict(kind='horn', w=0.15, h=0.15, depth=0.13, throat=0.26, segs=0, lip=0.022, tweet=True),
    'horn_round': dict(kind='roundhorn', r=0.115, depth=0.14, segs=14),
    # big square horn (ref C red/green horn cabs)
    'horn_sq':  dict(kind='horn', w=0.60, h=0.42, depth=0.24, throat=0.30, segs=0, lip=0.030),
    # chrome capsule tweeter (ref B: silver dome in a ring)
    'capsule':  dict(kind='bullet', r=0.062, depth=0.04, segs=12),
    # square horn cell for horn rows (ref C: dark frame, deep throat)
    'horn_cell': dict(kind='horn', w=0.30, h=0.26, depth=0.11, throat=0.24, segs=0, lip=0.024),
    # ---- v6 pro drivers -----------------------------------------------------
    # 21" subwoofer cone
    'driver21': dict(kind='round', r=0.275, depth=0.13, ears=0.20, segs=20),
    # bass horn mouth of a horn-loaded 3-way top (Funktion-One style)
    'horn_fh':  dict(kind='horn', w=0.46, h=0.34, depth=0.26, throat=0.32, segs=0, lip=0.026),
    # 8" mid horn of a horn-loaded 3-way top
    'horn_mid8': dict(kind='horn', w=0.26, h=0.22, depth=0.16, throat=0.28, segs=0, lip=0.022),
    # vertical slot horn mouth of a folded bass stack (Hyperfold style)
    'horn_hf':  dict(kind='horn', w=0.34, h=0.54, depth=0.30, throat=0.38, segs=0, lip=0.030),
    # sculpted conical fibreglass horns (Void Air Motion style): LF / MF / HF
    'cone_lf':  dict(kind='conehorn', r=0.175, depth=0.30, segs=18),
    'cone_mf':  dict(kind='conehorn', r=0.115, depth=0.22, segs=16),
    'cone_hf':  dict(kind='conehorn', r=0.070, depth=0.15, segs=14),
}

CAP_VARIANTS = ('gold', 'white', 'dark')
HORN_VARIANTS = ('red', 'green', 'yellow', 'dark', 'gold')

CAP_COL = {'gold': 'gold', 'white': 'white', 'dark': 'cone_lt'}
HORN_FRAME_COL = {'red': 'red', 'green': 'green', 'yellow': 'yellow', 'dark': 'panel', 'gold': 'gold',
                  'blue': 'gl_blue', 'white': 'gl_white', 'violet': 'gl_violet', 'orange': 'gl_orange',
                  'teal': 'gl_teal', 'steel': 'steel2'}


def driver_variant_list():
    """All (variant_name, base_type, variant) tuples to export."""
    out = []
    for t, spec in DRIVERS.items():
        if spec['kind'] == 'round':
            for cap in CAP_VARIANTS + ('fromscheme',):
                out.append((f'{t}_{cap}', t, cap))
        elif spec['kind'] == 'horn':
            for hf in HORN_VARIANTS + ('fromscheme',):
                out.append((f'{t}_{hf}', t, hf))
        elif spec['kind'] == 'bullet':
            for cap in ('gold', 'dark', 'fromscheme'):
                out.append((f'{t}_{cap}', t, cap))
        elif spec['kind'] == 'roundhorn':
            for hf in ('red', 'green', 'yellow', 'gold', 'dark', 'fromscheme'):
                out.append((f'{t}_{hf}', t, hf))
        elif spec['kind'] == 'conehorn':
            for hf in ('red', 'green', 'yellow', 'blue', 'dark', 'fromscheme'):
                out.append((f'{t}_{hf}', t, hf))
    return out


def driver_ctx(scheme):
    """Context passed to build_driver for variant 'fromscheme'."""
    hf = scheme.get('horn_frame', 'dark')
    hi = scheme.get('horn_inner', 'cone_lt')
    return dict(
        cap=scheme.get('cap', 'gold'),
        horn_frame=hf,
        horn_inner=hi,
        bullet_plate=scheme.get('bullet_plate', 'panel'),
        bullet=scheme.get('bullet', 'cone_lt'),
    )


def driver_variant_for(slot_type, scheme):
    """Resolve the variant for a driver slot under a scheme.

    Schemes can override the look per base type:
      drv_variant = {'round': 'gold', 'horn': 'fromscheme', 'roundhorn': 'red',
                     'bullet': 'gold', 'tweet': 'chrome'}
    A horn/bullet variant of 'fromscheme' means "use horn_frame / horn_inner".
    """
    spec = DRIVERS[slot_type]
    k = spec['kind']
    ov = scheme.get('drv_variant') or {}
    key = 'tweet' if slot_type == 'horn_tweet' else k
    if key in ov:
        return ov[key]
    if k == 'round':
        return scheme.get('cap', 'gold')
    if k == 'horn':
        return scheme.get('horn_frame', 'dark')
    if k == 'bullet':
        return 'gold' if scheme.get('cap') == 'gold' else 'dark'
    if k == 'roundhorn':
        return scheme.get('horn_frame', 'red')
    if k == 'conehorn':
        if 'conehorn' in ov:
            return ov['conehorn']
        # conehorns take the scheme's horn_frame colour; exported variants only
        # cover the four gloss colours, everything else uses 'fromscheme'.
        hf = scheme.get('horn_frame', 'red')
        return hf if hf in ('red', 'green', 'yellow', 'blue') else 'fromscheme'
    return 'dark'


def driver_glb_name(slot_type, scheme):
    return f'{slot_type}_{driver_variant_for(slot_type, scheme)}'


# ---------------------------------------------------------------------------
# Driver geometry (local frame: +Z out of the baffle, centred, z=0 mounting plane)
# ---------------------------------------------------------------------------

def build_driver(base_type, variant, horns=None):
    """Returns dict of Solids: frame, cone, cap (parts that exist).

    `horns` = optional (frame_col, inner_col) pair used for variant 'fromscheme'.
    """
    scheme_cap_col = (horns or {}).get('cap') if isinstance(horns, dict) else None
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
        if variant == 'fromscheme':
            cap_col = C[scheme_cap_col or 'white']
        else:
            cap_col = C[CAP_COL.get(variant, 'gold')]
        cap.merge(sphere_cap_z(cap_r, 0.0, cap_r * 0.62, segs, 4, cap_col, True)
                  .transformed((0, 0, -depth + 0.030)))
        cap.merge(annulus_z(cap_r * 0.98, cap_r * 1.10, -depth + 0.026, -depth + 0.033, segs, C['cone_lt'], True))
        return out

    if kind == 'bullet':
        r = spec['r']
        segs = spec['segs']
        # round mini-horn: faceplate ring + flared throat + dome
        if variant == 'fromscheme' and isinstance(horns, dict):
            plate_col = C[horns.get('bullet_plate', 'panel')]
            bullet_col = C[horns.get('bullet', 'dark')]
            flare_col = C[horns.get('horn_inner', 'cone_lt')]
        else:
            plate_col = C['frame_grey'] if variant == 'gold' else C['panel']
            bullet_col = C['chassis'] if variant == 'gold' else C['cone_lt']
            flare_col = C['steel'] if variant == 'gold' else C['cone_lt']
        frame.merge(annulus_z(r * 1.35, r * 1.9, 0.0, 0.012, segs, plate_col, True))
        flare = revolve([(r * 1.3, 0.010), (r * 0.62, -0.035), (r * 0.55, -0.035), (r * 1.22, 0.012)], segs, flare_col, True)
        frame.merge(flare)
        frame.merge(cylinder_z(r * 0.62, -0.05, -0.03, segs, C['port'], False))
        cap.merge(sphere_cap_z(r * 0.52, 0.0, r * 0.42, segs, 3, bullet_col, True).transformed((0, 0, -0.040)))
        return out

    if kind == 'horn':
        w, h, depth, throat, lip = spec['w'], spec['h'], spec['depth'], spec['throat'], spec['lip']
        if variant == 'fromscheme' and isinstance(horns, dict):
            fcol = C[horns.get('horn_frame', 'dark')]
            icol = C[horns.get('horn_inner', 'cone_lt')]
        else:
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
        elif variant == 'fromscheme' and isinstance(horns, dict):
            bcol = C[horns.get('bullet', 'cone_lt')]
        else:
            bcol = C['cone_lt'] if variant == 'dark' else C['panel']
        cap.merge(sphere_cap_z(min(tw, th) * 0.9, 0.0, min(tw, th) * 0.55, 8, 3, bcol, True)
                  .transformed((0, 0, z1 - depth - 0.002)))
        return out

    if kind == 'conehorn':
        # sculpted conical fibreglass horn (Void Air Motion style): gloss rolled
        # mouth lip, deep smooth cone, phase-plug bullet.  Visible from every
        # side because the horn body doubles as the driver housing.
        R = spec['r']
        segs = spec['segs']
        depth = spec['depth']
        if variant == 'fromscheme' and isinstance(horns, dict):
            fcol = C[horns.get('horn_frame', 'red')]
            icol = C[horns.get('horn_inner', 'horn_dk')]
        else:
            fcol = C[HORN_FRAME_COL.get(variant, 'red')]
            icol = C['horn_dk'] if variant != 'white' else C['cone_lt']
            _gl = {'red': 'gl_red', 'green': 'gl_green', 'yellow': 'yellow',
                   'blue': 'gl_blue', 'violet': 'gl_violet', 'orange': 'gl_orange',
                   'teal': 'gl_teal', 'white': 'gl_white', 'steel': 'steel2'}
            if variant in _gl:
                # gloss finish: bright inner cone, same gloss
                fcol = C[_gl[variant]]
                icol = C[_gl[variant]]
        # rolled mouth lip (annulus torus-ish) at z = 0
        frame.merge(annulus_z(R * 0.99, R * 1.16, -0.006, 0.028, segs, fcol, True))
        frame.merge(torus_z(R * 1.08, R * 0.075, segs, 6, fcol, True).transformed((0, 0, 0.028)))
        # inner horn cone surface (mouth -> throat) + thickness return
        fl = revolve([(R * 0.99, 0.020), (R * 0.90, -0.01), (R * 0.50, -depth * 0.62),
                      (R * 0.24, -depth), (R * 0.20, -depth),
                      (R * 0.46, -depth * 0.60), (R * 0.86, -0.02), (R * 0.95, 0.0)],
                     segs, icol, True)
        frame.merge(fl)
        # outer shell (gloss housing behind the lip, slightly smaller)
        frame.merge(revolve([(R * 1.02, 0.004), (R * 0.82, -depth * 0.45), (R * 0.40, -depth * 1.02),
                             (R * 0.26, -depth * 1.02), (R * 0.80, -depth * 0.40), (R * 1.04, 0.02)],
                            segs, fcol, True))
        # dark throat + bullet
        frame.merge(cylinder_z(R * 0.26, -depth - 0.01, -depth + 0.02, segs, C['port'], False))
        cap.merge(sphere_cap_z(R * 0.20, 0.0, R * 0.26, 8, 3, C['cone_lt'], True)
                  .transformed((0, 0, -depth + 0.028)))
        # 6 mounting bolts around the lip (Void-style exposed bolts)
        for k in range(6):
            ang = math.radians(60 * k + 30)
            bx, bz = math.cos(ang) * R * 1.085, math.sin(ang) * R * 1.085
            frame.merge(cylinder_z(0.007, 0.026, 0.040, 5, C['metal_lt'], False).transformed((bx, bz, 0.0)))
        return out

    if kind == 'roundhorn':
        # round flared horn (gold / coloured inner) with a dark bullet in the centre
        R = spec['r']
        segs = spec['segs']
        depth = spec['depth']
        if variant == 'fromscheme' and isinstance(horns, dict):
            fcol = C[horns.get('horn_frame', 'red')]
            icol = C[horns.get('horn_inner', 'amber')]
        else:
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
        braced_ports=dict(x=0.0, z=0.21, w=0.86, h=0.32, grid=2),
        corners=True, side_handles=True, top_handle=True,
        panel_bolts=True,
    ),
    'mid15': dict(
        w=0.90, h=0.78, d=0.56, category='mid',
        drivers=[('driver15', 'main', 0.40), ('bullet', 0.29, 0.63)],
        corners=True, side_handles=True, knobs=True, switches=True,
        stripes=True,
    ),
    'mid12': dict(
        w=0.84, h=0.58, d=0.50, category='mid',
        drivers=[('driver12', 'main', 0.32), ('bullet', 0.27, 0.47)],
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
    # ref C big square horn cab (red or green, rasta stripes at the edges)
    'hornbig': dict(
        w=0.78, h=0.50, d=0.46, category='top',
        drivers=[('horn_sq', 0.0, 0.25)],
        corners=True, side_handles=True,
    ),
    # ref B mid: two stacked 12" drivers in one tall yellow panel (green border)
    'mid_duo': dict(
        w=0.62, h=0.84, d=0.46, category='mid',
        drivers=[('driver12', 0.0, 0.59), ('driver12', 0.0, 0.25)],
        corners=True, side_handles=False, panel_bolts=False,
    ),
    # ref B stadium sub: 18" in a yellow face with green border
    'sub2x2': dict(
        w=1.10, h=0.98, d=0.86, category='sub',
        drivers=[('driver18', 0.0, 0.62)],
        corners=True, side_handles=True, panel_bolts=False,
    ),
    # ref A top: twin square horns in one cab (red frame, green throats)
    'hornpair': dict(
        w=0.62, h=0.32, d=0.34, category='top',
        drivers=[('horn_md', -0.15, 0.16), ('horn_md', 0.15, 0.16)],
        corners=False, stripes=False,
    ),
    # ref B: 3 chrome capsule tweeters in a row
    'tweeter_c': dict(
        w=0.66, h=0.22, d=0.26, category='top',
        drivers=[('capsule', -0.20, 0.11), ('capsule', 0.0, 0.11), ('capsule', 0.20, 0.11)],
        corners=False, stripes=False,
    ),
    # ref C: row of 3 square horn cells in a dark frame
    'hornrow': dict(
        w=1.02, h=0.32, d=0.36, category='top',
        drivers=[('horn_cell', -0.33, 0.16), ('horn_cell', 0.0, 0.16), ('horn_cell', 0.33, 0.16)],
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
    # ===== v6 professional designs (Funktion-One / Void Acoustics studies) =====
    # Horn-loaded 3-way full-range top (Res 2 study): bass horn low, mid horn +
    # HF horn above, tall narrow lacquered cabinet.
    'pro_top': dict(
        w=0.60, h=1.14, d=0.62, category='top',
        drivers=[('horn_fh', 0.0, 0.36), ('horn_mid8', 0.0, 0.80), ('horn_tweet', 0.0, 1.00)],
        corners=True, side_handles=True, top_handle=False, panel_bolts=False,
        pro=True, steel_grille=False,
    ),
    # Horn-loaded bass/mid cabinet (F-series study): one big mouth, short box.
    'pro_mid': dict(
        w=0.74, h=0.64, d=0.60, category='mid',
        drivers=[('horn_fh', 0.0, 0.32)],
        corners=True, side_handles=True, pro=True,
    ),
    # Skeleton-frame 3-way top with sculpted conical fibreglass horns
    # (Void Air Motion study): no box — gloss horns bolted to a steel frame.
    'air_top': dict(
        w=0.64, h=1.36, d=0.40, category='top',
        drivers=[('cone_lf', 0.0, 0.42), ('cone_mf', 0.0, 0.86), ('cone_hf', 0.0, 1.15)],
        corners=False, side_handles=False, top_handle=False, panel_bolts=False,
        skeleton=True, pro=True, feet=False,
    ),
    # Dual 15" bass cabinet for the Air Motion stack (open steel frame look).
    'air_bass': dict(
        w=1.12, h=0.74, d=0.64, category='sub',
        drivers=[('driver15', -0.29, 0.40), ('driver15', 0.29, 0.40)],
        round_ports=[(-0.29, 0.12, 0.055), (0.29, 0.12, 0.055)],
        corners=True, side_handles=True, top_handle=True, pro=True,
    ),
    # Folded horn bass with two vertical slot mouths (Hyperfold study).
    'hyperfold': dict(
        w=1.16, h=0.96, d=0.92, category='sub',
        drivers=[('horn_hf', -0.28, 0.50), ('horn_hf', 0.28, 0.50)],
        corners=True, side_handles=True, top_handle=True, panel_bolts=False,
        pro=True, feet=True,
    ),
    # Single 21" hybrid sub (Incubus Sub study): huge cone, twin big ports.
    'sub21': dict(
        w=1.06, h=1.04, d=0.94, category='sub',
        drivers=[('driver21', 0.0, 0.62)],
        ports=[('round', -0.32, 0.18, 0.085), ('round', 0.32, 0.18, 0.085)],
        corners=True, side_handles=True, top_handle=True, pro=True,
    ),
    # Flat panel line-array element (small vertical curvature implied by stacking).
    'line_pro': dict(
        w=1.04, h=0.36, d=0.54, category='line',
        drivers=[('driver10', -0.27, 0.18), ('driver10', 0.0, 0.18), ('driver10', 0.27, 0.18)],
        corners=True, side_handles=True, pro=True,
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
    # Reference A tower (painterly): rasta sub → green mid → 2 black top cabs →
    # green round-horn + black bullet cab row → red banner + round horns →
    # 4 red twin-horn boxes on top
    'yard': [
        ('sub18', 0),
        ('mid15', 0),
        [('top12', -0.43), ('top12', 0.43)],
        [('tweeter_r', -0.50), ('bullet_cab', 0.0), ('tweeter_r', 0.50)],
        [('tweeter_r', -0.50), ('hornbanner', 0.0), ('tweeter_r', 0.50)],
        [('hornpair', -0.33), ('hornpair', 0.33)],
    ],
    # Reference C symmetric twin-sub wall (front view): twin amber subs with
    # 2x2 braced port bays (red/green) → 4 narrow mids (red/grn/grn/red) →
    # red/green square horns → grey horn rows with rasta stripes → grey caps
    'symmetric': [
        [('scoop', -0.62, 'yard_r'), ('scoop', 0.62, 'yard_g')],
        [('mid_narrow', -0.87, 'yard_r'), ('mid_narrow', -0.29, 'yard_g'),
         ('mid_narrow', 0.29, 'yard_g'), ('mid_narrow', 0.87, 'yard_r')],
        [('hornbig', -0.40, 'horn_r'), ('hornbig', 0.40, 'horn_g')],
        [('hornrow', -0.53, 'top_c'), ('hornrow', 0.53, 'top_c')],
        [('tweeter', -0.43, 'top_c'), ('tweeter', 0.43, 'top_c')],
        ('tweeter', 0, 'top_c'),
    ],
    # Reference B comic wall: twin stadium subs → 2x2 duo mids (red/green) →
    # horn rows → capsule rows → red top caps
    # v6 pro towers ---------------------------------------------------------
    'pro': [
        ('sub18', 0, 'gl_black'), ('pro_mid', 0, 'gl_black'), ('pro_top', 0, 'gl_black'),
    ],
    'pro_stack': [
        [('sub21', -0.60, 'gl_black'), ('sub21', 0.60, 'gl_black')],
        ('hyperfold', 0, 'gl_black'), ('pro_mid', 0, 'gl_black'), ('pro_top', 0, 'gl_black'),
    ],
    'air': [
        ('air_bass', 0, 'gl_violet'), ('air_top', 0, 'gl_violet'),
    ],
    'air_stack': [
        ('sub21', 0, 'gl_violet'), ('hyperfold', 0, 'gl_violet'),
        ('air_bass', 0, 'gl_violet'), ('air_top', 0, 'gl_violet'), ('air_top', 0, 'gl_violet'),
    ],
    'festival_pro': [
        [('sub21', -0.60, 'gl_orange'), ('sub21', 0.60, 'gl_orange')],
        ('hyperfold', 0, 'gl_orange'),
        ('line_pro', 0, 'gl_orange'), ('line_pro', 0, 'gl_orange'), ('line_pro', 0, 'gl_orange'),
        ('line_pro', 0, 'gl_orange'),
    ],
    'wall': [
        [('sub2x2', -0.62, 'comic_sub'), ('sub2x2', 0.62, 'comic_sub')],
        [('mid_duo', -0.33, 'comic_v'), ('mid_duo', 0.33, 'comic_v')],
        [('hornbanner', -0.34, 'comic_r'), ('hornbanner', 0.34, 'comic_g')],
        [('tweeter_c', -0.36, 'comic_g'), ('tweeter_c', 0.36, 'comic_v')],
        [('tweeter', -0.43, 'top_r'), ('tweeter', 0.43, 'top_r')],
    ],
}


# Per-stack colour scheme overrides (kind -> scheme id).  Anything not listed
# falls back to assemble.DEFAULT_SCHEMES / the runtime default.
STACK_SCHEMES = {
    'wall': dict(sub2x2='comic_sub', mid_duo='comic_v', hornbanner='comic_r',
                 tweeter_c='comic_g', tweeter='top_r'),
    'symmetric': dict(scoop='yard_r', mid_narrow='yard_r', hornbig='horn_r',
                      hornrow='top_c', tweeter='top_c'),
    'yard': dict(sub18='rasta', mid15='yard_m', top12='blacktop', tweeter_r='top_g',
                 bullet_cab='top_k', hornbanner='top_rh', hornpair='top_r'),
    'soundsystem': dict(sub18='rasta', kick15='gold', mid15='yard_m', top12='black',
                        horncab='black', tweeter='black'),
    'scoop': dict(scoop='yard_k', mid15='yard_m', top12='black', tweeter='black'),
    'dub': dict(sub18='rasta', scoop='yard_k', kick15='gold', mid15='yard_m',
                top12='black', horncab='black'),
    'rasta': dict(sub18='rasta', mid15='yard_m', mid12='yard_m', top12='black',
                  horncab='black', tweeter='black'),
    'festival': dict(sub18='rasta_g', line='black', tweeter='black'),
    'bank': dict(sub18='rasta', kick15='gold', mid12='yard_m', top12='black'),
    'club': dict(kick15='gold', top12='black'),
    'pro': dict(sub18='gl_black', pro_mid='gl_black', pro_top='gl_black'),
    'pro_stack': dict(sub21='gl_black', hyperfold='gl_black', pro_mid='gl_black', pro_top='gl_black'),
    'air': dict(air_bass='gl_violet', air_top='gl_violet'),
    'air_stack': dict(sub21='gl_violet', hyperfold='gl_violet', air_bass='gl_violet', air_top='gl_violet'),
    'festival_pro': dict(sub21='gl_orange', hyperfold='gl_orange', line_pro='gl_orange'),
}


def stack_levels(stack_id):
    """Normalise a stack preset → list of levels, each a list of
    (kind, x[, scheme]) items."""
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

def skeleton_frame(S, w, h, d, drv):
    """Open steel skeleton frame for the Void-style conical-horn tops."""
    frame_c = C['steel2']
    dark_c = C['black2']
    bolt_c = C['metal_lt']
    # side rails (back half of the depth, full height)
    for sx in (-1, 1):
        x0 = sx * (w / 2 - 0.030) - 0.026
        S.merge(box(x0, x0 + 0.052, d - 0.17, d - 0.06, 0.02, h - 0.02, frame_c))
    # top + bottom rails
    S.merge(box(-w / 2, w / 2, d - 0.17, d - 0.06, h - 0.06, h, frame_c))
    S.merge(box(-w / 2, w / 2, d - 0.17, d - 0.06, 0.0, 0.06, frame_c))
    # horizontal cross braces
    for zz in (0.10, h * 0.47, h - 0.10):
        S.merge(box(-w / 2 + 0.03, w / 2 - 0.03, d - 0.145, d - 0.085, zz - 0.024, zz + 0.024, frame_c))
    # rear spine plate the horns bolt onto
    S.merge(box(-w / 2 + 0.03, w / 2 - 0.03, d - 0.085, d - 0.060, 0.02, h - 0.02, dark_c))
    # circular horn mounting bosses on the spine
    for (dt, dx, dz) in drv:
        spec = DRIVERS.get(dt, {})
        r = spec.get('r')
        if r:
            S.merge(annulus_z(r * 1.02, r * 1.22, -0.012, 0.012, 18, C['metal_dk'], True)
                    .transformed((dx or 0.0, d - 0.060, dz), rot=mat_rot_x(90)))
        else:
            spec_h = DRIVERS.get(dt, {})
            hw_, hh_ = spec_h.get('w', 0.2) / 2 + 0.02, spec_h.get('h', 0.2) / 2 + 0.02
            S.merge(box_c(dx or 0.0, d - 0.060, dz, hw_ * 2 + 0.016, 0.024, hh_ * 2 + 0.016, C['metal_dk']))
    # outrigger base plate + rubber feet
    S.merge(box(-w / 2 - 0.07, w / 2 + 0.07, 0.0, d, 0.0, 0.045, C['metal_dk']))
    for sx in (-1, 1):
        for sy in (0.10, d - 0.10):
            S.merge(box_c(sx * (w / 2 - 0.02), sy, 0.012, 0.09, 0.09, 0.024, C['rubber']))
    # exposed hex bolts on the side rails
    for sx in (-1, 1):
        for zz in (0.16, h * 0.5, h - 0.16):
            S.merge(cylinder_z(0.012, 0.0, 0.010, 6, bolt_c, False)
                    .transformed((sx * (w / 2 + 0.003), d - 0.115, zz), rot=mat_rot_y(sx * 90)))


def build_cabinet(kind_id, scheme_id):
    """Build one cabinet → dict(body, glow, drivers, dims, kind, scheme)."""
    K = KINDS[kind_id]
    S_scheme = _scheme_or(scheme_id)
    w, h, d = K['w'], K['h'], K['d']
    body = Solid()
    glow = Solid()

    body_col = colname(S_scheme, 'body')
    trim_col = colname(S_scheme, 'trim')

    drv = [(dt, None, dz) for (dt, dx, dz) in K['drivers']]

    if K.get('skeleton'):
        # ---- open steel skeleton frame (Void Air Motion study): no box — a
        # rear spine that carries the sculpted horns, two side rails, top and
        # bottom rails, cross braces and an outrigger base plate.
        main_cx = 0.0
        drv = [(dt, dx, dz) for (dt, dx, dz) in K['drivers']]
        skeleton_frame(body, w, h, d, drv)
    else:
        # ---- shell: side/top/bottom walls + back + dark inner backing (the
        # cavity is open at the front so driver cones/horn funnels are visible
        # through the baffle openings; the 8 mm gaps between colour blocks
        # read as dark seams)
        tw_ = 0.022
        body.merge(box(-w / 2, -w / 2 + tw_, 0.0, d, 0.0, h, body_col))
        body.merge(box(w / 2 - tw_, w / 2, 0.0, d, 0.0, h, body_col))
        body.merge(box(-w / 2, w / 2, 0.0, d, h - tw_, h, body_col))
        body.merge(box(-w / 2, w / 2, 0.0, d, 0.0, tw_, body_col))
        body.merge(box(-w / 2, w / 2, d - tw_, d, 0.0, h, body_col))
        body.merge(box(-w / 2 + 0.008, w / 2 - 0.008, d - 0.075, d - 0.05, 0.008, h - 0.008, C['port']))

        # ---- colour-block baffle panels (proud by 8 mm) with driver openings
        blocks, main_cx = baffle_blocks(S_scheme['layout'], w, h, S_scheme)
        drv = [(dt, (main_cx if dx == 'main' else dx), dz) for (dt, dx, dz) in K['drivers']]
        holes = []
        for (dt, dx, dz) in drv:
            co = driver_cutout(dt)
            if not co:
                continue
            if co[0] == 'circle':
                r = co[1]
                holes.append((dx - r, dx + r, dz - r, dz + r, 'circle', r, dx, dz))
            else:
                holes.append((dx - co[1] / 2, dx + co[1] / 2, dz - co[2] / 2, dz + co[2] / 2, 'rect', 0, dx, dz))
        cut_blocks = []
        for (x0, x1, z0, z1, cname) in blocks:
            pieces = [(x0, x1, z0, z1)]
            for hl in holes:
                nxt = []
                for pc in pieces:
                    nxt.extend(cut_rect(pc, hl[:4]))
                pieces = nxt
            for pc in pieces:
                cut_blocks.append((pc[0], pc[1], pc[2], pc[3], cname))
        for (x0, x1, z0, z1, cname) in cut_blocks:
            body.merge(box(x0, x1, -0.008, 0.002, z0, z1, C[cname]))
        # fill the corners between each circular opening and its bounding square
        for hl in holes:
            if hl[4] == 'circle':
                r, hx, hz = hl[5], hl[6], hl[7]
                col = None
                for (x0, x1, z0, z1, cname) in blocks:
                    if x0 <= hx <= x1 and z0 <= hz <= z1:
                        col = cname
                        break
                ring_circle_square(body, hx, hz, r * 0.99, r, -0.0078, col or 'seam')

        # ---- pro lacquer trim: a slim contrasting band under the top edge
        if S_scheme['layout'] == 'pro_plain':
            body.merge(box(-w / 2 + 0.02, w / 2 - 0.02, -0.010, -0.004, h - 0.062, h - 0.040, C['metal_dk']))
            body.merge(box(-w / 2 + 0.02, w / 2 - 0.02, -0.010, -0.004, 0.062, 0.084, C['metal_dk']))
            for sx in (-1, 1):
                body.merge(box(sx * (w / 2 - 0.030) - 0.006, sx * (w / 2 - 0.030) + 0.006,
                               -0.010, -0.004, 0.084, h - 0.062, C['metal_dk']))

    # ---- rasta diagonal flashes on amber panels
    if S_scheme['layout'] in ('amber_a', 'amber_b', 'amber_red', 'amber_green') and w >= 0.75 and h >= 0.6:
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
        if bp.get('grid') == 2:
            # 2x2 bay: four recesses separated by coloured braces (ref C subs)
            hw, hh = bp['w'] / 2, bp['h'] / 2
            gap = 0.028
            for gx in (0, 1):
                for gz in (0, 1):
                    cx = bp['x'] + (-1 if gx == 0 else 1) * (hw - bp['w'] / 4)
                    cz = bp['z'] + (-1 if gz == 0 else 1) * (hh - bp['h'] / 4)
                    body.merge(box_c(cx, -0.010, cz, bp['w'] / 2 - gap / 2, 0.010, bp['h'] / 2 - gap / 2, C['port']))
            # braces
            body.merge(box_c(bp['x'], -0.014, bp['z'], gap, 0.010, bp['h'], brace_col))
            body.merge(box_c(bp['x'], -0.014, bp['z'], bp['w'], 0.010, gap, brace_col))
        else:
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

    # ---- hardware plates (left column area; right column for ref A mids)
    left_x = (-w / 2 + 0.145) if not S_scheme.get('controls_right') else (w / 2 - 0.145)
    if K.get('switches'):
        rocker_switch(body, left_x, h * 0.72, color=C['cream'] if S_scheme['layout'] != 'rasta_c' else C['panel_lt'])
        rocker_switch(body, left_x, h * 0.60, color=C['red_dk'])
    if K.get('knobs'):
        kx = (w / 2 - 0.16) if not S_scheme.get('controls_right') else (w / 2 - 0.135)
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

    # ---- rubber feet (floor cabinets)
    if K.get('feet', True) and K.get('category') == 'sub':
        feet(body, w, h, d)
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
    drivers = drv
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
