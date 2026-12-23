"""ITパスポート・基本情報の ページの 中身（2つの ページで 共通）。画面は JavaScript（web/itpass・web/fe）。
Python は「スプレッドシートの記録を画面に渡す」「1回分の結果を記録する」「AIに聞く」「問題の報告を残す」だけ。

画面 → Python（どれも nonce つき）
- {"type": "log", ...}：1回分の結果（rows：[[問題ID, 正解なら1, かかった秒], ...]）
- {"type": "ask", ...}：AIの解説（follow があれば 前の答えに 続けて 質問）
- {"type": "ask", "mode": "similar", ...}：似た問題
- {"type": "coach", ...}：まちがえた理由・苦手分野から 勉強のアドバイス
- {"type": "report", ...}：「この問題おかしい？」の 報告（「問題の報告」タブに 残す）
- {"type": "memo", "data": {...}}：端末を こえて 引きつぐ 学習メモ（用語カードの復習・まちがえた理由・★・試験日・トレース練習）。
  「学習メモ」タブに 1人1試験 1行（キー＝名前|試験）。画面は ひらいたときに 読み、変わったら 少し まとめて 書く"""
import json
import time

import ai_explain
import common
import datastore
import history
import kzctx

REPORT_TAB, REPORT_COLS = "問題の報告", ["日時", "名前", "試験", "問題ID", "内容", "メモ"]
MEMO_TAB, MEMO_COLS = "学習メモ", ["キー", "名前", "試験", "データ", "日時"]
MEMO_MAX = 45000            # スプレッドシートの 1マスは 5万字まで


def _epoch_ms(s):
    """「2026-12-01 10:00:00」（このサーバーの時刻で 書いた もの）→ ミリ秒"""
    try:
        return int(time.mktime(time.strptime(str(s)[:19], "%Y-%m-%d %H:%M:%S")) * 1000)
    except (TypeError, ValueError):
        return 0


def stats_from(rows, exam_modes):
    """1問ごとの成績 {id: {n, c, last, t, k}}（t：最後に 解いた 時刻ms、k：最後まで 続けて 正解した 回数）、模試の記録、学習した日"""
    stats, sessions, days = {}, [], set()
    for r in rows:
        try:
            data = json.loads(r.get("正誤") or "[]")
        except Exception:
            data = []
        items = data.get("r", []) if isinstance(data, dict) else data        # {"k": 回のID, "r": [[問題ID, 正解なら1(, 秒)], ...]}
        run_key = data.get("k") if isinstance(data, dict) else None
        t = _epoch_ms(r.get("日時"))
        if items:
            days.add(str(r.get("日時"))[:10])
        for item in items:
            if not isinstance(item, list) or len(item) < 2:
                continue
            qid, ok = str(item[0]), bool(item[1])
            s = stats.setdefault(qid, {"n": 0, "c": 0, "last": 0, "t": 0, "k": 0})
            s["n"] += 1
            s["c"] += 1 if ok else 0
            s["last"], s["t"] = (1 if ok else 0), t
            s["k"] = s["k"] + 1 if ok else 0
        if r.get("モード") in exam_modes:
            sessions.append({"key": run_key or f"{r.get('日時')}-{r.get('モード')}", "date": str(r.get("日時"))[:16], "mode": r.get("モード"),
                             "title": r.get("内容"), "total": r.get("点数"), "pass": r.get("合否") == "合格ライン",
                             "c": r.get("正解数"), "n": r.get("問題数")})
    return stats, sessions, sorted(days)[-120:]


def _gen(prompt, temperature=0.4):
    from google.genai import types
    client = common.get_gemini_client()
    res = client.models.generate_content(model=getattr(common, "GEMINI_CHEAP", common.GEMINI_MODEL), contents=prompt,   # 2.5 → 3.5 Lite（回数を節約）
                                         config=types.GenerateContentConfig(temperature=temperature))
    return (res.text or "").strip()


