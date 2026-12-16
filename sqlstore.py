"""MySQL に 表を 置く ための 道具（スプレッドシートの 代わり）。
secrets に [mysql] が あれば MySQL を 使う（enabled = false の あいだは 使わない）。ない ときは 今まで どおり スプレッドシート（または CSV）。
テストでは 環境変数 SQLSTORE_SQLITE=ファイル名 で SQLite を 使える（同じ SQL で 動く）。

表の 形は スプレッドシートと 同じ：列は すべて 文字（LONGTEXT）、行の 順番は _rid（足した じゅん）。
アプリの ほかの 部分は「文字の dict の 一覧」を 読み書き する だけ なので、ここを 差しかえれば そのまま 動く。
- rows(表, 列)              ：行の 一覧（足した じゅん）
- insert(表, 列, 行の一覧)    ：行を 足す
- replace(表, 列, 行の一覧)   ：表を まるごと 書きかえる（1回の トランザクション）
- upsert(表, 列, キー列, 行)  ：キー列が 同じ 行が あれば 書きかえ、なければ 足す
- delete(表, 列, キー列, キー)：キー列の 値が キーに 入って いる 行を 消す
"""
import os
import threading

_local = threading.local()
_ready = set()                 # 表を 作った／列を 確かめた 表
_lock = threading.Lock()
_override = None               # Streamlit を 使わない 所（FastAPI の api/）から 設定を 渡す とき


def configure(cfg):
    """Streamlit なしで 使う ときに、つなぎ先を 渡す（{"sqlite": ファイル} か [mysql] と 同じ 形）。None で 元に もどす"""
    global _override
    _override = dict(cfg) if cfg else None
    _ready.clear()
    _local.__dict__.pop("con", None)


def _cfg():
    if _override is not None:
        m = dict(_override)
        if "sqlite" in m:
            return {"sqlite": m["sqlite"]}
        if str(m.pop("enabled", True)).strip().lower() in ("false", "0", "no", "off"):
            return None
        return m
    p = os.environ.get("SQLSTORE_SQLITE")
    if p:
        return {"sqlite": p}
    try:
        import streamlit as st
        m = {k: st.secrets["mysql"][k] for k in st.secrets["mysql"]}
    except Exception:
        return None
    # enabled = false の あいだは 使わない（切り替えの 日まで、つながるかの 確かめ だけ する ため）
    if str(m.pop("enabled", True)).strip().lower() in ("false", "0", "no", "off"):
        return None
    return m


def enabled():
    return _cfg() is not None


def _is_sqlite():
    c = _cfg()
    return bool(c and "sqlite" in c)


def _connect():
    c = _cfg()
    if "sqlite" in c:
        import sqlite3
        con = sqlite3.connect(c["sqlite"], timeout=30, check_same_thread=False)
        con.isolation_level = None          # BEGIN・COMMIT を 自分で 書く
        return con
    import pymysql
    # 同じ パソコンの MySQL には ソケット（unix_socket）で つなぐ。MySQL 8 の 標準の パスワード方式は、
    # 暗号なしの TCP では 使えない ことが あるが、ソケットなら そのまま 使える
    sock = c.get("unix_socket")
    return pymysql.connect(host=c.get("host", "localhost"), port=int(c.get("port", 3306)), unix_socket=sock or None,
                           user=c["user"], password=c["password"], database=c["database"],
                           charset="utf8mb4", autocommit=True, connect_timeout=10)


def _con():
    con = getattr(_local, "con", None)
    if con is not None and not _is_sqlite():
        try:
            con.ping(reconnect=True)        # 長く つかわないと MySQL が 切るので、つなぎ直す
        except Exception:
            con = None
    if con is None:
        con = _connect()
        _local.con = con
    return con


def _q(name):
    return "`" + str(name).replace("`", "``") + "`"


def _ph():
    return "?" if _is_sqlite() else "%s"


def _run(sql, args=(), many=False, fetch=False):
    con = _con()
    cur = con.cursor()
    try:
        if many:
            cur.executemany(sql, args)
        else:
            cur.execute(sql, args)
        return cur.fetchall() if fetch else cur.rowcount
    finally:
        cur.close()


class _tx:
    """まとめて 書く（とちゅうで 失敗したら 何も 書かなかった ことに する）"""
    def __enter__(self):
        _run("BEGIN" if _is_sqlite() else "START TRANSACTION")

    def __exit__(self, et, ev, tb):
        _run("COMMIT" if et is None else "ROLLBACK")
        return False


def _columns(table):
    if _is_sqlite():
        return [r[1] for r in _run(f"PRAGMA table_info({_q(table)})", fetch=True)]
    return [r[0] for r in _run("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s ORDER BY ORDINAL_POSITION",
                                (table,), fetch=True)]


