"""Streamlit なしで、今の 教材の ページ（pages/*.py）を そのまま 動かす ための 小さな 置きかえ。

教材の ページは ほとんどが「JavaScript の 画面（web/〇〇）＋ たのみごとに 答える Python」。
Python の 部分は st.session_state・st.secrets・st.cache_data などを 少し 使う だけ なので、
その 部分を ここで 用意して、ページの スクリプトを 1回ずつ 実行する（Streamlit と 同じ 動き方）：
  1. 画面から 値（たのみごと）が 来たら、その 部品の 値として 持たせて、スクリプトを 上から 実行する
  2. スクリプトが 部品（web_games.〇〇）を 呼ぶと、渡した args を 覚えておき、画面に 返す
  3. st.rerun() なら もう一度 実行、st.stop() なら そこで 終わり

この モジュールを import すると sys.modules["streamlit"] に 入る（FastAPI の プロセスの 中だけ。
本物の Streamlit は .venv-api に 入って いない）。ボタン・入力欄などの 画面部品は 何も 出さない
（それらを 使う ページ：ストーリー・じゃんけん・連打・くじ引きは、別に 画面を 作る）。
"""
import contextvars
import functools
import json
import runpy
import sys
import threading
import time
import tomllib
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

_run = contextvars.ContextVar("kz_st_run", default=None)


class Rerun(Exception):
    pass


class Stop(Exception):
    pass


class _State(dict):
    """st.session_state（属性でも 辞書でも 使える）"""

    def __getattr__(self, k):
        try:
            return self[k]
        except KeyError:
            raise AttributeError(k)

    def __setattr__(self, k, v):
        self[k] = v

    def __delattr__(self, k):
        self.pop(k, None)


class _SessionProxy:
    """いま 実行中の 人の session_state へ（実行ごとに ちがう 入れもの）"""

    def _s(self):
        r = _run.get()
        if r is None:
            raise RuntimeError("ページの 実行中では ありません")
        return r.state

    def __getattr__(self, k):
        return getattr(self._s(), k)

    def __setattr__(self, k, v):
        setattr(self._s(), k, v)

    def __delattr__(self, k):
        delattr(self._s(), k)

    def __getitem__(self, k):
        return self._s()[k]

    def __setitem__(self, k, v):
        self._s()[k] = v

    def __delitem__(self, k):
        del self._s()[k]

    def __contains__(self, k):
        return k in self._s()

    def __iter__(self):
        return iter(self._s())

    def get(self, k, d=None):
        return self._s().get(k, d)

    def setdefault(self, k, d=None):
        return self._s().setdefault(k, d)

    def pop(self, k, *d):
        return self._s().pop(k, *d)

    def keys(self):
        return self._s().keys()

    def items(self):
        return self._s().items()


class _Secrets(dict):
    def __getattr__(self, k):
        try:
            return self[k]
        except KeyError:
            raise AttributeError(k)


def _load_secrets():
    try:
        with (ROOT / ".streamlit" / "secrets.toml").open("rb") as f:
            data = tomllib.load(f)
    except OSError:
        data = {}
    data.pop("MOVED_TO", None)                   # 前の 引っこしの 案内（ここでは 使わない）
    return _Secrets({k: (_Secrets(v) if isinstance(v, dict) else v) for k, v in data.items()})


# ---------------------------------------------------------------- キャッシュ
_CACHE = {}
_CACHE_LOCK = threading.Lock()


def _cache(fn=None, *, ttl=None, show_spinner=None, max_entries=None, hash_funcs=None, **_):
    """st.cache_data・st.cache_resource：関数の 場所（ファイル・名前）と 引数で 覚える。
    ページは 毎回 実行し直す ので、関数そのもの ではなく 場所で 見分ける"""
    def deco(f):
        where = (f.__code__.co_filename, f.__qualname__)

        @functools.wraps(f)
        def wrapper(*a, **k):
            try:
                key = (where, json.dumps([a, k], sort_keys=True, default=repr, ensure_ascii=False))
            except Exception:
                key = (where, repr((a, k)))
            now = time.time()
            hit = _CACHE.get(key)
            if hit and (ttl is None or now - hit[0] < _ttl(ttl)):
                return hit[1]
            v = f(*a, **k)
            with _CACHE_LOCK:
                _CACHE[key] = (now, v)
            return v

        def clear():
            with _CACHE_LOCK:
                for k in [k for k in _CACHE if k[0] == where]:
                    _CACHE.pop(k, None)

        wrapper.clear = clear
        return wrapper

    return deco(fn) if callable(fn) else deco


