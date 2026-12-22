"""前の 記録に「家族ID」「利用者ID」を 入れる（記録の 持ち主を 名前ではなく IDで 決める ための 引っこし）。iMac の ~/server/kyouzai で：

    .venv-api/bin/python scripts/backfill_owner_ids.py           … 何を かえるか 見せる だけ（書きかえない）
    .venv-api/bin/python scripts/backfill_owner_ids.py --apply   … 書きかえる（先に バックアップを とって おくと 安心）

アプリは、IDの ない 前の 行を「同じ 家族の 人の 名前」で 読む ので、これを しなくても 今までの 記録は 出る。
ただ、別の 家族に 同じ 名前の 人が できると、IDの ない 行は どちらの ものか わからない。先に IDを 入れて おく。

- 名前が 1人の 利用者に だけ あう 行 → その 人の 家族ID・利用者ID を 入れる
- 2人 いじょうに あう（別の 家族に 同じ 名前）・だれにも あわない 行 → かえない（一覧に 出す）
- ストーリーの セーブ・漢字の とめはね にも 利用者ID を 入れる。学習メモ（資格の 教材）は キーを「利用者ID|教材」に
"""
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import history  # noqa: E402
import kzctx  # noqa: E402
import sqlstore  # noqa: E402
from api import config, db  # noqa: E402


def people():
    """名前の 形 → [(家族ID, 利用者ID)]（名前と 元の名前の 両方）"""
    out = {}
    for p in db.select("利用者", "1 = 1", []):
        for n in {p["名前"], p.get("元の名前") or ""}:
            if n:
                out.setdefault(kzctx.name_key(n), set()).add((p["家族ID"], p["利用者ID"]))
    return out


def owner(who, ppl):
    hits = ppl.get(kzctx.name_key(who)) or set()
    return next(iter(hits)) if len(hits) == 1 else (None if not hits else "many")


def fill(table, cols, ppl, apply, family=True, report=None):
    """IDの ない 行に IDを 入れる。かえた 数を 返す"""
    sqlstore.ensure(table, cols)
    q, ph = sqlstore._q, sqlstore._ph()
    rows = sqlstore._run(f"SELECT {q('_rid')}, {q('名前')} FROM {q(table)} WHERE {q('利用者ID')} IS NULL OR {q('利用者ID')} = ''", fetch=True)
    done = 0
    for rid, who in rows:
        o = owner(who, ppl)
        if o in (None, "many"):
            report[(table, str(who), "同じ 名前が 何人も いる" if o == "many" else "利用者に いない 名前")] += 1
            continue
        fam, uid = o
        if apply:
            if family:
                sqlstore._run(f"UPDATE {q(table)} SET {q('家族ID')} = {ph}, {q('利用者ID')} = {ph} WHERE {q('_rid')} = {ph}", [fam, uid, rid])
            else:
                sqlstore._run(f"UPDATE {q(table)} SET {q('利用者ID')} = {ph} WHERE {q('_rid')} = {ph}", [uid, rid])
        done += 1
    return done


def memo_keys(ppl, apply, report):
    """学習メモ：キー「名前|教材」→「利用者ID|教材」（新しい キーが もう ある ときは かえない）"""
    import exam_page
    tab, cols = exam_page.MEMO_TAB, exam_page.MEMO_COLS
    if tab not in sqlstore.tables():
        return 0
    rows = sqlstore.rows(tab, cols)
    keys = {r["キー"] for r in rows}
    done = 0
    for r in rows:
        name, _, kind = str(r.get("キー") or "").rpartition("|")
        o = owner(name, ppl)
        if not name or o in (None, "many"):
            continue
        new = f"{o[1]}|{kind}"
        if new == r["キー"] or new in keys:
            continue
        if apply:
            q, ph = sqlstore._q, sqlstore._ph()
            sqlstore._run(f"UPDATE {q(tab)} SET {q('キー')} = {ph} WHERE {q('キー')} = {ph}", [new, r["キー"]])
        keys.add(new)
        done += 1
    return done


def main(apply=False):
    sqlstore.configure(config.db_config())
    if not sqlstore.enabled():
        raise SystemExit("MySQL（または KZ_SQLITE）に つながって いません")
    ppl = people()
    report = Counter()
    have = set(sqlstore.tables())
    total = 0
    for sheet in history.SHEETS:
        if sheet not in have:
            continue
        n = fill(sheet, history.columns(sheet), ppl, apply, report=report)
        if n:
            print(f"{sheet}：{n}行 に IDを 入れ{'た' if apply else 'る'}")
        total += n
    import story_profile
    from kz_apps import kanji
    for tab, cols in ((story_profile.SHEET, story_profile.HEADER), (kanji.TH_TAB, kanji.TH_COLS)):
        if tab in have:
            n = fill(tab, cols, ppl, apply, family=False, report=report)
            if n:
                print(f"{tab}：{n}行 に 利用者IDを 入れ{'た' if apply else 'る'}")
            total += n
    n = memo_keys(ppl, apply, report)
    if n:
        print(f"学習メモ：{n}行 の キーを 利用者IDに {'した' if apply else 'する'}")
    for (tab, who, why), c in sorted(report.items()):
        print(f"  かえない：{tab}「{who}」{c}行（{why}）")
    print(("書きかえました" if apply else "見る だけ（--apply で 書きかえ）") + f"：{total}行")


if __name__ == "__main__":
    main("--apply" in sys.argv)
