#!/usr/bin/env bash
# Renders store/promo/tile.html to store/promo/tile-440x280.png (Chrome Web Store small promo tile).
set -euo pipefail
cd "$(dirname "$0")/.."

chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
out="store/promo/tile-440x280.png"
profile="$(mktemp -d)"
trap 'rm -rf "$profile"' EXIT

"$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --user-data-dir="$profile" --window-size=440,280 \
  --screenshot="$PWD/$out" "file://$PWD/store/promo/tile.html" >/dev/null 2>&1

echo "Built $out"
