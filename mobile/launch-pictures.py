import sys
from pathlib import Path
from PIL import Image

SCREENS = [
    (375, 667, 2), (414, 736, 3), (375, 812, 3), (414, 896, 2), (414, 896, 3),
    (390, 844, 3), (428, 926, 3), (393, 852, 3), (430, 932, 3), (402, 874, 3),
    (420, 912, 3), (440, 956, 3)
]
CRYSTAL = 132
BACK = 10

here = Path(__file__).resolve().parent
icon = Image.open(here / "ios/Crystalfy/Assets.xcassets/AppIcon.appiconset/icon.png").convert("L")
target = Path(sys.argv[1]) if len(sys.argv) > 1 else here / "launch"
target.mkdir(parents=True, exist_ok=True)
icon.resize((CRYSTAL * 3, CRYSTAL * 3), Image.LANCZOS).save(target / "crystal.png", optimize=True)

for wide, high, dense in SCREENS:
    size = CRYSTAL * dense
    page = Image.new("L", (wide * dense, high * dense), BACK)
    page.paste(icon.resize((size, size), Image.LANCZOS), ((page.width - size) // 2, (page.height - size) // 2))
    page.save(target / f"{wide}x{high}x{dense}.png", optimize=True)
