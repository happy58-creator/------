"""Google で ログイン（教材だけ。設定の 画面から あとで 連携する。ID・パスワードの ログインは そのまま のこす）。

うごかす には secrets.toml（または 環境変数）に 次を 入れる（コードには 書かない）：
  GOOGLE_CLIENT_ID     = "….apps.googleusercontent.com"
  GOOGLE_CLIENT_SECRET = "…"
  KZ_PUBLIC_URL        = "https://（教材の ドメイン）"      ← リダイレクトURI は KZ_PUBLIC_URL + /api/auth/google/callback
入って いなければ、この 機能は 出ない（ボタンも 出さない）。

流れ：/api/auth/google/start → Google → /api/auth/google/callback
  - state（クッキーと 照らす）・nonce（IDトークンの 中と 照らす）・PKCE（S256）を 使う
  - IDトークンは Google の 公開鍵（JWKS）で 署名を たしかめ、iss・aud・exp・nonce を 見る（Authlib）
  - キーは Google の sub（変わらない 番号）。メールは 見せる ため だけ
  - 同じ Google アカウントは 1つの 家族に しか つなげない（表の UNIQUE）
  - ログインできたら ふつうの ログインと 同じ 端末を 発行して kz_device クッキーに 合流
  - 同じ ブラウザの 中で 行き来する（外の ブラウザに 出ない）ので、ホーム画面の アプリでも クッキーが のこる
"""
import base64
import hashlib
import secrets
import threading
import time
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

from . import config, db, security
from .accounts import need_family_admin
from .main import Session, _ip, _set_cookie

router = APIRouter()

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
COOKIE = "kz_oauth"
FLOW_SECONDS = 600                     # Google の 画面で 10分 いじょう かかったら やりなおし

_flows = {}                            # state → {nonce, verifier, mode, family, profile, until}
_lock = threading.Lock()
_jwks = {"at": 0.0, "keys": None}


def settings():
    cid, sec, url = config.secret("GOOGLE_CLIENT_ID"), config.secret("GOOGLE_CLIENT_SECRET"), config.secret("KZ_PUBLIC_URL")
    if not (cid and sec and url):
        return None
    return {"id": cid, "secret": sec, "redirect": str(url).rstrip("/") + "/api/auth/google/callback"}


def _need():
    st = settings()
    if not st:
        raise HTTPException(404, "Google ログインは まだ 使えません。")
    return st


# ---- Google と やりとり（テストでは 差しかえる） ----
def exchange_code(st, code, verifier):
    import httpx
    r = httpx.post(TOKEN_URL, data={"code": code, "client_id": st["id"], "client_secret": st["secret"], "redirect_uri": st["redirect"],
                                    "grant_type": "authorization_code", "code_verifier": verifier}, timeout=15)
    if r.status_code != 200:                          # Google の 理由（error・error_description）も 記録に 出す（秘密は ふくまれない）
        try:
            j = r.json()
            why = f"{j.get('error', '')} {j.get('error_description', '')}".strip()
        except ValueError:
            why = r.text[:200]
        raise ValueError(f"token {r.status_code} {why}")
    return r.json()


def fetch_jwks(force=False):
    if not force and _jwks["keys"] and time.time() - _jwks["at"] < 3600:
        return _jwks["keys"]
    import httpx
    r = httpx.get(JWKS_URL, timeout=15)
    r.raise_for_status()
    _jwks.update(at=time.time(), keys=r.json())
    return _jwks["keys"]


