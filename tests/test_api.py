"""FastAPI の 土台の テスト（SQLite で 動かす）。 python -m pytest tests/test_api.py"""
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("KZ_SQLITE", str(tmp_path / "t.db"))
    monkeypatch.setenv("KZ_INSECURE_COOKIE", "1")
    monkeypatch.setenv("GEMINI_API_KEY", "test-dummy")       # AI を 使う ページを 開く ため（AI には 送らない）
    for k, f in (("KZ_PUSH_KEY_FILE", "vapid.pem"), ("KZ_PUSH_ADMIN_FILE", "push_admin.json"), ("KZ_PUSH_STATE_FILE", "push_state.json")):
        monkeypatch.setenv(k, str(tmp_path / f))             # 通知の 鍵などは テスト用の 場所に
    import importlib

    import sqlstore
    from api import config, db, security
    importlib.reload(config)
    sqlstore.configure(config.db_config())
    db.init()
    security.login_throttle._d.clear()
    security.pin_throttle._d.clear()
    from api import main
    importlib.reload(main)
    from fastapi.testclient import TestClient

    fam = db.create_family("野上家", "nogami", security.hash_secret("password-1"))
    dad = fam.add_profile("父", "大人", pin_hash=security.hash_secret("1234"))
    kid = fam.add_profile("たろう", "子ども", birthday="2017-05-08")
    fam.add_role(dad, "家族の管理者")
    other = db.create_family("弟の家", "otouto", security.hash_secret("password-2"))
    cousin = other.add_profile("いとこ", "子ども", birthday="2016-01-01")
    c = TestClient(main.app, base_url="http://localhost")
    c.headers["x-kyouzai"] = "1"
    return {"c": c, "db": db, "fam": fam, "dad": dad, "kid": kid, "cousin": cousin, "main": main, "config": config}


def login(c, pw="password-1", lid="Nogami"):
    return c.post("/api/login", json={"login_id": lid, "password": pw})


def test_login_and_session(env):
    c = env["c"]
    assert c.get("/api/session").status_code == 401
    assert login(c, pw="ちがう").status_code == 401
    r = login(c)
    assert r.status_code == 200
    assert "httponly" in r.headers["set-cookie"].lower()
    s = c.get("/api/session").json()
    assert s["family"]["name"] == "野上家" and s["profile"] is None
    names = [p["name"] for p in s["profiles"]]
    assert names == ["父", "たろう"]                 # ほかの 家族の 人は 出ない
    assert "誕生日" not in str(s)                     # 誕生日は 画面に 出さない


def test_header_required(env):
    c = env["c"]
    del c.headers["x-kyouzai"]
    assert login(c).status_code == 403


def test_throttle(env):
    c = env["c"]
    for _ in range(5):
        login(c, pw="x")
    assert login(c).status_code == 429               # 正しい パスワードでも 待たされる


def test_pin_and_family_wall(env):
    c = env["c"]
    login(c)
    assert c.get("/api/home").status_code == 409     # 利用者を 選ぶまで ホームは 出ない
    assert c.post("/api/profile", json={"profile_id": env["dad"], "pin": "0000"}).status_code == 403
    assert c.post("/api/profile", json={"profile_id": env["cousin"]}).status_code == 404   # ほかの 家族の 子
    assert c.post("/api/profile", json={"profile_id": env["dad"], "pin": "1234"}).status_code == 200
    assert c.get("/api/session").json()["roles"] == ["家族の管理者"]
    keys = [a["key"] for a in c.get("/api/home").json()["apps"]]
    assert "itpass" in keys
    assert "kakeibo" not in keys and "kaimono" not in keys   # 家計簿・買い物は 別の アプリ


def test_throttle_is_per_place(env):
    """よその 場所で まちがいが 続いても、家族の スマホは 入れる（アカウント全体は 30回で 止まる）"""
    c = env["c"]
    for _ in range(5):
        c.post("/api/login", json={"login_id": "nogami", "password": "x"}, headers={"x-forwarded-for": "203.0.113.9"})
    assert c.post("/api/login", json={"login_id": "nogami", "password": "password-1"}, headers={"x-forwarded-for": "203.0.113.9"}).status_code == 429
    assert c.post("/api/login", json={"login_id": "nogami", "password": "password-1"}, headers={"x-forwarded-for": "198.51.100.7"}).status_code == 200
    for i in range(30):
        c.post("/api/login", json={"login_id": "nogami", "password": "x"}, headers={"x-forwarded-for": f"192.0.2.{i}"})
    assert c.post("/api/login", json={"login_id": "nogami", "password": "password-1"}, headers={"x-forwarded-for": "198.51.100.8"}).status_code == 429


