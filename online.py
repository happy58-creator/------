"""オンライン対戦：別の家の 端末どうしで あそぶ ための「部屋」（Firebase などは 使わない）。

しくみ
- 部屋は この アプリの サーバーの 中（メモリ）に 置く。全員の 画面は 1秒 ごとに 部屋を 見に くる
- 部屋が 変わったら スプレッドシートの「オンライン対戦の部屋」タブにも 書く → アプリが 再起動しても 続きから
- サーバーは ゲームの ルールを 知らない。決まった 形の「手」を 順番に 並べて 全員に 配るだけ（ゲームの ルールは web/online/games.js）
  - move   ：順番に 指す ゲーム（チェスなど）。ply（何手目か）が 合わないと 受け付けない。turns="alternate" なら 指す人も 確かめる
  - secret ：同時に 出す ゲーム（じゃんけんなど）。そろうまで サーバーが 預かって、だれにも 見せない。そろったら「reveal」の 手として 公開
  - free   ：だれが いつ 出しても よい 手（くじの 場所えらびなど。重なりは 画面の ルールが ことわる）
  - end / resign / offer（引き分け・待った の 申し出。相手が answer で 受けると 実行）/ rematch（もう一回）/ stamp（スタンプ）
- 新しい ゲームを 足すときは、GAMES に 1行 足して、web/online/games.js に ルールと 画面を 足す
- live：指の 位置・待った など、すぐ 消えて よい ものは メモリだけ（スプレッドシートには 書かない）
- cpu：ロボは 部屋に いる 人の 画面が 代わりに 指す（as に ロボの 名前を 入れて move）。対戦中に 抜けた 人の 席も ロボが 引きつぐ
- 観戦（watch）：部屋の 外の 人が 見るだけで 入る（スタンプ・応援だけ できる）
- 代打：はなれた 人（TAKEOVER_SEC 見に こない）の 番は、部屋に いる 人の 画面が ロボとして 代わりに 指せる（as）
- ゲスト（お試しの 名前）は 参加できない。ログインした 人どうしだけ"""
import json
import random
import functools
import threading
import time


import datastore
import history
import kzctx

GAMES = {   # 人数と 手番の 決まり（ルールの 中身は games.js）
    "janken": {"name": "じゃんけん", "min": 2, "max": 6, "turns": "none"},
    "amida": {"name": "くじ引き", "min": 2, "max": 8, "turns": "none"},
    "chess": {"name": "チェス", "min": 2, "max": 2, "turns": "alternate"},
    "othello": {"name": "オセロ", "min": 2, "max": 2, "turns": "alternate"},     # パスも「手」として 送る
    "gomoku": {"name": "五目並べ", "min": 2, "max": 2, "turns": "alternate"},
    # cpu：ロボを 入れられる。lazy：手の たびには スプレッドシートに 書かない（1周ごと・1分ごと・決着で 書く）
    "baba": {"name": "ババ抜き", "min": 2, "max": 6, "turns": "none", "cpu": True, "lazy": True, "order": True},
    "sevens": {"name": "七並べ", "min": 2, "max": 6, "turns": "none", "cpu": True, "lazy": True, "order": True},
    "memory": {"name": "神経衰弱", "min": 2, "max": 4, "turns": "none", "cpu": True, "lazy": True, "order": True},
    "daifugo": {"name": "大富豪", "min": 3, "max": 6, "turns": "none", "cpu": True, "lazy": True, "order": True},
    # chars：待っている あいだに キャラクターを えらぶ（10体）
    # setup：みらいすごろくの 期（opts.phase）と、セーブで つづける／設定を えらぶ（room.setup）
    # ほかの 時代の 版を 足す ときは、ここに 1行（例 "life_sengoku": {...同じ...}）と web/online/ に パックの js を 足す
    "life": {"name": "みらいすごろく", "min": 2, "max": 6, "turns": "none", "cpu": True, "lazy": True, "order": True, "chars": True, "setup": True},
}
CPU_NAMES = ["🤖ロボA", "🤖ロボB", "🤖ロボC", "🤖ロボD", "🤖ロボE"]
MATTA_SEC, MATTA_MAX = 15, 2  # 待った：1回 最長15秒、1回 引かれる あいだに 2回まで
TAB, COLS = "オンライン対戦の部屋", ["部屋", "ゲーム", "状態", "データ", "日時"]
KEEP_SEC = 2 * 86400          # 2日 動きが ない 部屋は 消す
IDLE_SEC = 90                 # 画面を ひらいた まま これより 長く 手が すすまない ときは、ほかの 人が「ロボに まかせる」を 押せる
TAKEOVER_SEC = 15             # これより 長く 見に こない 人の 番は、ロボが 代わりに 指して よい（画面は 30秒 待ってから）
RULES_V = 6          # ゲームの ルールの 版。2：みんなで 読む 合図（早押し・相談は みんなが「読んだ！」を 押してから）。
                     # 3：学問＝入れるか・スキル＝給料と 出世（部活で 身につく）・名声＝声が かかる・幸福度＝遊びと 旅行・趣味の 数・誕生日会
                     # 4：独立の 道の 共同経営は 通っても 発動（契約で スキル+2）・家の オークションは 中止・落札できなくても ほかの 手で 買える／入札は 家を 売った 分と 銀行ローンまで
                     # 5：スキルは フリー＋職種（10種類）・給料は 仕事の 中央値×スキルで ±%・職種ごとに 昇給／減給／出世の しやすさ・公務員は 試験で 仕事に・引きぬきは いちばん 高い 職種の 同じか 1つ 上の ランク
                     # 6：早押しは 止まった 人と 同じか 年下の 年齢帯だけ・最下位の 人は 給料日に「がんばれボーナス」
                     # はじまる ときに opts.rv に 入れる（前から つづいて いる 回は 前の ルールの まま）
