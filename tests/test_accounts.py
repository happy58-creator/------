"""招待・新規登録・家族メンバー管理（api/accounts.py）の テスト。実装メモの 受け入れ確認 1〜10"""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from test_api import env, login  # noqa: E402,F401  （同じ 準備を 使う）


def client(main):
    from fastapi.testclient import TestClient
    c = TestClient(main.app, base_url="http://localhost")
    c.headers["x-kyouzai"] = "1"
    return c


@pytest.fixture()
def acc(env):
    """父を システム管理者に して ログイン（PIN 1234）"""
    env["fam"].add_role(env["dad"], "システム管理者")
    c = env["c"]
    assert login(c).status_code == 200
    assert c.post("/api/profile", json={"profile_id": env["dad"], "pin": "1234"}).status_code == 200
    return env


def invite(c):
    r = c.post("/api/invites", json={"days": 7})
    assert r.status_code == 200, r.text
    return r.json()["code"]


REG = {"family_name": "弟の家2", "login_id": "otouto2", "password": "password-9", "adult_name": "おとうと"}


def test_only_sysadmin_handles_invites(env):
    """1. システム管理者 以外は 招待を 作れない・見られない・取り消せない"""
    c = env["c"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["dad"], "pin": "1234"})       # 家族の 管理者だが システム管理者では ない
    assert c.post("/api/invites", json={}).status_code == 403
    assert c.get("/api/invites").status_code == 403
    assert c.post("/api/invites/revoke", json={"id": "abcdefgh"}).status_code == 403
    k = client(env["main"])
    login(k)
    k.post("/api/profile", json={"profile_id": env["kid"]})
    assert k.post("/api/invites", json={}).status_code == 403


def test_register_with_invite(acc):
    """2・3. コードなし・まちがい・使用済み・期限切れでは 登録できない。失敗しても コードは 減らない。登録すると ログイン状態"""
    c, main, db = acc["c"], acc["main"], acc["db"]
    code = invite(c)
    new = client(main)
    assert new.post("/api/register", json={**REG, "code": "zzzz"}).status_code == 404
    assert new.post("/api/register", json={**REG, "code": code, "login_id": "nogami"}).status_code == 409   # 4. 今ある ID
    assert new.post("/api/register", json={**REG, "code": code, "password": "short"}).status_code == 400
    assert new.post("/api/register/check", json={"code": code}).status_code == 200                       # まだ 使える
    r = new.post("/api/register", json={**REG, "code": code})
    assert r.status_code == 200, r.text
    s = new.get("/api/session").json()
    assert s["family"]["name"] == "弟の家2" and s["profile"]["name"] == "おとうと" and "家族の管理者" in s["roles"]
    assert new.get("/api/family").json()["needsPin"] is True
    # 使用済み
    again = client(main)
    assert again.post("/api/register", json={**REG, "code": code, "login_id": "otouto3"}).status_code == 404
    lst = c.get("/api/invites").json()["invites"]
    assert lst[0]["state"] == "使用済み" and lst[0]["family"] == "弟の家2"
    # 期限切れ
    code2 = invite(c)
    db.run(f"UPDATE {db.q('招待')} SET {db.q('有効期限')} = 1 WHERE {db.q('コード')} = {db.ph()}", [code2])
    assert again.post("/api/register", json={**REG, "code": code2, "login_id": "otouto3"}).status_code == 404
    # 取り消し
    code3 = invite(c)
    iid = next(i["id"] for i in c.get("/api/invites").json()["invites"] if i["code"] == code3)
    assert c.post("/api/invites/revoke", json={"id": iid}).status_code == 200
    assert again.post("/api/register", json={**REG, "code": code3, "login_id": "otouto3"}).status_code == 404
    # 新しい ID で ログインできる
    assert login(client(main), pw="password-9", lid="otouto2").status_code == 200


