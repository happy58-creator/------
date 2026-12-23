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

    def __init__(self, name="", age=None, admin=False, guest=False, state=None, query=None, client="", family="", profile=""):
        self.name = name                    # 記録の「名前」（その人の 今までの 名前）
        self.age = age
        self.admin = bool(admin)
        self.guest = bool(guest)
        self.state = state if state is not None else {}
        self.query = dict(query or {})      # 画面の URL の ?room=1234 など
        self.notices = []                   # 画面に 出す お知らせ [{"kind", "text"}]
        self.client = client                # 画面の 番号（常時接続で「自分が 変えた」 知らせを 見分ける）
        self.family = family                # 家族ID（通知を 同じ 家族の 中だけに 送る・記録の 持ち主）
        self.profile = profile              # 利用者ID（記録の 持ち主。名前が 同じ 別の 家族の 子と まざらない ように）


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


# ---------------------------------------------------------------------------
# 記録の 持ち主：家族ID ＋ 利用者ID で 分ける（名前だけ だと、別の 家族の 同じ 名前の 子と まざる）
#   新しい 行には 家族ID・利用者ID を 入れる（history.log_result など）。
#   前の 行（IDが ない）は、同じ 家族の 人の 名前と くらべる（scripts/backfill_owner_ids.py で IDを 入れられる）
# ---------------------------------------------------------------------------
name_owners = None  # その 名前の 人が ぜんぶの 家族で 何人 いるか name_owners(名前) -> int（api が 入れる。ない ときは 1）


def name_is_unique(name):
    """名前だけの 前の 記録を その 人の ものと みて よいか（ほかの 家族に 同じ 名前の 人が いない）"""
    if not name_key(name):
        return False
    try:
        return (name_owners(name) if name_owners else 1) <= 1
    except Exception:
        return False


people = None      # 家族の 人の 一覧を 返す 係 people(家族ID) -> [{"id": 利用者ID, "names": [名前, 元の名前]}]（api が 入れる）


def family_people(family=None):
    fam = ctx().family if family is None else family
    if people is None or not fam:
        return []
    try:
        return people(fam) or []
    except Exception as e:
        print(f"[記録] 家族の 人を 読めない：{type(e).__name__}: {e}", flush=True)
        return []


def person_of(name=None):
    """その 名前の 人の (利用者ID, 家族ID, 名前)。名前を わたさない／自分の 名前 → 今 使って いる 人。
    同じ 家族に いない 名前（オンライン対戦の 相手 など）→ ("", "", 名前)：持ち主は わからない"""
    c = ctx()
    if name is None or (c.profile and same_name(name, c.name)):
        return c.profile, c.family, c.name
    for p in family_people(c.family):
        if any(same_name(name, n) for n in p.get("names") or []):
            return p["id"], c.family, name
    return "", "", name


def owns(row, uid, family, name):
    """記録の 行が その 人の ものか。利用者IDの ある 行は IDで くらべる。ない 行（前の 記録）は 家族と 名前で"""
    rid = str(row.get("利用者ID") or "")
    if rid and uid:
        return rid == uid
    rfam = str(row.get("家族ID") or "")
    if rfam or rid:                         # 持ち主の わかる 行：家族が 同じ ときだけ 名前で（見る 側の 家族が わからなければ 見せない）
        return bool(family) and rfam == family and same_name(row.get("名前"), name)
    # 家族も IDも ない 前の 記録：ほかの 家族に 同じ 名前の 人が いない ときだけ
    return same_name(row.get("名前"), name) and name_is_unique(name)


def mine(rows, name=None):
    """行の 一覧から、その 人（わたさない ときは 今 使って いる 人）の 行だけ"""
    uid, fam, nm = person_of(name)
    return [r for r in rows if owns(r, uid, fam, nm)]


def family_rows(rows, family=None):
    """家族の 中の 人の 行だけ（管理者の 一覧用。別の 家族の 記録は 見せない）"""
    fam = ctx().family if family is None else family
    if not fam:
        return list(rows)
    ppl = family_people(fam)
    ids = {p["id"] for p in ppl}
    names = [n for p in ppl for n in p.get("names") or []]
    out = []
    for r in rows:
        rfam, rid = str(r.get("家族ID") or ""), str(r.get("利用者ID") or "")
        if rfam:
            if rfam == fam:
                out.append(r)
        elif rid:
            if rid in ids:
                out.append(r)
        elif any(same_name(r.get("名前"), n) for n in names):
            out.append(r)
    return out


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
