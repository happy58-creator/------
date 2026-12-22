"""パスワード・PIN の ハッシュ、端末の 鍵、まちがいが 続いた ときの 待ち時間。"""
import hashlib
import secrets
import threading
import time
import unicodedata

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_ph = PasswordHasher()          # argon2id
MAX_FAILS = 5
LOCK_SECONDS = 300              # 5回 まちがえたら 5分 待つ（Streamlit 版と 同じ）


def norm(text):
    return unicodedata.normalize("NFKC", str(text or "")).strip()


def norm_login(text):
    return norm(text).replace(" ", "").lower()


def hash_secret(text):
    return _ph.hash(norm(text))


def check_secret(stored, text):
    if not stored:
        return False
    try:
        return _ph.verify(stored, norm(text))
    except (VerificationError, InvalidHashError):
        return False


def valid_pin(pin):
    pin = norm(pin)
    return len(pin) == 4 and pin.isdigit()


def new_device_token():
    """クッキーに 入れる 値と、データベースに 入れる その SHA-256"""
    token = secrets.token_urlsafe(32)
    return token, token_key(token)


def token_key(token):
    return hashlib.sha256(str(token).encode()).hexdigest()


class Throttle:
    """キーごとに まちがいを 数え、MAX_FAILS 回で LOCK_SECONDS 待たせる（1つの プロセスの メモリ）"""

    def __init__(self):
        self._d = {}
        self._lock = threading.Lock()

    def wait(self, key):
        """あと 何秒 待つか（0 なら 試して よい）"""
        with self._lock:
            n, until = self._d.get(key, (0, 0.0))
            return max(0, int(until - time.time()))

    def fail(self, key, max_fails=MAX_FAILS, lock=LOCK_SECONDS):
        with self._lock:
            n, until = self._d.get(key, (0, 0.0))
            if until and until <= time.time():
                n = 0
            n += 1
            self._d[key] = (n, time.time() + lock if n >= max_fails else 0.0)

    def ok(self, key):
        with self._lock:
            self._d.pop(key, None)


# ログインの 待ち時間は 2段：
#  ・同じ 場所（IP）から 5回 まちがえたら、その 場所だけ 5分 待つ（ほかの 家族の スマホは そのまま 入れる）
#  ・どこからでも 合わせて 30回 まちがえたら、その アカウントを 15分 止める（たくさんの 場所から ためされても 上限）
ACCOUNT_FAILS, ACCOUNT_LOCK = 30, 900


def client_ip(request):
    """つないで きた 場所。X-Forwarded-For の いちばん 後ろ（手前の 中継＝Tailscale が 足した もの。前の ほうは 送る 側が 書きかえられる）"""
    xff = [x.strip() for x in request.headers.get("x-forwarded-for", "").split(",") if x.strip()]
    return xff[-1] if xff else (request.client.host if request.client else "")


class LoginGate:
    def __init__(self, throttle):
        self.t = throttle

    def wait(self, account, ip):
        return max(self.t.wait(f"{account}|ip:{ip}"), self.t.wait(account))

    def fail(self, account, ip):
        self.t.fail(f"{account}|ip:{ip}")
        self.t.fail(account, ACCOUNT_FAILS, ACCOUNT_LOCK)

    def ok(self, account, ip):
        self.t.ok(f"{account}|ip:{ip}")
        self.t.ok(account)


login_throttle = Throttle()
login_gate = LoginGate(login_throttle)
pin_throttle = Throttle()
