"""家計簿（/kakeibo）。教材とは 別の アプリで、ログインも 別（家計簿の パスワード）。

画面は kakeibo/ui/index.html（もとは Streamlit の 部品）。bridge.js が Streamlit の かわりに なり、
ここ（/api/kakeibo/state）と やりとり する：
  ・GET  … 画面に わたす もの {data, done, ocr, ai}
  ・POST … 画面からの 値 {queue, ocr, ai, logout}。queue の 操作は ID で 見分けて 1回だけ 保存する
保存は kakeibo/kb_store.py（MySQL の「家計簿_〇〇」の 表）、計算は kb_calc.py、AI は kb_ocr.py・kb_ai.py。
"""
import os
import re
import sys
import threading
from collections import deque
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel

from . import config, db, security
from .pages import _head

KB_DIR = config.ROOT / "kakeibo"
UI_DIR = KB_DIR / "ui"
if str(KB_DIR) not in sys.path:
    sys.path.insert(0, str(KB_DIR))
import kb_ai  # noqa: E402
import kb_calc as calc  # noqa: E402
import kb_ocr as ocr  # noqa: E402
import kb_store as store  # noqa: E402
from kb_calc import EXPENSE, INCOME  # noqa: E402

APP = "kakeibo"
COOKIE = "kz_kakeibo"
DAYS = int(os.environ.get("KZ_KAKEIBO_DAYS", 30))     # ログインを 保つ 日数
router = APIRouter()
throttle = security.Throttle()

DEFAULT_CATS = {
    EXPENSE: [("🍽️", "食費"), ("🧴", "日用品"), ("👕", "衣服"), ("💄", "美容"), ("🥂", "交際費"), ("💊", "医療費"),
              ("📝", "教育費"), ("💡", "光熱費"), ("🚃", "交通費"), ("📱", "通信費"), ("🏠", "住居費"), ("🔁", "サブスク"), ("📦", "その他")],
    INCOME: [("💴", "給与"), ("🎁", "賞与"), ("💼", "副収入"), ("📦", "その他")],
}


# ---------------------------------------------------------------------------
# ログイン（家計簿の パスワード）
# ---------------------------------------------------------------------------
def _stored_hash():
    r = db.select("アプリのパスワード", f"{db.q('アプリ')} = {db.ph()}", [APP])
    return r[0]["パスワード"] if r else ""


def check_password(text):
    """manage で 決めた パスワード。まだ 決めて いなければ、前の Streamlit 版と 同じ secrets の KAKEIBO_PASSWORD"""
    h = _stored_hash()
    if h:
        return security.check_secret(h, text)
    old = config.secret("KAKEIBO_PASSWORD")
    if not old:
        return False
    import hmac
    return hmac.compare_digest(security.norm(text).encode(), security.norm(old).encode())


def set_password(text):
    h = security.hash_secret(text)
    db.run(f"DELETE FROM {db.q('アプリのパスワード')} WHERE {db.q('アプリ')} = {db.ph()}", [APP])
    db.insert("アプリのパスワード", {"アプリ": APP, "パスワード": h, "更新日時": db.now()})


def _session(request: Request):
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    key = security.token_key(token)
    r = db.select("アプリの端末", f"{db.q('鍵')} = {db.ph()} AND {db.q('アプリ')} = {db.ph()}", [key, APP])
    if not r or int(r[0]["取り消し"]) or int(r[0]["期限"]) < db.now():
        return None
    if db.now() - int(r[0]["最後に使った日時"]) > 60:
        db.run(f"UPDATE {db.q('アプリの端末')} SET {db.q('最後に使った日時')} = {db.ph()} WHERE {db.q('鍵')} = {db.ph()}", [db.now(), key])
    return key


def _need(request):
    key = _session(request)
    if not key:
        raise HTTPException(401, "login")
    return key


class LoginIn(BaseModel):
    password: str


@router.post("/api/kakeibo/login")
def login(body: LoginIn, request: Request):
    wait = throttle.wait(APP)
    if wait:
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってから やりなおしてください")
    ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if not check_password(body.password):
        throttle.fail(APP)
        db.log("家計簿ログイン", "失敗", ip=ip)
        raise HTTPException(401, "パスワードが ちがいます")
    throttle.ok(APP)
    token, key = security.new_device_token()
    now = db.now()
    db.insert("アプリの端末", {"鍵": key, "アプリ": APP, "端末名": security.norm(request.headers.get("user-agent", ""))[:200],
                           "最後に使った日時": now, "期限": now + DAYS * 86400, "作成日時": now})
    db.log("家計簿ログイン", "成功", ip=ip)
    resp = JSONResponse({"ok": True})
    resp.set_cookie(COOKIE, token, max_age=DAYS * 86400, httponly=True, secure=config.COOKIE_SECURE, samesite="lax", path="/")
    return resp


