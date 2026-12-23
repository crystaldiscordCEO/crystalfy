#!/bin/bash
app=app.crystalfy.player
say() { echo "::notice title=$1::$(tr '\n' ' ' | cut -c1-900)"; }
words() {
  adb shell uiautomator dump /sdcard/w.xml > /dev/null 2>&1
  adb shell cat /sdcard/w.xml | grep -oE '(text|content-desc)="[^"]+"' | sed -E 's/^[a-z-]+="//; s/"$//' | sort -u
}
version() { adb shell dumpsys package $app | grep -E "versionName|versionCode" | xargs; }
curl -sSfL -o old.apk https://github.com/crystaldiscordCEO/crystalfy/raw/updates/1.1.4/Crystalfy.apk
adb install old.apk 2>&1 | say "old install"
adb shell pm grant $app android.permission.POST_NOTIFICATIONS
adb shell am start -W -n $app/.MainActivity | say "old start"
sleep 14
version | say "old version"
words | say "old screen"
adb install -r Crystalfy.apk 2>&1 | say "new install"
adb logcat -c
adb shell am start -W -n $app/.MainActivity | say "new start"
sleep 14
version | say "new version"
words | say "new screen"
adb shell pidof $app | say "new process"
adb logcat -d -b crash | tail -5 | say "crashes"
