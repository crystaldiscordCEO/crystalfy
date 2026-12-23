#!/usr/bin/env bash
set -euo pipefail

if [ $# -ne 2 ] || [ ! -f "$1/js/core.js" ] || [ ! -d "$2" ]; then
  echo "Usage: mobile/pack-player.sh <app folder> <folder for player.json and player.bin>" >&2
  exit 1
fi

player="$(cd "$1" && pwd)"
out="$(cd "$2" && pwd)"
shell=1
version="$(sed -nE 's/^  version: "(.*)",\r?$/\1/p' "$player/js/core.js")"

{
  comma="{"
  while read -r file; do
    printf '%s"%s":"' "$comma" "$file"
    base64 -w0 "$player/$file"
    printf '"'
    comma=","
  done < <(cd "$player" && find . -type f | sed 's#^\./##' | LC_ALL=C sort)
  printf '}'
} | gzip -9n | tail -c +11 | head -c -8 > "$out/player.bin"

read -r sum _ < <(sha256sum "$out/player.bin")
printf '{"version":"%s","made":%s,"shell":%s,"sha256":"%s"}\n' "$version" "$(date +%s)" "$shell" "$sum" > "$out/player.json"
