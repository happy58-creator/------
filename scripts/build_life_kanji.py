"""みらいすごろくの 漢字の 読み問題を data/kanji.json から 作る → web/online/life_kanji.js
「◯ の 音読みは？」の 問題に 使う（学年ごと [漢字, 音読み]）。"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
d = json.loads((ROOT / "data" / "kanji.json").read_text(encoding="utf-8"))
kata = str.maketrans({chr(c): chr(c - 0x60) for c in range(0x30A1, 0x30F7)})
out = {g: [] for g in range(1, 7)}
for k, v in d.items():
    g = v.get("g")
    if g not in out:
        continue
    # 音読み（カタカナ）を 使う。訓読みは 元データに めずらしい 読みが まざるので 使わない
    word = ans = None
    for r in v.get("o") or []:
        if re.fullmatch(r"[ァ-ヶー]+", r):
            word, ans = k, r
            break
    if word:
        out[g].append([word, ans])
js = ("/* みらいすごろくの 漢字の 読み問題（data/kanji.json から 作った。学年ごと [漢字, 音読み]）。scripts/build_life_kanji.py で 作りなおせる */\n"
      "window.LIFE_KANJI = " + json.dumps({str(g): v for g, v in out.items()}, ensure_ascii=False, separators=(",", ":")) + ";\n")
(ROOT / "web" / "online" / "life_kanji.js").write_text(js, encoding="utf-8")
print({g: len(v) for g, v in out.items()})
