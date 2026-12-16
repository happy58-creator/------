"""きょうざい の FastAPI（Streamlit 版の 置きかえ）。

起動：.venv-api/bin/uvicorn api.main:app --host 127.0.0.1 --port 8000
画面（frontend/dist）も ここから 出す。/api/ 以外の GET は index.html（アプリごとの アイコンを 入れて）を 返す。
"""
import html
import json
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel

import sqlstore

from . import apps, config, db, security


@asynccontextmanager
async def _lifespan(app):
    sqlstore.configure(config.db_config())
    db.init()
    yield


app = FastAPI(title="きょうざい", docs_url=None, redoc_url=None, openapi_url=None, lifespan=_lifespan)


# ---------------------------------------------------------------------------
# 書きかえる 操作は、画面の JavaScript から だけ 受け付ける（ほかの サイトからの なりすまし 防止）。
# クッキーは SameSite=Lax。そのうえ 自前の ヘッダーを 必須に すると、ほかの サイトからは 送れない
# ---------------------------------------------------------------------------
@app.middleware("http")
async def _guard(request: Request, call_next):
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.url.path.startswith("/api/"):
        if request.headers.get("x-kyouzai") != "1":
            return JSONResponse({"detail": "bad request"}, status_code=403)
    resp = await call_next(request)
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    return resp


def _ip(request):
    return request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "")


def _set_cookie(resp, token, max_age):
    resp.set_cookie(config.COOKIE_NAME, token, max_age=max_age, httponly=True, secure=config.COOKIE_SECURE,
                    samesite="lax", path="/")


class Session:
    def __init__(self, family, device, profile):
        self.family = family          # db.Family
        self.device = device          # 端末の 行
        self.profile = profile        # 利用者の 行 または None


def _session(request: Request):
    """ログイン中の 端末（なければ None）。PIN つきの 利用者は しばらく 使わないと 選びなおし"""
    token = request.cookies.get(config.COOKIE_NAME)
    if not token:
        return None
    rows = db.select("端末", f"{db.q('鍵')} = {db.ph()}", [security.token_key(token)])
    if not rows:
        return None
    dev = rows[0]
    now = db.now()
    if int(dev["取り消し"]) or int(dev["期限"]) < now:
        return None
    fam = db.Family(dev["家族ID"])
    info = fam.info()
    if not info or info["状態"] != "使用中":
        return None
    prof = fam.profile(dev["利用者ID"]) if dev["利用者ID"] else None
    if prof and (prof["状態"] != "使用中"
                 or (prof["PIN"] and now - max(int(dev["最後に使った日時"]), int(dev["選んだ日時"])) > config.PIN_IDLE_SECONDS)):
        fam.set_device_profile(dev["端末ID"], "")
        prof = None
    if now - int(dev["最後に使った日時"]) > 60:      # 毎回は 書かない
        db.run(f"UPDATE {db.q('端末')} SET {db.q('最後に使った日時')} = {db.ph()} WHERE {db.q('端末ID')} = {db.ph()}",
               [now, dev["端末ID"]])
    return Session(fam, dev, prof)


def need_login(request: Request):
    s = _session(request)
    if not s:
        raise HTTPException(401, "login")
    return s


def need_profile(s: Session = Depends(need_login)):
    if not s.profile:
        raise HTTPException(409, "profile")
    return s


def _public_profile(p):
    return {"id": p["利用者ID"], "name": p["名前"], "icon": p["アイコン"] or "smile", "color": p["色"] or "",
            "kind": p["種類"], "pin": bool(p["PIN"])}


# ---------------------------------------------------------------------------
# ログイン（家族）
# ---------------------------------------------------------------------------
class LoginIn(BaseModel):
    login_id: str
    password: str
    device_name: str = ""


@app.post("/api/login")
def login(body: LoginIn, request: Request):
    login_id = security.norm_login(body.login_id)
    ip = _ip(request)
    wait = security.login_throttle.wait(f"id:{login_id}")
    if wait:
        db.log("ログイン", "待ち中", ip=ip)
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってから やりなおしてね。")
    fam = db.family_by_login(login_id) if login_id else None
    if not fam or fam["状態"] != "使用中" or not security.check_secret(fam["パスワード"], body.password):
        security.login_throttle.fail(f"id:{login_id}")
        db.log("ログイン", "失敗", family_id=fam["家族ID"] if fam else "", ip=ip)
        raise HTTPException(401, "ログインID か パスワードが ちがうよ。")
    security.login_throttle.ok(f"id:{login_id}")
    token, key = security.new_device_token()
    now = db.now()
    dev_id = db.new_id("d_")
    name = security.norm(body.device_name)[:100] or security.norm(request.headers.get("user-agent", ""))[:200]
    db.insert("端末", {"端末ID": dev_id, "家族ID": fam["家族ID"], "鍵": key, "端末名": name, "最後に使った日時": now,
                     "期限": now + config.DEVICE_DAYS * 86400, "作成日時": now})
    db.log("ログイン", "成功", family_id=fam["家族ID"], device_id=dev_id, ip=ip)
    resp = JSONResponse({"ok": True})
    _set_cookie(resp, token, config.DEVICE_DAYS * 86400)
    return resp


@app.post("/api/logout")
def logout(request: Request):
    s = _session(request)
    if s:
        db.run(f"UPDATE {db.q('端末')} SET {db.q('取り消し')} = 1 WHERE {db.q('端末ID')} = {db.ph()}", [s.device["端末ID"]])
        db.log("ログアウト", "", family_id=s.family.id, device_id=s.device["端末ID"], ip=_ip(request))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(config.COOKIE_NAME, path="/")
    return resp


