"""せいせきの履歴：これまでの記録を見る（管理者は みんなの記録）。
画面はぜんぶ JavaScript（web/seiseki）。Python は「まとめ（表ごとの 回数・点・日ごとの 回数）」「えらんだシートの記録を読む」「その回の結果をPDFにする」など。
スプレッドシートの読みこみをへらすため、シートごとの記録は60秒だけセッションにとっておく。"""
import json
import time

import auth
import common
import history
import js_page
import kzctx
import pdfgen
import voice_store

ss = kzctx.SS
ADMIN_ONLY = {"ログイン", "入力チェック"}   # ログインの記録・ふざけた入力の記録は管理者だけ
HIDDEN = {"詳細", "正誤", "家族ID", "利用者ID", "記録キー"}                    # 長いので表には出さない（詳細は PDF で見る）


def _who():
    """（管理者か, 自分の 名前, 見られる シート）"""
    admin = auth.is_admin()
    return admin, kzctx.player_name(), [s for s in history.SHEETS if s not in ADMIN_ONLY or admin]


def rows_of(sheet):
    """この人が見てよい記録（新しい順ではなく、記録した順）。60秒はとっておいたものを使う"""
    admin, me, sheets = _who()
    cache = ss.setdefault("hist_cache", {})
    hit = cache.get(sheet)
    if not hit or time.time() - hit[0] > 60:
        try:
            rows = history.read_history(sheet)
        except Exception:
            rows = []
        hit = cache[sheet] = (time.time(), rows)
    rows = hit[1]
    return kzctx.family_rows(rows) if admin else kzctx.mine(rows)     # 管理者でも 自分の 家族の 記録だけ


# 表ごとの 見せ方：labels＝1行の 説明に 使う 列（さいしょの 列で しぼりこめる）、score＝点の 列、result＝勝ち負けの 列
VIEW = {
    "計算": {"labels": ["コース", "計算"], "score": "点数"},
    "連打": {"labels": ["コース秒数", "ランク"], "score": "回数", "unit": "回"},
    "国語": {"labels": ["テーマ", "科目"], "score": "点数"},
    "学習": {"labels": ["教科", "単元名"]},
    "タイピング": {"labels": ["種類", "テーマ", "モード"], "score": "点数"},
    "漢字": {"labels": ["学年", "モード"], "score": "点数"},
    "プログラミング": {"labels": ["言語", "テーマ"], "score": "点数"},
    "英語": {"labels": ["コース", "テーマ"], "score": "点数"},
    "スピーキング": {"labels": ["モード", "テーマ"], "score": "点数"},
    "チェス": {"labels": ["あそびかた", "難易度"], "result": "結果"},
    "ボードゲーム": {"labels": ["ゲーム", "難易度"], "result": "結果"},
    "オンライン対戦": {"labels": ["ゲーム", "相手"], "result": "結果"},
    "トランプ": {"labels": ["ゲーム", "人数"], "result": "結果"},
    "ストーリー": {"labels": ["難易度", "クリアしたステージ"], "result": "結果"},
    "ITパスポート": {"labels": ["モード", "内容"], "score": "点数"},
    "基本情報": {"labels": ["モード", "内容"], "score": "点数"},
    "ログイン": {"labels": ["操作", "種類"]},
    "入力チェック": {"labels": ["ページ", "理由"]},
}
STUDY = {"計算", "国語", "学習", "タイピング", "漢字", "プログラミング", "英語", "スピーキング", "ITパスポート", "基本情報"}
WIN = ("勝ち", "かち", "勝利", "クリア", "1位")


def _num(v):
    try:
        return float(str(v).replace(",", ""))
    except (TypeError, ValueError):
        return None


def summary(name):
    """まとめ：表ごとの 回数・さいご・ベスト・平均・さいきんの 点と、日ごとの 回数（84日）"""
    from datetime import date, timedelta
    admin, me, sheets = _who()
    name = name if admin else me
    since = (date.today() - timedelta(days=83)).isoformat()
    days, out = {}, []
    for sheet in sheets:
        rows = sorted(kzctx.mine(rows_of(sheet), name) if name else rows_of(sheet), key=lambda r: str(r.get("日時", "")))
        if not rows:
            continue
        v = VIEW.get(sheet, {})
        last = rows[-1]
        item = {"sheet": sheet, "count": len(rows), "last": str(last.get("日時", ""))[:16],
                "label": "・".join(str(last.get(c)) for c in v.get("labels", [])[:2] if str(last.get(c, "")).strip()),
                "study": sheet in STUDY, "unit": v.get("unit", "点" if v.get("score") == "点数" else "")}
        if v.get("score"):
            sc = [x for x in (_num(r.get(v["score"])) for r in rows) if x is not None]
            if sc:
                item.update(best=max(sc), avg=round(sum(sc) / len(sc), 1), lastScore=sc[-1], recent=sc[-12:])
        if v.get("result"):
            res = [str(r.get(v["result"], "")) for r in rows]
            item.update(wins=sum(1 for x in res if any(w in x for w in WIN)), games=len(res))
        week = (date.today() - timedelta(days=6)).isoformat()
        item["week"] = sum(1 for r in rows if str(r.get("日時", ""))[:10] >= week)
        out.append(item)
        for r in rows:
            d = str(r.get("日時", ""))[:10]
            if d >= since:
                k = days.setdefault(d, [0, 0])
                k[0] += 1
                k[1] += sheet in STUDY
    out.sort(key=lambda x: x["last"], reverse=True)
    return {"name": name, "items": out, "days": days}


