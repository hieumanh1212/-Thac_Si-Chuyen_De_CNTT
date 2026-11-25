"""Xuất ảnh slide từ các file HTML trong thư mục này bằng Edge headless.

Cách dùng (trong thư mục slide-assets):
    python render.py                 # xuất tất cả slide*.html
    python render.py slide06_hybrid  # chỉ xuất 1 slide

Ảnh xuất ở scale 2 (3200 px ngang). Khoảng trắng thừa ở đáy được cắt bớt (trừ ảnh bìa).
"""

import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageChops

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
HERE = Path(__file__).resolve().parent
FULL_FRAME = {"slide01_bia": 900}   # ảnh bìa: giữ nguyên khung 16:9
PAD = 70                            # px giữ lại dưới nội dung (ở scale 2)


def render(name: str) -> Path:
    height = FULL_FRAME.get(name, 800)
    out = HERE / f"{name}.png"
    subprocess.run([EDGE, "--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=2",
                    "--virtual-time-budget=3000", f"--window-size=1600,{height}",
                    f"--screenshot={out}", (HERE / f"{name}.html").as_uri()],
                   check=True, capture_output=True)
    return out


def trim_bottom(path: Path) -> None:
    img = Image.open(path).convert("RGB")
    bbox = ImageChops.difference(img, Image.new("RGB", img.size, (255, 255, 255))).getbbox()
    if bbox and bbox[3] + PAD < img.height:
        img.crop((0, 0, img.width, bbox[3] + PAD)).save(path)


def main() -> None:
    names = sys.argv[1:] or sorted(p.stem for p in HERE.glob("slide*.html"))
    for name in names:
        out = render(name)
        if name not in FULL_FRAME:
            trim_bottom(out)
        w, h = Image.open(out).size
        print(f"{out.name}: {w}x{h}")


if __name__ == "__main__":
    main()
