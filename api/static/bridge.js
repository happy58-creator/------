// 家計簿・買い物リストの 画面と FastAPI（/api/kakeibo・/api/kaimono）の 橋わたし。
// 画面は「kz:ready」「kz:value」の メッセージを 出す。
// この ファイルが それを 受けて、サーバーへ 送り、返事を「kz:render」として 画面に わたす。
//
// 画面からの メッセージは window.postMessage を 横どりして その場で 受ける（イベントを 待たない）。
// こう しないと、画面を 閉じる ときの 最後の 保存が、送る 前に 消えて しまう。
(() => {
  "use strict";
  const APP = document.currentScript.dataset.app;       // kakeibo / kaimono（<script data-app="…">）
  const API = "/api/" + APP, HOME = "/" + APP;
  const sendQueue = [];        // 画面から 来た 値（順番に 1つずつ 送る）
  let busy = false;

  const origPost = window.postMessage.bind(window);
  const render = (args) => origPost({ type: "kz:render", args }, location.origin);

  function request(method, body, keepalive) {
    return fetch(API + "/state", {
      method,
      credentials: "same-origin",
      keepalive: !!keepalive,
      headers: { "x-kyouzai": "1", "x-kz-client": window.KZRT ? KZRT.id : "", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async function call(method, body) {
    const res = await request(method, body);
    if (res.status === 401) { location.replace(HOME); throw new Error("login"); }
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
      if (args.logged_out) { location.replace(HOME); return; }
      if (args.error) notice(args.error);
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

  // 画面を 閉じる・ほかの アプリへ 切りかえる とき：待って いる 値を すぐ 送る（keepalive で 送りきる）。
  // サーバーは 操作の ID で 見分ける ので、あとで もう一度 届いても 2回は 保存しない
  function sendNow() {
    for (const v of sendQueue) request("POST", v, true).catch(() => {});
  }

  // 常時接続：家族の ほかの 端末が 保存したら、すぐ 読みなおす（自分の 保存は 返事で もう 新しい）
  let rt = null, soon = null;
  function refreshSoon() {
    if (soon) return;
    soon = setTimeout(() => {
      soon = null;
      if (busy || sendQueue.length) return refreshSoon();
      call("GET").then(render).catch(() => {});
    }, 150);
  }

  function onMessage(m) {
    if (m.type === "kz:ready") {
      if (window.KZRT && !rt) { rt = KZRT.connect(APP, () => refreshSoon()); rt.sub(["kb"]); }
      call("GET").then(render).catch(() => notice("よみこめませんでした。ページを 開きなおしてください"));
    } else if (m.type === "kz:value") {
      sendQueue.push(m.value || {});
      if (document.visibilityState === "hidden") sendNow();
      flush();
    }
  }

  window.postMessage = function (msg, ...rest) {
    if (msg && msg.isKzMessage) { onMessage(msg); return; }
    return origPost(msg, ...rest);
  };

  window.addEventListener("pagehide", sendNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sendNow();
    // しばらく ぶりに 開いたら 最新に する
    else if (!busy && !sendQueue.length) call("GET").then(render).catch(() => {});
  });
})();
