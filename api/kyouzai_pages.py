"""教材の アプリ（/a/〇〇）。中身は kz_apps/〇〇.py の run(value)、画面は web/〇〇。

  ・ページ：/a/calc など → web/calc/index.html（/static/kz_bridge.js を 先に 読ませる）
  ・GET  /api/a/{key}       … run() で 画面に わたす もの（args）を 返す
  ・POST /api/a/{key}       … 画面からの 値で run(value) を 呼び、新しい args を 返す
ログインは 教材の 家族アカウント（だれが使う？で 選んだ 人）。記録の「名前」は その人の 今までの 名前。
"""
import importlib
import json
import re
import threading
import time
from datetime import date

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse

from . import apps, config
from .pages import _head

import kzctx  # noqa: E402
import web_games  # noqa: E402,F401   起動の ときに 共通ファイル（web/_shared）を 各フォルダへ コピーする

router = APIRouter()
WEB = config.ROOT / "web"

# アプリ → (中身の モジュール（kz_apps/〇〇.py）, 画面の フォルダ（web/〇〇）)
PAGES = {
    "calc": ("calc", "calc"),
    "kokugo": ("kokugo", "kokugo"),
    "english": ("english", "english"),
    "speaking": ("speaking", "speaking"),
    "kanji": ("kanji", "kanji"),
    "typing": ("typing_app", "typing"),
    "programming": ("programming", "programming"),
    "itpass": ("itpass", "itpass"),
    "fe": ("fe", "fe"),
    "history": ("seiseki", "seiseki"),
    "chess": ("chess", "chess"),
    "boards": ("boards", "boards"),
    "cards": ("cards", "cards"),
    "online": ("online_page", "online"),      # 1秒ごとに 部屋を 見に くる（POLL）
}
POLL = {"online": 1000}
RT = {"online": "online"}         # 常時接続（realtime/server.js）で「変わった」を すぐ 受けとる アプリ。つながらない ときは POLL で 見に くる
# 画面だけで 動く アプリ（もとは Streamlit の ボタンで 作って いた ので、画面を 作り直した）
STANDALONE = {"janken": "janken_app", "lottery": "lottery_app", "rapid": "rapid_app"}
RECORD_SHEETS = {"連打"}          # 画面から 記録を 足せる 表（/api/record）
# ボタンで できた ページ（Python が ページの 形を 返し、/static/ui_render.js が 出す。story_ui.py）
WIDGET = {"story": "kz_apps/story_page.py"}

import common  # noqa: E402


def _pdf_viewer():
    """表彰状（PDF）の ビューア：画面の「表彰状を 見る」は、ページの 中の data-pdf の ボタンを 押す しくみ（kit.js の openPdf）。
    前は Streamlit の 外側の ページに あった ので、同じ ものを 教材の ページに 入れる（common.py の _PDF_OPEN_JS と _PDF_CSS）"""
    css = common._PDF_CSS
    js = common._PDF_OPEN_JS.replace('const CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";',
                                     'const CDN = "/static/pdfjs/";')      # pdf.js は アプリの 中の もの（外の サイトに 頼らない）
    return f"<style>{css}</style>\n{js}"


# いちばん上の「トップにもどる」（Streamlit 版と 同じ 場所・同じ 形）
BACK_BAR = ('<a class="kz-back" href="/"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" '
            'stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'
            '<polyline points="9 22 9 12 15 12 15 22"/></svg>トップにもどる</a>')
BACK_CSS = ('<style>.kz-back{display:inline-flex;align-items:center;gap:6px;margin:6px 0 10px;padding:0 18px;min-height:44px;box-sizing:border-box;border-radius:999px;'
            'background:#fff;border:1px solid rgba(84,43,105,.2);color:#542b69;font:700 14px "Zen Maru Gothic",sans-serif;text-decoration:none;'
            'box-shadow:0 2px 8px rgba(84,43,105,.08)}.kz-back:active{transform:scale(.97)}</style>')           # 画面が サーバーを 見に くる 間かく（ミリ秒）

_STATES = {}                      # (端末, 利用者) → session_state
_USED = {}                        # (端末, 利用者) → さいごに 使った 時刻
_LOCKS = {}
_GLOBAL = threading.Lock()


def _is_page_admin(fam, prof):
    """教材の ページの「管理者」（記録の 画面で ぜんいんの 記録が 見える・学年の しばりが ない）。
    今の 記録は「名前」で 持ち主を 表すので、家族の 壁が ない。だから ほかの 家族の 管理者には させない：
    システム管理者（あなた）と、システム管理者の いる 家族（野上家）の 家族の管理者 だけ（Streamlit 版の「管理者 ○」と 同じ 人）"""
    roles = fam.roles(prof["利用者ID"])
    if "システム管理者" in roles:
        return True
    if "家族の管理者" not in roles:
        return False
    return any("システム管理者" in fam.roles(x["利用者ID"]) for x in fam.profiles(include_paused=True))


