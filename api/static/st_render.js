// ボタンで できた 教材の ページ（ストーリーモード）を 出す、小さな Streamlit の 代わり。
// サーバー（/api/w/〇〇）が ページの Python を 実行して「ページの 形の 木」を 返す。それを Streamlit と 同じ 形の HTML に する
// （ページの CSS は Streamlit の 形［data-testid・st-key-〇〇］を 目あてに 書いて あるので、そのまま 効く）。
// ・ボタン → {click: key} を 送る
// ・部品（戦闘画面など：web/〇〇）→ iframe で 出し、Streamlit と 同じ やりとりを する（ここが 親の 役）
// ・前と 同じ ところは 作り直さない（戦闘中の 画面が 消えない ように）
(() => {
  "use strict";
  const KEY = document.currentScript.dataset.key;
  const API = "/api/w/" + KEY;
  const root = document.getElementById("kz-root");
  let tree = { t: "root", children: [] };
  let busy = false;
  const queue = [];
  const frames = new Map();            // 部品の key → { iframe, args, ready }

  // ---------------------------------------------------------------- サーバーと やりとり
  async function call(method, body, keepalive) {
    const r = await fetch(API, {
      method, credentials: "same-origin", keepalive: !!keepalive,
      headers: { "x-kyouzai": "1", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const here = encodeURIComponent(location.pathname);
    if (r.status === 401) { location.replace("/login?next=" + here); throw new Error("login"); }
    if (r.status === 409) { location.replace("/who?next=" + here); throw new Error("login"); }
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  function apply(res) {
    if (res.redirect) { location.href = res.redirect; return; }
    for (const n of res.notices || []) if (n.kind === "toast") toast(n.text);
    patch(root, tree.children || [], res.tree.children || []);
    tree = res.tree;
  }
  async function flush() {
    if (busy || !queue.length) return;
    busy = true;
    document.body.classList.add("kz-busy");
    try {
      apply(await call("POST", queue[0]));
      queue.shift();
    } catch (e) {
      if (e.message === "login") return;
      toast("つながらなかったよ。つながったら もう一度 送るね");
      busy = false;
      setTimeout(flush, 4000);
      return;
    }
    busy = false;
    document.body.classList.remove("kz-busy");
    flush();
  }
  function send(body) { queue.push(body); flush(); }
  const sendNow = () => { for (const b of queue) call("POST", b, true).catch(() => {}); };
  window.addEventListener("pagehide", sendNow);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sendNow(); });

  // ---------------------------------------------------------------- 木 → HTML
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const keyClass = k => k ? " st-key-" + String(k).replace(/[^\w-]/g, "-") : "";
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  function runScripts(box) {
    box.querySelectorAll("script").forEach(old => {
      const s = document.createElement("script");
      for (const a of old.attributes) s.setAttribute(a.name, a.value);
      s.textContent = old.textContent;
      old.replaceWith(s);
    });
  }

  function block(node, cls, testid) {
    // 入れもの（箱・列の 中・タブの 中）：中に stVerticalBlock
    const inner = document.createElement("div");
    inner.className = "stVerticalBlock" + keyClass(node.key);
    inner.dataset.testid = "stVerticalBlock";
    inner.setAttribute("data-testid", "stVerticalBlock");
    patch(inner, [], node.children || []);
    if (!cls) return inner;
    const wrap = document.createElement("div");
    wrap.className = cls;
    if (testid) wrap.setAttribute("data-testid", testid);
    wrap.appendChild(inner);
    return wrap;
  }

  function build(n) {
    let x;
    switch (n.t) {
      case "markdown":
        x = el(`<div class="stMarkdown" data-testid="stMarkdown"><div data-testid="stMarkdownContainer">${n.html}</div></div>`);
        runScripts(x);
        break;
      case "caption":
        x = el(`<div class="stCaption" data-testid="stCaptionContainer">${n.html}</div>`);
        break;
      case "html":
        x = el(`<div class="stHtml" data-testid="stHtml"></div>`);
        x.innerHTML = n.html;
        runScripts(x);
        break;
      case "alert":
        x = el(`<div class="stAlert kz-alert ${n.kind}" data-testid="stAlert">${n.icon ? `<span class="kz-ai">${n.icon.startsWith(":") ? "" : n.icon}</span>` : ""}<div>${n.html}</div></div>`);
        break;
      case "image":
        x = el(`<div class="stImage" data-testid="stImage"><img src="${n.src}" alt="" style="${n.width && n.width !== "stretch" ? `width:${n.width}px` : "width:100%"};max-width:100%">${n.caption ? `<div class="stCaption">${n.caption}</div>` : ""}</div>`);
        break;
      case "progress":
        x = el(`<div class="stProgress" data-testid="stProgress">${n.text ? `<div class="kz-ptext">${n.text}</div>` : ""}<div class="kz-pbar"><div style="width:${Math.round(Math.max(0, Math.min(1, n.value)) * 100)}%"></div></div></div>`);
        break;
      case "metric":
        x = el(`<div class="stMetric kz-metric" data-testid="stMetric"><div class="l"></div><div class="v"></div></div>`);
        x.querySelector(".l").textContent = n.label; x.querySelector(".v").textContent = n.value;
        break;
      case "balloons":
        x = document.createElement("div"); balloons();
        break;
      case "link":
        x = el(`<div class="stButton"><a class="kz-btn" href="${n.url}"></a></div>`);
        x.querySelector("a").textContent = n.label;
        break;
      case "button": {
        x = el(`<div class="stButton${keyClass(n.key)}" data-testid="stButton"><button type="button" kind="${n.kind}" data-testid="stBaseButton-${n.kind}"
          class="kz-btn ${n.kind}${n.stretch ? " stretch" : ""}" ${n.disabled ? "disabled" : ""}${n.help ? ` title="${n.help.replace(/"/g, "&quot;")}"` : ""}><div data-testid="stMarkdownContainer">${n.label}</div></button></div>`);
        x.querySelector("button").addEventListener("click", () => { if (!n.disabled) send({ click: n.key }); });
        break;
      }
      case "container": {
        // 今の Streamlit と 同じく、わく・高さ・st-key-〇〇 は 1つの stVerticalBlock に つく
        x = block(n);
        if (n.border) x.classList.add("kz-border");
        if (n.height) { x.style.height = n.height + "px"; x.style.overflowY = "auto"; }
        break;
      }
      case "expander":
        x = el(`<details class="stExpander kz-exp" data-testid="stExpander" ${n.open ? "open" : ""}><summary>${n.label}</summary></details>`);
        x.appendChild(block(n));
        break;
      case "columns": {
        x = el(`<div class="stHorizontalBlock kz-cols gap-${n.gap} va-${n.align}" data-testid="stHorizontalBlock"></div>`);
        for (const c of n.children) x.appendChild(buildColumn(c));
        break;
      }
      case "tabs": {
        x = el(`<div class="stTabs kz-tabs" data-testid="stTabs"><div class="kz-tablist" role="tablist"></div><div class="kz-panes"></div></div>`);
        const list = x.querySelector(".kz-tablist"), panes = x.querySelector(".kz-panes");
        n.names.forEach((name, i) => {
          const b = el(`<button type="button" role="tab" class="${i === 0 ? "on" : ""}">${name}</button>`);
          const pane = block(n.children[i]);
          pane.hidden = i !== 0;
          b.onclick = () => { list.querySelectorAll("button").forEach((y, j) => y.classList.toggle("on", j === i)); [...panes.children].forEach((p, j) => { p.hidden = j !== i; }); };
          list.appendChild(b); panes.appendChild(pane);
        });
        break;
      }
      case "iframe_html": {
        x = document.createElement("iframe");
        x.className = "kz-htmlframe";
        x.style.cssText = `width:100%;border:0;display:block;height:${n.height || 0}px`;
        x.srcdoc = n.html;
        break;
      }
      case "component":
        x = componentFrame(n);
        break;
      default:
        x = document.createElement("div");
    }
    if (["columns", "container", "expander", "tabs"].includes(n.t)) return x;
    // ふつうの 部品は stElementContainer で つつむ（Streamlit と 同じ）
    const wrap = document.createElement("div");
    wrap.className = "stElementContainer element-container" + keyClass(n.key) + (n.t === "html" ? " kz-html" : "");
    wrap.setAttribute("data-testid", "stElementContainer");
    wrap.appendChild(x);
    return wrap;
  }

  function buildColumn(c) {
    const col = document.createElement("div");
    col.className = "stColumn kz-col" + (c.border ? " kz-border" : "");
    col.setAttribute("data-testid", "stColumn");
    col.style.flex = `${c.w} 1 0%`;
    col.appendChild(block(c));
    return col;
  }

  // 前の 木と くらべて、ちがう ところだけ 作り直す（同じ ところの HTML は そのまま：戦闘画面の iframe が 消えない）
  function patch(parent, olds, news) {
    const kids = [...parent.children];
    for (let i = 0; i < news.length; i++) {
      const o = olds[i], n = news[i], dom = kids[i];
      if (dom && o && same(o, n)) continue;
      if (dom && o && o.t === n.t && o.key === n.key && sameShape(o, n)) {
        update(dom, o, n);
        continue;
      }
      const fresh = build(n);
      if (dom) parent.replaceChild(fresh, dom); else parent.appendChild(fresh);
    }
    for (let i = kids.length - 1; i >= news.length; i--) kids[i].remove();
  }
  // 中身だけ かえれば よい もの（入れもの・列・部品）
  function sameShape(o, n) {
    if (n.t === "component") return o.dir === n.dir;
    if (n.t === "container") return o.border === n.border && o.height === n.height;
    if (n.t === "columns") return o.children.length === n.children.length && o.children.every((c, i) => c.w === n.children[i].w);
    if (n.t === "expander") return o.label === n.label;
    return false;
  }
  function update(dom, o, n) {
    if (n.t === "component") { const f = frames.get(n.key); if (f) { f.args = n.args; render(f); } return; }
    if (n.t === "container" || n.t === "expander") {
      const inner = dom.matches(".stVerticalBlock") ? dom : dom.querySelector(":scope > .stVerticalBlock");
      patch(inner, o.children || [], n.children || []);
      return;
    }
    if (n.t === "columns") {
      [...dom.children].forEach((col, i) => patch(col.firstElementChild, o.children[i].children || [], n.children[i].children || []));
    }
  }

  // ---------------------------------------------------------------- 部品（iframe）と Streamlit の やりとり
  function componentFrame(n) {
    let f = frames.get(n.key);
    if (f && f.iframe.isConnected) { f.args = n.args; render(f); return f.iframe; }
    const iframe = document.createElement("iframe");
    iframe.src = `/web/${n.dir}/index.html`;
    iframe.title = `streamlit_app.${n.name}`;          // ページの CSS（iframe[title*="〇〇"]）が 目あてに する 名前
    iframe.setAttribute("data-testid", "stCustomComponentV1");
    iframe.className = "stCustomComponentV1";
    iframe.allow = "clipboard-write; microphone; camera; autoplay; fullscreen";
    iframe.style.cssText = "width:100%;border:0;display:block;height:0";
    f = { iframe, args: n.args, ready: false, key: n.key };
    frames.set(n.key, f);
    return iframe;
  }
  function render(f) {
    if (f.ready && f.iframe.contentWindow) f.iframe.contentWindow.postMessage({ type: "streamlit:render", args: f.args, dfs: [], disabled: false }, "*");
  }
  window.addEventListener("message", e => {
    const m = e.data;
    if (!m || !m.isStreamlitMessage) return;
    const f = [...frames.values()].find(x => x.iframe.contentWindow === e.source);
    if (!f) return;
    if (m.type === "streamlit:componentReady") { f.ready = true; render(f); }
    else if (m.type === "streamlit:setFrameHeight") f.iframe.style.height = (m.height || 0) + "px";
    else if (m.type === "streamlit:setComponentValue") send({ component: { key: f.key, value: m.value } });
  });

  // ---------------------------------------------------------------- 小物
  let tEl = null;
  function toast(text) {
    if (!tEl) { tEl = document.createElement("div"); tEl.className = "kz-toast"; document.body.appendChild(tEl); }
    tEl.textContent = text.replace(/:material\/\w+:/g, "");
    tEl.classList.add("show");
    clearTimeout(tEl._t); tEl._t = setTimeout(() => tEl.classList.remove("show"), 3500);
  }
  function balloons() {
    for (let i = 0; i < 24; i++) {
      const b = document.createElement("div");
      b.className = "kz-balloon";
      b.textContent = ["🎈", "🎉", "✨", "🎊"][i % 4];
      b.style.left = Math.random() * 100 + "vw";
      b.style.animationDelay = Math.random() * .8 + "s";
      document.body.appendChild(b);
      setTimeout(() => b.remove(), 4000);
    }
  }

  call("GET").then(apply).catch(e => { if (e.message !== "login") toast("よみこめなかったよ。ページを ひらきなおしてね"); });
})();
