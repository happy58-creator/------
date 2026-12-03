/* Streamlit とのやりとり（カスタムコンポーネントの約束ごと）。 */
const Streamlit = (() => {
  const send = (type, data) => window.parent.postMessage({ isStreamlitMessage: true, type, ...data }, "*");
  let onRender = null;
  let lastHeight = -1;
  window.addEventListener("message", (e) => {
    if (e.data && e.data.type === "streamlit:render" && onRender) onRender(e.data.args || {});
  });
  function setHeight() {
    if (window.__holdHeight) return;          // 画面いっぱいに 広げている あいだは 高さを 送らない（チェス）
    const h = Math.ceil(document.body.getBoundingClientRect().height) + 4;
    if (h !== lastHeight) { lastHeight = h; send("streamlit:setFrameHeight", { height: h }); }
  }
  // さわっている あいだは「使っている」と ログインの 部品（auth_bridge）に 知らせる → ログインの 期限が 延びる
  let lastPing = 0;
  const active = () => {
    const now = Date.now(); if (now - lastPing < 20000) return; lastPing = now;
    try { const fr = window.parent.frames; for (let i = 0; i < fr.length; i++) if (fr[i] !== window) fr[i].postMessage({ kzActive: now }, "*"); } catch (e) {}
  };
  ["pointerdown", "keydown", "touchstart", "wheel"].forEach(t => window.addEventListener(t, active, { passive: true, capture: true }));

  // 「とどくまで 送りなおす」記録（ログアウトや 通信切れで 保存できなかった 結果を、つぎに ひらいたとき 送りなおす）
  const QK = "kz_pending_v1:" + location.pathname;
  const q = () => { try { return JSON.parse(localStorage.getItem(QK) || "[]"); } catch (e) { return []; } };
  const qSave = a => { try { localStorage.setItem(QK, JSON.stringify(a.slice(-20))); } catch (e) {} };
  let resentAt = 0;
  return {
    // value に nonce が いる。user は だれの 記録か（ちがう 人で ログインしたときは 送らない）
    sendSure(value, user) {
      const v = JSON.parse(JSON.stringify(value));
      qSave([...q().filter(x => x.v.nonce !== v.nonce), { v, user: user || "", at: Date.now() }]);
      resentAt = Date.now();
      send("streamlit:setComponentValue", { value: v, dataType: "json" });
    },
    // 描くたびに よぶ：acked（サーバーが 受けとった nonce）を 消し、のこりが あれば 1つ 送りなおす。送りなおした 数を かえす
    settle(acked, user) {
      const got = new Set(acked || []), now = Date.now();
      const left = q().filter(x => !got.has(x.v.nonce) && now - x.at < 14 * 86400000);
      qSave(left);
      const mine = left.filter(x => x.user === (user || ""));
      if (!mine.length || now - resentAt < 5000) return 0;
      resentAt = now;
      send("streamlit:setComponentValue", { value: mine[0].v, dataType: "json" });
      return mine.length;
    },
    ready(cb) {
      onRender = cb;
      send("streamlit:componentReady", { apiVersion: 1 });
      new ResizeObserver(setHeight).observe(document.body);
      setHeight();
    },
    setValue(value) { send("streamlit:setComponentValue", { value: JSON.parse(JSON.stringify(value)), dataType: "json" }); },
    setHeight,
  };
})();
