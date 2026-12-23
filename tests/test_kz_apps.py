"""教材の アプリ（kz_apps/〇〇.py）に、画面と 同じ たのみごとを 送って 確かめる（AI は 使わない ものだけ）。
python -m pytest tests/test_kz_apps.py"""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from test_api import env, login  # noqa: E402,F401  （同じ 準備を 使う）


@pytest.fixture()
def kid(env):
    c = env["c"]
    login(c)
    c.post("/api/profile", json={"profile_id": env["kid"]})
    return env


def ask(c, key, value):
    r = c.post(f"/api/a/{key}", json={"value": value})
    assert r.status_code == 200, r.text[:300]
    return r.json()


def rows_of(env, table):
    return env["db"].run(f"SELECT * FROM `{table}`", fetch=True)


def test_no_streamlit_anywhere():
    """Streamlit は どこからも 読まない（ふりを する 部品も ない）"""
    import importlib
    for name in ("common", "auth", "history", "datastore", "exam_page", "online", "js_page", "story_ui", "story_guide",
                 "story_battle", "story_inventory", "web_games"):
        importlib.import_module(name)
    for f in ("calc", "kokugo", "english", "speaking", "kanji", "typing_app", "programming", "itpass", "fe", "seiseki",
              "chess", "boards", "cards", "online_page"):
        importlib.import_module("kz_apps." + f)
    assert "streamlit" not in sys.modules
    for p in list(ROOT.glob("*.py")) + list((ROOT / "kz_apps").glob("*.py")) + list((ROOT / "api").glob("*.py")):
        text = p.read_text(encoding="utf-8")
        assert "import streamlit" not in text and "from streamlit" not in text, p


def test_kanji_start_and_done(kid):
    c = kid["c"]
    r = ask(c, "kanji", {"type": "start", "grade": 1, "kind": "new", "nonce": "k1"})["args"]["reply"]
    assert r["nonce"] == "k1" and len(r["kanjis"]) == 10
    results = [{"ch": k["c"], "points": 10, "misses": 0, "hints": 0, "strokes": 3} for k in r["kanjis"]]
    r = ask(c, "kanji", {"type": "done", "grade": 1, "mode": list(__import__("kz_apps.kanji", fromlist=["MODES"]).MODES)[0],
                         "level": list(__import__("kz_apps.kanji", fromlist=["LEVEL_TOL"]).LEVEL_TOL)[0],
                         "results": results, "run": "r1", "nonce": "k2"})["args"]["reply"]
    assert r["score"] == 100 and r["good"] == 10 and r["pdf"]
    assert [x[0] for x in kid["db"].run("SELECT `名前` FROM `漢字`", fetch=True)] == ["たろう"]
    # 同じ nonce は 2回 受けない（返事は 前の まま）
    again = ask(c, "kanji", {"type": "done", "results": [], "run": "r1", "nonce": "k2"})["args"]["reply"]
    assert again["score"] == 100 and len(rows_of(kid, "漢字")) == 1


def test_typing_done_and_unlock(kid):
    c = kid["c"]
    from kz_apps import typing_app as T
    level = list(T.LEVEL_TARGET)[0]
    res = {"total": 10, "perfect": 9, "missedQuestions": 1, "kpm": 120, "time": T.SECRET_TIME_LIMIT - 1, "details": [{"text": "あ", "miss": 0}], "rank": "S"}
    r = ask(c, "typing", {"type": "typing_done", "level": level, "mode": "ふつう", "theme": "どうぶつ", "result": res, "run": "t1", "nonce": "t1"})
    assert r["args"]["reply"]["unlocked"] is True and r["args"]["unlocked"] is True       # 解放が 画面にも すぐ 出る
    assert rows_of(kid, "タイピング")


