"""教材の ページで 共通の 小物（年齢の 区分・AI の つなぎ方・PDF の ビューア）。"""
import os

import kzctx

GEMINI_MODEL = "gemini-3.6-flash"
# AIのモデルの順番：上のモデルが回数の上限・混雑・使えないときは、次のモデルで送り直す（回数の上限はモデルごとに別なので、1日に たくさん使える）
GEMINI_MODELS = ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash"]
# 回数を節約したい所（ITパス・基本情報の「AIに聞く」、漢字のコメント）：2.5 → 3.5 Lite だけを使う（3.6・3.8 の回数は使わない）
GEMINI_CHEAP = ["gemini-2.5-flash", "gemini-3.5-flash-lite"]


def age_band():
    """いまの 人の 年齢から "小"（12さいまで・年齢が わからない）/ "中"（13〜15さい）/ "高"（16さい以上・管理者）"""
    c = kzctx.ctx()
    try:
        age = int(c.age)
    except (TypeError, ValueError):
        return "高" if c.admin else "小"
    return "小" if age <= 12 else ("中" if age <= 15 else "高")


def age_level_index(count):
    """年齢から、年齢層（小1〜2 … 大人）の 初めの 位置を 返す。"""
    age = kzctx.ctx().age
    if age is None:
        return 0
    limits = (8, 10, 12, 15, 18)
    return next((i for i, limit in enumerate(limits) if age <= limit), count - 1)


def get_gemini_client():
    """AI の カギは 設定の GEMINI_API_KEY か 環境変数から 読む。ない ときは RuntimeError（その 文を 画面に 出す）"""
    from google import genai

    key = kzctx.secret("GEMINI_API_KEY") or os.environ.get("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("AIの カギ（GEMINI_API_KEY）が 設定されて いないよ。")
    try:          # 返事が 来ないまま 待ちつづけない ように（1回の 問い合わせは 60秒まで）
        from google.genai import types
        return wrap_client(genai.Client(api_key=key, http_options=types.HttpOptions(timeout=60_000)))
    except Exception:
        return wrap_client(genai.Client(api_key=key))


class _LazyClient:
    """モジュールの 上で client = common.lazy_client と 書ける もの。使う ときに はじめて つなぐ（カギが なくても 読みこめる）"""

    def __getattr__(self, k):
        return getattr(get_gemini_client(), k)


lazy_client = _LazyClient()


# ---------------------------------------------------------------- PDF の ビューア（表彰状などの「PDFを 見る」ボタン）
# 画面の 中の data-pdf の ボタンを 押すと 開く。api/kyouzai_pages.py が 教材の ページに 入れる
_PDF_OPEN_JS = """
<script>
(() => {
  const w = window;
  if (w.__kyouzaiPdfOpen) return;  // 登録は1回だけ
  w.__kyouzaiPdfOpen = true;
  const CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";

  const loadPdfJs = () => w.pdfjsLib ? Promise.resolve(w.pdfjsLib) : new Promise((ok, ng) => {
    const s = document.createElement("script");
    s.src = CDN + "pdf.min.js";
    s.onload = () => { w.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + "pdf.worker.min.js"; ok(w.pdfjsLib); };
    s.onerror = () => ng(new Error("pdf.js を よみこめなかったよ"));
    document.head.appendChild(s);
  });
  const toBytes = (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  async function openViewer(b64) {
    const bytes = toBytes(b64);
    // 注意：st.html は、スクリプトの中に HTML の文字列があると、そのスクリプトを捨ててしまう。部品は createElement で作る。
    const el = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const ov = el("div", "kz-pdf-overlay");
    const bar = el("div", "kz-pdf-bar");
    const saveBtn = el("button", "", "ほぞん・いんさつ");
    const closeBtn = el("button", "kz-close", "✕ とじる");
    saveBtn.type = closeBtn.type = "button";
    const buttons = el("span");
    buttons.append(saveBtn, closeBtn);
    bar.append(el("b", "", "表彰状"), buttons);
    const body = el("div", "kz-pdf-body");
    body.append(el("div", "kz-pdf-msg", "よみこみ中…"));
    ov.append(bar, body);
    document.body.appendChild(ov);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const close = () => { ov.remove(); document.body.style.overflow = prevOverflow; document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    closeBtn.onclick = close;
    saveBtn.onclick = () => {
      // 保存・印刷：ブラウザーの機能にまかせる（保存は、ここを押したときだけ）
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url; a.download = "ひょうしょうじょう.pdf"; a.target = "_blank"; a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 600000);
    };
    try {
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: bytes.slice() }).promise;
      body.replaceChildren();
      const dpr = Math.min(w.devicePixelRatio || 1, 3);
      const width = Math.min(body.clientWidth - 16, 820);
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (width / base.width) * dpr });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = width + "px";
        canvas.style.height = Math.floor(viewport.height / dpr) + "px";
        body.appendChild(canvas);
        await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      }
    } catch (err) {
      body.replaceChildren(el("div", "kz-pdf-msg", "ここでは うまく ひらけなかったよ。「ほぞん・いんさつ」ボタンを おしてね。"));
    }
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pdf]");
    if (btn) openViewer(btn.dataset.pdf);
  });
})();
</script>
"""

_PDF_CSS = """
.kz-pdf-overlay { position: fixed; inset: 0; z-index: 2147483647; background: rgba(25, 22, 34, .92); display: flex; flex-direction: column; }
.kz-pdf-bar { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; color: #fff; background: #1f2a44; font-family: 'Zen Maru Gothic', sans-serif; }
.kz-pdf-bar button { margin-left: 6px; min-height: 40px; padding: 0 12px; border: 0; border-radius: 10px; font: 700 14px 'Zen Maru Gothic', sans-serif; cursor: pointer; background: #f3e3a3; color: #1f2a44; }
.kz-pdf-bar button.kz-close { background: #ff7a59; color: #fff; }
.kz-pdf-body { flex: 1; overflow: auto; -webkit-overflow-scrolling: touch; padding: 10px 8px 30px; text-align: center; }
.kz-pdf-body canvas { display: block; margin: 0 auto 12px; background: #fff; box-shadow: 0 4px 18px rgba(0,0,0,.4); max-width: 100%; }
.kz-pdf-msg { color: #fff; padding: 40px 10px; font: 700 16px 'Zen Maru Gothic', sans-serif; }
"""


# ---------------------------------------------------------------- モデルの 切りかえ（ai_util.py）
from ai_util import (_GEMINI_SKIP, _next_reset, reset_jst_text, _gemini_code, _retry_next, gemini_generate,  # noqa: E402,F401
                     _ModelsAPI, _Client, wrap_client, GEMINI_FALLBACK_MODEL, ai_error_text)
