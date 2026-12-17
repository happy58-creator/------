"""せいせきの履歴の 記録を しらべる（何も 書きかえない）。iMac の ~/server/kyouzai で：

    .venv-api/bin/python scripts/check_history.py

表ごとに：行の数・名前ごとの 数・日時の 書き方（引っこし前の「2026/10/12」などが ないか）・月ごとの 数。
さいごに 利用者の 名前と、記録の 名前が 合って いるか（合わないと その人の 画面に 出ない）。
"""
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import history  # noqa: E402
import sqlstore  # noqa: E402
from api import config, db  # noqa: E402


def kind(v):
    t = str(v)
    if re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$", t):
        return "ふつう（2026-10-12 09:05:00）"
    if re.match(r"^\d{4}/", t):
        return "スラッシュ（2026/10/12 …）"
    if re.match(r"^\d{1,2}/\d{1,2}/\d{4}", t):
        return "月/日/年（10/12/2026 …）"
    if re.match(r"^\d+(\.\d+)?$", t):
        return "数（スプレッドシートの 日付の 数）"
    return "その他"


def main():
    sqlstore.configure(config.db_config())
    if not sqlstore.enabled():
        raise SystemExit("MySQL（または KZ_SQLITE）に つながって いません")
    have = set(sqlstore.tables())
    names_in_records = Counter()
    print("=== 表ごと ===")
    for sheet in history.SHEETS:
        if sheet not in have:
            print(f"\n■ {sheet}：表が ありません")
            continue
        raw = sqlstore.rows(sheet, history.BASE_COLUMNS + history.SHEETS[sheet])
        print(f"\n■ {sheet}：{len(raw)} 行")
        if not raw:
            continue
        by_name = Counter(str(r.get("名前", "")) for r in raw)
        names_in_records.update(by_name)
        print("  名前：" + "、".join(f"{n or '（空）'} {c}" for n, c in by_name.most_common(10)))
        kinds = {}
        for r in raw:
            kinds.setdefault(kind(r.get("日時", "")), []).append(str(r.get("日時", "")))
        for k, v in kinds.items():
            print(f"  日時の 書き方：{k} … {len(v)} 行（例：{v[0]!r}）")
        months = Counter(history.norm_datetime(history.sqlstore.numericise(r.get("日時", "")))[:7] for r in raw)
        print("  月ごと：" + "、".join(f"{m} {c}" for m, c in sorted(months.items())[-8:]))
    print("\n=== 利用者の 名前（記録には 元の名前、なければ 名前 で 入る）===")
    db.init()
    profs = db.select("利用者", "1 = 1", [])
    want = set()
    for p in profs:
        use = p.get("元の名前") or p.get("名前")
        want.add(str(use))
        print(f"  {p.get('名前')}（元の名前：{p.get('元の名前') or 'なし'}・{p.get('状態')}）→ 記録の 名前「{use}」：{names_in_records.get(str(use), 0)} 行")
    other = {n: c for n, c in names_in_records.items() if n not in want}
    if other:
        print("\n=== どの 利用者とも 合わない 記録の 名前（その人の 画面には 出ない）===")
        for n, c in sorted(other.items(), key=lambda x: -x[1]):
            print(f"  「{n}」 {c} 行")


if __name__ == "__main__":
    main()
