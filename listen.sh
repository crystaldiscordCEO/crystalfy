#!/usr/bin/env bash
set -u
here=$(cd "$(dirname "$0")" && pwd)
base=$(mktemp -d)
export HOME="$base/home" XDG_RUNTIME_DIR="$base/run" LIBGL_ALWAYS_SOFTWARE=1 NO_AT_BRIDGE=1
export PULSE_SERVER="unix:$XDG_RUNTIME_DIR/sound"
mkdir -p "$HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
pulseaudio --daemonize=no --exit-idle-time=-1 --disable-shm=yes --log-target=file:"$base/pulse.log" -n \
  -L "module-native-protocol-unix auth-anonymous=1 socket=$XDG_RUNTIME_DIR/sound" \
  -L "module-null-sink sink_name=out" &
pulse=$!
trap 'kill $pulse 2>/dev/null' EXIT
sleep 1
node "$here/listen.mjs" "$@"