def ask_ai(v, cfg):
    """問題について、AIにくわしく説明してもらう（follow：前の 解説に 続けて 質問）"""
    if not ai_explain.ai_available():
        return "AIのカギ（GEMINI_API_KEY）が設定されていないので、AIの解説は使えません。"
    kana = ["ア", "イ", "ウ", "エ", "オ", "カ", "キ", "ク", "ケ", "コ", "サ", "シ"]
    choices = "\n".join(f"{kana[i]}：{c}" for i, c in enumerate(v.get("choices") or []))
    mine = v.get("mine")
    mine_text = f"受験者の答え：{kana[mine]}" if isinstance(mine, int) and 0 <= mine < len(kana) else "受験者は未回答"
    head = f"""あなたは{cfg['exam']}の、わかりやすい講師です。受験者は{cfg['who']}です。

【問題】
{v.get('q', '')}

【選択肢】
{choices}

正解：{kana[int(v.get('answer') or 0)]}（これが正しい。ちがう答えを正解として書かないこと）
{mine_text}
教材の解説：{v.get('exp', '')}"""
    follow = [x for x in (v.get("follow") or []) if isinstance(x, dict)][-6:]
    if follow:
        talk = "\n".join(("受験者：" if x.get("who") == "me" else "講師：") + str(x.get("text") or "")[:1200] for x in follow)
        prompt = f"""{head}

【これまでの やりとり】
{talk}

受験者の 新しい質問：{v.get('extra', '')}

書きかた：
- 質問に まっすぐ 答える。問題と 関係ない 質問なら、試験の 勉強に つながる 形で 短く 答える。
- 必要なら 例えや 図のような 表（行ごとに）を 使う。計算・プログラムは 途中の 値を 順番に。
- 300字くらいまで。です・ます調。強調したい語は **語** の形で。"""
    else:
        prompt = f"""{head}
{('受験者からの希望：' + v['extra']) if v.get('extra') else ''}

書きかた：
- 最初に、この問題で問われているポイントを1文で。
- 受験者がまちがえていたら、その選択肢がなぜ誤りか、どう勘違いしやすいかを書く。
- 身近な例えを1つ使って、正解の考え方を説明する（{cfg['how']}）。
- 最後に「覚え方」か「試験でのひっかけ」を1つ。
- 全体で{cfg['len']}くらいまで。です・ます調。強調したい語は **語** の形で。"""
    try:
        return _gen(prompt) or "うまく作れませんでした。もう一度ためしてください。"
    except Exception as e:
        return f"AIの解説を作れませんでした（{e}）。少し時間をおいて、もう一度ためしてください。"


def coach(v, cfg):
    """まちがえた理由の 数・苦手な分野・合格までの 差 から、これからの 勉強の アドバイス"""
    if not ai_explain.ai_available():
        return "AIのカギ（GEMINI_API_KEY）が設定されていないので、AIのアドバイスは使えません。"
    facts = {k: v.get(k) for k in ("reasons", "weak", "estimate", "days_left", "today", "pace") if v.get(k) not in (None, "", [], {})}
    prompt = f"""あなたは{cfg['exam']}の 合格を 手伝う、具体的で 前向きな コーチです。受験者は{cfg['who']}です。
次は 学習アプリが 記録から 数えた 正確な データです。データに ないことは 書かない。数字は データの とおりに 使う。

{json.dumps(facts, ensure_ascii=False, indent=1)}

（reasons：まちがえたときに 本人が えらんだ 理由の 回数。weak：正答率が 低い 分野。estimate：分野ごとの 予想点と 合格ライン）

次の形で、400字くらいまで、です・ます調で 答えてください（強調は **語**）：
1. いまの 状態を 1〜2文で（よい点も 1つ）
2. まちがえ方の くせと、その 直し方（理由の 多い順に。例：用語があいまい → 用語カードを 毎日○語、計算ミス → 途中式を 書く 等）
3. この1週間の おすすめ（このアプリの「今日の10問」「苦手を解く」「用語カード」「学ぶ」「模試」「トレース練習」の どれを どれくらい）"""
    try:
        return _gen(prompt, 0.5) or "うまく作れませんでした。もう一度ためしてください。"
    except Exception as e:
        return f"AIのアドバイスを作れませんでした（{e}）。少し時間をおいて、もう一度ためしてください。"


def run(cfg, value=None):
    """cfg：sheet・exam・who・how・len・modes（模試の モード）・key（画面の 名前）。
    value（画面からの たのみごと）が あれば 先に 受けて、画面に わたす もの（args）を 返す"""
    ss = kzctx.state()
    me = kzctx.player_name()
    K = cfg["key"]
    if ss.get(f"{K}_rows_for") != me:       # この人の記録（ページを開いたときに1回だけ読む）
        try:
            ss[f"{K}_rows"] = kzctx.mine(history.read_history(cfg["sheet"]))
        except Exception:
            ss[f"{K}_rows"] = []
        ss[f"{K}_rows_for"] = me
    uid = kzctx.person_of()[0]
    memo_key = f"{uid or me}|{K}"            # 学習メモの キー：利用者ID（名前が 同じ 別の 家族の 人と まざらない）
    old_key = f"{me}|{K}"                    # 前の キー（名前）。新しい キーが まだ ない ときだけ 読む
    if me and ss.get(f"{K}_memo_for") != me:  # 学習メモ（別の 端末で 付けた 記録）も ひらいたときに 1回だけ 読む
        memo = {}
        try:
            rows = datastore.read(MEMO_TAB, MEMO_COLS, fresh=True)
            row = next((r for r in rows if r.get("キー") == memo_key), None)
            if not row and kzctx.name_is_unique(me):     # 前の キー（名前）は、ほかの 家族に 同じ 名前の 人が いない ときだけ
                row = next((r for r in rows if r.get("キー") == old_key), None)
            memo = json.loads(row.get("データ") or "{}") if row else {}
        except Exception as e:
            print(f"[学習メモ] 読みこみ: {type(e).__name__}: {e}", flush=True)
        ss[f"{K}_memo"] = {"at": time.time(), "data": memo if isinstance(memo, dict) else {}}
        ss[f"{K}_memo_for"] = me
    done = ss.setdefault(f"{K}_done", set())
    acked = ss.setdefault(f"{K}_acked", [])      # 保存できた 成績の nonce（画面は これを 見て「送りなおし」リストから 消す）
    if isinstance(value, dict) and value.get("nonce") and value["nonce"] not in done:
        _take(cfg, value, ss, me, memo_key, done, acked)
    stats, sessions, days = stats_from(ss[f"{K}_rows"], cfg["modes"])
    return {"user": me, "stats": stats, "sessions": sessions, "days": days, "ai": ss.get(f"{K}_ai"), "memo": ss.get(f"{K}_memo"),
            "acked": acked[-40:]}


