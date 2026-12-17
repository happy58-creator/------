"""スマホへの 通知（api/push.py）の テスト：暗号・名のり・宛先の 登録・知らせる こと（買い物・予算・サブスク・招待・見はり番）。
python -m pytest tests/test_push.py"""
import base64
import json
import struct
import sys
import time
from datetime import date
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from test_api import env, kb, login  # noqa: E402,F401


def b64(b):
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def unb64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


class Phone:
    """スマホの かわり：鍵を 持って いて、とどいた 通知を 読める"""

    def __init__(self, n):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = bytes([n]) * 16
        self.pub = self.key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        self.endpoint = f"https://push.example.com/send/phone{n}"

    def sub(self):
        return {"endpoint": self.endpoint, "keys": {"p256dh": b64(self.pub), "auth": b64(self.auth)}}

    def read(self, body):
        salt, rs, idlen = body[:16], struct.unpack(">I", body[16:20])[0], body[20]
        as_pub = body[21:21 + idlen]
        assert rs == 4096
        shared = self.key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub))
        hk = lambda salt, ikm, info, n: HKDF(algorithm=hashes.SHA256(), length=n, salt=salt, info=info).derive(ikm)
        ikm = hk(self.auth, shared, b"WebPush: info\x00" + self.pub + as_pub, 32)
        cek = hk(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
        nonce = hk(salt, ikm, b"Content-Encoding: nonce\x00", 12)
        plain = AESGCM(cek).decrypt(nonce, body[21 + idlen:], None)
        assert plain.endswith(b"\x02")
        return json.loads(plain[:-1])


@pytest.fixture()
def P(kb, monkeypatch):
    from api import push
    monkeypatch.setattr(push, "_key", None)
    monkeypatch.setattr(push, "ADD_WAIT", 0.2)
    got = []

    def fake_send(sub, msg, timeout=10):
        body = push.encrypt(json.dumps(msg, ensure_ascii=False).encode(), sub["p256dh"], sub["auth"])
        got.append((sub["宛先"], body, sub))
        return 201
    monkeypatch.setattr(push, "send_one", fake_send)
    return push, got


def wait_for(got, n, ms=3000):
    t = time.time()
    while len(got) < n and time.time() - t < ms / 1000:
        time.sleep(0.05)
    time.sleep(0.15)
    return got


def test_encrypt_and_vapid():
    from api import push
    ph = Phone(1)
    body = push.encrypt(b'{"title":"x"}', b64(ph.pub), b64(ph.auth))
    assert ph.read(body) == {"title": "x"}
    h = push.vapid_header("https://web.push.apple.com/abc", "https://kz.example/")
    t, k = h[len("vapid t="):].split(", k=")
    head, claims, sig = t.split(".")
    assert json.loads(unb64(claims))["aud"] == "https://web.push.apple.com"
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(k))
    raw = unb64(sig)
    pub.verify(encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")),
               f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))       # 署名が 正しい（だめなら 例外）


def test_subscribe_and_kaimono_add(P, kb):
    push, got = P
    c, _ = kb
    c.post("/api/kaimono/login", json={"password": "kakeibo-pass"})
    dad, mom = Phone(1), Phone(2)
    r = c.post("/api/push/subscribe", json={"app": "kaimono", "sub": dad.sub(), "name": "父"})
    assert r.status_code == 200 and r.json()["topics"] == ["add"]
    assert c.post("/api/push/status", json={"app": "kaimono", "endpoint": dad.endpoint}).json() == {"on": True, "name": "父", "topics": ["add"]}
    from fastapi.testclient import TestClient
    c2 = TestClient(c.app, base_url="http://localhost")                       # 母の スマホ（別の ログイン）
    c2.headers["x-kyouzai"] = "1"
    c2.post("/api/kaimono/login", json={"password": "kakeibo-pass"})
    c2.post("/api/push/subscribe", json={"app": "kaimono", "sub": mom.sub(), "name": "母"})
    # 父が 2回に 分けて 足す → 母の スマホにだけ、まとめて 1回
    base = {"ジャンル": "野菜", "メモ": "", "店舗ID": "", "済": "", "登録日時": "", "優先": ""}
    c.post("/api/kaimono/state", json={"queue": [{"id": "a", "type": "patch", "table": "買い物", "add": [{**base, "ID": "i1", "品名": "牛乳"}]}]})
    c.post("/api/kaimono/state", json={"queue": [{"id": "b", "type": "patch", "table": "買い物", "add": [{**base, "ID": "i2", "品名": "たまご"}],
                                                   "up": {"i1": {"済": "1"}}}]})
    wait_for(got, 1)
    assert len(got) == 1 and got[0][0] == mom.endpoint
    m = mom.read(got[0][1])
    assert m["body"] == "父が 牛乳・たまご を 追加しました" and m["url"] == "/kaimono"
    # 「済」に しただけ・同じ 品を もう一度 → 知らせない
    got.clear()
    c.post("/api/kaimono/state", json={"queue": [{"id": "c", "type": "patch", "table": "買い物", "up": {"i2": {"済": "1"}},
                                                   "add": [{**base, "ID": "i1", "品名": "牛乳"}]}]})
    time.sleep(0.5)
    assert got == []
    # やめる → もう 来ない
    c2.post("/api/push/unsubscribe", json={"app": "kaimono", "endpoint": mom.endpoint})
    c.post("/api/kaimono/state", json={"queue": [{"id": "d", "type": "patch", "table": "買い物", "add": [{**base, "ID": "i3", "品名": "パン"}]}]})
    time.sleep(0.5)
    assert got == []


