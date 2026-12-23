// じゃんけん・くじ引き・連打で 共通：記録の 保存（その人の 名前で 今までの 表へ）。「トップにもどる」は サーバーが ページの 上に 入れる
const KZ = (() => {
  async function api(method, path, body) {
    const r = await fetch(path, { method, credentials: "same-origin", keepalive: method === "POST",
      headers: { "x-kyouzai": "1", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { location.replace("/login?next=" + encodeURIComponent(location.pathname)); throw new Error("login"); }
    if (r.status === 409) { location.replace("/who?next=" + encodeURIComponent(location.pathname)); throw new Error("login"); }
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  // 送れなかった 記録は この 端末に のこし、つぎに 開いた とき（同じ 人なら）送りなおす
  const OUT = "kz_rec_out";
  const outLoad = () => { try { return JSON.parse(localStorage.getItem(OUT) || "[]"); } catch (e) { return []; } };
  const outSave = (a) => { try { a.length ? localStorage.setItem(OUT, JSON.stringify(a.slice(-30))) : localStorage.removeItem(OUT); } catch (e) {} };
  let who = "";
  const whoP = api("GET", "/api/session").then(r => { who = (r.profile && r.profile.id) || ""; return who; }).catch(() => "");
  function note(msg) {
    const d = document.createElement("div");
    d.textContent = msg;
    d.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:9999;background:#333;color:#fff;padding:10px 16px;border-radius:12px;font:700 14px sans-serif;max-width:90vw;text-align:center";
    document.body.appendChild(d); setTimeout(() => d.remove(), 4500);
  }
  async function record(sheet, fields) {
    await whoP;
    try { await api("POST", "/api/record", { sheet, fields, who }); return true; }
    catch (e) {
      if (String(e.message) === "login") return false;
      outSave([...outLoad(), { sheet, fields, who, at: Date.now() }]);
      note("記録を 送れなかったよ。この 端末に のこして、つぎに 開いた とき 送りなおすね");
      return false;
    }
  }
  whoP.then(async (me) => {                   // 前に 送れなかった 分
    const all = outLoad().filter(x => Date.now() - x.at < 14 * 86400000);
    if (!me || !all.length) return;
    const left = [];
    for (const x of all) {
      if (x.who !== me) { left.push(x); continue; }
      try { await api("POST", "/api/record", { sheet: x.sheet, fields: x.fields, who: x.who }); }
      catch (e) { if (!/HTTP 4(00|12)/.test(e.message)) left.push(x); }
    }
    outSave(left);
    if (left.length < all.length) note(`前に 送れなかった 記録（${all.length - left.length}件）を 送ったよ`);
  });
  return {
    record,
    mine: (sheet) => api("GET", "/api/record?sheet=" + encodeURIComponent(sheet)).then(r => r.rows || []).catch(() => []),
    esc: (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  };
})();
