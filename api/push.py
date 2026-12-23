"""スマホへの 通知（Web プッシュ）。ホーム画面に 置いた アプリ（iPhone は iOS 16.4 以上）に 届く。

  ・鍵（VAPID）：リポジトリの いちばん上の .push_vapid.pem（git に 入れない。なければ 作る）
  ・宛先：表「通知の宛先」（スマホ 1台・アプリ 1つ ごとに 1行）。どの 知らせを 受けるかは「種類」（JSON の 一覧）
  ・送る：中身は 暗号に して（RFC 8291 aes128gcm）、スマホの 会社の 通知サーバー（Apple・Google など）へ POST
    送る 係（1本の スレッド）が 順に 送る ので、画面の 返事は 待たせない。もう 使えない 宛先（404・410）は 消す

知らせの 種類（アプリ：種類）
  kaimono：add（だれかが 買い物リストに 足した。足した スマホには 出さない。20秒 まとめて 1回）
  kakeibo：sub（サブスクの 支払日の 前の日 朝8時）・budget（予算を こえた とき）・server（サーバーが 止まった・もどった）
  kyouzai：invite（みらいすごろく などに 招待された）

API
  GET  /api/push/key                 … 公開鍵（画面が 宛先を 作る ときに 使う）
  POST /api/push/subscribe           … {app, sub, name, topics} 宛先を 登録・更新
  POST /api/push/unsubscribe         … {app, endpoint}
  POST /api/push/status              … {app, endpoint} → {on, name, topics}
  POST /api/push/test                … {app, endpoint} 自分に ためしの 通知
"""
import base64
import hashlib
import json
import os
import queue
import struct
import threading
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from urllib.parse import urlparse

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import APIRouter, HTTPException, Request

import kzctx  # noqa: E402  （名前の くらべ方：すき間・全角半角の ちがいは 同じ 人）

from . import config, db

router = APIRouter()
KEY_FILE = config.ROOT / ".push_vapid.pem"
ADMIN_FILE = config.ROOT / ".push_admin.json"        # サーバーが 止まった ときの 宛先の 写し（データベースが 止まって いても 送れる ように）
STATE_FILE = config.ROOT / ".push_state.json"        # サブスクの 知らせを 送った 日・予算の 知らせを 送った 月
TABLE = "通知の宛先"
COLS = [
    ("鍵", "VARCHAR(64) NOT NULL PRIMARY KEY"),          # 宛先 URL の SHA-256
    ("アプリ", "VARCHAR(16) NOT NULL"),
    ("宛先", "TEXT"),                                   # 通知サーバーの URL
    ("p256dh", "VARCHAR(200) NOT NULL"),
    ("auth", "VARCHAR(64) NOT NULL"),
    ("家族ID", "VARCHAR(32) NOT NULL DEFAULT ''"),      # 教材：その 人の 家族
    ("名前", "VARCHAR(100) NOT NULL DEFAULT ''"),        # 教材：その 人の 名前。家計簿・買い物：スマホの 名前（例：父）
    ("端末鍵", "VARCHAR(64) NOT NULL DEFAULT ''"),       # 家計簿・買い物：ログインの しるし（自分が 足した ものは 自分に 出さない）
    ("種類", "TEXT"),                                   # JSON：受ける 知らせ
    ("送り元", "VARCHAR(200) NOT NULL DEFAULT ''"),      # サイトの アドレス（通知サーバーに 名のる）
    ("更新日時", "BIGINT NOT NULL DEFAULT 0"),
]
TOPICS = {"kaimono": ["add"], "kakeibo": ["sub", "budget", "server"], "kyouzai": ["invite"]}
ICON = {"kaimono": "/icons/kaimono-192.png", "kakeibo": "/icons/kakeibo-192.png", "kyouzai": "/icons/kyouzai-192.png"}
TTL = 24 * 3600

_key = None
_lock = threading.Lock()


# ---------------------------------------------------------------- 鍵
def _b64(b):
    return base64.urlsafe_b64encode(b).decode("ascii").rstrip("=")


