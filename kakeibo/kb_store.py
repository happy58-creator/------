"""保存のしくみ（Streamlit なし。FastAPI 版の api/kakeibo.py から 使う）。
MySQL（sqlstore.py。表の 名前は「家計簿_」＋表の名前）に 保存する。
つなぎ先が 決まって いない とき（sqlstore.enabled() が False）は、手元の CSV（data フォルダ。試す 用）。
表の 中身は アプリの 中に「写し」を 持ち、保存した ときは その 表の 写しを 差しかえる。"""
import csv
import sys
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

_ROOT = str(Path(__file__).resolve().parent.parent)
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)
import sqlstore  # noqa: E402   教材の sqlstore.py（MySQL）

TABLES = {
    "記録": ["ID", "日付", "種類", "金額", "カテゴリ", "メモ", "登録日時", "支払方法", "明細"],   # 明細：撮影入力の品物（JSON）     # 支払方法：現金・クレカ（支出だけ）
    "予算": ["カテゴリ", "予算", "表示"],                                                  # 表示が "0" の項目は予算の画面に出さない
    "サブスク": ["ID", "名前", "金額", "周期", "次の支払日", "支払日の日", "カテゴリ", "メモ"],
    "カテゴリ": ["種類", "名前", "アイコン"],
    "積立": ["ID", "名前", "支払", "開始月", "並び", "メモ", "合計額", "月額", "前回支払日", "目安"],     # 目安：固定・逆算
    "積立記録": ["ID", "項目ID", "月", "種類", "金額"],       # 種類：積立（その月から先の毎月の額）・支払（払った額）・補填（払った額）
    "アイコン名": ["キー", "名前"],          # アイコンに自分でつけた名前（レポートの見出し）
    # 買い物リスト（shopping/）
    "買い物": ["ID", "品名", "ジャンル", "メモ", "店舗ID", "済", "登録日時", "優先"],        # 優先：空・1（優先）・2（最優先）
    "店舗": ["ID", "店名", "緯度", "経度", "並び", "別名"],      # 別名：地図でちがう書き方のときの名前（例：無印、MUJI）
    "価格記録": ["ID", "品名", "店舗ID", "店名", "値段", "量", "単位", "入数", "単価", "基準", "基準量", "日付", "メモ"],   # 買い物リストの「計算」で残した値段（単価＝基準量あたりの税込の値段）
    "支店": ["ID", "店舗ID", "支店名", "緯度", "経度", "規模"],   # お店の中の店舗（例：無印良品 → イオンモール福岡店）。規模：大1km・中600m・小300m（空は中）
    "買い物ジャンル": ["名前", "アイコン", "並び"],
    "買い物の記憶": ["キー", "品名", "ジャンル", "更新"],         # 品名とジャンルの組み合わせ（次に同じ品名を入れたら、そのジャンルを選ぶ）
    "レシートの記憶": ["キー", "品名", "カテゴリ", "更新"],      # 家計簿のレシート読み取り：レシートの書き方（キー）→ 直した品名・カテゴリ（次から自動で直す）
    "ふりかえり": ["月", "コメント", "日時"],             # 月の ふりかえり（AI のひとこと。家計簿・買い物リスト 共通）
    "購入記録": ["ID", "日時", "品ID", "品名", "ジャンル", "店舗ID", "店名", "値段", "量", "単位", "入数", "税", "価格ID"],   # 「買った」にした日時・近くの登録店（カレンダー）。値段〜はカレンダーで入れた値段（価格ID＝価格記録のID）
}
LOCAL_DIR = Path(__file__).parent / "data"
CACHE_SECONDS = 300   # 写しを 使う 時間（MySQL を 直接 さわった ときは、これだけ たつと 画面に 出る）
SQL_PREFIX = "家計簿_"   # MySQL の 表の 名前（教材の 表と まざらない ように）
_M = {"rows": {}, "at": {}, "lock": threading.RLock()}


def using_sql():
    return sqlstore.enabled()


def using_sheets():
    """保存先が 手元の CSV では ない か（画面の「このパソコンだけに 保存」の 注意を 出すか どうか）"""
    return using_sql()


def _memo():
    return _M


def _clean(name, rows):
    """写しに 入れる 形（すべて 文字）"""
    cols = TABLES[name]
    return [{c: ("" if r.get(c) is None else str(r.get(c))) for c in cols} for r in rows]


def _read(name):
    cols = TABLES[name]
    if using_sql():
        return sqlstore.rows(SQL_PREFIX + name, cols)
    path = LOCAL_DIR / f"{name}.csv"
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as f:
        rows = list(csv.reader(f))
    if not rows:
        return []
    head = rows[0]
    return [{c: (r[head.index(c)] if c in head and head.index(c) < len(r) else "") for c in cols} for r in rows[1:] if any(r)]


def load(name):
    """表の中身（dict の一覧）。写しがあれば、それを使う（Google に問い合わせない）"""
    m = _memo()
    if name not in m["rows"] or time.time() - m["at"].get(name, 0) > CACHE_SECONDS:
        m["rows"][name] = _read(name)
        m["at"][name] = time.time()
    return [dict(r) for r in m["rows"][name]]


def _keep(name, rows):
    m = _memo()
    m["rows"][name] = rows
    m["at"][name] = time.time()


def save(name, rows):
    """表を まるごと 書きかえる（その 表の 写しも 差しかえる）"""
    cols = TABLES[name]
    rows = _clean(name, rows)
    with _M["lock"]:
        if using_sql():
            sqlstore.replace(SQL_PREFIX + name, cols, rows)
        else:
            LOCAL_DIR.mkdir(exist_ok=True)
            with (LOCAL_DIR / f"{name}.csv").open("w", encoding="utf-8", newline="") as f:
                csv.writer(f).writerows([cols] + [[r[c] for c in cols] for r in rows])
        _keep(name, rows)


def append(name, row):
    """1行 たす（ID と 登録日時は 自動）"""
    row = dict(row)
    if "ID" in TABLES[name] and not row.get("ID"):
        row["ID"] = uuid.uuid4().hex[:10]
    if "登録日時" in TABLES[name]:
        row["登録日時"] = datetime.now().strftime("%Y-%m-%d %H:%M")
    with _M["lock"]:
        current = load(name)
        if using_sql():
            sqlstore.insert(SQL_PREFIX + name, TABLES[name], _clean(name, [row]))
            _keep(name, _clean(name, current) + _clean(name, [row]))
        else:
            save(name, current + [row])
    return row
