"""Google スプレッドシート → MySQL に データを うつす（何回 やり直しても よい）。
iMac の ~/server/kyouzai で：
    .venv/bin/python migrate_to_mysql.py          … 下見（スプレッドシートを 読んで、表と 行数を 出す だけ。何も 書かない）
    .venv/bin/python migrate_to_mysql.py --check  … MySQL に つながるか だけ 確かめる（ためしの 表を 作って 消す）
    .venv/bin/python migrate_to_mysql.py --run    … うつす（MySQL の 同じ名前の 表を まるごと 書きかえて、1マスずつ 答え合わせ）
.streamlit/secrets.toml の gcp_service_account・SPREADSHEET_ID・KAKEIBO_SPREADSHEET_ID・[mysql] を 使う。
- 教材の スプレッドシート：タブの 名前 ＝ 表の 名前
- 家計簿の スプレッドシート：「家計簿_」＋タブの 名前（kb_store.SQL_PREFIX）
- 中身は 画面に 出ている 文字の まま（スプレッドシートを 読んだ ときに アプリが 見ていた ものと 同じ）
- スプレッドシートは 読む だけ。消したり 書きかえたり しない
"""
import sys
import time
import tomllib
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import sqlstore  # noqa: E402

KB_PREFIX = "家計簿_"


def secrets():
    with open(HERE / ".streamlit" / "secrets.toml", "rb") as f:
        return tomllib.load(f)


def header_of(head):
    """列の 名前：空なら「列N」、同じ 名前が 2つ あれば「名前_2」"""
    out, seen = [], {}
    for i, h in enumerate(head):
        h = str(h).strip() or f"列{i + 1}"
        if h in seen:
            seen[h] += 1
            h = f"{h}_{seen[h]}"
        else:
            seen[h] = 1
        out.append(h)
    return out


def table_rows(values):
    """get_all_values の 結果 → (列, 行の一覧)。中身が ぜんぶ 空の 行は とばす（アプリも 読まない）"""
    if not values:
        return [], []
    cols = header_of(values[0])
    rows = []
    for v in values[1:]:
        v = list(v) + [""] * len(cols)
        if any(str(x) != "" for x in v):
            rows.append({c: str(v[i]) for i, c in enumerate(cols)})
    return cols, rows


def kb_tables():
    """家計簿・買い物リストが 使う 表の 名前（kb_store.TABLES）"""
    sys.path.insert(0, str(HERE / "kakeibo"))
    import kb_store
    return set(kb_store.TABLES)


def sheets_of(book, prefix):
    """prefix：文字なら 全部の 表に 付ける。関数なら タブの 名前 → 表の 名前"""
    name = prefix if callable(prefix) else (lambda t: prefix + t)
    out = []
    wss = book.worksheets()
    for i, ws in enumerate(wss, 1):
        print(f"  読んでいます（{i}/{len(wss)}）：{name(ws.title)}", flush=True)
        values = ws.get_all_values()
        time.sleep(1.1)                     # Google の 読みこみ 回数の 上限（1分に 60回）に かからない ように
        cols, rows = table_rows(values)
        if cols:
            out.append((name(ws.title), cols, rows))
    return out


def check(table, cols, rows):
    """MySQL から 読みなおして、行の数と 1マスずつ 比べる。ちがう ところを 返す"""
    got = sqlstore.rows(table, cols)
    bad = []
    if len(got) != len(rows):
        bad.append(f"行の数が ちがう（スプレッドシート {len(rows)} 行・MySQL {len(got)} 行）")
    for i, (a, b) in enumerate(zip(rows, got)):
        for c in cols:
            if a[c] != b[c]:
                bad.append(f"{i + 2}行目「{c}」：{a[c][:30]!r} → {b[c][:30]!r}")
                if len(bad) > 5:
                    return bad
    return bad


def migrate(books, run):
    """books：[(本, 表の名前の頭)]。run が False なら 書かない"""
    plan = []
    for book, prefix in books:
        plan += sheets_of(book, prefix)
    print()
    names = [t for t, _, _ in plan]
    dup = {t for t in names if names.count(t) > 1}
    if dup:
        raise SystemExit(f"同じ 名前の 表が あります：{dup}")
    total_ng = 0
    for table, cols, rows in plan:
        size = sum(len(v) for r in rows for v in r.values())
        line = f"{table}：{len(rows)} 行・{len(cols)} 列・{size:,} 文字"
        if not run:
            print("  " + line)
            continue
        sqlstore.replace(table, cols, rows)
        bad = check(table, cols, rows)
        total_ng += bool(bad)
        print(("  ✓ " if not bad else "  ✗ ") + line)
        for b in bad:
            print("      " + b)
    return plan, total_ng


def use_mysql(s):
    if "mysql" not in s:
        raise SystemExit("secrets.toml に [mysql] が ありません")
    cfg = {k: v for k, v in s["mysql"].items() if k != "enabled"}
    sqlstore._cfg = lambda: dict(cfg)                    # Streamlit の 外なので、secrets.toml を 直接 使う（enabled に かかわらず）


def check_db(s):
    use_mysql(s)
    t = "_つながるか_確認"
    sqlstore.replace(t, ["キー", "文字"], [{"キー": "1", "文字": "はばぱ漢字😀"}])
    ok = sqlstore.rows(t, ["キー", "文字"]) == [{"キー": "1", "文字": "はばぱ漢字😀"}]
    sqlstore._run(f"DROP TABLE {sqlstore._q(t)}")
    sqlstore._ready.clear()
    print("MySQL に つながりました。日本語・絵文字も 正しく 保存できます。" if ok else "つながりましたが、文字が 正しく 保存されません（文字コードの 設定を 見なおして ください）")
    return ok


def main():
    run = "--run" in sys.argv
    s = secrets()
    if "--check" in sys.argv:
        sys.exit(0 if check_db(s) else 1)
    if run:
        use_mysql(s)
    import gspread
    gc = gspread.service_account_from_dict(dict(s["gcp_service_account"]))
    main_id, kb_id = s["SPREADSHEET_ID"], s.get("KAKEIBO_SPREADSHEET_ID")
    if kb_id and kb_id != main_id:
        books = [(gc.open_by_key(main_id), ""), (gc.open_by_key(kb_id), KB_PREFIX)]
    else:
        # 教材と 家計簿が 同じ スプレッドシート：家計簿・買い物リストの タブだけ「家計簿_」を 付ける
        kb = kb_tables()
        books = [(gc.open_by_key(main_id), lambda t: KB_PREFIX + t if t in kb else t)]
        print("教材と 家計簿は 同じ スプレッドシートです（家計簿・買い物リストの タブだけ「家計簿_」を 付けます）")
    print("うつします（MySQL の 同じ名前の 表は まるごと 書きかえ）…" if run else "下見（何も 書きません）：")
    print("スプレッドシートを 1つずつ 読みます（Google の 回数の 上限に かからない ように、1つ 約1秒 待ちます）", flush=True)
    plan, ng = migrate(books, run)
    print(f"\n表 {len(plan)} 個・行 {sum(len(r) for _, _, r in plan):,} 行")
    if run:
        print("ぜんぶ 一致しました。" if not ng else f"一致しない 表が {ng} 個 あります（上の ✗）。")
        if ng:
            sys.exit(1)
    else:
        print("うつす ときは：.venv/bin/python migrate_to_mysql.py --run")


if __name__ == "__main__":
    main()