def test_register_rolls_back_on_failure(acc, monkeypatch):
    """とちゅうで 失敗したら 何も 作らず、コードも 使わない"""
    c, main, db = acc["c"], acc["main"], acc["db"]
    code = invite(c)
    real = db.Family.add_role

    def boom(self, pid, role):
        raise RuntimeError("x") if False else ValueError("boom")
    monkeypatch.setattr(db.Family, "add_role", boom)
    new = client(main)
    assert new.post("/api/register", json={**REG, "code": code}).status_code == 500
    assert db.family_by_login("otouto2") is None
    assert not db.select("利用者", f"{db.q('名前')} = {db.ph()}", ["おとうと"])
    monkeypatch.setattr(db.Family, "add_role", real)
    assert new.post("/api/register", json={**REG, "code": code}).status_code == 200


def test_new_family_is_separate(acc):
    """5・10. 新しい 家族からは ほかの 家族の メンバー・成績が 見えない。家計簿には 入れない"""
    c, main = acc["c"], acc["main"]
    new = client(main)
    new.post("/api/register", json={**REG, "code": invite(c)})
    new.post("/api/me/pin", json={"new": "4321"})
    names = [m["name"] for m in new.get("/api/family").json()["members"]]
    assert names == ["おとうと"]
    c.post("/api/record", json={"sheet": "連打", "fields": {"回数": 9}})
    assert new.get("/api/record", params={"sheet": "連打"}).json()["rows"] == []
    assert new.get("/api/kakeibo/state").status_code == 401
    assert new.get("/api/members").status_code in (404, 405)


def test_member_management(acc):
    """6・7・9. 管理者は 追加・編集・停止・PIN・管理者の 付け外し。一般の 大人・子どもは できない。最後の 管理者は 守る"""
    c, main, fam = acc["c"], acc["main"], acc["fam"]
    r = c.post("/api/members", json={"name": "母", "kind": "大人", "pin": "1111"})
    assert r.status_code == 200, r.text
    mom = r.json()["member"]["id"]
    assert c.post("/api/members", json={"name": "母", "kind": "子ども"}).status_code == 409                 # 同じ 名前
    assert c.post("/api/members", json={"name": "じろう", "kind": "大人"}).status_code == 400               # 大人は PIN が いる
    r = c.post("/api/members", json={"name": "じろう", "kind": "子ども", "birthday": "2019-04-02"})
    jiro = r.json()["member"]["id"]
    assert c.patch(f"/api/members/{jiro}", json={"grade": "年長"}).json()["member"]["grade"] == "年長"
    assert c.patch(f"/api/members/{acc['cousin']}", json={"name": "x"}).status_code == 404                  # ほかの 家族
    # 一般の 大人（母）は できない
    m = client(main)
    login(m)
    m.post("/api/profile", json={"profile_id": mom, "pin": "1111"})
    assert m.post("/api/members", json={"name": "z", "kind": "子ども"}).status_code == 403
    assert m.post(f"/api/members/{jiro}/pin", json={"pin": "2222"}).status_code == 403
    assert m.post("/api/password", json={"old": "password-1", "new": "password-x"}).status_code == 403
    assert m.post("/api/family/login-id", json={"password": "password-1", "login_id": "abc"}).status_code == 403
    # 子どもも できない
    k = client(main)
    login(k)
    k.post("/api/profile", json={"profile_id": acc["kid"]})
    assert k.get("/api/family").status_code == 403
    assert k.post("/api/me/pin", json={"new": "1234"}).status_code == 403
    # 7. 自分の PIN は いまの PIN が いる
    assert m.post("/api/me/pin", json={"old": "0000", "new": "5555"}).status_code == 403
    assert m.post("/api/me/pin", json={"old": "1111", "new": "5555"}).status_code == 200
    # PIN 再設定（管理者 → 子ども：空で PIN なし、大人：空は だめ）
    assert c.post(f"/api/members/{jiro}/pin", json={"pin": "2468"}).status_code == 200
    assert c.post(f"/api/members/{mom}/pin", json={"pin": ""}).status_code == 400
    # 9. 最後の 管理者：父は システム管理者なので、家族の管理者の 数は 父だけ
    assert c.post(f"/api/members/{acc['dad']}/state", json={"active": False}).status_code == 400
    assert c.post(f"/api/members/{mom}/admin", json={"on": True}).status_code == 200
    assert m.post(f"/api/members/{jiro}/state", json={"active": False}).status_code == 200                 # 母も 管理者に なった
    assert acc["fam"].profile(jiro)["状態"] == "停止"
    assert m.post(f"/api/members/{mom}/admin", json={"on": False}).status_code == 200
    assert c.post(f"/api/members/{acc['dad']}/admin", json={"on": False}).status_code == 400                # システム管理者
    # 2家族目：管理者が 1人
    new = client(main)
    new.post("/api/register", json={**REG, "code": invite(c)})
    new.post("/api/me/pin", json={"new": "4321"})
    me = new.get("/api/session").json()["profile"]["id"]
    assert new.post(f"/api/members/{me}/admin", json={"on": False}).status_code == 400
    assert new.post(f"/api/members/{me}/state", json={"active": False}).status_code == 400
    _ = fam


