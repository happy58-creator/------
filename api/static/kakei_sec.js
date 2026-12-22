// 家計簿・買い物リスト（共通の ログイン）の「ログイン中の 端末」と「パスワードを かえる」。api/kakeibo.py と 話す。
//   KZSEC.mount(要素, { onGone: () => …この 端末が ログアウトした とき… })
(() => {
  "use strict";
  const H = { "x-kyouzai": "1", "content-type": "application/json" };
  const call = (m, u, b) => fetch(u, { method: m, credentials: "same-origin", headers: H, body: b ? JSON.stringify(b) : undefined })
    .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.detail || "うまく いきませんでした"); return d; });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ago = (t) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 3600 ? "1時間以内" : s < 86400 ? `${Math.floor(s / 3600)}時間前` : `${Math.floor(s / 86400)}日前`; };
  const CSS = `.kzs{font-size:14px;line-height:1.6}.kzs-h{font-weight:800;margin-bottom:4px}.kzs-m{color:#7a6e6a;font-size:13px;margin:4px 0}
.kzs ul{list-style:none;margin:6px 0;padding:0}.kzs li{display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid #f0e6e1}
.kzs li div{flex:1;min-width:0}.kzs li small{display:block;color:#7a6e6a;font-size:12px}.kzs .now{font-size:11px;font-weight:800;background:#ffe6d8;color:#b4531f;border-radius:99px;padding:1px 7px;margin-left:6px}
.kzs button{font:inherit;font-weight:700;border:0;border-radius:12px;padding:8px 12px;cursor:pointer;background:#efe7e2;color:#4a3a36}
.kzs button.pri{background:#e98a5d;color:#fff}.kzs input{font:inherit;font-size:16px;padding:8px 10px;border:1px solid #e5d8d2;border-radius:10px;width:100%;box-sizing:border-box;margin:3px 0 8px}
.kzs .er{background:#ffecec;color:#a12a2a;border-radius:10px;padding:6px 10px;margin:6px 0}.kzs .ok{background:#e6f6ec;color:#1f6b3d;border-radius:10px;padding:6px 10px;margin:6px 0}`;
  function css() { if (document.getElementById("kzs-css")) return; const s = document.createElement("style"); s.id = "kzs-css"; s.textContent = CSS; document.head.appendChild(s); }

  function mount(el, opt = {}) {
    css();
    const st = { list: [], err: "", msg: "", pw: false, busy: false, all: false };
    const SHOW = 5;
    const draw = () => {
      el.innerHTML = `<div class="kzs"><div class="kzs-h">🔐 ログイン中の 端末</div>
        <div class="kzs-m">家計簿・買い物リストに ログインして いる 端末です。なくした スマホや、もう 使わない 端末は「ログアウト」で 締め出せます。</div>
        ${st.err ? `<div class="er">${esc(st.err)}</div>` : ""}${st.msg ? `<div class="ok">${esc(st.msg)}</div>` : ""}
        <ul>${(st.all ? st.list : st.list.slice(0, SHOW)).map((d, i) => `<li><div><b>${esc(d.name)}</b>${d.current ? '<span class="now">この 端末</span>' : ""}<small>最後に 使った：${ago(d.last)}</small></div>
          <button data-i="${i}" ${st.busy ? "disabled" : ""}>ログアウト</button></li>`).join("")}</ul>
        ${st.list.length > SHOW && !st.all ? `<button data-x="all">ぜんぶ 見る（${st.list.length}台）</button> ` : ""}
        ${st.list.length > 1 ? `<button data-x="others" ${st.busy ? "disabled" : ""}>この 端末 以外を ぜんぶ ログアウト</button><br><br>` : ""}
        ${st.pw ? `<form><label>いまの パスワード<input type="password" name="old" autocomplete="current-password" required></label>
          <label>新しい パスワード（8文字以上）<input type="password" name="new" autocomplete="new-password" required></label>
          <label>新しい パスワード（もう一度）<input type="password" name="again" autocomplete="new-password" required></label>
          <div class="kzs-m">かえると、この 端末 以外は ぜんぶ ログアウトします（家計簿・買い物の 両方）。</div>
          <button type="button" data-x="cancel">やめる</button> <button class="pri" ${st.busy ? "disabled" : ""}>かえる</button></form>`
        : `<button data-x="pw">パスワードを かえる</button>`}</div>`;
    };
    const load = () => call("GET", "/api/kakeibo/devices").then((r) => { st.list = r.devices || []; draw(); }).catch((e) => { st.err = e.message; draw(); });
    el.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b || (b.form && !b.dataset.x)) return;   // フォームの「かえる」は onsubmit で
      if (b.dataset.x === "pw") { st.pw = true; st.msg = st.err = ""; draw(); return; }
      if (b.dataset.x === "cancel") { st.pw = false; draw(); return; }
      if (b.dataset.x === "all") { st.all = true; draw(); return; }
      if (b.dataset.x === "others") {
        if (!confirm(`この 端末 以外の ${st.list.length - 1}台を ぜんぶ ログアウトさせます。よろしいですか？`)) return;
        st.busy = true; st.err = st.msg = ""; draw();
        try { await call("POST", "/api/kakeibo/devices/revoke-others"); st.msg = "この 端末 以外を ログアウトさせました。"; } catch (x) { st.err = x.message; }
        st.busy = false; load(); return;
      }
      const d = st.list[+b.dataset.i]; if (!d) return;
      if (!confirm(d.current ? "この 端末から ログアウトします。よろしいですか？" : `「${d.name}」（最後に 使ったのは ${ago(d.last)}）を ログアウトさせます。よろしいですか？`)) return;
      st.busy = true; st.err = st.msg = ""; draw();
      try {
        const r = await call("POST", "/api/kakeibo/devices/revoke", { id: d.id });
        if (r.self) { if (opt.onGone) opt.onGone(); else location.reload(); return; }
        st.msg = `「${d.name}」を ログアウトさせました。`;
      } catch (x) { st.err = x.message; }
      st.busy = false; load();
    };
    el.onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target), old = f.get("old"), nw = String(f.get("new") || ""), again = f.get("again");
      st.err = st.msg = "";
      if (nw.length < 8) { st.err = "新しい パスワードは 8文字以上に してください"; draw(); return; }
      if (nw !== again) { st.err = "新しい パスワードが 2回とも 同じに なって いません"; draw(); return; }
      st.busy = true; draw();
      try { await call("POST", "/api/kakeibo/password", { old, new: nw }); st.pw = false; st.msg = "パスワードを かえました。ほかの 端末は 新しい パスワードで 入りなおしてください。"; }
      catch (x) { st.err = x.message; }
      st.busy = false; load();
    };
    draw(); load();
  }
  window.KZSEC = { mount };
})();