def verify_id_token(st, id_token, nonce):
    """署名（Google の 公開鍵）と 中身（iss・aud・exp・nonce）を たしかめて claims を 返す"""
    from authlib.jose import JsonWebKey, JsonWebToken
    from authlib.jose.errors import JoseError
    jwt = JsonWebToken(["RS256"])
    opts = {"iss": {"essential": True, "values": list(ISSUERS)}, "aud": {"essential": True, "value": st["id"]},
            "exp": {"essential": True}, "sub": {"essential": True}, "nonce": {"essential": True, "value": nonce}}
    last = None
    for force in (False, True):                       # だめなら 鍵を 取りなおして もう1回（Google は 鍵を ときどき 入れかえる）
        try:
            claims = jwt.decode(id_token, JsonWebKey.import_key_set(fetch_jwks(force)), claims_options=opts)
            claims.validate(leeway=60)
            return dict(claims)
        except (JoseError, ValueError) as e:
            last = e
    raise ValueError(f"id_token: {last}")


def _b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _cleanup(now):
    for k in [k for k, v in _flows.items() if v["until"] < now]:
        _flows.pop(k, None)


def _start(request, mode, family="", profile=""):
    st = _need()
    state, nonce, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    now = time.time()
    with _lock:
        _cleanup(now)
        if len(_flows) > 500:
            raise HTTPException(429, "混みあって います。少し あとで ためしてね。")
        _flows[state] = {"nonce": nonce, "verifier": verifier, "mode": mode, "family": family, "profile": profile, "until": now + FLOW_SECONDS}
    q = {"client_id": st["id"], "redirect_uri": st["redirect"], "response_type": "code", "scope": "openid email profile",
         "state": state, "nonce": nonce, "code_challenge": _b64(hashlib.sha256(verifier.encode()).digest()),
         "code_challenge_method": "S256", "prompt": "select_account"}
    resp = RedirectResponse(AUTH_URL + "?" + urlencode(q), status_code=302)
    resp.set_cookie(COOKIE, state, max_age=FLOW_SECONDS, httponly=True, secure=config.COOKIE_SECURE, samesite="lax", path="/api/auth/google")
    return resp


@router.get("/api/auth/google/enabled")
def enabled():
    return {"enabled": bool(settings())}


@router.get("/api/auth/google/start")
def start_login(request: Request):
    """ログイン画面の「Google で ログイン」"""
    return _start(request, "login")


@router.get("/api/auth/google/link")
def start_link(request: Request, s: Session = Depends(need_family_admin)):
    """設定の 画面の「Google を つなぐ」（家族の 管理者だけ）"""
    return _start(request, "link", s.family.id, s.profile["利用者ID"])


def _back(path, msg=""):
    resp = RedirectResponse(path + (("&" if "?" in path else "?") + urlencode({"g": msg}) if msg else ""), status_code=302)
    resp.delete_cookie(COOKIE, path="/api/auth/google")
    return resp


