#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
version="$(jq -r .version dist/latest.json)"
signed() {
  [ "$version" = "$(jq -r .version "dist/$2")" ] && [ "$(sha256sum "$1" | cut -d' ' -f1)" = "$(jq -r .sha256 "dist/$2")" ] ||
    { echo "$1: run release.sh first" >&2; exit 1; }
}
signed dist/Crystalfy-Setup.exe latest.json
if [ -d dist/linux ]; then
  signed dist/linux/Crystalfy.deb latest-deb.json
  signed dist/linux/Crystalfy.rpm latest-rpm.json
  signed dist/linux/crystalfy latest-linux.json
fi
tree="$(mktemp -d)"
trap 'git worktree remove --force "$tree"' EXIT
if git fetch origin updates; then
  git worktree add --detach "$tree" FETCH_HEAD
else
  git worktree add --detach "$tree"
  git -C "$tree" checkout --orphan updates-new
  git -C "$tree" rm -rfq .
fi
mkdir -p "$tree/$version"
cp dist/Crystalfy-Setup.exe "$tree/$version/"
cp dist/Crystalfy-Setup.exe dist/latest.json "$tree/"
if [ -d dist/linux ]; then
  cp dist/linux/Crystalfy.deb dist/linux/Crystalfy.rpm dist/linux/crystalfy "$tree/$version/"
  cp dist/linux/Crystalfy.deb dist/linux/Crystalfy.rpm dist/linux/Crystalfy-linux.tar.gz dist/latest-deb.json dist/latest-rpm.json dist/latest-linux.json "$tree/"
fi
git -C "$tree" add -A
git -C "$tree" commit -m "Crystalfy $version" -m "${CRYSTALFY_TRAILERS:-}"
git -C "$tree" push origin HEAD:refs/heads/updates
