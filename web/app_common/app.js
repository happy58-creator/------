// じゃんけん・くじ引き・連打で 共通：左下の ホームボタン、記録の 保存（その人の 名前で 今までの 表へ）
const KZ = (() => {
  const home = () => {
    const a = document.createElement("a");
    a.href = "/"; a.setAttribute("aria-label", "ホームに もどる");
    a.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>';
    a.style.cssText = "position:fixed;left:max(10px, env(safe-area-inset-left));bottom:max(14px, env(safe-area-inset-bottom));z-index:99998;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.95);color:#7b3fa1;box-shadow:0 4px 14px rgba(84,43,105,.25);text-decoration:none";
    document.body.appendChild(a);
  };
  document.addEventListener("DOMContentLoaded", home);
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