def test_devices_and_password_change(env):
    """大人は 端末を 見て 取り消せる。パスワードを かえると ほかの 端末は ログアウト"""
    from fastapi.testclient import TestClient
    c, main = env["c"], env["main"]
    other = TestClient(main.app, base_url="http://localhost", headers={"x-kyouzai": "1"})
    third = TestClient(main.app, base_url="http://localhost", headers={"x-kyouzai": "1"})
    for x in (c, other, third):
        assert login(x).status_code == 200
    c.post("/api/profile", json={"profile_id": env["dad"], "pin": "1234"})
    other.post("/api/profile", json={"profile_id": env["kid"]})
    assert other.get("/api/devices").status_code == 403                 # 子どもは 見られない
    ds = c.get("/api/devices").json()["devices"]
    assert len(ds) == 3 and sum(d["current"] for d in ds) == 1
    gone = next(d for d in ds if not d["current"])
    assert c.post("/api/devices/revoke", json={"id": gone["id"]}).json()["ok"]
    assert sum(x.get("/api/session").status_code == 401 for x in (other, third)) == 1
    assert c.post("/api/password", json={"old": "ちがう", "new": "new-pass-123"}).status_code == 403
    assert c.post("/api/password", json={"old": "password-1", "new": "short"}).status_code == 400
    assert c.post("/api/password", json={"old": "password-1", "new": "new-pass-123"}).json()["ok"]
    assert other.get("/api/session").status_code == 401 and third.get("/api/session").status_code == 401
    assert c.get("/api/session").status_code == 200                     # かえた 端末は そのまま
    assert len(c.get("/api/devices").json()["devices"]) == 1
    assert login(other).status_code == 401 and login(other, pw="new-pass-123").status_code == 200


def test_kid_home(env):
    c = env["c"]
    login(c)
    assert c.post("/api/profile", json={"profile_id": env["kid"]}).status_code == 200
    h = c.get("/api/home").json()
    keys = [a["key"] for a in h["apps"]]
    assert h["band"] == "小"
    assert "kakeibo" not in keys and "itpass" not in keys and "calc" in keys


def test_pin_idle(env):
    c, db, config = env["c"], env["db"], env["config"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["dad"], "pin": "1234"})
    old = db.now() - config.PIN_IDLE_SECONDS - 10
    db.run('UPDATE `端末` SET `最後に使った日時` = ?, `選んだ日時` = ?', [old, old])
    assert c.get("/api/session").json()["profile"] is None


def test_kyouzai_renew(env):
    c, db = env["c"], env["db"]
    login(c)
    old = db.now() - 15 * 86400                                    # 15日前に ログインした ことに する
    db.run('UPDATE `端末` SET `最後に使った日時` = ?, `期限` = ?', [old, old + 30 * 86400])
    r = c.get("/api/session")
    assert "kz_device=" in r.headers.get("set-cookie", "") and "Max-Age=2592000" in r.headers["set-cookie"]
    assert db.select("端末", "1 = 1", [])[0]["期限"] - db.now() > 29 * 86400
    db.run('UPDATE `端末` SET `期限` = ?', [db.now() - 1])          # 30日 すぎたら
    assert c.get("/api/session").status_code == 401                # もう一度 ログイン


def test_logout_revokes(env):
    c = env["c"]
    login(c)
    cookie = c.cookies.get("kz_device")
    c.post("/api/logout")
    c.cookies.set("kz_device", cookie)               # 古い クッキーを 持ち続けても
    assert c.get("/api/session").status_code == 401


