#!/usr/bin/env bash
# Builds dist/live-caption-saver-<version>.zip for upload to the Chrome Web Store.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(python3 -c 'import json;print(json.load(open("manifest.json"))["version"])')
out="dist/live-caption-saver-${version}.zip"

mkdir -p dist
rm -f "$out"
zip -r -X "$out" manifest.json background.js panel.html panel.css panel.js icons -x '*.DS_Store'
echo "Built $out"
unzip -l "$out"
