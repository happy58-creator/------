"""週ごとの 学習レポート（おうちの人向け）。1人ずつ、7日ぶんの 記録を まとめて、AI（2.5 → 3.5 Lite）が 短く 書く。
- 数字（回数・平均点・苦手）は アプリが 記録から 数える（正確）。AI は それを 読みやすい 文に するだけ
- 作った レポートは「週レポート」タブに 保存（同じ人・同じ週は 作りなおすまで 回数を 使わない）"""
import json
import time
from datetime import date, datetime, timedelta

import common
import datastore
import history
import kzctx

TAB, COLS = "週レポート", ["キー", "名前", "週", "レポート", "日時"]
# ITパスポート・基本情報の 分野の 名前（問題IDの 頭 → 分野）
EXAM_CATS = {
    "ITパスポート": dict(S01="企業活動", S02="法務", S03="経営戦略マネジメント", S04="技術戦略マネジメント", S05="ビジネスインダストリ", S06="システム戦略",
                       S07="システム企画", M08="システム開発技術", M09="ソフトウェア開発管理技術", M10="プロジェクトマネジメント", M11="サービスマネジメント",
                       M12="システム監査", T13="基礎理論", T14="アルゴリズムとプログラミング", T15="コンピュータ構成要素", T16="システム構成要素",
                       T17="ソフトウェア", T18="ハードウェア", T19="情報デザイン", T20="情報メディア", T21="データベース", T22="ネットワーク", T23="セキュリティ"),
    "基本情報": dict(T01="基礎理論", T02="アルゴリズムとプログラミング", T03="コンピュータ構成要素", T04="システム構成要素", T05="ソフトウェア", T06="ハードウェア",
                   T07="ユーザーインタフェース", T08="情報メディア", T09="データベース", T10="ネットワーク", T11="セキュリティ", M12="システム開発技術",
                   M13="ソフトウェア開発管理技術", M14="プロジェクトマネジメント", M15="サービスマネジメント", M16="システム監査", S17="システム戦略",
                   S18="システム企画", S19="経営戦略マネジメント", S20="技術戦略マネジメント", S21="ビジネスインダストリ", S22="企業活動", S23="法務",
                   B1="科目B アルゴリズム", B2="科目B セキュリティ", TR="科目B トレース練習", RD="科目B 読み方ドリル"),
}
WHY = {"term": "用語・知識が あいまい", "read": "問題文を 読みちがえた", "calc": "計算・トレースの ミス", "two": "2つで 迷った", "guess": "勘で 答えた"}


def exam_detail(sheet, rows):
    """ITパスポート・基本情報：分野ごとの 正答率（苦手・得意）と、まちがえた理由の 回数"""
    names, per, why = EXAM_CATS[sheet], {}, {}
    for r in rows:
        try:
            rec = json.loads(r.get("正誤") or "{}")
        except ValueError:
            continue
        if not isinstance(rec, dict):
            continue
        for x in rec.get("r") or []:
            if isinstance(x, list) and len(x) >= 2:
                cat = str(x[0]).split("-")[0]
                cat = cat if cat in names else str(x[0])[:2]
                if cat in names:
                    a = per.setdefault(cat, [0, 0])
                    a[1] += 1
                    a[0] += 1 if x[1] else 0
        for k, n in (rec.get("why") or {}).items():
            why[WHY.get(k, k)] = why.get(WHY.get(k, k), 0) + int(n or 0)
    out = {}
    rated = sorted(((c, n, t) for c, (n, t) in per.items() if t >= 3), key=lambda x: x[1] / x[2])
    if rated:
        out["苦手な分野"] = [f"{names[c]} {round(n * 100 / t)}%（{n}/{t}問）" for c, n, t in rated[:3] if n / t < 0.7]
        out["よくできた分野"] = [f"{names[c]} {round(n * 100 / t)}%（{n}/{t}問）" for c, n, t in rated[::-1][:3] if n / t >= 0.7]
    if why:
        out["まちがえた理由（本人が えらんだ 回数）"] = why
    return {k: v for k, v in out.items() if v}


SUBJECTS = ["計算", "国語", "漢字", "英語", "スピーキング", "タイピング", "プログラミング", "ITパスポート", "基本情報", "学習"]


def week_range(offset=0):
    """offset=0：今週（月曜〜今日）、1：先週（月〜日）。(はじめ, おわり) の 日付"""
    today = date.today()
    mon = today - timedelta(days=today.weekday()) - timedelta(weeks=offset)
    return mon, (today if offset == 0 else mon + timedelta(days=6))