def _ctx_for(s, query=None, client=""):
    """この 端末・この 人の Ctx（state は たのみごとを またいで 残る）と、その 人の 鍵"""
    k = (s.device["端末ID"], s.profile["利用者ID"])
    with _GLOBAL:
        state = _STATES.setdefault(k, {})
        lock = _LOCKS.setdefault(k, threading.Lock())
        now = time.time()
        _USED[k] = now
        if len(_USED) > 300:                 # 3日 使って いない 端末・人の 作業中の 中身は すてる（たまりつづけない ように）
            for old in [x for x, t in _USED.items() if now - t > 3 * 86400]:
                _USED.pop(old, None); _STATES.pop(old, None); _LOCKS.pop(old, None)
    p = s.profile
    age = None
    try:
        y, m, d = (int(x) for x in str(p["誕生日"] or "").split("-"))
        age = apps.age_on(date(y, m, d))
    except (ValueError, TypeError):
        pass
    if age is None and p["種類"] == "大人":
        age = 20                     # 誕生日の ない 大人は 大人の 言葉・問題に（年齢が ないと 小学生 あつかいに なる）
    c = kzctx.Ctx(name=p["元の名前"] or p["名前"], age=age, admin=_is_page_admin(s.family, p), state=state, query=query,
                   client=client[:40], family=s.family.id, profile=p["利用者ID"])
    return c, lock


def _run(key, s, value=None, q="", client=""):
    mod = importlib.import_module("kz_apps." + PAGES[key][0])
    c, lock = _ctx_for(s, _query(q), client)
    with lock, kzctx.using(c):
        args = mod.run(value)
    # who：いまの 人。画面は 送れなかった 記録を この 端末に のこし、同じ 人の ときだけ あとで 送りなおす
    return JSONResponse(content=json.loads(json.dumps({"args": args, "notices": c.notices, "who": s.profile["利用者ID"]},
                                                      default=_json_default, ensure_ascii=False)))


def _json_default(o):
    if isinstance(o, (set, frozenset)):
        return sorted(o)
    return str(o)


def _query(q):
    """画面の ?room=1234 など（ページの URL の うしろ）"""
    from urllib.parse import parse_qsl
    return dict(parse_qsl(str(q).lstrip("?")))


def _need(request: Request):
    from .main import need_profile, need_login      # 循環 import を さける
    return need_profile(need_login(request))


@router.get("/api/a/{key}")
def get_args(key: str, request: Request, q: str = ""):
    if key not in PAGES:
        raise HTTPException(404)
    return _run(key, _need(request), q=q, client=request.headers.get("x-kz-client", ""))


@router.post("/api/a/{key}")
def post_value(key: str, body: dict, request: Request):
    if key not in PAGES:
        raise HTTPException(404)
    s = _need(request)
    value = body.get("value")
    if body.get("who") and body["who"] != s.profile["利用者ID"]:     # 送りなおしの 記録が ちがう 人の もの → 入れない
        value = None
    return _run(key, s, value, body.get("q") or "", request.headers.get("x-kz-client", ""))


def page(key, request: Request):
    """/a/{key} の ページ。動く アプリなら その 画面、まだなら None（「ひっこし中」の 画面に する）"""
    if key not in PAGES and key not in STANDALONE and key not in WIDGET:
        return None
    from .main import _session
    s = _session(request)
    if not s:
        return RedirectResponse(f"/login?next=/a/{key}", status_code=303)
    if not s.profile:
        return RedirectResponse(f"/who?next=/a/{key}", status_code=303)
    title = apps.all_keys()[key][2][0]
    if key in WIDGET:
        html = f"""<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
{_head("kyouzai", title)}
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@400;700;900&display=swap">
<link rel="stylesheet" href="/static/ui_render.css">
{BACK_CSS}<style>body > .kz-back{{margin-left:12px}}</style></head>
<body>{BACK_BAR}<div class="stApp" data-testid="stApp"><div data-testid="stAppViewContainer"><div data-testid="stMain">
<div class="block-container" data-testid="stMainBlockContainer"><div id="kz-root" class="stVerticalBlock" data-testid="stVerticalBlock"></div></div>
</div></div></div>
<script src="/static/ui_render.js" data-key="{key}"></script></body></html>"""
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})
    if key in STANDALONE:
        d = STANDALONE[key]
        html = (WEB / d / "index.html").read_text(encoding="utf-8")
        html = html.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<base href="/web/{d}/">\n{_head("kyouzai", title)}\n{BACK_CSS}', 1)
        html = re.sub(r"(<body[^>]*>)", lambda m: m.group(1) + "\n" + BACK_BAR, html, count=1)
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})
    d = PAGES[key][1]
    html = (WEB / d / "index.html").read_text(encoding="utf-8")
    kbd = _kbd_note(key)
    inject = (f'<base href="/web/{d}/">\n{_head("kyouzai", title)}\n'
              + ('<script src="/static/rt.js"></script>\n' if key in RT else "")
              + f'<script src="/static/kz_bridge.js" data-key="{key}" data-poll="{POLL.get(key, 0)}" data-rt="{RT.get(key, "")}"></script>\n'
              # Streamlit の 中では まわりに 余白が あった ので、同じ くらいに。下は「ホーム」ボタンの ぶん あける
              '<style>body{max-width:900px;margin:0 auto!important;padding:8px 8px 24px!important;box-sizing:border-box}</style>\n'
              + BACK_CSS + "\n" + _pdf_viewer())
    html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + inject, 1)
    html = re.sub(r"(<body[^>]*>)", lambda m: m.group(1) + "\n" + BACK_BAR + kbd, html, count=1)
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


