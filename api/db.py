"""家族アカウントの 表と、読み書きの 窓口。

つなぐ 部分は sqlstore（Streamlit 版と 同じ）を 使う。新しい 表は ここで 作る（今ある 表は さわらない）。
家族の 壁：家族の 中の データを 読み書き する ときは、かならず Family(家族ID) を 通す。
家族ID は ログイン中の 端末から サーバーが きめる（画面から 送られた ID は 使わない）。
"""
import json
import secrets
import time

import sqlstore

# 時刻は すべて エポック秒（整数）。MySQL と SQLite の どちらでも 同じに 動く ように
_TABLES = {
    "家族": [
        ("家族ID", "VARCHAR(32) NOT NULL PRIMARY KEY"),
        ("家族名", "VARCHAR(100) NOT NULL"),
        ("ログインID", "VARCHAR(64) NOT NULL UNIQUE"),
        ("パスワード", "VARCHAR(255) NOT NULL"),
        ("管理者メール", "VARCHAR(255) NOT NULL DEFAULT ''"),
        ("使える機能", "TEXT"),                       # JSON（教材の 中の 機能の オン・オフ。今は 空）
        ("状態", "VARCHAR(16) NOT NULL DEFAULT '使用中'"),
        ("作成日時", "BIGINT NOT NULL"),
    ],
    "利用者": [
        ("利用者ID", "VARCHAR(32) NOT NULL PRIMARY KEY"),
        ("家族ID", "VARCHAR(32) NOT NULL"),
        ("名前", "VARCHAR(100) NOT NULL"),
        ("アイコン", "VARCHAR(32) NOT NULL DEFAULT ''"),
        ("色", "VARCHAR(16) NOT NULL DEFAULT ''"),
        ("種類", "VARCHAR(8) NOT NULL"),               # 大人 / 子ども
        ("誕生日", "VARCHAR(10) NOT NULL DEFAULT ''"),   # YYYY-MM-DD（学年の 計算に だけ 使う。画面には 出さない）
        ("学年", "VARCHAR(16) NOT NULL DEFAULT ''"),
        ("PIN", "VARCHAR(255) NOT NULL DEFAULT ''"),     # ハッシュ。空なら PIN なし
        ("使える機能", "TEXT"),
        ("利用時間の上限", "TEXT"),
        ("並び順", "INT NOT NULL DEFAULT 0"),
        ("状態", "VARCHAR(16) NOT NULL DEFAULT '使用中'"),
        ("版番号", "INT NOT NULL DEFAULT 1"),
        ("元の名前", "VARCHAR(100) NOT NULL DEFAULT ''"),  # Streamlit 版の「名前」（記録を ひもづける ため）
        ("作成日時", "BIGINT NOT NULL"),
    ],
    "役割": [
        ("利用者ID", "VARCHAR(32) NOT NULL"),
        ("役割", "VARCHAR(16) NOT NULL"),               # システム管理者 / 家族の管理者
    ],
    "端末": [
        ("端末ID", "VARCHAR(32) NOT NULL PRIMARY KEY"),
        ("家族ID", "VARCHAR(32) NOT NULL"),
        ("鍵", "VARCHAR(64) NOT NULL UNIQUE"),          # クッキーの 値の SHA-256（クッキーの 値 そのものは 保存しない）
        ("端末名", "VARCHAR(200) NOT NULL DEFAULT ''"),
        ("利用者ID", "VARCHAR(32) NOT NULL DEFAULT ''"), # いま 選ばれて いる 利用者
        ("選んだ日時", "BIGINT NOT NULL DEFAULT 0"),
        ("最後に使った日時", "BIGINT NOT NULL DEFAULT 0"),
        ("期限", "BIGINT NOT NULL"),
        ("取り消し", "INT NOT NULL DEFAULT 0"),
        ("作成日時", "BIGINT NOT NULL"),
    ],
    "招待": [
        ("コード", "VARCHAR(32) NOT NULL PRIMARY KEY"),
        ("作った人", "VARCHAR(32) NOT NULL"),
        ("有効期限", "BIGINT NOT NULL"),
        ("使った家族ID", "VARCHAR(32) NOT NULL DEFAULT ''"),
        ("作成日時", "BIGINT NOT NULL"),
    ],
    # Google での ログイン（設定の 画面から あとで 連携）。sub＝Google の 変わらない 利用者番号（メールは キーに しない）
    "外部ログイン": [
        ("プロバイダ", "VARCHAR(16) NOT NULL"),
        ("sub", "VARCHAR(255) NOT NULL UNIQUE"),           # 同じ Google アカウントを 2つの 家族に つなげない
        ("家族ID", "VARCHAR(32) NOT NULL"),
        ("メール", "VARCHAR(255) NOT NULL DEFAULT ''"),     # 見せる・連絡の ため だけ
        ("つないだ人", "VARCHAR(32) NOT NULL DEFAULT ''"),
        ("作成日時", "BIGINT NOT NULL"),
    ],
    # 家計簿・買い物（教材とは 別の アプリ）の ログイン。パスワードは アプリごと、家族アカウントとは 別
    "アプリのパスワード": [
        ("アプリ", "VARCHAR(16) NOT NULL PRIMARY KEY"),   # kakeibo / kaimono
        ("パスワード", "VARCHAR(255) NOT NULL"),           # ハッシュ
        ("更新日時", "BIGINT NOT NULL"),
    ],
    "アプリの端末": [
        ("鍵", "VARCHAR(64) NOT NULL PRIMARY KEY"),        # クッキーの 値の SHA-256
        ("アプリ", "VARCHAR(16) NOT NULL"),
        ("端末名", "VARCHAR(200) NOT NULL DEFAULT ''"),
        ("最後に使った日時", "BIGINT NOT NULL DEFAULT 0"),
        ("期限", "BIGINT NOT NULL"),
        ("取り消し", "INT NOT NULL DEFAULT 0"),
        ("作成日時", "BIGINT NOT NULL"),
    ],
    "操作の記録": [
        ("日時", "BIGINT NOT NULL"),
        ("家族ID", "VARCHAR(32) NOT NULL DEFAULT ''"),
        ("利用者ID", "VARCHAR(32) NOT NULL DEFAULT ''"),
        ("端末ID", "VARCHAR(32) NOT NULL DEFAULT ''"),
        ("操作", "VARCHAR(64) NOT NULL"),
        ("結果", "VARCHAR(255) NOT NULL DEFAULT ''"),
        ("IP", "VARCHAR(64) NOT NULL DEFAULT ''"),
    ],
}
_INDEXES = [("利用者", "家族ID"), ("端末", "家族ID"), ("役割", "利用者ID"), ("操作の記録", "家族ID"), ("外部ログイン", "家族ID")]

