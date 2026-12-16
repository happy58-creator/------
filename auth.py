"""教材の ページから 見る「いまの 人」の 小物。

ログインそのものは FastAPI の 家族アカウント（api/main.py・api/db.py）が する。
ここは、ページの 中で 使う 2つだけ：管理者か どうか と、前の 名簿（MySQL の「ユーザー」の 表）の 名前。
"""
import unicodedata

import kzctx
import sqlstore

USERS_SHEET = "ユーザー"
USERS_HEADER = ["名前", "パスワード", "誕生日", "管理者"]
GUEST_ACCOUNT_NAMES = {"ゲスト", "げすと", "guest"}  # 名簿で この 名前の アカウントは ゲスト用


def is_admin():
    c = kzctx.ctx()
    return c.admin and not c.guest


def _norm_name(text):
    return unicodedata.normalize("NFKC", str(text or "")).strip().replace(" ", "").replace("　", "").lower()


def is_guest_row(row):
    return _norm_name(row.get("名前")) in GUEST_ACCOUNT_NAMES


@kzctx.cache(ttl=60)
def _load_users():
    """前の 名簿（記録の 画面で、管理者が 人を えらぶ ときに 使う）"""
    return sqlstore.records(USERS_SHEET, USERS_HEADER)