def _num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def facts_of(name, start, end):
    """その人・その期間の 教科ごとの まとめ（AI に わたす 正確な データ）"""
    a, b = start.strftime("%Y-%m-%d"), (end + timedelta(days=1)).strftime("%Y-%m-%d")
    out, days = [], set()
    for sheet in SUBJECTS:
        rows = [r for r in kzctx.mine(history.read_history(sheet), name) if a <= str(r.get("日時")) < b]
        if not rows:
            continue
        days |= {str(r.get("日時"))[:10] for r in rows}
        sc = [v for v in (_num(r.get("点数")) for r in rows) if v is not None]
        f = {"教科": sheet, "回数": len(rows)}
        if sc:
            f["平均点"] = round(sum(sc) / len(sc), 1)
            f["最高点"] = max(sc)
        miss, good = [], []
        for r in rows:
            try:
                rec = json.loads(r.get("詳細") or "{}")
            except ValueError:
                rec = {}
            for x in (rec.get("r") or []) if isinstance(rec, dict) else []:
                if len(x) >= 4:
                    (good if x[3] else miss).append(str(x[0]).split("\n")[0][:30])
        if miss:
            f["まちがえた問題の例"] = list(dict.fromkeys(miss))[:6]
            f["正答率"] = f"{round(len(good) * 100 / (len(good) + len(miss)))}%"
        if sheet == "漢字":
            f["書き方"] = sorted({str(r.get("モード")) for r in rows})
        if sheet in ("ITパスポート", "基本情報"):
            c, n = sum(int(_num(r.get("正解数")) or 0) for r in rows), sum(int(_num(r.get("問題数")) or 0) for r in rows)
            if n:
                f["正答率"] = f"{round(c * 100 / n)}%（{c}/{n}問）"
            f.update(exam_detail(sheet, rows))
            mock = [f"{r.get('内容')} {r.get('点数')}点（{r.get('合否')}）" for r in rows if str(r.get("点数") or "").strip()]
            if mock:
                f["模試"] = mock[-4:]
        if sheet == "学習":
            f["まなんだ単元"] = list(dict.fromkeys(str(r.get("単元名") or r.get("単元")) for r in rows))[:6]
        if sheet in ("英語", "スピーキング", "国語", "プログラミング"):
            kinds = [str(r.get("コース") or r.get("テーマ") or r.get("言語") or "") for r in rows]
            f["内容"] = list(dict.fromkeys(k for k in kinds if k))[:5]
        out.append(f)
    return out, sorted(days)


def make(name, offset=0, remake=False):
    """{"week": "11/23〜11/29", "facts": [...], "days": n, "report": {...} or None, "made": 日時}"""
    start, end = week_range(offset)
    label = f"{start.month}/{start.day}〜{end.month}/{end.day}"
    uid = kzctx.person_of(name)[0]
    key = f"{uid or name}|{start.isoformat()}"             # 利用者IDで（ほかの 家族の 同じ 名前の 子と まざらない）
    old_key = f"{name}|{start.isoformat()}"                # 前の キー（名前）：ほかの 家族に 同じ 名前の 人が いない ときだけ 読む
    facts, days = facts_of(name, start, end)
    res = {"week": label, "facts": facts, "days": len(days), "report": None, "made": ""}
    rows = datastore.read(TAB, COLS, fresh=True)
    old = next((r for r in rows if r.get("キー") == key), None) or (
        next((r for r in rows if r.get("キー") == old_key), None) if uid and kzctx.name_is_unique(name) else None)
    if old and not remake:
        try:
            res["report"], res["made"] = json.loads(old.get("レポート") or ""), old.get("日時", "")
            return res
        except ValueError:
            pass
    if not facts:
        return res
    if not remake and offset == 0 and not old:
        return res                              # 今週は「作る」を 押したときだけ 作る（回数の 節約）
    res["report"] = _ai(name, label, facts, len(days))
    res["made"] = time.strftime("%Y-%m-%d %H:%M:%S")
    datastore.put(TAB, COLS, "キー", {"キー": key, "名前": name, "週": label, "レポート": json.dumps(res["report"], ensure_ascii=False), "日時": res["made"]})
    return res


def _ai(name, label, facts, days):
    from google.genai import types
    prompt = f"""あなたは 家庭学習を 見守る、あたたかくて 具体的な 先生です。{name}さんの {label} の 学習記録を、おうちの人向けに まとめてください。
次の データは アプリの 記録から 数えた 正確な 値です。データに ない ことは 書かない。数字は データの とおりに 使う。

学習した日数：{days}日
{json.dumps(facts, ensure_ascii=False, indent=1)}

次の JSON だけで 答えてください：
{{"summary": "1週間の ようすを 2〜3文で（何を どれくらい がんばったか、のびた所）",
  "good": ["よかった点（具体的に。教科名と 数字を 入れる）", "…（2〜3個）"],
  "next": ["来週の おすすめ（苦手や まちがえた問題から。アプリの どの練習を するか まで。ITパスポート・基本情報は 苦手な分野と まちがえた理由に 合わせて）", "…（1〜3個）"],
  "praise": "{name}さん本人への ひとこと（ひらがな多め、1文）"}}"""
    res = common.get_gemini_client().models.generate_content(
        model=getattr(common, "GEMINI_CHEAP", common.GEMINI_MODEL), contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0.4))
    d = json.loads(res.text)
    return {"summary": str(d.get("summary") or ""), "good": [str(x) for x in (d.get("good") or [])][:3],
            "next": [str(x) for x in (d.get("next") or [])][:3], "praise": str(d.get("praise") or "")}
