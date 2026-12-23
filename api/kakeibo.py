"""家計簿（/kakeibo）。教材とは 別の アプリ。ログインは 買い物リストと 共通（api/appauth.py）。

画面は kakeibo/ui/index.html（もとは Streamlit の 部品）。/static/bridge.js が Streamlit の かわりに なり、
ここ（/api/kakeibo/state）と やりとり する：
  ・GET  … 画面に わたす もの {data, done, ocr, ai}
  ・POST … 画面からの 値 {queue, ocr, ai, logout}。queue の 操作は ID で 見分けて 1回だけ 保存する
保存は kakeibo/kb_store.py（MySQL の「家計簿_〇〇」の 表）、計算は kb_calc.py、AI は kb_ocr.py・kb_ai.py。
"""
import re
import sys
import threading
from datetime import date

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from . import config, db, devices, push, realtime, security
import opslog  # noqa: E402
from .appauth import APPS, AppAuth

KB_DIR = config.ROOT / "kakeibo"
UI_DIR = KB_DIR / "ui"
if str(KB_DIR) not in sys.path:
    sys.path.insert(0, str(KB_DIR))
import kb_ai  # noqa: E402
import kb_calc as calc  # noqa: E402
import kb_ocr as ocr  # noqa: E402
import kb_store as store  # noqa: E402
from kb_calc import EXPENSE, INCOME  # noqa: E402

AUTH = AppAuth("kakeibo", "#3db48d")
router = APIRouter()

DEFAULT_CATS = {
    EXPENSE: [("🍽️", "食費"), ("🧴", "日用品"), ("👕", "衣服"), ("💄", "美容"), ("🥂", "交際費"), ("💊", "医療費"),
              ("📝", "教育費"), ("💡", "光熱費"), ("🚃", "交通費"), ("📱", "通信費"), ("🏠", "住居費"), ("🔁", "サブスク"), ("📦", "その他")],
    INCOME: [("💴", "給与"), ("🎁", "賞与"), ("💼", "副収入"), ("📦", "その他")],
}


class LoginIn(BaseModel):
    password: str


@router.post("/api/kakeibo/login")
def login(body: LoginIn, request: Request):
    return AUTH.login(body.password, request)


def set_password(text, keep=""):
    """パスワードを かえる。keep（いま 使って いる 端末の 鍵）以外は ぜんぶ ログアウト（家計簿・買い物の 両方。通知の 宛先も）"""
    AUTH.set_password(text)
    gone = devices.revoke_kakei_all(keep)
    for a in APPS.values():
        for k in gone:
            a.sessions.pop(k, None)
    return gone


# ---- 端末と パスワード（家計簿・買い物で 共通。設定の 画面から） ----
@router.get("/api/kakeibo/devices")
def list_devices(request: Request):
    key = AUTH.need(request)
    return AUTH.args(request, {"devices": devices.kakei_devices(key)})


class RevokeIn(BaseModel):
    id: str


@router.post("/api/kakeibo/devices/revoke")
def revoke_device(body: RevokeIn, request: Request):
    key = AUTH.need(request)
    gone = devices.revoke_kakei_device(body.id)
    if not gone:
        raise HTTPException(404, "その 端末は 見つかりませんでした")
    for a in APPS.values():
        for k in gone:
            a.sessions.pop(k, None)
    db.log("家計簿 端末の取り消し", body.id, ip=security.client_ip(request))
    return AUTH.args(request, {"ok": True, "self": key in gone})


@router.post("/api/kakeibo/devices/revoke-others")
def revoke_others(request: Request):
    key = AUTH.need(request)
    gone = devices.revoke_kakei_all(key)
    for a in APPS.values():
        for k in gone:
            a.sessions.pop(k, None)
    db.log("家計簿 端末の取り消し", "この端末以外ぜんぶ", ip=security.client_ip(request))
    return AUTH.args(request, {"ok": True, "n": len(gone)})


class PasswordIn(BaseModel):
    old: str
    new: str


