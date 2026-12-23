import re
import sys

text = open(sys.argv[1], encoding="utf8", errors="replace").read().splitlines()
for line in text:
    at = line[11:23]
    m = re.search(r"PlaybackState changed from (\w+) to (\w+)", line)
    if m:
        print(at, "STATE", m[1], ">", m[2])
        continue
    m = re.search(r"setting nowPlayingItem from <item:<[^/]*/([^/]*)/", line)
    if m:
        to = re.search(r"to <item:<[^/]*/([^/]*)/", line)
        print(at, "ITEM", m[1][:50], ">", (to[1][:50] if to else "?"))
        continue
    m = re.search(r"Visibility changed from (\w+) to (\w+)", line)
    if m:
        print(at, "VISIBLE", m[1], ">", m[2])
        continue
    m = re.search(r"Layout Changed (LockScreen\w+|Display\w+)", line)
    if m:
        print(at, "SCREEN", m[1])
        continue
    if "SpringBoard[" in line and "xctest" not in line and "SystemApertureMediation" not in line:
        print(at, "BOARD", line[line.index("SpringBoard["):][:200])
