// オフラインでも 開ける ように する しくみ（サービスワーカー）。/sw.js として 出す（ページ ぜんぶが 対象）。
//
// ・ページ（HTML）：まず ネット。つながらない・遅い（数秒）ときは 前に 保存した ものを 出す
// ・部品（js・css・画像）：前に 保存した ものを すぐ 出し、うらで 新しく する（2回目から すぐ 開く）。
//   サーバーを 更新すると ページの x-kz-ver が 変わる → その とき 保存した 部品を ぜんぶ 消す（古い 部品は 使わない）
// ・家計簿・買い物の データ（GET /api/kakeibo/state・/api/kaimono/state）：同じく まず ネット、だめなら 保存した もの
//   （保存した ものを 出す ときは x-kz-offline: 1 を 付ける。画面は それを 見て「オフライン」に する）
// ・ほかの /api/ と 常時接続（/rt）は さわらない（ネットが ないと エラーの まま）
// ・ログインの 画面（x-kz-nocache）は 保存しない
const VER = "v4";
const DATA_DAYS = 30;            // 家計簿の データを オフラインで 出すのは 保存して 30日まで（ログインの 長さと 同じ）
const PAGES = "kz-pages-" + VER, DATA = "kz-data";
const MAX_ITEMS = 500;
const WAIT_PAGE = 5000, WAIT_DATA = 6000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("kz-pages-") && k !== PAGES) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (e) => {
  if (e.data === "kz:clear-data") e.waitUntil(caches.delete(DATA));          // ログアウトした とき
});

const isData = (u) => /^\/api\/(kakeibo|kaimono)\/state$/.test(u.pathname);

function timeout(p, ms) {
  return new Promise((ok, ng) => {
    const t = setTimeout(() => ng(new Error("timeout")), ms);
    p.then((r) => { clearTimeout(t); ok(r); }, (x) => { clearTimeout(t); ng(x); });
  });
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ITEMS; i++) await cache.delete(keys[i]);
}

async function keep(name, key, res) {
  if (!res || res.status !== 200 || res.type !== "basic" || res.headers.get("x-kz-nocache")) return;
  const c = await caches.open(name);
  if (name === DATA) {                                     // いつ 保存したか（古すぎる データは オフラインでも 出さない）
    const h = new Headers(res.headers); h.set("x-kz-saved", String(Date.now()));
    res = new Response(await res.blob(), { status: 200, headers: h });
  }
  await c.put(key, res);
  if (name === PAGES) await trim(c);
}

async function fromCache(name, req, nav) {
  const c = await caches.open(name);
  const hit = (await c.match(req)) || (nav ? await c.match(req, { ignoreSearch: true }) : undefined);
  if (hit && name === DATA) {
    const t = +hit.headers.get("x-kz-saved") || 0;
    if (Date.now() - t > DATA_DAYS * 86400000) { await caches.delete(DATA); return undefined; }
  }
  return hit;
}

async function marked(res) {
  const h = new Headers(res.headers);
  h.set("x-kz-offline", "1");
  return new Response(await res.blob(), { status: 200, headers: h });
}

// 部品：保存した ものが あれば すぐ 出す（うらで 新しい ものを 取って 入れかえ）。なければ ネット
async function fastAsset(e, req) {
  const c = await caches.open(PAGES);
  const hit = await c.match(req).catch(() => undefined);
  const net = fetch(req).then((res) => { if (res.ok) e.waitUntil(keep(PAGES, req, res.clone()).catch(() => {})); return res; });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net.catch(() => Response.error());
}

// サーバーの 版が 変わったら、保存した 部品を 消す（ページの HTML は 残す：オフライン用）
async function checkVersion(res) {
  const v = res.headers.get("x-kz-ver");
  if (!v) return;
  const meta = await caches.open("kz-meta");
  const old = await meta.match("/__ver").then((r) => (r ? r.text() : "")).catch(() => "");
  if (old === v) return;
  const c = await caches.open(PAGES);
  for (const k of await c.keys()) if (k.mode !== "navigate" && !k.headers.get("x-kz-nav")) {
    const path = new URL(k.url).pathname;
    if (/\.(js|css|json|png|svg|jpg|jpeg|webp|gif|woff2?|ttf|mp3|wav|ogg|mp4|txt|html)$/i.test(path) || path.startsWith("/assets/")) await c.delete(k);
  }
  await meta.put("/__ver", new Response(v));
}

const OFFLINE_HTML = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>オフライン</title><style>body{margin:0;font-family:-apple-system,"Hiragino Sans",sans-serif;background:#f6f1ec;color:#4a3a36;text-align:center;padding:22vh 24px}
h1{font-size:20px}p{font-size:15px;line-height:1.7}button{font:inherit;font-weight:700;padding:12px 22px;border:0;border-radius:12px;background:#8b5a52;color:#fff}</style></head>
<body><h1>📴 オフラインです</h1><p>この 画面は まだ 一度も 開いて いないので、<br>ネットに つながって いないと 見られません。</p>
<button onclick="location.reload()">もう一度 ためす</button></body></html>`;

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin !== location.origin || u.pathname === "/sw.js" || u.pathname.startsWith("/rt")) return;
  if (u.pathname.startsWith("/api/") && !isData(u)) return;
  const nav = req.mode === "navigate";
  const name = isData(u) ? DATA : PAGES;
  if (!nav && name === PAGES) { e.respondWith(fastAsset(e, req)); return; }
  e.respondWith((async () => {
    const net = fetch(req);
    try {
      const res = await timeout(net, isData(u) ? WAIT_DATA : WAIT_PAGE);
      if (nav) await checkVersion(res);
      if (name === DATA && res.status === 401) {          // ログインが 切れた・ほかの 端末から 取り消された → 端末の データも 消す
        e.waitUntil(caches.delete(DATA).catch(() => {}));
        return res;
      }
      e.waitUntil(keep(name, req, res.clone()).catch(() => {}));
      return res;
    } catch (err) {
      const hit = await fromCache(name, req, nav).catch(() => undefined);
      if (hit) return name === DATA || nav ? marked(hit) : hit;
      if (err.message === "timeout") {                    // 遅い だけ → 保存した ものが なければ ネットを 待つ
        try {
          const res = await net;
          e.waitUntil(keep(name, req, res.clone()).catch(() => {}));
          return res;
        } catch (x) { /* つながらない */ }
      }
      if (nav) return new Response(OFFLINE_HTML, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "x-kz-offline": "1" } });
      return Response.error();
    }
  })());
});

// ---------------------------------------------------------------- スマホへの 通知（api/push.py が 送る）
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (x) { m = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(m.title || "きょうざい", {
    body: m.body || "", tag: m.tag || undefined, icon: m.icon || "/icons/kyouzai-192.png", badge: "/icons/kyouzai-192.png",
    data: { url: m.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {                                // もう 開いて いる 画面が あれば それを 使う
      if (new URL(w.url).pathname.split("/")[1] === new URL(url).pathname.split("/")[1] && "focus" in w) {
        await w.focus();
        if ("navigate" in w && w.url !== url) await w.navigate(url).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