def test_icons_head(env, tmp_path, monkeypatch):
    c, main = env["c"], env["main"]
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<head><!--kz-head--></head>", encoding="utf-8")
    monkeypatch.setattr(main.config, "DIST", dist)
    page = c.get("/login").text                      # 教材の ページは 教材の アイコン
    assert "/icons/kyouzai-180.png" in page and 'apple-mobile-web-app-title" content="教材"' in page
    assert "/icons/kyouzai-180.png" in c.get("/").text
    for g, name, start in (("kakeibo", "家計簿", "/kakeibo"), ("kaimono", "買い物", "/kaimono")):
        assert f"/icons/{g}-180.png" in c.get(start).text
        m = c.get(f"/manifest/{g}.webmanifest").json()
        assert m["name"] == name and m["start_url"] == start
    assert c.get("/manifest/kanji.webmanifest").status_code == 404
    for bad in ("/icons/..%2F..%2Fapi%2Fmain.py", "/assets/..%2F..%2Fapi%2Fmain.py"):
        assert "sqlstore" not in c.get(bad).text       # リポジトリの ファイルは 出さない


# ---------------------------------------------------------------------------
# 家計簿（教材とは 別の アプリ・別の パスワード）
# ---------------------------------------------------------------------------
@pytest.fixture()
def kb(env, monkeypatch):
    monkeypatch.setenv("KAKEIBO_PASSWORD", "kakeibo-pass")
    import kb_store
    kb_store._M["rows"].clear()
    from api import kaimono, kakeibo
    for m in (kakeibo, kaimono):
        m.AUTH.throttle._d.clear()
        m.AUTH.sessions.clear()
    return env["c"], kakeibo


def test_kakeibo_separate_login(kb):
    c, kakeibo = kb
    login(c)                                                    # 教材に ログイン しても
    assert c.get("/api/kakeibo/state").status_code == 401       # 家計簿には 入れない
    assert "パスワード" in c.get("/kakeibo").text and "/icons/kakeibo-180.png" in c.get("/kakeibo").text
    assert c.post("/api/kakeibo/login", json={"password": "password-1"}).status_code == 401   # 教材の パスワードでは 入れない
    assert c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"}).status_code == 200
    page = c.get("/kakeibo").text
    assert '/static/bridge.js" data-app="kakeibo"' in page and '<base href="/kakeibo/ui/">' in page
    assert c.get("/static/bridge.js").status_code == 200 and c.get("/kakeibo/ui/receipt.js").status_code == 200
    assert "sqlstore" not in c.get("/kakeibo/ui/..%2Fkb_store.py").text     # ほかの ファイルは 出さない
    # 決めた パスワードが あれば、そちらだけ
    kakeibo.set_password("new-password-9")
    c.cookies.clear()
    assert c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"}).status_code == 401
    assert c.post("/api/kakeibo/login", json={"password": "new-password-9"}).status_code == 200


def test_kakeibo_save_once(kb):
    c, _ = kb
    c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"})
    s = c.get("/api/kakeibo/state").json()
    assert s["data"]["records"] == [] and s["data"]["shopping"] is False
    assert any(x["名前"] == "食費" for x in s["data"]["cats"])
    op = {"id": "op1", "type": "add_record", "rec": {"ID": "r1", "日付": "2026-12-16", "種類": "支出", "金額": "1200", "カテゴリ": "食費", "メモ": "スーパー"}}
    r = c.post("/api/kakeibo/state", json={"queue": [op]}).json()
    assert "op1" in r["done"] and len(r["data"]["records"]) == 1
    r = c.post("/api/kakeibo/state", json={"queue": [op]}).json()   # 同じ 操作を もう一度 送っても
    assert len(r["data"]["records"]) == 1
    r = c.post("/api/kakeibo/state", json={"queue": [{"id": "op2", "type": "delete_record", "rid": "r1"}]}).json()
    assert r["data"]["records"] == []
    r = c.post("/api/kakeibo/state", json={"queue": [], "logout": "x"}).json()
    assert r["logged_out"] is True
    assert c.get("/api/kakeibo/state").status_code == 401


