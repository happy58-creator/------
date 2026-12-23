"""成績の履歴を Google スプレッドシートに保存する（未設定なら手元の CSV に保存）。"""
import csv
import re
import time
from pathlib import Path

import kzctx

import sqlstore

LOCAL_DIR = Path(__file__).parent / "history"

# シート名 -> 列見出し（日時と名前は自動で先頭に付く）
SHEETS = {
    "計算": ["コース", "計算", "点数", "正解数", "詳細"],
    "連打": ["コース秒数", "回数", "回/秒", "ランク"],
    "国語": ["テーマ", "点数", "詳細", "学年", "科目"],
    "入力チェック": ["ページ", "入力", "理由", "学年"],   # ふざけた入力など（管理者だけ見られる）
    "学習": ["教科", "学年", "単元", "単元名"],          # 「まなぶ」でまなんだ単元（まなんだ ✓）
    "タイピング": ["種類", "テーマ", "モード", "ノーミス正解", "ミスした問題", "タイム秒", "点数", "年齢層", "詳細"],
    "漢字": ["学年", "モード", "年齢層", "点数", "正解数", "詳細"],
    "ログイン": ["操作", "種類"],
    "プログラミング": ["言語", "テーマ", "年齢層", "点数", "正解数", "詳細"],
    "英語": ["コース", "年齢層", "テーマ", "点数", "正解数", "詳細"],
    "スピーキング": ["モード", "コース", "年齢層", "テーマ", "点数", "正解数", "詳細"],   # AI英語スピーキング（聞いて答える・見て話す）
    "チェス": ["あそびかた", "難易度", "結果", "手数"],
    "ボードゲーム": ["ゲーム", "あそびかた", "難易度", "結果", "手数"],        # オセロ・五目並べ（CPU対戦・2人対戦）
    "オンライン対戦": ["ゲーム", "部屋", "相手", "結果", "内容"],
    "トランプ": ["ゲーム", "人数", "結果"],                       # 神経衰弱・ババ抜き・七並べ・大富豪（コンピューター対戦）
    "ストーリー": ["キャラ", "難易度", "結果", "クリアしたステージ", "アビリティ", "エクストラ"],
    "ITパスポート": ["モード", "内容", "点数", "正解数", "問題数", "時間秒", "合否", "正誤"],
    "基本情報": ["モード", "内容", "点数", "正解数", "問題数", "時間秒", "合否", "正誤"],          # 基本情報技術者（ITパスポートと同じ形）   # 正誤：1問ごとの正誤（JSON。履歴の表には出さない）
}
BASE_COLUMNS = ["日時", "名前"]
# 記録の 持ち主（名前が 同じ 別の 家族の 子と まざらない ように）。列の いちばん 後ろに つく（前の 表・CSV と 形が あう）
OWNER_COLUMNS = ["家族ID", "利用者ID"]


KEY_COLUMN = "記録キー"     # 同じ 結果を 2回 入れない ための しるし（記録と いっしょに 1回の 書きこみで 入る）


def columns(sheet):
    """その 表の 列（日時・名前 ＋ 表ごとの 列 ＋ 持ち主 ＋ 記録キー）"""
    return BASE_COLUMNS + SHEETS[sheet] + OWNER_COLUMNS + [KEY_COLUMN]


def _spreadsheet():
    """secrets に gcp_service_account と SPREADSHEET_ID があれば接続する。なければ None。"""
    try:
        info = dict(kzctx.secrets()["gcp_service_account"])
        sheet_id = kzctx.secrets()["SPREADSHEET_ID"]
    except Exception:
        return None
    return _open_spreadsheet(tuple(sorted(info.items())), sheet_id)


@kzctx.cache
def _open_spreadsheet(info_items, sheet_id):
    import gspread

    return gspread.service_account_from_dict(dict(info_items)).open_by_key(sheet_id)


_checked_headers = set()


