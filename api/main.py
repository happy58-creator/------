"""きょうざい の FastAPI（Streamlit 版の 置きかえ）。

起動：.venv-api/bin/uvicorn api.main:app --host 127.0.0.1 --port 8000
画面（frontend/dist）も ここから 出す。/api/ 以外の GET は index.html（アプリごとの アイコンを 入れて）を 返す。
"""
import json
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel

import kzctx
import sqlstore

from . import apps, config, db, devices, kaimono, kakeibo, kyouzai_pages, push, realtime, security
from .pages import HOME_APPS, _app_meta, _head


@asynccontextmanager
async def _lifespan(app):
    sqlstore.configure(config.db_config())
    db.init()
    push.start_daily(lambda: kakeibo.store.load("サブスク"))     # 毎朝 8時：明日が 支払日の サブスクを 通知
    yield


app = FastAPI(title="きょうざい", docs_url=None, redoc_url=None, openapi_url=None, lifespan=_lifespan)
app.include_router(kakeibo.router)      # 家計簿（教材とは 別の アプリ。ログインも 別）
app.include_router(kaimono.router)      # 買い物リスト（教材・家計簿とは 別の アプリ。ログインも 別）
app.include_router(kyouzai_pages.router)  # 教材の アプリ（kz_apps/〇〇.py）
app.include_router(realtime.router)      # 常時接続（realtime/server.js）の 札
kzctx.publisher = realtime.publish       # 教材の アプリ（オンライン対戦）が「変わった」を 知らせる 先
app.include_router(push.router)          # スマホへの 通知（Web プッシュ）
kzctx.notifier = push.on_event           # 教材の アプリ（オンライン対戦の 招待）の 通知


_PEOPLE = {}


def _family_people(family_id):
    """記録の 持ち主を 名前から 引く ための 家族の 人の 一覧（休止中の 人も ふくむ：前の 記録の 持ち主）。30秒 とっておく"""
    hit = _PEOPLE.get(family_id)
    if hit and time.time() - hit[0] < 30:
        return hit[1]
    out = [{"id": p["利用者ID"], "names": [n for n in (p["名前"], p.get("元の名前")) if n]}
           for p in db.Family(family_id).profiles(include_paused=True)]
    _PEOPLE[family_id] = (time.time(), out)
    return out


kzctx.people = _family_people
_OWNERS = {}


def _name_owners(name):
    """その 名前（元の名前も）の 人が ぜんぶの 家族で 何人 いるか（名前だけの 前の 記録を だれの ものと みるか）。60秒 とっておく"""
    key = kzctx.name_key(name)
    hit = _OWNERS.get("_all")
    if not hit or time.time() - hit[0] > 60:
        rows = db.select("利用者", "1 = 1", [])
        cnt = {}
        for p in rows:
            for k in {kzctx.name_key(n) for n in (p["名前"], p.get("元の名前")) if n}:
                cnt[k] = cnt.get(k, 0) + 1
        hit = _OWNERS["_all"] = (time.time(), cnt)
    return hit[1].get(key, 0)


kzctx.name_owners = _name_owners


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
    token = getattr(request.state, "kz_renew", None)
    if token and config.COOKIE_NAME not in resp.headers.get("set-cookie", ""):
        _set_cookie(resp, token, config.DEVICE_DAYS * 86400)
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    elif resp.headers.get("content-type", "").startswith("text/html"):
        resp.headers["x-kz-ver"] = BOOT          # 版：/sw.js が 変わったと 見たら、端末に 残した 部品（js・css）を 消す
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    return resp


RENEW_SECONDS = 3600
BOOT = str(int(time.time()))             # 起動した 時刻（git pull → setup_api.sh で 起動しなおす たびに 変わる）


