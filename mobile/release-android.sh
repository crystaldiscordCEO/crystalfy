#!/usr/bin/env bash
set -euo pipefail
unsigned="$1"
signed="$2"
key="${CRYSTALFY_ANDROID_KEY:?path to android.p12}"
password="${CRYSTALFY_ANDROID_PASSWORD:?path to the password file}"
aligned="$(mktemp --suffix .apk)"
trap 'rm -f "$aligned"' EXIT
zipalign -f -p 4 "$unsigned" "$aligned"
apksigner sign --ks "$key" --ks-type PKCS12 --ks-key-alias crystalfy --ks-pass "file:$password" --out "$signed" "$aligned"
rm -f "$signed.idsig"
apksigner verify --print-certs "$signed"
