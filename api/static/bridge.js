// 家計簿・買い物リストの 画面と FastAPI（/api/kakeibo・/api/kaimono）の 橋わたし。
// 画面は「kz:ready」「kz:value」の メッセージを 出す。
// この ファイルが それを 受けて、サーバーへ 送り、返事を「kz:render」として 画面に わたす。
//
// 画面からの メッセージは window.postMessage を 横どりして その場で 受ける（イベントを 待たない）。
// こう しないと、画面を 閉じる ときの 最後の 保存が、送る 前に 消えて しまう。
//
// オフライン：読みこみは /sw.js が 前の データを 返す（x-kz-offline）。その ときは args.offline = true を 付けて わたし、
// 右上に「📴 オフライン」を 出す（offline.js の KZOFF）。送れなかった 値は 待たせて、つながったら 送る。
// 画面の ほうは まだ 届いて いない 操作を 端末に 残して おく（閉じても 消えない）。
(() => {
  "use strict";
  const APP = document.currentScript.dataset.app;       // kakeibo / kaimono（<script data-app="…">）
  const API = "/api/" + APP, HOME = "/" + APP;
  const sendQueue = [];        // 画面から 来た 値（順番に 1つずつ 送る）
  let busy = false, retryT = null;

  const origPost = window.postMessage.bind(window);
  const render = (args) => origPost({ type: "kz:render", args }, location.origin);
  const setOff = (flag) => { if (window.KZOFF) KZOFF.set(flag); };

  // 返事を 待つ 長さ（レシートの 読みとりは 1分 ちかく かかる ことが ある）。すぎたら つながらない ときと 同じ（端末に のこして 送りなおす）
  function request(method, body, keepalive) {
    const ctl = !keepalive && window.AbortController ? new AbortController() : null;
    const tm = ctl ? setTimeout(() => ctl.abort(), method === "GET" ? 25000 : 120000) : 0;
    return fetch(API + "/state", {
      method,
      credentials: "same-origin",
      keepalive: !!keepalive,
      signal: ctl ? ctl.signal : undefined,
      headers: { "x-kyouzai": "1", "x-kz-client": window.KZRT ? KZRT.id : "", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).finally(() => clearTimeout(tm));
  }

  // 最新の データを オフライン用に 残す（保存の 返事の ほうが 読みこみより 新しい ことが ある ので、ここでも 書く）
  function remember(args) {
    if (!window.caches || !args || !args.data) return;
    const body = JSON.stringify({ ...args, offline: undefined });
    caches.open("kz-data").then((c) => c.put(API + "/state", new Response(body, { headers: { "content-type": "application/json", "x-kz-saved": String(Date.now()) } }))).catch(() => {});
  }

  async function call(method, body) {
    const res = await request(method, body);
    if (res.status === 401) {                          // ログインが 切れた・取り消された：端末に 残した データも 消す
      if (window.caches) caches.delete("kz-data").catch(() => {});
      location.replace(HOME); throw new Error("login");
    }
    if (!res.ok) throw new Error("HTTP " + res.status);
    const args = await res.json();
    const off = res.headers.get("x-kz-offline") === "1";
    if (off) args.offline = true;
    else remember(args);
    setOff(off);
    return args;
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
    clearTimeout(retryT);
    const v = sendQueue[0];
    try {
      const args = await call("POST", v);
      sendQueue.shift();
      if (args.logged_out) { location.replace(HOME); return; }
      if (args.error) notice(args.error);
      render(args);
    } catch (e) {
      if (String(e.message) === "login") return;
      setOff(true);                                  // つながらない → 待って、つながったら 送る（画面の 操作は 端末に 残って いる）
      busy = false;
      retryT = setTimeout(flush, 5000);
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

  const onlyQueue = (v) => v && Object.keys(v).length === 1 && Array.isArray(v.queue);

  function onMessage(m) {
    if (m.type === "kz:ready") {
      if (window.KZRT && !rt) { rt = KZRT.connect(APP, () => refreshSoon()); rt.sub(["kb"]); }
      call("GET").then(render).catch((e) => {
        if (String(e.message) === "login") return;
        setOff(true);
        render({ offline: true, nodata: true });        // 前の データも ない（はじめて 開いた 端末）
      });
    } else if (m.type === "kz:value") {
      const v = m.value || {};
      if (v.logout && window.caches) {                 // ログアウト：端末に 残した データも 消す
        caches.delete("kz-data").catch(() => {});
        if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage("kz:clear-data");
      }
      // 「まだ 届いて いない 操作ぜんぶ」の 値は、まだ 送って いない 前の ものと 入れかえる（オフラインで たまらない ように）
      const last = sendQueue.length > (busy ? 1 : 0) ? sendQueue[sendQueue.length - 1] : null;
      if (last && onlyQueue(last) && onlyQueue(v)) sendQueue[sendQueue.length - 1] = v;
      else sendQueue.push(v);
      if (document.visibilityState === "hidden") sendNow();
      flush();
    }
  }

  window.postMessage = function (msg, ...rest) {
    if (msg && msg.isKzMessage) { onMessage(msg); return; }
    return origPost(msg, ...rest);
  };

  window.addEventListener("pagehide", sendNow);
  window.addEventListener("online", () => { if (sendQueue.length) flush(); else if (!busy) call("GET").then(render).catch(() => {}); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sendNow();
    // しばらく ぶりに 開いたら 最新に する
    else if (sendQueue.length) flush();
    else if (!busy) call("GET").then(render).catch(() => {});
  });
  // オフラインの あいだは ときどき 確かめる（つながったら 最新に もどす）
  setInterval(() => {
    if (window.KZOFF && KZOFF.on && !busy && !sendQueue.length && document.visibilityState === "visible") call("GET").then(render).catch(() => {});
  }, 15000);
})();
