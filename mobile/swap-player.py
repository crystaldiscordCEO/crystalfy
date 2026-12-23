import plistlib
import struct
import sys
import time
import zipfile
from pathlib import Path

if len(sys.argv) != 6:
    sys.exit("Usage: swap-player.py <built .apk or .ipa> <app folder> <new file> <version> <build number>")

built, player, out, version, build = sys.argv[1], Path(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5]
STORED = {".png", ".webp", ".jpg", ".gif", ".mp3", ".ogg", ".mp4"}


def once(data, old, new):
    if data.count(old) != 1:
        sys.exit(f"Expected one {old!r}, found {data.count(old)}")
    return data.replace(old, new)


def text(value):
    return struct.pack("<H", len(value)) + value.encode("utf-16-le") + b"\0\0"


def number(value):
    return struct.pack("<HBBI", 8, 0, 0x10, int(value))


def manifest(data):
    count = struct.unpack_from("<I", data, 16)[0]
    base = 8 + struct.unpack_from("<I", data, 28)[0]
    names = []
    for start in struct.unpack_from(f"<{count}I", data, 36):
        size = struct.unpack_from("<H", data, base + start)[0]
        names.append(data[base + start + 2:base + start + 2 + size * 2].decode("utf-16-le"))
    was = [n for n in names if n.count(".") == 2 and n.replace(".", "").isdigit()]
    if len(was) != 1 or len(was[0]) != len(version):
        sys.exit(f"Cannot put {version} in place of {was}")
    code = struct.unpack_from("<I", data, data.index(struct.pack("<HBB", 8, 0, 0x10)) + 4)[0]
    return once(once(data, text(was[0]), text(version)), number(code), number(build)), was[0], code


def info(data):
    about = plistlib.loads(data)
    was = about["CFBundleShortVersionString"], about["CFBundleVersion"]
    about.update(CFBundleShortVersionString=version, CFBundleVersion=build, CrystalfyMade=str(int(time.time())))
    return plistlib.dumps(about, fmt=plistlib.FMT_BINARY), *was


folder, card, change = {
    ".apk": ("assets/app/", "AndroidManifest.xml", manifest),
    ".ipa": ("Payload/Crystalfy.app/app/", "Payload/Crystalfy.app/Info.plist", info),
}[Path(built).suffix]


def entry(name, mode=0):
    item = zipfile.ZipInfo(name, (1981, 1, 1, 1, 1, 2))
    item.create_system = 3
    item.external_attr = mode or 0o100644 << 16
    return item


with zipfile.ZipFile(built) as old, zipfile.ZipFile(out, "w") as new:
    for item in old.infolist():
        signed = item.filename.startswith("META-INF/") and item.filename.endswith((".SF", ".RSA", "MANIFEST.MF"))
        if signed or item.filename.startswith(folder):
            continue
        data = old.read(item)
        if item.filename == card:
            data, *was = change(data)
        new.writestr(entry(item.filename, item.external_attr), data, item.compress_type, 9)
    for inner in sorted(p for p in [player, *player.rglob("*")] if p.is_dir() and folder.startswith("Payload")):
        name = (folder + inner.relative_to(player).as_posix()).removesuffix("/.").rstrip("/") + "/"
        new.writestr(entry(name, 0o40755 << 16 | 0x10), b"")
    for file in sorted(p for p in player.rglob("*") if p.is_file()):
        kind = zipfile.ZIP_STORED if file.suffix in STORED else zipfile.ZIP_DEFLATED
        new.writestr(entry(folder + file.relative_to(player).as_posix()), file.read_bytes(), kind, 9)
print(f"{out}: {was[0]} ({was[1]}) is now {version} ({build})")
