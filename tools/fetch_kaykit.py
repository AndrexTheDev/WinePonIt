#!/usr/bin/env python3
"""Fetch the CC0 KayKit Rig_Medium animation GLBs + mannequin from GitHub.

    python3 tools/fetch_kaykit.py --out /tmp/kaykit

Source: GeorgeQLe/assets-kaykit-3d-characters (CC0 mirror of KayKit Collection).
Uses the public git trees/blobs API (raw content is base64 in the blob JSON).
Needs no auth for the public repo, but honours GITHUB_TOKEN if present (rate limits).
"""
import argparse
import base64
import json
import os
import sys
import time
import urllib.request

REPO = 'GeorgeQLe/assets-kaykit-3d-characters'
PREFIX = 'assets/kaykit/character-animations-1.1/'
ANIM_PREFIX = PREFIX + 'Animations/gltf/Rig_Medium/Rig_Medium_'
MANNEQUIN = PREFIX + 'Mannequin Character/characters/Mannequin_Medium.glb'


def _get(url, raw=False, tries=5):
    """GET with retries/backoff (GitHub rate limits + flaky runner networks)."""
    tok = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url)
            req.add_header('Accept', 'application/vnd.github+json')
            if tok:
                req.add_header('Authorization', 'Bearer ' + tok)
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            return data if raw else json.loads(data)
        except Exception as e:  # noqa: BLE001 - network/rate-limit errors
            last = e
            wait = 2 ** attempt
            print(f'  retry {attempt + 1}/{tries} in {wait}s: {e}', file=sys.stderr)
            time.sleep(wait)
    raise last


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='/tmp/kaykit')
    ap.add_argument('--ref', default='HEAD')
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    tree = _get(f'https://api.github.com/repos/{REPO}/git/trees/{args.ref}?recursive=1')['tree']
    want = {}
    for it in tree:
        p = it['path']
        if p.startswith(ANIM_PREFIX) and p.endswith('.glb'):
            want[p.rsplit('/', 1)[-1]] = it['sha']
        elif p == MANNEQUIN:
            want['Mannequin_Medium.glb'] = it['sha']
    print(f'[fetch_kaykit] {len(want)} files to fetch')
    for name, sha in sorted(want.items()):
        out = os.path.join(args.out, name)
        if os.path.exists(out) and os.path.getsize(out) > 1000:
            print('  cached', name)
            continue
        blob = _get(f'https://api.github.com/repos/{REPO}/git/blobs/{sha}')
        data = base64.b64decode(blob['content'])
        with open(out, 'wb') as fh:
            fh.write(data)
        print(f'  {name} {len(data)//1024} KB')


if __name__ == '__main__':
    main()