def test_bad_subscriptions(P, kb):
    c, _ = kb
    assert c.post("/api/push/subscribe", json={"app": "kaimono", "sub": Phone(1).sub()}).status_code == 401    # ログイン していない
    c.post("/api/kaimono/login", json={"password": "kakeibo-pass"})
    bad = Phone(1).sub() | {"endpoint": "http://evil.example/x"}
    assert c.post("/api/push/subscribe", json={"app": "kaimono", "sub": bad}).status_code == 400
    bad = Phone(1).sub()
    bad["keys"]["auth"] = "xx"
    assert c.post("/api/push/subscribe", json={"app": "kaimono", "sub": bad}).status_code == 400
    assert c.post("/api/push/subscribe", json={"app": "nope", "sub": Phone(1).sub()}).status_code == 404
    r = c.post("/api/push/subscribe", json={"app": "kaimono", "sub": Phone(1).sub(), "topics": ["add", "へんな"]})
    assert r.json()["topics"] == ["add"]


def test_budget_and_sub_reminder(P, kb):
    push, got = P
    c, _ = kb
    c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"})
    ph = Phone(3)
    c.post("/api/push/subscribe", json={"app": "kakeibo", "sub": ph.sub(), "name": "父"})
    month = date.today().isoformat()[:7]
    c.post("/api/kakeibo/state", json={"queue": [{"id": "b1", "type": "save_budgets", "rows": [{"カテゴリ": "食費", "予算": "10000"}]}]})
    rec = lambda i, n: {"id": i, "type": "add_record", "rec": {"ID": i, "日付": month + "-01", "種類": "支出", "金額": n, "カテゴリ": "食費"}}
    c.post("/api/kakeibo/state", json={"queue": [rec("r1", 6000)]})
    time.sleep(0.3)
    assert got == []                                                            # まだ こえて いない
    c.post("/api/kakeibo/state", json={"queue": [rec("r2", 5000)]})
    wait_for(got, 1)
    assert len(got) == 1 and "食費が 予算（10,000円）を こえました。いま 11,000円" in ph.read(got[0][1])["body"]
    c.post("/api/kakeibo/state", json={"queue": [rec("r3", 500)]})              # 同じ 月は もう 出さない
    time.sleep(0.3)
    assert len(got) == 1
    # サブスク：明日が 支払日 → 1日 1回
    got.clear()
    today = date(2026, 12, 17)
    due = push.sub_reminders([{"名前": "Netflix", "金額": "1490", "次の支払日": "2026-12-18"}, {"名前": "x", "金額": "1", "次の支払日": "2026-12-25"}], today)
    assert [d["名前"] for d in due] == ["Netflix"]
    wait_for(got, 1)
    assert "Netflix（1,490円）" in ph.read(got[0][1])["body"]
    assert push.sub_reminders([{"名前": "Netflix", "金額": "1490", "次の支払日": "2026-12-18"}], today) == []


def test_invite_same_family_only(P, env):
    push, got = P
    c = env["c"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["kid"]})
    kid = Phone(4)
    assert c.post("/api/push/subscribe", json={"app": "kyouzai", "sub": kid.sub()}).json()["topics"] == ["invite"]
    import kzctx
    import online
    online._store.cache_clear()
    for fam, by in ((env["fam"].id, "父"), ("よその家", "いとこ")):
        with kzctx.using(kzctx.Ctx(name=by, family=fam)):
            rid, _ = online.act(by, {"op": "create", "game": "life"})
            online.act(by, {"op": "invite", "room": rid, "names": ["たろう"]})
    wait_for(got, 1)
    assert len(got) == 1                                                        # ほかの 家族からは 来ない
    m = kid.read(got[0][1])
    assert m["title"] == "🎲 招待が とどきました" and "父 さんから「みらいすごろく」" in m["body"] and m["url"].startswith("/a/online?room=")
    online._store.cache_clear()


def test_watchdog(P, kb, monkeypatch, tmp_path):
    push, got = P
    c, _ = kb
    c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"})
    ph = Phone(5)
    c.post("/api/push/subscribe", json={"app": "kakeibo", "sub": ph.sub(), "topics": ["server"]})
    assert json.loads(Path(push.os.environ["KZ_PUSH_ADMIN_FILE"]).read_text())[0]["宛先"] == ph.endpoint
    sys.path.insert(0, str(ROOT / "scripts"))
    import importlib
    monkeypatch.setenv("KZ_WATCH_STATE", str(tmp_path / "w.json"))
    monkeypatch.setenv("KZ_HEALTH_URL", "http://127.0.0.1:9/none")
    wd = importlib.import_module("watchdog")
    wd = importlib.reload(wd)
    monkeypatch.setattr(wd, "STATE", tmp_path / "w.json")
    monkeypatch.setattr(wd, "HEALTH", "http://127.0.0.1:9/none")
    wd.main()
    assert got == []                                                            # 1回目は まだ
    wd.main()
    assert len(got) == 1 and "止まって います" in ph.read(got[0][1])["title"]
    wd.main()
    assert len(got) == 1                                                        # 何度も 送らない
    monkeypatch.setattr(wd, "healthy", lambda: True)
    wd.main()
    assert len(got) == 2 and "もどりました" in ph.read(got[1][1])["title"]
