"""設定。Streamlit 版と 同じ データベースを 使う。

つなぎ先の きめ方（上から じゅんに）：
1. 環境変数 KZ_SQLITE=ファイル名 … テスト用（SQLite）
2. .streamlit/secrets.toml の [mysql] … 今の Streamlit 版と 同じ 設定を、プログラムが 読む
"""
import os
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent           # リポジトリの いちばん上（~/server/kyouzai）
if str(ROOT) not in sys.path:                           # 教材の モジュール（kzctx・history・kz_apps など）を 読める ように
    sys.path.insert(0, str(ROOT))
DIST = ROOT / "frontend" / "dist"                        # 画面（npm run build の でき上がり）

DEVICE_DAYS = int(os.environ.get("KZ_DEVICE_DAYS", 30))          # 端末の ログインを 保つ 日数（使う たびに「今から 30日」に 延びる）
PIN_IDLE_SECONDS = int(os.environ.get("KZ_PIN_IDLE", 2 * 3600))  # PIN つきの 利用者は、使わずに これだけ たつと「だれが使う？」へ もどる
COOKIE_NAME = "kz_device"
# クッキーの Secure（https だけで 送る）。手元で http://localhost を 試す ときだけ KZ_INSECURE_COOKIE=1
COOKIE_SECURE = os.environ.get("KZ_INSECURE_COOKIE", "") != "1"


def db_config():
    p = os.environ.get("KZ_SQLITE")
    if p:
        return {"sqlite": p}
    path = ROOT / ".streamlit" / "secrets.toml"
    with path.open("rb") as f:
        m = tomllib.load(f).get("mysql")
    if not m:
        raise RuntimeError("secrets.toml に [mysql] が ありません")
    return dict(m)


def secret(key):
    """secrets.toml の 1つの 値（環境変数が あれば そちら）。テスト中（KZ_SQLITE）は 環境変数だけ"""
    v = os.environ.get(key)
    if v or os.environ.get("KZ_SQLITE"):
        return v
    try:
        with (ROOT / ".streamlit" / "secrets.toml").open("rb") as f:
            return tomllib.load(f).get(key)
    except OSError:
        return None
