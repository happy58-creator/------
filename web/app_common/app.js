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
  return {
    record: (sheet, fields) => api("POST", "/api/record", { sheet, fields }).catch(() => {}),
    mine: (sheet) => api("GET", "/api/record?sheet=" + encodeURIComponent(sheet)).then(r => r.rows || []).catch(() => []),
    esc: (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  };
})();