def _unb64(s):
    s = str(s)
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def key():
    """VAPID の 鍵（P-256）。ファイルが なければ 作る"""
    global _key
    if _key is None:
        with _lock:
            if _key is None:
                path = os.environ.get("KZ_PUSH_KEY_FILE") or KEY_FILE
                try:
                    _key = serialization.load_pem_private_key(open(path, "rb").read(), None)
                except (OSError, ValueError):
                    _key = ec.generate_private_key(ec.SECP256R1())
                    pem = _key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
                    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                    with os.fdopen(fd, "wb") as f:
                        f.write(pem)
    return _key


def _raw(pub):
    return pub.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def public_key():
    return _b64(_raw(key().public_key()))


def vapid_header(endpoint, sub, now=None):
    """通知サーバーに 名のる しるし（ES256 の JWT）"""
    u = urlparse(endpoint)
    head = _b64(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    claims = _b64(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int((now or time.time()) + 12 * 3600), "sub": sub},
                             separators=(",", ":")).encode())
    r, s = decode_dss_signature(key().sign(f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256())))
    jwt = f"{head}.{claims}.{_b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"
    return f"vapid t={jwt}, k={public_key()}"


# ---------------------------------------------------------------- 暗号（RFC 8291・8188 aes128gcm）
def _hkdf(salt, ikm, info, n):
    return HKDF(algorithm=hashes.SHA256(), length=n, salt=salt, info=info).derive(ikm)


def encrypt(data, p256dh, auth, salt=None, server_key=None):
    """スマホだけが 読める 形に する（data：bytes）"""
    ua_pub = _unb64(p256dh)
    secret = _unb64(auth)
    sk = server_key or ec.generate_private_key(ec.SECP256R1())
    as_pub = _raw(sk.public_key())
    shared = sk.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_pub))
    ikm = _hkdf(secret, shared, b"WebPush: info\x00" + ua_pub + as_pub, 32)
    salt = salt or os.urandom(16)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    body = AESGCM(cek).encrypt(nonce, data + b"\x02", None)
    return salt + struct.pack(">IB", 4096, len(as_pub)) + as_pub + body


# ---------------------------------------------------------------- 宛先の 表（db.init() が 作る）
db._TABLES.setdefault(TABLE, COLS)
_ready = False


def _init():
    global _ready
    if not _ready:
        db.init()
        _ready = True


def _rows(where="", args=()):
    _init()
    names = [n for n, _ in COLS]
    sql = f"SELECT {', '.join(db.q(n) for n in names)} FROM {db.q(TABLE)}" + (f" WHERE {where}" if where else "")
    out = []
    for r in db.run(sql, list(args), fetch=True):
        d = dict(zip(names, r))
        try:
            d["種類"] = json.loads(d["種類"] or "[]")
        except ValueError:
            d["種類"] = []
        out.append(d)
    return out


def _hash(app, endpoint):
    """同じ スマホ（宛先）でも アプリごとに 1行（パソコンの ブラウザでは 宛先が 1つに なる ため）"""
    return hashlib.sha256(f"{app}|{endpoint}".encode()).hexdigest()


def save_sub(app, sub, name="", topics=None, family="", device="", origin=""):
    ep = str((sub or {}).get("endpoint") or "")
    keys = (sub or {}).get("keys") or {}
    u = urlparse(ep)
    if u.scheme != "https" or not u.netloc or len(ep) > 2000 or not keys.get("p256dh") or not keys.get("auth"):
        raise HTTPException(400, "通知の 宛先が 正しく ありません")
    if len(_unb64(keys["p256dh"])) != 65 or len(_unb64(keys["auth"])) != 16:
        raise HTTPException(400, "通知の 宛先が 正しく ありません")
    topics = [t for t in (topics if isinstance(topics, list) else TOPICS[app]) if t in TOPICS[app]]
    _init()
    k = _hash(app, ep)
    db.run(f"DELETE FROM {db.q(TABLE)} WHERE {db.q('鍵')} = {db.ph()}", [k])
    db.insert(TABLE, {"鍵": k, "アプリ": app, "宛先": ep, "p256dh": keys["p256dh"], "auth": keys["auth"], "家族ID": family,
                      "名前": str(name or "")[:40], "端末鍵": device, "種類": json.dumps(topics), "送り元": origin[:200],
                      "更新日時": db.now()})
    _write_admin()
    return topics


