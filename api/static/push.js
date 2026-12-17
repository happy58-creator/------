// スマホへの 通知の 設定（どの アプリでも 同じ 部品）。api/push.py と 話す。
//   KZPUSH.mount(要素, { app: "kaimono", askName: true, topics: [["add", "だれかが 品を 足したとき"]] })
// iPhone は「ホーム画面に 追加」した アプリの 中で だけ 通知を 使える（iOS 16.4 以上）。
(() => {
  "use strict";
  const H = { "x-kyouzai": "1", "content-type": "application/json" };
  const post = (u, b) => fetch(u, { method: "POST", credentials: "same-origin", headers: H, body: JSON.stringify(b) })
    .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.detail || "HTTP " + r.status); return d; });
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const unb64 = (s) => { const b = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };

  const CSS = `.kzp{font-size:14px;line-height:1.6}.kzp-h{font-weight:800;margin-bottom:6px}.kzp-m{color:#7a6e6a;font-size:13px;margin:4px 0}
.kzp button{font:inherit;font-weight:700;border:0;border-radius:12px;padding:10px 14px;margin:6px 6px 0 0;cursor:pointer;background:#efe7e2;color:#4a3a36}
.kzp button.pri{background:#e98a5d;color:#fff}.kzp label{display:flex;align-items:center;gap:8px;margin:6px 0}.kzp input[type=checkbox]{width:20px;height:20px}
.kzp input[type=text]{font:inherit;font-size:16px;padding:8px 10px;border:1px solid #e5d8d2;border-radius:10px;width:9em}`;
  function css() { if (document.getElementById("kzp-css")) return; const s = document.createElement("style"); s.id = "kzp-css"; s.textContent = CSS; document.head.appendChild(s); }

  async function reg() {
    const r = await navigator.serviceWorker.getRegistration("/") || await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return navigator.serviceWorker.ready.then(() => r);
  }
  async function current() { const r = await reg(); return r.pushManager.getSubscription(); }

  async function enable(app, opt) {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error("denied");
    const r = await reg();
    let sub = await r.pushManager.getSubscription();
    const { key } = await (await fetch("/api/push/key")).json();
    if (sub && sub.options && sub.options.applicationServerKey) {        // 鍵が かわって いたら 作りなおす
      const old = new Uint8Array(sub.options.applicationServerKey), now = unb64(key);
      if (old.length !== now.length || old.some((v, i) => v !== now[i])) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(key) });
    return post("/api/push/subscribe", { app, sub: sub.toJSON(), name: opt.name || "", topics: opt.topics });
  }

  async function mount(el, cfg) {
    if (!el) return;
    css();
    el.classList.add("kzp");
    const draw = (html) => { el.innerHTML = `<div class="kzp-h">🔔 スマホに 通知</div>${html}`; };
    if (ios && !standalone()) return draw(`<div class="kzp-m">通知は「ホーム画面に 追加」した アプリから 使えます。Safari の 共有ボタン → ホーム画面に追加 で アイコンを 作り、そこから 開いて ここで オンに してね。</div>`);
    if (!supported()) return draw(`<div class="kzp-m">この ブラウザでは 通知を 使えません。</div>`);
    if (Notification.permission === "denied") return draw(`<div class="kzp-m">通知が 切られて います。${ios ? "iPhone の 設定 → 通知 →（この アプリ）で オンに してから、" : "ブラウザの 設定で この サイトの 通知を 許可してから、"}もう一度 開いてね。</div>`);
    let st = { on: false, topics: [], name: "" }, sub = null;
    try {
      sub = await current();
      if (sub && Notification.permission === "granted") st = await post("/api/push/status", { app: cfg.app, endpoint: sub.endpoint });
    } catch (e) { /* オフラインなど */ }
    const topics = cfg.topics || [];
    if (!st.on) {
      draw(`${topics.length > 1 ? `<div class="kzp-m">${topics.map((t) => esc(t[1])).join("・")}</div>` : `<div class="kzp-m">${esc((topics[0] || [])[1] || "")} ときに 知らせます</div>`}
        <button class="pri" data-k="on">この スマホで 通知を 受ける</button>`);
    } else {
      draw(`${cfg.askName ? `<label>この スマホの 名前 <input type="text" maxlength="20" data-k="name" value="${esc(st.name)}" placeholder="例：父"></label><div class="kzp-m">通知に「父が 牛乳を 追加」の ように 出ます</div>` : ""}
        ${topics.map(([k, l]) => `<label><input type="checkbox" data-t="${esc(k)}" ${st.topics.includes(k) ? "checked" : ""}>${esc(l)}</label>`).join("")}
        <button data-k="test">ためしに 送る</button><button data-k="off">通知を やめる</button><div class="kzp-m" data-k="msg"></div>`);
    }
    const msg = (t) => { const m = el.querySelector('[data-k="msg"]'); if (m) m.textContent = t; };
    const chosen = () => [...el.querySelectorAll("[data-t]")].filter((x) => x.checked).map((x) => x.dataset.t);
    const nameOf = () => { const n = el.querySelector('[data-k="name"]'); return n ? n.value.trim() : ""; };
    const save = async () => {
      try { await enable(cfg.app, { name: nameOf(), topics: chosen() }); msg("保存しました"); } catch (e) { msg("保存できませんでした"); }
    };
    el.onclick = async (e) => {
      const b = e.target.closest("button[data-k]");
      if (!b) return;
      b.disabled = true;
      try {
        if (b.dataset.k === "on") {
          await enable(cfg.app, { name: cfg.defaultName || "", topics: topics.map((t) => t[0]) });
          return mount(el, cfg);
        }
        if (b.dataset.k === "off") {
          const s = await current();
          if (s) await post("/api/push/unsubscribe", { app: cfg.app, endpoint: s.endpoint });
          return mount(el, cfg);
        }
        if (b.dataset.k === "test") {
          const s = await current();
          const r = s ? await post("/api/push/test", { app: cfg.app, endpoint: s.endpoint }) : { ok: false };
          msg(r.ok ? "送りました。とどかない ときは スマホの 通知の 設定を 見てね" : !s ? "この スマホは まだ 登録 されて いません" : r.code ? "送れませんでした（" + r.code + "）" : "通知サーバーに つながりませんでした");
        }
      } catch (x) {
        if (String(x.message) === "denied") return mount(el, cfg);
        msg("できませんでした：" + x.message);
        if (!el.querySelector('[data-k="msg"]')) alertLine(el, "できませんでした（ネットに つながって いるか 見てね）");
      } finally { b.disabled = false; }
    };
    el.onchange = (e) => { if (e.target.matches("[data-t], [data-k=name]")) save(); };
  }
  function alertLine(el, t) { const d = document.createElement("div"); d.className = "kzp-m"; d.textContent = t; el.appendChild(d); }

  window.KZPUSH = { mount, supported };
})();