def test_english_kokugo_programming_logs(kid):
    c = kid["c"]
    from kz_apps import english as E
    course = list(E.COURSES)[0]
    d = list(E.COURSES[course]["dirs"])[0]
    rows = [["q", "a", "a", True]] * 10
    assert ask(c, "english", {"type": "log", "course": course, "dir": d, "level": list(E.LEVELS)[0], "rows": rows, "run": "e1", "nonce": "e1"})["args"]["reply"]["pdf"]
    assert ask(c, "kokugo", {"type": "done", "rows": rows, "score": 80, "theme": "うみ", "run": "j1", "nonce": "j1"})["args"]["reply"]["pdf"]
    assert ask(c, "programming", {"type": "log", "lang": "Python", "level": "x", "rows": rows[:5], "run": "p1", "nonce": "p1"})["args"]["reply"]["pdf"]
    assert rows_of(kid, "英語") and rows_of(kid, "国語") and rows_of(kid, "プログラミング")
    # 学んだ ✓（国語）は 次の 画面に すぐ 出る
    a = ask(c, "kokugo", {"type": "learned", "uid": "lec_test", "title": "テスト", "nonce": "j2"})["args"]
    assert "lec_test" in a["learned"]


def test_exam_log_memo_report(kid):
    c = kid["c"]
    a = c.get("/api/a/itpass").json()["args"]
    assert a["user"] == "たろう" and a["acked"] == []
    log = {"type": "log", "mode": "mini", "title": "ミニ模試", "total": 70, "c": 7, "n": 10, "secs": 300, "pass": True,
           "key": "itp-1", "rows": [["q1", 1, 10]], "nonce": "x1"}
    a = ask(c, "itpass", log)["args"]
    assert "x1" in a["acked"] and a["stats"]                          # 保存できたら すぐ「受けとった」に なる
    a = ask(c, "itpass", {**log, "nonce": "x2"})["args"]               # 送りなおし：2回は 記録しない
    assert "x2" in a["acked"] and len(rows_of(kid, "ITパスポート")) == 1
    a = ask(c, "itpass", {"type": "memo", "data": {"star": ["q1"]}, "nonce": "x3"})["args"]
    assert a["memo"]["data"] == {"star": ["q1"]}
    ask(c, "itpass", {"type": "report", "id": "q1", "what": "答えが ちがう", "note": "", "nonce": "x4"})
    assert c.get("/api/a/fe").json()["args"]["user"] == "たろう"


def test_history_load_and_pdf(kid):
    c = kid["c"]
    ask(c, "calc", {"type": "start", "grade": "小3", "course": "sansu", "unit": "__mix__", "nonce": "c1"})
    sid = c.get("/api/a/calc").json()["args"]["reply"]["id"]
    ask(c, "calc", {"type": "check", "id": sid, "answers": ["1"] * 10, "nonce": "c2"})
    a = c.get("/api/a/history").json()["args"]
    assert a["me"] == "たろう" and a["admin"] is False and "ログイン" not in a["sheets"]
    r = ask(c, "history", {"type": "load", "sheet": "計算", "nonce": "h1"})["args"]["reply"]
    assert len(r["rows"]) == 1 and r["rows"][0]["名前"] == "たろう"
    r = ask(c, "history", {"type": "pdf", "sheet": "計算", "i": 0, "nonce": "h2"})["args"]["reply"]
    assert r.get("pdf")
    assert "error" in ask(c, "history", {"type": "load", "sheet": "ログイン", "nonce": "h3"})["args"]["reply"]   # 管理者だけの 表


def test_games_record_once(kid):
    c = kid["c"]
    r = c.post("/api/a/chess", json={"value": {"type": "game_over", "id": "g1", "mode": "CPU", "level": "ふつう", "result": "勝ち", "moves": 30}}).json()
    assert r["notices"] and r["notices"][0]["kind"] == "success"
    c.post("/api/a/chess", json={"value": {"type": "game_over", "id": "g1", "mode": "CPU", "level": "ふつう", "result": "勝ち", "moves": 30}})
    assert len(rows_of(kid, "チェス")) == 1
    c.post("/api/a/boards", json={"value": {"type": "game_over", "id": "b1", "game": "オセロ", "mode": "CPU", "level": "1", "result": "勝ち", "moves": 60}})
    c.post("/api/a/cards", json={"value": {"type": "game_over", "id": "d1", "game": "ババ抜き", "players": 3, "result": "1位"}})
    assert rows_of(kid, "ボードゲーム") and rows_of(kid, "トランプ")


