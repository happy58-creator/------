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
  let busy = false, who = "", fails = 0, retryT = 0, stuckEl = null;
  // 3回 つづけて 送れない ときは 消えない 帯（「もう一度 送る」「読みなおす」）。記録は 端末に のこって いるので、読みなおしても 消えない
  function stuck(on) {
    if (!on) { if (stuckEl) { stuckEl.remove(); stuckEl = null; } return; }
    if (stuckEl) { stuckEl.querySelector("b").textContent = `サーバーに とどかないよ（${fails}回）`; return; }
    stuckEl = document.createElement("div");
    stuckEl.style.cssText = "position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:99999;width:min(92vw,440px);background:#5a1d1d;color:#fff;" +
      "border:2px solid #ff8a7a;border-radius:14px;padding:10px 12px;font:700 14px/1.5 sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)";
    stuckEl.innerHTML = `<b>サーバーに とどかないよ（${fails}回）</b><div style="font-weight:400;font-size:13px;opacity:.9">けっかや 答えは この 端末に のこして あるよ。つながったら 送りなおすね。</div>` +
      `<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px"><button data-k="reload" style="min-height:40px;border:0;border-radius:10px;padding:0 12px;font:700 14px sans-serif">読みなおす</button>` +
      `<button data-k="again" style="min-height:40px;border:0;border-radius:10px;padding:0 12px;font:700 14px sans-serif;background:#ffd166">もう一度 送る</button></div>`;
    stuckEl.onclick = (e) => {
      const k = e.target.dataset && e.target.dataset.k;
      if (k === "reload") location.reload();
      if (k === "again") { clearTimeout(retryT); flush(); }
    };
    document.body.appendChild(stuckEl);
  }

  // ---- 送れなかった 記録（答え合わせ・おわった 結果）は この 端末に のこし、つぎに 開いた とき 同じ 人なら 送りなおす ----
  const OUT = "kz_out:" + KEY;
  const isRecord = (v) => v && (["done", "check", "log", "typing_done", "code_done"].includes(v.type) || (typeof v.id === "string" && "result" in v));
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

  // 返事を 待つ 長さ：AI で 作る 問題は 1分 ちかく かかる ことが あるので 送るのは 100秒、読むのは 25秒。
  // それを すぎたら つながらなかった ときと 同じ（帯・送りなおし）。とちゅうで「まって いるよ」を 出す
  const LIMIT = { GET: 25000, POST: 100000 };
  function request(method, body, keepalive) {
    if (body) {
      body.q = Q;
      if (body.value && body.value.__who) { body.who = body.value.__who; body.value = { ...body.value }; delete body.value.__who; }
    }
    const ctl = !keepalive && window.AbortController ? new AbortController() : null;
    const tm = ctl ? setTimeout(() => ctl.abort(), LIMIT[method] || 30000) : 0;
    const slow = !keepalive ? setTimeout(() => notice("サーバーの 返事を まって いるよ…"), 20000) : 0;
    return fetch(method === "GET" ? API + "?q=" + encodeURIComponent(Q) : API, {
      method, credentials: "same-origin", keepalive: !!keepalive, signal: ctl ? ctl.signal : undefined,
      headers: { "x-kyouzai": "1", "x-kz-client": window.KZRT ? KZRT.id : "", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).finally(() => { clearTimeout(tm); clearTimeout(slow); });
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
      const st = +(String(e.message).match(/^HTTP (\d+)/) || [])[1] || 0;
      busy = false;
      if (st >= 400 && st < 500 && st !== 408 && st !== 429) {   // 何度 送っても 受けとって もらえない 操作 → 捨てて つぎへ（後ろを 止めない）
        const bad = sendQueue.shift();
        outDone(bad);
        fails = 0; stuck(false);
        notice("この 操作は サーバーが 受けとれなかったので、取りやめたよ");
        flush();
        return;
      }
      fails++;
      if (fails >= 3) stuck(true); else notice("つながらなかったよ。つながったら もう一度 送るね");
      clearTimeout(retryT);
      retryT = setTimeout(flush, Math.min(30000, 4000 * fails));
      return;
    }
    fails = 0; stuck(false);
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
