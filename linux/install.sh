#!/bin/sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
bin="$HOME/.local/bin"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
apps="$data/applications"
icons="$data/icons/hicolor/256x256/apps"

if [ "${1:-}" = "--remove" ]; then
  rm -f "$bin/crystalfy" "$apps/crystalfy.desktop" "$icons/crystalfy.png"
  echo "Crystalfy удален. Лайки и плейлисты остались в $data/app.crystalfy.player"
  exit 0
fi

missing=$(ldd "$here/crystalfy" | sed -n 's/^[[:space:]]*\([^ ]*\) => not found.*$/\1/p')
if [ -n "$missing" ]; then
  cat >&2 <<END
Crystalfy не хватает библиотек: $(echo $missing)
Поставь их и запусти установку еще раз:
  Arch, Manjaro:  sudo pacman -S webkit2gtk-4.1 gst-plugins-good gst-libav
  Fedora:         sudo dnf install webkit2gtk4.1 gstreamer1-plugins-good
  openSUSE:       sudo zypper install libwebkit2gtk-4_1-0 gstreamer-plugins-good
END
  exit 1
fi

mkdir -p "$bin" "$apps" "$icons"
install -m 755 "$here/crystalfy" "$bin/crystalfy"
install -m 644 "$here/crystalfy.png" "$icons/crystalfy.png"
cat > "$apps/crystalfy.desktop" <<END
[Desktop Entry]
Type=Application
Name=Crystalfy
Comment=Музыкальный плеер
Exec="$bin/crystalfy"
Icon=crystalfy
StartupWMClass=crystalfy
Categories=AudioVideo;Audio;Music;
Terminal=false
END
echo "Готово. Crystalfy уже в меню программ, а запустить можно и так: $bin/crystalfy"