@router.post("/api/kakeibo/password")
def change_password(body: PasswordIn, request: Request):
    key = AUTH.need(request)
    ip = security.client_ip(request)
    wait = AUTH.gate.wait("kakei-pw", ip)
    if wait:
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってください")
    if not AUTH.check_password(body.old):
        AUTH.gate.fail("kakei-pw", ip)
        raise HTTPException(403, "いまの パスワードが ちがいます")
    AUTH.gate.ok("kakei-pw", ip)
    if len(security.norm(body.new)) < 8:
        raise HTTPException(400, "新しい パスワードは 8文字以上に してください")
    if security.norm(body.new) == security.norm(body.old):
        raise HTTPException(400, "いまと 同じ パスワードです")
    set_password(body.new, keep=key)
    db.log("家計簿 パスワード変更", "ほかの端末はログアウト", ip=ip)
    return AUTH.args(request, {"ok": True})


# ---------------------------------------------------------------------------
# 画面に わたす もの・画面からの 操作（もとの kakeibo/app.py と 同じ 中身）
# ---------------------------------------------------------------------------
_LOCK = threading.Lock()   # 保存は 1つずつ（同時に 押しても 表が こわれない ように）


def categories():
    rows = [{"種類": r["種類"], "名前": r["名前"], "アイコン": r.get("アイコン") or "📦"} for r in store.load("カテゴリ") if r["名前"]]
    for kind, defaults in DEFAULT_CATS.items():
        if not any(r["種類"] == kind for r in rows):
            rows += [{"種類": kind, "名前": n, "アイコン": i} for i, n in defaults]
    return rows


class BadInput(ValueError):
    """画面から 来た 値が へん（何度 送っても 保存 できない → その 操作は 捨てて 知らせる）"""


MAX_CELL = {"明細": 20000}          # 1つの ます に 入れて よい 文字の 数（ほかは 500）


def pick(table, row):
    """画面から 来た 行を 表の 形に（知らない 列は すてる・長すぎる 文字は 切る・型を 確かめる）"""
    if not isinstance(row, dict):
        raise BadInput("行の 形が ちがいます")
    out = {}
    for c in store.TABLES[table]:
        v = row.get(c, "")
        if v is None or isinstance(v, (dict, list)):
            v = ""
        out[c] = str(v)[:MAX_CELL.get(c, 500)]
    if "金額" in out and out["金額"] and not _NUM.match(out["金額"].replace(",", "").strip()):
        raise BadInput("金額が 数では ありません")
    if "日付" in out and out["日付"] and not _DATE.match(out["日付"]):
        raise BadInput("日付の 形が ちがいます")
    return out


_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_NUM = re.compile(r"^-?\d+(\.\d+)?$")
# 表ごとの 行の キー（表を まぜる とき・1行ずつ 保存する とき）
KEYS = {"積立": lambda r: r.get("ID"), "積立記録": lambda r: r.get("ID"), "アイコン名": lambda r: r.get("キー"),
        "予算": lambda r: r.get("カテゴリ"), "カテゴリ": lambda r: (r.get("種類"), r.get("名前"))}


def _merged(table, rows, base):
    """画面の 表（rows）を いまの 表に 当てる。base（画面が 見て いた 表）が あれば 3方向で まぜる（家族の 同時の 変更を 消さない）"""
    if not isinstance(rows, list):
        raise BadInput("行の 一覧が ありません")
    if base is None:                                 # 前の 画面（base を 送らない）：今まで どおり 表ごと
        return rows
    return store.merge3(store.load(table), [r for r in base if isinstance(r, dict)], rows, KEYS[table])


