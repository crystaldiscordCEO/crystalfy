#!/usr/bin/env bash
set -euo pipefail

if [ $# -ne 1 ] || [ ! -f "$1/music.html" ]; then
  echo "Usage: mobile/publish-web.sh <folder of the site, branch gh-pages>" >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
site="$(cd "$1" && pwd)"
page="$site/play/index.html"
mark="$(git -C "$root" rev-parse --short HEAD)"

rm -rf "$site/play"
cp -r "$root/app" "$site/play"
sed -i -E "s#(src|href)=\"((js|css|plugins|vendor)/[^\"?]+)\"#\1=\"\2?v=$mark\"#g" "$page"

cp -r "$root/mobile/launch" "$site/play/launch"
links=""
for picture in "$root"/mobile/launch/*x*x*.png; do
  name="$(basename "$picture")"
  IFS=x read -r wide high dense <<< "${name%.png}"
  links+="<link rel=\"apple-touch-startup-image\" media=\"(device-width: ${wide}px) and (device-height: ${high}px) and (-webkit-device-pixel-ratio: $dense) and (orientation: portrait)\" href=\"launch/$name\">\n"
done
sed -i "s#</head>#$links</head>#" "$page"

first="$(mktemp)"
{
  cat "$root/mobile/launch.html"
  echo "<style>"
  for sheet in $(sed -nE 's#.*rel="stylesheet" href="([^"?]+).*#\1#p' "$page"); do cat "$site/play/$sheet"; done
  echo "</style>"
} > "$first"
sed -i '/rel="stylesheet"/d' "$page"
sed -i "/<body/r $first" "$page"
rm "$first"

"$root/mobile/pack-player.sh" "$root/app" "$site/play"

echo "$site/play is ready, version $mark"
