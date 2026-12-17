"""1回の たのみごとの あいだの「いま 使っている 人」と、その人の 状態。Streamlit の かわり。

FastAPI（api/kyouzai_pages.py）が たのみごとを 受けると、using(Ctx(...)) の 中で 教材の モジュールを 呼ぶ。
モジュールの ほうは ctx() で いまの 人を、state() で その人・その端末の 入れもの（dict）を 使う。
ほかに：secret()（.streamlit/secrets.toml の 値）・cache()（関数の 結果を 覚える）・toast()（画面への お知らせ）。
"""
import contextvars
import functools
import json
import os
import threading
import time
import tomllib
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parent
_cur = contextvars.ContextVar("kz_ctx", default=None)


class Ctx:
    """いま 使っている 人。state は 端末と 人ごとの 入れもの（たのみごとを またいで 残る）"""

    def __init__(self, name="", age=None, admin=False, guest=False, state=None, query=None, client="", family=""):
        self.name = name                    # 記録の「名前」（その人の 今までの 名前）
        self.age = age
        self.admin = bool(admin)
        self.guest = bool(guest)
        self.state = state if state is not None else {}
        self.query = dict(query or {})      # 画面の URL の ?room=1234 など
        self.notices = []                   # 画面に 出す お知らせ [{"kind", "text"}]
        self.client = client                # 画面の 番号（常時接続で「自分が 変えた」 知らせを 見分ける）
        self.family = family                # 家族ID（通知を 同じ 家族の 中だけに 送る）


@contextmanager
def using(c):
    tok = _cur.set(c)
    try:
        yield c
    finally:
        _cur.reset(tok)


def ctx():
    c = _cur.get()
    if c is None:                           # テストや スクリプトから 呼んだ とき（だれでもない 人）
        c = Ctx(name="ななしさん")
        _cur.set(c)
    return c


def state():
    return ctx().state


class _StateView:
    """state() を ss.名前 でも ss["名前"] でも 使える ように した もの（モジュールの 上で ss = kzctx.SS と 書く）"""

    def __getattr__(self, k):
        try:
            return state()[k]
        except KeyError:
            raise AttributeError(k) from None

    def __setattr__(self, k, v):
        state()[k] = v

    def __delattr__(self, k):
        state().pop(k, None)

    def __getitem__(self, k):
        return state()[k]

    def __setitem__(self, k, v):
        state()[k] = v

    def __delitem__(self, k):
        del state()[k]

    def __contains__(self, k):
        return k in state()

    def get(self, k, d=None):
        return state().get(k, d)

    def setdefault(self, k, d=None):
        return state().setdefault(k, d)

    def pop(self, k, *d):
        return state().pop(k, *d)

    def keys(self):
        return state().keys()

    def items(self):
        return state().items()


SS = _StateView()


def player_name():
    return ctx().name or "ななしさん"


def name_key(text):
    """名前を くらべる ための 形：全角・半角を そろえ、すき間（半角・全角の スペース）を ぜんぶ とる。
    ログインは「のがみまさき」「のがみ まさき」「のがみ　まさき」の どれでも 通る ので、記録も 同じ 人として 見る"""
    import unicodedata
    return "".join(unicodedata.normalize("NFKC", str(text or "")).split()).lower()


def same_name(a, b):
    """同じ 人の 名前か（すき間・全角半角の ちがいは 同じ と みる）"""
    ka = name_key(a)
    return bool(ka) and ka == name_key(b)


# 常時接続へ「変わった」を 知らせる 係（api/main.py が api.realtime.publish を 入れる。テストなどでは 何も しない）
publisher = None


def publish(*topics):
    if publisher is not None:
        publisher(*topics, by=ctx().client)


notifier = None                             # スマホへの 通知（api/push.py の on_event）


def notify(kind, **kw):
    """スマホに 通知（例：notify("invite", names=[...], game="みらいすごろく", room="1234")）。送れなくても 止まらない"""
    if notifier is not None:
        try:
            notifier(kind, by=ctx().name, family=ctx().family, **kw)
        except Exception as e:
            print(f"[通知] {kind}：{type(e).__name__}: {e}", flush=True)


def toast(text, kind="info"):
    ctx().notices.append({"kind": kind, "text": str(text)})


# ---------------------------------------------------------------- 設定（.streamlit/secrets.toml）
_SECRETS = None
_SECRETS_LOCK = threading.Lock()


def secrets():
    """設定ファイルの 中身（dict）。ファイルの 場所は 今までと 同じ（.streamlit/secrets.toml）。
    KZ_SECRETS で 別の ファイルにも できる（テスト用）"""
    global _SECRETS
    if _SECRETS is None:
        with _SECRETS_LOCK:
            if _SECRETS is None:
                path = Path(os.environ.get("KZ_SECRETS") or ROOT / ".streamlit" / "secrets.toml")
                try:
                    with path.open("rb") as f:
                        _SECRETS = tomllib.load(f)
                except OSError:
                    _SECRETS = {}
    return _SECRETS


def secret(key, default=None):
    v = secrets().get(key)
    return default if v in (None, "") else v


def reload_secrets():
    global _SECRETS
    _SECRETS = None


# ---------------------------------------------------------------- 関数の 結果を 覚える
def cache(fn=None, *, ttl=None):
    """引数ごとに 結果を 覚える（ttl 秒で 忘れる。None なら ずっと）。f.clear() で ぜんぶ 忘れる"""
    def deco(f):
        store, lock = {}, threading.Lock()

        @functools.wraps(f)
        def wrapper(*a, **k):
            try:
                key = json.dumps([a, k], sort_keys=True, default=repr, ensure_ascii=False)
            except Exception:
                key = repr((a, k))
            hit = store.get(key)
            now = time.time()
            if hit and (ttl is None or now - hit[0] < ttl):
                return hit[1]
            v = f(*a, **k)
            with lock:
                store[key] = (now, v)
            return v

        def clear():
            with lock:
                store.clear()

        wrapper.clear = clear
        return wrapper

    return deco(fn) if callable(fn) else deco
