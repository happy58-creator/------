"""ストーリーモードの 画面を「ボタン・文字・列」の 木で 作る 小さな 部品。

ストーリーモードの 中身（kz_apps/story_page.py）を 上から 1回 実行すると、ui.button・ui.markdown などで 呼んだ じゅんに
木が できる。その 木を ブラウザが HTML に する（/static/ui_render.js）。ボタンが 押されたら、その ボタンの key を 持って
もう一度 実行する（その 1回だけ ui.button(…) が True に なる）。
状態は kzctx.state()（端末と 人ごとの 入れもの）に 置く。
"""
import contextvars
import runpy
import types
from pathlib import Path

import kzctx

ROOT = Path(__file__).resolve().parent
_run = contextvars.ContextVar("kz_ui_run", default=None)
state = kzctx.SS


class Rerun(Exception):
    pass


class Stop(Exception):
    pass


_MD = None


def _md(text):
    global _MD
    if _MD is None:
        try:
            import markdown
            _MD = markdown.Markdown(extensions=["extra", "nl2br", "sane_lists"])
        except ImportError:
            import html as _h
            _MD = types.SimpleNamespace(convert=lambda t: "<p>" + _h.escape(t).replace("\n", "<br>") + "</p>", reset=lambda: None)
    _MD.reset()
    return _MD.convert(str(text))


def _img_src(src):
    """ui.image に 来た もの（ファイルの 場所・data: の URI・URL）→ ブラウザで 読める 場所"""
    s = str(src)
    if s.startswith(("data:", "http://", "https://", "/")) and not Path(s).is_file():
        return s
    try:
        p = Path(s).resolve()
        rel = p.relative_to((ROOT / "assets").resolve())
        return "/kz-assets/" + rel.as_posix()
    except (ValueError, OSError):
        return ""


class DG:
    """ページの 中の 1つの 場所（ページ全体・列・箱など）。ここに 部品を 足して いく"""

    def __init__(self, node):
        self._node = node

    # ---- with で 使う ----
    def __enter__(self):
        r = _run.get()
        if r is not None:
            r.stack.append(self)
        return self

    def __exit__(self, *a):
        r = _run.get()
        if r is not None and r.stack and r.stack[-1] is self:
            r.stack.pop()
        return False

    def _add(self, node):
        self._node.setdefault("children", []).append(node)
        return node

    def _el(self, _t, **kw):
        return self._add({"t": _t, **kw})

    # ---- 文字 ----
    def markdown(self, body="", unsafe_allow_html=False, help=None, **k):
        self._el("markdown", html=_md(body))

    def write(self, *args, **k):
        for a in args:
            self.markdown(a if isinstance(a, str) else repr(a))

    def caption(self, body="", unsafe_allow_html=False, **k):
        self._el("caption", html=_md(body))

    def title(self, body="", **k):
        self._el("markdown", html="<h1>" + _md(body)[3:-4] + "</h1>")

    def header(self, body="", **k):
        self._el("markdown", html="<h2>" + _md(body)[3:-4] + "</h2>")

    def subheader(self, body="", **k):
        self._el("markdown", html="<h3>" + _md(body)[3:-4] + "</h3>")

    def text(self, body="", **k):
        import html as _h
        self._el("markdown", html="<pre>" + _h.escape(str(body)) + "</pre>")

    def html(self, body="", **k):
        self._el("html", html=str(body))

    def divider(self, **k):
        self._el("markdown", html="<hr>")

    def code(self, body="", **k):
        self.text(body)

    def metric(self, label, value, delta=None, help=None, **k):
        self._el("metric", label=str(label), value=str(value), delta=None if delta is None else str(delta))

    def image(self, image, caption=None, width=None, use_container_width=False, **k):
        if isinstance(image, (list, tuple)):
            for i in image:
                self.image(i, width=width)
            return
        self._el("image", src=_img_src(image), caption=caption, width=width if isinstance(width, (int, str)) else None)

    def progress(self, value=0, text=None, **k):
        v = float(value)
        self._el("progress", value=v / 100 if v > 1 else v, text=None if text is None else _md(text))
        return self

    def balloons(self, **k):
        self._el("balloons")

    def _alert(self, kind, body, icon=None, **k):
        kzctx.toast(body, kind)
        self._el("alert", kind=kind, html=_md(body), icon=str(icon) if icon else "")

    def success(self, body="", **k):
        self._alert("success", body, **k)

    def info(self, body="", **k):
        self._alert("info", body, **k)

    def warning(self, body="", **k):
        self._alert("warning", body, **k)

    def error(self, body="", **k):
        self._alert("error", body, **k)

    # ---- ボタン ----
    def button(self, label="", key=None, help=None, on_click=None, args=None, kwargs=None, type="secondary",
               disabled=False, use_container_width=False, width=None, icon=None, **k):
        r = _run.get()
        if key is None:
            n = r.auto.get(label, 0) if r else 0
            if r:
                r.auto[label] = n + 1
            key = f"__btn__{label}__{n}"
        stretch = bool(use_container_width) or width == "stretch"
        self._el("button", key=str(key), label=_md(label)[3:-4] if label else "", kind=type, disabled=bool(disabled),
                 stretch=stretch, help=help or "")
        hit = bool(r and r.clicked == str(key) and not disabled)
        if hit and on_click:
            on_click(*(args or ()), **(kwargs or {}))
        return hit

    def link_button(self, label, url, **k):
        self._el("link", label=str(label), url=str(url))


    # ---- 入れもの ----
    def container(self, border=None, height=None, key=None, **k):
        return DG(self._el("container", key=str(key) if key else "", border=bool(border) or height is not None,
                           height=height if isinstance(height, int) else None))

    def expander(self, label="", expanded=False, **k):
        return DG(self._el("expander", label=_md(label)[3:-4], open=bool(expanded)))

    def popover(self, label="", **k):
        return self.expander(label)

    def empty(self):
        return DG(self._el("container", key=""))

    def iframe_html(self, html, height=0, **k):
        """見えない 小さな 窓で HTML（スクリプト）を 動かす。窓の 外の 画面は window.parent.document"""
        self._el("iframe_html", html=str(html), height=height or 0)

    def columns(self, spec=2, gap="small", vertical_alignment="top", border=False, **k):
        widths = [1] * spec if isinstance(spec, int) else [float(x) for x in spec]
        row = self._el("columns", gap=str(gap), align=str(vertical_alignment), children=[])
        out = []
        for w in widths:
            col = {"t": "column", "w": w, "border": bool(border), "children": []}
            row["children"].append(col)
            out.append(DG(col))
        return out

    def tabs(self, names, **k):
        node = self._el("tabs", names=[_md(n)[3:-4] for n in names], children=[])
        out = []
        for _ in names:
            pane = {"t": "tab", "children": []}
            node["children"].append(pane)
            out.append(DG(pane))
        return out



