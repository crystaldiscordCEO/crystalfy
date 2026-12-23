import sys
from PIL import Image

folder, out, *names = sys.argv[1:]
ims = [Image.open(f"{folder}/{n}.png").convert("RGB") for n in names]
h = 1000
ims = [i.resize((round(i.width * h / i.height), h)) for i in ims]
sheet = Image.new("RGB", (sum(i.width for i in ims) + 12 * (len(ims) - 1), h), "white")
x = 0
for i in ims:
    sheet.paste(i, (x, 0))
    x += i.width + 12
sheet.save(out)
print(sheet.size)