def test_login_id_and_password_change(acc):
    """4・8. ログインID は 重ならない・パスワードが いる。パスワードを かえると ほかの 端末は ログアウト"""
    c, main = acc["c"], acc["main"]
    assert c.post("/api/family/login-id", json={"password": "x", "login_id": "nogami2"}).status_code == 403
    assert c.post("/api/family/login-id", json={"password": "password-1", "login_id": "otouto"}).status_code == 409
    assert c.post("/api/family/login-id", json={"password": "password-1", "login_id": "Ab"}).status_code == 400
    assert c.post("/api/family/login-id", json={"password": "password-1", "login_id": "nogami2"}).json()["login_id"] == "nogami2"
    other = client(main)
    assert login(other, lid="nogami2").status_code == 200
    assert c.post("/api/password", json={"old": "password-1", "new": "password-new"}).status_code == 200
    assert other.get("/api/session").status_code == 401 and c.get("/api/session").status_code == 200


def test_register_throttle(acc):
    """登録は ログイン不要 → まちがった コードが 続くと その 場所は 待たされる"""
    new = client(acc["main"])
    for _ in range(5):
        new.post("/api/register/check", json={"code": "nope"})
    assert new.post("/api/register/check", json={"code": "nope"}).status_code == 429


# ---------------------------------------------------------------------------
# 第2段階：Google 連携（Google との やりとりは 差しかえ。署名と 中身の 確認は 本物の Authlib で）
# ---------------------------------------------------------------------------
def loc(r):
    from urllib.parse import unquote_plus
    return unquote_plus(r.headers["location"])


@pytest.fixture()
def google(acc, monkeypatch):
    from urllib.parse import parse_qs, urlparse

    from authlib.jose import JsonWebKey, JsonWebToken
    from api import google_auth as G
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "cid.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "sec")
    monkeypatch.setenv("KZ_PUBLIC_URL", "http://localhost")
    key = JsonWebKey.generate_key("RSA", 2048, is_private=True, options={"kid": "k1"})
    monkeypatch.setattr(G, "fetch_jwks", lambda force=False: {"keys": [key.as_dict(is_private=False)]})
    who = {"sub": "g-111", "email": "a@example.com", "aud": "cid.apps.googleusercontent.com", "iss": "https://accounts.google.com"}

    def exchange(st, code, verifier):
        assert code == "ok-code" and verifier
        claims = {**who, "nonce": exchange.nonce, "iat": int(G.time.time()), "exp": int(G.time.time()) + 300}
        return {"id_token": JsonWebToken(["RS256"]).encode({"alg": "RS256", "kid": "k1"}, claims, key).decode()}
    monkeypatch.setattr(G, "exchange_code", exchange)

    def run(c, path):
        r = c.get(path, follow_redirects=False)
        assert r.status_code == 302, r.text
        q = parse_qs(urlparse(r.headers["location"]).query)
        assert q["code_challenge_method"] == ["S256"] and q["scope"] == ["openid email profile"]
        exchange.nonce = q["nonce"][0]
        return c.get("/api/auth/google/callback", params={"state": q["state"][0], "code": "ok-code"}, follow_redirects=False)
    return {**acc, "run": run, "who": who, "G": G}