def _rename_cats(renames):
    """カテゴリの 名前を かえたら、記録・予算・レシートの 記憶も 新しい 名前に（前の 名前の ままで 集計が ずれない ように）"""
    ren = {}
    for x in renames or []:
        if isinstance(x, dict) and x.get("from") and x.get("to") and x["from"] != x["to"]:
            ren[(str(x.get("種類") or ""), str(x["from"]))] = str(x["to"])[:40]
    if not ren:
        return
    recs = [{**r, "カテゴリ": ren[(r["種類"], r["カテゴリ"])]} for r in store.load("記録") if (r["種類"], r["カテゴリ"]) in ren]
    store.put_rows("記録", "ID", recs)
    subs = [{**r, "カテゴリ": exp_name} for r in store.load("サブスク")
            for exp_name in [ren.get((calc.EXPENSE, r.get("カテゴリ")))] if exp_name]      # サブスクの カテゴリも（支出）
    store.put_rows("サブスク", "ID", subs)
    exp = {f: t for (k, f), t in ren.items() if k == calc.EXPENSE}
    if exp:
        bud = store.load("予算")
        if any(r["カテゴリ"] in exp for r in bud):
            store.save("予算", [{**r, "カテゴリ": exp.get(r["カテゴリ"], r["カテゴリ"])} for r in bud])
        memo = [{**r, "カテゴリ": exp[r["カテゴリ"]]} for r in store.load("レシートの記憶") if r.get("カテゴリ") in exp]
        store.put_rows("レシートの記憶", "キー", memo)


def apply(a):
    """画面からの 操作を 1つ 保存する"""
    t = a.get("type")
    if t == "add_record":
        rec = pick("記録", a["rec"])
        if rec.get("ID") and any(r["ID"] == rec["ID"] for r in store.load("記録")):
            return                                   # 同じ 記録を 2回 入れない
        store.append("記録", rec)
    elif t == "delete_record":
        store.drop_rows("記録", "ID", [a["rid"]])
    elif t == "save_budgets":
        rows = [{"カテゴリ": str(r["カテゴリ"]), "予算": calc.to_int(r.get("予算")), "表示": "0" if str(r.get("表示")) == "0" else ""}
                for r in a["rows"] if isinstance(r, dict) and (calc.to_int(r.get("予算")) > 0 or str(r.get("表示")) == "0")]
        store.save("予算", _merged("予算", rows, a.get("base")))
    elif t == "save_table" and a.get("table") in ("積立", "積立記録", "アイコン名"):
        store.save(a["table"], _merged(a["table"], [pick(a["table"], r) for r in a.get("rows") or []], a.get("base")))
    elif t == "add_sub":
        store.add_rows("サブスク", [pick("サブスク", a["row"])])          # 同じ ID は 足さない（送りなおしでも 1つ）
    elif t == "update_sub":
        if any(s["ID"] == a["row"]["ID"] for s in store.load("サブスク")):
            store.put_rows("サブスク", "ID", [pick("サブスク", a["row"])])
    elif t == "delete_sub":
        store.drop_rows("サブスク", "ID", [a["sid"]])
    elif t == "pay_sub":
        subs = store.load("サブスク")
        s = next((x for x in subs if x["ID"] == a["sid"]), None)
        if s:
            # 2回 送られても 1回分：記録は rid で 1つだけ。記録が もう あれば、次の支払日が まだ 進んで いない ときだけ 進める
            rid = str(a.get("rid") or "")
            done = next((r for r in store.load("記録") if rid and r["ID"] == rid), None)
            due = calc.to_date(s["次の支払日"])
            if done is None:
                rec, nxt = calc.pay_sub(s, due)
                store.add_rows("記録", [{**rec, "ID": rid}])
                store.put_rows("サブスク", "ID", [pick("サブスク", nxt)])
            elif due and calc.to_date(done["日付"]) and due <= calc.to_date(done["日付"]):
                _rec, nxt = calc.pay_sub(s, due)
                store.put_rows("サブスク", "ID", [pick("サブスク", nxt)])
    elif t == "add_records":
        store.add_rows("記録", [pick("記録", r) for r in a.get("recs") or []])
    elif t == "update_records":
        have = {r["ID"] for r in store.load("記録")}
        store.drop_rows("記録", "ID", a.get("del") or [])
        store.put_rows("記録", "ID", [pick("記録", r) for r in a.get("rows") or [] if isinstance(r, dict) and r.get("ID") in have])   # 消された 行は もどさない
        store.add_rows("記録", [pick("記録", r) for r in a.get("add") or []])
    elif t == "add_shop":
        if a.get("store"):
            rows = store.load("店舗")
            if not any(r["ID"] == a["store"]["ID"] for r in rows):
                store.save("店舗", rows + [pick("店舗", a["store"])])
        if a.get("branch"):
            rows = store.load("支店")
            if not any(r["ID"] == a["branch"]["ID"] for r in rows):
                store.save("支店", rows + [pick("支店", a["branch"])])
    elif t == "add_price":
        store.add_rows("価格記録", [pick("価格記録", a["row"])])
    elif t == "save_receipt_memo":
        rows = [pick("レシートの記憶", r) for r in a.get("rows") or [] if isinstance(r, dict) and r.get("キー")]
        store.put_rows("レシートの記憶", "キー", rows)
        old = store.load("レシートの記憶")
        if len(old) > 1600:                                   # 古い 記憶は 1500 まで
            store.drop_rows("レシートの記憶", "キー", [r["キー"] for r in old[:len(old) - 1500]])
    elif t == "save_cats":
        rows = [{"種類": str(r["種類"]), "名前": str(r["名前"])[:40], "アイコン": str(r.get("アイコン") or "📦")[:40]}
                for r in a["rows"] if isinstance(r, dict) and r.get("名前")]
        base = a.get("base")
        ren = {(str(x.get("種類")), str(x.get("from"))): str(x.get("to")) for x in a.get("renames") or [] if isinstance(x, dict)}
        if base is not None:                                 # 名前を かえた 行は、画面が 見て いた 表でも 新しい 名前に（同じ 行と わかる ように）
            base = [{**r, "名前": ren.get((str(r.get("種類")), str(r.get("名前"))), r.get("名前"))} for r in base if isinstance(r, dict)]
        if base is None:
            merged = rows
        else:                                                # いまの 表も 新しい 名前に してから まぜる
            cur = [{**r, "名前": ren.get((r["種類"], r["名前"]), r["名前"])} for r in categories()]   # 表が 空の ときの 初めの カテゴリも
            merged = store.merge3(cur, base, rows, KEYS["カテゴリ"])
        if not any(r["種類"] == "支出" for r in merged) or not any(r["種類"] == "収入" for r in merged):
            raise BadInput("支出と 収入の カテゴリが 1つずつは いります")
        store.save("カテゴリ", merged)
        _rename_cats(a.get("renames"))
    elif t == "save_table":
        raise BadInput(f"この 表は ここでは 保存 できません（{a.get('table')}）")
    else:                                                    # 知らない 操作を「保存 できた」に しない
        raise BadInput(f"知らない 操作です（{t}）。アプリを 読みなおしてね")


