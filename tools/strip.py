import os
import sys
from PIL import Image, ImageDraw

out, limit, *tags = sys.argv[1:]
rows = []
for tag in tags:
    d = f"/tmp/t/film-{tag}"
    ims, last = [], None
    for n in sorted(os.listdir(d)):
        small = Image.open(f"{d}/{n}").convert("RGB").resize((157, 340))
        key = small.resize((16, 34)).tobytes()
        if last is None or sum(abs(a - b) for a, b in zip(key, last)) > int(limit):
            ims.append((n.split("-")[1][:-4], small))
            last = key
    rows.append((tag, ims[:14]))
sheet = Image.new("RGB", (max(len(r[1]) for r in rows) * 165, len(rows) * 365), "white")
for y, (tag, ims) in enumerate(rows):
    for x, (ms, im) in enumerate(ims):
        sheet.paste(im, (x * 165, y * 365 + 18))
        ImageDraw.Draw(sheet).text((x * 165 + 4, y * 365 + 3), f"{tag} {ms} ms", fill="black")
sheet.save(out)
print(sheet.size)
