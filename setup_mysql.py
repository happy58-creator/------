"""MySQL の 準備を まとめて 行う（iMac で 1回だけ）。
    cd ~/server/kyouzai && .venv/bin/python setup_mysql.py
する こと：
  1. MySQL の root で つなぐ（パスワードが あれば 聞く）
  2. データベース kyouzai と、アプリ用の 利用者 kyouzai を 作る（パスワードは ここで 入力。画面には 出ない）
  3. root に パスワードが なければ、root の パスワードも 決める
  4. .streamlit/secrets.toml に [mysql]（enabled = false）を 書く（前の [mysql] が あれば 書きかえ）
  5. アプリ用の 利用者で つながるか、日本語・絵文字が 正しく 保存できるか 確かめる
何回 やり直しても よい（ある ものは そのまま、パスワードは 新しい ものに 変わる）。"""
import getpass
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SECRETS = HERE / ".streamlit" / "secrets.toml"
SOCKETS = ["/tmp/mysql.sock", "/usr/local/var/mysql/mysql.sock", "/opt/homebrew/var/mysql/mysql.sock"]
DB = USER = "kyouzai"


def ask_new(label):
    while True:
        a = getpass.getpass(f"{label}（画面には 出ません）：")
        if len(a) < 10:
            print("  10文字 以上に してください")
            continue
        if "'" in a or '"' in a or "\\" in a:
            print("  ' \" \\ は 使わないで ください")
            continue
        if getpass.getpass("  もう一度：") != a:
            print("  2回の 入力が ちがいます")
            continue
        return a


def socket_path():
    for p in SOCKETS:
        if Path(p).exists():
            return p
    sys.exit("MySQL が 動いて いない ようです。ターミナルで：brew services start mysql")


def root_connect(sock):
    import pymysql
    try:
        return pymysql.connect(unix_socket=sock, user="root", password="", autocommit=True), False
    except pymysql.err.OperationalError:
        pw = getpass.getpass("MySQL の root の パスワード（画面には 出ません）：")
        return pymysql.connect(unix_socket=sock, user="root", password=pw, autocommit=True), True


def write_secrets(sock, pw):
    text = SECRETS.read_text(encoding="utf-8") if SECRETS.exists() else ""
    block = ("[mysql]\n"
             "enabled = false            # 切り替えの 日に true に する\n"
             f"unix_socket = {json.dumps(sock)}\n"
             f"user = {json.dumps(USER)}\n"
             f"password = {json.dumps(pw)}\n"
             f"database = {json.dumps(DB)}\n")
    # 前の [mysql]（次の [ … ] の 見出しの 前まで）を 取りのぞく
    text = re.sub(r"(?ms)^\[mysql\][^\n]*\n.*?(?=^\[|\Z)", "", text).rstrip("\n")
    SECRETS.parent.mkdir(exist_ok=True)
    SECRETS.write_text((text + "\n\n" if text else "") + block, encoding="utf-8")


def main():
    import pymysql
    sock = socket_path()
    con, had_root_pw = root_connect(sock)
    cur = con.cursor()
    print("MySQL に root で つながりました。")
    app_pw = ask_new("アプリ用の パスワードを 決めて ください")
    cur.execute(f"CREATE DATABASE IF NOT EXISTS {DB} CHARACTER SET utf8mb4 COLLATE utf8mb4_bin")
    cur.execute("CREATE USER IF NOT EXISTS %s@'localhost' IDENTIFIED BY %s", (USER, app_pw))
    cur.execute("ALTER USER %s@'localhost' IDENTIFIED BY %s", (USER, app_pw))
    cur.execute(f"GRANT ALL PRIVILEGES ON {DB}.* TO %s@'localhost'", (USER,))
    # バックアップ（mysqldump --single-transaction）に 要る 権限。表を 一瞬 そろえる だけ
    cur.execute("GRANT FLUSH_TABLES ON *.* TO %s@'localhost'", (USER,))
    print("データベース kyouzai と、アプリ用の 利用者 kyouzai を 用意しました。")
    if not had_root_pw:
        print("root に パスワードが ないので、決めて おきます（アプリ用とは 別の ものに して ください）。")
        root_pw = ask_new("root の パスワードを 決めて ください")
        if root_pw == app_pw:
            sys.exit("アプリ用と 同じ パスワードは 使えません。もう一度 やり直して ください")
        cur.execute("ALTER USER 'root'@'localhost' IDENTIFIED BY %s", (root_pw,))
        print("root の パスワードを 設定しました（DBeaver で root に つなぐ ときに 使います）。")
    con.close()
    write_secrets(sock, app_pw)
    print(f"{SECRETS.relative_to(HERE)} に [mysql]（enabled = false）を 書きました。")
    # アプリ用の 利用者で 確かめる
    sys.path.insert(0, str(HERE))
    import migrate_to_mysql
    ok = migrate_to_mysql.check_db(migrate_to_mysql.secrets())
    if ok:
        print("\n準備 完了です。次は 下見：.venv/bin/python migrate_to_mysql.py")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
