"""買い物リスト（/kaimono）。教材・家計簿とは 別の アプリ。ログインは 家計簿と 共通（api/appauth.py）。

画面は shopping/ui/（Vue。もとは Streamlit の 部品）。/static/bridge.js が Streamlit の かわりに なり、
ここ（/api/kaimono/state）と やりとり する（家計簿と 同じ しくみ）。
保存は 家計簿と 同じ kakeibo/kb_store.py（MySQL の「家計簿_買い物」「家計簿_店舗」などの 表。表の 名前は 今までと 同じ）。
"""
import sys
import threading

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from . import config, realtime
from .appauth import AppAuth

KB_DIR = config.ROOT / "kakeibo"
UI_DIR = config.ROOT / "shopping" / "ui"
if str(KB_DIR) not in sys.path:
    sys.path.insert(0, str(KB_DIR))
import kb_ai  # noqa: E402
import kb_store as store  # noqa: E402

AUTH = AppAuth("kaimono", "#f2834a")
router = APIRouter()
_LOCK = threading.Lock()

# はじめから 入れておく ジャンル（名前・アイコン）
DEFAULT_GENRES = [("肉", "meat"), ("野菜", "carrot"), ("魚", "fish"), ("果物", "apple"), ("卵・乳製品", "egg"), ("豆腐・納豆", "tofu"), ("米・麺", "rice"),
                  ("パン", "bread"), ("ラーメン", "bowl"), ("調味料", "bottle"), ("冷凍", "snow"), ("お菓子", "candy"), ("ジュース", "juice"),
                  ("お酒", "beer"), ("日用品", "daily"), ("その他", "box")]
TABLES = ("買い物", "店舗", "支店", "価格記録", "買い物ジャンル", "買い物の記憶", "購入記録", "ふりかえり")


class LoginIn(BaseModel):
    password: str


@router.post("/api/kaimono/login")
def login(body: LoginIn, request: Request):
    return AUTH.login(body.password, request)


def genres():
    rows = store.load("買い物ジャンル")
    return rows or [{"名前": n, "アイコン": "i:" + i, "並び": str(k)} for k, (n, i) in enumerate(DEFAULT_GENRES)]


def data():
    return {"items": store.load("買い物"), "stores": store.load("店舗"), "branches": store.load("支店"), "prices": store.load("価格記録"),
            "genres": genres(), "memory": store.load("買い物の記憶"), "history": store.load("購入記録"),
            "sheets": store.using_sheets(), "password": True, "reviews": store.load("ふりかえり")}


def _args(key):
    s = AUTH.state(key)
    return {"data": data(), "done": list(s["done"])[-200:], "token": "", "ai": s["ai"]}


@router.get("/api/kaimono/state")
def get_state(request: Request):
    return AUTH.args(request, _args(AUTH.need(request)))


@router.post("/api/kaimono/state")
def post_state(val: dict, request: Request):
    key = AUTH.need(request)
    s = AUTH.state(key)
    done = s["done"]
    error = ""
    req = val.get("ai")
    if isinstance(req, dict) and req.get("id") and req["id"] not in done:       # AI（ふりかえり・品名を そろえる・献立から 材料）
        done.append(req["id"])
        s["ai"] = kb_ai.handle(req, [g["名前"] for g in genres()])
    saved = 0
    with _LOCK:
        for a in val.get("queue") or []:
            if not isinstance(a, dict) or a.get("id") in done:
                continue
            try:
                if a.get("type") == "save_table" and a.get("table") in TABLES:     # 表ごと 書きかえる
                    store.save(a["table"], [{c: r.get(c, "") for c in store.TABLES[a["table"]]} for r in a.get("rows") or []])
            except Exception as e:
                print(f"[買い物] 保存できませんでした：{type(e).__name__}: {e}", flush=True)
                error = f"保存できませんでした（{type(e).__name__}）"
                break
            done.append(a["id"])
            saved += 1
    if saved:                                    # ほかの 端末（家族の スマホ）に すぐ 知らせる
        realtime.publish("kb", by=request.headers.get("x-kz-client", ""))
    if val.get("logout"):
        return AUTH.logout(key)
    out = _args(key)
    if error:
        out["error"] = error
    return AUTH.args(request, out)


@router.get("/kaimono")
@router.get("/kaimono/")
def page(request: Request):
    return AUTH.page(request, UI_DIR)


@router.get("/kaimono/ui/{name:path}")
def ui_file(name: str):
    base = UI_DIR.resolve()
    path = (UI_DIR / name).resolve()
    if not path.is_relative_to(base) or path.suffix not in (".js", ".css", ".png", ".svg") or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "no-cache"})