q = sqlstore._q
ROLES = ("システム管理者", "家族の管理者")


def ph():
    return sqlstore._ph()


def run(sql, args=(), fetch=False):
    return sqlstore._run(sql, args, fetch=fetch)


def tx():
    return sqlstore._tx()


def new_id(prefix=""):
    """推測できない ID（URL や 画面に 出ても、ほかの 家族の ID を 当てられない）"""
    return prefix + secrets.token_urlsafe(15)


def now():
    return int(time.time())


def init():
    """新しい 表を 作る（あれば 何も しない）"""
    sqlite = sqlstore._is_sqlite()
    for table, cols in _TABLES.items():
        body = []
        for name, typ in cols:
            if sqlite:
                typ = typ.replace("BIGINT", "INTEGER")
            body.append(f"{q(name)} {typ}")
        if not sqlite:
            body += [f"KEY {q('i_' + col)} ({q(col)})" for t, col in _INDEXES if t == table]
            tail = " DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin"
        else:
            tail = ""
        run(f"CREATE TABLE IF NOT EXISTS {q(table)} ({', '.join(body)}){tail}")
        if sqlite:
            for t, col in _INDEXES:
                if t == table:
                    run(f"CREATE INDEX IF NOT EXISTS {q('i_' + table + '_' + col)} ON {q(table)} ({q(col)})")


