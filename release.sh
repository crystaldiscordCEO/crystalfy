#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
key="${CRYSTALFY_KEY:?path to update-key.pem}"
version="$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -1)"
notes="${1:-}"
file=dist/Crystalfy-Setup.exe
size="$(stat -c %s "$file")"
sha="$(sha256sum "$file" | cut -d' ' -f1)"
msg="$(mktemp)"
trap 'rm -f "$msg"' EXIT
printf 'crystalfy-update\n%s\n%s\n%s' "$version" "$size" "$sha" > "$msg"
signature="$(openssl pkeyutl -sign -rawin -inkey "$key" -in "$msg" | od -An -v -tx1 | tr -d ' \n')"
jq -n --arg version "$version" --arg notes "$notes" --argjson size "$size" --arg sha256 "$sha" --arg signature "$signature" \
  '{version: $version, notes: $notes, size: $size, sha256: $sha256, signature: $signature}' > dist/latest.json
cat dist/latest.json
