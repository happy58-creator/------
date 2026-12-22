// 教材の アプリ（/a/〇〇）の 画面と FastAPI（/api/a/〇〇）の 橋わたし。
// 画面（web/〇〇）は kz.js で「kz:ready」「kz:value」の メッセージを 出す。
// この ファイルが それを 受けて サーバーへ 送り、返事を「kz:render」で 画面に わたす。
// 画面からの メッセージは window.postMessage を 横どりして その場で 受ける（閉じる ときの 最後の 記録も 送りきる）。
(() => {
  "use strict";
  const KEY = document.currentScript.dataset.key;
  const POLL = +(document.currentScript.dataset.poll || 0);   // オンライン対戦：この 間かくで サーバーを 見に くる
  const RT = document.currentScript.dataset.rt || "";          // 常時接続の 話題の 種類（online）。つながって いる あいだは 見に くる 間かくを あける
  const SLOW = 6000;                                            // 常時接続 中の 見に くる 間かく（念のため）
  const API = "/api/a/" + KEY, Q = location.search;
  const sendQueue = [];
  let busy = false, who = "";

  // ---- 送れなかった 記録（答え合わせ・おわった 結果）は この 端末に のこし、つぎに 開いた とき 同じ 人なら 送りなおす ----
  const OUT = "kz_out:" + KEY;
  const isRecord = (v) => v && (["done", "check", "log"].includes(v.type) || (typeof v.id === "string" && "result" in v));
  const outLoad = () => { try { return JSON.parse(localStorage.getItem(OUT) || "[]"); } catch (e) { return []; } };
  const outSave = (a) => { try { if (a.length) localStorage.setItem(OUT, JSON.stringify(a.slice(-20))); else localStorage.removeItem(OUT); } catch (e) {} };
  const outAdd = (v) => { if (isRecord(v) && v.nonce) outSave([...outLoad().filter((x) => x.v.nonce !== v.nonce), { v, who, at: Date.now() }]); };
  const outDone = (v) => { if (v && v.nonce) { const a = outLoad(); const b = a.filter((x) => x.v.nonce !== v.nonce); if (b.length !== a.length) outSave(b); } };
  let resent = false;
  function resendOld() {             // 開いて 最初の 返事で だれか わかったら 1回だけ
    if (resent || !who) return;
    resent = true;
    const now = Date.now(), all = outLoad().filter((x) => now - x.at < 14 * 86400000);
    outSave(all);
    const mine = all.filter((x) => x.who === who && !sendQueue.some((v) => v.nonce === x.v.nonce));
    if (!mine.length) return;
    for (const x of mine) sendQueue.push({ ...x.v, __who: who });
    notice(`前に 送れなかった 記録（${mine.length}件）を 送ります`);
    flush();
  }

  const origPost = window.postMessage.bind(window);
  const render = (args) => { if (args) origPost({ type: "kz:render", args }, location.origin); };

  function request(method, body, keepalive) {
    if (body) {
      body.q = Q;
      if (body.value && body.value.__who) { body.who = body.value.__who; body.value = { ...body.value }; delete body.value.__who; }
    }
    return fetch(method === "GET" ? API + "?q=" + encodeURIComponent(Q) : API, {
      method, credentials: "same-origin", keepalive: !!keepalive,
      headers: { "x-kyouzai": "1", "x-kz-client": window.KZRT ? KZRT.id : "", ...(body ? { "content-type": "application/json" } : {}) },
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
    if (res.who) { who = res.who; resendOld(); }
    for (const n of res.notices || []) if (n.kind !== "info") notice(n.text);
    if (rt && res.args) rt.sub(topicsOf(res.args));
    render(res.args);
  }

  // ---- 常時接続：部屋の 中なら その 部屋、そうでなければ ロビーの 知らせを 聞く。知らせが 来たら すぐ 読みなおす
  const topicsOf = (a) => (a.room && a.room.id ? ["online:room:" + a.room.id] : ["online:lobby"]);
  let rt = null, soon = null;
  function refreshSoon() {
    if (soon) return;
    soon = setTimeout(async () => {
      soon = null;
      if (busy || sendQueue.length || polling) return refreshSoon();
      polling = true;
      try { show(await call("GET")); } catch (e) { /* つぎの 知らせか、見に くる ときに */ }
      polling = false;
    }, 80);
  }

  async function flush() {
    if (busy || !sendQueue.length) return;
    busy = true;
    try {
      const sent = sendQueue[0];
      show(await call("POST", { value: sent }));
      sendQueue.shift();
      outDone(sent);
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
    const wait = rt && rt.connected ? SLOW : POLL;
    setTimeout(async () => {
      if (!busy && !sendQueue.length && !polling && document.visibilityState === "visible") {
        polling = true;
        try { show(await call("GET")); } catch (e) { if (e.message === "login") return; }
        polling = false;
      }
      poll();
    }, wait);
  }

  window.postMessage = function (msg, ...rest) {
    if (msg && msg.isKzMessage) {
      if (msg.type === "kz:ready") {
        if (RT && window.KZRT && !rt) rt = KZRT.connect("kyouzai", (m) => {
          // 部屋に だれが つながって いるか・切れた ことは 画面に わたす（読みなおさない）
          if (m.presence || m.disconnected) { window.dispatchEvent(new CustomEvent("kz:presence", { detail: m.disconnected ? null : { topic: m.ev, names: m.presence } })); return; }
          refreshSoon();
        });
        call("GET").then(show).catch((e) => { if (e.message !== "login") notice("よみこめなかったよ。ページを ひらきなおしてね"); });
        poll();
      }
      else if (msg.type === "kz:value") {
        sendQueue.push(msg.value);
        outAdd(msg.value);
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