def _ttl(t):
    if isinstance(t, (int, float)):
        return t
    try:
        return t.total_seconds()
    except AttributeError:
        return 3600


# ---------------------------------------------------------------- 画面部品（ページの 形を 木として 記録する）
# ボタン・文字・列などを 呼んだ じゅんに 木に して おく。ボタンや 入力の ない ページ（部品だけの ページ）は 木を 使わない。
# ストーリーモードの ように ボタンで できた ページは、この 木を ブラウザが Streamlit と 同じ 形の HTML に して 出す（st_render.js）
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
    """st.image に 来た もの（ファイルの 場所・data: の URI・URL）→ ブラウザで 読める 場所"""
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

    def snow(self, **k):
        self._el("balloons")

    def _alert(self, kind, body, icon=None, **k):
        r = _run.get()
        if r is not None:
            r.notices.append({"kind": kind, "text": str(body)})
        self._el("alert", kind=kind, html=_md(body), icon=str(icon) if icon else "")

    def success(self, body="", **k):
        self._alert("success", body, **k)

    def info(self, body="", **k):
        self._alert("info", body, **k)

    def warning(self, body="", **k):
        self._alert("warning", body, **k)

    def error(self, body="", **k):
        self._alert("error", body, **k)

    def exception(self, e, **k):
        self._alert("error", f"{type(e).__name__}: {e}")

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

    def form_submit_button(self, label="送信", **k):
        return self.button(label, **k)

    def link_button(self, label, url, **k):
        self._el("link", label=str(label), url=str(url))

    def page_link(self, page, label=None, **k):
        self._el("link", label=str(label or ""), url="/")

    # ---- 入力（ストーリーでは 使わない。値は 前の まま）----
    def checkbox(self, label="", value=False, key=None, **k):
        return value

    toggle = checkbox

    def _value(self, *a, value=None, **k):
        return value

    text_input = text_area = number_input = selectbox = radio = slider = select_slider = multiselect = _value

    # ---- 入れもの ----
    def container(self, border=None, height=None, key=None, **k):
        return DG(self._el("container", key=str(key) if key else "", border=bool(border) or height is not None,
                           height=height if isinstance(height, int) else None))

    def expander(self, label="", expanded=False, **k):
        return DG(self._el("expander", label=_md(label)[3:-4], open=bool(expanded)))

    def popover(self, label="", **k):
        return self.expander(label)

    def form(self, key=None, **k):
        return self.container(key=key)

    def empty(self):
        return DG(self._el("container", key=""))

    def spinner(self, *a, **k):
        return _Dummy()

    def status(self, *a, **k):
        return self.container()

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

    # ---- 部品 ----
    def _component(self, comp, key, args):
        rel = ""
        if comp.path:
            try:
                rel = comp.path.relative_to((ROOT / "web").resolve()).as_posix()
            except ValueError:
                rel = ""
        self._el("component", name=comp.name, key=key, dir=rel, args=args)

    def components_html(self, html, height=None, scrolling=False, **k):
        self._el("iframe_html", html=str(html), height=height or 0)


def _cur():
    r = _run.get()
    if r is None:
        return DG({"t": "root", "children": []})          # ページの 外（何も 残らない）
    return r.stack[-1]


def _proxy(name):
    def f(*a, **k):
        return getattr(_cur(), name)(*a, **k)
    f.__name__ = name
    return f


class _Sidebar(DG):
    def __init__(self):
        pass

    def _add(self, node):
        return node            # サイドバーは 出さない


class _Dummy:
    """何を 呼んでも 何も しない（with でも 使える）"""

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def __getattr__(self, name):
        return _noop

    def __call__(self, *a, **k):
        return None


def _noop(*a, **k):
    return None


def _notice(kind):
    def f(body=None, *a, **k):
        r = _run.get()
        if r is not None and body:
            r.notices.append({"kind": kind, "text": str(body)})
    return f


def _fragment(fn=None, *, run_every=None, **_):
    """st.fragment：その場で 1回 実行する だけ（くり返しは 画面が 見に くる：kz_bridge.js の data-poll）"""
    def deco(f):
        return f
    return deco(fn) if callable(fn) else deco


class _QueryProxy:
    """st.query_params（いま 開いて いる ページの ?room=… など）"""

    def _q(self):
        r = _run.get()
        return r.query if r is not None else {}

    def get(self, k, d=None):
        return self._q().get(k, d)

    def __getitem__(self, k):
        return self._q()[k]

    def __contains__(self, k):
        return k in self._q()

    def __delitem__(self, k):
        self._q().pop(k, None)

    def __setitem__(self, k, v):
        self._q()[k] = v

    def to_dict(self):
        return dict(self._q())


