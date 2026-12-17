// きょうざいの 常時接続（WebSocket）。「何かが 変わった」を すぐ みんなの 画面に 知らせる だけの 小さな サーバー。
//
//   ・データは 持たない。知らせを 受けた 画面は、いつもの API（FastAPI）から 新しい 中身を 読む
//   ・知らせる 人：FastAPI（同じ iMac の 中から POST /publish）
//   ・聞く 人：画面（wss://〜.ts.net/rt/?t=ticket）。ticket は FastAPI が 出す（ログイン中の 人だけ）
//   ・話題（topic）：online:lobby・online:room:1234（オンライン対戦）、kb（家計簿・買い物リスト）
//   ・部屋の 話題（online:room:〇〇）は、だれが いま つながって いるか（presence）も 配る。札の n（名前）を 使う
//
// 外の ライブラリは 使わない（Node だけで 動く）。node realtime/server.js
"use strict";
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PORT = +(process.env.KZ_RT_PORT || 8001);
const HOST = "127.0.0.1";                              // 外からは Tailscale Funnel（/rt）を 通して だけ
const SECRET_FILE = process.env.KZ_RT_SECRET_FILE || path.join(__dirname, "..", ".rt_secret");
const MAX_CLIENTS = 300, MAX_FRAME = 8 * 1024, PING_MS = 25000, DEAD_MS = 70000, MAX_TOPICS = 8;

function loadSecret() {
  try {
    const s = fs.readFileSync(SECRET_FILE, "utf8").trim();
    if (s.length >= 32) return s;
  } catch (e) { /* なければ 作る */ }
  const s = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(SECRET_FILE, s + "\n", { mode: 0o600 });
  return s;
}

// ---------------------------------------------------------------- ticket（FastAPI の api/realtime.py と 同じ 形）
// <base64url(JSON {u, top, exp})>.<base64url(HMAC-SHA256(secret, 前半))>
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function verifyTicket(ticket, secret, now = Date.now() / 1000) {
  if (typeof ticket !== "string" || ticket.length > 2000) return null;
  const [body, sig] = ticket.split(".");
  if (!body || !sig) return null;
  const want = b64url(crypto.createHmac("sha256", secret).update(body).digest());
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); } catch (e) { return null; }
  if (!p || typeof p.exp !== "number" || p.exp < now || !Array.isArray(p.top)) return null;
  return p;
}

// 話題 t を 聞いて よいか（ticket の top に ある 名前か、その 下：online → online:room:12）
const allowed = (top, t) => typeof t === "string" && t.length <= 80 && top.some((p) => t === p || t.startsWith(p + ":"));

// ---------------------------------------------------------------- WebSocket（RFC 6455 の 必要な 所だけ）
function frame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload || "");
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n])
    : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255])
      : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | opcode; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h; })();
  return Buffer.concat([head, data]);
}

class Client {
  constructor(sock, ticket) {
    this.sock = sock;
    this.ticket = ticket;
    this.topics = new Set();
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.seen = Date.now();
    this.alive = true;
  }
  send(obj) {
    if (this.alive) { try { this.sock.write(frame(1, JSON.stringify(obj))); } catch (e) { this.close(); } }
  }
  close(code = 1000) {
    if (!this.alive) return;
    this.alive = false;
    try { this.sock.end(frame(8, Buffer.from([code >> 8, code & 255]))); } catch (e) { /* もう 切れて いる */ }
    this.sock.destroy();
  }
  // 届いた バイトを フレームに 分ける（画面からの フレームは かならず マスク つき）
  feed(chunk, onText) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0, op = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
      let n = b1 & 0x7f, off = 2;
      if (n === 126) { if (this.buf.length < 4) return; n = this.buf.readUInt16BE(2); off = 4; }
      else if (n === 127) { if (this.buf.length < 10) return; const big = this.buf.readBigUInt64BE(2); if (big > BigInt(MAX_FRAME)) return this.close(1009); n = Number(big); off = 10; }
      if (!masked) return this.close(1002);
      if (n > MAX_FRAME) return this.close(1009);
      if (this.buf.length < off + 4 + n) return;
      const mask = this.buf.subarray(off, off + 4);
      const data = Buffer.from(this.buf.subarray(off + 4, off + 4 + n));
      for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + n);
      this.seen = Date.now();
      if (op === 8) return this.close();                                  // 切る
      if (op === 9) { try { this.sock.write(frame(10, data)); } catch (e) { /* */ } continue; }   // ping → pong
      if (op === 10) continue;                                            // pong
      if (op === 1 || op === 0) {
        this.parts.push(data);
        if (this.parts.reduce((a, p) => a + p.length, 0) > MAX_FRAME) return this.close(1009);
        if (fin) { const text = Buffer.concat(this.parts).toString("utf8"); this.parts = []; onText(text); }
        continue;
      }
      if (op === 2) continue;                                             // バイナリは 使わない
      return this.close(1002);
    }
  }
}

