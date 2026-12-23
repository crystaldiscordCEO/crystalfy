#!/bin/bash
name="$1"
out="/tmp/t/r$name"
mkdir -p "$out"
cd /home/user/crystalfy
git fetch -q origin "+refs/heads/web-shots-$name:refs/remotes/origin/web-shots-$name" || exit 1
git archive "origin/web-shots-$name" shots | tar -x -C "$out"
cat "$out/shots/runtime.txt"
for f in board webkit; do [ -s "$out/shots/$f.txt.gz" ] && zcat "$out/shots/$f.txt.gz" > "$out/$f.txt"; done
wc -l "$out"/*.txt
ls "$out/shots" | grep png | tr '\n' ' '
echo
grep -E "Test Case.*(passed|failed)|error:" "$out/shots/log.txt" | cut -c1-240 | tail -6
