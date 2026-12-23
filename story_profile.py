"""ストーリーモードの保存（ログインした名前ごとに1つのプロフィール）

読み込みと保存は load_profile / save_profile の2つだけで行う。
成績の履歴と同じ Google スプレッドシートの「ストーリー保存」タブに、1人1行の JSON で置く。
スプレッドシートが未設定なら、手元の history/story/ フォルダに JSON ファイルで置く。
"""
import json
import re
import time

import history
import kzctx
import sqlstore
import story_logic

SHEET = "ストーリー保存"
HEADER = ["名前", "データ", "更新日時", "利用者ID"]       # 利用者ID：セーブの 持ち主（名前が 同じ 別の 家族の 人と まざらない）
LOCAL_DIR = history.LOCAL_DIR / "story"


def _worksheet(book):
    import gspread

    try:
        return book.worksheet(SHEET)
    except gspread.WorksheetNotFound:
        ws = book.add_worksheet(title=SHEET, rows=200, cols=len(HEADER))
        ws.append_row(HEADER)
        return ws


def _local_path(user_id):
    safe = re.sub(r'[\\/:*?"<>|\s]', "_", user_id)
    return LOCAL_DIR / f"{safe}.json"


def _row_of(user_id):
    """この人の セーブの 行（名前の すき間・全角半角の ちがいは 同じ 人。同じ 人の 行が いくつか あれば 新しい ほう）"""
    uid = kzctx.person_of(user_id)[0]
    every = sqlstore.rows(SHEET, HEADER)
    if uid:                                   # 利用者IDの ある 行（新しい 書き方）
        own = sorted((r for r in every if r.get("利用者ID") == uid), key=lambda r: str(r.get("更新日時") or ""))
        if own:
            return own[-1]
    if not kzctx.name_is_unique(user_id):     # ほかの 家族に 同じ 名前の 人が いる：名前だけの 前の 行は 使わない（まちがえて 読まない）
        return None
    rows = [r for r in every if not r.get("利用者ID") and story_logic._same_name(r["名前"], user_id)]     # 前の 行（名前だけ）
    exact = [r for r in rows if r["名前"] == user_id]
    rows = sorted(exact or rows, key=lambda r: str(r.get("更新日時") or ""))
    return rows[-1] if rows else None


def load_profile(user_id):
    """プロフィールを読み込む。なければ新しいプロフィール"""
    book = None if sqlstore.enabled() else history._spreadsheet()
    raw = None
    if sqlstore.enabled():
        row = _row_of(user_id)
        raw = (row or {}).get("データ") or None
    elif book is not None:
        ws = _worksheet(book)
        names = ws.col_values(1)
        if user_id in names:
            raw = ws.cell(names.index(user_id) + 1, 2).value
    else:
        path = _local_path(user_id)
        if path.exists():
            raw = path.read_text(encoding="utf-8")
    return story_logic.normalize_profile(json.loads(raw) if raw else None)


def save_profile(user_id, data):
    """プロフィールを保存する"""
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    if sqlstore.enabled():
        uid = kzctx.person_of(user_id)[0]
        if uid:                          # 持ち主の 利用者IDで 1行（前の 名前だけの 行は そのまま のこる が、もう 読まない）
            sqlstore.upsert(SHEET, HEADER, "利用者ID", {"名前": user_id, "データ": text, "更新日時": stamp, "利用者ID": uid})
            return
        row = _row_of(user_id)          # 前の セーブが ちがう すき間の 名前で あれば、その 行に 上書き（行を ふやさない）
        sqlstore.upsert(SHEET, HEADER, "名前", {"名前": row["名前"] if row else user_id, "データ": text, "更新日時": stamp, "利用者ID": ""})
        return
    book = history._spreadsheet()
    if book is not None:
        ws = _worksheet(book)
        names = ws.col_values(1)
        if user_id in names:
            row = names.index(user_id) + 1
            ws.update(range_name=f"B{row}:C{row}", values=[[text, stamp]], value_input_option="RAW")
        else:
            ws.append_row([user_id, text, stamp], value_input_option="RAW")
        return
    LOCAL_DIR.mkdir(parents=True, exist_ok=True)
    _local_path(user_id).write_text(text, encoding="utf-8")