def test_google_link_and_login(google):
    """11. 連携すると Google でも ID・パスワードでも 入れる。同じ アカウントを べつの 家族に つなげない。外すには パスワードか PIN"""
    c, main, run = google["c"], google["main"], google["run"]
    assert c.get("/api/auth/google/enabled").json()["enabled"] is True
    r = run(c, "/api/auth/google/link")
    assert "つなぎました" in loc(r)
    st = c.get("/api/auth/google/status").json()
    assert st["linked"][0]["email"] == "a@example.com"
    # Google で ログイン（新しい 端末）
    g = client(main)
    r = run(g, "/api/auth/google/start")
    assert loc(r).startswith("/who")
    assert g.get("/api/session").json()["family"]["name"] == "野上家"
    assert login(client(main)).status_code == 200                                  # ID・パスワードも そのまま
    # べつの 家族には つなげない
    other = client(main)
    other.post("/api/register", json={**REG, "code": invite(c)})
    other.post("/api/me/pin", json={"new": "4321"})
    r = run(other, "/api/auth/google/link")
    assert "ほかの 家族" in loc(r)
    # つながって いない Google では 入れない
    google["who"]["sub"] = "g-999"
    r = run(client(main), "/api/auth/google/start")
    assert loc(r).startswith("/login") and "つながって" in loc(r)
    # 外す：たしかめが いる
    lid = st["linked"][0]["id"]
    assert c.post("/api/auth/google/unlink", json={"id": lid}).status_code == 403
    assert c.post("/api/auth/google/unlink", json={"id": lid, "pin": "9999"}).status_code == 403
    assert c.post("/api/auth/google/unlink", json={"id": lid, "pin": "1234"}).status_code == 200
    assert c.get("/api/auth/google/status").json()["linked"] == []


def test_google_rejects_bad_flows(google):
    """state の ない・ちがう 呼び出し、ちがう nonce・aud の IDトークンは 通さない。家族の 管理者 以外は 連携できない"""
    c, main, G = google["c"], google["main"], google["G"]
    assert "べつの 画面" in loc(c.get("/api/auth/google/callback", params={"state": "x", "code": "ok-code"}, follow_redirects=False))
    google["who"]["aud"] = "someone-else"
    r = google["run"](client(main), "/api/auth/google/start")
    assert "確認が できません" in loc(r)
    k = client(main)
    login(k)
    k.post("/api/profile", json={"profile_id": google["kid"]})
    assert k.get("/api/auth/google/link", follow_redirects=False).status_code == 403
    _ = G


def test_google_hidden_without_settings(acc):
    c = acc["c"]
    assert c.get("/api/auth/google/enabled").json()["enabled"] is False
    assert c.get("/api/auth/google/start", follow_redirects=False).status_code == 404


# ---------------------------------------------------------------------------
# 改善メモ（認証まわり）の 受け入れ確認
# ---------------------------------------------------------------------------
def test_sysadmin_profile_is_protected(acc):
    """1. 家族の 管理者でも、システム管理者の PIN 再設定・停止・編集は できない。本人の PIN 変更は できる"""
    c, main = acc["c"], acc["main"]
    mom = c.post("/api/members", json={"name": "母", "kind": "大人", "pin": "1111"}).json()["member"]["id"]
    c.post(f"/api/members/{mom}/admin", json={"on": True})
    m = client(main)
    login(m)
    m.post("/api/profile", json={"profile_id": mom, "pin": "1111"})
    dad = acc["dad"]
    assert m.post(f"/api/members/{dad}/pin", json={"pin": "0000"}).status_code == 403
    assert m.post(f"/api/members/{dad}/state", json={"active": False}).status_code == 403
    assert m.patch(f"/api/members/{dad}", json={"name": "x"}).status_code == 403
    assert c.post("/api/me/pin", json={"old": "1234", "new": "5678"}).status_code == 200
    assert c.patch(f"/api/members/{dad}", json={"grade": "大人"}).status_code == 200            # 本人の 編集は できる


def test_child_with_role_cannot_admin(acc):
    """2. 子どもに まちがって 役割が 付いて いても、管理の 操作は できない"""
    fam, main = acc["fam"], acc["main"]
    fam.add_role(acc["kid"], "家族の管理者")
    fam.add_role(acc["kid"], "システム管理者")
    k = client(main)
    login(k)
    k.post("/api/profile", json={"profile_id": acc["kid"]})
    assert k.post("/api/members", json={"name": "z", "kind": "子ども"}).status_code == 403
    assert k.post("/api/invites", json={}).status_code == 403
    assert k.get("/api/devices").status_code == 403


