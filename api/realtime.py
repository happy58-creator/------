"""常時接続（realtime/server.js）との つなぎ。

  ・ticket(...)：画面が 常時接続に 入る ための 札（ログイン中の 人に だけ 出す。聞いて よい 話題が 入る）
  ・publish(topic)：「変わった」を Node へ 送る（待たない。Node が 止まって いても 何も しない＝画面は いつもの 見に くる 形で 動く）
  ・GET /api/rt/ticket?app=kyouzai|kakeibo|kaimono：画面が 札を もらう 所

札の 形は realtime/server.js の verifyTicket と 同じ：<base64url(JSON)>.<base64url(HMAC-SHA256)>
ひみつの 鍵は リポジトリの いちばん上の .rt_secret（git に 入れない。なければ 作る）。
"""
import base64
import hashlib
import hmac
import json
import os
import queue
import secrets
import threading
import time
import urllib.request

from fastapi import APIRouter, HTTPException, Request

from . import config

router = APIRouter()
SECRET_FILE = config.ROOT / ".rt_secret"
RT_URL = os.environ.get("KZ_RT_URL", "http://127.0.0.1:8001")
TICKET_SEC = 12 * 3600
_secret = None
_lock = threading.Lock()


def secret():
    global _secret
    if _secret is None:
        with _lock:
            if _secret is None:
                path = os.environ.get("KZ_RT_SECRET_FILE") or SECRET_FILE
                try:
                    s = open(path, encoding="utf-8").read().strip()
                except OSError:
                    s = ""
                if len(s) < 32:
                    s = secrets.token_hex(32)
                    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                    with os.fdopen(fd, "w") as f:
                        f.write(s + "\n")
                _secret = s
    return _secret


def _b64(b):
    return base64.urlsafe_b64encode(b).decode("ascii").rstrip("=")


def ticket(user, topics, ttl=TICKET_SEC, now=None, name=""):
    body = _b64(json.dumps({"u": str(user)[:60], "n": str(name)[:40], "top": list(topics), "exp": int((now or time.time()) + ttl)},
                           ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    sig = _b64(hmac.new(secret().encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


# ---------------------------------------------------------------- 知らせる（1つの 係が 順に 送る。画面の 返事は 待たせない）
_q = queue.Queue(maxsize=500)
_worker = None


def _send_loop():
    while True:
        topics, by = _q.get()
        try:
            req = urllib.request.Request(RT_URL + "/publish", data=json.dumps({"topics": topics, "by": by}).encode(),
                                         headers={"content-type": "application/json", "x-rt-key": secret()}, method="POST")
            urllib.request.urlopen(req, timeout=1.5).read()
        except Exception:
            pass                                 # Node が 止まって いても よい（画面は 見に くる 形で 動く）


def publish(*topics, by=""):
    global _worker
    topics = [t for t in topics if t]
    if not topics or os.environ.get("KZ_RT_OFF"):
        return
    if _worker is None:
        with _lock:
            if _worker is None:
                _worker = threading.Thread(target=_send_loop, name="kz-rt", daemon=True)
                _worker.start()
    try:
        _q.put_nowait((topics, str(by or "")[:40]))
    except queue.Full:
        pass


# ---------------------------------------------------------------- 札
@router.get("/api/rt/ticket")
def get_ticket(app: str, request: Request):
    """画面が 常時接続に 入る 札。教材は ログインして 人を えらんで いれば オンライン対戦の 話題、
    家計簿・買い物リストは その ログインが あれば kb の 話題"""
    if app == "kyouzai":
        from .main import need_login, need_profile
        s = need_profile(need_login(request))
        user, topics = s.profile["利用者ID"], ["online"]
        name = s.profile["元の名前"] or s.profile["名前"]          # オンライン対戦の 名前（部屋に だれが いるか に 使う）
    elif app in ("kakeibo", "kaimono"):
        from . import kaimono, kakeibo
        (kakeibo if app == "kakeibo" else kaimono).AUTH.need(request)
        user, topics, name = app, ["kb"], ""
    else:
        raise HTTPException(404)
    return {"ticket": ticket(user, topics, name=name), "path": "/rt/"}
