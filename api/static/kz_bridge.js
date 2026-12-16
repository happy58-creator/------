// 教材の アプリ（/a/〇〇）の 画面と FastAPI（/api/a/〇〇）の 橋わたし。
// 画面（web/〇〇）は Streamlit の 部品として 作った ので、Streamlit と 同じ 形の メッセージで 話す。
// この ファイルが Streamlit の かわりに それを 受けて サーバーへ 送り、返事を「streamlit:render」で 画面に わたす。
// 画面からの メッセージは window.postMessage を 横どりして その場で 受ける（閉じる ときの 最後の 記録も 送りきる）。
(() => {
  "use strict";
  const KEY = document.currentScript.dataset.key;
  const POLL = +(document.currentScript.dataset.poll || 0);   // オンライン対戦：この 間かくで サーバーを 見に くる
  const API = "/api/a/" + KEY, Q = location.search;
  const sendQueue = [];
  let busy = false;

  const origPost = window.postMessage.bind(window);
  const render = (args) => { if (args) origPost({ type: "streamlit:render", args }, location.origin); };

  function request(method, body, keepalive) {
    if (body) body.q = Q;
    return fetch(method === "GET" ? API + "?q=" + encodeURIComponent(Q) : API, {
      method, credentials: "same-origin", keepalive: !!keepalive,
      headers: { "x-kyouzai": "1", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async function call(method, body) {
    const res = await request(method, body);
    const here = encodeURIComponent(location.pathname);
    if (res.status === 401) { location.replace("/login?next=" + here); throw new Error("login"); }
    if (res.status === 409) { location.replace("/who?next=" + here); throw new Error("login"); }
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  let toastEl = null;
  function notice(text) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;max-width:90vw;" +
        "background:rgba(40,30,50,.92);color:#fff;padding:10px 16px;border-radius:12px;font-size:14px;font-weight:700;" +
        "box-shadow:0 6px 18px rgba(0,0,0,.2);transition:opacity .3s;opacity:0;pointer-events:none";
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.opacity = "1";
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => { toastEl.style.opacity = "0"; }, 3500);
  }

  function show(res) {
    for (const n of res.notices || []) if (n.kind !== "info") notice(n.text);
    render(res.args);
  }

  async function flush() {
    if (busy || !sendQueue.length) return;
    busy = true;
    try {
      show(await call("POST", { value: sendQueue[0] }));
      sendQueue.shift();
    } catch (e) {
      if (String(e.message) === "login") return;
      notice("つながらなかったよ。つながったら もう一度 送るね");
      busy = false;
      setTimeout(flush, 4000);
      return;
    }
    busy = false;
    flush();
  }

  function sendNow() { for (const v of sendQueue) request("POST", { value: v }, true).catch(() => {}); }

  let polling = false;
  function poll() {
    if (!POLL) return;
    setTimeout(async () => {
      if (!busy && !sendQueue.length && !polling && document.visibilityState === "visible") {
        polling = true;
        try { show(await call("GET")); } catch (e) { if (e.message === "login") return; }
        polling = false;
      }
      poll();
    }, POLL);
  }

  window.postMessage = function (msg, ...rest) {
    if (msg && msg.isStreamlitMessage) {
      if (msg.type === "streamlit:componentReady") {
        call("GET").then(show).catch((e) => { if (e.message !== "login") notice("よみこめなかったよ。ページを ひらきなおしてね"); });
        poll();
      }
      else if (msg.type === "streamlit:setComponentValue") {
        sendQueue.push(msg.value);
        if (document.visibilityState === "hidden") sendNow();
        flush();
      }
      return;                                    // 高さの 知らせ（setFrameHeight）は いらない
    }
    return origPost(msg, ...rest);
  };
  window.addEventListener("pagehide", sendNow);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sendNow(); });

})();
