"""サーバーの 見はり番（launchd「com.kyouzai.watch」が 2分ごとに 動かす）。

127.0.0.1:8000/api/health が 2回 続けて だめなら、「サーバーが 止まった」を スマホに 通知する（家計簿の 設定で
「サーバーが 止まった・もどった とき」を オンに した スマホ）。もどったら「もどりました」。
宛先は .push_admin.json（api/push.py が 書く 写し）から 読む ので、データベースが 止まって いても 送れる。
iMac ごと 止まった（電源・ネット）ときは 送れない。

  .venv-api/bin/python scripts/watchdog.py           # 1回 見る
  .venv-api/bin/python scripts/watchdog.py --test    # 宛先に ためしの 通知
"""
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from api import push  # noqa: E402

HEALTH = os.environ.get("KZ_HEALTH_URL", "http://127.0.0.1:8000/api/health")
STATE = Path(os.environ.get("KZ_WATCH_STATE") or ROOT / ".watchdog.json")
FAILS = 2


def healthy():
    try:
        with urllib.request.urlopen(HEALTH, timeout=15) as r:
            return r.status == 200 and json.loads(r.read()).get("ok") is True
    except Exception:
        return False


def targets():
    try:
        return json.loads((Path(os.environ.get("KZ_PUSH_ADMIN_FILE") or push.ADMIN_FILE)).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def tell(title, body):
    codes = []
    for t in targets():
        codes.append(push.send_one({**t, "アプリ": "kakeibo"}, {"title": title, "body": body, "url": "/kakeibo", "tag": "server",
                                                             "icon": push.ICON["kakeibo"]}))
    return codes


def main():
    if "--test" in sys.argv:
        print(tell("🖥️ 見はり番の テスト", "サーバーが 止まったら ここに 知らせます"))
        return
    try:
        st = json.loads(STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        st = {}
    ok = healthy()
    now = time.strftime("%m/%d %H:%M")
    if ok:
        if st.get("down"):
            print(now, "もどりました", tell("✅ サーバーが もどりました", f"{now} から また 使えます"), flush=True)
        st = {"fails": 0, "down": False}
    else:
        st["fails"] = st.get("fails", 0) + 1
        if st["fails"] >= FAILS and not st.get("down"):
            st["down"] = True
            print(now, "止まっています", tell("⚠️ サーバーが 止まって います", f"{now} ごろから 家計簿・買い物・教材が 開けません"), flush=True)
    STATE.write_text(json.dumps(st), encoding="utf-8")


if __name__ == "__main__":
    main()