def test_people_are_separate(kid):
    """同じ 端末でも、人が ちがえば 状態（作った 問題など）は 別"""
    c, env = kid["c"], kid
    ask(c, "calc", {"type": "start", "grade": "小3", "course": "sansu", "unit": "__mix__", "nonce": "s1"})
    sid = c.get("/api/a/calc").json()["args"]["reply"]["id"]
    c.post("/api/profile", json={"profile_id": env["dad"], "pin": "1234"})
    r = ask(c, "calc", {"type": "check", "id": sid, "answers": ["1"] * 10, "nonce": "s2"})["args"]["reply"]
    assert "error" in r                                               # 父の 状態には その 問題は ない


def test_story_quest_flow(kid):
    """ストーリー：クエスト → 本編 → 難易度 → 出発 で 戦闘の 画面（部品）が 出る"""
    c = kid["c"]

    def walk(n, out):
        out.append(n)
        for ch in n.get("children", []):
            walk(ch, out)
        return out

    def keys(t):
        return [n["key"] for n in walk(t, []) if n["t"] == "button"]

    c.get("/api/w/story")
    c.post("/api/w/story", json={"click": "_story_quest"})
    c.post("/api/w/story", json={"click": "_story_tap_q_main"})
    t = c.post("/api/w/story", json={"click": "_story_mode_main_easy"}).json()["tree"]
    assert "_story_go" in keys(t)
    t = c.post("/api/w/story", json={"click": "_story_go"}).json()["tree"]                    # 出発 → 戦闘
    comps = [n for n in walk(t, []) if n["t"] == "component"]
    assert comps and comps[0]["name"] == "story_battle" and comps[0]["dir"] == "story"
    assert comps[0]["args"]                                                                   # 戦闘の 画面に わたす もの


def test_history_summary(kid):
    """せいせきの履歴の まとめ：アプリごとの 回数・ベスト・勝ち数と、日ごとの 回数（自分の 分だけ）"""
    import history
    import sqlstore
    from datetime import date
    c, today = kid["c"], date.today().isoformat()
    cols = history.BASE_COLUMNS + history.SHEETS["計算"]
    for t, sc in (("09:00", 60), ("10:00", 90), ("08:00", 70)):          # 記録した 順が ばらばらでも 時刻で ならべる
        sqlstore.insert("計算", cols, [{"日時": f"{today} {t}:00", "名前": "たろう", "コース": "5年", "計算": "割合", "点数": sc}])
    sqlstore.insert("計算", cols, [{"日時": f"{today} 11:00:00", "名前": "いとこ", "点数": 100}])
    sqlstore.insert("チェス", history.BASE_COLUMNS + history.SHEETS["チェス"], [{"日時": f"{today} 12:00:00", "名前": "たろう", "結果": "勝ち"}])
    ask(c, "history", None)
    r = ask(c, "history", {"type": "summary", "name": "", "nonce": "n1"})["args"]["reply"]["summary"]
    assert r["name"] == "たろう"                                         # 管理者で なければ 自分の 分だけ
    it = {x["sheet"]: x for x in r["items"]}
    assert it["計算"]["count"] == 3 and it["計算"]["best"] == 90 and it["計算"]["lastScore"] == 90 and it["計算"]["recent"] == [70, 60, 90]
    assert it["チェス"]["wins"] == 1 and it["チェス"]["games"] == 1 and not it["チェス"]["study"]
    assert r["days"][today] == [4, 3]                                     # ぜんぶ 4回・べんきょう 3回
    v = ask(c, "history", {"type": "load", "sheet": "計算", "nonce": "n2"})["args"]["reply"]
    assert v["view"]["score"] == "点数" and all(x["名前"] == "たろう" for x in v["rows"])


