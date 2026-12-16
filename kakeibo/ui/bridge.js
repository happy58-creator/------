// 家計簿の 画面（index.html）と FastAPI（/api/kakeibo）の 橋わたし。
// index.html は もともと Streamlit の 部品として 作った ので、Streamlit と 同じ 形の メッセージで 話す。
// この ファイルが Streamlit の かわりに それを 受けて、サーバーへ 送り、返事を「streamlit:render」として 画面に わたす。
(() => {
  "use strict";
  const API = "/api/kakeibo";
  const sendQueue = [];        // 画面から 来た 値（順番に 1つずつ 送る）
  let busy = false;

  const render = (args) => window.postMessage({ type: "streamlit:render", args }, location.origin);

  async function call(method, body) {
    const res = await fetch(API + "/state", {
      method,
      credentials: "same-origin",
      headers: { "x-kyouzai": "1", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) { location.replace("/kakeibo"); throw new Error("login"); }
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  function notice(text) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = text;
    t.classList.add("show");
    setTimeout(() => t.classList.remove("show"), 3000);
  }

  async function flush() {
    if (busy || !sendQueue.length) return;
    busy = true;
    const v = sendQueue[0];
    try {
      const args = await call("POST", v);
      sendQueue.shift();
      if (args.logged_out) { location.replace("/kakeibo"); return; }
      render(args);
    } catch (e) {
      if (String(e.message) === "login") return;
      notice("保存できませんでした。つながったら もう一度 送ります");
      busy = false;
      setTimeout(flush, 4000);
      return;
    }
    busy = false;
    flush();
  }

  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || !m.isStreamlitMessage || e.source !== window) return;
    if (m.type === "streamlit:componentReady") {
      call("GET").then(render).catch(() => notice("よみこめませんでした。ページを 開きなおしてください"));
    } else if (m.type === "streamlit:setComponentValue") {
      sendQueue.push(m.value || {});
      flush();
    }
  });
  // 前の 画面へ もどった ときなど、しばらく ぶりに 開いたら 最新に する
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !busy && !sendQueue.length) call("GET").then(render).catch(() => {});
  });
})();
