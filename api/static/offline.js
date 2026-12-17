// オフラインの しくみを 使う（/sw.js を 登録する）＋「📴 オフライン」の 帯。どの ページにも 入る（api/pages.py の _head）。
// 家計簿・買い物は bridge.js が サーバーに つながったか どうかを KZOFF.set() で 知らせる。
// ほかの ページは ブラウザの「オフライン」と、/api/health への 問い合わせで 決める。
// ?nosw を 付けて 開くと しくみを 外す（こまった ときの ため）。
(() => {
  "use strict";
  if (!("serviceWorker" in navigator)) return;
  if (/[?&]nosw\b/.test(location.search)) {
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    if (window.caches) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k)));
    return;
  }
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
})();

(() => {
  "use strict";
  const app = location.pathname.startsWith("/kaimono") ? "kaimono" : location.pathname.startsWith("/kakeibo") ? "kakeibo" : "kyouzai";
  const TEXT = {
    kaimono: "📴 オフライン：つながったら 自動で 送ります",
    kakeibo: "📴 オフライン：記録の 追加だけ できます（つながったら 送ります）",
    kyouzai: "📴 オフラインです（前に 開いた 画面だけ 見られます）",
  };
  let bar = null, on = false, fromBridge = false;
  let shrinkT = 0;
  function show(flag) {                 // 右上の 小さな 札（はじめの 5秒だけ 説明つき。じゃまに ならない ように）
    on = !!flag;
    document.documentElement.classList.toggle("kz-offline", on);
    if (!document.body) return;
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "kz-offbar";
      bar.setAttribute("role", "status");
      bar.style.cssText = "position:fixed;left:8px;top:calc(env(safe-area-inset-top) + 6px);z-index:2147483000;padding:5px 10px;border-radius:999px;" +
        "background:rgba(59,63,74,.92);color:#fff;font:700 12px/1.4 -apple-system,'Hiragino Sans',sans-serif;max-width:calc(100% - 16px);" +
        "pointer-events:none;transition:opacity .25s;box-shadow:0 2px 8px rgba(0,0,0,.2)";
      document.body.appendChild(bar);
    }
    clearTimeout(shrinkT);
    bar.style.opacity = on ? "1" : "0";
    if (on) { bar.textContent = TEXT[app]; shrinkT = setTimeout(() => { bar.textContent = "📴 オフライン"; }, 5000); }
  }
  async function ping() {
    if (fromBridge) return;
    if (!navigator.onLine) return show(true);
    try {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 5000);
      const r = await fetch("/api/health", { cache: "no-store", signal: c.signal });
      clearTimeout(t);
      show(!r.ok);
    } catch (e) { show(true); }
  }
  window.KZOFF = {
    get on() { return on; },
    set(flag) { fromBridge = true; if (!!flag !== on) { show(flag); window.dispatchEvent(new CustomEvent("kz:offline", { detail: !!flag })); } },
  };
  window.addEventListener("offline", () => { if (!fromBridge) show(true); });
  window.addEventListener("online", () => { if (!fromBridge) ping(); });
  document.addEventListener("DOMContentLoaded", () => { if (on) show(true); else if (!navigator.onLine) show(true); });
  if (app === "kyouzai") { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ping); else ping(); }
})();
