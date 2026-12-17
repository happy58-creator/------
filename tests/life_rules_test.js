// みらいすごろくの ルール（手を ならべて 状態を 作る）の テスト。node tests/life_rules_test.js
// ブラウザなしで web/online の ファイルを 読みこむ（ルールは Vue を 使わないので、かわりの 小物で 読みこむ）
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const assert = require("assert");

const DIR = path.join(__dirname, "..", "web", "online");
const ctx = { console, setTimeout, clearTimeout, setInterval, clearInterval, Math, Date, JSON, performance: { now: () => Date.now() } };
ctx.window = ctx;
ctx.document = { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { style: { setProperty() {} } } };
ctx.navigator = {};
ctx.localStorage = { getItem: () => null, setItem() {} };
ctx.ONLINE_GAMES = {};
ctx.Vue = { ref: (v) => ({ value: v }), reactive: (o) => o, computed: (f) => ({ get value() { return f(); } }), watch() {}, nextTick() {}, onUnmounted() {}, onMounted() {}, defineComponent: (o) => o };
vm.createContext(ctx);
for (const f of ["chess_engine.js", "boardgames.js", "games.js", "cards.js", "life_chars.js", "life_people.js", "life_quiz.js", "life_kanji.js", "life_engine.js", "life_scenes.js", "life_pack_modern.js"]) {
  let code = fs.readFileSync(path.join(DIR, f), "utf8");
  vm.runInContext(code, ctx, { filename: f });
}
const R = ctx.LIFE_RULES;
const eq = (a, b, msg) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg);    // 別の 入れもの（vm）の 配列も くらべられる ように
assert(R && R.lifeState, "ルールが 読めない");

const players = ["A", "B", "C"];
let PHASE = 1;
const room = (moves, seed = 12345) => ({ id: "1", game: "life", seed, opts: { phase: PHASE }, players: players.map(n => ({ name: n, cpu: false })), moves, chars: {}, setup: {}, prev: [] });
const st = (moves, seed) => R.lifeState(room(moves, seed));
const mv = (by, d) => ({ by, d, t: 0 });

// 番の 人が「pend」に なるまで ルーレットを 回す（えらびは いちばん 下＝やめる/かけない）。want(pend) が true なら そこで 止める
function playUntil(want, seed, limit = 400) {
  const moves = [];
  for (let k = 0; k < limit; k++) {
    const s = st(moves, seed);
    if (s.over) return null;
    if (s.pend && want(s.pend, s)) return { moves, s };
    if (s.pend && s.pend.kind === "nego") { moves.push(mv(s.pend.p, { k: "nego", a: "cancel" })); continue; }
    if (s.pend) { moves.push(mv(s.pend.p, { k: "pick", i: s.pend.opts.findIndex(o => !o.dis) === -1 ? 0 : s.pend.opts.length - 1 })); continue; }
    moves.push(mv(s.turn, { k: "spin" }));
  }
  return null;
}
function findSeed(want) {
  for (const ph of [1, 2, 3, 4]) {
    PHASE = ph;
    for (let seed = 1; seed < 120; seed++) { const r = playUntil(want, seed); if (r) return { ...r, seed }; }
  }
  throw new Error("見つからない");
}

// ---------------------------------------------------------------- クイズの 早押し
{
  const { moves, s, seed } = findSeed(p => p.kind === "quiz");
  const lander = s.pend.p, others = players.filter(x => x !== lander), ans = s.pend.ans, wrong = (ans + 1) % s.pend.opts.length;
  const reward = s.pend.reward;
  const before = st(moves, seed);
  // 1人目は まちがい、2人目が せいかい → 2人目に ボーナス。番の 人より あとの 早押しは 数えない
  const m2 = [...moves, mv(others[0], { k: "qans", i: wrong }), mv(others[1], { k: "qans", i: ans }), mv(others[0], { k: "qans", i: ans }), mv(lander, { k: "pick", i: ans })];
  const after = st(m2, seed);
  const b = Math.max(1, Math.ceil(reward / 2));
  assert.strictEqual(after.P[others[1]].money - before.P[others[1]].money, b, "早押しの ボーナス");
  assert.strictEqual(after.P[others[1]].study - before.P[others[1]].study, 1);
  assert.strictEqual(after.P[others[0]].money, before.P[others[0]].money, "まちがえた 人は そのまま");
  assert.strictEqual(after.P[lander].money - before.P[lander].money, reward, "番の 人も せいかいなら もらえる");
  const last = after.ev.filter(e => !e.quiet).pop();
  assert(/早押し/.test(last.msg) && /早押し/.test(last.pub), last.msg);
  // 番の 人は 早押しできない・2回目は 無視
  const m3 = [...moves, mv(lander, { k: "qans", i: ans }), mv(others[0], { k: "qans", i: wrong }), mv(others[0], { k: "qans", i: ans })];
  const s3 = st(m3, seed);
  eq(s3.pend.fast.map(x => [x.q, x.ok]), [[others[0], false]]);
  console.log("quiz 早押し OK");
}