def ensure(table, cols):
    """表が なければ 作る。列が 足りなければ 足す（今の データは 消えない）"""
    key = (table, tuple(cols))
    if key in _ready:
        return
    with _lock:
        if key in _ready:
            return
        if _is_sqlite():
            body = ", ".join(["`_rid` INTEGER PRIMARY KEY AUTOINCREMENT"] + [f"{_q(c)} TEXT" for c in cols])
            _run(f"CREATE TABLE IF NOT EXISTS {_q(table)} ({body})")
        else:
            body = ", ".join(["`_rid` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY"] + [f"{_q(c)} LONGTEXT" for c in cols])
            _run(f"CREATE TABLE IF NOT EXISTS {_q(table)} ({body}) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin")
        have = set(_columns(table))
        for c in cols:
            if c not in have:
                _run(f"ALTER TABLE {_q(table)} ADD COLUMN {_q(c)} {'TEXT' if _is_sqlite() else 'LONGTEXT'}")
        _ready.add(key)


def _s(v):
    return "" if v is None else str(v)


def rows(table, cols):
    ensure(table, cols)
    sel = ", ".join(_q(c) for c in cols)
    return [{c: _s(v) for c, v in zip(cols, r)} for r in _run(f"SELECT {sel} FROM {_q(table)} ORDER BY `_rid`", fetch=True)]


def _insert_sql(table, cols):
    return f"INSERT INTO {_q(table)} ({', '.join(_q(c) for c in cols)}) VALUES ({', '.join([_ph()] * len(cols))})"


def insert(table, cols, items):
    items = [r for r in items if r]
    if not items:
        return
    ensure(table, cols)
    _run(_insert_sql(table, cols), [[_s(r.get(c)) for c in cols] for r in items], many=True)


def replace(table, cols, items):
    ensure(table, cols)
    with _tx():
        _run(f"DELETE FROM {_q(table)}")
        if items:
            _run(_insert_sql(table, cols), [[_s(r.get(c)) for c in cols] for r in items], many=True)


def upsert(table, cols, key_col, row):
    ensure(table, cols)
    other = [c for c in cols if c != key_col]
    with _tx():
        n = _run(f"UPDATE {_q(table)} SET {', '.join(f'{_q(c)} = {_ph()}' for c in other)} WHERE {_q(key_col)} = {_ph()}",
                 [_s(row.get(c)) for c in other] + [_s(row.get(key_col))]) if other else 0
        if not n and not _run(f"SELECT 1 FROM {_q(table)} WHERE {_q(key_col)} = {_ph()} LIMIT 1", [_s(row.get(key_col))], fetch=True):
            _run(_insert_sql(table, cols), [_s(row.get(c)) for c in cols])


def delete(table, cols, key_col, keys):
    keys = [_s(k) for k in set(keys)]
    if not keys:
        return
    ensure(table, cols)
    with _tx():
        for i in range(0, len(keys), 500):
            part = keys[i:i + 500]
            _run(f"DELETE FROM {_q(table)} WHERE {_q(key_col)} IN ({', '.join([_ph()] * len(part))})", part)


def find(table, cols, key_col, keys):
    """キー列の 値が keys に 入って いる 行だけ（大きな 表で、ぜんぶ 読まない ため）"""
    keys = [_s(k) for k in set(keys)]
    if not keys:
        return []
    ensure(table, cols)
    sel = ", ".join(_q(c) for c in cols)
    out = []
    for i in range(0, len(keys), 500):
        part = keys[i:i + 500]
        out += [{c: _s(v) for c, v in zip(cols, r)} for r in
                _run(f"SELECT {sel} FROM {_q(table)} WHERE {_q(key_col)} IN ({', '.join([_ph()] * len(part))}) ORDER BY `_rid`", part, fetch=True)]
    return out


def numericise(v):
    """スプレッドシートの get_all_records と 同じに、数字だけの 文字は 数に する（成績の 点数などで 計算に 使って いる）"""
    if not isinstance(v, str) or v == "" or "_" in v:
        return v
    try:
        return int(v)
    except ValueError:
        pass
    try:
        f = float(v)
        return f if v.strip().lower() not in ("nan", "inf", "-inf", "infinity", "-infinity") else v
    except ValueError:
        return v


def records(table, cols):
    """get_all_records の 代わり：表に ある 列 ぜんぶ（cols の あとに、あとから 足した 列も）。数字だけの 文字は 数に する"""
    ensure(table, cols)
    allc = list(cols) + [c for c in columns(table) if c not in cols]
    return [{c: numericise(v) for c, v in r.items()} for r in rows(table, allc)]


def tables():
    if _is_sqlite():
        return [r[0] for r in _run("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'", fetch=True)]
    return [r[0] for r in _run("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()", fetch=True)]


def columns(table):
    return [c for c in _columns(table) if c != "_rid"]
