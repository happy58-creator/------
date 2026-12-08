"""JavaScript で動くゲーム画面（Streamlit カスタムコンポーネント）。中身は web/ フォルダ。"""
from pathlib import Path

import streamlit.components.v1 as components

_WEB = Path(__file__).parent / "web"


# ---------------------------------------------------------------- 共通ファイル
# アイコン・部品・Vue などは web/_shared/ に 1つだけ置く。Streamlit の部品は 自分のフォルダの中しか 読めないので、
# 起動したときに 各フォルダへ コピーする（コピーは git に入れない：.gitignore）。直すのは web/_shared/ だけ
_APPS = ["calc", "english", "fe", "itpass", "kanji", "kokugo", "programming", "seiseki", "speaking", "typing"]
_KIT = ["english", "kanji", "kokugo", "programming", "seiseki", "speaking", "typing"]
SHARED = {
    "icons.js": _APPS,
    "vendor/vue.global.prod.js": _APPS + ["online", "boards", "cards"],
    "boardgames.js": ["online", "boards", "cards"],          # オセロ・五目並べの ルールと CPU（ひとり用と オンラインで 共通）
    "streamlit.js": _APPS + ["home", "online", "boards", "cards", "chess", "amida", "tap"],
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
_chess = components.declare_component("chess_game", path=str(_WEB / "chess"))
_typing = components.declare_component("typing_game", path=str(_WEB / "typing"))
_tap = components.declare_component("tap_game", path=str(_WEB / "tap"))
_kanji = components.declare_component("kanji_game", path=str(_WEB / "kanji"))
_amida = components.declare_component("amida_game", path=str(_WEB / "amida"))
_itpass = components.declare_component("itpass_study", path=str(_WEB / "itpass"))
_fe = components.declare_component("fe_study", path=str(_WEB / "fe"))
_calc = components.declare_component("calc_study", path=str(_WEB / "calc"))
_english = components.declare_component("english_study", path=str(_WEB / "english"))
_speaking = components.declare_component("speaking_study", path=str(_WEB / "speaking"))
_programming = components.declare_component("programming_study", path=str(_WEB / "programming"))
_kokugo = components.declare_component("kokugo_study", path=str(_WEB / "kokugo"))
_history = components.declare_component("history_view", path=str(_WEB / "seiseki"))   # "history" は .gitignore で外されるので別の名前
# トップ画面の下のメニューとカレンダー（同じ JavaScript。iframe の名前を分けて、CSS で下のメニューだけ画面の下に固定する）
_home_footer = components.declare_component("home_footer", path=str(_WEB / "home"))
_home_calendar = components.declare_component("home_calendar", path=str(_WEB / "home"))


_online = components.declare_component("online_game", path=str(_WEB / "online"))
_boards = components.declare_component("board_game", path=str(_WEB / "boards"))


def board_game(key="boards"):
    """オセロ・五目並べ（CPU対戦・2人対戦）。ゲームが 終わると {type: "game_over", id, game, mode, level, result, moves} を 返す"""
    return _boards(key=key, default=None)


_cards = components.declare_component("card_game", path=str(_WEB / "cards"))


def card_game(key="cards"):
    """トランプ（コンピューター対戦）：神経衰弱・ババ抜き・七並べ・大富豪。ゲームが 終わると {type: "game_over", id, game, players, result} を 返す"""
    return _cards(key=key, default=None)


def online_game(key, **args):
    """オンライン対戦（ロビー・部屋・ゲーム）。押した 操作を {op, ..., nonce} で 返す。中身は online.py"""
    return _online(key=key, default=None, **args)


def chess_game(key="chess"):
    """チェス盤。ゲームが終わると結果の dict を返す（それまでは None）。"""
    return _chess(key=key, default=None)


def tap_game(duration, round, key):
    """連打ボタン。時間切れになると {"round", "clicks"} を返す（それまでは None）。"""
    return _tap(duration=duration, round=round, key=key, default=None)


def amida_game(key, **args):
    """あみだくじ。人数ぶんの names と mode("lot"=くじ引き / "rank"=じゅんい決め)、round(新しいゲームの番号)を渡す。"""
    return _amida(key=key, default=None, **args)


def kanji_game(key, **args):
    """漢字の書き取り。10字おわると {"type": "kanji_done", "round", "time", "results"} を返す（それまでは None）。"""
    return _kanji(key=key, default=None, **args)


def typing_game(app, key, **args):
    """app は "typing"（ローマ字タイピング）/ "code"（プログラミング）/ "sandbox"（じゆうモード）。"""
    return _typing(app=app, key=key, default=None, **args)


def itpass_study(key, **args):
    """ITパスポートの学習画面。1回分の結果 {"type": "log", ...} や AIへの質問 {"type": "ask", ...} を返す（それまでは None）。"""
    return _itpass(key=key, default=None, **args)


def home_footer(key, **args):
    """トップ画面の下のメニュー。押したタブ {"tab", "nonce"} を返す。"""
    return _home_footer(key=key, default=None, mode="footer", **args)


def home_calendar(key, **args):
    """学習のカレンダー。{"type": "day", "date"} か {"type": "month", "ym"}（どちらも nonce つき）を返す。"""
    return _home_calendar(key=key, default=None, mode="calendar", **args)


def fe_study(key, **args):
    """基本情報技術者試験の学習画面（ITパスポートと同じつくり）。結果 {"type": "log", ...} や AIへの質問 {"type": "ask", ...} を返す。"""
    return _fe(key=key, default=None, **args)


def calc_study(key, **args):
    """算数・数学マスター（練習問題と学ぶ）。たのみごと {"type": "start" / "check" / "ai" / "learned" / "example", "nonce", ...} を返す。"""
    return _calc(key=key, default=None, **args)


def english_study(key, **args):
    """AI英語チャレンジ。たのみごと {"type": "gen" / "log", "nonce", ...} を返す（js_page.serve で受ける）。"""
    return _english(key=key, default=None, **args)


def speaking_study(key, **args):
    """AI英語スピーキング（聞いて答える・見て話す）。たのみごと {"type": "gen" / "done", "nonce", ...} を返す（js_page.serve で受ける）。"""
    return _speaking(key=key, default=None, **args)


def programming_study(key, **args):
    """AIプログラミング教室。たのみごと {"type": "gen" / "log", "nonce", ...} を返す（js_page.serve で受ける）。"""
    return _programming(key=key, default=None, **args)


def kanji_study(key, **args):
    """漢字のかきとり（えらぶ画面・書き取り・けっか）。たのみごと {"type": "start" / "done", "nonce", ...} を返す（js_page.serve で受ける）。"""
    return _kanji(key=key, default=None, **args)


def typing_study(key, **args):
    """AIタイピングマスター（えらぶ画面・ゲーム・けっか・裏メニュー）。たのみごと {"type": "gen" / "typing_done" / "code_done", "nonce", ...} を返す。"""
    return _typing(key=key, default=None, app="study", **args)


def kokugo_study(key, **args):
    """AI国語アドベンチャー（問題にちょうせん・学ぶ）。たのみごと {"type": "gen" / "essay" / "done" / "ai" / "learned" / "lquiz", "nonce", ...} を返す。"""
    return _kokugo(key=key, default=None, **args)


def history_view(key, **args):
    """せいせきの履歴。たのみごと {"type": "load" / "pdf", "sheet", "nonce", ...} を返す（js_page.serve で受ける）。"""
    return _history(key=key, default=None, **args)