FREE_MOVES = ("reply", "bid", "qans", "ready", "endask", "endvote")   # endask・endvote：「ここで おわる」の 相談（だれの 番でも）    # 順番（ply）に 関係ない 手：相談の へんじ・オークションの 入札・クイズの 早押し
LIVE_KEYS = {"think": str, "look": int, "spin": int, "cheer": int, "seen": int}   # すぐ 消えて よい 合図（考え中・見ている カード・ルーレット・応援・見おわった できごとの 数）
ONLINE_SEC = 20               # これより 新しく 見に きていれば「いる」
# ロビーの 一覧（部屋・招待・だれが いるか）が 変わる 操作。ほかの 操作（手・スタンプなど）は その 部屋の 中だけ
LOBBY_OPS = {"create", "join", "leave", "start", "end", "resign", "rematch", "cpu", "invite", "loose", "watch", "unwatch", "nextphase"}
STAMPS = ["👍", "😆", "😮", "😭", "🔥", "🙏", "🎉", "🤔"]
SAVE_TAB, SAVE_COLS = "みらいすごろくセーブ", ["名前", "期", "データ", "日時"]   # 期の おわりの ステータス（1人 1つ。新しい ほうで 上書き）
history.SHEETS.setdefault("オンライン対戦", ["ゲーム", "部屋", "相手", "結果", "内容"])   # history.py にも ある


@functools.cache
def _store():
    """全員で 共有する 部屋の 置き場（アプリが 動いている あいだ）"""
    s = {"lock": threading.RLock(), "rooms": {}, "seen": {}, "ages": {}, "who": {}, "logged": set(), "loaded": False, "saves": None}
    return s


def _load(s):
    if s["loaded"]:
        return
    s["loaded"] = True
    try:
        for r in datastore.read(TAB, COLS, fresh=True):
            try:
                room = json.loads(r.get("データ") or "{}")
            except ValueError:
                continue
            if room.get("id") and time.time() - room.get("updated", 0) < KEEP_SEC and room.get("status") != "closed":
                s["rooms"][room["id"]] = room
    except Exception as e:
        print(f"[オンライン] 読みこみ: {type(e).__name__}: {e}", flush=True)


def _saves(s):
    """みらいすごろくの セーブ（名前 → {phase, data}）。はじめて 使う ときに スプレッドシートから 読む"""
    if s.get("saves") is None:
        s["saves"] = {}
        try:
            for r in datastore.read(SAVE_TAB, SAVE_COLS, fresh=True):
                try:
                    s["saves"][r["名前"]] = json.loads(r.get("データ") or "{}")
                except (ValueError, KeyError):
                    continue
        except Exception as e:
            print(f"[オンライン] セーブ読みこみ: {type(e).__name__}: {e}", flush=True)
    return s["saves"]


def _skey(s, room, name, legacy=False):
    """セーブの キー：「id:利用者ID」（ほかの 家族の 同じ 名前の 人と まざらない）。ほかの 版（戦国 など）は 後ろに @ゲーム。
    legacy：前の キー（名前だけ）"""
    uid = "" if legacy else (s.get("who", {}).get(name) or ("",))[0]
    base = f"id:{uid}" if uid else name
    return base if room["game"] == "life" else f"{base}@{room['game']}"


def _get_save(s, room, name):
    """その 人の セーブ。新しい キーに なければ、前の キー（名前）を ほかの 家族に 同じ 名前の 人が いない ときだけ 読む"""
    saves = _saves(s)
    sv = saves.get(_skey(s, room, name))
    if sv is None and _skey(s, room, name) != _skey(s, room, name, legacy=True) and kzctx.name_is_unique(name):
        sv = saves.get(_skey(s, room, name, legacy=True))
    return sv