def test_kakei_shared_login_and_renew(kb):
    c, kakeibo = kb
    from api import db
    login(c)                                                                  # 教材に ログイン しても
    assert c.get("/api/kaimono/state").status_code == 401                     # 買い物には 入れない
    assert c.post("/api/kaimono/login", json={"password": "kakeibo-pass"}).status_code == 200
    # 買い物で 入れば、家計簿も そのまま 開ける（同じ 端末）
    assert '/static/bridge.js" data-app="kakeibo"' in c.get("/kakeibo").text
    assert c.get("/api/kakeibo/state").status_code == 200
    # 15日前に ログインした ことに する → 開くと 期限が「今から 30日」に のびる
    old = db.now() - 15 * 86400
    db.run('UPDATE `アプリの端末` SET `最後に使った日時` = ?, `期限` = ?', [old, old + 30 * 86400])
    r = c.get("/kakeibo")
    assert "kz_kakei=" in r.headers.get("set-cookie", "") and "Max-Age=2592000" in r.headers["set-cookie"]
    left = db.select("アプリの端末", "1 = 1", [])[0]["期限"] - db.now()
    assert left > 29 * 86400
    # パスワードを 決めると 両方 その パスワード
    kakeibo.set_password("new-password-9")
    c.cookies.clear()
    assert c.post("/api/kaimono/login", json={"password": "kakeibo-pass"}).status_code == 401
    assert c.post("/api/kaimono/login", json={"password": "new-password-9"}).status_code == 200
    # ログアウトは 両方から 出る
    c.post("/api/kaimono/state", json={"queue": [], "logout": "x"})
    assert c.get("/api/kakeibo/state").status_code == 401


def test_kaimono_save(kb):
    c, kakeibo = kb
    c.post("/api/kaimono/login", json={"password": "kakeibo-pass"})
    assert '/static/bridge.js" data-app="kaimono"' in c.get("/kaimono").text
    s = c.get("/api/kaimono/state").json()
    assert any(g["名前"] == "野菜" for g in s["data"]["genres"])
    row = {"ID": "i1", "品名": "牛乳", "ジャンル": "卵・乳製品", "済": ""}
    r = c.post("/api/kaimono/state", json={"queue": [{"id": "q1", "type": "save_table", "table": "買い物", "rows": [row]}]}).json()
    assert [x["品名"] for x in r["data"]["items"]] == ["牛乳"]
    r = c.post("/api/kaimono/state", json={"queue": [{"id": "q2", "type": "save_table", "table": "記録", "rows": []}]}).json()
    assert "q2" in r["done"]                                                  # 家計簿の 表は 書きかえない（受けとって 捨てる）
    assert c.get("/kaimono/ui/vendor/vue.global.prod.js").status_code == 200


# ---------------------------------------------------------------------------
# 教材の アプリ（kz_apps/〇〇.py）
# ---------------------------------------------------------------------------
def test_kyouzai_pages_run(env):
    c = env["c"]
    from api import kyouzai_pages
    assert c.get("/a/calc", follow_redirects=False).status_code == 303        # ログイン前は ログイン画面へ
    login(c)
    assert c.get("/a/calc", follow_redirects=False).headers["location"] == "/who?next=/a/calc"
    c.post("/api/profile", json={"profile_id": env["kid"]})
    page = c.get("/a/calc").text
    assert 'kz_bridge.js" data-key="calc"' in page and '<base href="/web/calc/">' in page
    assert c.get("/web/calc/kz.js").status_code == 200
    assert c.get("/web/calc/..%2F..%2Fapi%2Fmain.py").status_code == 404
    bad = {}
    for key in kyouzai_pages.PAGES:
        r = c.get(f"/api/a/{key}")
        if r.status_code != 200 or r.json().get("args") is None:
            bad[key] = (r.status_code, r.text[:300])
    assert not bad, bad


def test_calc_round_trip(env):
    c = env["c"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["kid"]})
    a = c.get("/api/a/calc").json()["args"]
    assert a["me"]["grade"].startswith("小")
    r = c.post("/api/a/calc", json={"value": {"type": "start", "grade": "小3", "course": "sansu", "unit": "__mix__", "nonce": "n1"}}).json()
    rep = r["args"]["reply"]
    assert rep["nonce"] == "n1" and len(rep["questions"]) == 10
    r = c.post("/api/a/calc", json={"value": {"type": "check", "id": rep["id"], "answers": ["1"] * 10, "nonce": "n2"}}).json()
    assert r["args"]["reply"]["nonce"] == "n2" and r["args"]["reply"]["n"] == 10
    rows = env["db"].run("SELECT `名前`, `点数` FROM `計算`", fetch=True)        # 記録は 今までの 表に、その人の 名前で
    assert rows and rows[0][0] == "たろう"


