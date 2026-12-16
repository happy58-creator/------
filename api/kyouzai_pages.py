"""教材の アプリ（/a/〇〇）。今の pages/*.py を stcompat で そのまま 動かし、画面（web/〇〇）と つなぐ。

  ・ページ：/a/calc など → web/calc/index.html（/static/kz_bridge.js を 先に 読ませる）
  ・GET  /api/a/{key}       … ページを 実行して、部品に 渡す args を 返す
  ・POST /api/a/{key}       … 画面からの 値を 部品の 値に して 実行し、新しい args を 返す
ログインは 教材の 家族アカウント（だれが使う？で 選んだ 人）。記録の「名前」は その人の 今までの 名前。
"""
import json
import re
import threading
from datetime import date

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse

from . import apps, config, stcompat
from .pages import _head

import web_games  # noqa: E402,F401   起動の ときに 共通ファイル（web/_shared）を 各フォルダへ コピーする

router = APIRouter()
WEB = config.ROOT / "web"

# アプリ → (ページの スクリプト, 画面の フォルダ)。ここに ある ものが FastAPI 版で 動く
PAGES = {
    "calc": ("pages/0_計算マスター.py", "calc"),
    "kokugo": ("pages/1_国語.py", "kokugo"),
    "english": ("pages/2_英語.py", "english"),
    "speaking": ("pages/14_英語スピーキング.py", "speaking"),
    "kanji": ("pages/10_漢字.py", "kanji"),
    "typing": ("pages/3_タイピング.py", "typing"),
    "programming": ("pages/4_プログラミング.py", "programming"),
    "itpass": ("pages/12_ITパスポート.py", "itpass"),
    "fe": ("pages/13_基本情報.py", "fe"),
    "history": ("pages/9_履歴.py", "seiseki"),
    "chess": ("pages/7_チェスVS.py", "chess"),
    "boards": ("pages/16_オセロ・五目並べ.py", "boards"),
    "cards": ("pages/17_トランプ.py", "cards"),
    "online": ("pages/15_オンライン対戦.py", "online"),      # 1秒ごとに 部屋を 見に くる（POLL）
}
POLL = {"online": 1000}
# 画面だけで 動く アプリ（もとは Streamlit の ボタンで 作って いた ので、画面を 作り直した）
STANDALONE = {"janken": "janken_app", "lottery": "lottery_app", "rapid": "rapid_app"}
RECORD_SHEETS = {"連打"}          # 画面から 記録を 足せる 表（/api/record）
# ボタンで できた ページ（Python が ページの 形を 返し、st_render.js が 出す）
WIDGET = {"story": "pages/11_ストーリーモード.py"}

import common  # noqa: E402
common.PAGES.setdefault("home", "/")        # st.switch_page(common.PAGES["home"]) で ホームへ


def _pdf_viewer():
    """表彰状（PDF）の ビューア：画面の「表彰状を 見る」は、ページの 中の data-pdf の ボタンを 押す しくみ（kit.js の openPdf）。
    前は Streamlit の 外側の ページに あった ので、同じ ものを 教材の ページに 入れる（common.py の _PDF_OPEN_JS と その CSS）"""
    css = "\n".join(l for l in common._CSS.splitlines() if ".kz-pdf" in l)
    js = common._PDF_OPEN_JS.replace('const CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";',
                                     'const CDN = "/static/pdfjs/";')      # pdf.js は アプリの 中の もの（外の サイトに 頼らない）
    return f"<style>{css}</style>\n{js}"


# いちばん上の「トップにもどる」（Streamlit 版と 同じ 場所・同じ 形）
BACK_BAR = ('<a class="kz-back" href="/"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" '
            'stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'
            '<polyline points="9 22 9 12 15 12 15 22"/></svg>トップにもどる</a>')
BACK_CSS = ('<style>.kz-back{display:inline-flex;align-items:center;gap:6px;margin:6px 0 10px;padding:6px 14px;border-radius:999px;'
            'background:#fff;border:1px solid rgba(84,43,105,.2);color:#542b69;font:700 14px "Zen Maru Gothic",sans-serif;text-decoration:none;'
            'box-shadow:0 2px 8px rgba(84,43,105,.08)}.kz-back:active{transform:scale(.97)}</style>')           # 画面が サーバーを 見に くる 間かく（ミリ秒）

_STATES = {}                      # (端末, 利用者) → session_state
_LOCKS = {}
_GLOBAL = threading.Lock()


def _script(key):
    import unicodedata
    rel = WIDGET[key] if key in WIDGET else PAGES[key][0]
    folder, name = rel.split("/")
    for p in (config.ROOT / folder).iterdir():              # Mac の 濁点の 分かれ方に 左右されない ように
        if unicodedata.normalize("NFC", p.name) == unicodedata.normalize("NFC", name):
            return p
    raise HTTPException(404)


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