def _switch_page(page, *a, **k):
    """ほかの ページへ（教材では ホームだけ）"""
    r = _run.get()
    if r is not None:
        r.redirect = "/"
    raise Stop()


def _rerun(*a, **k):
    raise Rerun()


def _stop(*a, **k):
    raise Stop()


# ---------------------------------------------------------------- 部品（JavaScript の 画面）
class _Component:
    def __init__(self, name, path):
        self.name = name
        self.path = Path(path).resolve() if path else None

    def __call__(self, *a, key=None, default=None, **args):
        r = _run.get()
        if r is None:
            return default
        k = key or self.name
        if self.name != "auth_bridge":
            r.rendered.append({"name": self.name, "path": self.path, "key": k, "args": args})
            _cur()._component(self, k, args)
        vals = r.state.setdefault("__component_values__", {})
        return vals.get(k, default)


def _declare_component(name, path=None, url=None):
    return _Component(name, path)


# ---------------------------------------------------------------- モジュールを 作る
def _install():
    st = types.ModuleType("streamlit")
    st.__file__ = __file__
    st.session_state = _SessionProxy()
    st.secrets = _load_secrets()
    st.cache_data = _cache
    st.cache_resource = _cache
    st.rerun = _rerun
    st.experimental_rerun = _rerun
    st.stop = _stop
    st.toast = _notice("toast")
    for n in ("markdown", "write", "caption", "title", "header", "subheader", "text", "html", "divider", "code", "metric", "image",
              "progress", "balloons", "snow", "success", "info", "warning", "error", "exception", "button", "form_submit_button",
              "link_button", "page_link", "checkbox", "toggle", "text_input", "text_area", "number_input", "selectbox", "radio",
              "slider", "select_slider", "multiselect", "container", "expander", "popover", "form", "empty", "spinner", "status",
              "columns", "tabs"):
        setattr(st, n, _proxy(n))
    for n in ("set_page_config", "json", "latex", "dataframe", "table", "download_button", "navigation", "Page", "logo", "audio",
              "date_input", "time_input", "file_uploader", "camera_input", "color_picker", "pills", "segmented_control", "chat_message"):
        setattr(st, n, _noop)
    st.sidebar = _Sidebar()
    st.switch_page = _switch_page
    st.query_params = _QueryProxy()
    st.context = types.SimpleNamespace(cookies={}, headers={})
    st.fragment = _fragment

    components = types.ModuleType("streamlit.components")
    v1 = types.ModuleType("streamlit.components.v1")
    v1.declare_component = _declare_component
    v1.html = lambda html, height=None, **k: _cur().components_html(html, height=height)
    v1.iframe = _noop
    components.v1 = v1
    st.components = components
    sys.modules["streamlit"] = st
    sys.modules["streamlit.components"] = components
    sys.modules["streamlit.components.v1"] = v1


if "streamlit" in sys.modules and not getattr(sys.modules["streamlit"], "__file__", "").endswith("stcompat.py"):
    raise RuntimeError("本物の Streamlit が 読みこまれて います（stcompat は 使えません）")
_install()
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


# ---------------------------------------------------------------- ページを 1回 実行する
class Run:
    def __init__(self, state, query=None, clicked=None):
        self.state = state
        self.query = dict(query or {})
        self.rendered = []
        self.notices = []
        self.tree = {"t": "root", "children": []}
        self.stack = [DG(self.tree)]
        self.clicked = clicked
        self.auto = {}
        self.redirect = None


def run_page(script, state, value=None, value_key=None, query=None, clicked=None, full=False):
    """pages/〇〇.py を 実行して、出した 部品（最後の もの）と お知らせを 返す。
    value：画面から 来た 値（value_key の 部品の 値に する）。clicked：押された ボタンの key（最初の 1回だけ 押された ことに する）
    full=True なら、最後の 実行（Run：木・お知らせ・移動先）を そのまま 返す"""
    if value_key is not None:
        state.setdefault("__component_values__", {})[value_key] = value
    last = None
    for i in range(4):                       # st.rerun() は 3回まで
        run = Run(state, query, clicked if i == 0 else None)
        token = _run.set(run)
        try:
            runpy.run_path(str(script), run_name="__main__")
            last = run
            break
        except Rerun:
            last = run
            continue
        except Stop:
            last = run
            break
        finally:
            _run.reset(token)
    if full:
        return last
    comp = last.rendered[-1] if last and last.rendered else None
    return comp, (last.notices if last else [])