def _phase(room):
    try:
        ph = int((room.get("opts") or {}).get("phase") or 1)
    except (TypeError, ValueError):
        ph = 1
    return ph if ph in (1, 2, 3, 4) else 1


def _fill_setup(s, room):
    """えらんで いない 人は、つかえる セーブが あれば セーブで（なければ 画面の ルールが「おまかせ」の 設定に する）"""
    if not GAMES[room["game"]].get("setup"):
        return
    ph, setup = _phase(room), room.setdefault("setup", {})
    for p in list(setup):
        if p not in room["players"] or (setup[p].get("mode") == "save" and int((setup[p].get("data") or {}).get("phase") or 0) != ph - 1):
            setup.pop(p)
    if ph == 1:
        return
    for p in _humans(room):
        sv = _get_save(s, room, p)
        if p not in setup and sv and int(sv.get("phase") or 0) == ph - 1:
            setup[p] = {"mode": "save", "data": sv}


def _save(room):
    try:
        datastore.put(TAB, COLS, "部屋", {"部屋": room["id"], "ゲーム": room["game"], "状態": room["status"],
                                         "データ": json.dumps(room, ensure_ascii=False, separators=(",", ":")),
                                         "日時": time.strftime("%Y-%m-%d %H:%M:%S")})
    except Exception as e:
        print(f"[オンライン] 保存: {type(e).__name__}: {e}", flush=True)


def _touch(room, save=True):
    room["ver"] = room.get("ver", 0) + 1
    room["updated"] = time.time()
    if save:
        room["saved_at"] = room["updated"]
        _save(room)


def _set_order(room, order):
    """回る 順番（いちばん 前の 人から はじめる）。部屋の 全員が ちょうど 1回ずつ 入っている ときだけ 使う"""
    if GAMES[room["game"]].get("order") and isinstance(order, list) and sorted(map(str, order)) == sorted(room["players"]):
        room["players"] = [str(p) for p in order]


def _humans(room):
    return [p for p in room["players"] if p not in (room.get("cpus") or [])]


def _new_id(rooms):
    for _ in range(200):
        rid = f"{random.randint(1000, 9999)}"
        if rid not in rooms:
            return rid
    raise RuntimeError("部屋が いっぱいです")


def _public(room, me):
    """画面に 渡す 形（預かっている 手は 中身を 見せない。出したか どうかだけ）"""
    now = time.time()
    s = _store()
    sec = room.get("secret") or {}
    return {
        "id": room["id"], "game": room["game"], "opts": room.get("opts") or {}, "host": room["host"],
        "players": [{"name": p, "cpu": p in (room.get("cpus") or []), "age": s["ages"].get(p),
                     "on": p in (room.get("cpus") or []) or now - s["seen"].get(p, 0) < ONLINE_SEC} for p in room["players"]],
        "live": room.get("live") or {}, "cpuOk": bool(GAMES[room["game"]].get("cpu")),
        "max": room["max"], "min": GAMES[room["game"]]["min"], "status": room["status"], "seed": room.get("seed"),
        "moves": room.get("moves") or [], "secretIn": sorted((sec.get("in") or {}).keys()), "secretRound": sec.get("round"),
        "result": room.get("result"), "offer": room.get("offer"), "invited": room.get("invited") or [],
        "stamps": [x for x in (room.get("stamps") or []) if now - x["t"] < 6], "no": room.get("no", 1), "ver": room.get("ver", 0),
        "mine": (sec.get("in") or {}).get(me),       # 自分が 出した 手（自分には 見せて よい）
        "now": now, "started": room.get("started"), "prev": room.get("prev") or [], "chars": room.get("chars") or {},
        "setup": room.get("setup") or {},
        "lifesave": _get_save(s, room, me) if GAMES[room["game"]].get("setup") else None,
        "watchers": [w for w in room.get("watchers") or [] if w not in room["players"]],
        "watching": me not in room["players"],
    }


def lobby(me):
    """ロビーに 出す もの：自分の 部屋・招待・あいている 部屋・いま いる 人"""
    s = _store()
    now = time.time()
    with s["lock"]:
        _load(s)
        for rid in [k for k, r in s["rooms"].items() if now - r.get("updated", 0) > KEEP_SEC]:
            s["rooms"].pop(rid, None)
        rooms = list(s["rooms"].values())
        short = lambda r: {"id": r["id"], "game": r["game"], "host": r["host"], "players": r["players"], "max": r["max"],
                           "status": r["status"], "opts": r.get("opts") or {}}
        return {
            "mine": [short(r) for r in rooms if me in _humans(r) and r["status"] in ("wait", "play", "end")]
                    + [{**short(r), "left": True} for r in rooms if me in (r.get("cpus") or []) and r["status"] == "play"],
            "invites": [short(r) for r in rooms if me in (r.get("invited") or []) and me not in r["players"] and r["status"] == "wait"],
            "open": [short(r) for r in rooms if r["status"] == "wait" and me not in r["players"] and len(r["players"]) < r["max"]],
            "watch": [{**short(r), "watchers": len([w for w in r.get("watchers") or [] if w not in r["players"]])}
                      for r in rooms if r["status"] == "play" and me not in r["players"]],
            "online": sorted(n for n, t in s["seen"].items() if now - t < ONLINE_SEC and n != me),
            "mates": _mates(rooms, me),
        }


