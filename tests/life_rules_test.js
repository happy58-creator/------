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
let PHASE = 1, SETUP = {}, RV = 3;
const room = (moves, seed = 12345) => ({ id: "1", game: "life", seed, opts: { phase: PHASE, rv: RV }, players: players.map(n => ({ name: n, cpu: false })), moves, chars: {}, setup: SETUP, prev: [] });
const st = (moves, seed) => R.lifeState(room(moves, seed));
const mv = (by, d) => ({ by, d, t: 0 });
const ready = s => s.pend.gate.need.filter(q => !s.pend.gate.ok.includes(q)).map(q => mv(q, { k: "ready" }));   // みんなで「読んだ！」

// 番の 人が「pend」に なるまで ルーレットを 回す（えらびは いちばん 下＝やめる/かけない）。want(pend) が true なら そこで 止める
function playUntil(want, seed, limit = 400) {
  const moves = [];
  for (let k = 0; k < limit; k++) {
    const s = st(moves, seed);
    if (s.over) return null;
    if (s.pend && want(s.pend, s)) return { moves, s };
    if (s.pend && s.pend.gate && !s.pend.gate.open) { moves.push(...ready(s)); continue; }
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
  // みんなが「読んだ！」を 押すまでは 答えられない（番の 人も 早押しも）。そろったら いっせいに はじまる
  eq(s.pend.gate, { need: [lander, ...others], ok: [], open: false });
  const g0 = st([...moves, mv(others[0], { k: "qans", i: ans }), mv(lander, { k: "pick", i: ans })], seed);
  assert(g0.pend && g0.pend.kind === "quiz" && !(g0.pend.fast || []).length, "読む 前の 答えは 無視");
  const g1 = st([...moves, mv(others[0], { k: "ready" }), mv(lander, { k: "ready" })], seed);
  assert(!g1.pend.gate.open && g1.pend.gate.ok.length === 2, "まだ 1人");
  const g2 = st([...moves, mv(others[0], { k: "ready" }), mv(others[0], { k: "ready", force: 1 })], seed);
  assert(g2.pend.gate.open, "まだの 人を またずに はじめる");
  moves.push(mv(others[1], { k: "ready" }), mv(lander, { k: "ready" }), mv(others[0], { k: "ready" }));
  assert(st(moves, seed).pend.gate.open, "そろったら はじまる");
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
  const m0 = [...moves, mv(p, { k: "pick", i: 1 })];
  const s0 = st(m0, seed);
  assert.strictEqual(s0.pend.kind, "nego"); assert.strictEqual(s0.pend.what, "race"); eq(s0.pend.to, o);
  assert(!s0.pend.gate.open, "相談も みんなが 読んでから");
  assert(!st([...m0, mv(o[0], { k: "reply", r: 1, yes: true, h: 3 })], seed).pend.replies[o[0]], "読む 前の へんじは 無視");
  const m1 = [...m0, ...ready(s0)];
  const s1 = st(m1, seed);
  assert(s1.pend.gate.open);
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
  const m0 = [...moves, mv(p, { k: "pick", i: ai })];
  const m1 = [...m0, ...ready(st(m0, seed))];
  const s1 = st(m1, seed);
  assert.strictEqual(s1.pend.what, "auction"); assert(s1.pend.gate.open);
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
// ---------------------------------------------------------------- 前から つづいて いる 回（ルールの 版なし）は 合図なし
{
  const save = PHASE; PHASE = 1;
  const { moves, seed } = findSeed(p => p.kind === "quiz");
  const old = R.lifeState({ ...room(moves, seed), opts: { phase: PHASE } });
  assert(old.pend && old.pend.kind === "quiz" && !old.pend.gate, "版なしの 回は 合図なし（すぐ 答えられる）");
  PHASE = save;
  console.log("前の ルールの 回 OK");
}
// ---------------------------------------------------------------- 1期で 見習いに なった 人も、2期の 就職で「いまの しごとを つづける」が えらべる
{
  const save = PHASE; PHASE = 2;
  const sv = { phase: 1, money: 30, sal: 9, job: { n: "見習い", s: 9, e: "🔰" }, edu: 1, study: 3, skill: 2 };
  SETUP = Object.fromEntries(players.map(n => [n, { mode: "save", data: sv }]));
  let found = null;
  for (let seed = 1; seed < 60 && !found; seed++) { const r = playUntil(p => p.kind === "job", seed); if (r) found = { ...r, seed }; }
  assert(found, "2期の 就職マス");
  const keep = found.s.pend.opts.findIndex(o => o.keep);
  assert(keep >= 0 && /つづける/.test(found.s.pend.opts[keep].l), "見習いでも つづける が ある");
  const after = st([...found.moves, mv(found.s.pend.p, { k: "pick", i: keep })], found.seed);
  assert.strictEqual(after.P[found.s.pend.p].job.n, "見習い");
  SETUP = {}; PHASE = save;
  console.log("2期で しごとを つづける OK");
}
// ---------------------------------------------------------------- 版 3：部活で スキル・誕生日会は 友だちから 本人へ
{
  PHASE = 1;
  let club = null;
  for (let seed = 1; seed < 40 && !club; seed++) {
    const moves = []; let s;
    for (let k = 0; k < 300; k++) { s = st(moves, seed); if (s.over) break;
      const e = s.ev.find(x => /部活/.test(x.msg || "") && !/大会で 入賞|全国大会/.test(x.msg)); if (e) { club = e; break; }
      if (s.pend && s.pend.gate && !s.pend.gate.open) { moves.push(...ready(s)); continue; }
      if (s.pend && s.pend.kind === "nego") { moves.push(mv(s.pend.p, { k: "nego", a: "cancel" })); continue; }
      if (s.pend) { moves.push(mv(s.pend.p, { k: "pick", i: s.pend.kind === "fork" ? 1 : s.pend.opts.length - 1 })); continue; }
      moves.push(mv(s.turn, { k: "spin" })); }
  }
  assert(club && /スキル\+1/.test(club.msg) && !/たのしさ/.test(club.msg), "部活は スキル+1：" + (club && club.msg));
  console.log("部活で スキル OK");
  const { moves, s, seed } = findSeed(p => p.kind === "nego" && p.what === "gift");
  const bd = s.pend.p, [g1, g2] = s.pend.to;
  const m1 = [...moves, ...ready(s), mv(g1, { k: "reply", r: 1, yes: true, amt: 5 }), mv(g2, { k: "reply", r: 1, yes: false })];
  const b0 = st(m1, seed), s2 = st([...m1, mv(bd, { k: "nego", a: "decide" })], seed);
  assert.strictEqual(s2.P[bd].money - b0.P[bd].money, 5, "本人は もらう だけ");
  assert.strictEqual(s2.P[g1].money - b0.P[g1].money, -5);
  assert.strictEqual(s2.P[g2].money - b0.P[g2].money, 0, "あげない 人は そのまま");
  assert.strictEqual(s2.P[bd].fun - b0.P[bd].fun, 1, "本人は あげた 人数だけ");
  assert.strictEqual(s2.P[g1].fun - b0.P[g1].fun, 1);
  // 前の 版（2）の 回は プレゼント交換の まま
  RV = 2; const o = st([...m1, mv(bd, { k: "nego", a: "decide" })], seed); RV = 3;
  assert(/プレゼント交換/.test(o.ev.filter(x => !x.quiet).pop().msg), "版 2 は 前の ルール");
  console.log("誕生日会 OK");
}

// ---------------------------------------------------------------- ルールの 版 4：オークションで 買えなくても ほかの 手・入札は 家を 売った 分と 銀行ローンまで
{
  RV = 4;
  const { moves, s, seed } = findSeed((p, st0) => p.kind === "hfund" && players.some(q => q !== p.p && st0.P[q].job));
  const p = s.pend.p, o = players.filter(x => x !== p), ai = s.pend.opts.findIndex(x => x.m === "auction");
  const m0 = [...moves, mv(p, { k: "pick", i: ai })], m1 = [...m0, ...ready(st(m0, seed))], s1 = st(m1, seed), c = s1.pend.ctx;
  // 中止 → 家の お金の 用意に もどる（オークションは もう えらべない）
  for (const end of [[mv(p, { k: "nego", a: "cancel" })], [mv(p, { k: "nego", a: "decide" })]]) {
    const r = st([...m1, ...end], seed);
    assert.strictEqual(r.pend && r.pend.kind, "hfund", "中止・入札なし → ほかの 手を えらべる");
    assert.strictEqual(r.pend.p, p); assert(r.pend.opts.find(x => x.m === "auction").dis, "オークションは もう えらべない");
    assert(!r.pend.opts[0].dis, "銀行で 買える");
  }
  // 現金より 高くても 上限（お金＋家を 売った 分＋銀行）までは 入札できる。落札すると 足りない 分は ローン
  const q = o.find(x => s1.P[x].job), cap = s1.P[q].bidCap;
  assert(cap > Math.max(0, s1.P[q].money), "銀行の 分だけ 上限が ふえる");
  const a = Math.max(c.start, Math.min(c.start * 5, Math.floor(cap / 10) * 10));
  const s2 = st([...m1, mv(q, { k: "bid", a })], seed);
  assert.strictEqual(s2.pend.ctx.by, q, "上限までの 入札は 通る");
  assert.strictEqual(st([...m1, mv(q, { k: "bid", a: cap + 10 })], seed).pend.ctx.by, "", "上限より 高い 入札は 無視");
  const s3 = st([...m1, mv(q, { k: "bid", a }), mv(p, { k: "nego", a: "decide" })], seed);
  assert.strictEqual(s3.P[q].house, c.house);
  const cash = Math.min(a, Math.max(0, s2.P[q].money + s2.P[q].hval));
  assert(s3.P[q].loan > s2.P[q].loan || a <= cash, "足りない 分は ローン");
  assert.strictEqual(s3.pend && s3.pend.kind, "hfund", "ほかの 人が 落札 → 自分は ほかの 手で 買える");
  RV = 3;
  console.log("オークション 版4 OK");
}
// ---------------------------------------------------------------- ルールの 版 4：独立の 道の 共同経営は 通っても 止まる・契約で スキル+2
{
  RV = 4;
  const { moves, s, seed } = findSeed((p, st0) => p.kind === "joint" && st0.P[p.p].job);
  const p = s.pend.p, q = s.pend.opts.find(x => x.who).who, i = s.pend.opts.findIndex(x => x.who === q);
  const m0 = [...moves, mv(p, { k: "pick", i })], m1 = [...m0, ...ready(st(m0, seed))];
  const b0 = st(m1, seed);
  const s2 = st([...m1, mv(q, { k: "reply", r: 1, yes: true, rate: 10 }), mv(p, { k: "nego", a: "decide", sel: [q] })], seed);
  assert(s2.P[p].partner && s2.P[p].partner.q === q, "契約");
  assert.strictEqual(s2.P[p].skill - b0.P[p].skill, 2, "契約で スキル+2");
  RV = 3;
  // 通りかかっただけ（のこりが ある）でも 止まる。前の 版の 回は 通りすぎる
  RV = 4;
  const f = findSeed(pd => pd.kind === "joint" && pd.remain > 0);
  RV = 3;
  const old = st(f.moves, f.seed);
  assert(!(old.pend && old.pend.kind === "joint"), "版 3 では 通りすぎる");
  console.log("共同経営 版4 OK");
}

// ---------------------------------------------------------------- ルールの 版 5：スキルは フリー＋職種・給料は 中央値×スキルで ±%・引きぬきは いちばん 高い 職種の 同じか 1つ 上の ランク
{
  RV = 5;
  const PK = ctx.LIFE_PACKS.modern || Object.values(ctx.LIFE_PACKS)[0];
  const byN = Object.fromEntries(PK.JOBS.map(j => [j.n, j]));
  // 職種は 10種類・どれも 6つ いじょう
  const cnt = {}; for (const j of PK.JOBS) cnt[j.c] = (cnt[j.c] || 0) + 1;
  assert.strictEqual(Object.keys(cnt).length, 10); assert(Object.values(cnt).every(x => x >= 6), "どの 職種も 6つ いじょう");
  // 求人の 給料：中央値 ×（1 ＋（フリー＋その 職種 − 3）× 6%）
  const { moves, s, seed } = findSeed(p => p.kind === "job" && p.opts.some(o => o.job));
  const me = s.P[s.pend.p];
  for (const o of s.pend.opts.filter(o => o.job)) {
    const eff = me.skill + ((me.sk || {})[o.job.c] || 0);
    assert.strictEqual(o.s, Math.max(5, Math.round(o.job.s * (1 + (eff - 3) * 0.06 / 1) * (me.free ? 0.7 : 1))) , "給料の 式 " + o.job.n);
    assert(/内定率/.test(o.sub) && o.chip && o.chip.n === PK.CATS[o.job.c].n && o.big.includes(String(o.s)), "職種と 給料が 出る");
  }
  assert(s.pend.opts.filter(o => o.job).length <= 10);
  // しごとに ついて から の スキルは 職種へ
  const f = findSeed((p, st0) => p.kind === "change" && st0.P[p.p].job && st0.P[p.p].job.c);
  const m0 = f.s.P[f.s.pend.p];
  for (const o of f.s.pend.opts.filter(o => o.job)) {
    if (o.job.c === m0.job.c) { assert(o.same && o.s >= m0.sal, "同じ 職種は 給料 いま いじょう"); }
    else assert(!o.same);
  }
  RV = 3;
  console.log("版5 給料・転職 OK");
}
{
  // 引きぬき：いちばん 高い 職種・学歴が 足りる・同じか 1つ 上の ランク
  RV = 5;
  const { s } = findSeed((p, st0) => p.kind === "offer");
  const me = s.P[s.pend.p], c = me.skTopCat, rk = me.job.rk || 1;
  const jobs = s.pend.opts.filter(o => o.job).map(o => o.job);
  assert(jobs.length > 0);
  const rks = jobs.map(j => j.rk);
  for (const j of jobs) { assert.strictEqual(j.c, c, "いちばん 高い 職種"); assert(j.edu <= me.edu, "学歴が 足りる"); assert(j.rk >= rk, "ランクは 同じか 上"); }
  assert(new Set(rks.filter(r => r > rk)).size <= 1, "上は 1つの ランクだけ");
  RV = 3;
  console.log("版5 引きぬき OK");
}
{
  // 公務員は 試験：合格なら 公共・法律の しごとを えらぶ、落ちたら 会社の 道
  RV = 5; PHASE = 2;
  let found = 0;
  for (let seed = 1; seed < 60 && found < 2; seed++) {
    const r = playUntil(p => p.kind === "fork" && p.opts.some(o => o.fx === "civil"), seed); if (!r) continue;
    const i = r.s.pend.opts.findIndex(o => o.fx === "civil"), p = r.s.pend.p;
    assert(/公務員試験/.test(r.s.pend.opts[i].l));
    const s2 = st([...r.moves, mv(p, { k: "pick", i })], seed);
    if (s2.pend && s2.pend.kind === "civiljob") {
      const o = s2.pend.opts.findIndex(x => x.job);
      assert(s2.pend.opts.filter(x => x.job).every(x => x.job.c === "pub"));
      const s3 = st([...r.moves, mv(p, { k: "pick", i }), mv(p, { k: "pick", i: o })], seed);
      assert.strictEqual(s3.P[p].job.c, "pub"); assert(!s3.P[p].civil, "版 5 は 公務員の 補正なし");
      found |= 1;
    } else { assert(/不合格|空き/.test(s2.ev.filter(x => !x.quiet).pop().msg)); assert(!s2.P[p].civil); found |= 2; }
  }
  assert(found, "公務員の 分かれ道が ない");
  RV = 3;
  console.log("版5 公務員 OK");
}

// ---- 版 6：「ここで おわる」は みんなに きく ----
{
  RV = 6; PHASE = 1;
  let s = st([mv("A", { k: "endask" })]);
  eq(s.endAsk && s.endAsk.need, ["B", "C"], "B と C に きく");
  assert(!s.over, "まだ おわらない");
  s = st([mv("A", { k: "endask" }), mv("B", { k: "endvote", yes: true }), mv("C", { k: "endvote", yes: false })]);
  assert(!s.over && !s.endAsk, "だれかが つづける → とりやめ");
  s = st([mv("A", { k: "endask" }), mv("B", { k: "endvote", yes: true }), mv("C", { k: "endvote", yes: true })]);
  assert(s.over && s.over.stopped, "ぜんいん おわる → おわり");
  s = st([mv("A", { k: "endask" }), mv("A", { k: "endvote", yes: false })]);
  assert(!s.endAsk && !s.over, "言いだした 人は とりけせる");
  console.log("版6 おわる相談 OK");
}
// ---- 版 6：早押しは 同じか 年下の 年齢帯だけ・最下位の がんばれボーナス ----
{
  RV = 6; PHASE = 1;
  const ages = { A: 8, B: 40, C: 11 };
  const roomA = (moves, seed) => ({ ...room(moves, seed), players: players.map(n => ({ name: n, cpu: false, age: ages[n] })) });
  let tested = 0, cheer = 0;
  for (let seed = 1; seed < 40 && (tested < 1 || !cheer); seed++) {
    const moves = [];
    for (let k = 0; k < 900; k++) {
      const s = R.lifeState(roomA(moves, seed));
      if (s.over) break;
      if (s.ev.some(e => /がんばれボーナス/.test(e.msg || ""))) cheer++;
      if (s.pend && s.pend.gate && !s.pend.gate.open) { for (const q of s.pend.gate.need.filter(q => !s.pend.gate.ok.includes(q))) moves.push(mv(q, { k: "ready" })); continue; }
      if (s.pend && s.pend.kind === "quiz" && s.pend.p === "A" && !tested) {
        // 8さいの A の 問題：40さいの B は 早押し できない、11さいの C も できない（年上）
        const t = [...moves, mv("B", { k: "qans", i: s.pend.ans }), mv("C", { k: "qans", i: s.pend.ans })];
        const s2 = R.lifeState(roomA(t, seed));
        eq((s2.pend.fast || []).length, 0, "年上は 早押し できない");
        assert(s.pend.why !== undefined, "解説の 欄");
        tested++;
      }
      if (s.pend && s.pend.kind === "quiz" && s.pend.p === "B" && tested === 1) {
        const t = [...moves, mv("A", { k: "qans", i: s.pend.ans })];
        eq(R.lifeState(roomA(t, seed)).pend.fast.length, 1, "年下は 早押し できる");
        tested++;
      }
      if (s.pend && s.pend.kind === "nego") { moves.push(mv(s.pend.p, { k: "nego", a: "cancel" })); continue; }
      if (s.pend) { const ok = s.pend.opts.map((o, i) => i).filter(i => !s.pend.opts[i].dis); moves.push(mv(s.pend.p, { k: "pick", i: ok[(k * 7) % ok.length] })); continue; }
      moves.push(mv(s.turn, { k: "spin" }));
    }
  }
  assert(tested >= 1, "クイズが 出なかった");
  console.log("版6 早押し OK", tested, "がんばれボーナス", cheer ? "出た" : "出なかった");
  RV = 3;
}
console.log("life rules OK");
