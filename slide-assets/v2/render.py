"""Xuất ảnh slide (16:9, 3200x1800) từ các file sXX_*.html trong thư mục này bằng Edge headless.

    python render.py               # xuất tất cả
    python render.py s03_bai_toan  # chỉ xuất 1 slide

Ảnh nằm trong thư mục png/.
"""
import subprocess
import sys
from pathlib import Path

from PIL import Image

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
HERE = Path(__file__).resolve().parent
OUT = HERE / "png"


def render(name: str) -> Path:
    OUT.mkdir(exist_ok=True)
    out = OUT / f"{name}.png"
    subprocess.run([EDGE, "--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=2",
                    "--virtual-time-budget=8000", "--window-size=1600,900",
                    f"--screenshot={out}", (HERE / f"{name}.html").as_uri()],
                   check=True, capture_output=True)
    return out


def main() -> None:
    names = sys.argv[1:] or sorted(p.stem for p in HERE.glob("s[0-9][0-9]_*.html"))
    for name in names:
        out = render(name)
        print(f"{out.name}: {Image.open(out).size}")


if __name__ == "__main__":
    main()
