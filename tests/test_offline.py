"""オフライン対応：/sw.js・offline.js と、買い物リストの「1品ずつの 保存」（patch）の テスト。
python -m pytest tests/test_offline.py"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from test_api import env, kb  # noqa: E402,F401  （同じ 準備を 使う）


def items(c):
    return {r["ID"]: r for r in c.get("/api/kaimono/state").json()["data"]["items"]}


def send(c, *ops):
    r = c.post("/api/kaimono/state", json={"queue": list(ops)})
    assert r.status_code == 200, r.text
    return r.json()


def test_service_worker_and_head(kb):
    c, _ = kb
    r = c.get("/sw.js")
    assert r.status_code == 200 and "javascript" in r.headers["content-type"]
    assert r.headers.get("service-worker-allowed") == "/"
    assert c.get("/static/offline.js").status_code == 200
    page = c.get("/kaimono")
    assert '/static/offline.js' in page.text
    assert page.headers.get("x-kz-nocache") == "1"               # ログインの 画面は オフライン用に 残さない
    c.post("/api/kaimono/login", json={"password": "kakeibo-pass"})
    page = c.get("/kaimono")
    assert "x-kz-nocache" not in page.headers and "/static/offline.js" in page.text


def test_patch_keeps_other_changes(kb):
    c, _ = kb
    c.post("/api/kaimono/login", json={"password": "kakeibo-pass"})
    base = {"品名": "", "ジャンル": "野菜", "メモ": "", "店舗ID": "", "済": "", "登録日時": "2026-12-17 10:00", "優先": ""}
    send(c, {"id": "a1", "type": "patch", "table": "買い物", "add": [{**base, "ID": "i1", "品名": "にんじん"}, {**base, "ID": "i2", "品名": "たまねぎ"}]})
    assert set(items(c)) == {"i1", "i2"}
    # 父の スマホ（オフライン）：にんじんを「済」に。母の スマホ：たまねぎに メモ・牛乳を 追加
    send(c, {"id": "m1", "type": "patch", "table": "買い物", "up": {"i2": {"メモ": "3こ"}}, "add": [{**base, "ID": "i3", "品名": "牛乳"}]})
    send(c, {"id": "f1", "type": "patch", "table": "買い物", "up": {"i1": {"済": "1"}, "i2": {"優先": "1"}}})
    it = items(c)
    assert set(it) == {"i1", "i2", "i3"}                        # 牛乳は 消えない
    assert it["i1"]["済"] == "1" and it["i2"]["メモ"] == "3こ" and it["i2"]["優先"] == "1"   # 同じ 品の ちがう 列も 両方 残る
    # 消す・2回 届く・もう ない 行への 変更
    send(c, {"id": "f2", "type": "patch", "table": "買い物", "del": ["i1"]})
    send(c, {"id": "f2", "type": "patch", "table": "買い物", "del": ["i1"], "add": [{**base, "ID": "i9", "品名": "x"}]})   # 同じ ID → 1回だけ
    send(c, {"id": "f3", "type": "patch", "table": "買い物", "up": {"i1": {"済": ""}}})
    send(c, {"id": "f4", "type": "patch", "table": "買い物", "add": [{**base, "ID": "i3", "品名": "牛乳"}]})               # 同じ 行を もう一度
    it = items(c)
    assert set(it) == {"i2", "i3"} and list(items(c)).count("i3") == 1
    # 知らない 表・列は 入らない
    send(c, {"id": "x1", "type": "patch", "table": "記録", "add": [{"ID": "r1"}]})
    send(c, {"id": "x2", "type": "patch", "table": "買い物", "up": {"i2": {"へんな列": "z"}}})
    assert "へんな列" not in items(c)["i2"]


def test_patch_without_id_table(kb):
    c, _ = kb
    c.post("/api/kaimono/login", json={"password": "kakeibo-pass"})
    send(c, {"id": "g1", "type": "patch", "table": "買い物ジャンル", "add": [{"名前": "肉", "アイコン": "i:meat", "並び": "0"},
                                                                          {"名前": "魚", "アイコン": "i:fish", "並び": "1"}]})
    send(c, {"id": "g2", "type": "patch", "table": "買い物ジャンル", "up": {"魚": {"並び": "0"}, "肉": {"並び": "1"}}})
    g = {r["名前"]: r["並び"] for r in c.get("/api/kaimono/state").json()["data"]["genres"]}
    assert g == {"肉": "1", "魚": "0"}
