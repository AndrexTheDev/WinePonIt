#!/usr/bin/env bash
# Local one-shot asset rebuild (mirrors .github/workflows/build-assets.yml).
# Works with either `blender` on PATH (CI runner) or BLENDER="python-with-bpy".
#
#   tools/blender/build_all.sh [--with-kaykit /path/to/kaykit-dir]
set -euo pipefail
cd "$(dirname "$0")/../.."

BLENDER="${BLENDER:-blender}"
if [ -n "${KAYKIT_DIR:-}" ]; then
  "$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/blender/merge_kaykit.py -- \
    --mannequin "$KAYKIT_DIR/Mannequin_Medium.glb" --anims "$KAYKIT_DIR" \
    --out public/models/dancers/dancer_rig.glb
fi
"$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/blender/build_assets.py -- --out public/models
PY="${PREVIEW_PYTHON:-python3}"
"$PY" tools/blender/preview_assets.py --out docs/models
"$PY" tools/blender/ci_report.py
