"""オンライン対戦の 部屋（online.py）：観戦・招待・考え中など・へんじの 手・代打 の テスト。
python -m pytest tests/test_online_live.py"""
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from test_api import env  # noqa: E402,F401  （同じ 準備を 使う）


@pytest.fixture()
def ol(env):
    import online
    online._store.cache_clear()
    yield online
    online._store.cache_clear()


def life_room(ol, players=("たろう", "父", "はなこ")):
    rid, err = ol.act(players[0], {"op": "create", "game": "life"})
    assert rid and not err
    for p in players[1:]:
        assert ol.act(p, {"op": "join", "room": rid}) == (rid, "")
    room = ol._store()["rooms"][rid]
    room.update(status="play", moves=[], live={}, started=time.time())
    now = time.time()
    for p in players:
        ol.heartbeat(p)
        ol._store()["seen"][p] = now
    return rid, room


def test_watch_and_lobby(ol):
    rid, room = life_room(ol)
    assert ol.room_view(rid, "母") is None                       # 入る 前は 見えない
    assert any(r["id"] == rid for r in ol.lobby("母")["watch"])   # ロビーの「観戦できる 部屋」
    assert ol.act("母", {"op": "watch", "room": rid}) == (rid, "")
    v = ol.room_view(rid, "母")
    assert v and v["watching"] and v["watchers"] == ["母"]
    assert ol.room_view(rid, "たろう")["watching"] is False
    w = [r for r in ol.lobby("じろう")["watch"] if r["id"] == rid][0]
    assert w["watchers"] == 1
    # 観戦の 人は 手を 打てない・スタンプと 応援は できる
    _, err = ol.act("母", {"op": "move", "room": rid, "ply": 0, "d": {"k": "spin"}})
    assert err
    assert ol.act("母", {"op": "stamp", "room": rid, "s": "👍"}) == (rid, "")
    assert room["stamps"][-1]["by"] == "👀母"
    assert ol.act("母", {"op": "live", "room": rid, "cheer": 3}) == (rid, "")
    assert room["live"]["👀母"]["cheer"] == 3
    assert ol.act("母", {"op": "unwatch", "room": rid}) == (None, "")
    assert ol.room_view(rid, "母") is None


def test_mates_and_bulk_invite(ol):
    life_room(ol)
    assert set(ol.lobby("たろう")["mates"]) == {"父", "はなこ"}
    rid, _ = ol.act("たろう", {"op": "create", "game": "life"})
    ol.act("たろう", {"op": "invite", "room": rid, "names": ["父", "はなこ", "たろう", "父"]})
    room = ol._store()["rooms"][rid]
    assert room["invited"] == ["父", "はなこ"]                   # 自分・重なりは 入らない
    assert any(r["id"] == rid for r in ol.lobby("はなこ")["invites"])


def test_live_keys_are_typed(ol):
    rid, room = life_room(ol)
    ol.act("たろう", {"op": "live", "room": rid, "think": "q" * 50, "look": 2, "spin": 1})
    me = room["live"]["たろう"]
    assert me["think"] == "q" * 20 and me["look"] == 2 and me["spin"] == 1
    ol.act("たろう", {"op": "live", "room": rid, "seen": 12})
    assert me["seen"] == 12                                        # その 画面で 見おわった できごとの 数（つぎの ルーレットを 待つ ため）
    ol.act("たろう", {"op": "live", "room": rid, "look": "x", "spin": True})
    assert me["look"] is None and me["spin"] is None              # 型が ちがう ものは 入れない
    ol.act("たろう", {"op": "live", "room": rid, "think": "pick", "look": 1})
    ol.act("たろう", {"op": "move", "room": rid, "ply": 0, "d": {"k": "spin"}})
    assert me["think"] is None and me["look"] is None             # 手を 打ったら 消える


def test_free_moves_ignore_ply(ol):
    rid, room = life_room(ol)
    ol.act("たろう", {"op": "move", "room": rid, "ply": 0, "d": {"k": "spin"}})
    for k in ("reply", "bid", "qans"):                           # 古い ply でも 通る
        assert ol.act("父", {"op": "move", "room": rid, "ply": 0, "d": {"k": k}}) == (rid, "")
    _, err = ol.act("父", {"op": "move", "room": rid, "ply": 0, "d": {"k": "spin"}})
    assert err                                                    # ふつうの 手は 重なりを ことわる
    assert [m["d"]["k"] for m in room["moves"]] == ["spin", "reply", "bid", "qans"]


def test_proxy_takeover_only_when_away(ol):
    rid, room = life_room(ol)
    s = ol._store()
    # はなこが まだ いる → 代打は できない（自分の 手として 入る）
    ol.act("たろう", {"op": "move", "room": rid, "ply": 0, "d": {"k": "spin"}, "as": "はなこ"})
    assert room["moves"][-1]["by"] == "たろう" and "proxy" not in room["moves"][-1]
    # はなこが はなれて しばらく → ロボの 代打
    s["seen"]["はなこ"] = time.time() - ol.TAKEOVER_SEC - 5
    ol.act("たろう", {"op": "move", "room": rid, "ply": 1, "d": {"k": "spin"}, "as": "はなこ"})
    assert room["moves"][-1]["by"] == "はなこ" and room["moves"][-1]["proxy"] == "たろう"
    # 部屋に いない 人の 代わりは できない
    ol.act("たろう", {"op": "move", "room": rid, "ply": 2, "d": {"k": "spin"}, "as": "よその人"})
    assert room["moves"][-1]["by"] == "たろう"


def test_rules_version_on_start(ol):
    """はじめる・もう一回・つぎの 期の たびに ルールの 版（opts.rv）を 入れる（前から つづいて いる 回は 前の ルールの まま）"""
    rid, _ = ol.act("たろう", {"op": "create", "game": "life"})
    ol.act("父", {"op": "join", "room": rid})
    room = ol._store()["rooms"][rid]
    assert "rv" not in (room.get("opts") or {})
    ol.act("たろう", {"op": "start", "room": rid})
    assert room["status"] == "play" and room["opts"]["rv"] == ol.RULES_V >= 2
    room["status"], room["opts"] = "end", {"phase": 1}
    ol.act("たろう", {"op": "rematch", "room": rid})
    assert room["opts"] == {"phase": 1, "rv": ol.RULES_V}
    # 「読んだ！」は 順番に 関係ない 手（ほかの 人の 番でも 送れる）
    assert "ready" in ol.FREE_MOVES