def _mates(rooms, me):
    """前に いっしょに あそんだ 人（新しい 順・ロボは のぞく）。待っている 部屋で まとめて 招待 できる ように"""
    seen = {}
    for r in rooms:
        if me in r["players"]:
            for p in _humans(r):
                if p != me:
                    seen[p] = max(seen.get(p, 0), r.get("updated", 0))
    return [p for p, _ in sorted(seen.items(), key=lambda x: -x[1])][:12]


def room_view(rid, me):
    s = _store()
    with s["lock"]:
        _load(s)
        room = s["rooms"].get(rid)
        return _public(room, me) if room and (me in _humans(room) or me in (room.get("watchers") or [])) else None


def heartbeat(me, age=None, owner=None):
    s = _store()
    s["seen"][me] = time.time()
    if owner and owner[0]:
        s["who"][me] = owner         # (利用者ID, 家族ID)：成績を その人の 記録に する（ほかの 家族の 同じ 名前の 子と まざらない）
    if age not in (None, ""):
        s["ages"][me] = age          # すごろくの 勉強マスで 年齢に あった 問題を 出す


def _log_result(room):
    """ゲームが 終わったら、参加した 全員の 成績に 1回だけ 記録"""
    s = _store()
    key = f"{room['id']}-{room.get('no', 1)}-{room.get('created')}"
    if key in s["logged"]:
        return
    s["logged"].add(key)
    res = room.get("result") or {}
    winners = res.get("winners") or []
    for p in _humans(room):                # ロボ（と 途中で 抜けた 人）は 記録しない
        others = "・".join(x for x in room["players"] if x != p)
        mark = "引き分け" if res.get("draw") else ("勝ち" if p in winners else "負け")
        try:
            history.log_result("オンライン対戦", who=p, owner=s["who"].get(p), ゲーム=GAMES[room["game"]]["name"], 部屋=room["id"], 相手=others,
                               結果=mark, 内容=str(res.get("text") or "")[:200])
        except Exception as e:
            print(f"[オンライン] 成績: {type(e).__name__}: {e}", flush=True)


def _my_rooms(rooms, me, but=""):
    """自分が 入って いる 部屋（ロボに 席を ゆずった 部屋は のぞく）"""
    return [k for k, r in rooms.items() if k != but and me in _humans(r) and r.get("status") in ("wait", "play", "end")]


