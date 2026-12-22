"""ページの 頭（アイコン・manifest）。教材・家計簿・買い物で 共通の 部品。"""
import html

from . import apps

# ホーム画面に 置ける アプリは 3つ。それぞれ 独立した アプリで、おたがいに 行き来しない。
# 家計簿は /kakeibo、買い物は /kaimono の 下。それ以外の ページは ぜんぶ 教材
HOME_APPS = {
    "kyouzai": {"name": "教材", "start": "/", "bg": "#ece2ff"},
    "kakeibo": {"name": "家計簿", "start": "/kakeibo", "bg": "#dcf3ec"},
    "kaimono": {"name": "買い物", "start": "/kaimono", "bg": "#fde4dc"},
}


def _app_meta(path):
    """URL から（ホーム画面アイコンの アプリ, タブの 題名）を きめる。/a/kanji → (kyouzai, 漢字のかきとり)"""
    parts = [p for p in path.split("/") if p]
    if parts and parts[0] in ("kakeibo", "kaimono"):
        return parts[0], HOME_APPS[parts[0]]["name"]
    table = apps.all_keys()
    if len(parts) >= 2 and parts[0] == "a" and parts[1] in table:
        return "kyouzai", table[parts[1]][2][0]
    return "kyouzai", "きょうざい"


def _head(group, title):
    h = HOME_APPS[group]
    return (f'<title>{html.escape(title)}</title>\n'
            f'<link rel="icon" type="image/svg+xml" href="/icons/{group}.svg">\n'
            f'<link rel="apple-touch-icon" href="/icons/{group}-180.png">\n'
            f'<link rel="manifest" href="/manifest/{group}.webmanifest">\n'
            f'<meta name="apple-mobile-web-app-title" content="{html.escape(h["name"])}">\n'
            f'<meta name="apple-mobile-web-app-capable" content="yes">\n'
            f'<meta name="mobile-web-app-capable" content="yes">\n'
            f'<meta name="theme-color" content="{h["bg"]}">\n'
            # スマホの「ダブルタップで 拡大」を 止める（月送りなどを タンタンと 続けて 押すと 拡大して しまう）。
            # 2本指で 広げる 拡大は そのまま 使える。* は 強さ 0 なので、ゲームの 画面などで 別に 決めて いれば そちらが 勝つ
            f'<style>*{{touch-action:manipulation}}</style>\n'
            # オフラインでも 開ける ように（/sw.js）。つながって いない ときは 右上に「📴 オフライン」
            f'<script src="/static/offline.js"></script>\n'
            f'<script src="/static/push.js"></script>'          # スマホへの 通知の 設定の 部品（KZPUSH）
            + ('\n<script src="/static/kakei_sec.js"></script>' if group in ("kakeibo", "kaimono") else ""))   # 端末と パスワード（KZSEC）
