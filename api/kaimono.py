"""買い物リスト（/kaimono）。教材・家計簿とは 別の アプリ。ログインは 家計簿と 共通（api/appauth.py）。

画面は shopping/ui/（Vue。もとは Streamlit の 部品）。/static/bridge.js が Streamlit の かわりに なり、
ここ（/api/kaimono/state）と やりとり する（家計簿と 同じ しくみ）。
保存は 家計簿と 同じ kakeibo/kb_store.py（MySQL の「家計簿_買い物」「家計簿_店舗」などの 表。表の 名前は 今までと 同じ）。
"""
import sys
import re
import threading

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from . import config, push, realtime
import opslog  # noqa: E402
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


def key_col(table):
    """行を 見分ける 列：ID（ない 表は 1列目。買い物ジャンル＝名前・買い物の記憶＝キー・ふりかえり＝月）"""
    cols = store.TABLES[table]
    return "ID" if "ID" in cols else cols[0]


NUM_COLS = {"緯度", "経度", "並び", "値段", "量", "入数", "単価", "基準量", "税"}     # 数（空も よい）
_NUM = re.compile(r"^-?\d+(\.\d+)?$")


def clean_row(table, r, only_given=False):
    """画面から 来た 行を 表の 形に（知らない 列は すてる・長すぎる 文字は 切る・数の 列は 数か 空）。家計簿と 同じ 考え方"""
    if not isinstance(r, dict):
        raise ValueError("行の 形が ちがいます")
    out = {}
    for c in store.TABLES[table]:
        if only_given and c not in r:
            continue
        v = r.get(c, "")
        v = "" if v is None or isinstance(v, (dict, list)) else str(v)[:(2000 if c in ("メモ", "コメント") else 300)]
        if c in NUM_COLS and v.strip() and not _NUM.match(v.replace(",", "").strip()):
            raise ValueError(f"{c}が 数では ありません（{v[:20]}）")
        out[c] = v
    return out


def patch(table, rows, a):
    """いまの 表に、画面で 変えた 分だけを 当てる（家族が 同時に 変えても、オフラインで 変えても、ほかの 行・列は そのまま）。
    a = {add: [行], up: {キー: {列: 値}}, del: [キー]}。もう 消された 行への up は 何も しない。同じ キーの add は 上書き（2回 届いても 1行）"""
    cols, k = store.TABLES[table], key_col(table)
    clean = lambda r: clean_row(table, r, only_given=True)
    gone = {str(x) for x in a.get("del") or []}
    up = {str(key): clean(ch) for key, ch in (a.get("up") or {}).items() if isinstance(ch, dict)}
    out = [{**r, **up.get(str(r.get(k, "")), {})} for r in rows if str(r.get(k, "")) not in gone]
    where = {str(r.get(k, "")): i for i, r in enumerate(out)}
    for r in a.get("add") or []:
        if not isinstance(r, dict) or not str(r.get(k) or ""):
            continue
        row = {c: "" for c in cols} | clean(r)
        if row[k] in where:
            out[where[row[k]]] = {**out[where[row[k]]], **clean(r)}
        else:
            where[row[k]] = len(out)
            out.append(row)
    return out


def _write_patch(table, before, after):
    """変わった 行だけ 書く（表を まるごと 書きかえない：速く、同時に 書いた ほかの 行を こわさない）"""
    k = key_col(table)
    keys = [str(r.get(k, "")) for r in before]
    if "" in keys or len(set(keys)) != len(keys):          # キーの ない 行・同じ キーが ある 表は 今まで どおり 表ごと
        store.save(table, after)
        return
    old = {str(r.get(k)): r for r in before}
    new = {str(r.get(k)): r for r in after}
    store.drop_rows(table, k, [x for x in old if x not in new])
    store.put_rows(table, k, [r for x, r in new.items() if old.get(x) != r])


def _log_change(a, rows):
    """何を かえたかを サーバーの ログに 残す（品が 消えた などの とき、あとで 何が あったか わかる ように）"""
    try:
        k = key_col(a["table"])
        name = {str(r.get(k, "")): str(r.get("品名") or r.get("店名") or r.get("名前") or r.get(k, "")) for r in rows}
        parts = []
        if a.get("add"):
            parts.append("足す " + "・".join(str(r.get("品名") or r.get("店名") or r.get(k, "")) for r in a["add"] if isinstance(r, dict)))
        if a.get("up"):
            parts.append("かえる " + "・".join(f"{name.get(str(x), x)}{dict(v)}" for x, v in a["up"].items()))
        if a.get("del"):
            parts.append("消す " + "・".join(name.get(str(x), str(x)) for x in a["del"]))
        print(f"[買い物] {a['table']}：" + "／".join(parts)[:500], flush=True)
    except Exception:
        pass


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
    saved, added = 0, []
    with _LOCK:
        for a in val.get("queue") or []:
            if not isinstance(a, dict) or a.get("id") in done:
                continue
            if opslog.seen("買い物", a.get("id")):          # 起動しなおす 前に もう 当てた 操作
                done.append(a["id"])
                continue
            try:
                if a.get("type") == "patch" and a.get("table") in TABLES:         # 1行ずつの 変化（ふつうは こちら）
                    rows = store.load(a["table"])
                    _log_change(a, rows)
                    if a["table"] == "買い物":                                      # 新しく 足された 品（ほかの スマホに 通知）
                        have = {str(r.get("ID")) for r in rows}
                        added += [str(r.get("品名") or "") for r in a.get("add") or [] if isinstance(r, dict) and str(r.get("ID")) not in have]
                    _write_patch(a["table"], rows, patch(a["table"], rows, a))
                elif a.get("type") == "save_table" and a.get("table") in TABLES:   # 表ごと 書きかえる（キーの ない 行が ある とき）
                    print(f"[買い物] {a['table']}：表ごと 書きかえ {len(store.load(a['table']))} 行 → {len(a.get('rows') or [])} 行", flush=True)
                    store.save(a["table"], [clean_row(a["table"], r) for r in a.get("rows") or [] if isinstance(r, dict)])
                else:                                                               # 知らない 操作を「保存 できた」に しない
                    raise ValueError(f"知らない 操作です（{a.get('type')} / {a.get('table')}）")
            except opslog.BAD as e:                                                 # 形が へん → 捨てて 知らせる（後ろを 止めない）
                print(f"[買い物] 入れられない 操作：{type(e).__name__}: {e}", flush=True)
                error = f"保存できない 操作が ありました：{e}"
                done.append(a["id"])
                opslog.mark("買い物", a["id"])
                continue
            except Exception as e:
                print(f"[買い物] 保存できませんでした：{type(e).__name__}: {e}", flush=True)
                error = f"保存できませんでした（{type(e).__name__}）"
                break
            done.append(a["id"])
            opslog.mark("買い物", a["id"])
            saved += 1
    if saved:                                    # ほかの 端末（家族の スマホ）に すぐ 知らせる
        realtime.publish("kb", by=request.headers.get("x-kz-client", ""))
    if added:                                    # 足した 品を スマホに 通知（足した スマホ 以外。少し まとめて）
        push.kaimono_added(added, key)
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
