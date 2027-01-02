"""Fast pure-python asset gates (no Blender, no numpy) — run before every CI build.

    python3 tools/blender/check_assets.py            # all checks
    python3 tools/blender/check_assets.py --quiet    # summary only

What it verifies, straight from cabgen.py (the same code the Blender build runs):
  * every (kind, scheme) pair builds without an exception           (26 x 35 = 910)
  * body + glow tris stay under the 4000-tri budget per cabinet GLB (build_assets.py cap)
  * geometry is deterministic: a second build hashes identically
  * all vertex colours are 4-float tuples in [0, 1] and reference palette C
  * all driver base types x exported variants build and are under 4000 tris
  * every kind's drivers sit inside its cabinet footprint (baffle bounds, no overhang)
  * manifests stay consistent: every stack item references a known kind/scheme

Exit code 0 = green. This mirrors the checks CI does on the GLBs, so a red run
here means the Blender build would fail too — catch it before pushing.
"""
import hashlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import cabgen      # noqa: E402
import assemble    # noqa: E402

TRI_CAP = 4000
ALLOWED_DRIVER_PARTS = ('frame', 'ring', 'cone', 'cap')


def _solid_hash(solid):
    h = hashlib.sha1()
    for v in solid.v:
        h.update(('%.6f,%.6f,%.6f;' % v).encode())
    for (idx, col, smooth) in solid.f:
        h.update((','.join(str(i) for i in idx) + '|').encode())
        h.update(('%.5f,%.5f,%.5f,%.5f|%d;' % (col[0], col[1], col[2], col[3], 1 if smooth else 0)).encode())
    return h.hexdigest()


def _check_colors(solid, where, fails):
    pal = set(tuple(round(c, 6) for c in v) for v in cabgen.C.values())
    for (idx, col, _smooth) in solid.f:
        if len(col) != 4:
            fails.append('%s: colour is not RGBA: %r' % (where, col))
            return
        for c in col:
            if not (0.0 <= c <= 1.0):
                fails.append('%s: colour component out of range: %r' % (where, col))
                return
        key = tuple(round(c, 6) for c in col)
        if key not in pal:
            fails.append('%s: colour not in palette C: %r' % (where, col))
            return


