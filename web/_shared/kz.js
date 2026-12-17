/* 画面と サーバーの やりとり（KZ.ready で args を 受けとり、KZ.setValue で たのみごとを 送る）。
   送った メッセージは /static/kz_bridge.js が 受けて サーバー（/api/a/〇〇）へ 送る。 */
const KZ = (() => {
  // 画面いっぱいの ときの 見た目（KZ.full）。ページ そのものの 余白・はば・「トップにもどる」を かくす
  try {
    const st = document.createElement("style");
    // html を 位置の もとに する：前は 背の 高い 枠（iframe）の 中で、まどの ぜんたいを おおう 黒い まく（.modal など）や
    // 見えて いる 所に 出す 箱が ページ ぜんたいの 高さで 動いた。ページ そのもの でも 同じに なる ように
    st.textContent = "html{position:relative;min-height:100%}" +
      "html.kz-full,html.kz-full body{overflow:hidden!important;overscroll-behavior:none}" +
      "html.kz-full body{max-width:none!important;margin:0!important;padding:0!important}html.kz-full .kz-back{display:none!important}";
    (document.head || document.documentElement).appendChild(st);
  } catch (e) { /* */ }
  const send = (type, data) => window.parent.postMessage({ isKzMessage: true, type, ...data }, "*");
  let onRender = null;
  let lastHeight = -1;
  window.addEventListener("message", (e) => {
    if (e.data && e.data.type === "kz:render" && onRender) onRender(e.data.args || {});
  });
  function setHeight() {
    if (window.__holdHeight) return;          // 画面いっぱいに 広げている あいだは 高さを 送らない（チェス）
    const h = Math.ceil(document.body.getBoundingClientRect().height) + 4;
    if (h !== lastHeight) { lastHeight = h; send("kz:height", { height: h }); }
  }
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
      send("kz:value", { value: v, dataType: "json" });
    },
    // 描くたびに よぶ：acked（サーバーが 受けとった nonce）を 消し、のこりが あれば 1つ 送りなおす。送りなおした 数を かえす
    settle(acked, user) {
      const got = new Set(acked || []), now = Date.now();
      const left = q().filter(x => !got.has(x.v.nonce) && now - x.at < 14 * 86400000);
      qSave(left);
      const mine = left.filter(x => x.user === (user || ""));
      if (!mine.length || now - resentAt < 5000) return 0;
      resentAt = now;
      send("kz:value", { value: mine[0].v, dataType: "json" });
      return mine.length;
    },
    ready(cb) {
      onRender = cb;
      send("kz:ready", { apiVersion: 1 });
      new ResizeObserver(setHeight).observe(document.body);
      setHeight();
    },
    setValue(value) { send("kz:value", { value: JSON.parse(JSON.stringify(value)), dataType: "json" }); },
    setHeight,
    // いま 見えて いる ところ：{top：この 画面の 中での 上の 位置, height：見えて いる 高さ, framed：枠（iframe）の 中か}
    // 前は 教材の ページの 中の 背の 高い 枠（iframe）に 入って いたので、外側の ページの スクロールから 計算した。
    // 今は 画面が ページ そのもの（枠が ない）なので、自分の スクロール位置を 使う
    view() {
      try {
        const fe = window.frameElement;
        if (fe) {
          const r = fe.getBoundingClientRect(), P = window.parent, vv = P.visualViewport;
          return { top: Math.max(0, -r.top), height: (vv ? vv.height : P.innerHeight) || 700, framed: true };
        }
      } catch (e) { /* 別の サイトの 中 */ }
      const vv = window.visualViewport;
      return { top: window.scrollY || 0, height: (vv ? vv.height : window.innerHeight) || 700, framed: false };
    },
    // 画面いっぱい（枠が ない とき）：まわりの 余白と「トップにもどる」を かくし、ページの スクロールを 止める。
    // 枠の 中の ときは false（よぶ 側が 前と 同じ やり方で 枠を 広げる）
    full(on) {
      if (window.frameElement) return false;
      document.documentElement.classList.toggle("kz-full", !!on);
      window.scrollTo(0, 0);
      return true;
    },
  };
})();