def test_online_two_people(env):
    """オンライン対戦：別の 家族の 子どうしで 同じ 部屋に 入れる（部屋は サーバーの メモリ）"""
    from fastapi.testclient import TestClient
    c1 = env["c"]
    login(c1)
    c1.post("/api/profile", json={"profile_id": env["kid"]})
    c2 = TestClient(env["main"].app, base_url="http://localhost")
    c2.headers["x-kyouzai"] = "1"
    login(c2, pw="password-2", lid="otouto")
    c2.post("/api/profile", json={"profile_id": env["cousin"]})
    a = c1.get("/api/a/online").json()["args"]
    assert a["me"] == "たろう" and a["room"] is None
    r = c1.post("/api/a/online", json={"value": {"op": "create", "game": "janken", "nonce": "o1"}}).json()["args"]
    rid = r["room"]["id"]
    r2 = c2.post("/api/a/online", json={"value": {"op": "join", "room": rid, "nonce": "o2"}}).json()["args"]
    names = lambda room: {p["name"] if isinstance(p, dict) else p for p in room["players"]}
    assert r2["room"]["id"] == rid and names(r2["room"]) == {"たろう", "いとこ"}
    assert "いとこ" in names(c1.get("/api/a/online").json()["args"]["room"])
    # 部屋は 1人 1つまで：別の 部屋を 作ると 前の 部屋から ぬける
    r3 = c2.post("/api/a/online", json={"value": {"op": "create", "game": "janken", "nonce": "o3"}}).json()["args"]
    rid2 = r3["room"]["id"]
    assert rid2 != rid
    mine = c2.post("/api/a/online", json={"value": {"op": "lobby", "nonce": "o4"}}).json()["args"]["lobby"]["mine"]
    assert [m["id"] for m in mine] == [rid2], "前の 部屋は 閉じた"
    assert names(c1.get("/api/a/online").json()["args"]["room"]) == {"たろう"}


def test_standalone_games(env):
    c = env["c"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["kid"]})
    for key, d in (("janken", "janken_app"), ("lottery", "lottery_app"), ("rapid", "rapid_app")):
        page = c.get(f"/a/{key}").text
        assert f'<base href="/web/{d}/">' in page and "/icons/kyouzai-180.png" in page
    assert c.get("/web/app_common/app.js").status_code == 200 and c.get("/web/amida/amida.js").status_code == 200
    assert c.post("/api/record", json={"sheet": "計算", "fields": {}}).status_code == 400      # ほかの 表には 書けない
    c.post("/api/record", json={"sheet": "連打", "fields": {"コース秒数": 10, "回数": 55, "回/秒": 5.5, "ランク": "スター", "名前": "にせもの"}})
    rows = c.get("/api/record?sheet=連打").json()["rows"]
    assert len(rows) == 1 and rows[0]["名前"] == "たろう" and rows[0]["回数"] == 55


def test_story_widget_page(env):
    """ストーリーモード：ページの 形（木）が 返り、ボタンを 押すと 画面が かわる"""
    c = env["c"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["kid"]})
    assert "/static/ui_render.js" in c.get("/a/story").text

    def buttons(n, out):
        if n["t"] == "button":
            out.append(n["key"])
        for ch in n.get("children", []):
            buttons(ch, out)
        return out
    t = c.get("/api/w/story").json()["tree"]
    assert "_story_quest" in buttons(t, [])
    t = c.post("/api/w/story", json={"click": "_story_quest"}).json()["tree"]
    assert "_story_tap_q_main" in buttons(t, [])
    t = c.post("/api/w/story", json={"click": "_story_head_back"}).json()["tree"]          # クエスト → ホーム
    assert "_story_quest" in buttons(t, []) and "_story_top" not in buttons(t, [])   # トップへは ページの 上の「トップにもどる」
    assert 'class="kz-back"' in c.get("/a/story").text


