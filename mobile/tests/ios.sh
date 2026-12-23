#!/usr/bin/env bash
set -euo pipefail
app="$1"
here="$(cd "$(dirname "$0")" && pwd)"
id=app.crystalfy.player
mkdir -p shots
device="$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains("iOS")) | .value[] | select(.name | test("^iPhone.*Pro$"))] | last | .udid')"
xcrun simctl boot "$device" || true
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
script="$(cat <<JS
(async () => {
  const log = text => webkit.messageHandlers.crystal.postMessage({ cmd: "log", args: { text } });
  window.onerror = (text, file, line) => { log("error " + text + " " + file + ":" + line); };
  log(JSON.stringify({ agent: navigator.userAgent, secure: isSecureContext, origin: location.origin, w: innerWidth, h: innerHeight }));
  try {
    const net = await CrystalShell.call("fetch", { url: "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D4NRXx6U8ABQ", method: "GET", headers: {}, body: "" });
    log("net " + net.status);
  } catch (e) { log("net " + e.message); }
  ["trackchange", "play", "pause", "ended"].forEach(name => Crystal.events.on(name, () => log("event " + name)));
  setInterval(() => log("tick " + JSON.stringify({ time: Crystal.audio.currentTime, paused: Crystal.audio.paused, hidden: document.hidden, song: Crystal.player.current()?.title })), 2000);
  log("song " + await $(cat "$here/song.js"));
  setTimeout(() => Crystal.card.open(), 4000);
  document.addEventListener("visibilitychange", () => { if (document.hidden) setTimeout(() => { log("near the end"); Crystal.player.seek(Crystal.audio.duration - 5); }, 4000); });
})(); 0
JS
)"
SIMCTL_CHILD_CRYSTALFY_EVAL="$script" xcrun simctl launch --console-pty "$device" "$id" > ios.log 2>&1 &
for _ in $(seq 180); do grep -q "PAGE {" ios.log && break; sleep 1; done
sleep 2
xcrun simctl io "$device" screenshot shots/1-start.png
for _ in $(seq 60); do grep -q "PAGE song" ios.log && break; sleep 1; done
xcrun simctl io "$device" screenshot shots/2-search.png
sleep 5
xcrun simctl io "$device" screenshot shots/3-card.png
echo "--- background" >> ios.log
xcrun simctl launch "$device" com.apple.Preferences
sleep 40
echo "--- foreground" >> ios.log
xcrun simctl launch "$device" "$id"
sleep 6
xcrun simctl io "$device" screenshot shots/4-back.png
grep -E "PAGE|---|server|error" ios.log | cut -c1-400
grep "PAGE song" ios.log | grep -q '"paused":false'
