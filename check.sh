#!/bin/bash
app=app.crystalfy.player
sudo apt-get install -y -qq tesseract-ocr tesseract-ocr-rus > /dev/null 2>&1
say() { echo "::notice title=$1::$(tr '\n' ' ' | cut -c1-900)"; }
words() {
  adb exec-out screencap -p > "$1.png"
  tesseract "$1.png" - -l rus+eng 2> /dev/null | grep -E '[[:alnum:]]{3}' | sort -u
}
version() { adb shell dumpsys package $app | grep -E "versionName|versionCode" | xargs; }
curl -sSfL -o old.apk https://github.com/crystaldiscordCEO/crystalfy/raw/updates/1.1.4/Crystalfy.apk
adb install old.apk 2>&1 | say "old install"
adb shell pm grant $app android.permission.POST_NOTIFICATIONS
adb shell am start -W -n $app/.MainActivity | say "old start"
sleep 14
version | say "old version"
words old | say "old screen"
adb install -r Crystalfy.apk 2>&1 | say "new install"
adb logcat -c
adb shell am start -W -n $app/.MainActivity | say "new start"
sleep 14
version | say "new version"
words new | say "new screen"
adb shell pidof $app | say "new process"
echo "crash lines: $(adb logcat -d -b crash | grep -c "$app")" | say "crashes"
