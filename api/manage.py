"""家族アカウントの 管理（iMac の ターミナルで 動かす）。パスワードと PIN は 画面に 出さずに 入力する。

  .venv-api/bin/python -m api.manage init-family     … 今の「ユーザー」表から 野上家を 作る（最初の 1回）
  .venv-api/bin/python -m api.manage list            … 家族と 利用者の 一覧
  .venv-api/bin/python -m api.manage set-password    … 家族の パスワードを かえる
  .venv-api/bin/python -m api.manage set-pin         … 利用者の PIN を かえる・はずす
  .venv-api/bin/python -m api.manage set-kakeibo-password … 家計簿の パスワード（教材とは 別。決めるまでは 前の KAKEIBO_PASSWORD）
  .venv-api/bin/python -m api.manage set-kaimono-password … 買い物リストの パスワード（家計簿とも 別。決めるまでは 前の KAKEIBO_PASSWORD）

今ある 表（ユーザー・計算 など）は 読むだけで、書きかえない。
"""
import argparse
import getpass
import re
import sys
import unicodedata
from datetime import date

import sqlstore

from . import apps, config, db, security

USERS_SHEET = "ユーザー"
USERS_HEADER = ["名前", "パスワード", "誕生日", "管理者"]
ADMIN_MARKS = {"○", "◯", "〇", "1", "true", "yes", "y", "はい", "管理者", "admin"}
GUEST_NAMES = {"ゲスト", "げすと", "guest"}


def _n(t):
    return unicodedata.normalize("NFKC", str(t or "")).strip()


def _birthday(text):
    m = re.search(r"(\d{4})\D+(\d{1,2})\D+(\d{1,2})", _n(text))
    if not m:
        return ""
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat()
    except ValueError:
        return ""


def _old_password(row):
    """今の ログインの 4けた（パスワード列、なければ 誕生日の 月日）"""
    t = _n(row.get("パスワード"))
    if t.isdigit():
        return t.zfill(4)
    m = re.search(r"(\d{1,2})\D+(\d{1,2})\D*$", _n(row.get("誕生日")))
    return f"{int(m.group(1)):02d}{int(m.group(2)):02d}" if m else ""


def _ask_secret(label, check=None):
    while True:
        a = getpass.getpass(f"{label}：")
        if check and not check(a):
            print("  形が ちがいます。もう一度。")
            continue
        if getpass.getpass(f"{label}（もう一度）：") != a:
            print("  2回の 入力が ちがいます。もう一度。")
            continue
        return a


def _connect():
    sqlstore.configure(config.db_config())
    db.init()


def init_family(args):
    _connect()
    if db.select("家族", "1 = 1", []):
        print("もう 家族が あります。init-family は 最初の 1回だけです。")
        return 1
    users = sqlstore.rows(USERS_SHEET, USERS_HEADER)
    name = input("家族の 名前 [野上家]：").strip() or "野上家"
    login_id = ""
    while not login_id:
        login_id = security.norm_login(input("ログインID（半角英数字）："))
    pw = _ask_secret("家族の パスワード（8文字以上）", lambda t: len(_n(t)) >= 8)
    fam = db.create_family(name, login_id, security.hash_secret(pw))
    print(f"\n「{name}」を 作りました。利用者を 入れます。")

    skipped, admins, made = [], [], []
    for order, row in enumerate(users):
        nm = _n(row.get("名前"))
        if not nm or nm.replace(" ", "").lower() in GUEST_NAMES:
            skipped.append(nm or "（名前なし）")
            continue
        bday = _birthday(row.get("誕生日"))
        is_admin = _n(row.get("管理者")).lower() in ADMIN_MARKS
        adult = is_admin or (bday and apps.age_on(date.fromisoformat(bday)) >= 18)
        old = _old_password(row)
        # 大人は PIN が 必須。今の ログインの 4けたを そのまま PIN に する（あとで set-pin で かえられる）
        pin = security.hash_secret(old) if adult and old else ""
        pid = fam.add_profile(nm, "大人" if adult else "子ども", birthday=bday, pin_hash=pin, order=order, legacy_name=nm)
        made.append((pid, nm, adult, bool(pin)))
        if is_admin:
            fam.add_role(pid, "家族の管理者")
            admins.append((pid, nm))

    for pid, nm, adult, has_pin in made:
        print(f"  {nm}：{'大人' if adult else '子ども'}" + ("（PIN＝今の 4けた）" if has_pin else ("（PIN なし ← set-pin で 付けてね）" if adult else "")))
    if skipped:
        print("入れなかった 行（ゲストなど）：" + "、".join(skipped))

    if admins:
        print("\nシステム管理者（あなた）は だれですか？")
        for i, (pid, nm) in enumerate(admins, 1):
            print(f"  {i}. {nm}")
        while True:
            pick = input("番号：").strip()
            if pick.isdigit() and 1 <= int(pick) <= len(admins):
                fam.add_role(admins[int(pick) - 1][0], "システム管理者")
                break
    print("\nできました。ブラウザーで ログインID と パスワードを 入れて ためしてね。")
    return 0


