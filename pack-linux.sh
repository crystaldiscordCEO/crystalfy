#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
from="$(cd "${1:?folder with Crystalfy.deb, Crystalfy.rpm and crystalfy}" && pwd)"
version="$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -1)"
packed="$(dpkg-deb -f "$from/Crystalfy.deb" Version)"
[ "$packed" = "$version" ] || { echo "these files are $packed, not $version" >&2; exit 1; }
rm -rf dist/linux
mkdir -p dist/linux/Crystalfy
cp "$from/Crystalfy.deb" "$from/Crystalfy.rpm" dist/linux/
install -m 755 "$from/crystalfy" dist/linux/crystalfy
install -m 755 "$from/crystalfy" linux/install.sh dist/linux/Crystalfy/
install -m 644 "src-tauri/icons/128x128@2x.png" dist/linux/Crystalfy/crystalfy.png
tar -C dist/linux --owner=0 --group=0 --numeric-owner -czf dist/linux/Crystalfy-linux.tar.gz Crystalfy
rm -r dist/linux/Crystalfy
ls -l dist/linux
