"""ITパスポート・基本情報の 問題データ（web/itpass/data.js・web/fe/data.js）を data/*_src/*.json から 作る。

  python3 scripts/build_exam_data.py          → 2つとも 書きなおす
  python3 scripts/build_exam_data.py --check  → 書かずに 中身の 点検だけ

点検すること：id の 重なり、選択肢の 数、answer の 範囲、why の 数、分野コード、タグと まぎらわしい 半角の <
並べ方：解説と 問題は 分野の 順（問題は 同じ分野なら id 順）、用語は 同じ 用語を 1つに して 分野の 順"""
import glob
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APPS = {
    "itpass": dict(src="itpass_src", var="ITP", title="ITパスポート学習データ（オリジナル問題）", n_choices=(4, 4),
                   cats="S01 S02 S03 S04 S05 S06 S07 S08 S09 M08 M09 M10 M11 M12 T13 T14 T15 T16 T17 T18 T19 T20 T21 T22 T23 T24"),
    "fe": dict(src="fe_src", var="ITP", title="基本情報技術者 学習データ（オリジナル問題）", n_choices=(2, 12),
               cats="T01 T02 T03 T04 T05 T06 T07 T08 T09 T10 T11 T12 M12 M13 M14 M15 M16 S17 S18 S19 S20 S21 S22 S23 S24 B1 B2"),
}
TAG = re.compile(r"</?(b|br|ul|ol|li|table|tr|th|td|code|pre|i|sub|sup|small)\b[^>]*>")


def check_q(q, app, cfg, order):
    errs = []
    lo, hi = cfg["n_choices"]
    if app == "fe" and not q["cat"].startswith("B"):
        lo = hi = 4
    if q["cat"] not in order:
        errs.append("分野コードが ない")
    ch = q.get("choices") or []
    if not lo <= len(ch) <= hi:
        errs.append(f"選択肢が {len(ch)}個")
    if not isinstance(q.get("answer"), int) or not 0 <= q["answer"] < len(ch):
        errs.append("answer が 範囲外")
    if len(q.get("why") or []) != len(ch):
        errs.append("why の 数が 選択肢と ちがう")
    if len(set(map(str, ch))) != len(ch):
        errs.append("同じ 選択肢が ある")
    for k in ("q", "exp"):
        rest = TAG.sub("", str(q.get(k) or ""))
        if re.search(r"<[^\s=]", rest):          # タグと まちがえられる「<」（< の すぐ後が 文字）
            errs.append(f"{k} に タグと まぎらわしい 半角の < が ある（全角の ＜ に する）")
    return errs


def build(app, write=True):
    cfg = APPS[app]
    order = {c: i for i, c in enumerate(cfg["cats"].split())}
    lessons, questions, terms = [], [], []
    for f in sorted(glob.glob(str(ROOT / "data" / cfg["src"] / "*.json"))):
        j = json.load(open(f, encoding="utf-8"))
        lessons += j.get("lessons", [])
        questions += j.get("questions", [])
        terms += j.get("terms", [])
    bad, seen = [], set()
    for q in questions:
        if q["id"] in seen:
            bad.append(f"{q['id']}：id が 重なっている")
        seen.add(q["id"])
        bad += [f"{q['id']}：{e}" for e in check_q(q, app, cfg, order)]
    by_cat = {}
    for l in lessons:                      # 同じ 分野の 解説が 2つ あれば、あとのほうの 節を 足す
        if l["cat"] in by_cat:
            by_cat[l["cat"]]["sections"] += l.get("sections", [])
            by_cat[l["cat"]]["tips"] = list(dict.fromkeys(by_cat[l["cat"]].get("tips", []) + l.get("tips", [])))
        else:
            by_cat[l["cat"]] = dict(l)
    lessons = sorted(by_cat.values(), key=lambda l: order.get(l["cat"], 99))
    questions.sort(key=lambda q: (order.get(q["cat"], 99), q["id"]))
    tseen, tout = set(), []
    for t in terms:
        if t["term"] not in tseen:
            tseen.add(t["term"])
            tout.append(t)
    tout.sort(key=lambda t: order.get(t.get("cat"), 99))
    print(f"{app}：解説 {len(lessons)}・問題 {len(questions)}・用語 {len(tout)}" + (f"　★ 直すところ {len(bad)}" if bad else "　点検 OK"))
    for b in bad[:40]:
        print("  ", b)
    if write and not bad:
        data = {"lessons": lessons, "questions": questions, "terms": tout}
        (ROOT / "web" / app / "data.js").write_text(
            f"/* {cfg['title']}。scripts/build_exam_data.py で data/{cfg['src']}/*.json から 作る。手で直さない */\n"
            f"window.{cfg['var']} = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    return not bad


if __name__ == "__main__":
    ok = all([build(a, write="--check" not in sys.argv) for a in APPS])
    sys.exit(0 if ok else 1)