def _pick_family():
    fams = db.select("家族", "1 = 1", [])
    if len(fams) == 1:
        return db.Family(fams[0]["家族ID"]), fams[0]
    for i, f in enumerate(fams, 1):
        print(f"  {i}. {f['家族名']}（{f['ログインID']}）")
    i = int(input("家族の 番号：")) - 1
    return db.Family(fams[i]["家族ID"]), fams[i]


def list_all(args):
    _connect()
    for f in db.select("家族", "1 = 1", []):
        fam = db.Family(f["家族ID"])
        print(f"{f['家族名']}（ログインID：{f['ログインID']}・{f['状態']}）")
        for p in fam.profiles(include_paused=True):
            roles = "・".join(sorted(fam.roles(p["利用者ID"])))
            print(f"  {p['名前']}　{p['種類']}　PIN:{'あり' if p['PIN'] else 'なし'}　{p['状態']}" + (f"　{roles}" if roles else ""))
    return 0


def set_password(args):
    _connect()
    fam, info = _pick_family()
    pw = _ask_secret(f"{info['家族名']} の 新しい パスワード（8文字以上）", lambda t: len(_n(t)) >= 8)
    db.run(f"UPDATE {db.q('家族')} SET {db.q('パスワード')} = {db.ph()} WHERE {db.q('家族ID')} = {db.ph()}",
           [security.hash_secret(pw), fam.id])
    print("かえました。")
    return 0


def set_pin(args):
    _connect()
    fam, _ = _pick_family()
    profs = fam.profiles(include_paused=True)
    for i, p in enumerate(profs, 1):
        print(f"  {i}. {p['名前']}（{p['種類']}・PIN {'あり' if p['PIN'] else 'なし'}）")
    p = profs[int(input("番号：")) - 1]
    pin = _ask_secret("新しい PIN（4けた。空なら はずす）", lambda t: t == "" or security.valid_pin(t))
    if not pin and p["種類"] == "大人":
        print("大人の PIN は はずせません。")
        return 1
    db.run(f"UPDATE {db.q('利用者')} SET {db.q('PIN')} = {db.ph()} WHERE {db.q('家族ID')} = {db.ph()} AND {db.q('利用者ID')} = {db.ph()}",
           [security.hash_secret(pin) if pin else "", fam.id, p["利用者ID"]])
    print("かえました。")
    return 0


def set_kakeibo_password(args):
    _connect()
    from . import kakeibo
    pw = _ask_secret("家計簿の 新しい パスワード（8文字以上）", lambda t: len(_n(t)) >= 8)
    kakeibo.set_password(pw)
    print("かえました。ほかの 端末は そのまま ログイン した ままです。")
    return 0


def set_kaimono_password(args):
    _connect()
    from . import kaimono
    pw = _ask_secret("買い物リストの 新しい パスワード（8文字以上）", lambda t: len(_n(t)) >= 8)
    kaimono.set_password(pw)
    print("かえました。ほかの 端末は そのまま ログイン した ままです。")
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m api.manage")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in (("init-family", init_family), ("list", list_all), ("set-password", set_password), ("set-pin", set_pin),
                     ("set-kakeibo-password", set_kakeibo_password), ("set-kaimono-password", set_kaimono_password)):
        sub.add_parser(name).set_defaults(fn=fn)
    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