// ---------------------------------------------------------------- サーバー
function createServer(secret) {
  const clients = new Set();
  const stats = { published: 0, delivered: 0 };

  // 部屋に いま つながって いる 人（名前）を その 部屋の みんなに 配る
  function presence(topic) {
    if (!topic.startsWith("online:room:")) return;
    const names = [...new Set([...clients].filter((c) => c.alive && c.topics.has(topic)).map((c) => c.ticket.n).filter(Boolean))];
    for (const c of clients) if (c.topics.has(topic)) c.send({ ev: topic, presence: names });
  }

  function publish(topic, by) {
    let n = 0;
    for (const c of clients) if (c.topics.has(topic)) { c.send({ ev: topic, by: by || "" }); n++; }
    stats.published++; stats.delivered += n;
    return n;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname.replace(/^\/rt(?=\/|$)/, "") || "/";          // Funnel が /rt を 取って くれない ときも 同じ に
    const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
    const json = (code, obj) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
    if (req.method === "GET" && p === "/health") return json(200, { ok: true, clients: clients.size, ...stats });
    if (req.method === "POST" && p === "/publish") {
      // FastAPI だけが 送れる（同じ iMac の 中から、ひみつの 鍵つき）。Funnel を 通った ものは 外から なので はじく
      if (!local || req.headers["x-forwarded-for"] || req.headers["tailscale-funnel-request"] || req.headers["x-rt-key"] !== secret) return json(403, { ok: false });
      let body = "";
      req.on("data", (d) => { body += d; if (body.length > 4096) req.destroy(); });
      req.on("end", () => {
        let m;
        try { m = JSON.parse(body); } catch (e) { return json(400, { ok: false }); }
        const topics = (Array.isArray(m.topics) ? m.topics : [m.topic]).filter((t) => typeof t === "string" && t.length <= 80).slice(0, 10);
        let n = 0;
        for (const t of topics) n += publish(t, typeof m.by === "string" ? m.by.slice(0, 40) : "");
        json(200, { ok: true, sent: n });
      });
      return;
    }
    json(404, { ok: false });
  });

  server.on("upgrade", (req, sock) => {
    const reject = (code, text) => { try { sock.end(`HTTP/1.1 ${code} ${text}\r\nconnection: close\r\n\r\n`); } catch (e) { /* */ } sock.destroy(); };
    const url = new URL(req.url, "http://x");
    const key = req.headers["sec-websocket-key"];
    if ((req.headers.upgrade || "").toLowerCase() !== "websocket" || !key) return reject(400, "Bad Request");
    const t = verifyTicket(url.searchParams.get("t") || "", secret);
    if (!t) return reject(401, "Unauthorized");
    if (clients.size >= MAX_CLIENTS) return reject(503, "Busy");
    const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.setNoDelay(true);
    const c = new Client(sock, t);
    clients.add(c);
    const gone = () => {
      if (!clients.has(c)) return;
      c.alive = false; clients.delete(c);
      for (const t of c.topics) presence(t);
    };
    sock.on("data", (d) => c.feed(d, (text) => {
      let m;
      try { m = JSON.parse(text); } catch (e) { return; }
      if (Array.isArray(m.sub)) {                                         // 聞く 話題を 入れかえる
        const old = c.topics;
        c.topics = new Set(m.sub.filter((x) => allowed(t.top, x)).slice(0, MAX_TOPICS));
        c.send({ ok: true, sub: [...c.topics] });
        for (const x of new Set([...old, ...c.topics])) if (old.has(x) !== c.topics.has(x) || !old.has(x)) presence(x);
      }
    }));
    sock.on("close", gone);
    sock.on("error", gone);
    c.send({ hello: true });
  });

  // ときどき ping。返事の ない 画面は 切る（Funnel や スマホの 回線は 静かな 接続を 切る ことが ある）
  const timer = setInterval(() => {
    const now = Date.now();
    for (const c of clients) {
      if (now - c.seen > DEAD_MS) { c.close(1001); c.sock.emit("close"); continue; }
      try { c.sock.write(frame(9, "")); } catch (e) { c.close(); c.sock.emit("close"); }
    }
  }, PING_MS);
  server.on("close", () => clearInterval(timer));
  server.clients = clients;
  return server;
}

module.exports = { verifyTicket, allowed, createServer, frame };

if (require.main === module) {
  const secret = loadSecret();
  createServer(secret).listen(PORT, HOST, () => console.log(`[rt] ${HOST}:${PORT} で 待って います`));
}