def _ip(request):
    return security.client_ip(request)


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
    if now - int(dev["最後に使った日時"]) > RENEW_SECONDS:      # 使う たびに 期限を「今から 30日」に（1時間に 1回まで 書く）
        db.run(f"UPDATE {db.q('端末')} SET {db.q('最後に使った日時')} = {db.ph()}, {db.q('期限')} = {db.ph()} WHERE {db.q('端末ID')} = {db.ph()}",
               [now, now + config.DEVICE_DAYS * 86400, dev["端末ID"]])
        request.state.kz_renew = token                          # クッキーの 期限も 延ばす（_guard で 付ける）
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
    wait = security.login_gate.wait(f"id:{login_id}", ip)
    if wait:
        db.log("ログイン", "待ち中", ip=ip)
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってから やりなおしてね。")
    fam = db.family_by_login(login_id) if login_id else None
    if not fam or fam["状態"] != "使用中" or not security.check_secret(fam["パスワード"], body.password):
        security.login_gate.fail(f"id:{login_id}", ip)
        db.log("ログイン", "失敗", family_id=fam["家族ID"] if fam else "", ip=ip)
        raise HTTPException(401, "ログインID か パスワードが ちがうよ。")
    security.login_gate.ok(f"id:{login_id}", ip)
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
        try:                                                  # この 端末への 通知も 止める
            devices._drop_push(("kyouzai",), family=s.family.id, devices=[s.device["鍵"]])
        except Exception as e:
            print(f"[ログアウト] 通知の 宛先を 消せない：{type(e).__name__}: {e}", flush=True)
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
# 端末と パスワード（大人だけ。設定の 画面から）
# ---------------------------------------------------------------------------
def need_adult(s: Session = Depends(need_profile)):
    """端末の 一覧・取り消し・家族の パスワード：家族の 管理者（大人）だけ"""
    if s.profile["種類"] != "大人" or not (s.family.roles(s.profile["利用者ID"]) & {"家族の管理者", "システム管理者"}):
        raise HTTPException(403, "家族の 管理者だけが できます。おうちの人に たのんでね。")
    if not s.profile["PIN"]:
        raise HTTPException(403, "先に あなたの PIN を 決めてね（設定の 画面か はじめの 設定から）。")
    return s


@app.get("/api/devices")
def list_devices(s: Session = Depends(need_adult)):
    return {"devices": devices.family_devices(s.family.id, s.device["端末ID"])}


class RevokeIn(BaseModel):
    id: str


@app.post("/api/devices/revoke")
def revoke_device(body: RevokeIn, request: Request, s: Session = Depends(need_adult)):
    if not devices.revoke_family_device(s.family.id, body.id):
        raise HTTPException(404, "その 端末は 見つかりませんでした。")
    db.log("端末の取り消し", body.id, family_id=s.family.id, profile_id=s.profile["利用者ID"], device_id=s.device["端末ID"], ip=_ip(request))
    return {"ok": True, "self": body.id == s.device["端末ID"]}


@app.post("/api/devices/revoke-others")
def revoke_others(request: Request, s: Session = Depends(need_adult)):
    devices.revoke_family_all(s.family.id, keep_device=s.device["端末ID"])
    db.log("端末の取り消し", "この端末以外ぜんぶ", family_id=s.family.id, profile_id=s.profile["利用者ID"], device_id=s.device["端末ID"], ip=_ip(request))
    return {"ok": True}


class PasswordIn(BaseModel):
    old: str
    new: str


@app.post("/api/password")
def change_password(body: PasswordIn, request: Request, s: Session = Depends(need_adult)):
    """家族の パスワードを かえる。いま 使って いる 端末 以外は ぜんぶ ログアウト（通知の 宛先も 消す）"""
    ip = _ip(request)
    key = f"pw:{s.family.id}"
    wait = security.pin_throttle.wait(key)
    if wait:
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってね。")
    info = s.family.info()
    if not security.check_secret(info["パスワード"], body.old):
        security.pin_throttle.fail(key)
        raise HTTPException(403, "いまの パスワードが ちがいます。")
    security.pin_throttle.ok(key)
    if len(security.norm(body.new)) < 8:
        raise HTTPException(400, "新しい パスワードは 8文字以上に してください。")
    if security.norm(body.new) == security.norm(body.old):
        raise HTTPException(400, "いまと 同じ パスワードです。")
    db.run(f"UPDATE {db.q('家族')} SET {db.q('パスワード')} = {db.ph()} WHERE {db.q('家族ID')} = {db.ph()}",
           [security.hash_secret(body.new), s.family.id])
    devices.revoke_family_all(s.family.id, keep_device=s.device["端末ID"])
    db.log("パスワード変更", "ほかの端末はログアウト", family_id=s.family.id, profile_id=s.profile["利用者ID"], device_id=s.device["端末ID"], ip=ip)
    return {"ok": True}


# ---------------------------------------------------------------------------
# ホーム
# ---------------------------------------------------------------------------
@app.get("/api/home")
def home(s: Session = Depends(need_profile)):
    band, sections, items = apps.for_profile(s.profile)
    return {"band": band, "sections": sections, "apps": items, "progress": progress(s.profile["元の名前"] or s.profile["名前"], uid=s.profile["利用者ID"], family=s.family.id)}


