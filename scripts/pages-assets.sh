#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/wasm public/haas
base=https://github30.github.io/irodori-opus55/wasm/0d1740f7b767
for variant in mt st; do
  for ext in js wasm; do
    name="irodori-$variant.$ext"
    curl -fLSs --retry 3 "$base/$name" -o "public/wasm/$name"
  done
done
(cd public/wasm && shasum -a 256 -c ../../scripts/irodori.sha256)
archive="${1:-}"
if [[ -z "$archive" ]]; then
  archive="$(mktemp)"
  trap 'rm -f "$archive"' EXIT
  curl -fLSs --retry 3 https://github.com/afjk/star-guide-web/releases/download/haas-ja-onnx-v1/haas-ja-onnx-v1.tar.gz -o "$archive"
fi
[[ "$(shasum -a 256 "$archive" | cut -d ' ' -f 1)" == "$(cat scripts/haas-archive.sha256)" ]]
STAGING="$(mktemp -d)"
trap 'rm -rf "$STAGING"; if [[ -z "${1:-}" ]]; then rm -f "$archive"; fi' EXIT
tar -xzf "$archive" -C "$STAGING" encoder.onnx predict.onnx joint.onnx vocab.txt
cp "$STAGING"/{predict.onnx,joint.onnx,vocab.txt} public/haas/
python3 - "$STAGING/encoder.onnx" <<'PY'
import json
import sys
from pathlib import Path
encoder = Path(sys.argv[1])
parts = []
with encoder.open('rb') as data:
    while (chunk := data.read(32 * 1024 * 1024)):
        name = f'encoder-{len(parts):02d}.part'
        Path('public/haas', name).write_bytes(chunk)
        parts.append(name)
Path('public/haas/encoder.parts.json').write_text(json.dumps({'parts': parts, 'total': encoder.stat().st_size}))
PY
