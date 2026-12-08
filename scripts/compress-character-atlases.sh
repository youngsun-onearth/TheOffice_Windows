#!/bin/sh
set -eu
cd "$(dirname "$0")/../assets/characters"
mkdir -p runtime
for input in office-cast-*.png office-working-*.png office-building-cast.png; do
  "${CWEBP:-cwebp}" -quiet -z 8 -exact -metadata all "$input" -o "runtime/${input%.png}.webp"
done