def _take(cfg, val, ss, me, memo_key, done, acked):
    """画面からの たのみごと 1つ"""
    K = cfg["key"]
    rows = ss[f"{K}_rows"]
    kind = val.get("type")
    if kind not in ("log", "ask", "coach"):      # AI は 答えが できてから「済み」に する（とちゅうで 読み直しが 入っても やりなおせる）
        done.add(val["nonce"])
    if kind == "log":
        if not me:
            return
        done.add(val["nonce"])
        fields = {
            "モード": val.get("mode"), "内容": val.get("title"), "点数": val.get("total") if val.get("mode") in cfg["modes"] else "",
            "正解数": val.get("c"), "問題数": val.get("n"), "時間秒": val.get("secs"),
            "合否": ("合格ライン" if val.get("pass") else "不合格ライン") if val.get("pass") is not None else "",
            "正誤": json.dumps({"k": val.get("key"), "r": val.get("rows") or [], **({"why": val["why"]} if val.get("why") else {})}, separators=(",", ":"), ensure_ascii=False),
        }
        key = str(val.get("key") or "")
        if key and any(f'"k":{json.dumps(key, ensure_ascii=False)}' in str(r.get("正誤") or "") for r in rows):
            acked.append(val["nonce"])            # 送りなおし：もう 保存されている
            return
        where = history.log_result(cfg["sheet"], **fields)
        if where in ("mysql", "sheets", "outbox") or (where == "csv" and history.storage_label().startswith("このパソコン")):   # outbox：サーバーに あずけた（あとで 自動で 入る）
            # 読みなおさずに、手元の記録にも足しておく
            ss[f"{K}_rows"] = rows + [{"日時": time.strftime("%Y-%m-%d %H:%M:%S"), "名前": me, **fields}]
            acked.append(val["nonce"])
        else:
            done.discard(val["nonce"])            # 保存できなかった：画面が あとで 送りなおす
    elif kind == "memo":
        data = val.get("data")
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":")) if isinstance(data, dict) else ""
        if me and text and len(text) <= MEMO_MAX:
            if not datastore.put(MEMO_TAB, MEMO_COLS, "キー", {"キー": memo_key, "名前": me, "試験": cfg["exam"], "データ": text, "日時": time.strftime("%Y-%m-%d %H:%M:%S")}):
                return                            # 保存 できなかった（画面には 知らせて ある）
            ss[f"{K}_memo"] = {"at": (ss.get(f"{K}_memo") or {}).get("at"), "data": data}     # at は そのまま（画面で もう一度 まぜない）
        elif me and text:
            print(f"[学習メモ] 大きすぎるので 書かない（{len(text)}字）", flush=True)
    elif kind == "report":
        datastore.append(REPORT_TAB, REPORT_COLS, [{"日時": time.strftime("%Y-%m-%d %H:%M:%S"), "名前": me, "試験": cfg["exam"],
                                                    "問題ID": str(val.get("id") or ""), "内容": str(val.get("what") or "")[:60], "メモ": str(val.get("note") or "")[:500]}])
    elif kind == "ask" and val.get("mode") == "similar":
        try:
            ss[f"{K}_ai"] = {"nonce": val["nonce"], "id": val.get("id"), "sim": ai_explain.similar_question(val, cfg["exam"])}
        except Exception as e:
            print(f"[似た問題] {type(e).__name__}: {e}", flush=True)
            ss[f"{K}_ai"] = {"nonce": val["nonce"], "id": val.get("id"), "simErr": common.ai_error_text(e)}
        done.add(val["nonce"])
    elif kind == "ask":
        ss[f"{K}_ai"] = {"nonce": val["nonce"], "id": val.get("id"), "text": ask_ai(val, cfg), "q": val.get("extra") if val.get("follow") else ""}
        done.add(val["nonce"])
    elif kind == "coach":
        ss[f"{K}_ai"] = {"nonce": val["nonce"], "id": "__coach__", "text": coach(val, cfg)}
        done.add(val["nonce"])
