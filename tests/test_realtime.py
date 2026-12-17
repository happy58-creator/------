"""常時接続（realtime/server.js と api/realtime.py）の テスト。python -m pytest tests/test_realtime.py
Node が ない ところでは、Node を 使う テストだけ 飛ばす。"""
import json
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from test_api import env, kb, login  # noqa: E402,F401  （同じ 準備を 使う）

NODE = shutil.which("node")
need_node = pytest.mark.skipif(not NODE, reason="Node が ない")


@pytest.fixture()
def rt_secret(tmp_path, monkeypatch):
    f = tmp_path / "rt_secret"
    f.write_text("s" * 64)
    monkeypatch.setenv("KZ_RT_SECRET_FILE", str(f))
    from api import realtime
    monkeypatch.setattr(realtime, "_secret", None)
    return f


@need_node
def test_ticket_is_understood_by_node(rt_secret):
    from api import realtime
    t = realtime.ticket("u1", ["online"])
    js = (f"const s=require({json.dumps(str(ROOT / 'realtime/server.js'))});"
          f"const p=s.verifyTicket({json.dumps(t)}, {json.dumps('s' * 64)});"
          f"const bad=s.verifyTicket({json.dumps(t)}, {json.dumps('x' * 64)});"
          "console.log(JSON.stringify({u:p&&p.u, top:p&&p.top, bad}))")
    out = json.loads(subprocess.check_output([NODE, "-e", js], text=True))
    assert out == {"u": "u1", "top": ["online"], "bad": None}


def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


@need_node
def test_publish_reaches_browser(rt_secret, monkeypatch):
    """FastAPI の publish → Node → 画面（WebSocket）まで 届く"""
    from api import realtime
    port = _free_port()
    srv = subprocess.Popen([NODE, str(ROOT / "realtime/server.js")], env={"KZ_RT_PORT": str(port), "KZ_RT_SECRET_FILE": str(rt_secret),
                                                                         "PATH": "/usr/bin:/bin"})
    try:
        for _ in range(50):
            try:
                socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        t = realtime.ticket("u1", ["kb"])
        client = subprocess.Popen([NODE, "-e", f"""
const ws = new WebSocket("ws://127.0.0.1:{port}/rt/?t={t}");
ws.onopen = () => ws.send(JSON.stringify({{sub: ["kb"]}}));
ws.onmessage = (e) => {{ const m = JSON.parse(e.data); if (m.sub) console.log("READY"); if (m.ev) {{ console.log("EV " + m.ev + " " + m.by); process.exit(0); }} }};
setTimeout(() => process.exit(2), 5000);
"""], stdout=subprocess.PIPE, text=True)
        assert client.stdout.readline().strip() == "READY"
        monkeypatch.setattr(realtime, "RT_URL", f"http://127.0.0.1:{port}")
        monkeypatch.delenv("KZ_RT_OFF", raising=False)
        realtime.publish("kb", by="dev1")
        assert client.stdout.readline().strip() == "EV kb dev1"
        assert client.wait(5) == 0
    finally:
        srv.terminate()
        srv.wait(5)


def test_publish_without_node_is_quiet(monkeypatch):
    """Node が 止まって いても 何も こわれない（画面は 見に くる 形で 動く）"""
    from api import realtime
    monkeypatch.setattr(realtime, "RT_URL", f"http://127.0.0.1:{_free_port()}")
    realtime.publish("kb")
    realtime.publish("", "")
    time.sleep(0.2)


def test_ticket_endpoint_needs_login(env, rt_secret):
    c = env["c"]
    assert c.get("/api/rt/ticket?app=kyouzai").status_code == 401
    login(c)
    assert c.get("/api/rt/ticket?app=kyouzai").status_code == 409          # 人を えらぶ まえ
    c.post("/api/profile", json={"profile_id": env["kid"]})
    r = c.get("/api/rt/ticket?app=kyouzai").json()
    assert r["path"] == "/rt/" and r["ticket"].count(".") == 1
    body = json.loads(__import__("base64").urlsafe_b64decode(r["ticket"].split(".")[0] + "=="))
    assert body["top"] == ["online"] and body["exp"] > time.time()
    assert c.get("/api/rt/ticket?app=kakeibo").status_code == 401         # 家計簿は 別の ログイン
    assert c.get("/api/rt/ticket?app=other").status_code == 404


def test_kakeibo_save_publishes(kb, rt_secret, monkeypatch):
    c, kakeibo = kb
    from api import realtime
    sent = []
    monkeypatch.setattr(realtime, "publish", lambda *t, by="": sent.append((t, by)))
    c.post("/api/kakeibo/login", json={"password": "kakeibo-pass"})
    assert c.get("/api/rt/ticket?app=kakeibo").status_code == 200
    c.post("/api/kakeibo/state", json={"queue": []})
    assert sent == []                                                     # 何も 保存 しない ときは 知らせない
    rec = {"ID": "r1", "日付": "2026-12-17", "種類": "支出", "カテゴリ": "食費", "金額": 100, "支払": "現金", "メモ": ""}
    c.post("/api/kakeibo/state", json={"queue": [{"id": "q1", "type": "add_record", "rec": rec}]}, headers={"x-kz-client": "phone-1"})
    assert sent == [(("kb",), "phone-1")]


def test_online_moves_publish(env, monkeypatch):
    import kzctx
    sent = []
    monkeypatch.setattr(kzctx, "publisher", lambda *t, by="": sent.append((t, by)))
    c = env["c"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["kid"]})
    r = c.post("/api/a/online", json={"value": {"op": "create", "game": "janken", "nonce": "o1"}}, headers={"x-kz-client": "tab-1"}).json()
    rid = r["args"]["room"]["id"]
    assert sent == [((f"online:room:{rid}", "online:lobby"), "tab-1")]
    sent.clear()
    c.post("/api/a/online", json={"value": {"op": "stamp", "room": rid, "s": "👍", "nonce": "o2"}})
    assert sent and sent[0][0] == (f"online:room:{rid}", "")             # 部屋の 中だけの 操作は ロビーに 知らせない
    page = c.get("/a/online").text
    assert "/static/rt.js" in page and 'data-rt="online"' in page
    assert "/static/rt.js" not in c.get("/a/calc").text                     # ほかの アプリは 常時接続を 使わない