// ---------------------------------------------------------------- みんなで 競馬
{
  const { moves, s, seed } = findSeed(p => p.kind === "horse");
  const p = s.pend.p, o = players.filter(x => x !== p);
  const before = st(moves, seed);
  const m1 = [...moves, mv(p, { k: "pick", i: 1 })];
  const s1 = st(m1, seed);
  assert.strictEqual(s1.pend.kind, "nego"); assert.strictEqual(s1.pend.what, "race"); eq(s1.pend.to, o);
  const m2 = [...m1, mv(o[0], { k: "reply", r: 1, yes: true, h: 3 }), mv(o[1], { k: "reply", r: 1, yes: false }), mv(p, { k: "nego", a: "decide" })];
  const s2 = st(m2, seed);
  assert(!s2.pend || s2.pend.kind !== "nego");
  const e = s2.ev.filter(x => !x.quiet).pop();
  assert.strictEqual(e.anim.k, "race");
  eq(e.anim.picks, { [p]: 1, [o[0]]: 3 });
  const win = e.anim.win;
  for (const [q, h] of [[p, 1], [o[0], 3]]) {
    const d = s2.P[q].money - before.P[q].money;
    if (h === win) assert(d > 0, q + " 当たり"); else assert.strictEqual(d, -10, q + " はずれ");
  }
  assert.strictEqual(s2.P[o[1]].money, before.P[o[1]].money, "見るだけの 人は そのまま");
  // やめる → ひとりで
  const s3 = st([...m1, mv(o[0], { k: "reply", r: 1, yes: true, h: 2 }), mv(p, { k: "nego", a: "cancel" })], seed);
  eq(s3.ev.filter(x => !x.quiet).pop().anim.picks, { [p]: 1 });
  console.log("みんなで 競馬 OK");
}

// ---------------------------------------------------------------- オークション
{
  // ほかの 2人が 入札できる くらい お金を もって いる 場面を さがす
  const { moves, s, seed } = findSeed((p, st0) => p.kind === "hfund" && players.filter(x => x !== p.p).every(q => st0.P[q].money >= 400));
  const p = s.pend.p, o = players.filter(x => x !== p);
  const ai = s.pend.opts.findIndex(x => x.m === "auction");
  assert(ai >= 0 && !s.pend.opts[ai].dis, "オークションが えらべる");
  const m1 = [...moves, mv(p, { k: "pick", i: ai })];
  const s1 = st(m1, seed);
  assert.strictEqual(s1.pend.what, "auction");
  const c = s1.pend.ctx;
  // お金を 足して 競る（テスト：手で お金を ふやす かわりに 小さい 額）
  const rich = (q) => s1.P[q].money;
  const a1 = c.start, a2 = c.start + 10;
  const bids = [];
  if (rich(o[0]) >= a2 && rich(o[1]) >= a2) {
    bids.push(mv(o[0], { k: "bid", a: a1 }), mv(o[0], { k: "bid", a: a1 + 50 }), mv(o[1], { k: "bid", a: a1 + 5 }), mv(o[1], { k: "bid", a: a2 }));
    const s2 = st([...m1, ...bids], seed);
    eq([s2.pend.ctx.top, s2.pend.ctx.by, s2.pend.ctx.bids], [a2, o[1], 2], "続けて 出す・10 未満の 上乗せは 無視");
    const before = s2.P[o[1]].money;
    const s3 = st([...m1, ...bids, mv(p, { k: "nego", a: "decide" })], seed);
    assert.strictEqual(s3.P[o[1]].house, c.house);
    assert.strictEqual(s3.P[o[1]].money, before - a2 + 0);
    console.log("オークション OK（落札）");
  } else {
    console.log("（この seed では お金が 足りないので 入札の テストは 省略）");
  }
  const s4 = st([...m1, mv(p, { k: "nego", a: "decide" })], seed);
  assert(/だれも 入札/.test(s4.ev.filter(x => !x.quiet).pop().msg));
  const s5 = st([...m1, mv(o[0], { k: "bid", a: 10 ** 9 })], seed);
  assert.strictEqual(s5.pend.ctx.by, "", "お金より 高い 入札は 無視");
  console.log("オークション OK");
}
console.log("life rules OK");