def _worksheet(book, name):
    import gspread

    header = columns(name)
    try:
        ws = book.worksheet(name)
    except gspread.WorksheetNotFound:
        ws = book.add_worksheet(title=name, rows=1000, cols=len(header))
        ws.append_row(header)
        _checked_headers.add(name)
        return ws
    if name not in _checked_headers:
        # 前のバージョンで作ったタブに、あとから増えた列（詳細など）の見出しを足す
        current = ws.row_values(1)
        if current != header and current == header[: len(current)]:
            if ws.col_count < len(header):
                ws.add_cols(len(header) - ws.col_count)
            ws.update(range_name="A1", values=[header])
        _checked_headers.add(name)
    return ws


def _csv_path(name):
    return LOCAL_DIR / f"{name}.csv"


def _append_csv(name, row):
    LOCAL_DIR.mkdir(exist_ok=True)
    path = _csv_path(name)
    is_new = not path.exists()
    with path.open("a", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        if is_new:
            writer.writerow(columns(name))
        writer.writerow(row)


def log_result(sheet, who=None, owner=None, _key="", **fields):
    """1回ぶんの結果を保存。保存先 "sheets" / "csv" を返す。ゲームは止めない。

    who を渡すと、その名前で記録する（ログイン失敗など、まだ名前が決まっていないとき用）。
    """
    uid, fam, _nm = kzctx.person_of(who)
    if owner and owner[0]:                  # (利用者ID, 家族ID) が わかって いる とき（オンライン対戦の ほかの 家族の 人 など）
        uid, fam = owner[0], owner[1]
    row = [time.strftime("%Y-%m-%d %H:%M:%S"), who or kzctx.player_name()]
    row += [fields.get(col, "") for col in SHEETS[sheet]]
    row += [fam or "", uid or "", _key or ""]
    if sqlstore.enabled():
        try:
            sqlstore.insert(sheet, columns(sheet), [dict(zip(columns(sheet), row))])
            print(f"[記録] {sheet}：{row[1]}", flush=True)
            flush_outbox()
            return "mysql"
        except Exception as e:
            print(f"[history] {sheet} を MySQL に 書けない: {type(e).__name__}: {e}", flush=True)
            if _to_outbox(sheet, row):                 # iMac の ファイルに のこして、データベースが もどったら 入れる（消えない）
                kzctx.toast("記録は いったん サーバーに あずけたよ（あとで 自動で 保存されます）", "info")
                return "outbox"
            kzctx.toast(f"記録を保存できなかったよ：{e}", "warning")
            return None
    book = _spreadsheet()
    if book is not None:
        try:
            _worksheet(book, sheet).append_row(row, value_input_option="USER_ENTERED")
            return "sheets"
        except Exception as e:
            kzctx.toast(f"スプレッドシートに保存できなかったので、パソコンのCSVに保存したよ：{e}", "warning")
    try:
        _append_csv(sheet, row)
        return "csv"
    except Exception:
        return None


OUTBOX = LOCAL_DIR / "_outbox.jsonl"     # データベースに 書けなかった 記録（1行 1件）
import threading  # noqa: E402
_OUT_LOCK = threading.Lock()


def _to_outbox(sheet, row):
    import json
    try:
        with _OUT_LOCK:
            LOCAL_DIR.mkdir(parents=True, exist_ok=True)
            with OUTBOX.open("a", encoding="utf-8") as f:
                f.write(json.dumps({"sheet": sheet, "row": row}, ensure_ascii=False) + "\n")
        return True
    except Exception as e:
        print(f"[history] あずけられない: {type(e).__name__}: {e}", flush=True)
        return False


def flush_outbox():
    """あずけた 記録を データベースに 入れる（書けた ときに 呼ぶ。入れられなかった 分は のこす）"""
    if not OUTBOX.exists() or not sqlstore.enabled() or not _OUT_LOCK.acquire(blocking=False):
        return 0
    try:
        return _flush()
    finally:
        _OUT_LOCK.release()


def _flush():
    import json
    try:
        lines = [x for x in OUTBOX.read_text(encoding="utf-8").splitlines() if x.strip()]
    except Exception:
        return 0
    left, n = [], 0
    for line in lines:
        try:
            it = json.loads(line)
            cols = columns(it["sheet"])
            row = (list(it["row"]) + [""] * len(cols))[:len(cols)]
            sqlstore.insert(it["sheet"], cols, [dict(zip(cols, row))])
            n += 1
        except Exception:
            left.append(line)
    try:
        if left:
            OUTBOX.write_text("\n".join(left) + "\n", encoding="utf-8")
        else:
            OUTBOX.unlink()
    except Exception:
        pass
    if n:
        print(f"[history] あずけた 記録を {n}件 保存しました", flush=True)
    return n


def log_once(sheet, token, **fields):
    """同じ token の結果は1回しか保存しない（再描画で二重に記録しないため）。"""
    done = kzctx.state().setdefault("history_logged", set())
    c = kzctx.ctx()
    tid = f"{c.profile or kzctx.name_key(c.name)}|{token}"[:190]   # 人ごと。記録の 行に いっしょに 書くので、起動しなおしても・とちゅうで 落ちても 2回 入らない
    if token in done or _logged(sheet, tid):
        print(f"[記録] {sheet}：{token} は もう 記録ずみ", flush=True)
        done.add(token)
        return "dup"
    done.add(token)
    where = log_result(sheet, _key=tid, **fields)
    if where is None:                       # 保存 できなかった → もう一度 送れば 記録できる ように（「記録ずみ」に しない）
        done.discard(token)
    return where


def _logged(sheet, tid):
    """その 記録キーの 行が もう ある（データベース か、あずけた ファイルの 中）"""
    try:
        if sqlstore.enabled() and sqlstore.find(sheet, columns(sheet), KEY_COLUMN, [tid]):
            return True
    except Exception as e:
        print(f"[history] 記録キーを 調べられない：{type(e).__name__}: {e}", flush=True)
    try:
        if OUTBOX.exists() and tid in OUTBOX.read_text(encoding="utf-8"):
            return True
    except Exception:
        pass
    return False


_DT_YMD = re.compile(r"^\s*(\d{4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})日?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?")
_DT_MDY = re.compile(r"^\s*(\d{1,2})/(\d{1,2})/(\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?")


def norm_datetime(v):
    """日時を「2026-10-12 09:05:00」の 形に そろえる。
    スプレッドシートの ころの 記録は、シートが 日付に 変えて しまって いた ため「2026/10/12 9:05:00」や「10/12/2026」、
    日付の 数（45000.5 の ような 数）で 入って いる ことが ある（MySQL への 引っこしで その まま うつった）"""
    if isinstance(v, (int, float)) and 20000 < v < 80000:               # スプレッドシートの 日付の 数（1899-12-30 から の 日数）
        from datetime import datetime, timedelta
        return (datetime(1899, 12, 30) + timedelta(days=float(v))).strftime("%Y-%m-%d %H:%M:%S")
    t = str(v or "")
    m = _DT_YMD.match(t)
    if m:
        y, mo, d, hh, mm, ss = m.groups()
    else:
        m = _DT_MDY.match(t)
        if not m:
            return t
        mo, d, y, hh, mm, ss = m.groups()
    return f"{y}-{int(mo):02d}-{int(d):02d} {int(hh or 0):02d}:{mm or '00'}:{ss or '00'}"


def read_history(sheet):
    """履歴を行のリスト（見出し付きの dict）で返す。日時は「2026-10-12 09:05:00」の 形に そろえる。"""
    rows = _read_raw(sheet)
    for r in rows:
        if "日時" in r:
            r["日時"] = norm_datetime(r["日時"])
    return rows


def _read_raw(sheet):
    if sqlstore.enabled():
        try:
            return sqlstore.records(sheet, columns(sheet))     # 数字は 数に（スプレッドシートの ときと 同じ）
        except Exception as e:
            print(f"[history] {sheet} を MySQL から 読めない: {type(e).__name__}: {e}", flush=True)
            return []
    book = _spreadsheet()
    if book is not None:
        try:
            return _worksheet(book, sheet).get_all_records()
        except Exception:
            pass
    path = _csv_path(sheet)
    if path.exists():
        with path.open(encoding="utf-8-sig") as f:
            return list(csv.DictReader(f))
    return []


def storage_label():
    if sqlstore.enabled():
        return "MySQL（このサーバーの データベース）"
    return "Googleスプレッドシート" if _spreadsheet() is not None else "このパソコンのCSV（historyフォルダ）"
