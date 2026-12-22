#!/bin/sh
# Rebuilds the export's H.264 encoder: syn-h264.c → public/effects/shared/syn-h264.wasm (or the path given).
# Needs clang + wasm-ld, nothing else. Same source + same clang = same bytes (tools/verify/verify-h264.cjs checks it).
set -e
cd "$(dirname "$0")"
out="${1:-../../public/effects/shared/syn-h264.wasm}"
clang --target=wasm32 -O3 -msimd128 -mbulk-memory -mnontrapping-fptoint -ffreestanding -nostdlib -std=c11 -Wall -Wextra \
  -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=65536 -Wl,--export-memory -o "$out" syn-h264.c
chmod 644 "$out"; ls -l "$out"
