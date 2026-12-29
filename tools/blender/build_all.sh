#!/usr/bin/env bash
# Local one-shot asset rebuild (mirrors .github/workflows/build-assets.yml).
# Works with either `blender` on PATH (CI runner) or BLENDER="python-with-bpy".
#
#   tools/blender/build_all.sh      (env: BLENDER, KAYKIT_DIR, PREVIEW_PYTHON)
set -euo pipefail
cd "$(dirname "$0")/../.."

BLENDER="${BLENDER:-blender}"
KAYKIT_DIR="${KAYKIT_DIR:-}"
if [ -z "$KAYKIT_DIR" ]; then
  # fetch the CC0 KayKit GLBs if they are not here yet
  python3 tools/fetch_kaykit.py --out /tmp/kaykit >/dev/null
  KAYKIT_DIR=/tmp/kaykit
fi
"$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/blender/merge_kaykit.py -- \
  --mannequin "$KAYKIT_DIR/Mannequin_Medium.glb" --anims "$KAYKIT_DIR" \
  --out public/models/dancers/dancer_rig.glb
"$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/blender/build_assets.py -- --out public/models
PY="${PREVIEW_PYTHON:-python3}"
"$PY" tools/blender/preview_assets.py --out docs/models
"$PY" tools/blender/ci_report.py