def _rows(sql, args, cols):
    return [dict(zip(cols, r)) for r in run(sql, args, fetch=True)]


def cols(table):
    return [c for c, _ in _TABLES[table]]


def select(table, where, args):
    """where は 自分で 書いた 条件だけ（値は args で 渡す）"""
    c = cols(table)
    return _rows(f"SELECT {', '.join(q(x) for x in c)} FROM {q(table)} WHERE {where}", args, c)


def insert(table, row):
    c = [k for k in cols(table) if k in row]
    run(f"INSERT INTO {q(table)} ({', '.join(q(x) for x in c)}) VALUES ({', '.join([ph()] * len(c))})", [row[k] for k in c])


def jload(text, default=None):
    try:
        return json.loads(text) if text else default
    except ValueError:
        return default


# ---------------------------------------------------------------------------
# 家族の 壁：この 中の 関数は、かならず 家族ID を 条件に 入れる
# ---------------------------------------------------------------------------
class Family:
    def __init__(self, family_id):
        if not family_id:
            raise ValueError("家族ID が ありません")
        self.id = family_id

    def info(self):
        r = select("家族", f"{q('家族ID')} = {ph()}", [self.id])
        return r[0] if r else None

    def profiles(self, include_paused=False):
        cond = f"{q('家族ID')} = {ph()}" + ("" if include_paused else f" AND {q('状態')} = '使用中'")
        rows = select("利用者", cond, [self.id])
        return sorted(rows, key=lambda r: (int(r["並び順"] or 0), r["作成日時"]))

    def profile(self, profile_id):
        """この 家族の 利用者だけ（ほかの 家族の ID なら None）"""
        r = select("利用者", f"{q('家族ID')} = {ph()} AND {q('利用者ID')} = {ph()}", [self.id, profile_id])
        return r[0] if r else None

    def roles(self, profile_id):
        if not self.profile(profile_id):
            return set()
        return {r["役割"] for r in select("役割", f"{q('利用者ID')} = {ph()}", [profile_id])}

    def add_profile(self, name, kind, birthday="", grade="", pin_hash="", icon="", color="", order=0, legacy_name=""):
        pid = new_id("u_")
        insert("利用者", {"利用者ID": pid, "家族ID": self.id, "名前": name, "種類": kind, "誕生日": birthday, "学年": grade,
                       "PIN": pin_hash, "アイコン": icon, "色": color, "並び順": order, "元の名前": legacy_name,
                       "使える機能": "{}", "利用時間の上限": "{}", "作成日時": now()})
        return pid

    def add_role(self, profile_id, role):
        if role not in ROLES or not self.profile(profile_id):
            raise ValueError("この 家族の 利用者では ありません")
        if role not in self.roles(profile_id):
            insert("役割", {"利用者ID": profile_id, "役割": role})

    def set_device_profile(self, device_id, profile_id):
        if profile_id and not self.profile(profile_id):
            raise ValueError("この 家族の 利用者では ありません")
        run(f"UPDATE {q('端末')} SET {q('利用者ID')} = {ph()}, {q('選んだ日時')} = {ph()} "
            f"WHERE {q('家族ID')} = {ph()} AND {q('端末ID')} = {ph()}", [profile_id or "", now(), self.id, device_id])


def create_family(name, login_id, password_hash, email=""):
    fid = new_id("f_")
    insert("家族", {"家族ID": fid, "家族名": name, "ログインID": login_id, "パスワード": password_hash,
                  "管理者メール": email, "使える機能": "{}", "作成日時": now()})
    return Family(fid)


def family_by_login(login_id):
    r = select("家族", f"{q('ログインID')} = {ph()}", [login_id])
    return r[0] if r else None


def log(action, result="", family_id="", profile_id="", device_id="", ip=""):
    try:
        insert("操作の記録", {"日時": now(), "家族ID": family_id or "", "利用者ID": profile_id or "", "端末ID": device_id or "",
                          "操作": action, "結果": str(result)[:255], "IP": (ip or "")[:64]})
    except Exception:
        pass        # 記録に 失敗しても ログインは 止めない