def _cur():
    r = _run.get()
    if r is None:
        return DG({"t": "root", "children": []})          # 実行の 外（何も 残らない）
    return r.stack[-1]


def _proxy(name):
    def f(*a, **k):
        return getattr(_cur(), name)(*a, **k)
    f.__name__ = name
    return f


for _n in ("markdown", "write", "caption", "title", "header", "subheader", "text", "html", "divider", "code", "metric", "image",
           "progress", "balloons", "success", "info", "warning", "error", "button", "link_button", "container", "expander",
           "popover", "columns", "tabs", "iframe_html"):
    globals()[_n] = _proxy(_n)


def toast(body=None, icon=None, **k):
    if body:
        kzctx.toast(body)


def rerun():
    """はじめから もう一度 実行する（画面を 作りなおす）"""
    raise Rerun()


def stop():
    raise Stop()


def go_home():
    """教材の ホームへ"""
    r = _run.get()
    if r is not None:
        r.redirect = "/"
    raise Stop()


def init_state(defaults):
    """まだ ない ものだけ 初めの 値を 入れる"""
    import copy
    st = kzctx.state()
    for k, v in defaults.items():
        if k not in st:
            st[k] = copy.deepcopy(v)


# ---------------------------------------------------------------- 部品（JavaScript の 画面：戦闘・持ち物）
class Component:
    def __init__(self, name, path):
        self.name = name
        self.path = Path(path).resolve()

    def __call__(self, *a, key=None, default=None, **args):
        r = _run.get()
        if r is None:
            return default
        k = key or self.name
        try:
            rel = self.path.relative_to((ROOT / "web").resolve()).as_posix()
        except ValueError:
            rel = ""
        _cur()._el("component", name=self.name, key=k, dir=rel, args=args)
        return kzctx.state().setdefault("__component_values__", {}).get(k, default)


def component(name, path):
    return Component(name, path)


# ---------------------------------------------------------------- 1回 実行する
class Run:
    def __init__(self, clicked=None):
        self.tree = {"t": "root", "children": []}
        self.stack = [DG(self.tree)]
        self.clicked = clicked
        self.auto = {}
        self.redirect = None


def run_script(script, clicked=None, value=None, value_key=None):
    """script を 実行して {tree, redirect} を 返す（お知らせは kzctx の ctx().notices）。
    clicked：押された ボタンの key。value / value_key：部品（戦闘など）から 来た 値"""
    if value_key is not None:
        kzctx.state().setdefault("__component_values__", {})[value_key] = value
    last = None
    for i in range(4):                       # rerun() は 3回まで
        r = Run(clicked if i == 0 else None)
        token = _run.set(r)
        try:
            runpy.run_path(str(script), run_name="__main__")
            last = r
            break
        except Rerun:
            last = r
            continue
        except Stop:
            last = r
            break
        finally:
            _run.reset(token)
    return {"tree": last.tree, "redirect": last.redirect}