def test_page_admin_only_own_family(env):
    """記録の 画面で ぜんいんの 記録が 見えるのは、システム管理者と その 家族の 管理者 だけ（ほかの 家族の 管理者は 自分の 分だけ）"""
    from api import db, kyouzai_pages
    fam, dad = env["fam"], env["dad"]
    assert kyouzai_pages._is_page_admin(fam, fam.profile(dad)) is False      # システム管理者が いない 家族
    fam.add_role(dad, "システム管理者")
    assert kyouzai_pages._is_page_admin(fam, fam.profile(dad)) is True
    other = db.Family(db.family_by_login("otouto")["家族ID"])
    uncle = other.add_profile("おじ", "大人", pin_hash="")
    other.add_role(uncle, "家族の管理者")
    assert kyouzai_pages._is_page_admin(other, other.profile(uncle)) is False


def test_home_progress_and_version(env):
    """ホームの「今日の がんばり」（今日の 回数・何日 続けて いるか）と、ページの 版（/sw.js が 使う）"""
    c, main = env["c"], env["main"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["kid"]})
    assert c.get("/api/home").json()["progress"] == {"today": 0, "streak": 0}
    import history
    import sqlstore
    from datetime import date, timedelta
    cols = history.BASE_COLUMNS + history.SHEETS["計算"]
    for back, n in ((1, 2), (2, 1), (4, 1)):                     # 昨日・おととい（4日前は 続いて いない）
        d = (date.today() - timedelta(days=back)).isoformat()
        for i in range(n):
            sqlstore.insert("計算", cols, [{"日時": f"{d} 09:0{i}:00", "名前": "たろう", "点数": 80}])
    sqlstore.insert("漢字", history.BASE_COLUMNS + history.SHEETS["漢字"], [{"日時": f"{date.today().isoformat()} 07:00:00", "名前": "いとこ"}])
    assert c.get("/api/home").json()["progress"] == {"today": 0, "streak": 2}      # 今日 まだ → 昨日までの 2日
    sqlstore.insert("計算", cols, [{"日時": f"{date.today().isoformat()} 18:00:00", "名前": "たろう", "点数": 90}])
    assert c.get("/api/home").json()["progress"] == {"today": 1, "streak": 3}
    assert c.get("/").headers.get("x-kz-ver") == main.BOOT
    assert "x-kz-ver" not in c.get("/api/home").headers


def test_name_spacing_same_person(env):
    """利用者の 名前が「のがみ　まさき」でも、記録の 名前が「のがみまさき」「のがみ まさき」なら 同じ 人の 記録
    （ログインは すき間が あっても なくても 通る ので、前の 記録は いろいろな 書き方で 入って いる）"""
    import history
    import kzctx
    import sqlstore
    import story_profile
    from datetime import date
    c, fam = env["c"], env["fam"]
    me = fam.add_profile("のがみ　まさき", "子ども", birthday="2015-04-01")
    login(c)
    c.post("/api/profile", json={"profile_id": me})
    assert kzctx.same_name("のがみまさき", "のがみ　まさき") and kzctx.same_name("ノガミ マサキ", "ﾉｶﾞﾐ　ﾏｻｷ")
    assert not kzctx.same_name("のがみまさき", "のがみたろう") and not kzctx.same_name("", "")
    # 連打（/api/record）：前の 書き方の 記録も 自分の 記録
    rcols = history.BASE_COLUMNS + history.SHEETS["連打"]
    sqlstore.insert("連打", rcols, [{"日時": "2026-12-01 10:00:00", "名前": "のがみまさき", "コース秒数": 10, "回数": 40},
                                  {"日時": "2026-12-02 10:00:00", "名前": "のがみ まさき", "コース秒数": 10, "回数": 50},
                                  {"日時": "2026-12-03 10:00:00", "名前": "のがみたろう", "コース秒数": 10, "回数": 99}])
    assert sorted(r["回数"] for r in c.get("/api/record?sheet=連打").json()["rows"]) == [40, 50]
    # ホームの「今日の がんばり」
    sqlstore.insert("計算", history.BASE_COLUMNS + history.SHEETS["計算"],
                    [{"日時": f"{date.today().isoformat()} 08:00:00", "名前": "のがみ まさき", "点数": 70}])
    assert c.get("/api/home").json()["progress"]["today"] == 1
    # ストーリーの セーブ：前の 書き方の 名前の セーブを 読み、同じ 行に 上書き（行を ふやさない）
    sqlstore.upsert(story_profile.SHEET, story_profile.HEADER, "名前",
                    {"名前": "のがみまさき", "データ": '{"money": 777}', "更新日時": "2026-12-01 00:00:00"})
    prof = story_profile.load_profile("のがみ　まさき")
    assert prof["money"] == 777
    prof["money"] = 778
    story_profile.save_profile("のがみ　まさき", prof)
    rows = sqlstore.rows(story_profile.SHEET, story_profile.HEADER)
    assert [r["名前"] for r in rows] == ["のがみまさき"] and '"money":778' in rows[0]["データ"]


