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

    def fail(self, key):
        with self._lock:
            n, until = self._d.get(key, (0, 0.0))
            if until and until <= time.time():
                n = 0
            n += 1
            self._d[key] = (n, time.time() + LOCK_SECONDS if n >= MAX_FAILS else 0.0)

    def ok(self, key):
        with self._lock:
            self._d.pop(key, None)


login_throttle = Throttle()
pin_throttle = Throttle()
