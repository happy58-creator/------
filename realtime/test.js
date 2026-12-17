// 常時接続サーバーの テスト（Node だけで 動く）。node realtime/test.js
"use strict";
const assert = require("assert");
const crypto = require("crypto");
const { createServer, verifyTicket, allowed } = require("./server.js");

const SECRET = "t".repeat(64);
const b64url = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function ticket(top, exp = Date.now() / 1000 + 600, secret = SECRET) {
  const body = b64url(JSON.stringify({ u: "test", top, exp: Math.floor(exp) }));
  return body + "." + b64url(crypto.createHmac("sha256", secret).update(body).digest());
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function open(port, t, path = "/rt/") {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}?t=${encodeURIComponent(t)}`);
    const got = [];
    ws.onmessage = (e) => got.push(JSON.parse(e.data));
    ws.onopen = () => resolve({ ws, got });
    ws.onerror = () => reject(new Error("つながらない"));
  });
}
async function waitFor(fn, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await sleep(20); }
  return false;
}
const publish = (port, body, key = SECRET) => fetch(`http://127.0.0.1:${port}/publish`, {
  method: "POST", headers: { "content-type": "application/json", "x-rt-key": key }, body: JSON.stringify(body),
});

(async () => {
  // 札
  assert(verifyTicket(ticket(["online"]), SECRET));
  assert.strictEqual(verifyTicket(ticket(["online"]), "x".repeat(64)), null, "ちがう 鍵");
  assert.strictEqual(verifyTicket(ticket(["online"], Date.now() / 1000 - 1), SECRET), null, "期限 切れ");
  assert.strictEqual(verifyTicket(ticket(["online"]).replace(/^./, "A"), SECRET), null, "書きかえ");
  assert(allowed(["online"], "online:room:12") && allowed(["online"], "online") && !allowed(["online"], "onlinex") && !allowed(["online"], "kb"));

  const srv = createServer(SECRET);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    // つながる・聞く 話題は 札で ゆるされた ものだけ
    const a = await open(port, ticket(["online"]));
    a.ws.send(JSON.stringify({ sub: ["online:room:1", "kb"] }));
    assert(await waitFor(() => a.got.some((m) => m.sub)), "sub の 返事");
    assert.deepStrictEqual(a.got.find((m) => m.sub).sub, ["online:room:1"]);
    const b = await open(port, ticket(["kb"]), "/");                    // /rt が ない 道でも 同じ
    b.ws.send(JSON.stringify({ sub: ["kb"] }));
    await waitFor(() => b.got.some((m) => m.sub));

    // 知らせ：聞いて いる 人に だけ 届く。by も 届く
    let r = await publish(port, { topics: ["online:room:1"], by: "me" });
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await r.json()).sent, 1);
    assert(await waitFor(() => a.got.some((m) => m.ev === "online:room:1" && m.by === "me")));
    r = await publish(port, { topic: "kb" });
    assert(await waitFor(() => b.got.some((m) => m.ev === "kb")));
    assert(!a.got.some((m) => m.ev === "kb"), "kb は a に 届かない");

    // 鍵の ない 知らせ・外から 来た 知らせは だめ
    assert.strictEqual((await publish(port, { topic: "kb" }, "bad")).status, 403);
    r = await fetch(`http://127.0.0.1:${port}/publish`, { method: "POST", headers: { "x-rt-key": SECRET, "x-forwarded-for": "1.2.3.4" }, body: "{}" });
    assert.strictEqual(r.status, 403);

    // 札が ない・にせの 札は つながらない
    await assert.rejects(open(port, "bad.ticket"));
    await assert.rejects(open(port, ticket(["online"], Date.now() / 1000 + 600, "z".repeat(64))));

    // 大きすぎる メッセージは 切る
    const c = await open(port, ticket(["online"]));
    const closed = new Promise((r2) => { c.ws.onclose = r2; });
    c.ws.send("x".repeat(20000));
    await Promise.race([closed, sleep(2000).then(() => { throw new Error("切れなかった"); })]);

    // health
    const h = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    assert(h.ok && h.clients >= 2);
    a.ws.close(); b.ws.close();
    console.log("realtime OK");
  } finally {
    srv.close();
    for (const cl of srv.clients) cl.close();
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