def last_units():
    out = {}
    for r in sorted(store.load("価格記録"), key=lambda r: r.get("日付", "")):
        if r.get("品名"):
            out[r["品名"]] = [r.get("単位", ""), r.get("量", ""), r.get("入数", "")]
    return out


def known_names():
    seen, out = set(), []
    for t, c in (("レシートの記憶", "品名"), ("価格記録", "品名"), ("買い物の記憶", "品名"), ("買い物", "品名")):
        for r in reversed(store.load(t)):
            n = str(r.get(c) or "").strip()
            if n and n not in seen:
                seen.add(n)
                out.append(n)
    return out[:300]


def read_ocr(req):
    cats = [c["名前"] for c in categories() if c["種類"] == EXPENSE]
    try:
        names = known_names()
    except Exception:
        names = []
    try:
        shops = [n for r in store.load("店舗") for n in [r.get("店名", "")] + re.split(r"[、,，・/\s]+", r.get("別名", "")) if n]
    except Exception:
        shops = []
    images = req.get("images") or []
    if len(images) > 10:                                   # だまって 切らない
        return {"id": req.get("id"), "error": f"写真が 多すぎます（{len(images)}枚）。10枚までに して もう一度 送ってね"}
    return {"id": req.get("id"), **ocr.read_receipts(images, cats, names, shops)}


def data():
    return {
        "records": store.load("記録"), "budgets": store.load("予算"), "cats": categories(),
        "tsumi": store.load("積立"), "tlog": store.load("積立記録"), "inames": store.load("アイコン名"),
        "shopping": False,      # 買い物リストは 別の アプリ（ボタンを 出さない）
        "sheets": store.using_sheets(), "password": True,
        "stores": [{"ID": r["ID"], "店名": r["店名"], "別名": r.get("別名", ""), "並び": r.get("並び", ""), "緯度": r.get("緯度", ""), "経度": r.get("経度", "")}
                   for r in store.load("店舗") if r.get("店名")],
        "branches": store.load("支店"),
        "rmemo": store.load("レシートの記憶"), "units": last_units(), "ocr": ocr.available(),
        "reviews": store.load("ふりかえり"),
    }


