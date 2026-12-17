"""記録の「名前」を、利用者の 名前 1つの 書き方に そろえる。iMac の ~/server/kyouzai で：

    .venv-api/bin/python scripts/unify_names.py           … 何を かえるか 見せる だけ（書きかえない）
    .venv-api/bin/python scripts/unify_names.py --apply   … 書きかえる（先に バックアップを とって おくと 安心）

ログインは「のがみまさき」「のがみ まさき」「のがみ　まさき」の どれでも 通る ので、前は 記録の 名前が
いろいろな 書き方で 入って いた。アプリは すき間・全角半角の ちがいを 同じ 人として 見る ように した ので、
これを しなくても 記録は 出る。これは データを きれいに する ため（ほかの 道具で 見る とき・数える とき に 1人に なる）。

そろえ先：利用者の「元の名前」（なければ「名前」）。すき間・全角半角を とって 同じ に なる 名前だけ かえる。
ストーリーの セーブは、そろえ先の 名前の セーブが もう あれば かえない（2つの セーブを まぜない。一覧に 出す）。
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

STORY = "ストーリー保存"


def main(apply=False):
    sqlstore.configure(config.db_config())
    if not sqlstore.enabled():
        raise SystemExit("MySQL（または KZ_SQLITE）に つながって いません")
    canon = {}
    for p in db.select("利用者", "1 = 1", []):
        name = p["元の名前"] or p["名前"]
        k = kzctx.name_key(name)
        if k in canon and canon[k] != name:
            print(f"⚠️ 同じに 見える 利用者が 2人 います：「{canon[k]}」と「{name}」（この 名前は かえません）")
            canon[k] = None
        else:
            canon.setdefault(k, name)
    have = set(sqlstore.tables())
    q, ph = sqlstore._q, sqlstore._ph()
    total = 0
    for table in list(history.SHEETS) + [STORY]:
        if table not in have:
            continue
        names = Counter(str(r[0]) for r in sqlstore._run(f"SELECT {q('名前')} FROM {q(table)}", fetch=True))
        for old, n in sorted(names.items()):
            new = canon.get(kzctx.name_key(old))
            if not new or new == old:
                continue
            if table == STORY and names.get(new):
                print(f"  {table}：「{old}」の セーブは かえません（「{new}」の セーブが もう あります）")
                continue
            print(f"  {table}：「{old}」→「{new}」 {n} 行")
            total += n
            if apply:
                sqlstore._run(f"UPDATE {q(table)} SET {q('名前')} = {ph} WHERE {q('名前')} = {ph}", [new, old])
    if not total:
        print("そろえる 記録は ありません。")
    elif apply:
        print(f"{total} 行を そろえました。")
    else:
        print(f"ぜんぶで {total} 行。書きかえる ときは --apply を つけて もう一度。")


if __name__ == "__main__":
    main(apply="--apply" in sys.argv[1:])