def _state_for(s):
    """この 端末・この 人の session_state（Streamlit の ログイン後と 同じ 中身を 入れておく）"""
    k = (s.device["端末ID"], s.profile["利用者ID"])
    with _GLOBAL:
        st = _STATES.get(k)
        lock = _LOCKS.setdefault(k, threading.Lock())
    if st is None:
        st = stcompat._State()
        p = s.profile
        name = p["元の名前"] or p["名前"]
        age = None
        try:
            y, m, d = (int(x) for x in p["誕生日"].split("-"))
            age = apps.age_on(date(y, m, d))
        except ValueError:
            pass
        if age is None and p["種類"] == "大人":
            age = 20                     # 誕生日の ない 大人は 大人の 言葉・問題に（年齢が ないと 小学生 あつかいに なる）
        st.update({"auth_name": name, "player_name": name, "auth_age": age, "auth_guest": False,
                   "auth_admin": _is_page_admin(s.family, p), "auth_expires": 2 ** 40, "auth_cookie_at": 2 ** 40})
        with _GLOBAL:
            _STATES[k] = st
    return st, lock


def _answer(key, comp, notices):
    if not comp:
        return {"args": None, "notices": notices}
    return JSONResponse(content=json.loads(json.dumps({"args": comp["args"], "notices": notices}, default=str, ensure_ascii=False)))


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
    s = _need(request)
    st, lock = _state_for(s)
    with lock:
        comp, notices = stcompat.run_page(_script(key), st, query=_query(q))
        if comp:
            st.setdefault("__main_key__", {})[key] = comp["key"]
    return _answer(key, comp, notices)


@router.post("/api/a/{key}")
def post_value(key: str, body: dict, request: Request):
    if key not in PAGES:
        raise HTTPException(404)
    s = _need(request)
    st, lock = _state_for(s)
    with lock:
        ck = st.get("__main_key__", {}).get(key)
        if ck is None:                                      # まだ 1回も 開いて いない（ふつうは ない）
            comp, _ = stcompat.run_page(_script(key), st)
            ck = comp["key"] if comp else key
            st.setdefault("__main_key__", {})[key] = ck
        comp, notices = stcompat.run_page(_script(key), st, value=body.get("value"), value_key=ck, query=_query(body.get("q") or ""))
    return _answer(key, comp, notices)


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
<link rel="stylesheet" href="/static/st_render.css"></head>
<body><div class="stApp" data-testid="stApp"><div data-testid="stAppViewContainer"><div data-testid="stMain">
<div class="block-container" data-testid="stMainBlockContainer"><div id="kz-root" class="stVerticalBlock" data-testid="stVerticalBlock"></div></div>
</div></div></div>
<script src="/static/st_render.js" data-key="{key}"></script></body></html>"""
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})
    if key in STANDALONE:
        d = STANDALONE[key]
        html = (WEB / d / "index.html").read_text(encoding="utf-8")
        html = html.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<base href="/web/{d}/">\n{_head("kyouzai", title)}\n{BACK_CSS}', 1)
        html = re.sub(r"(<body[^>]*>)", lambda m: m.group(1) + "\n" + BACK_BAR, html, count=1)
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})
    d = PAGES[key][1]
    html = (WEB / d / "index.html").read_text(encoding="utf-8")
    inject = (f'<base href="/web/{d}/">\n{_head("kyouzai", title)}\n'
              f'<script src="/static/kz_bridge.js" data-key="{key}" data-poll="{POLL.get(key, 0)}"></script>\n'
              # Streamlit の 中では まわりに 余白が あった ので、同じ くらいに。下は「ホーム」ボタンの ぶん あける
              '<style>body{max-width:900px;margin:0 auto!important;padding:8px 8px 24px!important;box-sizing:border-box}</style>\n'
              + BACK_CSS + "\n" + _pdf_viewer())
    html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + inject, 1)
    html = re.sub(r"(<body[^>]*>)", lambda m: m.group(1) + "\n" + BACK_BAR, html, count=1)
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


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
    _, name = _me(request)
    fields = {k: v for k, v in (body.get("fields") or {}).items() if k in history.SHEETS[sheet]}
    history.log_result(sheet, who=name, **fields)
    return {"ok": True}


@router.get("/api/record")
def my_records(sheet: str, request: Request):
    import history
    if sheet not in RECORD_SHEETS:
        raise HTTPException(400)
    _, name = _me(request)
    rows = [r for r in history.read_history(sheet) if str(r.get("名前")) == name]
    return {"rows": rows[-500:]}


# ---------------------------------------------------------------- ボタンで できた ページ（ストーリーモード）
def _tree(run):
    return JSONResponse(content=json.loads(json.dumps(
        {"tree": run.tree, "notices": run.notices, "redirect": run.redirect}, default=str, ensure_ascii=False)))


@router.get("/api/w/{key}")
def widget_get(key: str, request: Request):
    if key not in WIDGET:
        raise HTTPException(404)
    s = _need(request)
    st, lock = _state_for(s)
    with lock:
        run = stcompat.run_page(_script(key), st, full=True)
    return _tree(run)


@router.post("/api/w/{key}")
def widget_post(key: str, body: dict, request: Request):
    """{click: ボタンの key} か {component: {key, value}}"""
    if key not in WIDGET:
        raise HTTPException(404)
    s = _need(request)
    st, lock = _state_for(s)
    comp = body.get("component") or {}
    with lock:
        run = stcompat.run_page(_script(key), st, full=True, clicked=body.get("click"),
                                value=comp.get("value"), value_key=comp.get("key"))
    return _tree(run)


@router.get("/kz-assets/{name:path}")
def asset_file(name: str):
    base = (config.ROOT / "assets").resolve()
    path = (base / name).resolve()
    if not path.is_relative_to(base) or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "public, max-age=86400"})