def test_records_are_split_by_family(env):
    """別の 家族に 同じ 名前の 子が いても、記録は まざらない（家族ID・利用者ID で 分ける）"""
    other = env["db"].Family(env["db"].family_by_login("otouto")["家族ID"])
    taro2 = other.add_profile("たろう", "子ども", birthday="2017-01-01")
    from fastapi.testclient import TestClient
    c1, c2 = env["c"], TestClient(env["main"].app, base_url="http://localhost")
    c2.headers["x-kyouzai"] = "1"
    login(c1)
    c1.post("/api/profile", json={"profile_id": env["kid"]})
    login(c2, pw="password-2", lid="otouto")
    c2.post("/api/profile", json={"profile_id": taro2})
    assert c1.post("/api/record", json={"sheet": "連打", "fields": {"回数": 11}}).json()["ok"]
    assert c2.post("/api/record", json={"sheet": "連打", "fields": {"回数": 22}}).json()["ok"]
    a = c1.get("/api/record", params={"sheet": "連打"}).json()["rows"]
    b = c2.get("/api/record", params={"sheet": "連打"}).json()["rows"]
    assert [r["回数"] for r in a] == [11] and [r["回数"] for r in b] == [22]
    assert a[0]["利用者ID"] == env["kid"] and b[0]["利用者ID"] == taro2
    # 前の 記録（ID なし・名前だけ）は、ほかの 家族に 同じ 名前の 人が いると だれの ものか わからない → どちらにも 見せない
    # （scripts/backfill_owner_ids.py で 持ち主を つけて から 見える）
    import history, kzctx
    history.sqlstore.insert("連打", history.columns("連打"), [{"日時": "2026-01-01 10:00:00", "名前": "たろう", "回数": 5}])
    assert sorted(r["回数"] for r in c1.get("/api/record", params={"sheet": "連打"}).json()["rows"]) == [11]
    assert sorted(r["回数"] for r in c2.get("/api/record", params={"sheet": "連打"}).json()["rows"]) == [22]
    fam_id = env["db"].family_by_login("nogami")["家族ID"]
    with kzctx.using(kzctx.Ctx(name="たろう", family=fam_id, profile=env["kid"])):
        assert sorted(r["回数"] for r in kzctx.family_rows(history.read_history("連打"))) == [5, 11]


