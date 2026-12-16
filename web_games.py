"""教材の 画面（web/〇〇）の 共通ファイルを 配る。サーバーが 起動した ときに 1回 動く（api/kyouzai_pages.py が import する）。"""
from pathlib import Path


_WEB = Path(__file__).parent / "web"


# ---------------------------------------------------------------- 共通ファイル
# アイコン・部品・Vue などは web/_shared/ に 1つだけ置く。各画面は 自分の フォルダの 中を 読むので、
# 起動したときに 各フォルダへ コピーする（コピーは git に入れない：.gitignore）。直すのは web/_shared/ だけ
_APPS = ["calc", "english", "fe", "itpass", "kanji", "kokugo", "programming", "seiseki", "speaking", "typing"]
_KIT = ["english", "kanji", "kokugo", "programming", "seiseki", "speaking", "typing"]
SHARED = {
    "icons.js": _APPS,
    "vendor/vue.global.prod.js": _APPS + ["online", "boards", "cards"],
    "boardgames.js": ["online", "boards", "cards"],          # オセロ・五目並べの ルールと CPU（ひとり用と オンラインで 共通）
    "kz.js": _APPS + ["home", "online", "boards", "cards", "chess", "amida", "tap"],
    "kit.js": _KIT,
    "base.css": _KIT,
    "exam_kit.js": ["fe", "itpass"],
    "exam_reader.js": ["fe", "itpass"],
}


# 共通ファイル以外で、ほかの 部品に コピーする もの（元の 場所 → コピー先）
COPIES = {"chess/engine.js": ["online/chess_engine.js"],   # オンライン対戦の チェスも 同じ ルール
          # ひとり用 トランプ（web/cards）は オンライン対戦の トランプの ルール・画面・ロボを そのまま つかう
          "online/games.js": ["cards/games.js"], "online/cards.js": ["cards/cards.js"],
          "online/sfx.js": ["cards/sfx.js"], "online/style.css": ["cards/online.css"]}


def _sync_shared():
    src = _WEB / "_shared"
    items = [(src / name, [_WEB / app / name for app in apps], name) for name, apps in SHARED.items()]
    items += [(_WEB / name, [_WEB / d for d in dsts], name) for name, dsts in COPIES.items()]
    for path, dsts, name in items:
        try:
            data = path.read_bytes()
        except OSError as e:
            print(f"[共通ファイル] {name} が 読めない: {e}", flush=True)
            continue
        for dst in dsts:
            try:
                if not dst.exists() or dst.read_bytes() != data:
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    dst.write_bytes(data)
            except OSError as e:
                print(f"[共通ファイル] {dst} に コピーできない: {e}", flush=True)


_sync_shared()