def test_admin_without_pin_is_stopped(acc):
    """3. PIN の ない 管理者は、管理の 操作が 止まる。PIN を 決めたら できる"""
    c, main = acc["c"], acc["main"]
    new = client(main)
    assert new.post("/api/register", json={**REG, "code": invite(c)}).status_code == 200
    assert new.get("/api/family").status_code == 200                                       # 見るのは よい（はじめの 設定）
    assert new.post("/api/members", json={"name": "子", "kind": "子ども"}).status_code == 403
    assert new.post("/api/password", json={"old": "password-9", "new": "password-99"}).status_code == 403
    assert new.post("/api/family/login-id", json={"password": "password-9", "login_id": "abcde"}).status_code == 403
    assert new.post("/api/me/pin", json={"new": "4321"}).status_code == 200
    assert new.post("/api/members", json={"name": "子", "kind": "子ども"}).status_code == 200


def test_google_callback_rechecks_admin(google):
    """4. つなぐ とちゅうで 管理者で なくなったら、Google の 連携は できない"""
    from urllib.parse import parse_qs, urlparse
    c, fam = google["c"], google["fam"]
    mom = c.post("/api/members", json={"name": "母", "kind": "大人", "pin": "1111"}).json()["member"]["id"]
    c.post(f"/api/members/{mom}/admin", json={"on": True})
    m = client(google["main"])
    login(m)
    m.post("/api/profile", json={"profile_id": mom, "pin": "1111"})
    r = m.get("/api/auth/google/link", follow_redirects=False)
    q = parse_qs(urlparse(r.headers["location"]).query)
    c.post(f"/api/members/{mom}/admin", json={"on": False})                               # とちゅうで はずされた
    G = google["G"]
    G.exchange_code.nonce = q["nonce"][0]
    r = m.get("/api/auth/google/callback", params={"state": q["state"][0], "code": "ok-code"}, follow_redirects=False)
    assert "管理者だけ" in loc(r)
    assert c.get("/api/auth/google/status").json()["linked"] == []
    _ = fam


def test_register_not_blocked_by_others(acc):
    """5. よその 場所での 登録の ためしが 続いても、正しい 招待の 登録は 止まらない"""
    c, main = acc["c"], acc["main"]
    bad = client(main)
    for i in range(40):
        bad.post("/api/register/check", json={"code": "nope"}, headers={"x-forwarded-for": f"203.0.113.{i}"})
    good = client(main)
    r = good.post("/api/register", json={**REG, "code": invite(c)}, headers={"x-forwarded-for": "198.51.100.5"})
    assert r.status_code == 200, r.text


def test_last_admin_survives_concurrent_demotes(acc):
    """6. 2人の 管理者が 同時に おたがいを はずしても、0人には ならない"""
    import threading
    c, main, fam, db = acc["c"], acc["main"], acc["fam"], acc["db"]
    # 父（システム管理者）を 数に 入れない 家族で ためす：新しい 家族に 管理者を 2人
    a = client(main)
    a.post("/api/register", json={**REG, "code": invite(c)})
    a.post("/api/me/pin", json={"new": "4321"})
    me = a.get("/api/session").json()["profile"]["id"]
    b_id = a.post("/api/members", json={"name": "つま", "kind": "大人", "pin": "1357"}).json()["member"]["id"]
    a.post(f"/api/members/{b_id}/admin", json={"on": True})
    b = client(main)
    login(b, pw="password-9", lid="otouto2")
    b.post("/api/profile", json={"profile_id": b_id, "pin": "1357"})
    out = []
    t1 = threading.Thread(target=lambda: out.append(a.post(f"/api/members/{b_id}/admin", json={"on": False}).status_code))
    t2 = threading.Thread(target=lambda: out.append(b.post(f"/api/members/{me}/admin", json={"on": False}).status_code))
    t1.start(); t2.start(); t1.join(); t2.join()
    fam2 = db.Family(db.family_by_login("otouto2")["家族ID"])
    left = [p for p in fam2.profiles() if "家族の管理者" in fam2.roles(p["利用者ID"])]
    assert len(left) >= 1 and sorted(out).count(200) <= 1
    _ = fam