def drop_sub(endpoint, app=None):
    """宛先を 消す（app なし：その 宛先の アプリ ぜんぶ）"""
    _init()
    if app:
        db.run(f"DELETE FROM {db.q(TABLE)} WHERE {db.q('鍵')} = {db.ph()}", [_hash(app, endpoint)])
    else:
        for r in _rows():
            if r["宛先"] == endpoint:
                db.run(f"DELETE FROM {db.q(TABLE)} WHERE {db.q('鍵')} = {db.ph()}", [r["鍵"]])
    _write_admin()


def _write_admin():
    """「サーバーが 止まった」を 受ける 宛先を ファイルにも 写す（scripts/watchdog.py が 使う）"""
    try:
        subs = [r for r in _rows() if "server" in r["種類"]]
        data = json.dumps([{k: r[k] for k in ("宛先", "p256dh", "auth", "送り元")} for r in subs], ensure_ascii=False)
        fd = os.open(os.environ.get("KZ_PUSH_ADMIN_FILE") or ADMIN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(data)
    except Exception as e:                               # 写せなくても 通知の 登録は できて いる
        print(f"[通知] 宛先の 写しを 書けませんでした：{type(e).__name__}", flush=True)


# ---------------------------------------------------------------- 送る
def send_one(sub, msg, timeout=10):
    """1つの 宛先に 送る。戻り値：HTTP の 番号（0＝つながらない）"""
    data = json.dumps(msg, ensure_ascii=False).encode()
    body = encrypt(data, sub["p256dh"], sub["auth"])
    origin = sub.get("送り元") or "https://kyouzai.invalid"
    req = urllib.request.Request(sub["宛先"], data=body, method="POST", headers={
        "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": str(TTL),
        "Urgency": "normal", "Authorization": vapid_header(sub["宛先"], origin.rstrip("/") + "/")})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


_q = queue.Queue(maxsize=1000)
_worker = None
sent_log = []                      # テスト用（送った 知らせ。さいごの 50）


def _loop():
    while True:
        sub, msg = _q.get()
        try:
            _send(sub, msg)
        except Exception as e:                       # 1つの 知らせで こけても、送る 係は 止めない
            print(f"[通知] 送る 係で エラー：{type(e).__name__}: {e}", flush=True)


def _send(sub, msg):
    if True:
        code = send_one(sub, msg)
        sent_log.append((sub.get("名前"), msg, code))
        del sent_log[:-50]
        if code in (404, 410):                       # スマホで 通知を 切った・アプリを 消した
            try:
                drop_sub(sub["宛先"])
            except Exception:
                pass
        elif code >= 400 or code == 0:
            print(f"[通知] 送れませんでした（{code}）：{urlparse(sub['宛先']).netloc}", flush=True)


def queue_send(subs, title, body, url="/", tag=""):
    global _worker
    if _worker is None or not _worker.is_alive():            # 止まって いたら 作りなおす
        with _lock:
            if _worker is None or not _worker.is_alive():
                _worker = threading.Thread(target=_loop, daemon=True, name="push")
                _worker.start()
    for s in subs:
        app = s.get("アプリ") or "kyouzai"
        try:
            _q.put_nowait((s, {"title": title, "body": body, "url": url, "tag": tag or app, "icon": ICON.get(app, ICON["kyouzai"])}))
        except queue.Full:
            pass


def subs_for(apps, topic, family=None, names=None, not_device=""):
    out = []
    for r in _rows():
        if r["アプリ"] not in apps or topic not in r["種類"]:
            continue
        if family is not None and r["家族ID"] != family:
            continue
        if names is not None and not any(kzctx.same_name(r["名前"], n) for n in names):
            continue
        if not_device and r["端末鍵"] == not_device:
            continue
        out.append(r)
    return out


def _state():
    try:
        return json.loads(open(os.environ.get("KZ_PUSH_STATE_FILE") or STATE_FILE, encoding="utf-8").read())
    except (OSError, ValueError):
        return {}


def _save_state(st):
    try:
        with open(os.environ.get("KZ_PUSH_STATE_FILE") or STATE_FILE, "w", encoding="utf-8") as f:
            f.write(json.dumps(st, ensure_ascii=False))
    except OSError:
        pass


# ---------------------------------------------------------------- 知らせる こと
# 買い物：足した 品を 20秒 まとめて、足した スマホ 以外に
ADD_WAIT = float(os.environ.get("KZ_PUSH_ADD_WAIT", 20))
_adds = {}                                         # 端末鍵 → {"names": [...], "timer": Timer}


def device_name(device):
    for r in _rows(f"{db.q('端末鍵')} = {db.ph()}", [device]) if device else []:
        if r["名前"]:
            return r["名前"]
    return ""


def kaimono_added(names, device):
    names = [str(n) for n in names if str(n or "").strip()]
    if not names:
        return
    with _lock:
        cur = _adds.setdefault(device, {"names": [], "timer": None})
        cur["names"] += [n for n in names if n not in cur["names"]]
        if cur["timer"] is None:
            cur["timer"] = threading.Timer(ADD_WAIT, _flush_adds, args=(device,))
            cur["timer"].daemon = True
            cur["timer"].start()


def _flush_adds(device):
    with _lock:
        cur = _adds.pop(device, None)
    if not cur or not cur["names"]:
        return
    try:
        who = device_name(device)
        items = cur["names"]
        text = "・".join(items[:5]) + (f" ほか{len(items) - 5}品" if len(items) > 5 else "")
        body = f"{who}が {text} を 追加しました" if who else f"{text} が 追加されました"
        queue_send(subs_for(["kaimono"], "add", not_device=device), "🛒 買い物リスト", body, url="/kaimono", tag="kaimono-add")
    except Exception as e:
        print(f"[通知] 買い物の 知らせ：{type(e).__name__}: {e}", flush=True)


def budget_crossed(before, after, budgets, month, device=""):
    """記録を 足して、予算を こえた カテゴリが あれば 知らせる（その 月・その カテゴリで 1回だけ）"""
    st = _state()
    done = st.setdefault("budget", {})
    out = []
    for b in budgets:
        cat, amount = b.get("カテゴリ"), b.get("予算", 0)
        try:
            amount = int(str(amount).replace(",", "") or 0)
        except ValueError:
            continue
        if amount <= 0 or not cat:
            continue
        k = f"{month}|{cat}"
        if before.get(cat, 0) <= amount < after.get(cat, 0) and k not in done:
            done[k] = int(time.time())
            out.append((cat, amount, after[cat]))
    if not out:
        return []
    for k in [k for k in done if k[:7] < month]:
        done.pop(k)
    _save_state(st)
    for cat, amount, used in out:
        queue_send(subs_for(["kakeibo"], "budget"), "💸 予算オーバー",
                   f"{int(month[5:])}月の {cat}が 予算（{amount:,}円）を こえました。いま {used:,}円",
                   url="/kakeibo", tag=f"budget-{cat}")
    return out


def sub_reminders(subs_rows, today=None):
    """明日が 支払日の サブスクを 知らせる（1日 1回）"""
    today = today or date.today()
    st = _state()
    if st.get("sub_day") == today.isoformat():
        return []
    st["sub_day"] = today.isoformat()
    _save_state(st)
    tomorrow = (today + timedelta(days=1)).isoformat()
    due = [s for s in subs_rows if str(s.get("次の支払日", ""))[:10] == tomorrow]
    if not due:
        return []
    names = "・".join(f"{s.get('名前')}（{int(str(s.get('金額') or 0).replace(',', '') or 0):,}円）" for s in due[:4])
    queue_send(subs_for(["kakeibo"], "sub"), "🔁 明日は 支払日", f"{names}{' ほか' if len(due) > 4 else ''} の 支払日です",
               url="/kakeibo", tag="sub-" + tomorrow)
    return due


_daily = None


def start_daily(load_subs, hour=8):
    """毎朝 hour 時（その あと 起動しても その 日の うちなら 1回）サブスクの 知らせ"""
    global _daily

    def loop():
        while True:
            try:
                if datetime.now().hour >= hour:
                    sub_reminders(load_subs())
            except Exception as e:
                print(f"[通知] サブスクの 知らせ：{type(e).__name__}: {e}", flush=True)
            time.sleep(300)
    if _daily is None and not os.environ.get("KZ_SQLITE"):        # テスト中は 動かさない
        _daily = threading.Thread(target=loop, daemon=True, name="push-daily")
        _daily.start()


def invited(names, by, game, room, family):
    subs = subs_for(["kyouzai"], "invite", family=family, names=[n for n in names if n != by])
    queue_send(subs, "🎲 招待が とどきました", f"{by} さんから「{game}」の さそい（部屋 {room}）",
               url=f"/a/online?room={room}", tag=f"invite-{room}")
    return subs


def on_event(kind, by="", family="", **kw):
    """教材の アプリ（kzctx.notify）からの 知らせ"""
    if kind == "invite":
        invited(kw.get("names") or [], by, kw.get("game") or "ゲーム", kw.get("room") or "", family)


# ---------------------------------------------------------------- API
def _who(app, request):
    """(家族ID, 名前, 端末鍵)：ログイン して いる 人・スマホ"""
    if app == "kyouzai":
        from .main import need_login, need_profile
        s = need_profile(need_login(request))
        return s.family.id, s.profile["元の名前"] or s.profile["名前"], s.device["鍵"]   # 端末鍵：その 端末を 取り消したら 通知も 止める
    if app in ("kakeibo", "kaimono"):
        from . import kaimono, kakeibo
        key_ = (kakeibo if app == "kakeibo" else kaimono).AUTH.need(request)
        return "", None, key_
    raise HTTPException(404)


def _origin(request):
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    proto = request.headers.get("x-forwarded-proto") or ("https" if config.COOKIE_SECURE else request.url.scheme)
    return f"{proto}://{host}" if host else ""


@router.get("/api/push/key")
def get_key():
    return {"key": public_key()}


@router.post("/api/push/subscribe")
def subscribe(body: dict, request: Request):
    app = body.get("app")
    family, name, dev = _who(app, request)
    topics = save_sub(app, body.get("sub"), name=name if name is not None else body.get("name", ""), topics=body.get("topics"),
                      family=family, device=dev, origin=_origin(request))
    return {"ok": True, "topics": topics}


def _mine(app, request, endpoint):
    family, name, dev = _who(app, request)
    rows = _rows(f"{db.q('鍵')} = {db.ph()}", [_hash(app, endpoint)])
    r = rows[0] if rows else None
    if r and app == "kyouzai" and (r["家族ID"] != family or not kzctx.same_name(r["名前"], name)):
        return None                                  # 教材：ほかの 人の 設定は さわらない（同じ スマホを 家族で 使う ときは 選んだ 人の 分）
    return r


@router.post("/api/push/unsubscribe")
def unsubscribe(body: dict, request: Request):
    if _mine(body.get("app"), request, body.get("endpoint")):
        drop_sub(body.get("endpoint"), body.get("app"))
    return {"ok": True}


@router.post("/api/push/status")
def status(body: dict, request: Request):
    r = _mine(body.get("app"), request, body.get("endpoint"))
    return {"on": bool(r), "name": r["名前"] if r else "", "topics": r["種類"] if r else []}


@router.post("/api/push/test")
def test(body: dict, request: Request):
    r = _mine(body.get("app"), request, body.get("endpoint"))
    if not r:
        raise HTTPException(404, "この スマホは まだ 通知を 受ける 設定に なって いません")
    code = send_one(r, {"title": "🔔 通知の テスト", "body": "この スマホに 通知が とどきます", "url": "/" + (body.get("app") if body.get("app") != "kyouzai" else ""),
                        "tag": "test", "icon": ICON.get(r["アプリ"])})
    if code in (404, 410):
        drop_sub(r["宛先"])
    sent_log.append((r.get("名前"), {"title": "test"}, code))
    return {"ok": 200 <= code < 300, "code": code}