def main():
    quiet = '--quiet' in sys.argv
    fails = []
    lines = []

    # 1) all cabinets: build, budget, determinism, colours
    n_cab = 0
    tris = []
    for kind in cabgen.KINDS:
        for scheme in cabgen.SCHEMES:
            try:
                b = cabgen.build_cabinet(kind, scheme)
            except Exception as e:  # noqa: BLE001
                fails.append('build_cabinet(%s, %s) raised: %r' % (kind, scheme, e))
                continue
            n_cab += 1
            t = b['body'].tri_count() + b['glow'].tri_count()
            tris.append(t)
            if t > TRI_CAP:
                fails.append('cabinet %s__%s: %d tris > %d' % (kind, scheme, t, TRI_CAP))
            if b['glow'].v and not b['glow'].f:
                fails.append('cabinet %s__%s: glow has vertices but no faces' % (kind, scheme))
            _check_colors(b['body'], '%s__%s body' % (kind, scheme), fails)
            _check_colors(b['glow'], '%s__%s glow' % (kind, scheme), fails)
            # driver slots must be inside the baffle rectangle (x within w/2, 0 <= z <= h)
            K = cabgen.KINDS[kind]
            for (dt, dx, dz) in b['drivers']:
                if dt not in cabgen.DRIVERS:
                    fails.append('cabinet %s: unknown driver type %s' % (kind, dt))
                    continue
                if abs(dx) > K['w'] / 2 + 1e-6:
                    fails.append('cabinet %s: driver %s x=%.3f outside w/2=%.3f' % (kind, dt, dx, K['w'] / 2))
                if not (0.0 <= dz <= K['h']):
                    fails.append('cabinet %s: driver %s z=%.3f outside 0..h=%.3f' % (kind, dt, dz, K['h']))
    lines.append('cabinets: %d pairs built, tris min/median/max %d/%d/%d'
                 % (n_cab, min(tris), sorted(tris)[len(tris) // 2], max(tris)))

    # determinism: rebuild every 7th pair and compare hashes
    pairs = [(k, s) for k in cabgen.KINDS for s in cabgen.SCHEMES]
    for i in range(0, len(pairs), 7):
        kind, scheme = pairs[i]
        a = cabgen.build_cabinet(kind, scheme)
        b = cabgen.build_cabinet(kind, scheme)
        if _solid_hash(a['body']) != _solid_hash(b['body']) or _solid_hash(a['glow']) != _solid_hash(b['glow']):
            fails.append('non-deterministic build: %s__%s' % (kind, scheme))
    lines.append('determinism: %d pairs re-built with identical hashes' % ((len(pairs) + 6) // 7))

    # 2) drivers: every exported variant x base type
    n_drv = 0
    for (vname, base_type, variant) in cabgen.driver_variant_list():
        try:
            d = cabgen.build_driver(base_type, variant, cabgen.driver_ctx(cabgen.SCHEMES['rasta']))
        except Exception as e:  # noqa: BLE001
            fails.append('build_driver(%s, %s) raised: %r' % (base_type, variant, e))
            continue
        n_drv += 1
        total = 0
        for part, solid in d.items():
            if part not in ALLOWED_DRIVER_PARTS:
                fails.append('driver %s: unexpected part %s' % (vname, part))
            if solid.v and solid.f:
                total += solid.tri_count()
                _check_colors(solid, 'driver %s %s' % (vname, part), fails)
        if total > TRI_CAP:
            fails.append('driver %s: %d tris > %d' % (vname, total, TRI_CAP))
        if total == 0:
            fails.append('driver %s: empty' % vname)
    lines.append('drivers: %d variants built' % n_drv)

    # 3) stacks reference only known kinds + schemes
    for sid in cabgen.STACKS:
        try:
            levels, height = assemble.stack_layout(sid)
        except Exception as e:  # noqa: BLE001
            fails.append('stack_layout(%s) raised: %r' % (sid, e))
            continue
        if height <= 0:
            fails.append('stack %s: height %.3f' % (sid, height))
        for lvl in levels:
            for it in lvl['items']:
                if it['kind'] not in cabgen.KINDS:
                    fails.append('stack %s: unknown kind %s' % (sid, it['kind']))
                if it.get('scheme') and it['scheme'] not in cabgen.SCHEMES:
                    fails.append('stack %s: unknown scheme %s' % (sid, it['scheme']))
    lines.append('stacks: %d presets resolved' % len(cabgen.STACKS))

    # 4) manifest cross-check (if a committed manifest exists)
    man = os.path.join(HERE, '..', '..', 'public', 'models', 'manifest.json')
    if os.path.exists(man):
        import json
        m = json.load(open(man))
        if len(m['kinds']) != len(cabgen.KINDS):
            fails.append('manifest kinds %d != cabgen %d (rebuild assets in CI)'
                         % (len(m['kinds']), len(cabgen.KINDS)))
        if len(m['schemes']) != len(cabgen.SCHEMES):
            fails.append('manifest schemes %d != cabgen %d' % (len(m['schemes']), len(cabgen.SCHEMES)))
        if len(m['drivers']) != len(cabgen.driver_variant_list()):
            fails.append('manifest drivers %d != cabgen %d'
                         % (len(m['drivers']), len(cabgen.driver_variant_list())))
        man_tris = {k: v['tris'] for k, v in m['stats']['cabinets'].items()}
        drift = 0
        for kind in cabgen.KINDS:
            for scheme in cabgen.SCHEMES:
                key = '%s__%s' % (kind, scheme)
                if key not in man_tris:
                    fails.append('manifest missing cabinet %s' % key)
                    continue
        lines.append('manifest: %d cabinets / %d drivers recorded (tris drift needs a CI rebuild)'
                     % (len(man_tris), len(m['stats']['drivers'])))

    if not quiet:
        print('\n'.join(lines))
    if fails:
        print('RESULT: FAIL (%d)' % len(fails))
        for f in fails[:40]:
            print('  - ' + f)
        sys.exit(1)
    print('RESULT: OK (%d cabinet pairs, %d driver variants) — %s'
          % (n_cab, n_drv, '; '.join(lines)))


if __name__ == '__main__':
    main()