ADDS = ("add_record", "add_records", "pay_sub", "update_records")


def _spent(month):
    """その 月の カテゴリごとの 支出"""
    return calc.by_category(calc.in_month(store.load("記録"), month), EXPENSE)


def _args(key):
    s = AUTH.state(key)
    return {"data": data(), "done": list(s["done"])[-200:], "token": "", "ocr": s["ocr"], "ai": s["ai"]}


@router.get("/api/kakeibo/state")
def get_state(request: Request):
    return AUTH.args(request, _args(AUTH.need(request)))


@router.post("/api/kakeibo/state")
def post_state(val: dict, request: Request):
    key = AUTH.need(request)
    s = AUTH.state(key)
    done = s["done"]
    error = ""
    req = val.get("ai")
    if isinstance(req, dict) and req.get("id") and req["id"] not in done:          # 月の ふりかえり（AI）
        done.append(req["id"])
        s["ai"] = kb_ai.handle(req)
    req = val.get("ocr")
    if isinstance(req, dict) and req.get("id") and req["id"] not in done:          # レシートの 写真（同じ 写真は 2回 読まない）
        done.append(req["id"])
        s["ocr"] = read_ocr(req)
    saved = 0
    queue = [a for a in val.get("queue") or [] if isinstance(a, dict) and a.get("id") not in done]
    for a in queue:                              # サーバーが 起動しなおす 前に もう 当てた 操作（返事が とどかなかった 分）
        if opslog.seen("家計簿", a["id"]):
            done.append(a["id"])
    queue = [a for a in queue if a["id"] not in done]
    adding = any(a.get("type") in ADDS for a in queue)
    month = date.today().isoformat()[:7]
    before = _spent(month) if adding else None
    with _LOCK:
        for a in queue:
            try:
                apply(a)
            except (BadInput, *opslog.BAD) as e:                                   # 値や 形が へん → その 操作は 捨てて 知らせる（つぎの 操作が つまらない ように）
                print(f"[家計簿] 入れられない 操作 {a.get('type')}：{type(e).__name__}: {e}", flush=True)
                error = f"保存できない 値が ありました：{e if isinstance(e, BadInput) else '形が ちがう 操作（' + str(a.get('type')) + '）'}"
                done.append(a["id"])
                opslog.mark("家計簿", a["id"])
                continue
            except Exception as e:                                                 # 保存 できなかった ときは 知らせる（操作は 捨てない）
                print(f"[家計簿] 保存できませんでした：{type(e).__name__}: {e}", flush=True)
                error = f"保存できませんでした（{type(e).__name__}）"
                break
            done.append(a["id"])
            opslog.mark("家計簿", a["id"])
            saved += 1
    if saved:                                    # ほかの 端末（家族の スマホ）に すぐ 知らせる
        realtime.publish("kb", by=request.headers.get("x-kz-client", ""))
    if saved and before is not None:             # 予算を こえたら スマホに 通知（その 月・その カテゴリで 1回）
        try:
            push.budget_crossed(before, _spent(month), store.load("予算"), month)
        except Exception as e:
            print(f"[家計簿] 予算の 通知：{type(e).__name__}: {e}", flush=True)
    if val.get("logout"):
        return AUTH.logout(key)
    out = _args(key)
    if error:
        out["error"] = error
    return AUTH.args(request, out)


# ---------------------------------------------------------------------------
# ページ
# ---------------------------------------------------------------------------
@router.get("/kakeibo")
@router.get("/kakeibo/")
def page(request: Request):
    return AUTH.page(request, UI_DIR)


@router.get("/kakeibo/ui/{name}")
def ui_file(name: str):
    path = (UI_DIR / name).resolve()
    if not path.is_relative_to(UI_DIR.resolve()) or path.suffix not in (".js", ".css") or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "no-cache"})
