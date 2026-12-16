"""家計簿・買い物リストの ログイン（教材とは 別。アプリごとに 別の パスワード）と、ページの 出し方。

- パスワード：「アプリのパスワード」の 表（ハッシュ）。manage で 決める。
  まだ 決めて いない ときは、前の Streamlit 版と 同じ secrets の KAKEIBO_PASSWORD（前は 2つ 共通だった）
- ログインの しるし：アプリごとの HttpOnly クッキー（kz_kakeibo・kz_kaimono）。データベースには その SHA-256 だけ
- 画面：もとは Streamlit の 部品。/static/bridge.js を 先に 読ませて、Streamlit の かわりに サーバーと 話させる
"""
import hmac
import os
import re
from collections import deque
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse

from . import config, db, security
from .pages import HOME_APPS, _head

DAYS = int(os.environ.get("KZ_APP_DAYS", 30))      # ログインを 保つ 日数


class AppAuth:
    def __init__(self, app, color):
        self.app = app                      # kakeibo / kaimono
        self.name = HOME_APPS[app]["name"]
        self.cookie = "kz_" + app
        self.color = color
        self.throttle = security.Throttle()
        self.sessions = {}                  # 端末ごと：{"done": 保存し終えた 操作の ID, "ocr", "ai"}

    # ---- パスワード ----
    def _stored_hash(self):
        r = db.select("アプリのパスワード", f"{db.q('アプリ')} = {db.ph()}", [self.app])
        return r[0]["パスワード"] if r else ""

    def check_password(self, text):
        h = self._stored_hash()
        if h:
            return security.check_secret(h, text)
        old = config.secret("KAKEIBO_PASSWORD")
        return bool(old) and hmac.compare_digest(security.norm(text).encode(), security.norm(old).encode())

    def set_password(self, text):
        db.run(f"DELETE FROM {db.q('アプリのパスワード')} WHERE {db.q('アプリ')} = {db.ph()}", [self.app])
        db.insert("アプリのパスワード", {"アプリ": self.app, "パスワード": security.hash_secret(text), "更新日時": db.now()})

    # ---- ログインの しるし ----
    def session(self, request: Request):
        token = request.cookies.get(self.cookie)
        if not token:
            return None
        key = security.token_key(token)
        r = db.select("アプリの端末", f"{db.q('鍵')} = {db.ph()} AND {db.q('アプリ')} = {db.ph()}", [key, self.app])
        if not r or int(r[0]["取り消し"]) or int(r[0]["期限"]) < db.now():
            return None
        if db.now() - int(r[0]["最後に使った日時"]) > 60:
            db.run(f"UPDATE {db.q('アプリの端末')} SET {db.q('最後に使った日時')} = {db.ph()} WHERE {db.q('鍵')} = {db.ph()}", [db.now(), key])
        return key

    def need(self, request: Request):
        key = self.session(request)
        if not key:
            raise HTTPException(401, "login")
        return key

    def state(self, key):
        return self.sessions.setdefault(key, {"done": deque(maxlen=400), "ocr": None, "ai": None})

    def login(self, password, request: Request):
        wait = self.throttle.wait(self.app)
        if wait:
            raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってから やりなおしてください")
        ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if not self.check_password(password):
            self.throttle.fail(self.app)
            db.log(f"{self.name}ログイン", "失敗", ip=ip)
            raise HTTPException(401, "パスワードが ちがいます")
        self.throttle.ok(self.app)
        token, key = security.new_device_token()
        now = db.now()
        db.insert("アプリの端末", {"鍵": key, "アプリ": self.app, "端末名": security.norm(request.headers.get("user-agent", ""))[:200],
                               "最後に使った日時": now, "期限": now + DAYS * 86400, "作成日時": now})
        db.log(f"{self.name}ログイン", "成功", ip=ip)
        resp = JSONResponse({"ok": True})
        resp.set_cookie(self.cookie, token, max_age=DAYS * 86400, httponly=True, secure=config.COOKIE_SECURE, samesite="lax", path="/")
        return resp

    def logout(self, key):
        db.run(f"UPDATE {db.q('アプリの端末')} SET {db.q('取り消し')} = 1 WHERE {db.q('鍵')} = {db.ph()}", [key])
        self.sessions.pop(key, None)
        resp = JSONResponse({"logged_out": True})
        resp.delete_cookie(self.cookie, path="/")
        return resp

    # ---- ページ ----
    def page(self, request: Request, ui_dir: Path):
        head = _head(self.app, self.name)
        if not self.session(request):
            html = (_LOGIN_HTML.replace("__HEAD__", head).replace("__APP__", self.app).replace("__NAME__", self.name)
                    .replace("__BG__", HOME_APPS[self.app]["bg"]).replace("__COLOR__", self.color))
            return HTMLResponse(html, headers={"Cache-Control": "no-store"})
        html = (ui_dir / "index.html").read_text(encoding="utf-8")
        html = re.sub(r"<title>.*?</title>", "", html, count=1)
        inject = f'<base href="/{self.app}/ui/">\n{head}\n<script src="/static/bridge.js" data-app="{self.app}"></script>'
        html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + inject, 1)
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})


_LOGIN_HTML = """<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
__HEAD__
<style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:__BG__;color:#4a3a36;
font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif}
main{max-width:360px;margin:0 auto;padding:14vh 20px 40px;text-align:center}
img{width:96px;height:96px;border-radius:22px;box-shadow:0 8px 18px rgba(139,90,82,.18)}
h1{font-size:22px;margin:14px 0 22px;color:#8b5a52}
form{background:#fff;border-radius:18px;padding:18px;box-shadow:0 4px 14px rgba(90,70,60,.1);text-align:left}
label{font-weight:700;font-size:14px}input{width:100%;font:inherit;font-size:17px;padding:12px;margin:6px 0 14px;border:1px solid #e5d8d2;border-radius:12px}
button{width:100%;font:inherit;font-weight:800;font-size:16px;padding:13px;border:0;border-radius:12px;background:__COLOR__;color:#fff}
button:disabled{opacity:.6}.err{color:#c0392b;font-weight:700;font-size:14px;min-height:1.2em;margin:0 0 8px}
</style></head><body><main>
<img src="/icons/__APP__-180.png" alt=""><h1>__NAME__</h1>
<form id="f"><p class="err" id="err" role="alert"></p>
<label for="pw">パスワード</label><input id="pw" type="password" autocomplete="current-password" required autofocus>
<button id="go">ひらく</button></form></main>
<script>
document.getElementById("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const go = document.getElementById("go"), err = document.getElementById("err");
  go.disabled = true; err.textContent = "";
  try {
    const r = await fetch("/api/__APP__/login", { method: "POST", credentials: "same-origin",
      headers: { "x-kyouzai": "1", "content-type": "application/json" },
      body: JSON.stringify({ password: document.getElementById("pw").value }) });
    if (r.ok) { location.replace("/__APP__"); return; }
    const d = await r.json().catch(() => ({}));
    err.textContent = typeof d.detail === "string" ? d.detail : "ひらけませんでした";
  } catch (x) { err.textContent = "つながりませんでした"; }
  go.disabled = false;
});
</script></body></html>"""