def _logout(key):
    db.run(f"UPDATE {db.q('アプリの端末')} SET {db.q('取り消し')} = 1 WHERE {db.q('鍵')} = {db.ph()}", [key])
    _SESS.pop(key, None)


# ---------------------------------------------------------------------------
# 画面に わたす もの・画面からの 操作（もとの kakeibo/app.py と 同じ 中身）
# ---------------------------------------------------------------------------
_SESS = {}                 # 端末ごと：{"done": 保存し終えた 操作の ID, "ocr": 読み取り結果, "ai": AI の 返事}
_LOCK = threading.Lock()   # 保存は 1つずつ（同時に 押しても 表が こわれない ように）


def _sess(key):
    return _SESS.setdefault(key, {"done": deque(maxlen=400), "ocr": None, "ai": None})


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


def _args(key):
    s = _sess(key)
    return {"data": data(), "done": list(s["done"])[-200:], "token": "", "ocr": s["ocr"], "ai": s["ai"]}


@router.get("/api/kakeibo/state")
def get_state(request: Request):
    return _args(_need(request))


@router.post("/api/kakeibo/state")
def post_state(val: dict, request: Request):
    key = _need(request)
    s = _sess(key)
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
    if val.get("logout"):
        _logout(key)
        resp = JSONResponse({"logged_out": True})
        resp.delete_cookie(COOKIE, path="/")
        return resp
    out = _args(key)
    if error:
        out["error"] = error
    return out


# ---------------------------------------------------------------------------
# ページ
# ---------------------------------------------------------------------------
_LOGIN_HTML = """<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
__HEAD__
<style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#dcf3ec;color:#4a3a36;
font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif}
main{max-width:360px;margin:0 auto;padding:14vh 20px 40px;text-align:center}
img{width:96px;height:96px;border-radius:22px;box-shadow:0 8px 18px rgba(139,90,82,.18)}
h1{font-size:22px;margin:14px 0 22px;color:#8b5a52}
form{background:#fff;border-radius:18px;padding:18px;box-shadow:0 4px 14px rgba(60,100,90,.1);text-align:left}
label{font-weight:700;font-size:14px}input{width:100%;font:inherit;font-size:17px;padding:12px;margin:6px 0 14px;border:1px solid #cfe3dc;border-radius:12px}
button{width:100%;font:inherit;font-weight:800;font-size:16px;padding:13px;border:0;border-radius:12px;background:#3db48d;color:#fff}
button:disabled{opacity:.6}.err{color:#c0392b;font-weight:700;font-size:14px;min-height:1.2em;margin:0 0 8px}
</style></head><body><main>
<img src="/icons/kakeibo-180.png" alt=""><h1>家計簿</h1>
<form id="f"><p class="err" id="err" role="alert"></p>
<label for="pw">パスワード</label><input id="pw" type="password" autocomplete="current-password" required autofocus>
<button id="go">ひらく</button></form></main>
<script>
document.getElementById("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const go = document.getElementById("go"), err = document.getElementById("err");
  go.disabled = true; err.textContent = "";
  try {
    const r = await fetch("/api/kakeibo/login", { method: "POST", credentials: "same-origin",
      headers: { "x-kyouzai": "1", "content-type": "application/json" },
      body: JSON.stringify({ password: document.getElementById("pw").value }) });
    if (r.ok) { location.replace("/kakeibo"); return; }
    const d = await r.json().catch(() => ({}));
    err.textContent = typeof d.detail === "string" ? d.detail : "ひらけませんでした";
  } catch (x) { err.textContent = "つながりませんでした"; }
  go.disabled = false;
});
</script></body></html>"""


@router.get("/kakeibo")
@router.get("/kakeibo/")
def page(request: Request):
    head = _head("kakeibo", "家計簿")
    if not _session(request):
        return HTMLResponse(_LOGIN_HTML.replace("__HEAD__", head), headers={"Cache-Control": "no-store"})
    html = (UI_DIR / "index.html").read_text(encoding="utf-8")
    html = re.sub(r"<title>.*?</title>", "", html, count=1)
    inject = f'<base href="/kakeibo/ui/">\n{head}\n<script src="bridge.js"></script>'
    html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + inject, 1)
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


@router.get("/kakeibo/ui/{name}")
def ui_file(name: str):
    path = (UI_DIR / name).resolve()
    if not path.is_relative_to(UI_DIR.resolve()) or path.suffix not in (".js", ".css") or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "no-cache"})