def rec_key(r):
    try:
        return json.loads(r.get("詳細") or "").get("a") or ""
    except Exception:
        return ""


def people():
    """管理者が レポートを 見られる人（ユーザーの 一覧）"""
    admin, me, sheets = _who()
    if not admin:
        return [me]
    ppl = kzctx.family_people()                     # 自分の 家族の 人だけ（別の 家族の 子は 出さない）
    if ppl:
        names = [p["names"][0] for p in ppl if p.get("names")]
    else:
        try:
            names = [str(u.get("名前")) for u in (auth._load_users() or []) if str(u.get("名前") or "").strip() and not auth.is_guest_row(u)]
        except Exception:
            names = []
    # 同じ 人の 名前（すき間・全角半角だけ ちがう もの）は 1人に まとめる（自分の 書き方を 先に）
    out = {kzctx.name_key(me): me}
    for n in names:
        out.setdefault(kzctx.name_key(n), n)
    return sorted(out.values())


def handle(v):
    admin, me, sheets = _who()
    t, sheet = v.get("type"), v.get("sheet")
    if t == "report":                                # 週の レポート（自分の分。管理者は えらんだ人）
        import weekly_report
        name = str(v.get("name") or me) if admin else me
        try:
            return weekly_report.make(name, int(v.get("offset") or 0), bool(v.get("remake")))
        except Exception as e:
            print(f"[週レポート] {type(e).__name__}: {e}", flush=True)
            return {"error": common.ai_error_text(e) if hasattr(common, "ai_error_text") else f"レポートを 作れなかったよ（{e}）"}
    if t == "summary":
        return {"summary": summary(str(v.get("name") if v.get("name") is not None else me))}
    if sheet not in sheets:
        return {"error": "そのシートは見られないよ"}
    if t == "load":
        if v.get("fresh"):
            ss.get("hist_cache", {}).pop(sheet, None)
        rows = rows_of(sheet)
        cols = [c for c in history.BASE_COLUMNS + history.SHEETS[sheet] if c not in HIDDEN]
        out = [{**{c: r.get(c, "") for c in cols}, "_i": i, "_pdf": bool(str(r.get("詳細") or "").strip())} for i, r in enumerate(rows)]
        res = {"sheet": sheet, "cols": cols, "rows": out, "view": VIEW.get(sheet, {})}
        if sheet == "スピーキング":                    # 録音が残っている回（_rec：キー、_lock：鍵）
            keys = voice_store.keys_of(None if admin else me)
            for o, r in zip(out, rows):
                k = rec_key(r)
                if k:
                    o["_rec"], o["_lock"], o["_gone"] = (k, keys[k], False) if k in keys else ("", False, True)
            res["locks"] = sum(1 for x in keys.values() if x) if not admin else None
            res["lockMax"], res["keep"] = voice_store.LOCKS, voice_store.KEEP
        return res
    if t in ("voice", "lock"):                       # 録音を聞く・鍵をかける（自分の録音だけ。管理者はみんなの）
        key = str(v.get("key") or "")
        data = voice_store.load(key)
        if not data:
            return {"error": "この録音は もう残っていないよ（新しい10回と、鍵をかけた回だけ残ります）"}
        fam_names = [n for p in kzctx.family_people() for n in p.get("names") or []]
        if (not admin and not kzctx.same_name(data["name"], me)) or (admin and fam_names and not any(kzctx.same_name(data["name"], n) for n in fam_names)):
            return {"error": "この録音は 聞けないよ"}
        if t == "voice":
            return {"key": key, **data}
        ok, msg, count = voice_store.set_lock(key, bool(v.get("on")), data["name"])
        return {"key": key, "ok": ok, "msg": msg, "lock": bool(v.get("on")) if ok else data["lock"], "locks": count}
    if t == "pdf":
        rows = rows_of(sheet)
        i = int(v.get("i", -1))
        if not 0 <= i < len(rows):
            return {"error": "記録が見つからないよ。もう一度 読みこんでね"}
        pdf = pdfgen.pdf_from_history(rows[i])
        if pdf is None:
            return {"error": "この記録は 詳細が 読みこめませんでした"}
        return {"pdf": js_page.pdf_b64(pdf), "i": i}
    return {}


def run(value=None):
    admin, me, sheets = _who()
    return js_page.serve("hist", value, handle, lambda: dict(
        sheets=sheets, admin=admin, me=me, storage=history.storage_label(), people=people() if admin else [me]))