def test_kakeibo_row_level_saves(kb):
    """家族が 同時に 直しても、ほかの 人の 変更が 消えない（変えた 行だけ 当てる）・カテゴリの 名前を かえると 記録も"""
    c, _ = kb
    c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"})
    post = lambda *ops: c.post("/api/kakeibo/state", json={"queue": list(ops)}).json()
    t = lambda i, n, m: {"ID": i, "名前": n, "目安": m}
    r = post({"id": "a1", "type": "save_table", "table": "積立", "rows": [t("t1", "旅行", "1000")], "base": []})
    base = r["data"]["tsumi"]
    # 2つの スマホが 同じ 表から それぞれ 直す
    post({"id": "a2", "type": "save_table", "table": "積立", "rows": base + [t("t2", "車", "2000")], "base": base})
    r = post({"id": "a3", "type": "save_table", "table": "積立", "rows": [t("t1", "旅行", "5000")], "base": base})
    got = {x["ID"]: x for x in r["data"]["tsumi"]}
    assert set(got) == {"t1", "t2"} and got["t1"]["目安"] == "5000"       # 車も 残る
    # 予算：ほかの 人が 足した カテゴリの 予算は 消さない
    post({"id": "b1", "type": "save_budgets", "rows": [{"カテゴリ": "食費", "予算": 30000}], "base": []})
    r = post({"id": "b2", "type": "save_budgets", "rows": [{"カテゴリ": "日用品", "予算": 5000}], "base": []})
    assert {x["カテゴリ"] for x in r["data"]["budgets"]} == {"食費", "日用品"}
    # カテゴリの 名前を かえる → 記録・予算も
    post({"id": "c1", "type": "add_record", "rec": {"ID": "r1", "日付": "2026-12-16", "種類": "支出", "金額": "800", "カテゴリ": "食費", "メモ": ""}})
    cats = c.get("/api/kakeibo/state").json()["data"]["cats"]
    rows = [{**x, "名前": "食べ物"} if x["名前"] == "食費" else x for x in cats]
    r = post({"id": "c2", "type": "save_cats", "rows": rows, "base": cats, "renames": [{"種類": "支出", "from": "食費", "to": "食べ物"}]})
    assert "error" not in r, r.get("error")
    names = [x["名前"] for x in r["data"]["cats"]]
    assert "食べ物" in names and "食費" not in names and len(names) == len(cats)
    assert r["data"]["records"][0]["カテゴリ"] == "食べ物"
    assert "食べ物" in {x["カテゴリ"] for x in r["data"]["budgets"]}
    # へんな 値は 入れない（金額が 数でない）
    r = post({"id": "d1", "type": "add_record", "rec": {"ID": "r2", "日付": "2026-12-16", "種類": "支出", "金額": "abc", "カテゴリ": "食べ物"}})
    assert r.get("error") and len(r["data"]["records"]) == 1
    # 記録を 直す・消すは 1行ずつ
    rec = {**r["data"]["records"][0], "金額": "900"}
    r = post({"id": "e1", "type": "update_records", "rows": [rec, {**rec, "ID": "gone"}], "add": [], "del": []})
    assert [x["金額"] for x in r["data"]["records"]] == ["900"]


def test_kakei_password_change_logs_out_others(kb):
    from fastapi.testclient import TestClient
    c, kakeibo = kb
    from api import main
    other = TestClient(main.app, base_url="http://localhost", headers={"x-kyouzai": "1"})
    for x in (c, other):
        assert x.post("/api/kakeibo/login", json={"password": "kakeibo-pass"}).status_code == 200
    ds = c.get("/api/kakeibo/devices").json()["devices"]
    assert len(ds) == 2 and sum(d["current"] for d in ds) == 1
    assert c.post("/api/kakeibo/password", json={"old": "x", "new": "kakei-new-99"}).status_code == 403
    assert c.post("/api/kakeibo/password", json={"old": "kakeibo-pass", "new": "kakei-new-99"}).json()["ok"]
    assert other.get("/api/kaimono/state").status_code == 401 and c.get("/api/kaimono/state").status_code == 200
    assert other.post("/api/kakeibo/login", json={"password": "kakei-new-99"}).status_code == 200
    me = next(d for d in c.get("/api/kakeibo/devices").json()["devices"] if not d["current"])
    assert c.post("/api/kakeibo/devices/revoke", json={"id": me["id"]}).json()["self"] is False
    assert other.get("/api/kakeibo/state").status_code == 401


def test_kakeibo_resend_after_restart_is_not_doubled(kb):
    """返事が とどかずに 同じ 操作が また 来ても（サーバーが 起動しなおした あとでも）2回 当てない。知らない 操作は エラーに"""
    import opslog
    c, kakeibo = kb
    c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"})
    op = {"id": "op-x1", "type": "add_record", "rec": {"日付": "2026-12-16", "種類": "支出", "金額": "300", "カテゴリ": "食費", "メモ": ""}}
    c.post("/api/kakeibo/state", json={"queue": [op]})
    kakeibo.AUTH.sessions.clear()                    # 起動しなおし（メモリの「済み」が 消える）
    opslog._mem.clear()
    c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"})
    r = c.post("/api/kakeibo/state", json={"queue": [op]}).json()
    assert len(r["data"]["records"]) == 1 and "op-x1" in r["done"]
    r = c.post("/api/kakeibo/state", json={"queue": [{"id": "op-x2", "type": "なにか"}, {**op, "id": "op-x3"}]}).json()
    assert "知らない" in r["error"] and len(r["data"]["records"]) == 2       # 知らない 操作で 後ろが 止まらない
