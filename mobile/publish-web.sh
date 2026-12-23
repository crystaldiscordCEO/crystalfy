#!/usr/bin/env bash
set -euo pipefail

if [ $# -ne 1 ] || [ ! -f "$1/music.html" ]; then
  echo "Usage: mobile/publish-web.sh <folder of the site, branch gh-pages>" >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
site="$(cd "$1" && pwd)"
mark="$(git -C "$root" rev-parse --short HEAD)"

rm -rf "$site/play"
cp -r "$root/app" "$site/play"
sed -i -E "s#(src|href)=\"((js|css|plugins|vendor)/[^\"?]+)\"#\1=\"\2?v=$mark\"#g" "$site/play/index.html"

cp -r "$root/mobile/launch" "$site/play/launch"
links=""
for picture in "$root"/mobile/launch/*.png; do
  name="$(basename "$picture")"
  IFS=x read -r wide high dense <<< "${name%.png}"
  links+="<link rel=\"apple-touch-startup-image\" media=\"(device-width: ${wide}px) and (device-height: ${high}px) and (-webkit-device-pixel-ratio: $dense) and (orientation: portrait)\" href=\"launch/$name\">\n"
done
sed -i "s#</head>#$links</head>#" "$site/play/index.html"
echo "$site/play is ready, version $mark"
