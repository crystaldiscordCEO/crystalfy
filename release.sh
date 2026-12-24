#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
key="${CRYSTALFY_KEY:?path to update-key.pem}"
version="$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -1)"
notes="${1:-}"
msg="$(mktemp)"
trap 'rm -f "$msg"' EXIT

sign() {
  local file="$1" list="$2" name="${3:-}" size sha signature
  size="$(stat -c %s "$file")"
  sha="$(sha256sum "$file" | cut -d' ' -f1)"
  printf 'crystalfy-update\n%s\n%s\n%s' "$version" "$size" "$sha" > "$msg"
  [ -z "$name" ] || printf '\n%s' "$name" >> "$msg"
  signature="$(openssl pkeyutl -sign -rawin -inkey "$key" -in "$msg" | od -An -v -tx1 | tr -d ' \n')"
  jq -n --arg version "$version" --arg notes "$notes" --argjson size "$size" --arg sha256 "$sha" --arg signature "$signature" \
    '{version: $version, notes: $notes, size: $size, sha256: $sha256, signature: $signature}' > "dist/$list"
  cat "dist/$list"
}

sign dist/Crystalfy-Setup.exe latest.json
if [ -d dist/linux ]; then
  packed="$(dpkg-deb -f dist/linux/Crystalfy.deb Version)"
  [ "$packed" = "$version" ] || { echo "dist/linux is $packed, not $version" >&2; exit 1; }
  sign dist/linux/Crystalfy.deb latest-deb.json Crystalfy.deb
  sign dist/linux/Crystalfy.rpm latest-rpm.json Crystalfy.rpm
  sign dist/linux/crystalfy latest-linux.json crystalfy
fi