def _kbd_note(key):
    """キーボードが 前提の 教材：タッチだけの 端末（スマホ など）では 上に 帯を 出す（×で とじる）"""
    if key not in apps.KEYBOARD:
        return ""
    return """
<div id="kz-kbd" style="display:none;margin:6px 0 8px;padding:10px 12px;border-radius:12px;background:#efedff;border:1.5px solid #b9b2ff;color:#3b318f;font:700 14px/1.5 sans-serif;gap:8px;align-items:flex-start">
<span style="flex:1">⌨️ この 教材は <b>キーボードで 入力</b>します。スマホの 画面だけでは ほとんど 進められません。パソコンや キーボードつきの タブレットで あそんでね。</span>
<button type="button" aria-label="とじる" style="border:0;background:none;font:700 18px sans-serif;color:#3b318f;min-width:36px;min-height:36px" onclick="this.parentNode.remove()">×</button></div>
<script>(function(){var m=window.matchMedia;if(m&&m("(pointer: coarse)").matches&&!m("(any-pointer: fine)").matches){var e=document.getElementById("kz-kbd");if(e){e.style.display="flex";}}})();</script>
"""


@router.get("/web/{d}/{name:path}")
def web_file(d: str, name: str):
    base = (WEB / d).resolve()
    path = (base / name).resolve()
    if d.startswith("_") or not path.is_relative_to(base) or not path.is_file() or path.suffix in (".py", ".md"):
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "no-cache"})


# ---------------------------------------------------------------- 記録（画面だけで 動く アプリ から）
def _me(request):
    s = _need(request)
    return s, s.profile["元の名前"] or s.profile["名前"]


@router.post("/api/record")
def add_record(body: dict, request: Request):
    import history
    sheet = body.get("sheet")
    if sheet not in RECORD_SHEETS:
        raise HTTPException(400)
    s, name = _me(request)
    if body.get("who") and body["who"] != s.profile["利用者ID"]:     # 送りなおしの 記録が ちがう 人の もの → 入れない
        raise HTTPException(412, "ちがう 人の 記録です")
    fields = {k: v for k, v in (body.get("fields") or {}).items() if k in history.SHEETS[sheet]}
    with kzctx.using(kzctx.Ctx(name=name, family=s.family.id, profile=s.profile["利用者ID"])):     # 記録の 持ち主（家族ID・利用者ID）
        where = history.log_result(sheet, who=name, **fields)
    if where is None:                                   # 保存 できなかった ことを 画面に 知らせる（成功に 見せない）
        raise HTTPException(503, "記録を 保存 できませんでした。少し あとで もう一度 ためしてね")
    return {"ok": True, "where": where}


@router.get("/api/record")
def my_records(sheet: str, request: Request):
    import history
    if sheet not in RECORD_SHEETS:
        raise HTTPException(400)
    s, name = _me(request)
    c = kzctx.Ctx(name=name, family=s.family.id, profile=(s.profile or {}).get("利用者ID", ""))
    with kzctx.using(c):
        rows = kzctx.mine(history.read_history(sheet))
    return {"rows": rows[-500:]}


# ---------------------------------------------------------------- ボタンで できた ページ（ストーリーモード）
def _widget(key, s, clicked=None, comp=None):
    import story_ui
    comp = comp or {}
    c, lock = _ctx_for(s)
    with lock, kzctx.using(c):
        out = story_ui.run_script(config.ROOT / WIDGET[key], clicked=clicked, value=comp.get("value"), value_key=comp.get("key"))
    return JSONResponse(content=json.loads(json.dumps({**out, "notices": c.notices}, default=_json_default, ensure_ascii=False)))


@router.get("/api/w/{key}")
def widget_get(key: str, request: Request):
    if key not in WIDGET:
        raise HTTPException(404)
    return _widget(key, _need(request))


@router.post("/api/w/{key}")
def widget_post(key: str, body: dict, request: Request):
    """{click: ボタンの key} か {component: {key, value}}"""
    if key not in WIDGET:
        raise HTTPException(404)
    return _widget(key, _need(request), body.get("click"), body.get("component"))


@router.get("/kz-assets/{name:path}")
def asset_file(name: str):
    base = (config.ROOT / "assets").resolve()
    path = (base / name).resolve()
    if not path.is_relative_to(base) or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "public, max-age=86400"})
