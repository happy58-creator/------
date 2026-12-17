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

from . import config, push, realtime
from .appauth import AppAuth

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


def set_password(text):
    AUTH.set_password(text)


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


def pick(table, row):
    return {c: row.get(c, "") for c in store.TABLES[table]}


def apply(a):
    """画面からの 操作を 1つ 保存する"""
    t = a.get("type")
    if t == "add_record":
        rec = pick("記録", a["rec"])
        if rec.get("ID") and any(r["ID"] == rec["ID"] for r in store.load("記録")):
            return                                   # 同じ 記録を 2回 入れない
        store.append("記録", rec)
    elif t == "delete_record":
        store.save("記録", [r for r in store.load("記録") if r["ID"] != a["rid"]])
    elif t == "save_budgets":
        store.save("予算", [{"カテゴリ": r["カテゴリ"], "予算": calc.to_int(r.get("予算")), "表示": "0" if str(r.get("表示")) == "0" else ""}
                            for r in a["rows"] if calc.to_int(r.get("予算")) > 0 or str(r.get("表示")) == "0"])
    elif t == "save_table" and a.get("table") in ("積立", "積立記録", "アイコン名"):
        store.save(a["table"], [pick(a["table"], r) for r in a.get("rows") or []])
    elif t == "add_sub":
        store.append("サブスク", pick("サブスク", a["row"]))
    elif t == "update_sub":
        store.save("サブスク", [pick("サブスク", a["row"]) if s["ID"] == a["row"]["ID"] else s for s in store.load("サブスク")])
    elif t == "delete_sub":
        store.save("サブスク", [s for s in store.load("サブスク") if s["ID"] != a["sid"]])
    elif t == "pay_sub":
        subs = store.load("サブスク")
        s = next((x for x in subs if x["ID"] == a["sid"]), None)
        if s:
            rec, nxt = calc.pay_sub(s, calc.to_date(s["次の支払日"]))
            store.append("記録", {**rec, "ID": a.get("rid", "")})
            store.save("サブスク", [pick("サブスク", nxt) if x["ID"] == s["ID"] else x for x in subs])
    elif t == "add_records":
        rows = [pick("記録", r) for r in a.get("recs") or []]
        if rows:
            have = {r["ID"] for r in store.load("記録")}
            store.save("記録", store.load("記録") + [r for r in rows if not r.get("ID") or r["ID"] not in have])
    elif t == "update_records":
        up = {r["ID"]: pick("記録", r) for r in a.get("rows") or []}
        gone = set(a.get("del") or [])
        rows = [up.pop(r["ID"], r) for r in store.load("記録") if r["ID"] not in gone]
        rows += [pick("記録", r) for r in a.get("add") or []]
        store.save("記録", rows)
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
        store.append("価格記録", pick("価格記録", a["row"]))
    elif t == "save_receipt_memo":
        rows = {r["キー"]: r for r in store.load("レシートの記憶") if r.get("キー")}
        for r in a.get("rows") or []:
            if r.get("キー"):
                rows[r["キー"]] = pick("レシートの記憶", r)
        store.save("レシートの記憶", list(rows.values())[-1500:])
    elif t == "save_cats":
        store.save("カテゴリ", [{"種類": r["種類"], "名前": r["名前"], "アイコン": r.get("アイコン") or "📦"} for r in a["rows"] if r.get("名前")])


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
    return {"id": req.get("id"), **ocr.read_receipts(req.get("images") or [], cats, names, shops)}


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
    adding = any(isinstance(a, dict) and a.get("id") not in done and a.get("type") in ADDS for a in val.get("queue") or [])
    month = date.today().isoformat()[:7]
    before = _spent(month) if adding else None
    with _LOCK:
        for a in val.get("queue") or []:
            if not isinstance(a, dict) or a.get("id") in done:
                continue
            try:
                apply(a)
            except Exception as e:                                                 # 保存 できなかった ときは 知らせる（操作は 捨てない）
                print(f"[家計簿] 保存できませんでした：{type(e).__name__}: {e}", flush=True)
                error = f"保存できませんでした（{type(e).__name__}）"
                break
            done.append(a["id"])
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
