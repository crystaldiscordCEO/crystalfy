adb logcat -G 16M
adb logcat -c
(while sleep 5; do echo "$(date +%T) $(adb shell pidof app.crystalfy.player) $(adb shell cat /proc/meminfo | grep MemAvailable | tr -s ' ')"; done) > shots/alive.txt 2>&1 &
watch=$!
node --trace-uncaught player/mobile/tests/android.mjs player/mobile/android/app/build/outputs/apk/debug/app-debug.apk 2>&1 | while IFS= read -r line; do echo "$(date +%T) $line"; done | tee shots/run.txt
code=${PIPESTATUS[0]}
echo "$(date +%T) code $code" | tee -a shots/run.txt
kill $watch
adb exec-out screencap -p > shots/last.png
adb logcat -d | gzip > shots/logcat.txt.gz
adb logcat -d -b crash > shots/crash.txt
exit $code
