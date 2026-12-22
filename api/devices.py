"""ログイン中の 端末の 一覧と 取り消し・パスワードを かえた ときの 全端末の ログアウト。

- 教材：「端末」の 表（家族ごと）。大人だけが 設定の 画面から 見る・取り消す・パスワードを かえる
- 家計簿・買い物：「アプリの端末」の 表（2つで 共通）。設定の 画面から 同じ ことが できる
- 取り消した 端末の スマホ通知の 宛先も 消す（ログアウトした スマホに 通知が 届きつづけない ように）
- パスワードを かえたら、いま 使って いる 端末 以外は ぜんぶ ログアウト（なくした スマホ・前に 教えた 人を 締め出す）
"""
import re

from . import db, push

KAKEI = ("kakei", "kakeibo", "kaimono")


def label(ua):
    """ユーザーエージェントから 短い 名前（「iPhone・Safari」など）"""
    ua = str(ua or "")
    if not re.search(r"Mozilla|AppleWebKit|Chrome|Safari|Firefox", ua):
        return ua[:40] or "（名前なし）"
    dev = ("iPad" if "iPad" in ua else "iPhone" if "iPhone" in ua else "Android" if "Android" in ua else
           "Mac" if "Macintosh" in ua else "Windows" if "Windows" in ua else "パソコン")
    br = ("Edge" if "Edg/" in ua else "Chrome" if ("Chrome/" in ua or "CriOS" in ua) else "Firefox" if ("Firefox" in ua or "FxiOS" in ua)
          else "Safari" if "Safari" in ua else "ブラウザ")
    return f"{dev}・{br}"


def _drop_push(apps, family=None, devices=None, keep=None):
    """通知の 宛先を 消す。devices：その 端末鍵の 宛先だけ。keep：その 端末鍵は のこす"""
    push._init()
    where, args = [f"{db.q('アプリ')} IN ({', '.join([db.ph()] * len(apps))})"], list(apps)
    if family is not None:
        where.append(f"{db.q('家族ID')} = {db.ph()}")
        args.append(family)
    if devices is not None:
        if not devices:
            return
        where.append(f"{db.q('端末鍵')} IN ({', '.join([db.ph()] * len(devices))})")
        args += list(devices)
    if keep:
        where.append(f"{db.q('端末鍵')} <> {db.ph()}")
        args.append(keep)
    db.run(f"DELETE FROM {db.q(push.TABLE)} WHERE {' AND '.join(where)}", args)
    try:
        push._write_admin()
    except Exception:
        pass


# ---------------------------------------------------------------------------
# 教材（家族ごと）
# ---------------------------------------------------------------------------
def family_devices(family_id, current=""):
    now = db.now()
    rows = db.select("端末", f"{db.q('家族ID')} = {db.ph()} AND {db.q('取り消し')} = 0 AND {db.q('期限')} >= {db.ph()}", [family_id, now])
    rows.sort(key=lambda r: -int(r["最後に使った日時"] or 0))
    return [{"id": r["端末ID"], "name": label(r["端末名"]), "last": int(r["最後に使った日時"] or 0), "since": int(r["作成日時"] or 0),
             "current": r["端末ID"] == current} for r in rows]


def revoke_family_device(family_id, device_id):
    r = db.select("端末", f"{db.q('家族ID')} = {db.ph()} AND {db.q('端末ID')} = {db.ph()}", [family_id, device_id])
    if not r:
        return False
    db.run(f"UPDATE {db.q('端末')} SET {db.q('取り消し')} = 1 WHERE {db.q('端末ID')} = {db.ph()}", [device_id])
    _drop_push(("kyouzai",), family=family_id, devices=[r[0]["鍵"]])
    return True


def revoke_family_all(family_id, keep_device=""):
    """その 家族の 端末を ぜんぶ ログアウト（keep_device：いま 使って いる 端末は のこす）。通知の 宛先も"""
    keep_key = ""
    if keep_device:
        r = db.select("端末", f"{db.q('端末ID')} = {db.ph()}", [keep_device])
        keep_key = r[0]["鍵"] if r else ""
    db.run(f"UPDATE {db.q('端末')} SET {db.q('取り消し')} = 1 WHERE {db.q('家族ID')} = {db.ph()} AND {db.q('端末ID')} <> {db.ph()}",
           [family_id, keep_device or ""])
    _drop_push(("kyouzai",), family=family_id, keep=keep_key or None)


# ---------------------------------------------------------------------------
# 家計簿・買い物（共通）
# ---------------------------------------------------------------------------
def _kakei_where():
    return f"{db.q('アプリ')} IN ({', '.join([db.ph()] * len(KAKEI))})"


def kakei_devices(current=""):
    now = db.now()
    rows = db.select("アプリの端末", f"{_kakei_where()} AND {db.q('取り消し')} = 0 AND {db.q('期限')} >= {db.ph()}", list(KAKEI) + [now])
    rows.sort(key=lambda r: -int(r["最後に使った日時"] or 0))
    return [{"id": r["鍵"][:16], "name": label(r["端末名"]), "last": int(r["最後に使った日時"] or 0), "since": int(r["作成日時"] or 0),
             "current": r["鍵"] == current} for r in rows]


def revoke_kakei_device(short_id):
    """id：鍵の はじめの 16文字（画面に 鍵 そのものは 出さない）"""
    short_id = str(short_id or "")
    if len(short_id) != 16:
        return []
    keys = [r["鍵"] for r in db.select("アプリの端末", _kakei_where(), list(KAKEI)) if r["鍵"].startswith(short_id)]
    for k in keys:
        db.run(f"UPDATE {db.q('アプリの端末')} SET {db.q('取り消し')} = 1 WHERE {db.q('鍵')} = {db.ph()}", [k])
    _drop_push(("kakeibo", "kaimono"), devices=keys)
    return keys


def revoke_kakei_all(keep=""):
    rows = db.select("アプリの端末", f"{_kakei_where()} AND {db.q('取り消し')} = 0", list(KAKEI))
    keys = [r["鍵"] for r in rows if r["鍵"] != keep]
    for k in keys:
        db.run(f"UPDATE {db.q('アプリの端末')} SET {db.q('取り消し')} = 1 WHERE {db.q('鍵')} = {db.ph()}", [k])
    _drop_push(("kakeibo", "kaimono"), keep=keep or None)
    return keys