def test_history_old_dates(kid):
    """引っこし前（スプレッドシート）の 記録の 日時「2026/10/12 9:05:00」「10/14/2026」なども、ふつうの 形で 読む"""
    import history
    import sqlstore
    c = kid["c"]
    cols = history.BASE_COLUMNS + history.SHEETS["計算"]
    sqlstore.insert("計算", cols, [{"日時": "2026/10/12 9:05:00", "名前": "たろう", "点数": 80},
                                   {"日時": "10/14/2026 18:00:00", "名前": "たろう", "点数": 70},
                                   {"日時": "2026-12-01 07:00:00", "名前": "たろう", "点数": 90}])
    assert history.norm_datetime("2026年10月3日 8:01") == "2026-10-03 08:01:00"
    assert history.norm_datetime(46307.5) == "2026-10-12 12:00:00"
    ask(c, "history", None)
    v = ask(c, "history", {"type": "load", "sheet": "計算", "nonce": "d1"})["args"]["reply"]
    assert [r["日時"] for r in v["rows"]] == ["2026-10-12 09:05:00", "2026-10-14 18:00:00", "2026-12-01 07:00:00"]
    r = ask(c, "history", {"type": "summary", "name": "", "nonce": "d2"})["args"]["reply"]["summary"]
    assert {x["sheet"]: x["count"] for x in r["items"]}["計算"] == 3


def test_calc_retry_and_rebuild(kid):
    """まちがい直し（単元ごとに 1問）・サーバーが 起動しなおして 問題が 消えても、答え合わせ できる"""
    c = kid["c"]
    from kz_apps import calc
    units = list(calc.U.current_units("sansu", "小3"))[:2]
    r = ask(c, "calc", {"type": "start", "grade": "小3", "course": "sansu", "unit": "__mix__", "units": units, "nonce": "r1"})["args"]["reply"]
    assert r["retry"] and len(r["questions"]) == 2 and r["id"].startswith("r")
    out = ask(c, "calc", {"type": "check", "id": r["id"], "answers": ["0", "0"], "nonce": "r2"})["args"]["reply"]
    assert out["retry"] and out["n"] == 2 and "best" in out
    # 問題が 消えた（起動しなおし）→ sid と えらび方から 同じ 問題を 作りなおす
    seed = 4242
    qs = calc._build("小3", "sansu", "__mix__", seed)
    spec = {"grade": "小3", "course": "sansu", "unit": "__mix__"}
    out = ask(c, "calc", {"type": "check", "id": str(seed), "answers": [q["show"] for q in qs], "spec": spec, "nonce": "r3"})["args"]["reply"]
    assert out.get("rows") and out["correct"] >= 8
    assert "error" in ask(c, "calc", {"type": "check", "id": "999", "answers": [], "nonce": "r4"})["args"]["reply"]   # えらび方が なければ だめ


def test_kokugo_uses_saved_quiz_when_ai_is_down(kid, monkeypatch):
    c = kid["c"]
    from kz_apps import kokugo
    import ai_pool
    grade = "小3"
    course = kokugo.K.courses_for(grade)[0]
    quiz = {"questions": [{"kind": "read", "text": "【海】", "answers": ["うみ"]}], "chapters": []}
    ai_pool.save(f"国語|{grade}|{course}|", {"quiz": quiz, "theme": "うみ", "passage": None})

    def down(*a, **k):
        raise RuntimeError("AIが こんでいます")
    monkeypatch.setattr(kokugo, "generate_quiz_with_ai", down)
    monkeypatch.setattr(kokugo, "pick_passage", lambda *a: None)
    r = ask(c, "kokugo", {"type": "gen", "grade": grade, "course": course, "theme": "やま", "nonce": "g1"})["args"]["reply"]
    assert r["quiz"]["questions"][0]["text"] == "【海】" and "前に 作った" in r["note"]


def test_history_outbox_when_db_fails(kid, monkeypatch, tmp_path):
    """データベースに 書けない ときは iMac の ファイルに あずけ、もどったら 入れる（記録が 消えない）"""
    import history
    import sqlstore
    monkeypatch.setattr(history, "OUTBOX", tmp_path / "out.jsonl")
    real = sqlstore.insert

    def broken(*a, **k):
        raise RuntimeError("db down")
    monkeypatch.setattr(sqlstore, "insert", broken)
    assert history.log_result("計算", who="たろう", コース="x", 計算="y", 点数=50, 正解数=5) == "outbox"
    assert (tmp_path / "out.jsonl").exists()
    monkeypatch.setattr(sqlstore, "insert", real)
    history.log_result("計算", who="たろう", コース="x", 計算="z", 点数=60, 正解数=6)
    assert sorted(r[4] for r in rows_of(kid, "計算")) == ["y", "z"] and not (tmp_path / "out.jsonl").exists()


