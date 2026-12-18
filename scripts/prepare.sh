#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if (( $# > 1 )); then echo 'usage: ./scripts/prepare.sh [Haas ONNX directory]' >&2; exit 2; fi
if (( $# )); then
  d="$1"
  for f in encoder.onnx predict.onnx joint.onnx vocab.txt; do
    test -s "$d/$f" || { echo "Missing Haas file: $d/$f" >&2; exit 2; }
  done
  mkdir -p public/haas
  for f in encoder.onnx predict.onnx joint.onnx vocab.txt; do
    if [[ ! "$d/$f" -ef "public/haas/$f" ]]; then cp -p "$d/$f" "public/haas/$f"; fi
  done
fi
mkdir -p public/wasm
if [[ ! -s public/wasm/irodori-mt.wasm || ! -s public/wasm/irodori-st.wasm || ! -s public/wasm/irodori-mt.js || ! -s public/wasm/irodori-st.js ]]; then
  command -v em++ >/dev/null || { echo 'Emscripten 7.0.5 (em++) on PATH is required.' >&2; exit 2; }
  if (( BASH_VERSINFO[0] < 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] < 3) )); then
    echo 'Use Bash 4.3+ (e.g. Homebrew bash) to build the upstream runtime.' >&2; exit 2
  fi
  repo='https://github.com/GitHub30/irodori-opus55.git'
  commit='c4e158469948e71b38f3c87b8b786f687c30d486'
  src=".upstream/irodori-$commit"
  mkdir -p .upstream
  if [[ ! -d "$src/.git" ]]; then
    git init -q "$src"
    git -C "$src" remote add origin "$repo"
  fi
  if ! git -C "$src" cat-file -e "$commit^{commit}" 2>/dev/null; then git -C "$src" fetch --depth=1 origin "$commit"; fi
  git -C "$src" checkout --detach "$commit"
  bash "$src/native/wasm/build.sh" "$PWD/public/wasm"
fi
if [[ ! -d node_modules ]] || ! npm ls --depth=0 >/dev/null 2>&1; then npm ci; fi
npm run build
