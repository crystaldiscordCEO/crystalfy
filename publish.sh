#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
version="$(jq -r .version dist/latest.json)"
sha="$(sha256sum dist/Crystalfy-Setup.exe | cut -d' ' -f1)"
[ "$sha" = "$(jq -r .sha256 dist/latest.json)" ] || { echo "run release.sh first" >&2; exit 1; }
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
git -C "$tree" add -A
git -C "$tree" commit -m "Crystalfy $version" -m "${CRYSTALFY_TRAILERS:-}"
git -C "$tree" push origin HEAD:refs/heads/updates
