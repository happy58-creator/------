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


# ---------------------------------------------------------------- 画面部品（何も 出さない）
class _Dummy:
    """st.container・st.columns・st.expander などの 代わり（with で 使える・何を 呼んでも 何も しない）"""

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def __getattr__(self, name):
        return _noop

    def __call__(self, *a, **k):
        return None

    def __iter__(self):
        return iter([self] * 8)


def _noop(*a, **k):
    return None


def _notice(kind):
    def f(body=None, *a, **k):
        r = _run.get()
        if r is not None and body:
            r.notices.append({"kind": kind, "text": str(body)})
    return f


def _container(*a, **k):
    return _Dummy()


def _columns(spec=2, *a, **k):
    n = spec if isinstance(spec, int) else len(spec)
    return [_Dummy() for _ in range(n)]


def _tabs(names, *a, **k):
    return [_Dummy() for _ in names]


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
    for n in ("toast", "error", "warning", "info", "success", "exception"):
        setattr(st, n, _notice(n))
    for n in ("set_page_config", "markdown", "html", "caption", "write", "title", "header", "subheader", "text", "code",
              "divider", "balloons", "snow", "page_link", "link_button", "image", "audio", "metric", "progress", "json",
              "latex", "dataframe", "table", "download_button", "switch_page", "navigation", "Page", "logo"):
        setattr(st, n, _noop)
    for n in ("container", "expander", "popover", "form", "spinner", "status", "empty", "sidebar", "chat_message"):
        setattr(st, n, _container)
    st.sidebar = _Dummy()
    st.columns = _columns
    st.tabs = _tabs
    for n in ("button", "form_submit_button", "checkbox", "toggle"):
        setattr(st, n, lambda *a, **k: False)
    for n in ("text_input", "text_area", "number_input", "selectbox", "radio", "slider", "select_slider",
              "multiselect", "date_input", "time_input", "file_uploader", "camera_input", "color_picker", "pills", "segmented_control"):
        setattr(st, n, lambda *a, **k: k.get("value"))
    st.query_params = _QueryProxy()
    st.context = types.SimpleNamespace(cookies={}, headers={})
    st.fragment = _fragment

    components = types.ModuleType("streamlit.components")
    v1 = types.ModuleType("streamlit.components.v1")
    v1.declare_component = _declare_component
    v1.html = _noop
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
    def __init__(self, state, query=None):
        self.state = state
        self.query = dict(query or {})
        self.rendered = []
        self.notices = []


def run_page(script, state, value=None, value_key=None, query=None):
    """pages/〇〇.py を 実行して、出した 部品（最後の もの）と お知らせを 返す。
    value：画面から 来た 値（value_key の 部品の 値に する）"""
    if value_key is not None:
        state.setdefault("__component_values__", {})[value_key] = value
    last = None
    for _ in range(4):                       # st.rerun() は 3回まで
        run = Run(state, query)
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
    comp = last.rendered[-1] if last and last.rendered else None
    return comp, (last.notices if last else [])
