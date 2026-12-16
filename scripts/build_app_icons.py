"""ホーム画面アイコン（PNG）と、画面用の アイコン表（icons.ts）を 作る。

  python scripts/build_app_icons.py      （cairosvg が いる：pip install cairosvg）

ホーム画面に 置ける アプリは 3つ：教材（kyouzai）・家計簿（kakeibo）・買い物（kaimono）。
絵の もとは assets/app_icons/*.svg（直すときは ここを 直して 作り直す）。
作った ものは frontend/public/icons/ と frontend/src/icons.ts（git に 入れる。iMac では 作り直さなくて よい）。
"""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import icons  # noqa: E402

SRC = ROOT / "assets" / "app_icons"
OUT = ROOT / "frontend" / "public" / "icons"
HOME_APPS = ["kyouzai", "kakeibo", "kaimono"]


def main():
    import cairosvg

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for key in HOME_APPS:
        svg = (SRC / f"{key}.svg").read_bytes()
        (OUT / f"{key}.svg").write_bytes(svg)
        for size in (180, 192, 512):
            cairosvg.svg2png(bytestring=svg, write_to=str(OUT / f"{key}-{size}.png"), output_width=size, output_height=size)
    ts = ("// scripts/build_app_icons.py が icons.py から 作る（直すときは icons.py を 直して 作り直す）\n"
          "export const ICONS: Record<string, string> = " + json.dumps(icons.ICONS, ensure_ascii=False, indent=1) + ";\n")
    (ROOT / "frontend" / "src" / "icons.ts").write_text(ts, encoding="utf-8")
    print(f"{len(HOME_APPS)} つの ホーム画面アイコンを 作りました")


if __name__ == "__main__":
    main()