def test_resent_record_for_other_person_is_ignored(kid):
    c = kid["c"]
    r = c.post("/api/a/calc", json={"value": {"type": "start", "grade": "小3", "course": "sansu", "unit": "__mix__", "nonce": "w1"}, "who": "ちがう人"})
    assert r.json()["args"]["reply"] is None and r.json()["who"]


def test_story_save_failure_banner(kid, monkeypatch):
    """セーブ できない ときは 消えない 帯と「もう一度 セーブ」。できたら 消える"""
    import story_profile
    c = kid["c"]

    def walk(n, out):
        out.append(n)
        for ch in n.get("children", []):
            walk(ch, out)
        return out
    keys = lambda t: [n.get("key") for n in walk(t, []) if n["t"] == "button"]
    c.get("/api/w/story")
    real = story_profile.save_profile

    def broken(*a, **k):
        raise RuntimeError("db down")
    monkeypatch.setattr(story_profile, "save_profile", broken)
    c.post("/api/w/story", json={"click": "_story_quest"})
    c.post("/api/w/story", json={"click": "_story_tap_q_main"})
    c.post("/api/w/story", json={"click": "_story_mode_main_easy"})
    t = c.post("/api/w/story", json={"click": "_story_go"}).json()["tree"]
    comp = next(n for n in walk(t, []) if n["t"] == "component")
    assert "_story_resave" not in keys(t)                   # 戦闘中は 出さない
    rnd = comp["args"]["config"]["round"] if "config" in comp["args"] else comp["args"].get("round")
    t = c.post("/api/w/story", json={"component": {"key": comp["key"], "value": {"round": rnd, "result": "quit", "used": {}}}}).json()["tree"]
    assert "_story_resave" in keys(t)
    t = c.post("/api/w/story", json={"click": "_story_resave"}).json()["tree"]
    assert "_story_resave" in keys(t)                       # まだ だめ → 帯は のこる
    monkeypatch.setattr(story_profile, "save_profile", real)
    t = c.post("/api/w/story", json={"click": "_story_resave"}).json()["tree"]
    assert "_story_resave" not in keys(t)


def test_log_once_survives_restart(kid):
    """同じ 結果が 起動しなおしの あとに もう一度 とどいても、記録は 1つ（記録キーを 行と いっしょに 書く）"""
    import history
    import kzctx
    for _ in range(2):                                  # 2回目は 作業中の 中身（メモリ）が 空＝起動しなおし
        with kzctx.using(kzctx.Ctx(name="たろう", state={}, family="f1", profile="p1")):
            history.log_once("計算", "calc-123", コース="x", 計算="y", 点数=10, 正解数=1)
    assert len([r for r in rows_of(kid, "計算") if r[4] == "y"]) == 1


def test_online_save_is_per_person(monkeypatch):
    """みらいすごろくの セーブは 利用者IDで。同じ 名前の 前の セーブは、ほかの 家族に 同じ 名前の 人が いる と 読まない"""
    import kzctx
    import online
    s = {"who": {"たろう": ("p1", "f1")}, "saves": {"たろう": {"phase": 1}}}
    room = {"game": "life"}
    assert online._skey(s, room, "たろう") == "id:p1"
    monkeypatch.setattr(kzctx, "name_owners", lambda n: 1)
    assert online._get_save(s, room, "たろう") == {"phase": 1}
    monkeypatch.setattr(kzctx, "name_owners", lambda n: 2)
    assert online._get_save(s, room, "たろう") is None
    s["saves"]["id:p1"] = {"phase": 2}
    assert online._get_save(s, room, "たろう") == {"phase": 2}