def act(me, a):
    """画面からの たのみごと → (部屋ID か None, エラーの 文)"""
    s = _store()
    op, rid = a.get("op"), str(a.get("room") or "")
    with s["lock"]:
        _load(s)
        rooms = s["rooms"]
        if op == "create":
            game = a.get("game")
            if game not in GAMES:
                return None, "そのゲームは まだ ありません"
            g = GAMES[game]
            mx = max(g["min"], min(g["max"], int(a.get("max") or g["max"])))
            for old in _my_rooms(rooms, me):          # 部屋は 1人 1つまで：前の 部屋は 閉じる（画面で 先に 聞いて いる）
                act(me, {"op": "leave", "room": old})
            rid = _new_id(rooms)
            rooms[rid] = {"id": rid, "game": game, "opts": a.get("opts") or {}, "host": me, "players": [me], "max": mx,
                          "status": "wait", "moves": [], "secret": {}, "invited": [], "stamps": [], "no": 1,
                          "created": time.time(), "seed": random.randint(1, 2 ** 31 - 1)}
            _touch(rooms[rid])
            return rid, ""
        room = rooms.get(rid)
        if not room:
            return None, f"部屋 {rid} は 見つかりません（番号を たしかめてね）"
        if op == "join":
            if me in (room.get("cpus") or []) and me not in CPU_NAMES:     # 途中で 抜けた 人が もどってきた → 席を 取りもどす
                for old in _my_rooms(rooms, me, rid):  # 部屋は 1人 1つまで
                    act(me, {"op": "leave", "room": old})
                room["cpus"].remove(me)
                _touch(room)
                return rid, ""
            if me in room["players"]:
                return rid, ""
            if room["status"] != "wait":
                return None, "その部屋は もう はじまっています"
            if len(room["players"]) >= room["max"]:
                return None, "その部屋は いっぱいです"
            for old in _my_rooms(rooms, me, rid):     # 部屋は 1人 1つまで
                act(me, {"op": "leave", "room": old})
            room["players"].append(me)
            room["invited"] = [x for x in room.get("invited") or [] if x != me]
            _touch(room)
            return rid, ""
        if op == "watch":
            if me in room["players"]:
                return rid, ""
            if room["status"] not in ("wait", "play", "end"):
                return None, "その部屋は もう ありません"
            if me not in room.setdefault("watchers", []):
                room["watchers"].append(me)
                _touch(room, save=False)
            return rid, ""
        if op == "unwatch":
            room["watchers"] = [w for w in room.get("watchers") or [] if w != me]
            _touch(room, save=False)
            return None, ""
        watcher = me in (room.get("watchers") or []) and me not in room["players"]
        if watcher and op == "stamp" and a.get("s") in STAMPS:      # 観戦の 人は スタンプと 応援だけ
            room.setdefault("stamps", []).append({"by": "👀" + me, "s": a["s"], "t": time.time()})
            room["stamps"] = room["stamps"][-8:]
            _touch(room, save=False)
            return rid, ""
        if watcher and op == "live" and isinstance(a.get("cheer"), int):
            room.setdefault("live", {}).setdefault("👀" + me, {})["cheer"] = a["cheer"]
            _touch(room, save=False)
            return rid, ""
        if me not in _humans(room):
            return None, "その部屋の メンバーでは ありません"
        if op == "leave" and room["status"] == "play" and GAMES[room["game"]].get("cpu") and me not in (room.get("cpus") or []):
            room.setdefault("cpus", []).append(me)                       # 席は ロボが 引きつぐ（ゲームは 続く）
            if room["host"] == me and _humans(room):
                room["host"] = _humans(room)[0]
            if not _humans(room):
                room["status"] = "closed"
                rooms.pop(rid, None)
            _touch(room)
            return None, ""
        if op == "leave":
            if room["status"] == "play" and len(room["players"]) <= 2:      # 2人の 対戦中に 抜けたら 負け
                others = [p for p in room["players"] if p != me]
                room["result"] = {"winners": others, "text": f"{me} さんが 部屋を 出たので、{'・'.join(others)} さんの 勝ち"}
                room["status"] = "end"
                _log_result(room)
            if room["status"] in ("wait", "end") or len(room["players"]) > 2:
                room["players"] = [p for p in room["players"] if p != me]
            if room["status"] in ("wait", "end"):                         # 抜けた 人の 席（ロボ）も もう いらない
                gone = [c for c in room.get("cpus") or [] if c not in CPU_NAMES]
                room["players"] = [p for p in room["players"] if p not in gone]
                room["cpus"] = [c for c in room.get("cpus") or [] if c in CPU_NAMES and c in room["players"]]
            if not _humans(room):
                room["status"] = "closed"
            elif room["host"] == me or room["host"] not in _humans(room):
                room["host"] = _humans(room)[0]
            _touch(room)
            if room["status"] == "closed":
                rooms.pop(rid, None)
            return None, ""
        if op == "invite":
            names = a.get("names") if isinstance(a.get("names"), list) else [a.get("name")]
            new = []
            for name in [str(n or "")[:40] for n in names[:12]]:
                if name and name not in room["players"] and name not in room.setdefault("invited", []):
                    room["invited"].append(name)
                    new.append(name)
            _touch(room, save=False)
            if new:                                  # 招待した 人の スマホに 通知（通知を 受ける 設定の 人だけ）
                kzctx.notify("invite", names=new, game=GAMES[room["game"]]["name"], room=rid)
            return rid, ""
        if op == "cpu" and room["host"] == me and room["status"] == "wait" and GAMES[room["game"]].get("cpu"):
            cpus = room.setdefault("cpus", [])
            if a.get("add"):
                free = [c for c in CPU_NAMES if c not in room["players"]]
                if free and len(room["players"]) < room["max"]:
                    room["players"].append(free[0])
                    cpus.append(free[0])
            elif cpus:
                gone = cpus.pop()
                room["players"] = [p for p in room["players"] if p != gone]
            _touch(room)
            return rid, ""
        if op == "char" and room["status"] == "wait" and GAMES[room["game"]].get("chars"):
            c = a.get("c")
            chars = room.setdefault("chars", {})
            if isinstance(c, int) and 0 <= c < 20 and c not in [v for k, v in chars.items() if k != me]:
                chars[me] = c
                _touch(room, save=False)
            return rid, ""
        if op == "setup" and room["status"] == "wait" and GAMES[room["game"]].get("setup"):
            setup = room.setdefault("setup", {})
            ok_keys = ("edu", "type", "work", "fam", "ret")
            if a.get("mode") == "save":
                sv = _get_save(s, room, me)
                if not sv or int(sv.get("phase") or 0) != _phase(room) - 1:
                    return rid, "つかえる セーブが ありません"
                setup[me] = {"mode": "save", "data": sv}
            elif a.get("mode") == "type" and isinstance(a.get("t"), int) and 0 <= a["t"] < 100:
                setup[me] = {"mode": "type", "t": a["t"]}
            elif a.get("mode") == "preset" and isinstance(a.get("a"), dict):
                setup[me] = {"mode": "preset", "a": {k: v for k, v in a["a"].items() if k in ok_keys and isinstance(v, (int, str))}}
            _touch(room, save=False)
            return rid, ""
        if op == "lifesave" and GAMES[room["game"]].get("setup") and room["status"] in ("play", "end"):
            d = a.get("data")
            if isinstance(d, dict) and int(d.get("phase") or 0) in (1, 2, 3, 4) and len(json.dumps(d)) < 6000:
                if _saves(s).get(_skey(s, room, me)) == d:     # 同じ セーブが もう 一度 とどいた（送りなおし）
                    return rid, ""
                _saves(s)[_skey(s, room, me)] = d
                try:
                    datastore.put(SAVE_TAB, SAVE_COLS, "名前", {"名前": _skey(s, room, me), "期": int(d["phase"]), "データ": json.dumps(d, ensure_ascii=False, separators=(",", ":")),
                                                               "日時": time.strftime("%Y-%m-%d %H:%M:%S")})
                except Exception as e:
                    print(f"[オンライン] セーブ: {type(e).__name__}: {e}", flush=True)
            return rid, ""
        if op == "opts" and room["host"] == me and room["status"] == "wait":
            room["opts"] = a.get("opts") or {}
            _touch(room, save=False)
            return rid, ""
        if op == "start":
            if room["host"] != me or room["status"] != "wait":
                return rid, ""
            if len(room["players"]) < GAMES[room["game"]]["min"]:
                return rid, "まだ 人数が たりません"
            if (room.get("opts") or {}).get("first") == "guest":     # 先手を あとから 入った 人に
                room["players"] = room["players"][1:] + room["players"][:1]
            _set_order(room, a.get("order"))
            _fill_setup(s, room)
            room.update(status="play", moves=[], secret={}, result=None, offer=None, started=time.time(), live={}, prev=[])
            room["opts"] = {**(room.get("opts") or {}), "rv": RULES_V}      # この 回の ルールの 版（はじまった あとは 変えない）
            _touch(room)
            return rid, ""
        if op == "rematch":
            if room["status"] != "end":
                return rid, ""
            if GAMES[room["game"]]["turns"] == "alternate":       # 先手と 後手を 入れかえる
                room["players"] = room["players"][1:] + room["players"][:1]
            _set_order(room, a.get("order"))
            room["prev"] = (room.get("result") or {}).get("ranks") or []      # 前の 回の 順位（大富豪の カード交換）
            room.update(status="play", moves=[], secret={}, result=None, offer=None, no=room.get("no", 1) + 1,
                        seed=random.randint(1, 2 ** 31 - 1), started=time.time(), live={})
            room["opts"] = {**(room.get("opts") or {}), "rv": RULES_V}      # この 回の ルールの 版（はじまった あとは 変えない）
            _touch(room)
            return rid, ""
        if op == "nextphase":      # 同じ メンバーで つぎの 期へ（みんなの セーブを つかう）
            if room["status"] != "end" or not GAMES[room["game"]].get("setup") or _phase(room) >= 4:
                return rid, ""
            ph = _phase(room) + 1
            wait_for = [p for p in _humans(room) if int((_get_save(s, room, p) or {}).get("phase") or 0) != ph - 1]
            if wait_for:
                return rid, f"{'・'.join(wait_for)} さんの セーブを 待っています。少し してから もう一度 おしてね"
            room["opts"] = {**(room.get("opts") or {}), "phase": ph}
            room["setup"] = {}
            _fill_setup(s, room)
            _set_order(room, a.get("order"))
            room.update(status="play", moves=[], secret={}, result=None, offer=None, no=room.get("no", 1) + 1, prev=[],
                        seed=random.randint(1, 2 ** 31 - 1), started=time.time(), live={})
            room["opts"] = {**(room.get("opts") or {}), "rv": RULES_V}      # この 回の ルールの 版（はじまった あとは 変えない）
            _touch(room)
            return rid, ""
        if op == "stamp":
            if a.get("s") in STAMPS:
                room.setdefault("stamps", []).append({"by": me, "s": a["s"], "t": time.time()})
                room["stamps"] = room["stamps"][-8:]
                _touch(room, save=False)
            return rid, ""
        if room["status"] != "play":
            return rid, ""
        moves = room.setdefault("moves", [])
        lazy = bool(GAMES[room["game"]].get("lazy"))
        live = room.setdefault("live", {})
        now = time.time()
        if op == "live":          # 指の 位置など（メモリだけ）
            mine = live.setdefault(me, {})
            if "pop" in a:        # みらいすごろく：できごとの カードを とじた（ほかの 人の 画面も とじる）
                mine["pop"] = a.get("pop") if isinstance(a.get("pop"), int) else None
            elif any(k in a for k in LIVE_KEYS):
                for k, t in LIVE_KEYS.items():
                    if k in a:
                        v = a[k]
                        mine[k] = (v[:20] if isinstance(v, str) else v) if isinstance(v, t) and not isinstance(v, bool) else None
            else:
                mine["f"] = a.get("f") if isinstance(a.get("f"), int) else None
                mine["ft"] = now
            _touch(room, save=False)
            return rid, ""
        if op == "matta":         # 待った（引かれる 側が 止める）／どうぞ（止めるのを やめる）
            mine = live.setdefault(me, {})
            if a.get("on"):
                key = str(a.get("key") or "")
                if mine.get("mk") != key:
                    mine.update(mk=key, mc=0)
                if mine.get("wait", 0) > now:
                    return rid, ""
                if mine["mc"] >= MATTA_MAX:
                    return rid, f"待ったは {MATTA_MAX}回まで です"
                mine["mc"] += 1
                mine["wait"] = now + MATTA_SEC
            else:
                mine["wait"] = 0
            _touch(room, save=False)
            return rid, ""
        if op == "loose":         # 順番の 確認を しない 手（手札の 並べかえなど）。ルールに 合わない ものは 画面が 無視する
            moves.append({"by": me, "d": a.get("d"), "t": now})
            _touch(room, save=not lazy or now - room.get("saved_at", 0) > 60)
            return rid, ""
        if op == "move":
            is_reply = isinstance(a.get("d"), dict) and a["d"].get("k") in FREE_MOVES     # へんじ・入札・早押しは 順番に 関係ないので 重なっても OK
            if int(a.get("ply", -1)) != len(moves) and not is_reply:
                return rid, "相手の 手と 重なりました。もう一度 どうぞ"
            d = a.get("d") if isinstance(a.get("d"), dict) else {}
            frm = d.get("from")
            if frm and (live.get(frm) or {}).get("wait", 0) > now:
                return rid, f"{frm} さんが 待った中です"
            who = a.get("as") if a.get("as") in (room.get("cpus") or []) else me
            proxy = False
            last_t = moves[-1].get("t", 0) if moves else (room.get("started") or now)
            if a.get("as") and who == me and a["as"] != me and a["as"] in _humans(room) and GAMES[room["game"]].get("cpu") \
                    and (now - s["seen"].get(a["as"], 0) > TAKEOVER_SEC
                         or (a.get("idle") and now - last_t > IDLE_SEC)):  # 画面を ひらいた まま 長く うごかない 人の 番も（みんなが 待ちぼうけに ならない）
                who, proxy = a["as"], True          # はなれた 人の 番を ロボが 代わりに（代打）
            if GAMES[room["game"]]["turns"] == "alternate":
                turn = [m for m in moves if m.get("k") != "x"]
                if room["players"][len(turn) % len(room["players"])] != me:
                    return rid, "いまは 相手の 番です"
            moves.append({"by": who, "d": a.get("d"), "t": now, **({"proxy": me} if proxy else {})})
            room["offer"] = None
            if not is_reply:
                for v in live.values():             # 引いたら 指・待った・考え中は リセット
                    v.update(f=None, wait=0, think=None, look=None)
            _touch(room, save=not lazy or bool(a.get("save")) or now - room.get("saved_at", 0) > 60)
            return rid, ""
        if op == "secret":
            sec = room.setdefault("secret", {})
            rnd = int(a.get("round", -1))
            reveals = sum(1 for m in moves if m.get("k") == "reveal")
            if rnd != reveals:
                return rid, ""
            if sec.get("round") != rnd:
                sec.clear()
                sec.update(round=rnd, **{"in": {}})
            need = [p for p in (a.get("need") or room["players"]) if p in room["players"]]
            sec["need"] = need
            sec["in"][me] = a.get("d")
            if all(p in sec["in"] for p in need):              # そろった → 公開
                moves.append({"by": "*", "k": "reveal", "r": rnd, "d": {p: sec["in"][p] for p in need}, "t": time.time()})
                room["secret"] = {}
            _touch(room)
            return rid, ""
        if op == "offer":
            what = a.get("what") if a.get("what") in ("draw", "undo") else "draw"
            if what == "undo" and not any(m.get("by") == me and m.get("k") != "x" for m in moves):
                return rid, "まだ もどせる 手が ありません"
            room["offer"] = {"by": me, "what": what}
            _touch(room, save=False)
            return rid, ""
        if op == "answer":
            off = room.get("offer")
            if off and off["by"] != me and a.get("yes") and off.get("what") == "undo":
                # 待った：申し出た 人の 最後の 手まで もどす（相手が もう 指していれば その手も もどす）
                while moves and moves[-1].get("by") != off["by"]:
                    moves.pop()
                if moves:
                    moves.pop()
            elif off and off["by"] != me and a.get("yes"):
                room["result"] = {"draw": True, "winners": [], "text": "話し合いで 引き分け"}
                room["status"] = "end"
                _log_result(room)
            room["offer"] = None
            _touch(room)
            return rid, ""
        if op == "resign":
            others = [p for p in room["players"] if p != me]
            room["result"] = {"winners": others, "text": f"{me} さんが 投了しました"}
            room["status"] = "end"
            moves.append({"by": me, "k": "x", "d": "resign", "t": time.time()})
            _touch(room)
            _log_result(room)
            return rid, ""
        if op == "end":          # 画面の ルールが 決着を 見つけた（同じ 結果が 何人から 来ても 最初の 1回だけ）
            res = a.get("result") or {}
            room["result"] = {"winners": [w for w in res.get("winners") or [] if w in room["players"]], "draw": bool(res.get("draw")),
                              "text": str(res.get("text") or "")[:200], "ply": len(moves),
                              "loser": res.get("loser") if res.get("loser") in room["players"] else None,
                              "ranks": [p for p in res.get("ranks") or [] if p in room["players"]][:8]}
            room["status"] = "end"
            _touch(room)
            _log_result(room)
            return rid, ""
    return rid, ""