# 「今日の がんばり」に 数える 記録（べんきょうの 表だけ。ゲームは 入れない）
STUDY_SHEETS = ("計算", "国語", "タイピング", "漢字", "プログラミング", "英語", "スピーキング", "ITパスポート", "基本情報", "学習")


def progress(name, today=None, uid="", family=""):
    """ホームの いちばん上：今日 べんきょうした 回数と、何日 続けて いるか（今日 まだ なら 昨日までの 分）"""
    from datetime import date, timedelta
    today = today or date.today()
    since = (today - timedelta(days=60)).isoformat()
    days, count = set(), 0
    if not sqlstore.enabled():
        return {"today": 0, "streak": 0}
    q = sqlstore._q
    for t in STUDY_SHEETS:
        try:
            if "利用者ID" in sqlstore.columns(t):         # 持ち主の 列が ある 表：利用者ID で（前の 行は 家族ID と 名前で）
                rows = sqlstore._run(f"SELECT {q('名前')}, {q('家族ID')}, {q('利用者ID')}, SUBSTR({q('日時')}, 1, 10), COUNT(*) FROM {q(t)} "
                                     f"WHERE {q('日時')} >= {sqlstore._ph()} GROUP BY {q('名前')}, {q('家族ID')}, {q('利用者ID')}, SUBSTR({q('日時')}, 1, 10)",
                                     [since], fetch=True)
            else:
                rows = [(w, "", "", d, n) for w, d, n in sqlstore._run(
                    f"SELECT {q('名前')}, SUBSTR({q('日時')}, 1, 10), COUNT(*) FROM {q(t)} "
                    f"WHERE {q('日時')} >= {sqlstore._ph()} GROUP BY {q('名前')}, SUBSTR({q('日時')}, 1, 10)", [since], fetch=True)]
        except Exception:
            continue                       # まだ 表が ない
        for who, fam, rid, d, n in rows:
            if not kzctx.owns({"名前": who, "家族ID": fam, "利用者ID": rid}, uid, family, name):
                continue
            days.add(str(d))
            if str(d) == today.isoformat():
                count += int(n)
    streak, d = 0, today if today.isoformat() in days else today - timedelta(days=1)
    while d.isoformat() in days:
        streak += 1
        d -= timedelta(days=1)
    return {"today": count, "streak": streak}


@app.get("/api/health")
def health():
    db.run("SELECT 1", fetch=True)
    return {"ok": True, "time": int(time.time())}


# ---------------------------------------------------------------------------
# 画面（Vite で 作った もの）と、アプリごとの ホーム画面アイコン
# ---------------------------------------------------------------------------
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


@app.get("/static/{name:path}")
def static_file(name: str):
    path = (config.ROOT / "api" / "static" / name).resolve()
    if not path.is_relative_to((config.ROOT / "api" / "static").resolve()) or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "no-cache"})


@app.get("/sw.js", include_in_schema=False)
def service_worker():
    """オフラインの しくみ（api/static/sw.js）。ページ ぜんぶが 対象なので いちばん 上の 場所から 出す"""
    return FileResponse(config.ROOT / "api" / "static" / "sw.js", media_type="text/javascript",
                        headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})


@app.get("/icons/{name}")
def icon_file(name: str):
    return FileResponse(_static("icons", name), headers={"Cache-Control": "public, max-age=86400"})


@app.get("/privacy", include_in_schema=False)
def privacy_page():
    """プライバシーポリシー（ログイン不要。Google の 同意画面から リンクする）"""
    return FileResponse(config.ROOT / "api" / "static" / "legal" / "privacy.html", media_type="text/html; charset=utf-8")


@app.get("/terms", include_in_schema=False)
def terms_page():
    return FileResponse(config.ROOT / "api" / "static" / "legal" / "terms.html", media_type="text/html; charset=utf-8")


# 招待・新規登録・家族メンバー（api/accounts.py）。下の「どの パスでも 画面」より 先に 入れる
from . import accounts, google_auth  # noqa: E402
app.include_router(accounts.router)
app.include_router(google_auth.router)


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str, request: Request):
    if path.startswith("api/"):
        raise HTTPException(404)
    index = config.DIST / "index.html"
    if not index.is_file():
        return HTMLResponse("<p>画面が まだ できていません（frontend で npm run build）。</p>", status_code=503)
    parts = path.split("/")
    if len(parts) >= 2 and parts[0] == "a":
        page = kyouzai_pages.page(parts[1], request)
        if page is not None:
            return page
    key, title = _app_meta("/" + path)
    page = index.read_text(encoding="utf-8").replace("<!--kz-head-->", _head(key, title))
    return HTMLResponse(page, headers={"Cache-Control": "no-cache"})
