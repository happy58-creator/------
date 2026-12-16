"""アプリごとの ホーム画面アイコン（PNG・SVG）と、画面用の アイコン表（icons.ts）を 作る。

  python scripts/build_app_icons.py      （cairosvg が いる：pip install cairosvg）

作った ものは frontend/public/icons/ と frontend/src/icons.ts（git に 入れる。iMac では 作り直さなくて よい）。
絵は icons.py の 線の 絵。色は 区分ごと（べんきょう・ゲーム・きろく・家のこと）。
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import icons  # noqa: E402
from api import apps  # noqa: E402

OUT = ROOT / "frontend" / "public" / "icons"
COLORS = {                       # 区分 → (左上, 右下)
    "home_app": ("#7b3fa1", "#e06c9f"),
    "study": ("#7b3fa1", "#b0569f"),
    "game": ("#e8743b", "#f2b03d"),
    "record": ("#2f8f80", "#4fbf9f"),
    "home": ("#3f6fc6", "#62a8dc"),
}


def app_svg(icon, section):
    a, b = COLORS[section]
    body = icons.ICONS[icon]
    # 24×24 の 線の 絵を、512 の 真ん中に 大きく（まわりは iPhone の 角丸で 切られても よい ように あける）
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient></defs>
<rect width="512" height="512" fill="url(#g)"/>
<g transform="translate(116 116) scale(11.667)" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">{body}</g>
</svg>'''


def main():
    import cairosvg

    OUT.mkdir(parents=True, exist_ok=True)
    items = [("home", apps.HOME_ICON, "home_app")] + [(a[0], a[1], a[4]) for a in apps.APPS + apps.ADULT_APPS]
    for key, icon, section in items:
        svg = app_svg(icon, section)
        (OUT / f"{key}.svg").write_text(svg, encoding="utf-8")
        for size in (180, 192, 512):
            cairosvg.svg2png(bytestring=svg.encode(), write_to=str(OUT / f"{key}-{size}.png"), output_width=size, output_height=size)
    ts = ("// scripts/build_app_icons.py が icons.py から 作る（直すときは icons.py を 直して 作り直す）\n"
          "export const ICONS: Record<string, string> = " + json.dumps(icons.ICONS, ensure_ascii=False, indent=1) + ";\n")
    (ROOT / "frontend" / "src" / "icons.ts").write_text(ts, encoding="utf-8")
    print(f"{len(items)} 個の アプリアイコンを 作りました")


if __name__ == "__main__":
    main()