# ---------------------------------------------------------------- ページ
def run(value=None):
    """画面（web/online）に わたす もの。画面は 1秒ごとに 見に くる。value は 画面からの 操作（nonce つき）"""
    import kzctx

    c = kzctx.ctx()
    ss = c.state
    me = c.name
    if not me or c.guest:
        kzctx.toast("オンライン対戦は、自分の アカウントで ログインした 人どうしで あそべます（ゲストでは あそべません）。")
        return {"me": "", "room": None, "lobby": None, "online": [], "games": GAMES, "stamps": STAMPS, "err": ""}
    q = c.query.get("room")
    if q and not ss.get("ol_room") and ss.get("ol_q") != q:      # 招待リンク（?room=1234）から 来たら 入る
        ss["ol_q"] = q
        with _store()["lock"]:
            _load(_store())
            have = _my_rooms(_store()["rooms"], me, str(q)) and me not in ((_store()["rooms"].get(str(q)) or {}).get("players") or [])
        if have:                                   # 部屋は 1人 1つまで：前の 部屋を 閉じるか 画面で 聞く
            ss["ol_ask"] = str(q)
        else:
            rid, err = act(me, {"op": "join", "room": q})
            ss["ol_room"], ss["ol_err"] = rid, err
            if not err:
                kzctx.publish(f"online:room:{rid}", "online:lobby")
    done = ss.setdefault("ol_done", set())
    val = value
    if isinstance(val, dict) and val.get("nonce") and val["nonce"] not in done:
        done.add(val["nonce"])
        rid = ss.get("ol_room")
        if val.get("op") == "lobby":
            ss["ol_room"], ss["ol_err"] = None, ""
        elif val.get("op") == "open":
            ss["ol_room"], ss["ol_err"] = (val.get("room") if room_view(val.get("room"), me) else None), ""
        else:
            rid2, err = act(me, {**val, "room": val.get("room") or rid})
            ss["ol_err"] = err
            if val.get("op") in ("create", "join", "watch"):
                ss["ol_room"] = rid2 or rid
            elif val.get("op") in ("leave", "unwatch"):
                ss["ol_room"] = None
            if not err:                                  # 部屋の みんなに すぐ 知らせる（ロビーが 変わる 操作は ロビーにも）
                kzctx.publish(f"online:room:{rid2 or val.get('room') or rid}",
                              "online:lobby" if val.get("op") in LOBBY_OPS else "")
    heartbeat(me, c.age, (c.profile, c.family))
    rid = ss.get("ol_room")
    view = room_view(rid, me) if rid else None
    if rid and view is None:
        ss["ol_room"] = rid = None
    lob = None if view else lobby(me)
    online = sorted(n for n, t in _store()["seen"].items() if time.time() - t < ONLINE_SEC and n != me)
    return {"me": me, "room": view, "lobby": lob, "online": online, "games": GAMES, "stamps": STAMPS, "err": ss.get("ol_err") or "",
            "askJoin": ss.pop("ol_ask", "") if view is None else ""}