@router.get("/api/auth/google/callback")
def callback(request: Request, state: str = "", code: str = "", error: str = ""):
    st = _need()
    with _lock:
        flow = _flows.pop(state, None) if state else None
    ok_cookie = bool(state) and secrets.compare_digest(request.cookies.get(COOKIE, ""), state)
    where = "/?tab=settings" if flow and flow["mode"] == "link" else "/login"
    if error:
        return _back(where, "やめました")
    if not flow or not ok_cookie or flow["until"] < time.time() or not code:
        return _back(where, "時間が たったか、べつの 画面から 来ました。もう一度 ためしてね")
    try:
        claims = verify_id_token(st, exchange_code(st, code, flow["verifier"]).get("id_token", ""), flow["nonce"])
    except Exception as e:
        print(f"[Google] 確認 できない：{type(e).__name__}: {e}", flush=True)
        return _back(where, "Google の 確認が できませんでした")
    sub, email = str(claims["sub"]), str(claims.get("email") or "")[:255]
    ip = _ip(request)
    rows = db.select("外部ログイン", f"{db.q('プロバイダ')} = 'google' AND {db.q('sub')} = {db.ph()}", [sub])
    if flow["mode"] == "link":
        fam = db.Family(flow["family"])
        who = fam.profile(flow["profile"])                    # 今も この 家族の 管理者（PIN つきの 大人）か たしかめなおす
        if not who or who["状態"] != "使用中" or who["種類"] != "大人" or not who["PIN"] \
                or not (fam.roles(flow["profile"]) & {"家族の管理者", "システム管理者"}):
            db.log("Google連携", "管理者では ない", family_id=fam.id, profile_id=flow["profile"], ip=ip)
            return _back(where, "家族の 管理者だけが Google を つなげます")
        if rows:
            return _back(where, "この Google アカウントは もう つながって います" if rows[0]["家族ID"] == fam.id
                         else "この Google アカウントは ほかの 家族に つながって います")
        try:
            db.insert("外部ログイン", {"プロバイダ": "google", "sub": sub, "家族ID": fam.id, "メール": email, "つないだ人": flow["profile"], "作成日時": db.now()})
        except Exception:
            return _back(where, "この Google アカウントは ほかの 家族に つながって います")
        db.log("Google連携", email[:60], family_id=fam.id, profile_id=flow["profile"], ip=ip)
        return _back(where, "Google を つなぎました")
    # ログイン
    if not rows:
        db.log("Googleログイン", "つながって いない", ip=ip)
        return _back(where, "この Google アカウントは どの 家族にも つながって いません。ID と パスワードで ログインしてね")
    fam = db.Family(rows[0]["家族ID"])
    info = fam.info()
    if not info or info["状態"] != "使用中":
        return _back(where, "この 家族は いま 使えません")
    token, key = security.new_device_token()
    now = db.now()
    dev_id = db.new_id("d_")
    db.insert("端末", {"端末ID": dev_id, "家族ID": fam.id, "鍵": key, "端末名": security.norm(request.headers.get("user-agent", ""))[:200],
                     "最後に使った日時": now, "期限": now + config.DEVICE_DAYS * 86400, "作成日時": now})
    db.log("Googleログイン", "成功", family_id=fam.id, device_id=dev_id, ip=ip)
    resp = _back("/who")
    _set_cookie(resp, token, config.DEVICE_DAYS * 86400)
    return resp


@router.get("/api/auth/google/status")
def status(s: Session = Depends(need_family_admin)):
    rows = db.select("外部ログイン", f"{db.q('家族ID')} = {db.ph()} AND {db.q('プロバイダ')} = 'google'", [s.family.id])
    return {"enabled": bool(settings()), "linked": [{"id": hashlib.sha256(r["sub"].encode()).hexdigest()[:12], "email": r["メール"], "since": int(r["作成日時"])} for r in rows]}


class UnlinkIn(BaseModel):
    id: str
    password: str = ""
    pin: str = ""


@router.post("/api/auth/google/unlink")
def unlink(body: UnlinkIn, request: Request, s: Session = Depends(need_family_admin)):
    """連携を 外す（家族の パスワード か 自分の PIN で たしかめる）"""
    key = f"pw:{s.family.id}"
    wait = security.pin_throttle.wait(key)
    if wait:
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってね。")
    ok = (body.password and security.check_secret(s.family.info()["パスワード"], body.password)) or \
         (body.pin and s.profile["PIN"] and security.check_secret(s.profile["PIN"], body.pin))
    if not ok:
        security.pin_throttle.fail(key)
        raise HTTPException(403, "パスワード か PIN が ちがいます。")
    security.pin_throttle.ok(key)
    rows = [r for r in db.select("外部ログイン", f"{db.q('家族ID')} = {db.ph()} AND {db.q('プロバイダ')} = 'google'", [s.family.id])
            if hashlib.sha256(r["sub"].encode()).hexdigest()[:12] == body.id]
    if not rows:
        raise HTTPException(404, "その 連携は ありません。")
    db.run(f"DELETE FROM {db.q('外部ログイン')} WHERE {db.q('家族ID')} = {db.ph()} AND {db.q('sub')} = {db.ph()}", [s.family.id, rows[0]["sub"]])
    db.log("Google連携を外す", rows[0]["メール"][:60], family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True}
