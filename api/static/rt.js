// 常時接続（realtime/server.js）の 小物。「何かが 変わった」の 知らせを 受けとる だけ（中身は いつもの API で 読む）。
//
//   const rt = KZRT.connect("kyouzai", (m) => { ... });   // m.ev：話題、m.connected：つながった（つながり直した）とき、m.disconnected：切れた とき
//                                                          // m.presence：部屋に いま つながって いる 人の 名前（部屋の 話題だけ）
//   rt.sub(["online:lobby"]);                              // 聞く 話題を 入れかえる
//   rt.connected                                           // いま つながって いるか（つながって いなければ、画面は いつもの 見に くる 形）
//
// つながらない（Node が 止まって いる・Funnel の /rt が ない）ときは、間を あけて 何度でも ためす。
(() => {
  "use strict";
  const ID = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 36);

  function connect(app, onEvent) {
    let ws = null, topics = [], tries = 0, ok = false, timer = null, opening = false;
    const api = {
      get connected() { return ok; },
      sub(list) { topics = [...new Set(list.filter(Boolean))]; send(); },
    };
    function send() { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ sub: topics })); }
    function later() {
      if (timer) return;
      const wait = Math.min(30000, 1000 * 2 ** Math.min(tries++, 5)) + Math.random() * 500;
      timer = setTimeout(() => { timer = null; open(); }, wait);
    }
    async function open() {
      if (opening || (ws && ws.readyState <= 1)) return;
      opening = true;
      try {
        const r = await fetch("/api/rt/ticket?app=" + encodeURIComponent(app), { credentials: "same-origin", headers: { "x-kyouzai": "1" } });
        if (!r.ok) throw new Error("ticket " + r.status);
        const t = await r.json();
        ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + t.path + "?t=" + encodeURIComponent(t.ticket));
        ws.onopen = () => { ok = true; tries = 0; send(); try { onEvent({ connected: true }); } catch (e) { /* */ } };
        ws.onmessage = (e) => {
          let m;
          try { m = JSON.parse(e.data); } catch (err) { return; }
          if (m.ev && m.by !== ID) { try { onEvent(m); } catch (err) { /* */ } }
        };
        ws.onclose = () => { const was = ok; ok = false; ws = null; if (was) { try { onEvent({ disconnected: true }); } catch (e) { /* */ } } later(); };
        ws.onerror = () => { /* onclose が 来る */ };
      } catch (e) {
        ok = false; ws = null; later();
      } finally {
        opening = false;
      }
    }
    // スマホで ほかの アプリから もどって きた とき：切れて いれば すぐ つなぎ直す
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !ok) { clearTimeout(timer); timer = null; tries = 0; open(); }
    });
    open();
    return api;
  }

  window.KZRT = { id: ID, connect };
})();
