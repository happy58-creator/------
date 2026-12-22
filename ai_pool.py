"""AIで 作った 教材の 貯金（「問題プール」の 表。英語の 問題と 同じ 表を 使う）。
AI の 回数の 上限や 混雑で 作れない ときも、前に 作った 教材で 始められる ように する。
  save(キー, 中身)   … 作れた ときに 1つ のこす（同じ キーは 新しい ほうから POOL_MAX まで 使う）
  pick(キー, prefer) … 作れない ときに 1つ えらぶ（prefer に 合う ものを 先に）"""
import json
import random
import time

import datastore
import sqlstore

TAB, COLS = "問題プール", ["キー", "日時", "問題"]
POOL_MAX = 60


def save(key, obj):
    try:
        datastore.append(TAB, COLS, [{"キー": key, "日時": time.strftime("%Y-%m-%d %H:%M:%S"), "問題": json.dumps(obj, ensure_ascii=False)}])
    except Exception as e:
        print(f"[ai_pool] のこせなかった：{type(e).__name__}: {e}", flush=True)


def _rows(key):
    if sqlstore.enabled():
        return sqlstore.find(TAB, COLS, "キー", [key])
    return [r for r in datastore.read(TAB, COLS) if r.get("キー") == key]


def pick(key, prefer=None, ok=None):
    """prefer(中身) が True の ものを 先に。ok(中身) で 形を 確かめる。なければ None"""
    items = []
    for r in _rows(key)[-POOL_MAX:]:
        try:
            obj = json.loads(r.get("問題") or "")
        except ValueError:
            continue
        if ok is None or ok(obj):
            items.append(obj)
    if not items:
        return None
    good = [o for o in items if prefer and prefer(o)]
    return random.choice(good or items)
