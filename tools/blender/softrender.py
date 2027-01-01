"""Z-buffered software rasterizer (numpy) to preview Solids as PNGs.

No GPU, no Blender: used to iterate on the cabinet geometry in the sandbox and
to generate preview images in CI. Flat shading with one directional light,
gamma-corrected output, per-pixel depth test.
"""
import math
import numpy as np
from PIL import Image

from glib import face_normal


def _norm(v):
    l = math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) or 1.0
    return (v[0] / l, v[1] / l, v[2] / l)


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _lin_to_srgb_arr(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)


class Camera:
    def __init__(self, eye, target, fov_deg=35.0, up=(0, 0, 1)):
        self.eye = eye
        f = _norm(_sub(target, eye))
        r = _norm(_cross(f, up))
        u = _cross(r, f)
        self.f, self.r, self.u = f, r, u
        self.fov = math.radians(fov_deg)

    def project(self, p, w, h):
        d = _sub(p, self.eye)
        x = _dot(d, self.r)
        y = _dot(d, self.u)
        z = _dot(d, self.f)
        if z <= 0.02:
            return None
        f = (h / 2) / math.tan(self.fov / 2)
        return (w / 2 + x * f / z, h / 2 - y * f / z, z)


def render_solids(solids, out_path, size=(720, 900), eye=None, target=None, fov=35.0,
                  bg=(0.93, 0.93, 0.89), light=(0.45, -0.7, 0.55), ssaa=2):
    """solids: list of Solid or (Solid, emissive_bool)."""
    W, H = size[0] * ssaa, size[1] * ssaa
    color = np.empty((H, W, 3), dtype=np.float32)
    color[:] = np.array(bg, dtype=np.float32)
    zbuf = np.full((H, W), np.inf, dtype=np.float32)

    if eye is None:
        eye = (2.3, -4.2, 2.6)
    if target is None:
        target = (0, 0.3, 1.0)
    cam = Camera(eye, target, fov)
    L = _norm(light)

    tris = []
    for item in solids:
        if isinstance(item, tuple):
            solid, emissive = item
        else:
            solid, emissive = item, False
        for (idx, colr, _smooth) in solid.f:
            pts = [solid.v[i] for i in idx]
            for k in range(1, len(pts) - 1):
                a, b, c = pts[0], pts[k], pts[k + 1]
                pn = _norm(face_normal(a, b, c))
                cen = ((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3)
                view = _sub(cam.eye, cen)
                if _dot(pn, view) <= 0:
                    continue
                pa, pb, pc = cam.project(a, W, H), cam.project(b, W, H), cam.project(c, W, H)
                if pa is None or pb is None or pc is None:
                    continue
                if emissive:
                    shade = 1.0
                else:
                    ndl = max(0.0, _dot(pn, L))
                    shade = 0.30 + 0.80 * ndl + 0.06 * max(0.0, _dot(pn, (-0.3, 0.25, -0.6)))
                tris.append((pa, pb, pc, colr, shade))

    for (pa, pb, pc, colr, shade) in tris:
        xs = (pa[0], pb[0], pc[0])
        ys = (pa[1], pb[1], pc[1])
        x0 = max(0, int(math.floor(min(xs))))
        x1 = min(W - 1, int(math.ceil(max(xs))))
        y0 = max(0, int(math.floor(min(ys))))
        y1 = min(H - 1, int(math.ceil(max(ys))))
        if x1 < x0 or y1 < y0:
            continue
        area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0])
        if abs(area) < 1e-9:
            continue
        gx = np.arange(x0, x1 + 1, dtype=np.float32) + 0.5
        gy = np.arange(y0, y1 + 1, dtype=np.float32) + 0.5
        px, py = np.meshgrid(gx, gy)
        w0 = ((pb[0] - px) * (pc[1] - py) - (pb[1] - py) * (pc[0] - px)) / area
        w1 = ((pc[0] - px) * (pa[1] - py) - (pc[1] - py) * (pa[0] - px)) / area
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not inside.any():
            continue
        z = w0 * pa[2] + w1 * pb[2] + w2 * pc[2]
        sub_z = zbuf[y0:y1 + 1, x0:x1 + 1]
        mask = inside & (z < sub_z)
        if not mask.any():
            continue
        sub_z[mask] = z[mask]
        rgb = np.array([colr[0], colr[1], colr[2]], dtype=np.float32) * shade
        sub_c = color[y0:y1 + 1, x0:x1 + 1]
        sub_c[mask] = rgb

    img = Image.fromarray((_lin_to_srgb_arr(color) * 255).astype(np.uint8))
    if ssaa > 1:
        img = img.resize(size, Image.LANCZOS)
    img.save(out_path)
    return out_path
