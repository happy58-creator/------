"""画面から 来た 操作（家計簿・買い物）を 2回 当てない ための 記録。

画面は 返事が とどかないと 同じ 操作を もう一度 送る。サーバーが 起動しなおしても
「もう 当てた 操作」が わかる ように、操作の ID を データベースに のこす（30日で けす）。
"""
import time

import sqlstore

TAB, COLS = "処理済みの操作", ["アプリ", "ID", "日時"]
KEEP_DAYS = 30
_mem = {}               # (アプリ, ID) → 時刻（データベースが ない ときと、くりかえし 読まない ための 写し）
_last_prune = [0.0]


def seen(app, op_id):
    op_id = str(op_id or "")
    if not op_id:
        return False
    if (app, op_id) in _mem:
        return True
    if not sqlstore.enabled():
        return False
    try:
        hit = any(r.get("アプリ") == app for r in sqlstore.find(TAB, COLS, "ID", [op_id]))
    except Exception as e:
        print(f"[opslog] 読めない：{type(e).__name__}: {e}", flush=True)
        return False
    if hit:
        _mem[(app, op_id)] = time.time()
    return hit


def mark(app, op_id):
    op_id = str(op_id or "")
    if not op_id:
        return
    _mem[(app, op_id)] = time.time()
    if not sqlstore.enabled():
        return
    try:
        sqlstore.insert(TAB, COLS, [{"アプリ": app, "ID": op_id, "日時": str(int(time.time()))}])
    except Exception as e:
        print(f"[opslog] 書けない：{type(e).__name__}: {e}", flush=True)
    _prune()


def _prune():
    now = time.time()
    if now - _last_prune[0] < 86400:
        return
    _last_prune[0] = now
    cut = now - KEEP_DAYS * 86400
    for k in [k for k, t in _mem.items() if t < cut]:
        _mem.pop(k, None)
    try:
        old = [r["ID"] for r in sqlstore.rows(TAB, COLS) if r.get("日時", "").isdigit() and int(r["日時"]) < cut]
        if old:
            sqlstore.delete(TAB, COLS, "ID", old)
    except Exception as e:
        print(f"[opslog] けせない：{type(e).__name__}: {e}", flush=True)


# 何度 送っても 同じ ように 失敗する（値や 形が へん）エラー：その 操作は 捨てて 知らせる（後ろの 操作を 止めない）
BAD = (KeyError, TypeError, ValueError, AttributeError, IndexError)