@app.get("/api/session")
def session(s: Session = Depends(need_login)):
    info = s.family.info()
    roles = sorted(s.family.roles(s.profile["利用者ID"])) if s.profile else []
    return {"family": {"name": info["家族名"]},
            "profile": _public_profile(s.profile) if s.profile else None,
            "roles": roles,
            "profiles": [_public_profile(p) for p in s.family.profiles()]}


# ---------------------------------------------------------------------------
# だれが使う？（利用者を 選ぶ）
# ---------------------------------------------------------------------------
class PickIn(BaseModel):
    profile_id: str
    pin: str = ""


@app.post("/api/profile")
def pick_profile(body: PickIn, request: Request, s: Session = Depends(need_login)):
    prof = s.family.profile(body.profile_id)          # ほかの 家族の ID なら None
    if not prof or prof["状態"] != "使用中":
        raise HTTPException(404, "その人は いないよ。")
    if prof["PIN"]:
        key = f"pin:{prof['利用者ID']}"
        wait = security.pin_throttle.wait(key)
        if wait:
            raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってね。")
        if not security.check_secret(prof["PIN"], body.pin):
            security.pin_throttle.fail(key)
            db.log("PIN", "失敗", family_id=s.family.id, profile_id=prof["利用者ID"], device_id=s.device["端末ID"], ip=_ip(request))
            raise HTTPException(403, "PIN が ちがうよ。")
        security.pin_throttle.ok(key)
    s.family.set_device_profile(s.device["端末ID"], prof["利用者ID"])
    db.log("利用者を選ぶ", "", family_id=s.family.id, profile_id=prof["利用者ID"], device_id=s.device["端末ID"], ip=_ip(request))
    return {"ok": True}


@app.delete("/api/profile")
def leave_profile(s: Session = Depends(need_login)):
    s.family.set_device_profile(s.device["端末ID"], "")
    return {"ok": True}


# ---------------------------------------------------------------------------
# ホーム
# ---------------------------------------------------------------------------
@app.get("/api/home")
def home(s: Session = Depends(need_profile)):
    feats = db.jload(s.family.info().get("使える機能"), {})
    band, sections, items = apps.for_profile(s.profile, feats)
    legacy = {a[0]: a[7] for a in apps.APPS + apps.ADULT_APPS}
    for a in items:
        a["legacy"] = f"{config.LEGACY_URL}/{legacy[a['key']]}"
    return {"band": band, "sections": sections, "apps": items}


@app.get("/api/health")
def health():
    db.run("SELECT 1", fetch=True)
    return {"ok": True, "time": int(time.time())}


# ---------------------------------------------------------------------------
# 画面（Vite で 作った もの）と、アプリごとの ホーム画面アイコン
# ---------------------------------------------------------------------------
# ホーム画面に 置ける アプリは 3つ。家計簿と 買い物 以外の ページは ぜんぶ「教材」の アイコンに なる
HOME_APPS = {
    "kyouzai": {"name": "教材", "start": "/", "bg": "#ece2ff"},
    "kakeibo": {"name": "家計簿", "start": "/a/kakeibo", "bg": "#dcf3ec"},
    "kaimono": {"name": "買い物", "start": "/a/kaimono", "bg": "#fde4dc"},
}


def _app_meta(path):
    """URL から（ホーム画面アイコンの アプリ, タブの 題名）を きめる。/a/kanji → (kyouzai, 漢字のかきとり)"""
    parts = [p for p in path.split("/") if p]
    table = apps.all_keys()
    if len(parts) >= 2 and parts[0] == "a" and parts[1] in table:
        key = parts[1]
        return (key if key in HOME_APPS else "kyouzai"), table[key][2][0]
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
            f'<meta name="theme-color" content="{h["bg"]}">')


@app.get("/manifest/{group}.webmanifest")
def manifest(group: str):
    h = HOME_APPS.get(group)
    if not h:
        raise HTTPException(404)
    body = {"id": h["start"], "name": h["name"], "short_name": h["name"], "start_url": h["start"], "scope": "/",
            "display": "standalone", "background_color": h["bg"], "theme_color": h["bg"],
            "icons": [{"src": f"/icons/{group}-192.png", "sizes": "192x192", "type": "image/png"},
                      {"src": f"/icons/{group}-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]}
    return Response(json.dumps(body, ensure_ascii=False), media_type="application/manifest+json")


def _static(sub, name):
    base = (config.DIST / sub).resolve()
    path = (base / name).resolve()
    if not path.is_relative_to(base) or not path.is_file():
        raise HTTPException(404)
    return path


@app.get("/assets/{name:path}")
def assets(name: str):
    return FileResponse(_static("assets", name), headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.get("/icons/{name}")
def icon_file(name: str):
    return FileResponse(_static("icons", name), headers={"Cache-Control": "public, max-age=86400"})


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str):
    if path.startswith("api/"):
        raise HTTPException(404)
    index = config.DIST / "index.html"
    if not index.is_file():
        return HTMLResponse("<p>画面が まだ できていません（frontend で npm run build）。</p>", status_code=503)
    key, title = _app_meta("/" + path)
    page = index.read_text(encoding="utf-8").replace("<!--kz-head-->", _head(key, title))
    return HTMLResponse(page, headers={"Cache-Control": "no-cache"})
