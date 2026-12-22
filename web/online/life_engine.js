/* みらいすごろくの エンジン（ルール・画面・待っている 部屋）。中身（しごと・盤・カード など）は パック（life_pack_modern.js など）
   手：{k:"spin"}（ルーレット。出る 数は 部屋の seed と 何手目かで 決まる＝だれも えらべない）
       {k:"pick", i}（受験・しごと・分かれ道・結婚・家・趣味・かけ・クイズの こたえ・転職 など）
   新しい 時代の 版を 足す とき：パックを 1つ 作って window.LIFE_ENGINE.register(パック)（online.py の GAMES にも 同じ key を 足す）
   パックに いれる もの：key・name・emoji・desc・unit・LEN・EDU・JOBS・FREETER・LADDER・RAISE・HOBBIES・HOUSES・LOAN・HORSES・GOALS・GOAL_BONUS・
     FIN_BONUS・CARDS・PHASES・board(期, B)・SETUP_Q・SETUP_FOR・PRESET_BASE・ART・DECOR_THEMES・TIPS
   お金の 単位は パックの unit（現代版は 万円）。マイナスは 借金（さいごに 1.2倍で 引く）。家の ローンの のこりも 引く */
(function () {
  "use strict";
  const { ref, reactive, computed, watch, nextTick } = Vue;
  const { useCpu, roundSave, rng } = window.CARD_KIT;
  const CH = window.LIFE_CHARS;

  function make(pack) {
  const { CATS = {}, ARCHETYPES = [], HOME_EVENTS = [], SCENES = null, STOCKS = [], GAGS = {}, EDU, JOBS, FREETER, LADDER, RAISE, HOBBIES, HOUSES, HORSES, GOALS, GOAL_BONUS, FIN_BONUS, CARDS, PHASES, SETUP_Q, SETUP_FOR, PRESET_BASE, ART, DECOR_THEMES, TIPS } = pack;
  const U = pack.unit, LEN = pack.LEN, LOAN_X = pack.LOAN.x, LOAN_RATE = pack.LOAN.rate, LOAN_TIMES = pack.LOAN.times;

  const J = (n, s, e) => ({ n, s, e, edu: 0, need: 0, lad: "company" });
  // その 学歴・学問で 受けられる しごと（学問が 高ければ、資格の いらない しごとは 学歴が 1つ 足りなくても 受けられる）
  const canApply = (me, j) => me.edu >= j.edu || (!j.lic && j.edu - me.edu === 1 && me.study >= j.need + 6);
  const poolFor = me => JOBS.filter(j => !j.v5 && canApply(me, j));          // 版 5 で ふえた しごとは lifeState の poolOf で
  // 内定率：学問が ほしい 学問より 高いほど 上がる（スキルも 少し）
  // 版 3 から：内定率は 学問と 学歴だけ（スキルは 給料と 出世に）
  const offerRate = (me, j, nw) => Math.max(10, Math.min(95, Math.round(55 + (me.study - j.need) * 4 + (nw ? 0 : me.skill * 0.5) + (me.edu - j.edu) * 4)));
  // 肩書きの 並びは しごとごと。公務員の 道を えらんだ ときは 公務員の 肩書き（消防・警察・先生 などは その まま）
  const ladderOf = me => { const l = (me.job && me.job.lad) || "company"; return me.civil && !(pack.PUBLIC_LADDERS || []).includes(l) ? LADDER.civil : LADDER[l] || LADDER.company; };
  const titleOf = me => me.retired || !me.job || me.free || me.job.n === "見習い" || me.job.n === "新人" ? "" : ladderOf(me)[me.rank || 0];
  const goalPreview = (me, g) => { const r = GOALS[g].b(me); return `いまなら +${r.m}${U}` + (r.f ? `・たのしさ+${r.f}` : ""); };

  // マスの 種類：t・ラベル l（短く）・説明 x・あたい v・止まる stop。分かれ道は v に [{ l, sub, fx }]、受験は v に [{ l, base, per, cost, pass, fail, fx }]
  const S = (t, l, x, v, stop) => ({ t, l, x: x || l, v, stop: !!stop });
  const Q = yen => S("quiz", "クイズ", `勉強マス：正解で +${yen}${U}・学問+1`, yen);
  const PAY = () => S("pay", "給料日", "給料日：給料を もらう（通りすぎても もらえる）");
  const STUDY = (l, x, v = 1) => S("study", l, x, v);
  const FORK = (l, x, opts) => S("fork", l, x, opts, true);
  const EXAM = (l, x, opts) => S("exam", l, x, opts, true);
  const FIN = (l, x) => S("fin", l, x, null, true);
  const KEIKI = () => S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）");
  const PROMOTE = () => S("promote", "昇格＆昇給", "昇格＆昇給！ 肩書きが 1つ 上がる（フリーランスは 大きな 提携業務）");
  const CHANCE = () => S("chance", "チャンス", "チャンスカードを 引く！");
  const JOBEVQ = () => S("jobev", "しごとの できごと", "しごとの できごと（職業ごとに ちがう）");
  const MGR = () => S("mgr", "管理職へ", "管理職コースで 昇格！ 給料も 多めに 上がる（いそがしくて たのしさ−1）");
  const FAME = (l, x, fa, f = 0, k = 0, m = 0) => S("fame", l, x, [fa, f, k, m]);
  const BAITO = (l, x, m) => S("baito", l, x, m);
  const KOEN = () => S("koen", "講演", `講演の 依頼：名声が 高いほど 多く もらえる（5＋名声×4${U}）`);
  const HOUSE = () => S("house", "家を 買う", "家を 買う？（給料に あわせて ローンが 組める。持っている 家は 売って 買いかえ できる）", null, true);
  // 盤：パックの board(期, B) が B の 道具で マスを ならべる。列（col）＝ スタートからの マス数
  function build(ph) {
    const nodes = [], stages = [];
    const seq = (list, lane, c0) => {
      const ids = [];
      list.forEach((sq, k) => {
        const id = nodes.length;
        nodes.push({ ...sq, id, lane, col: c0 + k, next: [] });
        if (k) nodes[id - 1].next.push(id);
        ids.push(id);
      });
      return ids;
    };
    // 長さ len の 列：先頭 head・最後 tail、とちゅうに must を 等間かくで、のこりは pool の マスで うめる
    const fill = (len, head, must, tail, pool) => {
      const mid = len - head.length - tail.length, out = new Array(Math.max(0, mid)).fill(null);
      if (must.length > mid) throw new Error("マスが 入りきらない：" + (head[0] || must[0] || {}).l);
      must.forEach((sq, k) => { out[Math.floor((k + 0.5) * mid / must.length)] = sq; });
      let pi = (nodes.length * 7) % Math.max(1, pool.length);
      for (let k = 0; k < mid; k++) if (!out[k]) { out[k] = pool[pi % pool.length]; pi += 1; }
      return [...head, ...out, ...tail];
    };
    const B = { S, Q, PAY, STUDY, FORK, EXAM, FIN, KEIKI, PROMOTE, CHANCE, JOBEV: JOBEVQ, MGR, HOUSE, FAME, BAITO, KOEN, seq, fill,
                link: (a, b) => nodes[a].next.push(b), last: ids => ids[ids.length - 1],
                at: (ids, col) => ids.find(id => Math.abs(nodes[id].col - col) < 0.6) ?? ids[ids.length - 1],
                node: id => nodes[id], stage: (l, th) => stages.push([nodes.length, l, th]) };
    pack.board(ph, B);
    return { nodes, stages };
  }
  const BOARDS = Object.fromEntries(Object.keys(PHASES).map(k => [k, build(+k)]));
  const phaseOf = room => BOARDS[+((room.opts || {}).phase)] ? +room.opts.phase : 1;
  const ICON = { start: "🚩", money: "💰", quiz: "📝", hobby: "🎨", fun: "🎡", allget: "🎁", allpay: "🍽️", lottery: "🎟️", fork: "🔀", job: "💼", pay: "💴", marry: "💍",
                 baby: "👶", horse: "🏇", house: "🏠", promote: "📈", casino: "🎰", invest: "📊", teacher: "🧑‍🏫", adv: "🚀", hbonus: "🏆", kids: "🎒", retire: "🎉", goal: "🏁",
                 skill: "🛠️", home: "🏠", sale: "🏪", vote: "🗳️", gift: "🎁", fin: "🏁", fame: "🌟", baito: "🧺", koen: "🎤", health: "🩺", hire: "🧑‍🤝‍🧑", promo: "🎒", rival: "⚔️", joint: "🤝", chance: "🃏", jobev: "🏷️", keiki: "📉", cert: "📜", offer: "🤝", change: "🔁", freework: "💻", mgr: "👔", study: "📚", juku: "✏️", exam: "📝", auto: "🧭" };
  const goalIcon = nd => nd.t === "goal" ? GOALS[nd.v].e : ICON[nd.t];
  // オリジナルの アイコン（life_icons.js）：文字の 中の 知って いる 絵文字を 絵に（ほかの 文字は エスケープ）
  const IH = t => (window.LIFE_ICONS ? window.LIFE_ICONS.html(t) : String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));

  // 決まった 乱数：手の 番号 mi と salt から 0〜1
  const rnd = (seed, mi, salt = 0) => rng((seed + mi * 7919 + salt * 104729) >>> 0)();
  const yen = v => (v < 0 ? "−" : "") + Math.abs(Math.round(v)) + `${U}`;
  // その 受験が 意味の ある 人か（もう その 学歴を 持っている・受ける 資格が ない 人は 止まらずに 通りすぎる）
  const GOT = { night_hs: 1, night_uni: 3, pro_grad: 4, uni: 3, senmon: 2, grad: 4 };     // もう その 学歴なら 受けなくて いい
  const has = (o, me) => GOT[o.fx] !== undefined && me.edu >= GOT[o.fx];
  const examFor = (o, me) => o.base < 100 && !(GOT[o.fx] !== undefined && me.edu >= GOT[o.fx]) && (o.need || 0) <= me.edu;
  const examSkip = (node, me) => (node.t === "exam" && !node.v.some(o => examFor(o, me))) || (node.t === "marry" && me.married);
  const skipText = (node, me) => { const o = node.v.find(x => GOT[x.fx] !== undefined) || {}; return GOT[o.fx] !== undefined && me.edu >= GOT[o.fx] ? `もう ${EDU[me.edu]}なので「${node.l}」は 受けなくて いいよ` : `「${node.l}」は ${EDU[o.need || 0]}に なってから 受けられるよ`; };
  const passRate = (o, me) => Math.max(o.base >= 100 ? 100 : 5, Math.min(o.base >= 100 ? 100 : 95, Math.round(o.base + o.per * me.study + (o.sper || 0) * me.skill)));

  // ---------------------------------------------------------------- 期の はじめの ステータス
  // セーブ（前の 期の おわりの ステータス）で つづける か、えらんだ 設定の「ふつう（中央値）」から はじめる
  const SAVE_KEYS = ["money", "sal", "job", "edu", "study", "skill", "free", "civil", "ceo", "mgr", "married", "kids", "pets", "house", "loan", "repay", "hobbies", "fun", "rank", "retired", "fame", "reno", "sch", "sk"];
  const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v || 0)));
  function loadSave(me, d) {
    for (const k of ["money", "sal", "loan", "repay"]) me[k] = num(d[k], -99999, 99999);
    for (const k of ["study", "skill", "fun", "mgr", "kids", "pets", "fame"]) me[k] = num(d[k], 0, 999);
    me.reno = num(d.reno, 0, 3); me.sch = num(d.sch, 0, 99999);
    me.sk = {}; if (d.sk && typeof d.sk === "object") for (const k of Object.keys(CATS)) if (d.sk[k]) me.sk[k] = num(d.sk[k], 0, 999);     // 職種の スキル（版 5）
    me.edu = num(d.edu, 0, 4); me.rank = num(d.rank, 0, 5); me.house = num(d.house, -1, HOUSES.length - 1);
    for (const k of ["free", "civil", "ceo", "married", "retired"]) me[k] = !!d[k];
    // しごとは 名前で パックから さがしなおす（肩書きの 種類 lad・できごと ev も もどる）
    if (d.job && typeof d.job.n === "string") {
      const n = String(d.job.n).slice(0, 20), known = [...JOBS, FREETER].find(j => j.n === n);
      me.job = known || { ...J(n, num(d.job.s, 0, 200), String(d.job.e || "💼").slice(0, 4)), lad: LADDER[d.job.lad] ? d.job.lad : "company" };
    } else me.job = null;
    me.hobbies = Array.isArray(d.hobbies) ? [...new Set(d.hobbies.map(Number).filter(i => i >= 0 && i < HOBBIES.length))] : [];
    me.hist = Array.isArray(d.hist) ? d.hist.slice(0, 4).map(h => ({ ph: num(h.ph, 1, 4), place: num(h.place, 1, 6), grow: num(h.grow, -99999, 99999), total: num(h.total, -99999, 99999) })) : [];
  }
  function robotAnswers(r) {
    const pick = (list, w) => { let x = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < list.length; i++) { x -= w[i]; if (x < 0) return list[i]; } return list[0]; };
    return { edu: pick([0, 1, 2, 3, 4], [1, 3, 2, 4, 2]), type: pick(["study", "skill", "fun", "fame", "bal"], [1, 1, 1, 1, 1]), work: pick(["company", "civil", "free", "ceo"], [5, 2, 2, 1]),
             fam: pick(["single", "married", "kids"], [1, 1, 2]), ret: pick(["retired", "active"], [1, 1]) };
  }
  function applyPreset(me, ph, a, r) {
    const edu = num(a.edu, 0, 4), b = PRESET_BASE[ph][edu];
    me.edu = edu; me.money = b.money; me.study = b.study; me.skill = b.skill; me.fun = b.fun; me.fame = b.fame || 0;
    const hob = HOBBIES.map((_, i) => i).sort(() => r() - 0.5);
    me.hobbies = hob.slice(0, b.hob);
    if (a.type === "study") { me.study += 3; me.money -= 10; }
    if (a.type === "skill") { me.skill += 3; me.money -= 10; }
    if (a.type === "fame") { me.fame += 3; me.money -= 10; }
    if (a.type === "fun") { me.fun += 3; me.hobbies = hob.slice(0, b.hob + 1); me.money -= 20; }
    if (ph >= 3) {
      const pool = poolFor(me); me.job = pool[Math.floor(r() * pool.length)];
      me.sal = b.sal; me.rank = b.rank;
      if (a.work === "civil") { me.civil = true; me.sal = Math.round(b.sal * 0.95); }
      if (a.work === "free" || a.work === "ceo") { me.free = true; me.rank = 0; }
      if (a.work === "ceo") { me.ceo = true; me.money += 20; }
      if (a.fam === "married" || a.fam === "kids") me.married = true;
      if (a.fam === "kids") me.kids = 2; else if (a.fam === "single") me.pets = 1;
      me.house = b.house; me.loan = b.loan; me.repay = Math.ceil(b.loan / LOAN_TIMES);
      if (ph === 4 && a.ret === "retired") { me.retired = true; me.sal = Math.round(me.sal * 0.4) + 5; me.money += me.sal; }
    }
  }
  // ---- 人物タイプ：くじで 3枚（部屋・回・名前で きまる）→ 1つ えらぶ → 学歴などは ゲームが きめる
  const hashStr = t => { let h = 2166136261; for (const ch of String(t)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
  function drawTypes(room, name) {
    const r = rng(hashStr(room.id + "|" + (room.no || 1) + "|" + name)), ids = ARCHETYPES.map((_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return ids.slice(0, 3);
  }
  const wpick = (r, w) => { const ks = Object.keys(w), tot = ks.reduce((a, k) => a + w[k], 0); let x = r() * tot; for (const k of ks) { x -= w[k]; if (x < 0) return k; } return ks[0]; };
  const pointsOf = me => { const m0 = me.money - me.loan + (me.house >= 0 ? HOUSES[me.house].v : 0); const h = me.fun + me.kids * 3 + me.pets + (me.married ? 3 : 0) + me.hobbies.length + (me.house >= 0 ? 2 : 0);
    return (m0 < 0 ? Math.round(m0 * 1.2) : m0) + (h + me.fame) * 10; };
  const blank = () => ({ money: 10, sal: 0, job: null, edu: 0, study: 0, skill: 0, free: false, civil: false, ceo: false, mgr: 0, married: false, kids: 0, pets: 0, house: -1, loan: 0, repay: 0, hobbies: [], fun: 0, rank: 0, fame: 0, retired: false });
  const TARGET = {};
  const targetOf = ph => TARGET[ph] ?? (TARGET[ph] = (() => { const me = blank(); applyPreset(me, ph, { edu: 3, type: "bal", work: "company", fam: "married", ret: "retired" }, rng(7)); return pointsOf(me); })());
  const COMP = { 2: 60, 3: 120, 4: 150 };     // 学歴が ひくい ほど 少し お金を たして、のびしろの 差を うめる
  function applyType(me, ph, t, r) {
    const T = ARCHETYPES[t] || ARCHETYPES[0];
    const edu = +wpick(r, Object.fromEntries(T.edu.map((w, i) => [i, w])));
    const a = { edu, type: "bal", work: wpick(r, T.work), fam: wpick(r, T.fam), ret: r() < T.ret ? "retired" : "active" };
    applyPreset(me, ph, a, r);
    const tl = T.tilt || {};
    me.study = Math.max(0, me.study + (tl.study || 0)); me.skill = Math.max(0, me.skill + (tl.skill || 0));
    me.fun = Math.max(0, me.fun + (tl.fun || 0)); me.fame = Math.max(0, me.fame + (tl.fame || 0));
    if (tl.hob) { const more = HOBBIES.map((_, i) => i).filter(i => !me.hobbies.includes(i)); me.hobbies = tl.hob > 0 ? [...me.hobbies, ...more.slice(0, tl.hob)] : me.hobbies.slice(0, Math.max(0, me.hobbies.length + tl.hob)); }
    if (ph >= 3 && T.home) { me.house = +wpick(r, Object.fromEntries(T.home.map((w, i) => [i, w]))); me.loan = 0; me.repay = 0; }
    if (ph >= 3 && T.jobs.length) { const pool = poolFor(me).filter(j => T.jobs.includes(j.lad)); if (pool.length && !me.retired) me.job = pool[Math.floor(r() * pool.length)]; else if (pool.length) me.job = pool[0]; }
    // はじめの ポイントを そろえる（老後の 引退組は 給料が ない ぶん 少し たす）。
    // 高い 家を もって はじまると その ぶん お金が 大きく マイナスに なるので、お金が 少なすぎる ときは 家を 1つずつ 小さく する
    const fit = () => targetOf(ph) - pointsOf(me) + (3 - edu) * (COMP[ph] || 0) + (ph === 4 && me.retired ? 400 : 0);
    while (me.house > 0 && me.money + fit() < 60) me.house--;
    me.money += fit();
    me.typ = t;
    const fam = me.kids ? `子ども ${me.kids}人` : me.married ? "夫婦" : "ひとり";
    me.intro = `${EDU[edu]}・` + (me.retired ? "年金ぐらし" : me.job ? `${me.civil ? "公務員の " : me.free ? (me.ceo ? "社長の " : "フリーの ") : ""}${me.job.n}` : "しごとを さがし中") + `・${fam}` + (me.house >= 0 ? `・${HOUSES[me.house].n}` : "・実家ぐらし");
  }
  function startAs(me, ph, su, seed, k) {
    if (su && su.mode === "save" && su.data && +su.data.phase === ph - 1) { loadSave(me, su.data); me.from = "save"; return; }
    const r = rng((seed + k * 977 + 31) >>> 0);
    if (su && su.mode === "preset" && su.a) { applyPreset(me, ph, su.a, r); me.from = "preset"; return; }
    const t = su && su.mode === "type" ? +su.t : Math.floor(r() * ARCHETYPES.length);       // えらばなかった 人と ロボは くじ
    if (ARCHETYPES.length) { applyType(me, ph, t, r); me.from = "type"; }
    else { applyPreset(me, ph, robotAnswers(r), r); me.from = "preset"; }
  }
  // つぎの 期に もっていく セーブ
  function saveOf(st, p) {
    const me = st.P[p], d = { phase: st.phase };
    for (const k of SAVE_KEYS) d[k] = me[k];
    // 友だちとの 貸し借りは 期の おわりで 精算（つぎの 期には もちこさない）
    const owe = (me.debts || []).reduce((a, x) => a + x.left, 0), lent = st.players.reduce((a, x) => a + (st.P[x].debts || []).filter(y => y.to === p).reduce((b, y) => b + y.left, 0), 0);
    d.money = me.money + (me.nest || 0) - owe + lent;
    d.hist = [...(me.hist || []).filter(h => h.ph < st.phase), { ph: st.phase, place: st.over ? st.over.ranks.indexOf(p) + 1 : 0, grow: st.over ? st.over.grow[p] : 0, total: st.score[p].total }];
    return d;
  }

  // 版 5 で 2期いこうを 設定から はじめる 人：公務員は 公共の 仕事に、しごとが ある 人は スキルの 半分が その 職種の スキル
  function v5Start(me, k) {
    if (me.civil) {
      me.civil = false;
      if (me.job && me.job.c !== "pub") { const pubs = JOBS.filter(j => j.c === "pub" && canApply(me, j)); if (pubs.length) me.job = pubs[hashStr(me.name + "|" + k) % pubs.length]; }
    }
    if (me.job && me.job.c && !me.retired) { const mv = Math.floor(me.skill / 2); me.skill -= mv; me.sk[me.job.c] = (me.sk[me.job.c] || 0) + mv; }
  }
  // ---------------------------------------------------------------- ルール（手を はじめから 並べなおす）
  function lifeState(room) {
    const ph = phaseOf(room), BOARD = BOARDS[ph].nodes;
    // ルールの 版 3：学問＝入れるか・スキル＝給料と 出世・名声＝声が かかる・幸福度＝遊びと 旅行・趣味の 数・誕生日会（前から つづいて いる 回は 前の まま）
    const NEW = +((room.opts || {}).rv) >= 3;
    // ルールの 版 4：独立の 道の 共同経営は 通っても 発動・オークションで 買えなくても ほかの 手・入札は 家を 売った 分と 銀行ローンまで
    const V4 = +((room.opts || {}).rv) >= 4;
    // ルールの 版 5：スキルは フリー（どこでも 使える 土台）＋ 職種ごと。給料は 仕事の 中央値 ×（スキルで ±%）。職種ごとに 昇給・減給・出世の しやすさ。公務員は 仕事
    const V5 = +((room.opts || {}).rv) >= 5;
    // ルールの 版 6：早押しは 止まった 人と 同じか 年下の 年齢帯だけ・最下位の 人は 給料日に がんばれボーナス
    const V6 = +((room.opts || {}).rv) >= 6;
    const players = room.players.map(p => p.name), n = players.length, seed = room.seed || 1;
    const info = Object.fromEntries(room.players.map(p => [p.name, p]));
    const used = new Set(Object.values(room.chars || {}).map(Number));
    const freeChars = Array.from({ length: 20 }, (_, i) => i).filter(i => !used.has(i));
    const P = {};
    players.forEach((p, k) => {
      const c = (room.chars || {})[p];
      P[p] = { name: p, chr: c !== undefined ? +c : freeChars.length ? freeChars.shift() : k, pos: 0, money: 10, sal: 0, job: null, edu: 0, study: 0, skill: 0,
               free: false, civil: false, ceo: false, mgr: 0, married: false, kids: 0, pets: 0, house: -1, loan: 0, repay: 0, hobbies: [], fun: 0, rank: 0, play: 0, skip: 0, repeat: 0,
               branch: {}, done: false, place: 0, goal: "", age: info[p].age, cpu: !!info[p].cpu, bonus: 0, retired: false, hist: [], from: "", fame: 0 };
      if (ph > 1) startAs(P[p], ph, (room.setup || {})[p], seed, k);
      P[p].sk = { ...(P[p].sk || {}) };
      if (V5 && ph > 1 && P[p].from !== "save") v5Start(P[p], k);
    });
    // 順位＝お金（持っている お金＋家の 値段−ローン。借金は 1.2倍）＋ 幸福度（1ポイント＝10万円ぶん）
    const happy = me => me.fun + me.kids * 3 + me.pets + (me.married ? 3 : 0) + me.hobbies.length + (me.house >= 0 ? 2 : 0);
    const score = p => {
      const me = P[p];
      const m0 = me.money + (me.nest || 0) - me.loan - (me.sch || 0) + hValue(me) - debtLeft(me) + lentLeft(p);
      const money = m0 < 0 ? Math.round(m0 * 1.2) : m0, h = happy(me);
      return { money, happy: h, fame: me.fame, total: money + (h + me.fame) * 10 };
    };
    const base = Object.fromEntries(players.map(p => [p, score(p).total]));     // この 期の はじめの ポイント（期の 順位は ここからの のび）
    const base3 = Object.fromEntries(players.map(p => [p, score(p)]));         // うちわけ（期の おわりの ふり返り用）
    const order = [];
    let turn = players[0], pend = null, ev = [], evN = 0;
    const others = p => players.filter(q => q !== p);
    let spins = 0;
    const skipQ = [];                                   // 1回 休みの お知らせ（その手の 結果の あとに 出す）
    const flushSkip = () => { while (skipQ.length) ev.push({ n: ++evN, by: skipQ.shift(), k: "skip", delta: {}, msg: "留年中… 1回 休み", path: [] }); };
    const nextTurn = () => {
      if (order.length === n) { turn = null; return; }
      let i = players.indexOf(turn);
      for (let guard = 0; guard < n * 3; guard++) {
        for (let k = 1; k <= n; k++) {
          const q = players[(i + k) % n];
          if (P[q].done) continue;
          if (P[q].skip > 0 && order.length < n - 1) { P[q].skip--; skipQ.push(q); i = players.indexOf(q); break; }
          turn = q; return;
        }
      }
    };
    // 景気：3周ごとに かわる（好景気・ふつう・不景気）。全員 同じ
    const ECON = [{ k: "down", n: "不景気", e: "☁️", m: 0.8 }, { k: "flat", n: "ふつう", e: "🌤️", m: 1 }, { k: "up", n: "好景気", e: "📈", m: 1.2 }];
    const HMUL = { up: 1.2, flat: 1, down: 0.8 };
    function hMul() { try { return HMUL[econAt().k] || 1; } catch (e) { return 1; } }      // はじめ（econAt が できる 前）は 1
    const hPrice = i => Math.round(HOUSES[i].p * hMul());
    function hValue(me) { return me.house >= 0 && !HOUSES[me.house].rent ? Math.round(HOUSES[me.house].v * hMul() * (1 + 0.1 * (me.reno || 0)) * (me.co ? 0.5 : 1)) : 0; }
    const econAt = () => { const idx = Math.floor(spins / Math.max(1, n) / 3); if (!idx) return ECON[1]; const r = rnd(seed, idx, 77); return r < 0.33 ? ECON[0] : r < 0.66 ? ECON[1] : ECON[2]; };
    const usedQ = new Set();
    // 版 6：早押しが できるのは、問題の 年齢帯と 同じか 年下の 人だけ（子どもの 問題を 大人が 先に とらない）
    const TIERS = ["幼", "小", "中", "大"];
    const tierOf = q => window.LIFE_QUIZ_TIER(P[q].cpu ? 10 : P[q].age);
    const canFast = (q, pd) => !pd.tier || TIERS.indexOf(tierOf(q)) <= TIERS.indexOf(pd.tier);
    const quizFor = (p, mi) => {
      const age = P[p].cpu ? 10 : P[p].age;
      const qz = window.LIFE_QUIZ_MAKE(age, rng((seed + mi * 7919 + 555) >>> 0), usedQ);
      usedQ.add(qz.key);
      return qz;
    };
    const titleTag = me => { const t = titleOf(me) || (me.free ? "フリー" : ""); return t && t !== me.job.n ? `（${t}）` : ""; };
    const jobName = me => (me.free ? "フリーランスの " : me.civil ? "公務員の " : "") + me.job.n;
    const pickJobs = (mi, salt, pool, k) => pool.map((_, i) => i).sort((a, b) => rnd(seed, mi, salt + a) - rnd(seed, mi, salt + b)).slice(0, k).map(i => pool[i]);
    // ---- スキル（版 5）：me.skill＝フリースキル（どの 職種でも 土台）・me.sk[職種]＝その 職種で 身に ついた スキル
    const skC = (me, c) => c ? ((me.sk || {})[c] || 0) : 0;
    const curC = me => me.job && !me.retired ? me.job.c || "" : "";
    const effSk = (me, c) => V5 ? me.skill + skC(me, c === undefined ? curC(me) : c) : me.skill;      // つかう スキル＝フリー＋（今の）職種
    const topC = me => { let best = curC(me), b = skC(me, best); for (const c of Object.keys(me.sk || {})) if (me.sk[c] > b) { b = me.sk[c]; best = c; } return best; };   // 同点なら 今の 職種
    const topSk = me => effSk(me, topC(me));                                                            // フリー＋いちばん 高い 職種
    // スキルが ふえる：しごとを して いれば 今の 職種に（版 5）、そうで なければ フリー
    const gainSk = (me, n) => { const c = V5 && curC(me); if (c) me.sk[c] = skC(me, c) + n; else me.skill += n; };
    const catName = c => CATS[c] ? `${CATS[c].e}${CATS[c].n}` : "";
    // 求人カードの 見せ方（版 5）：職種の ラベル・大きな 給料・小さな 内わけ
    const chipOf = j => V5 && CATS[j.c] ? { c: j.c, e: CATS[j.c].e, n: CATS[j.c].n } : null;
    const bigSal = (me, s) => `給料 ${s}${U}` + (me.sal && me.job ? (s > me.sal ? ` ▲+${s - me.sal}` : s < me.sal ? ` ▼−${me.sal - s}` : "") : "");
    const skText = me => V5 && curC(me) ? `フリー ${me.skill}＋${CATS[curC(me)].n} ${skC(me, curC(me))}` : `${me.skill}`;
    const SK_BASE = 3, SK_PCT = 0.06;           // 版 5：スキル 3 で 中央値。1 ちがう ごとに ±6%
    const skPct = (me, j) => Math.round((effSk(me, j.c) - SK_BASE) * SK_PCT * 100);
    const salFor = (me, j) => V5 ? Math.max(5, Math.round(j.s * (1 + skPct(me, j) / 100) * (me.free ? 0.7 : 1)))
                                 : Math.round((j.s + (me.edu >= 4 ? 9 : me.edu === 3 ? 4 : me.edu === 2 ? 2 : 0) + me.skill * 3) * (me.free ? 0.7 : me.civil ? 0.9 : 1));
    const poolOf = me => JOBS.filter(j => (V5 || !j.v5) && canApply(me, j));
    const skMe = me => V5 ? { ...me, skill: effSk(me) } : me;                   // ゴール・チャンスカードの スキルは フリー＋今の 職種
    const civilRate = me => Math.max(15, Math.min(90, 40 + (me.study - 10) * 3 + me.edu * 5));   // 公務員試験（版 5）：学問と 学歴
    const stableJob = me => me.civil || (V5 && curC(me) === "pub");              // 公務員（版 5 は 公共・法律の 仕事）：景気に 左右されない
    // 共同経営：相手の 学問（高い ほう）と スキル（半分）を 業務に 生かせる（版 5：相手は フリー＋いちばん 高い 職種）
    const pStudy = me => me.partner && P[me.partner.q] ? Math.max(me.study, P[me.partner.q].study) : me.study;
    const pSkill = me => effSk(me) + (me.partner && P[me.partner.q] ? Math.floor(topSk(P[me.partner.q]) / 2) : 0);
    const chance = (me, base) => Math.max(0.05, Math.min(0.92, base + pStudy(me) * 0.015));            // 学問 → 成功する 確率
    const reward = (me, base, per = 0.08) => Math.round(base * (1 + pSkill(me) * per) + me.fame * 3);     // スキル → 成功した ときの 大きさ（名声で お客さんも）
    const pct = x => Math.round(x * 100);
    const RATES = [0, 3, 5, 8, 10, 15];
    function debtLeft(me) { return (me.debts || []).reduce((a, x) => a + x.left, 0); }                    // 友だちへの のこりの 返済（score より 前に 使うので function）
    function lentLeft(q) { return players.reduce((a, x) => a + (P[x].debts || []).filter(d => d.to === q).reduce((b, d) => b + d.left, 0), 0); }   // 友だちに 貸して いる のこり
    // 共同経営の 契約が まだ つづいて いるか（しごとが かわったら おわり）
    function checkPartner(p, say) {
      const me = P[p];
      if (me.partner && (!me.job || me.job.n !== me.partner.job || me.retired)) { const q = me.partner.q; me.partner = null; if (say) say(`転職したので、${q} さんとの 共同経営の 契約は ここで 終了`); }
    }
    // 会社の もうけ／損：共同経営なら 契約の ％を 相手と わける（損も 同じ わりあいで 相手が 負担）
    function biz(p, d, out, say) {
      const me = P[p]; checkPartner(p, say);
      const addTo = (w, x) => { P[w].money += x; out.delta[w] = (out.delta[w] || 0) + x; };
      if (!me.partner || !d) { addTo(p, d); return; }
      const sh = Math.round(d * me.partner.rate / 100);
      addTo(me.partner.q, sh); addTo(p, d - sh);
      if (sh) say(`（共同経営：${me.partner.q} さんが ${d > 0 ? `${sh}${U} うけとる` : `${-sh}${U} 負担`}）`);
    }
    const sgn = x => (x >= 0 ? "+" : "−") + Math.abs(x);
    const jobOpt = (me, j) => { const s = salFor(me, j), r = offerRate(me, j, NEW);
      const why = NEW ? `（学問 ${sgn((me.study - j.need) * 4)}・学歴 ${sgn((me.edu - j.edu) * 4)}）` : "";
      if (V5) { const pc = skPct(me, j);
        return { l: `${j.e} ${j.n}`, chip: chipOf(j), big: bigSal(me, s), sub: `内定率 ${r}%${why}`, more: `ふつう ${j.s}${U}・スキル ${effSk(me, j.c)}で ${pc >= 0 ? "+" : ""}${pc}%`, job: j, s, rate: r }; }
      return { l: `${j.e} ${j.n}`, sub: `給料 ${s}${U}${me.sal ? (s > me.sal ? "（アップ）" : "（ダウン）") : ""}${NEW && me.skill ? `（うち スキル +${me.skill * 3}）` : ""}・内定率 ${r}%${why}`, job: j, s, rate: r }; };
    const loanLimit = me => me.job ? me.sal * LOAN_X : 0;
    const bankLeft = me => Math.max(0, loanLimit(me) - me.loan);
    // 学生（1期で しごとが ない 人）の 学費は 奨学金（あとで 給料から かえす）
    const tuition = (p, amt, out) => { const me = P[p]; if (ph !== 1 || me.job || amt <= 0) return false; me.sch = (me.sch || 0) + amt; out.sch = (out.sch || 0) + amt; return true; };
    // その えらびで 出て いく お金（ギャンブル・投資）
    const costOf = (pd, j) => { const o = pd.opts[j] || {};
      switch (pd.kind) { case "casino": case "lottery": return o.co ? 0 : o.b || 0; case "casino2": return j === 0 ? pd.b2 : 0;
        case "horse": return o.i !== undefined ? 10 : 0; case "invest2": case "invest": return o.b || 0;
        case "trip": return j === 0 ? pd.cost || 0 : 0; case "hobbyhow": return j === 0 ? pd.cost || 0 : 0;
        case "hobby": return o.h !== undefined ? BOARD[pd.node].v || 0 : 0; default: return 0; } };       // 銀行で あと いくら 借りられるか（家・ギャンブル・投資の 借金 ぜんぶで 共通）
    function applyFx(p, r, out, isBiz) {       // isBiz：しごとや チャンスの お金（共同経営なら 相手と わける）
      const me = P[p], tail = [];
      if (r.m) { if (isBiz && me.partner) biz(p, r.m, out, t => tail.push(t)); else { me.money += r.m; out.delta[p] = (out.delta[p] || 0) + r.m; } }
      if (r.f) me.fun = Math.max(0, me.fun + r.f);
      if (r.k) me.study += r.k;
      if (r.sk) gainSk(me, r.sk);
      if (r.pet) me.pets += r.pet;
      if (r.fa) me.fame = Math.max(0, me.fame + r.fa);
      out.msg = (out.msg ? out.msg + "／" : "") + (r.msg || "") + tail.join("");
    }
    function land(p, node, mi, out) {
      const me = P[p], v = node.v;
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      const say = t => { out.msg = (out.msg ? out.msg + "／" : "") + t; };
      switch (node.t) {
        case "money":
          if (v < 0 && /学費|教科書/.test(node.l) && tuition(p, -v, out)) { say(`${node.x.replace(/ −\d+万円/, "")}（🎓 奨学金で はらった・のこり ${me.sch}${U}）`); out.tip = "shogaku"; break; }
          add(p, v); say(node.x); if (node.l === "奨学金") out.tip = "shogaku"; if (node.l === "年金") out.tip = "nenkin"; break;
        case "fun":
          if (NEW && /部活|合宿/.test(node.l)) {           // 部活は スキルが 身につく
            if (v[0]) add(p, -v[0]); me.skill++; say(`${node.l}！ スキル+1（スキル ${me.skill}）${v[0] ? `・−${v[0]}${U}` : ""}`); break;
          }
          const fv = NEW && node.l === "サークル" ? [v[0], 1] : v;   // サークルは 遊び（たのしさ+1）
          if (fv[0] >= 5 && others(p).length) {       // お金の かかる あそび・旅行は 友だちを さそえる（行く 人で わりかん）
            const cost = fv[0] * 2;
            pend = { kind: "trip", p, node: node.id, cost, f: fv[1], hob: NEW && /趣味/.test(node.x) ? me.hobbies.length : 0, ask: `${node.l}！（${cost}${U}・たのしさ+${fv[1]}）どうする？`,
                     opts: [{ l: "🧳 ひとりで 行く", sub: `${cost}${U}` }, { l: "👫 友だちを さそう", sub: `行く 人で わりかん（2人なら ${Math.ceil(cost / 2)}${U}ずつ）。たのしさは みんな +${fv[1]}` }] };
            say(node.l + "！"); return true;
          }
          if (fv[0]) add(p, -fv[0]); me.fun += fv[1]; say(node.x);
          if (!me.job && fv[1] >= 3) { me.play++; say(`たのしすぎて あそび+1（あそび ${me.play}）`); } break;
        case "promo": {
          // 進級チェック：あそびが 学問より 多すぎると 留年
          // あそびが 学問の 半分より 多いと 留年の きけん（多いほど 高い）
          const over = me.play - me.study / 2, risk = Math.min(0.8, over * 0.3);
          if (over <= 0 || rnd(seed, mi, 41) >= risk) { say(`進級できた！（学問 ${me.study}・あそび ${me.play}）`); me.play = Math.max(0, me.play - 2); break; }
          pend = { kind: "ryunen", p, node: node.id, opts: [{ l: "📚 留年して つづける", sub: `学費 −${v}${U}・1回 休み` }, { l: "🚪 退学して はたらく", sub: "学校を やめて しごとを はじめる" }] };
          out.tip = "ryunen"; say(`あそびすぎて 留年… （学問 ${me.study}・あそび ${me.play}・留年の きけん ${Math.round(risk * 100)}%）`); return true;
        }
        case "keiki": {
          const ec = econAt(); out.tip = "keiki";
          if (me.retired) { add(p, 3); say(`${ec.e}${ec.n}。年金ぐらしは 景気の えいきょうを うけにくい +3${U}`); break; }
          if (!me.job) { add(p, ec.k === "up" ? 3 : 0); say(`いまは ${ec.e}${ec.n}。まだ はたらいて いないので ${ec.k === "up" ? `おこづかい +3${U}` : "えいきょう なし"}`); break; }
          if (stableJob(me)) { add(p, 5); say(`${ec.e}${ec.n}。公務員は あんてい：ボーナス +5${U}`); break; }
          if (V5 && !me.free) {               // 版 5：昇給・減給は 仕事ごとの わりあい（上昇率・減少率）、倒産は 減少率が 高い 職種ほど おきやすい
            const j = me.job, upP = j.up || 0.08, dnP = j.down || 0.05;
            if (ec.k === "up") { const up = Math.max(1, Math.round(me.sal * upP / 2)); me.sal += up; add(p, 20); say(`${ec.e}好景気！ 昇給 +${up}${U}（給料 ${me.sal}${U}）・ボーナス +20${U}`); break; }
            if (ec.k === "flat") { add(p, 5); say(`${ec.e}景気は ふつう。ボーナス +5${U}`); break; }
            if (rnd(seed, mi, 31) < Math.min(0.35, dnP * 2.5 + (me.ceo ? 0.1 : 0))) {
              const jobs = pickJobs(mi, 90, poolOf(me).filter(x => x.n !== j.n), 3);
              pend = { kind: "rehire", p, node: node.id, opts: jobs.map(x => { const s2 = Math.round(salFor(me, x) * 0.85); return { l: `${x.e} ${x.n}`, chip: chipOf(x), big: bigSal(me, s2), sub: "再就職は ちょっと 下がる", job: x, s: s2 }; }) };
              say(`${ec.e}不景気で 会社が 倒産… あたらしい しごとを さがそう`); out.tip = "tousan"; return true;
            }
            const down = Math.max(1, Math.round(me.sal * dnP));
            if ((me.rank || 0) > 0 && titleOf(me)) {
              const lad = ladderOf(me); me.rank--; me.sal = Math.max(8, me.sal - down);
              say(`${ec.e}不景気で 業績悪化… ${lad[me.rank + 1]} → ${lad[me.rank]} に 降格、給料 −${down}${U}（${j.n}は 不景気で −${Math.round(dnP * 100)}%・給料 ${me.sal}${U}）`); break;
            }
            me.sal = Math.max(8, me.sal - down); say(`${ec.e}不景気で 減給… −${down}${U}（${j.n}は −${Math.round(dnP * 100)}%・給料 ${me.sal}${U}）`); break;
          }
          if (ec.k === "up") { if (me.free) { add(p, 40); say(`${ec.e}好景気！ 仕事が どんどん くる +40${U}`); } else { me.sal += 5; add(p, 20); say(`${ec.e}好景気！ 昇給 +5${U}（給料 ${me.sal}${U}）・ボーナス +20${U}`); } break; }
          if (ec.k === "flat") { add(p, 5); say(`${ec.e}景気は ふつう。ボーナス +5${U}`); break; }
          // 不景気
          if (me.free) { add(p, -20); say(`${ec.e}不景気… 仕事が へった −20${U}`); break; }
          if (rnd(seed, mi, 31) < (me.ceo ? 0.35 : 0.25)) {
            const jobs = pickJobs(mi, 90, poolOf(me).filter(j => j.n !== me.job.n), 3);
            pend = { kind: "rehire", p, node: node.id, opts: jobs.map(j => { const s2 = Math.round(salFor(me, j) * 0.85); return { l: `${j.e} ${j.n}`, sub: `給料 ${s2}${U}（再就職は ちょっと 下がる）`, job: j, s: s2 }; }) };
            say(`${ec.e}不景気で 会社が 倒産… あたらしい しごとを さがそう`); out.tip = "tousan"; return true;
          }
          if ((me.rank || 0) > 0 && titleOf(me)) {
            const lad = ladderOf(me), down = RAISE[me.rank];
            me.rank--; me.sal = Math.max(8, me.sal - down);
            say(`${ec.e}不景気で 業績悪化… ${lad[me.rank + 1]} → ${lad[me.rank]} に 降格、給料 −${down}${U}（給料 ${me.sal}${U}）`); break;
          }
          me.sal = Math.max(8, Math.round(me.sal * 0.9)); say(`${ec.e}一時的な 経営悪化に より 減給…（給料 ${me.sal}${U}）`); break;
        }
        case "study": me.study += v; say(`${node.x}・止まって ボーナス（通った 分も あわせて 学問 ${me.study}）`); break;
        case "allget": for (const q of others(p)) { add(q, -v); add(p, v); } say(node.x); break;
        case "allpay": for (const q of others(p)) { add(q, v); add(p, -v); } say(node.x); break;
        case "promote": case "mgr": {
          if (me.retired) { add(p, 10); me.fun++; say(`地域の 活動で 表彰された！ +10${U}・たのしさ+1`); break; }
          if (!me.job) { add(p, 5); say(`まだ しごとが ないので おこづかい +5${U}`); break; }
          if (me.free) {                                  // フリーランスは 大きな 提携業務
            const d = Math.round((25 + effSk(me) * 6) * econAt().m); add(p, d); me.sal += 2;
            say(`🤝 大きな 提携業務を もらった！ +${d}${U}・単価アップ（給料 ${me.sal}${U}）`); break;
          }
          if (me.job.n === "見習い" || me.job.n === "新人") { me.sal += 3; say(`がんばりが みとめられて 昇給 +3${U}（給料 ${me.sal}${U}）`); break; }
          const lad = ladderOf(me);
          if ((me.rank || 0) >= lad.length - 1) { add(p, 30); say(`もう いちばん 上の ${lad[lad.length - 1]}！ 特別ボーナス +30${U}`); break; }
          me.rank = (me.rank || 0) + 1;
          if (me.rank >= 3) me.fame++;
          const up = (V5 ? Math.max(2, Math.round(me.sal * (me.job.up || 0.08))) : RAISE[me.rank]) + (node.t === "mgr" ? 3 : 0);     // 版 5：仕事の 上昇率
          me.sal += up; if (node.t === "mgr") me.fun = Math.max(0, me.fun - 1);
          say(`🎉 ${lad[me.rank - 1]} → ${lad[me.rank]} に 昇格！ 給料 +${up}${U}（給料 ${me.sal}${U}）` + (me.rank >= 3 ? "・名声+1" : "") + (node.t === "mgr" ? "・いそがしくて たのしさ−1" : ""));
          break;
        }
        case "hbonus": { const k = me.hobbies.length; add(p, k * v); if (NEW) me.fun += k;              // 版 3：趣味の 数だけ たのしさも
          say(k ? `${node.l}！ 趣味 ${k}つで +${k * v}${U}${NEW ? `・たのしさ+${k}` : ""}` : `${node.l}… 趣味が ないので なにも なし`); break; }
        case "kids": { const k = me.kids; if (k) add(p, -k * v); say(k ? `子どもの 学費 ${k}人分 −${k * v}${U}` : "学費… 子どもが いないので なし"); break; }
        case "retire": {
          if (me.retired) { me.fun += 1; say("のんびり すごす たのしさ+1"); break; }
          const got = me.free ? me.sal * 2 : me.sal * 3; add(p, got);
          me.retired = true; me.sal = me.job ? Math.round(me.sal * 0.4) + 5 : 6;
          say(`退職金 +${got}${U}！ これからは 年金ぐらし（年金 ${me.sal}${U}・給料日に もらえる）`); checkPartner(p, say); out.tip = "taishoku"; break;
        }
        case "sale": {          // 開店セール：お店の しごとの 人は 友だちを よぶ
          const shop = me.job && ["food", "store", "shop", "creator"].includes(me.job.lad);
          if (!shop) { add(p, -3); me.fun++; say("近所の お店で お買い物 −3" + U + "・たのしさ+1"); break; }
          if (me.cpu || !others(p).length) { add(p, 15); say(`${me.job.e} 開店セールで お客さんが いっぱい +15${U}`); break; }
          pend = { node: node.id }; return startNego(p, "shop", { price: 10 }, others(p), out, `${me.job.e} ${p} さんの お店で 開店セール！ 行く？（10${U}で たのしさ+2）`);
        }
        case "vote": {          // 選挙：友だちが 投票
          if (me.cpu || !others(p).length) { me.fame++; say(`${node.l}に 立候補！ 名声+1`); break; }
          pend = { node: node.id }; return startNego(p, "vote", { l: node.l }, others(p), out, `${p} さんが ${node.l}に 立候補！ 投票する？（当選したら 投票した 人に お礼 2${U}）`);
        }
        case "gift": {          // 誕生日会：プレゼント交換
          if (me.cpu || !others(p).length) { me.fun++; say("家族で 誕生日を お祝い たのしさ+1"); break; }
          pend = { node: node.id }; return startNego(p, "gift", {}, others(p), out, NEW ? `${p} さんの 誕生日会！ プレゼントを あげる？（あげた 額は ${p} さんへ。あげた 人も ${p} さんも たのしさ アップ）` : `${p} さんの 誕生日会！ プレゼント交換に 参加する？（出した 額の プレゼントを くじで 交換）`);
        }
        case "home": {          // 家の できごと（家が ない 人は 友だちの 家へ）
          if (me.house < 0 || !HOME_EVENTS.length) { me.fun++; say("友だちの 家で ホームパーティ たのしさ+1（家が あると いろんな ことが おきるよ）"); break; }
          const e = HOME_EVENTS[Math.floor(rnd(seed, mi, 83) * HOME_EVENTS.length)];
          if (e.m) add(p, e.m); if (e.f) me.fun += e.f; if (e.fa) me.fame += e.fa;
          const reno = e.reno && (me.reno || 0) < 3; if (reno) me.reno = (me.reno || 0) + 1;
          say(`🏠 ${HOUSES[me.house].n}で ${e.x}` + (e.m ? ` ${e.m > 0 ? "+" : ""}${e.m}${U}` : "") + (e.f ? `・たのしさ${e.f > 0 ? "+" : ""}${e.f}` : "") + (e.fa ? `・名声+${e.fa}` : "") + (reno ? `・家の 値段が 1わり アップ（いま ${hValue(me)}${U}）` : e.reno ? "（リフォームは もう 3回 した）" : ""));
          break;
        }
        case "health": {
          const sick = rnd(seed, mi, 81) < Math.max(0.15, 0.45 - me.fun * 0.01 - me.hobbies.length * 0.03);
          if (sick) { add(p, -v); say(`体調を くずして 入院… −${v}${U}（たのしく すごすと 病気に なりにくい）`); }
          else { me.fun += 1; say("元気 いっぱい！ たのしさ+1"); }
          break;
        }
        case "hire": {
          const rate = chance(me, 0.4), ok = rnd(seed, mi, 82) < rate;
          const d = ok ? reward(me, 40) : -25; biz(p, d, out, say);
          say(ok ? `いい 仲間が 入って 会社が 成長！ +${d}${U}（成功率 ${pct(rate)}%）` : `うまく いかなかった… 人件費 −25${U}（成功率 ${pct(rate)}%。学問が 高いと 成功しやすい）`); break;
        }
        case "skill": { if (v) add(p, -v); const n2 = node.x.includes("スキル+2") ? 2 : 1;
          if (V5 && node.l === "新人研修") { me.skill += n2; say(`${node.l}！ フリースキル+${n2}（スキル ${skText(me)}）`); break; }   // 新人研修は どこでも 使える
          gainSk(me, n2); say(`${node.l}！ スキル アップ（スキル ${skText(me)}）`); break; }
        case "cert": {
          const ok = rnd(seed, mi, 7) < chance(me, 0.25 + effSk(me) * 0.04);
          if (ok) { gainSk(me, 1); if (me.job) { me.sal += v; say(`${node.l} 合格！ 給料 +${v}${U}（給料 ${me.sal}${U}）`); } else { add(p, v); say(`${node.l} 合格！ +${v}${U}`); } }
          else { add(p, -5); say(`${node.l}は 不合格… 受験料 −5${U}（スキルを みがくと 合格しやすい）`); }
          break;
        }
        case "freework": { const d = Math.round((v * (me.free ? 1.6 : 0.6) + pSkill(me) * 5 + me.fame * 2 + rnd(seed, mi, 8) * 15) * econAt().m); biz(p, d, out, say); say(`${node.l}：+${d}${U}${me.free ? "（フリーランスは 多め）" : ""}（スキル・名声で 上がる。名声で +${me.fame * 2}${U}）`); break; }
        case "fame": { const [fa, f, k, m] = v; me.fame += fa; if (f) me.fun += f; if (k) me.study += k; if (m) add(p, m); say(`🌟 ${node.x}`); break; }
        case "baito": add(p, v); gainSk(me, 1); say(`${node.l} +${v}${U}・スキル+1（スキル ${skText(me)}）`); break;
        case "koen": { const d = 5 + me.fame * 4; biz(p, d, out, say); if (me.fame >= 5 && !NEW) me.fun++; say(`🎤 講演の 依頼！ +${d}${U}（うち 名声で +${me.fame * 4}${U}）`); break; }
        case "baby":
          if (me.married) { me.kids++; for (const q of others(p)) { add(q, -3); add(p, 3); } say(`赤ちゃんが 生まれた！ みんなから お祝い 3${U}ずつ（子ども ${me.kids}人）`); }
          else { me.pets++; me.fun += 2; say("ペットを 家族に むかえた！ たのしさ+2"); }
          break;
        case "pay": say(me.sal ? "給料日！" : "給料日… まだ しごとが ないので なし"); break;
        case "adv": {          // 挑戦：学問で 成功率、スキルと 名声で 成功した ときの もうけ
          if (others(p).length && !me.cpu) {
            pend = { kind: "cf", p, node: node.id, ask: `${node.l}！ どうやって 挑戦する？`, opts: [{ l: "💪 自分だけで 挑戦", sub: `成功率 ${pct(chance(me, me.ceo ? 0.45 : 0.4))}%` },
              { l: "💹 友だちから 出資を 募る（クラウドファンディング）", sub: "集まった お金 50万円ごとに 成功率 +5%（最大 +15%）。成功したら 出資者に 2倍（大成功は 3倍）を 返す。失敗したら 出資金は なくなる" }] };
            say(node.l + "！"); return true;
          }
          doAdv(p, node, mi, out, say, []); break;
        }
        case "offer":
          if (me.retired) { say("引退して いるので 引きぬきは なし"); break; }
          if (V5) {      // 版 5：いちばん 高い 職種の、学歴が 足りて いて 今と 同じか 1つ 上の ランクの 仕事。給料は ふつうの 3わり増し（スキルで ±）
            const c = topC(me), sk = topSk(me);
            if (!me.job || sk < 3) { say(me.job ? `声は かからなかった…（スキル ${sk}／3いじょう 必要）` : "まだ しごとが ないので 声は かからない"); break; }
            const rkNow = me.job.rk || 1, pool = JOBS.filter(j => j.c === c && j.n !== me.job.n && j.edu <= me.edu && j.rk >= rkNow);
            const ups = pool.filter(j => j.rk > rkNow).map(j => j.rk), nextRk = ups.length ? Math.min(...ups) : rkNow;
            const jobs = pool.filter(j => j.rk === rkNow || j.rk === nextRk).sort((a, b) => a.s - b.s);
            if (!jobs.length) { say(`声は かからなかった…（${catName(c)}で 同じか 少し 上の しごとが ない）`); break; }
            pend = { kind: "offer", p, node: node.id, opts: [...jobs.map(j => { const pc = skPct(me, j), s = Math.max(5, Math.round(j.s * 1.3 * (1 + pc / 100) * (me.free ? 0.7 : 1))) + me.fame * 2;
              return { l: `${j.e} ${j.n} に うつる`, chip: chipOf(j), big: bigSal(me, s), more: `ふつう ${j.s}${U}の 3わり増し・スキル ${effSk(me, j.c)}で ${pc >= 0 ? "+" : ""}${pc}%・名声で +${me.fame * 2}${U}`, job: j, s }; }),
              { l: "いまの しごとを つづける", sub: `給料 ${me.sal}${U}` }] };
            say(`${catName(c)}の スキル ${sk} が みとめられて 引きぬきの 話が きた！`); return true;
          }
          if (!me.job || me.skill < 3) { say(me.job ? `声は かからなかった…（スキル ${me.skill}／3いじょう 必要）` : "まだ しごとが ないので 声は かからない"); break; }
          { const jobs = pickJobs(mi, 60, JOBS.filter(j => !j.v5 && j.n !== me.job.n && (j.lic ? j.edu <= me.edu : j.edu <= me.edu + 1)), 2);
            // 版 3：上のせは 少なめ（2）＋ 名声×2（給料の 土台は スキル）。前は スキル×3 も 上のせ して いて 破格だった
            const boost = NEW ? 2 + me.fame * 2 : 4 + me.skill * 3 + me.fame;
            pend = { kind: "offer", p, node: node.id, opts: [...jobs.map(j => { const s = Math.max(salFor(me, j), me.sal) + boost; return { l: `${j.e} ${j.n} に うつる`, sub: NEW ? `給料 ${s}${U}（いまより +${s - me.sal}${U}。うち 名声で +${me.fame * 2}${U}）` : `給料 ${s}${U}（いい 条件！）`, job: j, s }; }), { l: "いまの しごとを つづける", sub: `給料 ${me.sal}${U}` }] };
            say(`スキル ${me.skill} が みとめられて 引きぬきの 話が きた！`); return true; }
        case "start": case "goal": case "auto": break;
        case "chance": {
          const c = CARDS[Math.floor(rnd(seed, mi, 51) * CARDS.length)];
          if (c.opts) { pend = { kind: "chance", p, node: node.id, card: CARDS.indexOf(c), q: c.x, opts: c.opts.map(o => ({ l: o.l, sub: o.sub })) }; say(`🃏 チャンスカード「${c.t}」`); return true; }
          { const before = out.msg; out.msg = ""; applyFx(p, c.fx(skMe(me), rnd(seed, mi, 52)), out, true); out.msg = (before ? before + "／" : "") + `🃏 チャンスカード「${c.t}」：` + out.msg; } break;
        }
        case "jobev": {
          const e = me.job && me.job.ev;
          if (!e) { add(p, 5); say(me.job ? `しごとで ちいさな 成功 +5${U}` : `アルバイトで がんばった +5${U}`); break; }
          applyFx(p, { m: e.m || 0, f: e.f || 0, k: e.k || 0, sk: e.sk || 0, fa: e.fa || 0, msg: `${me.job.e} ${e.x}` + (e.m ? ` +${e.m}${U}` : "") + (e.fa ? `・名声+${e.fa}` : "") }, out, true); break;
        }
        case "rival": case "joint": {
          const rivals = others(p).filter(q => !P[q].done);
          if (!rivals.length) { say("相手が いない… また こんど"); break; }
          if (node.t === "joint") {
            if (!me.job || me.retired) { say("しごとを して いないので 共同経営は できない"); break; }
            if (me.partner) { checkPartner(p, say); if (me.partner) { say(`いまは ${me.partner.q} さんと 共同経営中（${me.partner.rate}%）`); break; } }
            pend = { kind: "joint", p, node: node.id, ask: "共同経営の 相談：だれに 業務を 手伝って もらう？（相手の 学問と スキルを 業務に 生かせる。もうけも 損も 決めた ％で わける）", opts: [...rivals.map(q => ({ l: `🤝 ${q} さんと`, sub: V5 ? `学問 ${P[q].study}・スキル ${topSk(P[q])}（フリー ${P[q].skill}${topC(P[q]) ? "＋" + CATS[topC(P[q])].n + " " + skC(P[q], topC(P[q])) : ""}）` : `学問 ${P[q].study}・スキル ${P[q].skill}`, who: q })), { l: "やめておく" }] };
          } else {
            const stat = v[0], nm = { study: "学問", skill: "スキル", fun: "たのしさ", fame: "名声" }[stat], sv = x => stat === "skill" ? effSk(x) : x[stat];
            pend = { kind: "rival", p, node: node.id, opts: rivals.map(q => ({ l: `⚔️ ${q} さん`, sub: `${nm} ${sv(P[q])}（あなたは ${sv(me)}）`, who: q })) };
          }
          say(node.x); return true;
        }
        default: {
          let opts = [], kind = node.t;
          if ((kind === "change" || kind === "job") && me.retired) { say("引退して いるので しごとは えらばない"); return false; }
          if (kind === "job") {
            const n = V5 ? Math.min(10, 6 + Math.floor(me.study / 8)) : Math.min(6, 3 + Math.floor(me.study / 8));           // 学問が 高いほど えらべる 数が ふえる（版 5 は 10まで）
            const jobs = pickJobs(mi, 20, poolOf(me), n).sort((a, b) => b.s - a.s);
            opts = jobs.map(j => jobOpt(me, j));
            if (me.job) opts.push({ l: `いまの しごとを つづける（${me.job.e} ${jobName(me)}）`, sub: `給料 ${me.sal}${U}`, keep: 1 });   // 1期で 決まった しごと（見習い・新人 ふくむ）も つづけられる
          } else if (kind === "change") {
            if (!me.job) { say("まだ しごとが ないので 転職は なし"); return false; }
            const jobs = pickJobs(mi, 80, poolOf(me).filter(j => j.n !== me.job.n), V5 ? 10 : Math.min(5, 3 + Math.floor(me.study / 10)));
            // 版 5：同じ 職種なら 給料は いま いじょう・肩書きも そのまま。ちがう 職種は その 職種の スキルから（肩書きは 1から）
            opts = [...jobs.map(j => { const o = jobOpt(me, j); if (!V5 || !curC(me) || j.c !== curC(me)) return o;
                      const s = Math.max(o.s, me.sal); return { ...o, s, same: 1, big: bigSal(me, s), sub: `内定率 ${o.rate}%`, more: "同じ 職種：給料は いま いじょう・肩書きも そのまま" }; }).sort((a, b) => V5 ? (b.same || 0) - (a.same || 0) || b.s - a.s : 0),
                    { l: "いまの しごとを つづける", sub: `給料 ${me.sal}${U}`, keep: 1 }];
          } else if (kind === "exam") {
            if (examSkip(node, me)) { say(skipText(node, me)); return false; }
            opts = v.map(o => { const r = passRate(o, me), dis = (o.need || 0) > me.edu || (o.base < 100 && has(o, me));
              return { ...o, rate: r, dis, sub: dis ? (has(o, me) ? `もう ${EDU[me.edu]}です` : `${EDU[o.need]}が 必要です`) : (o.base >= 100 ? "" : `いまの 学問 ${me.study}・`) + (o.cost ? `合格したら ${o.cost}${U}（落ちたら ${Math.ceil(o.cost / 4)}${U}）${ph === 1 && !me.job ? "は 奨学金で" : ""}・` : "") + (o.sub || "") }; });
          } else if (kind === "juku") opts = [{ l: `✏️ かよう（${v}${U}）`, sub: "学問+2", j: 1 }, { l: "かよわない" }];
          else if (kind === "marry" && me.married) { say("もう 結婚して いる。家族で なかよく たのしさ+1"); me.fun++; return false; }
          else if (kind === "marry") opts = [{ l: "💍 結婚する", sub: `式 −20${U}・みんなから 5${U}ずつ・たのしさ+5` }, { l: "🙂 まだ しない" }];
          else if (kind === "house") {
            pend = hfundMenu(p, node.id, false);
            say(node.x); return true;
          } else if (kind === "teacher") {
            // 特別講師：ほかの 人（3人に たりなければ 町の 人）を A・B・C に して、だれかは ひみつ
            const pool = others(p).sort((a, b) => rnd(seed, mi, 200 + players.indexOf(a)) - rnd(seed, mi, 200 + players.indexOf(b))).slice(0, 3).map(q => ({ n: q, real: 1 }));
            const TOWN = ["近所の 大学生", "引退した 校長先生", "なぞの 天才少年", "カリスマ塾講師", "となりの おばあちゃん", "図書館の お兄さん"];
            const town = TOWN.map((n, k) => [rnd(seed, mi, 210 + k), n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
            for (let k = 0; pool.length < 3; k++) pool.push({ n: town[k], real: 0, st: Math.max(0, Math.round(me.study + rnd(seed, mi, 220 + k) * 20 - 6)) });
            const cands = pool.map((c, k) => [rnd(seed, mi, 230 + k), c]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
            pend = { kind, p, node: node.id, cands, ask: "🧑‍🏫 特別講師！ A・B・C から 先生を えらぼう（だれかは ひみつ）", opts: cands.map((_, j) => ({ l: `🧑‍🏫 ${"ABC"[j]} 先生`, sub: "だれかな？ 自分より 学問が 高い 先生ほど よく 教わる" })) };
            say(node.x); return true;
          } else if (kind === "hobby") {
            const left = HOBBIES.map((_, i) => i).filter(i => !me.hobbies.includes(i)).sort((a, b) => rnd(seed, mi, 40 + a) - rnd(seed, mi, 40 + b)).slice(0, 3);
            opts = [...left.map(i => ({ l: `${HOBBIES[i].e} ${HOBBIES[i].n}`, sub: `${v}${U}・たのしさ+2`, h: i })), { l: "やめておく" }];
          } else if (kind === "casino") opts = [0, 10, 30, 50, 100].map(b => ({ l: b ? `${b}${U} かける` : "かけない", b, sub: b ? "1〜6：はずれ / 7〜9：2倍 / 10：3倍（平均すると 損）" : "" }));
          else if (kind === "lottery") { opts = [0, 1, 3, 5].map(b => ({ l: b ? `${b}${U} かける` : "やらない", b, sub: b ? "1〜7：はずれ / 8〜9：2倍 / 10：3倍" : "" }));
            if (others(p).length && !me.cpu) opts.push({ l: "👫 みんなで 共同購入（3" + U + "）", co: 1, sub: "友だちも 出し合って まとめて 買う。当たったら 出した 額の わりあいで わける" }); }
          else if (kind === "horse") {
            // レースの 結果は ここで きめて おく（パドック情報は 半分くらい あてに なる）
            const r = Math.floor(rnd(seed, mi, 2) * 10) + 1, win = r <= 4 ? 0 : r <= 7 ? 1 : r <= 9 ? 2 : 3;
            const hint = h => { const t = rnd(seed, mi, 60 + h), truth = t < 0.5, good = truth ? h === win : rnd(seed, mi, 64 + h) < 0.4, L = good ? GAGS.hintGood : rnd(seed, mi, 68 + h) < 0.5 ? GAGS.hintBad : GAGS.hintMid;
              return L ? L[Math.floor(rnd(seed, mi, 72 + h) * L.length)] : ""; };
            opts = [...HORSES.map((h, i) => ({ l: `${h.e} ${h.n}`, sub: `当たれば ${h.o}倍` + (GAGS.hintGood ? `・📋 ${hint(i)}` : ""), i })), { l: "かけない" }];
            pend = { kind, p, node: node.id, opts, win, r, ask: `🏇 競馬場！ 10${U} かけて どの 馬に する？（📋＝パドック情報）` }; say(node.x); return true;
          }
          else if (kind === "invest" && STOCKS.length) opts = [...STOCKS.map((t, s) => ({ l: `${t.e} ${t.n}`, sub: t.d, s })), { l: "💤 寝かせる", sub: "結果は ゴールまで おあずけ。長い 目で 見ると ふえやすい", nest: 1 }, { l: "しない" }];
          else if (kind === "invest") opts = [0, 30, 100].map(b => ({ l: b ? `${b}${U} 投資` : "しない", b, sub: b ? "1〜3：半分に / 4〜7：そのまま / 8〜9：1.5倍 / 10：2.5倍（平均で 少し 増える）" : "" }));
          else if (kind === "quiz") { const qz = quizFor(p, mi); pend = { kind, p, node: node.id, q: qz.q, qkind: qz.kind, ans: qz.ans, reward: v, opts: qz.opts.map(l => ({ l })), gate: gateFor([p, ...others(p)]),
                                                                      tier: qz.tier, why: qz.why || (window.LIFE_QUIZ_WHY || {})[qz.q] || "" }; say("勉強マス！ クイズに こたえてね"); return true; }
          pend = { kind, p, node: node.id, opts };
          say(node.x);
          return true;
        }
      }
      return false;
    }
    // r マス すすむ。給料日は 通っても もらえる（ローンも ここで 返す）。自動の 分かれ道は そのまま、えらぶ 分かれ道・止まる マスで 止まる
    function walk(p, r, out, mi = 0) {
      const me = P[p];
      let cur = me.pos, left = r;
      while (left > 0) {
        const nd = BOARD[cur];
        if (nd.next.length > 1 && me.branch[cur] === undefined && nd.t === "promo") me.branch[cur] = 0;
        if (nd.next.length > 1 && me.branch[cur] === undefined) {
          if (nd.t !== "auto") break;
          me.branch[cur] = nd.v === "retired" ? (me.retired ? 0 : 1) : 0;
        }
        const nx = nd.next.length > 1 ? nd.next[me.branch[cur]] : nd.next[0];
        if (nx === undefined) break;
        cur = nx; left--; out.path.push(cur);
        if (BOARD[cur].t === "study") { me.study++; out.studied = (out.studied || 0) + 1; }
        if (!me.job && ["fun", "hobby", "lottery", "casino"].includes(BOARD[cur].t)) { me.play++; out.played = (out.played || 0) + 1; }
        if (BOARD[cur].t === "pay" && me.sal) {
          const got = stableJob(me) || me.retired ? me.sal : Math.round(me.sal * econAt().m);
          me.money += got; out.delta[p] = (out.delta[p] || 0) + got; out.paid = (out.paid || 0) + got;
          if (me.loan > 0) { const r2 = Math.min(me.loan, me.repay); me.loan -= r2; me.money -= r2; out.delta[p] -= r2; out.repaid = (out.repaid || 0) + r2; }
          if (me.sch > 0) { const r3 = Math.min(me.sch, Math.max(5, Math.round(me.sal * 0.15))); me.sch -= r3; me.money -= r3; out.delta[p] -= r3; out.schPaid = (out.schPaid || 0) + r3; }
          for (const dbt of me.debts || []) if (dbt.left > 0) { const x = Math.min(dbt.left, dbt.per); dbt.left -= x; me.money -= x; out.delta[p] -= x; P[dbt.to].money += x; out.delta[dbt.to] = (out.delta[dbt.to] || 0) + x; out.repf = (out.repf || 0) + x; }
          if (me.debts) me.debts = me.debts.filter(d => d.left > 0);
          if (ph > 1 && (me.house < 0 || HOUSES[me.house].rent)) {           // 賃貸は 家賃（給料の 1わり）、実家は 家に お金を 入れる（家賃より 10${U} 少なく、最低 3${U}）
            const rent = Math.max(2, Math.round(me.sal * 0.1)), pay = me.house < 0 ? Math.max(3, rent - 10) : rent;
            me.money -= pay; out.delta[p] -= pay; if (me.house < 0) out.home = (out.home || 0) + pay; else out.rent = (out.rent || 0) + pay;
          }
        }
        if (V6 && n > 1 && BOARD[cur].t === "pay") {                  // がんばれボーナス：この 期の のびが 最下位で、1位と 30 いじょう はなれて いたら（はなれて いるほど 多く・40まで）
          const g = q => score(q).total - base[q], mine = g(p), top = Math.max(...players.map(g));
          if (players.every(q => q === p || g(q) > mine) && top - mine >= 30) {
            const b = Math.min(40, Math.max(5, Math.round((top - mine) * 0.08)));
            me.money += b; out.delta[p] = (out.delta[p] || 0) + b; out.cheer = (out.cheer || 0) + b;
          }
        }
        // 昇格マスは 通りすぎても 35% で 昇格（会社員・公務員）。版 3：スキルが 高いほど 上がりやすい（20%＋スキル×3%・60%まで）
        if ((BOARD[cur].t === "promote" || BOARD[cur].t === "mgr") && left > 0 && me.job && !me.free && titleOf(me) && (me.rank || 0) < ladderOf(me).length - 1 && rnd(seed, mi, 70 + cur) < (V5 ? Math.min(0.85, (me.job.pro || 0.3) + effSk(me) * 0.015) : NEW ? Math.min(0.6, 0.2 + me.skill * 0.03) : 0.35)) {
          me.rank++; const up = V5 ? Math.max(2, Math.round(me.sal * (me.job.up || 0.08))) : RAISE[me.rank]; me.sal += up; out.promo = (out.promo ? out.promo + "・" : "") + `${ladderOf(me)[me.rank]}に 昇格（+${up}${U}）`;
        }
        if ((BOARD[cur].stop || (V4 && BOARD[cur].jp)) && !examSkip(BOARD[cur], me)) break;
      }
      me.pos = cur;
      return { at: cur, remain: left };
    }
    // のこりを すすむ 前に「通った」きろくを 0に（メッセージが 2回 出ないように）
    const fresh = out => Object.assign(out, { schPaid: 0, paid: 0, repaid: 0, rent: 0, home: 0, repf: 0, studied: 0, promo: "", played: 0, cheer: 0 });
    function arrive(p, res, mi, out) {
      const me = P[p], node = BOARD[res.at];
      if (out.cheer) out.msg = (out.msg ? out.msg + "／" : "") + `📣 がんばれボーナス +${out.cheer}${U}（この 期の 最下位）`;
      if (out.paid) out.msg = (out.msg ? out.msg + "／" : "") + `給料日 +${out.paid}${U}` + (out.repaid ? `（ローン −${out.repaid}${U}）` : "") + (out.schPaid ? `（奨学金 −${out.schPaid}${U}）` : "") + (out.rent ? `（家賃 −${out.rent}${U}）` : "") + (out.home ? `（実家に お金を 入れる −${out.home}${U}）` : "") + (out.repf ? `（友だちに 返す −${out.repf}${U}）` : "");
      if (out.studied && BOARD[res.at].t !== "study") out.msg = (out.msg ? out.msg + "／" : "") + `勉強マスを 通って 学問+${out.studied}`;
      if (out.promo) out.msg = (out.msg ? out.msg + "／" : "") + `通りがけに ${out.promo}！`;
      if (out.played) out.msg = (out.msg ? out.msg + "／" : "") + `あそびマスを 通って あそび+${out.played}`;
      if (node.t === "fork") {
        pend = { kind: "fork", p, node: node.id, remain: res.remain, opts: node.v.map(o => o.goal ? { ...o, sub: `${o.sub}（${goalPreview(skMe(me), o.goal)}）` }
          : V5 && o.fx === "civil" ? { ...o, l: "🏛️ 公務員試験を 受ける", sub: `合格すると 公共・法律の しごと（警察・消防・市役所 など）。落ちたら 会社で がんばる（合格率 ${civilRate(me)}%）` } : { ...o }) };
        out.msg = (out.msg ? out.msg + "／" : "") + `分かれ道！ ${node.x}` + (res.remain ? `（のこり ${res.remain}マス）` : "");
        return false;
      }
      if ((node.t === "fin" || node.t === "goal") && me.nest) {
        const r = Math.floor(rnd(seed, mi, 77) * 10) + 1, m = r <= 2 ? 1 : r <= 7 ? 1.25 : r <= 9 ? 1.4 : 1.6, got = Math.round(me.nest * m);
        out.msg = (out.msg ? out.msg + "／" : "") + `💤 寝かせて いた ${me.nest}${U}が ${got}${U}に（${m}倍）`;
        if (!out.anim) out.anim = { k: "nest", base: me.nest, got, m };
        me.money += got; out.delta[p] = (out.delta[p] || 0) + got; me.nest = 0;
      }
      if ((node.t === "fin" || node.t === "goal") && me.guar && me.guar.length) {
        if (me.money < 0 && me.loan > 0) {
          let owe = Math.min(-me.money, me.loan); const parts = [];
          for (const g of me.guar) { const x = Math.min(g.cap, owe, Math.max(0, P[g.q].money)); if (x > 0) { P[g.q].money -= x; me.money += x; out.delta[g.q] = (out.delta[g.q] || 0) - x; out.delta[p] = (out.delta[p] || 0) + x; owe -= x; parts.push(`${g.q} さん ${x}${U}`); } }
          if (parts.length) out.msg = (out.msg ? out.msg + "／" : "") + `🖋️ ローンが 返せて いない… 保証人の ${parts.join("・")}が 肩代わり`;
        }
        me.guar = [];
      }
      if (node.t === "fin") {
        const ob = FIN_BONUS[order.length] || 0;
        order.push(p); me.done = true; me.place = order.length; me.bonus = ob; me.money += ob; out.delta[p] = (out.delta[p] || 0) + ob;
        out.msg = (out.msg ? out.msg + "／" : "") + `🏁 ${node.l}！ 第${ph}期 クリア ${order.length}ばんめ（ゴール順 +${ob}${U}）`;
        return true;
      }
      if (node.t === "goal") {
        const g = node.v, G = GOALS[g], r = G.b(skMe(me)), ob = GOAL_BONUS[order.length] || 0;
        order.push(p); me.done = true; me.place = order.length; me.goal = g;
        me.bonus = r.m + ob; me.fun += r.f; me.money += me.bonus; out.delta[p] = (out.delta[p] || 0) + me.bonus;
        out.msg = (out.msg ? out.msg + "／" : "") + `${G.e} ${G.n} に ゴール！ ${order.length}ばんめ（ゴール ボーナス +${r.m}${U}${r.f ? `・たのしさ+${r.f}` : ""}・ゴール順 +${ob}${U}）`;
        return true;
      }
      const wait = land(p, node, mi, out);
      // 通りかかって 止まった 共同経営で 何も なかった（しごとが ない・もう 契約中 など）→ のこりを すすむ
      if (!wait && V4 && node.jp && res.remain && !me.done && !me.skip) { out.msg = (out.msg ? out.msg + "／" : "") + `→ のこり ${res.remain}マス すすむ`; return arrive(p, walk(p, res.remain, fresh(out), mi), mi, out); }
      if (wait && pend) pend.remain = res.remain;           // 止まって えらぶ マス：えらんだ あと のこりの 数だけ すすむ
      return !wait;
    }
    function choose(p, i, mi, out) {
      const me = P[p], k = pend.kind, o = pend.opts[i], node = BOARD[pend.node];
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      const spin = salt => Math.floor(rnd(seed, mi, salt) * 10) + 1;
      // ギャンブル・投資で お金が 足りない ときは、先に 借りるか 家を 売るか えらぶ
      const cost = costOf(pend, i);
      if (cost > 0 && !pend.funded && cost > Math.max(0, me.money)) {
        const short = cost - Math.max(0, me.money), lim = bankLeft(me), hv = hValue(me);
        pend = { kind: "gfund", p, node: pend.node, remain: pend.remain, back: pend, bi: i, short, ask: `💸 お金が ${short}${U} 足りない！ どうする？`,
                 opts: [{ l: `🏦 銀行で ${short}${U} 借りる`, sub: !me.job ? "しごとが ないと 銀行は 貸して くれない" : short <= lim ? `ローンに なる（1.1倍を 給料日に 返す）・銀行は あと ${lim}${U}まで` : `銀行は あと ${lim}${U}までしか 貸せない`, m: "bank", dis: !me.job || short > lim },
                        { l: "🤝 友だちに 借りる", sub: "貸して くれる 人を さがす（利息は 友だちが きめる）", m: "friends", dis: !others(p).length },
                        { l: "🏠 家を 売る", sub: hv ? `${hv}${U}で 売れる（ローンを 返した のこりが 手に 入る・アパートへ 引っこし）` : "売れる 家が ない", m: "sell", dis: !hv },
                        { l: "やっぱり やめる", sub: "負けたら 借金だけ のこる… やめるのも 勇気" }] };
        out.msg = `お金が ${short}${U} 足りない…`; return true;
      }
      if ((k === "job" || k === "change") && o.job) {
        const ok = rnd(seed, mi, 23) * 100 < o.rate;
        if (!ok) {
          const rest = pend.opts.filter(x => x !== o);
          out.ok = false;
          if (k === "job" && rest.some(x => x.job)) { out.msg = `💧 ${o.job.e} ${o.job.n} は 不採用…（内定率 ${o.rate}%） → ほかの しごとも 受けられるよ`; pend = { ...pend, opts: rest }; return true; }
          if (k === "job" && !me.job) { me.job = FREETER; me.sal = salFor(me, FREETER); me.rank = 0; out.msg = `💧 ${o.job.n} も 不採用… ${FREETER.e} ${FREETER.n}として はたらく（給料 ${me.sal}${U}）`; pend = null; return false; }
          out.msg = `💧 ${o.job.e} ${o.job.n} は 不採用…（内定率 ${o.rate}%） いまの しごとを つづける`; pend = null; return false;
        }
        out.ok = true;
        me.job = o.job; me.sal = o.s; me.rank = k === "change" ? (V5 ? (o.same ? me.rank || 0 : 0) : Math.max(0, (me.rank || 0) - 1)) : 0;
        out.msg = `🌸 内定！ ${o.job.e} ${jobName(me)}${titleTag(me)}${k === "change" ? "に 転職" : "に なった"}！ 給料 ${me.sal}${U}`;
        checkPartner(p, t => { out.msg += "／" + t; });
      }
      else if (k === "job") out.msg = "いまの しごとを つづける";
      else if (k === "civiljob") {
        if (o.job) { me.job = o.job; me.sal = o.s; me.rank = 0; me.free = false; out.msg = `🏛️ ${o.job.e} ${o.job.n}に なった！ 給料 ${me.sal}${U}`; checkPartner(p, t => { out.msg += "／" + t; }); }
        else out.msg = "公務員には ならず、いまの しごとを つづける";
      }
      else if (k === "rehire") { me.job = o.job; me.sal = o.s; me.rank = Math.max(0, (me.rank || 0) - 2); out.msg = `${o.job.e} ${jobName(me)} に 再就職！${titleTag(me)}給料 ${me.sal}${U}`; checkPartner(p, t => { out.msg += "／" + t; }); }
      else if (k === "ryunen") {
        if (i === 0) { if (!tuition(p, node.v, out)) add(p, -node.v); me.skip = 1; me.repeat++; me.play = 0; out.msg = `留年… 学費 −${node.v}${U}・1回 休み（あそびは リセット）`; }
        else {
          me.branch[node.id] = 1; me.play = 0;
          const uni = node.lane !== undefined && BOARD.findIndex(x => x.l === "大学受験") < node.id;
          me.job = J(uni ? "新人" : "見習い", 0, "🔰"); me.sal = uni ? 13 : 9;
          out.msg = `退学して はたらく ことに した（${uni ? "新人" : "見習い"}・給料 ${me.sal}${U}）`;
        }
      }
      else if (k === "change") out.msg = "いまの しごとを つづける";
      else if (k === "offer") {
        if (o.job) { me.job = o.job; me.sal = o.s; me.rank = k === "offer" ? (me.rank || 0) : Math.max(0, (me.rank || 0) - 1);
          out.msg = `${k === "offer" ? "引きぬかれて " : "転職して "}${o.job.e} ${jobName(me)}${titleTag(me)}に！ 給料 ${me.sal}${U}` + (k === "offer" ? "（肩書きは そのまま）" : ""); checkPartner(p, t => { out.msg += "／" + t; }); }
        else out.msg = "いまの しごとを つづける";
      } else if (k === "juku") {
        if (o.j) { add(p, -node.v); me.study += 2; out.msg = `塾で がんばった！ 学問+2（学問 ${me.study}）`; } else out.msg = "塾には かよわない";
      } else if (k === "marry") {
        if (i === 0 && others(p).length && !me.cpu) { me.married = true; me.fun += 5; add(p, -20); return startNego(p, "wedding", {}, others(p), out, `💐 ${p} さんの 結婚式に 招待された！ 出席して ご祝儀を つつむ？（出席すると たのしさ+2・名声+1）`); }
        if (i === 0) { me.married = true; me.fun += 5; add(p, -20); for (const q of others(p)) { add(q, -5); add(p, 5); } out.msg = `結婚！ おめでとう！ みんなから お祝い 5${U}ずつ`; }
        else out.msg = "まだ 結婚は しない。自分の ペースで！";
      } else if (k === "teacher") {
        const c = pend.cands[i], tst = c.real ? P[c.n].study : c.st, d = tst - me.study;
        const gain = d >= 8 ? 5 : d >= 3 ? 3 : 1, tg = d >= 8 ? 3 : d >= 3 ? 2 : 1;
        me.study += gain; if (c.real) gainSk(P[c.n], tg);
        out.msg = `${"ABC"[i]} 先生は ${c.n}${c.real ? " さん" : ""}（学問 ${tst}）でした！ 学問+${gain}` + (c.real ? `／${c.n} さんは ${tg >= 3 ? "教えがいが あって" : "いっしょに 勉強して"} スキル+${tg}` : "");
      } else if (k === "gfund") {
        const back = pend.back, bi = pend.bi, short = pend.short;
        if (o.m === "bank" && !o.dis) {
          add(p, short); me.loan += Math.ceil(short * LOAN_RATE); me.repay = Math.ceil(me.loan / LOAN_TIMES); out.tip = "loan";
          pend = { ...back, funded: 1 }; const r = choose(p, bi, mi, out); out.msg = `🏦 銀行から ${short}${U} 借りた／` + (out.msg || ""); return r;
        }
        if (o.m === "friends") return startNego(p, "loan", { need: short, lim: bankLeft(me), back, bi }, others(p), out, `💸 ${p} さんが ${short}${U} 足りないって。貸して あげる？（${back.kind === "invest2" ? "投資" : "かけ"}に 使う お金）`);
        if (o.m === "sell") {
          const v = hValue(me), pay = Math.min(me.loan, v), old = me.house;
          add(p, v - pay); me.loan -= pay; me.repay = me.loan ? Math.ceil(me.loan / LOAN_TIMES) : 0;
          if (me.co && P[me.co]) P[me.co].co = null; me.co = null; me.house = 0; me.reno = 0;
          pend = { ...back, funded: 1 }; const r = choose(p, bi, mi, out);
          out.msg = `🏠 ${HOUSES[old].n}を ${v}${U}で 売った${pay ? `（ローン ${pay}${U} 返済）` : ""}・アパートへ／` + (out.msg || ""); return r;
        }
        // やめる：もとの えらびに もどる（足りない えらびは えらべない ように）
        pend = { ...back, opts: back.opts.map((x, j) => costOf(back, j) > Math.max(0, me.money) ? { ...x, dis: true, sub: "お金が 足りない" } : x) };
        out.msg = "やっぱり やめて おく…"; return true;
      } else if (k === "hfund") {
        if (o.m === "bank") { housePick(p, {}); out.msg = me.job ? "🏦 銀行だけで 買う ことに した。家を えらぼう" : "お金だけで 買える 家を えらぼう"; return true; }
        if (o.m === "friends") return startNego(p, "loan", { pre: 1, need: 5000, lim: bankLeft(me) }, others(p), out, `🏠 ${p} さんが 家を 買う お金を さがして いる。いくら 貸せる？`);
        if (o.m === "guar") return startNego(p, "guar", { pre: 1, need: 0, lim: bankLeft(me) }, others(p), out, `🖋️ ${p} さんが 家の ローンの 保証人を さがして いる（保証人の 上限の 分だけ 銀行が 多く 貸して くれる。ゴールで 返せて いなければ 肩代わり）`);
        if (o.m === "share") { housePick(p, { share: 1 }); out.msg = "🏘️ 共同で 買う 家を えらぼう"; return true; }
        if (o.m === "auction") { const i = aucHouse(me); return startNego(p, "auction", { house: i, start: aucStart(i), top: 0, by: "", bids: 0, log: [] }, others(p), out, `🔨 ${HOUSES[i].e} ${HOUSES[i].n}の オークション！ ${aucStart(i)}${U}から（${V4 ? "家を 売った 分と 銀行ローンも 使える" : "現金だけ"}）`); }
        out.msg = me.house >= 0 ? "いまの 家に すみつづける" : ph > 1 ? "まだ 実家ぐらし" : "家は 買わない";
      } else if (k === "hpick") {
        const f = pend.f || {};
        if (o.i === undefined || o.dis) out.msg = "やっぱり 家は 買わない";
        else if (HOUSES[o.i].rent) buyHouse(p, o.i, [], out);
        else if (f.share) return startNego(p, "share", { house: o.i, price: hPrice(o.i) }, others(p).filter(q => P[q].house < 1), out, `🏘️ ${p} さんが ${HOUSES[o.i].e} ${HOUSES[o.i].n}を いっしょに 買わないかって（${Math.ceil(hPrice(o.i) / 2)}${U}ずつ。2人で 住める）`);
        else { houseFriends(p, o.i, f, out); return true; }
      } else if (k === "hfriend") {
        const offers = (pend.f.offers || []).slice().sort((a, b) => a.rate - b.rate), price = hPrice(pend.house);
        let left = price; const loans = [];
        for (const x of offers.slice(0, o.n || 0)) { const amt = Math.min(x.amt, left); if (amt > 0) { loans.push({ ...x, amt }); left -= amt; } }
        houseSelf(p, pend.house, pend.f, loans, out); out.msg = loans.length ? `友だちから ${price - left}${U} 借りる ことに した` : "友だちからは 借りない"; return true;
      } else if (k === "hself") {
        if (o.self === undefined || o.dis) out.msg = "やっぱり 家は 買わない";
        else buyHouse(p, pend.house, pend.loans, out, o.self, (pend.f || {}).guar);
      } else if (k === "houseloan") {
        if (i === 0) buyHouse(p, pend.house, [], out);
        else if (i === 1) return startNego(p, "loan", { house: pend.house, need: pend.need, lim: pend.lim }, others(p), out, `${HOUSES[pend.house].e} ${HOUSES[pend.house].n}を 買うのに ${pend.need}${U} 足りない`);
        else if (i === 2) return startNego(p, "guar", { house: pend.house, need: pend.need, lim: pend.lim }, others(p), out, `🖋️ ${p} さんが ${HOUSES[pend.house].e} ${HOUSES[pend.house].n}の ローンの 保証人に なって ほしいって（銀行の 上限が あと ${pend.need - pend.lim}${U} 足りない）`);
        else if (i === 3) return startNego(p, "share", { house: pend.house, price: hPrice(pend.house) }, others(p).filter(q => P[q].house < 1), out, `🏘️ ${p} さんが ${HOUSES[pend.house].e} ${HOUSES[pend.house].n}を いっしょに 買わないかって（${Math.ceil(hPrice(pend.house) / 2)}${U}ずつ。2人で 住める）`);
        else out.msg = "やっぱり 家は 買わない";
      } else if (k === "trip") {
        if (i === 0) { add(p, -pend.cost); me.fun += pend.f + (pend.hob || 0); out.msg = `ひとりで ${BOARD[pend.node].l}！ −${pend.cost}${U}・たのしさ+${pend.f}` + (pend.hob ? `（趣味 ${pend.hob}つで さらに +${pend.hob}）` : ""); if (!me.job && pend.f >= 3) me.play++; }
        else return startNego(p, "trip", { cost: pend.cost, f: pend.f, l: BOARD[pend.node].l, hob: pend.hob || 0 }, others(p), out, `${BOARD[pend.node].l}に いっしょに 行かない？（行く 人で わりかん・たのしさ+${pend.f}）`);
      } else if (k === "hobbyhow") {
        const h = pend.h, v = pend.cost, to = others(p).filter(q => !P[q].hobbies.includes(h));
        if (i === 0 || !to.length) { me.hobbies.push(h); me.fun += 2; add(p, -v); out.msg = `趣味 ${HOBBIES[h].e} ${HOBBIES[h].n} を はじめた！ たのしさ+2`; if (!me.job) me.play++; }
        else return startNego(p, "hobby", { h, cost: v }, to, out, `${HOBBIES[h].e} ${HOBBIES[h].n}を いっしょに はじめない？（さそわれた 人は ${v}${U}・たのしさ+2）`);
      } else if (k === "hobby") {
        if (o.h !== undefined && others(p).some(q => !P[q].hobbies.includes(o.h))) {
          pend = { kind: "hobbyhow", p, node: pend.node, remain: pend.remain, h: o.h, cost: node.v, ask: `${HOBBIES[o.h].e} ${HOBBIES[o.h].n}を はじめる！ 友だちも さそう？`,
                   opts: [{ l: "🙂 ひとりで はじめる", sub: `${node.v}${U}` }, { l: "👫 友だちを さそう", sub: `だれかが いっしょに はじめたら あなたは 30%引き（${Math.round(node.v * 0.7)}${U}）。さそわれた 人は ${node.v}${U}` }] };
          out.msg = `${HOBBIES[o.h].e} ${HOBBIES[o.h].n}に きめた`; return true;
        }
        if (o.h !== undefined) { me.hobbies.push(o.h); me.fun += 2; add(p, -node.v); out.msg = `趣味 ${HOBBIES[o.h].e} ${HOBBIES[o.h].n} を はじめた！ たのしさ+2`; if (!me.job) { me.play++; out.msg += "（あそび+1）"; } }
        else out.msg = "今回は やめておく";
      } else if (k === "lottery" && o.co) {
        return startNego(p, "lotto", {}, others(p), out, `🎟️ ${p} さんが 宝くじを いっしょに 買わないかって（出した 額の わりあいで わける）`);
      } else if (k === "cf") {
        if (i === 0) doAdv(p, node, mi, out, t => { out.msg = (out.msg ? out.msg + "／" : "") + t; }, []);
        else return startNego(p, "fund", { node: node.id }, others(p), out, `💹 ${p} さんが「${node.l}」の 出資を 募集中！ 出資する？（成功で 2倍・大成功で 3倍。失敗したら 0）`);
      } else if (k === "casino" || k === "casino2" || k === "lottery") {
        const b = k === "casino2" ? (i === 0 ? pend.b2 : 0) : o.b;
        const gag = (L, salt) => L && L.length ? L[Math.floor(rnd(seed, mi, salt) * L.length)] : "";
        if (!b) out.msg = k === "casino2" ? (GAGS.chaseNo || "やめておいた") : "かけない";
        else {
          const r = spin(k === "casino2" ? 11 : 1), mul = k !== "lottery" ? (r <= 6 ? 0 : r <= 9 ? 2 : 3) : (r <= 7 ? 0 : r <= 9 ? 2 : 3);   // 平均 0.9倍・0.7倍
          out.tip = "gamble";
          add(p, b * mul - b); out.roll2 = r; if (!me.job) me.play++;
          if (mul >= 3) me.fun += 2;
          const res = mul ? `${mul}倍！ +${yen(b * mul - b)}` : `はずれ… −${yen(b)}`;
          if (k === "lottery") {
            // 当せん番号と じぶんの 番号（はずれでも だいたい おしく 見える）
            out.anim = lottoAnim(mi, mul);
            out.msg = `🎟️ ${res}／` + (mul ? gag(GAGS.lottoWin, 130) : `1等と 1けた ちがい！ ${gag(GAGS.lottoLose, 131)}`);
          } else {
            out.anim = { k: "slot", mul, r };
            out.msg = `🎰 ${res}／` + (k === "casino2" ? gag(mul ? GAGS.chaseWin : GAGS.chaseLose, 132) : gag(mul >= 3 ? GAGS.casino3 : mul ? GAGS.casino2 : b >= 50 ? GAGS.loseBig : GAGS.lose, 133));
          }
          if (mul >= 3 || b * mul - b >= 50) out.react = gag(GAGS.reactWin, 134);
          else if (!mul && b >= 30) out.react = gag(GAGS.reactLose, 135);
          // 負けた すぐ あとに「取り返す？」（1回だけ）
          if (k === "casino" && !mul && GAGS.chaseAsk) {
            pend = { kind: "casino2", p, node: pend.node, remain: pend.remain, b2: b * 2, ask: GAGS.chaseAsk,
                     opts: [{ l: `🔥 取り返す！（${b * 2}${U} かける）`, sub: GAGS.chaseSub }, { l: "やめておく", sub: "ここで やめるのが いちばん 強い" }] };
            return true;
          }
        }
      } else if (k === "horse") {
        if (o.i === undefined) out.msg = "かけない";
        else if (others(p).length && !pend.funded)
          return startNego(p, "race", { pick: o.i, r: pend.r, win: pend.win }, others(p), out, `🏇 ${p} さんが ${HORSES[o.i].e} ${HORSES[o.i].n}に かけた！ いっしょに 馬券を 買う？（10${U}・当たれば オッズの 倍）`);
        else {
          const r = pend.r ?? spin(2), win = pend.win ?? (r <= 4 ? 0 : r <= 7 ? 1 : r <= 9 ? 2 : 3);
          out.roll2 = r;
          out.tip = "gamble";
          // 実況（ほかの 馬の ハプニング → 勝った 馬）
          const fill = (L, h, salt) => L && L.length ? L[Math.floor(rnd(seed, mi, salt) * L.length)].replace("{h}", HORSES[h].n) : "";
          const losers = HORSES.map((_, h) => h).filter(h => h !== win).sort((a, b2) => rnd(seed, mi, 140 + a) - rnd(seed, mi, 140 + b2));
          const lines = [fill(GAGS.raceFun, losers[0], 145), fill(GAGS.raceFun, losers[1], 146), fill(GAGS.raceWin, win, 147)].filter(Boolean);
          out.anim = { k: "race", win, pick: o.i, lines, fun: losers.slice(0, 2), sp: HORSES.map((_, h) => Math.round(rnd(seed, mi, 150 + h) * 100)) };
          if (win === o.i) { add(p, Math.round(10 * HORSES[win].o - 10)); me.fun += 2; out.msg = `${HORSES[win].e} ${HORSES[win].n} が 1着！ 当たり +${yen(Math.round(10 * HORSES[win].o - 10))}`; if (HORSES[win].o >= 4) out.react = (GAGS.reactWin || ["やったー！"])[0]; }
          else { add(p, -10); out.msg = `1着は ${HORSES[win].e} ${HORSES[win].n}… はずれ −10${U}`; }
          if (lines.length) out.msg += "／" + lines[lines.length - 1];
        }
      } else if (k === "invest" && STOCKS.length) {
        if (o.s === undefined && !o.nest) out.msg = "投資は しない";
        else {
          const t = o.nest ? null : STOCKS[o.s];
          pend = { kind: "invest2", p, node: pend.node, remain: pend.remain, s: o.s, nest: o.nest,
                   ask: o.nest ? "💤 いくら 寝かせる？（ゴールで 受け取る）" : `${t.e} ${t.n}に いくら 投資する？`,
                   opts: [30, 100].map(b => ({ l: `${b}${U}`, b, sub: o.nest ? "ゴールで だいたい 1〜1.6倍" : t.d })).concat([{ l: "やっぱり やめる" }]) };
          out.msg = o.nest ? "💤 お金を 寝かせる ことに した" : `${t.e} ${t.n}に きめた`; return true;
        }
      } else if (k === "invest2") {
        if (!o.b) out.msg = "やっぱり 投資は やめた";
        else if (pend.nest) { me.nest = (me.nest || 0) + o.b; add(p, -o.b); out.tip = "invest"; out.msg = `💤 ${o.b}${U}を 寝かせた。ゴールで 受け取ろう（いま ${me.nest}${U}）`; }
        else {
          const t = STOCKS[pend.s], r = spin(4), mul = t.m[r - 1], d = Math.round(o.b * mul - o.b);
          add(p, d); out.roll2 = r; out.tip = "invest";
          const L = mul > 1.02 ? t.up : mul < 0.98 ? t.dn : t.fl, head = L[Math.floor(rnd(seed, mi, 160) * L.length)];
          out.anim = { k: "chart", mul, e: t.e, n: t.n, head, w: Array.from({ length: 7 }, (_, j) => Math.round(rnd(seed, mi, 161 + j) * 100)) };
          out.msg = `${t.e} ${t.n}：「${head}」 ${mul}倍 ${d >= 0 ? "+" : ""}${yen(d)}`;
          if (d >= 50) out.react = (GAGS.reactWin || [])[Math.floor(rnd(seed, mi, 170) * 3)];
          else if (d <= -40) out.react = (GAGS.reactLose || [])[Math.floor(rnd(seed, mi, 171) * 3)];
        }
      } else if (k === "invest") {
        if (!o.b) out.msg = "投資は しない";
        else { const r = spin(4), mul = r <= 3 ? 0.5 : r <= 7 ? 1 : r <= 9 ? 1.5 : 2.5; const d = Math.round(o.b * mul - o.b); add(p, d); out.roll2 = r; out.tip = "invest"; out.msg = `ルーレット ${r} → ${mul}倍 ${d >= 0 ? "+" : ""}${yen(d)}`; }
      } else if (k === "chance") {
        const c = CARDS[pend.card];
        applyFx(p, c.opts[i].fx(skMe(me), rnd(seed, mi, 53)), out, true); out.msg = `${c.opts[i].l}：` + out.msg;
      } else if (k === "rival") {
        const q = o.who, stat = node.v[0], amt = node.v[1], key = stat;
        const sv = x => key === "skill" ? effSk(x) : x[key];
        const a = sv(me) + Math.floor(rnd(seed, mi, 61) * 6) + 1, b = sv(P[q]) + Math.floor(rnd(seed, mi, 62) * 6) + 1;
        const win = a > b || (a === b && rnd(seed, mi, 63) < 0.5);
        const [w, l2] = win ? [p, q] : [q, p];
        P[w].money += amt; P[l2].money -= amt; if (key === "fame") P[w].fame += 1; else P[w].fun += 1;
        out.delta[w] = (out.delta[w] || 0) + amt; out.delta[l2] = (out.delta[l2] || 0) - amt;
        out.ok = win; out.msg = `⚔️ ${node.l}！ ${p} ${a} 対 ${q} ${b} → ${w} さんの 勝ち（+${amt}${U}）`;
        if (NEW && /趣味/.test(node.l) && me.hobbies.length) { me.fun += me.hobbies.length; out.msg += `／趣味 ${me.hobbies.length}つで たのしさ+${me.hobbies.length}`; }
      } else if (k === "joint") {
        if (o.who) return startNego(p, "partner", {}, [o.who], out, `${p} さんから 業務を 手伝って ほしいと 連絡が きたよ！（${me.job.e} ${me.job.n}）`);
        if (!o.who) out.msg = "共同経営は やめておく";
        else {
          const q = o.who, rate = Math.min(0.88, 0.35 + (me.study + P[q].study) * 0.01), ok = rnd(seed, mi, 64) < rate;
          const d = ok ? Math.round(50 + (me.skill + P[q].skill) * 4 + (me.fame + P[q].fame) * 2) : -30;
          for (const x of [p, q]) { P[x].money += d; out.delta[x] = (out.delta[x] || 0) + d; if (ok) P[x].fun += 2; }
          out.ok = ok; out.tip = "kigyo";
          out.msg = `🤝 ${p} さんと ${q} さんで 起業！ 成功率 ${Math.round(rate * 100)}% → ` + (ok ? `大成功！ 2人とも +${d}${U}・たのしさ+2` : `うまく いかなかった… 2人とも −30${U}`);
        }
      } else if (k === "quiz") {
        if (i === pend.ans) { add(p, pend.reward); me.study++; out.msg = `せいかい！ +${pend.reward}${U}・学問+1`; out.ok = true; }
        else { out.msg = `ざんねん… 答えは「${pend.opts[pend.ans].l}」` + (pend.why ? `（${pend.why}）` : ""); out.ok = false; }
        out.pub = out.ok ? `クイズに せいかい！ +${pend.reward}${U}` : "クイズは ざんねん…";
        out.q = pend.q;
        const fw = (pend.fast || []).find(x => x.ok);
        if (fw) {
          const b = Math.max(1, Math.ceil(pend.reward / 2));
          add(fw.q, b); P[fw.q].study++;
          const t = `⚡ 早押し：${fw.q} さんが いちばんに せいかい！ +${b}${U}・学問+1`;
          out.msg += "／" + t; out.pub += "／" + t;
        } else if ((pend.fast || []).length) { out.msg += "／⚡ 早押しは みんな ざんねん"; out.pub += "／⚡ 早押しは みんな ざんねん"; }
      }
      pend = null;
    }
    // ---- オークション：出す 家は いまより 1つ 上（賃貸は のぞく）。スタートは 値段の 6わり
    // 入札できる 上限：版 4 から 現金＋いまの 家を 売った 分＋銀行が 貸せる 分（それまでは 現金だけ）
    function aucCap(me) { return V4 ? Math.max(0, me.money) + hValue(me) + bankLeft(me) : Math.max(0, me.money); }
    // 家の お金の 用意の しかた（先に きめる → 予算の 中で 家を えらぶ → 自分の お金を いくら 使うか）。
    // noAuc：オークションで 買えなかった あと（版 4）。ほかの 手で 買える
    function hfundMenu(p, nodeId, noAuc) {
      const me = P[p], lim = bankLeft(me), sell = hValue(me), cash0 = Math.max(0, me.money) + sell, ah = aucHouse(me);
      const opts = [{ l: "🏦 銀行だけで 買う", sub: me.job ? `いまの お金 ${cash0}${U}${sell ? "（いまの 家を 売った 分 ふくむ）" : ""}・銀行は ${lim}${U}まで 貸せる` : "しごとが ないので 銀行は 貸して くれない（お金だけで 買う）", m: "bank" },
                    { l: "🤝 友だちにも 相談する", sub: "先に いくら 貸せるか 聞いてから 家を えらぶ。足りない 分は 銀行", m: "friends", dis: !others(p).length },
                    { l: "🖋️ 保証人を たのむ", sub: "保証人が いると 銀行の 上限が ふえる（家を 買ったら 保証料 3%。ゴールで 返せて いなければ 保証人が 肩代わり）", m: "guar", dis: !others(p).length || !me.job },
                    { l: "🏘️ 友だちと 共同で 買う", sub: "家を えらんで 値段を 半分ずつ。2人とも 住める", m: "share", dis: !others(p).some(q => P[q].house < 1) },
                    { l: "🔨 オークションに 出す", sub: noAuc ? "オークションは もう おわった" : `${HOUSES[ah].e} ${HOUSES[ah].n}を みんなで 競る（${aucStart(ah)}${U}から・${V4 ? "家を 売った 分と 銀行ローンも 使える" : "現金だけ"}）。いちばん 高い 人が 買える`, m: "auction", dis: noAuc || !others(p).length },
                    { l: me.house >= 0 ? "いまの 家に すむ" : ph > 1 ? "🏡 まだ 実家に すむ" : "買わない" }];
      return { kind: "hfund", p, node: nodeId, opts, ask: `🏠 ${noAuc ? "ほかの 手で 買う？ " : ""}家の お金は どう 用意する？（いま ${cash0}${U}・銀行 ${lim}${U}まで）` };
    }
    function aucHouse(me) { return Math.min(HOUSES.length - 1, Math.max(1, me.house + 1)); }
    function aucStart(i) { return Math.max(10, Math.round(hPrice(i) * 0.6 / 10) * 10); }
    // 競馬：かけた 人（[{q, h}]）ごとに 10 はらって、当たれば オッズ倍。実況つきの 演出
    function raceRun(bets, mi, out, c) {
      const r = c.r ?? Math.floor(rnd(seed, mi, 2) * 10) + 1, win = c.win ?? (r <= 4 ? 0 : r <= 7 ? 1 : r <= 9 ? 2 : 3);     // 結果は 競馬場に 着いた ときに きまって いる（パドック情報と 合う）
      const add = (w, x) => { P[w].money += x; out.delta[w] = (out.delta[w] || 0) + x; };
      out.roll2 = r; out.tip = "gamble";
      const fill = (L, h, salt) => L && L.length ? L[Math.floor(rnd(seed, mi, salt) * L.length)].replace("{h}", HORSES[h].n) : "";
      const losers = HORSES.map((_, h) => h).filter(h => h !== win).sort((a, b2) => rnd(seed, mi, 140 + a) - rnd(seed, mi, 140 + b2));
      const lines = [fill(GAGS.raceFun, losers[0], 145), fill(GAGS.raceFun, losers[1], 146), fill(GAGS.raceWin, win, 147)].filter(Boolean);
      const picks = Object.fromEntries(bets.map(b => [b.q, b.h]));
      out.anim = { k: "race", win, pick: bets[0].h, picks, lines, fun: losers.slice(0, 2), sp: HORSES.map((_, h) => Math.round(rnd(seed, mi, 150 + h) * 100)) };
      const hit = [];
      for (const b of bets) {
        if (b.h === win) { const g = Math.round(10 * HORSES[win].o - 10); add(b.q, g); P[b.q].fun += 2; hit.push(b.q); }
        else add(b.q, -10);
      }
      out.msg = `${HORSES[win].e} ${HORSES[win].n} が 1着！ ` + (hit.length ? `当たり：${hit.join("・")}（+${Math.round(10 * HORSES[win].o - 10)}${U}）` : "だれも 当たらなかった…") +
                (bets.length > 1 ? `（${bets.map(b => `${b.q}→${HORSES[b.h].e}`).join("・")}）` : "");
      if (hit.length && HORSES[win].o >= 4) out.react = (GAGS.reactWin || ["やったー！"])[0];
      if (lines.length) out.msg += "／" + lines[lines.length - 1];
    }
    // ---- 友だちに 相談（お金を 借りる・共同経営・旅行・趣味）：ほかの 人が「へんじ」を して、頼んだ 人が きめる。値切りは 3回まで
    // みんなで 読む 合図：人（ロボ いがい）が 2人 以上 かかわる ときは、みんなが「読んだ！」を 押してから いっせいに はじめる
    // （読むのが おそい 人が 不利に ならない ように）。need＝押す 人、ok＝押した 人、open＝はじまった
    function gateFor(names) {
      if (!(+((room.opts || {}).rv) >= 2)) return null;            // 前から つづいて いる 回（ルールの 版 1）は 合図なし（手を 読みなおしても 同じに なる ように）
      const need = names.filter(q => P[q] && !P[q].cpu);
      return need.length >= 2 ? { need, ok: [], open: false } : null;
    }
    function startNego(p, what, ctx, to, out, req) {
      pend = { kind: "nego", p, what, ctx, to, req, round: 1, haggles: 0, replies: {}, node: pend.node, remain: pend.remain, opts: [], gate: gateFor([p, ...to]) };
      out.msg = { loan: "友だちに お金を 貸して くれるか 聞いて いる…", partner: `${to[0]} さんに 共同経営を たのんで いる…` }[what] || "友だちに 声を かけて いる…";
      return true;
    }
    // 宝くじの 演出：当せん番号と 自分の 番号（はずれでも だいたい おしく 見える）。見せる だけで 結果は 変わらない
    function lottoAnim(mi, mul, who) {
      const num = Array.from({ length: 6 }, (_, j) => Math.floor(rnd(seed, mi, 120 + j) * 10)), mine = num.slice();
      const keep = mul === 3 ? 4 : mul === 2 ? 3 : 0;
      if (!mul) { const j = Math.floor(rnd(seed, mi, 127) * 6); mine[j] = (mine[j] + 1 + Math.floor(rnd(seed, mi, 128) * 8)) % 10; }
      else for (let j = 0; j < 6 - keep; j++) mine[j] = (mine[j] + 3 + j) % 10;
      return { k: "lotto", num: num.join(""), mine: mine.join(""), mul, who };
    }
    function doAdv(p, node, mi, out, say, inv) {
      const me = P[p], sum = inv.reduce((a, x) => a + x.amt, 0), bonus = Math.min(0.15, Math.floor(sum / 50) * 0.05);
      const rate = Math.min(0.95, chance(me, me.ceo ? 0.45 : 0.4) + bonus), r = rnd(seed, mi, 3), ok = r < rate, big = ok && r < rate * 0.3;
      const d = !ok ? -50 : reward(me, big ? 150 : 60) * (econAt().k === "up" ? 1.2 : 1) | 0;
      if (big) me.fame++;
      if (!out.anim) out.anim = { k: "meter", l: node.l, rate: Math.round(rate * 1000) / 10, r: Math.round(r * 1000) / 10, ok, big, d };   // 針が 止まった 所で 決まる（見せる だけ）
      say(`${node.l}！ 成功率 ${pct(rate)}%${bonus ? `（出資で +${pct(bonus)}%）` : ""} → ${ok ? (big ? "大成功！ 名声+1" : "成功！") : "失敗…"} ${d > 0 ? "+" : ""}${yen(d)}`); biz(p, d, out, say); out.ok = ok;
      const add = (w, x) => { P[w].money += x; out.delta[w] = (out.delta[w] || 0) + x; };
      if (inv.length) {
        if (ok) { const mul = big ? 3 : 2; for (const x of inv) add(x.q, x.amt * mul); add(p, -inv.reduce((a, x) => a + x.amt * mul, 0)); say(`出資者に ${mul}倍で 返した（${inv.map(x => `${x.q} +${x.amt * mul}${U}`).join("・")}）`); }
        else { add(p, -sum); say(`出資金 ${sum}${U}は 事業に つかって なくなった…`); }
      }
    }
    // 家を えらぶ（予算＝お金＋友だちが 貸せる 額＋銀行の 上限）
    function housePick(p, f) {
      const me = P[p], sell = hValue(me), cash0 = Math.max(0, me.money) + sell, lim = bankLeft(me) + (f.extra || 0), fr = (f.offers || []).reduce((a, x) => a + x.amt, 0), can = cash0 + lim + fr, ec = econAt();
      const opts = [...HOUSES.map((h, i) => {
        const price = hPrice(i);
        if (h.rent) return { l: `${h.e} ${h.n}を 借りる`, sub: i <= me.house ? "いま 住んで いる" : `実家を 出て 一人ぐらし（給料日に 家賃 ${Math.max(2, Math.round(me.sal * 0.1))}${U}）・スキル+${2 + (h.sk || 0)}`, i, dis: i <= me.house || me.house > 0 || !!f.share };
        const cost = f.share ? Math.ceil(price / 2) : price, ok = cost <= can && i > me.house;
        return { l: `${h.e} ${h.n}`, i, dis: !ok,
                 sub: i <= me.house ? (i === me.house ? "いまの 家" : "いまより 小さい 家") : (ok ? `${price}${U}` : `${price}${U}・予算を こえて います`) + (f.share ? `（半分 ${cost}${U}ずつ）` : "") + (ec.k === "up" ? "（好景気で 高め）" : ec.k === "down" ? "（不景気で 安め）" : "") };
      }), { l: "やっぱり 買わない" }];
      pend = { kind: "hpick", p, node: pend.node, remain: pend.remain, f, opts,
               ask: `🏠 家を えらぶ（予算 ${can}${U}＝お金 ${cash0}${U}${fr ? `＋友だち ${fr}${U}` : ""}＋銀行 ${lim}${U}${f.extra ? `（保証で +${f.extra}${U}）` : ""}）` };
    }
    // 友だちから いくら 借りるか（利息の 安い 順に）
    function houseFriends(p, i, f, out) {
      const offers = (f.offers || []).slice().sort((a, b) => a.rate - b.rate), price = hPrice(i);
      if (!offers.length) return houseSelf(p, i, f, [], out);
      const opts = [{ l: "友だちからは 借りない", sub: "自分の お金と 銀行だけ", n: 0 }];
      let sum = 0;
      offers.forEach((x, k) => { sum += x.amt; opts.push({ l: `${offers.slice(0, k + 1).map(y => y.q).join("・")} さんから ${Math.min(sum, price)}${U}`, sub: offers.slice(0, k + 1).map(y => `${y.q} ${y.amt}${U}（利息 ${y.rate}%）`).join("・"), n: k + 1 }); });
      pend = { kind: "hfriend", p, node: pend.node, remain: pend.remain, f, house: i, opts, ask: `${HOUSES[i].e} ${HOUSES[i].n}（${price}${U}）：友だちから いくら 借りる？` };
      out.msg = `${HOUSES[i].e} ${HOUSES[i].n}に きめた。友だちから いくら 借りるか えらぼう`;
    }
    // 自分の お金を いくら 使うか（最低＝家の 値段−（銀行の 上限＋友だち）。のこりは 銀行の ローン）
    function houseSelf(p, i, f, loans, out) {
      const me = P[p], price = hPrice(i), h = HOUSES[i], sell = hValue(me), cash0 = Math.max(0, me.money) + sell, lim = bankLeft(me) + (f.extra || 0);
      const fr = loans.reduce((a, x) => a + x.amt, 0), lo = Math.max(0, price - fr - lim), hi = Math.min(price - fr, cash0);
      const r10 = x => Math.round(x / 10) * 10, vals = new Set([lo, hi]);
      if (hi > lo) for (const t of [0.25, 0.5, 0.75]) { const v = r10(lo + (hi - lo) * t); if (v > lo && v < hi) vals.add(v); }
      const opts = [];
      if (lo > 0) opts.push({ l: `自分の お金 ${lo > hi ? hi : 0}${U}`, sub: `⚠️ 最低 ${lo}${U} 以上に してね（家の 値段 − 銀行の 上限 − 友だち）`, dis: true });
      if (lo <= hi) for (const v of [...vals].sort((a, b) => a - b)) { const bank = price - fr - v;
        opts.push({ l: `自分の お金 ${v}${U}`, sub: bank > 0 ? `のこり ${bank}${U}は 銀行の ローン（給料日に ${Math.ceil(bank * LOAN_RATE / LOAN_TIMES)}${U}ずつ 返す）` : "ローン なし", self: v }); }
      opts.push({ l: "やっぱり やめる" });
      pend = { kind: "hself", p, node: pend.node, remain: pend.remain, f, house: i, loans, opts,
               ask: `${h.e} ${h.n}（${price}${U}${fr ? `・友だちから ${fr}${U}` : ""}）：自分の お金を いくら 使う？` + (lo <= hi ? `（${lo}〜${hi}${U}）` : `（お金が 足りません）`) };
      if (out && !out.msg) out.msg = `${h.e} ${h.n}に きめた。自分の お金を いくら 使うか えらぼう`;
    }
    function buyHouse(p, i, loans, out, self, guar) {
      const me = P[p], sell = hValue(me), old = me.house, h = HOUSES[i], price = hPrice(i);
      const add = (w, x) => { P[w].money += x; out.delta[w] = (out.delta[w] || 0) + x; };
      if (sell) add(p, sell);
      let friendsSum = 0; const parts = [];
      for (const l of loans) {
        add(l.q, -l.amt); add(p, l.amt); friendsSum += l.amt;
        const total = Math.round(l.amt * (1 + l.rate / 100));
        (me.debts = me.debts || []).push({ to: l.q, left: total, per: Math.ceil(total / LOAN_TIMES) });
        parts.push(`${l.q} さん ${l.amt}${U}（${l.rate}%）`);
      }
      const cash = self !== undefined ? Math.min(price, self + friendsSum) : Math.min(price, Math.max(0, me.money)), loan = price - cash;
      if (me.co && P[me.co]) { P[me.co].co = null; }                 // 共同で 買った 家を 出る（のこった 人の 家に なる）
      me.co = null;
      const sk = (old < 0 ? 2 : 0) + (h.sk || 0); me.skill += sk;
      me.house = i; me.reno = 0; add(p, -cash);
      if (loan > 0) { me.loan += Math.ceil(loan * LOAN_RATE); me.repay = Math.ceil(me.loan / LOAN_TIMES); out.tip = "loan"; }
      out.msg = (sell ? `${HOUSES[old].n}を ${sell}${U}で 売って ` : "") + `${h.e} ${h.n}${h.rent ? "に 引っこした！" : " を 買った！"}` + (sk ? `（${old < 0 ? "実家を 出て " : ""}スキル+${sk}）` : "") + (parts.length ? `（友だちから ${parts.join("・")}）` : "") + (loan ? `（銀行ローン ${loan}${U}）` : "");
      if (guar && guar.length) {
        const fees = [];
        for (const g of guar) { const fee = Math.max(1, Math.round(g.cap * 0.03)); add(p, -fee); add(g.q, fee); fees.push(`${g.q} さん（保証料 ${fee}${U}）`); }
        me.guar = guar.map(g => ({ q: g.q, cap: g.cap })); out.msg += `／🖋️ 保証人：${fees.join("・")}`;
      }
    }
    function negoAct(p, d, mi, out) {
      const me = P[p], ng = pend, reps = ng.replies, yes = ng.to.filter(q => reps[q] && reps[q].yes);
      if (d.a === "haggle") {
        if (!["loan", "partner", "guar"].includes(ng.what) || ng.haggles >= 3) return "wait";
        pend = { ...ng, round: ng.round + 1, haggles: ng.haggles + 1, replies: {} };
        out.msg = `💬 もう一度 考えて ほしいって（値切り ${ng.haggles + 1}/3）`; return "wait";
      }
      const add = (w, x) => { P[w].money += x; out.delta[w] = (out.delta[w] || 0) + x; };
      if (d.a === "cancel" && ng.what === "loan" && ng.ctx.back) { out.msg = "やっぱり やめて おいた"; return "done"; }
      if (ng.what === "race") {           // みんなで 競馬（やめる なら ひとりで）
        const bets = [{ q: p, h: ng.ctx.pick }, ...(d.a === "cancel" ? [] : yes.filter(q => P[q].money >= 10).map(q => ({ q, h: reps[q].h })))];
        raceRun(bets, mi, out, ng.ctx); return "done";
      }
      if (ng.what === "auction") {        // オークション：いちばん 高い 人が 買う（前の 家は 売る。版 4 から 足りない 分は 銀行ローン）
        const c = ng.ctx, h = HOUSES[c.house];
        // 版 4：自分が 買えなかった（中止・入札なし・ほかの 人が 落札）→ 家の お金の 用意に もどって ほかの 手を えらべる
        const retry = msg => { if (!V4 || me.done) { out.msg = msg; return "done"; } pend = { ...hfundMenu(p, ng.node, true), remain: ng.remain }; out.msg = msg + "／ほかの 手で 家を 買う？"; return "wait"; };
        if (d.a === "cancel" || !c.by) return retry(d.a === "cancel" ? "🔨 オークションは 中止" : `🔨 ${h.e} ${h.n}… だれも 入札しなかった`);
        const q = c.by, Q = P[q];
        if (aucCap(Q) < c.top) return retry(`🔨 ${q} さんの お金が 足りなく なった… 落札 なし`);
        const sell = hValue(Q); if (sell) add(q, sell);
        if (Q.co && P[Q.co]) P[Q.co].co = null;
        Q.co = null;
        const cash = V4 ? Math.min(c.top, Math.max(0, Q.money)) : c.top, bl = c.top - cash;
        Q.skill += (Q.house < 0 ? 2 : 0) + (h.sk || 0); Q.house = c.house; Q.reno = 0; add(q, -cash);
        if (bl > 0) { Q.loan += Math.ceil(bl * LOAN_RATE); Q.repay = Math.ceil(Q.loan / LOAN_TIMES); out.tip = "loan"; }
        if (q === p) me.fun += 1; else { P[q].fun += 2; }
        const msg = `🔨 ${h.e} ${h.n}を ${q === p ? "自分で" : q + " さんが"} ${c.top}${U}で 落札！（${c.bids}回 競った・ふつうは ${hPrice(c.house)}${U}）` + (sell ? `／前の 家を ${sell}${U}で 売った` : "") + (bl > 0 ? `／銀行ローン ${bl}${U}` : "");
        out.ok = q === p;
        if (q !== p) return retry(msg);
        out.msg = msg; return "done";
      }
      if (d.a === "cancel") {
        out.msg = { loan: "やっぱり 家は 買わない", guar: "やっぱり 家は 買わない", share: "やっぱり 家は 買わない", partner: "共同経営は やめておく", trip: "やっぱり ひとりで 行く", hobby: "ひとりで はじめる",
                    wedding: "家族だけで 結婚式を した", fund: "出資は 募らずに 挑戦！", shop: "開店セールは 中止", vote: "立候補は やめた", gift: "誕生日会は 家族だけで", lotto: "宝くじは ひとりで 3" + U + " 買う" }[ng.what];
        if (ng.what === "fund") { doAdv(p, BOARD[ng.ctx.node], mi, out, t => { out.msg += "／" + t; }, []); }
        if (ng.what === "lotto") { const r = Math.floor(rnd(seed, mi, 91) * 10) + 1, mul = r <= 7 ? 0 : r <= 9 ? 2 : 3; add(p, 3 * mul - 3); out.anim = lottoAnim(mi, mul); out.msg += `／ルーレット ${r} → ${mul ? mul + "倍！" : "はずれ…"}`; }
        if (ng.what === "trip") { add(p, -ng.ctx.cost); me.fun += ng.ctx.f + (ng.ctx.hob || 0); }
        if (ng.what === "gift" && NEW) { me.fun++; out.msg = "🎂 家族で 誕生日を お祝い たのしさ+1"; }
        if (ng.what === "hobby") { me.hobbies.push(ng.ctx.h); me.fun += 2; add(p, -ng.ctx.cost); }
        return "done";
      }
      if (ng.what === "loan") {
        const sel = (Array.isArray(d.sel) ? d.sel : []).filter(q => yes.includes(q)).sort((a, b) => reps[a].rate - reps[b].rate);
        if (ng.ctx.pre) {          // 家を えらぶ 前の 相談：貸して くれる 額を おぼえて 家えらびへ
          const offers = sel.map(q => ({ q, amt: Math.min(reps[q].amt, Math.max(0, P[q].money)), rate: reps[q].rate })).filter(x => x.amt > 0);
          housePick(p, { offers });
          out.msg = offers.length ? `🤝 ${offers.map(x => `${x.q} さん ${x.amt}${U}（${x.rate}%）`).join("・")}が 貸して くれる！ 家を えらぼう` : "友だちからは 借りられなかった… 家を えらぼう";
          return "wait";
        }
        let left = ng.ctx.need; const loans = [];
        for (const q of sel) { if (left <= 0) break; const amt = Math.min(reps[q].amt, left, Math.max(0, P[q].money)); if (amt > 0) { loans.push({ q, amt, rate: reps[q].rate }); left -= amt; } }
        if (left > ng.ctx.lim) return "bad";                // 銀行の 上限を こえる（画面で えらべない ように して いる）
        if (ng.ctx.back) {          // ギャンブル・投資で 足りない 分を 借りて から かける
          const parts = [];
          for (const l of loans) { add(l.q, -l.amt); add(p, l.amt); const total = Math.round(l.amt * (1 + l.rate / 100)); (me.debts = me.debts || []).push({ to: l.q, left: total, per: Math.ceil(total / LOAN_TIMES) }); parts.push(`${l.q} さん ${l.amt}${U}（${l.rate}%）`); }
          if (left > 0) { add(p, left); me.loan += Math.ceil(left * LOAN_RATE); me.repay = Math.ceil(me.loan / LOAN_TIMES); parts.push(`銀行 ${left}${U}`); }
          pend = { ...ng.ctx.back, funded: 1 };
          const r = choose(p, ng.ctx.bi, mi, out); out.msg = `💸 ${parts.join("・")}から 借りた／` + (out.msg || "");
          return r ? "wait" : "done";
        }
        buyHouse(p, ng.ctx.house, loans, out); return "done";
      }
      const amtOf = q => reps[q] ? reps[q].amt || 0 : 0;
      if (ng.what === "guar") {        // 保証人：えらんだ 人の 上限の 合計だけ 銀行の 上限が ふえる。保証料 3%
        const sel = (Array.isArray(d.sel) ? d.sel : []).filter(q => yes.includes(q));
        const extra = sel.reduce((a, q) => a + amtOf(q), 0);
        if (ng.ctx.pre) {
          housePick(p, { extra, guar: sel.map(q => ({ q, cap: amtOf(q) })) });
          out.msg = sel.length ? `🖋️ ${sel.map(q => `${q} さん（${amtOf(q)}${U}）`).join("・")}が 保証人に！ 銀行の 上限 +${extra}${U}。家を えらぼう` : "保証人は 見つからなかった… 家を えらぼう";
          return "wait";
        }
        if (ng.ctx.need > ng.ctx.lim + extra) return "bad";
        const fees = [];
        for (const q of sel) { const fee = Math.max(1, Math.round(amtOf(q) * 0.03)); add(p, -fee); add(q, fee); fees.push(`${q} さん（上限 ${amtOf(q)}${U}・保証料 ${fee}${U}）`); }
        buyHouse(p, ng.ctx.house, [], out);
        me.guar = sel.map(q => ({ q, cap: amtOf(q) }));
        out.msg += `／🖋️ 保証人：${fees.join("・")}`; return "done";
      }
      if (ng.what === "share") {       // 共同で 買う：えらんだ 1人と 半分ずつ
        const q = (Array.isArray(d.sel) ? d.sel : []).find(x => yes.includes(x)) || yes[0];
        if (!q) { out.msg = "いっしょに 買う 人が いなかった…"; return "done"; }
        const i = ng.ctx.house, h = HOUSES[i], half = Math.ceil(hPrice(i) / 2);
        const sell = hValue(me); if (sell) add(p, sell);
        for (const x of [p, q]) {
          const X = P[x], cash = Math.min(half, Math.max(0, X.money)), loan = half - cash;
          add(x, -cash); if (loan > 0) { X.loan += Math.ceil(loan * LOAN_RATE); X.repay = Math.ceil(X.loan / LOAN_TIMES); }
          if (X.co && P[X.co]) P[X.co].co = null;
          X.skill += (X.house < 0 ? 2 : 0) + (h.sk || 0); X.house = i; X.reno = 0;
        }
        me.co = q; P[q].co = p;
        out.msg = `🏘️ ${p} さんと ${q} さんで ${h.e} ${h.n}を 共同で 買った！（${half}${U}ずつ・2人で 住む）`; return "done";
      }
      if (ng.what === "wedding") {
        for (const q of yes) { add(q, -amtOf(q)); add(p, amtOf(q)); P[q].fun += 2; P[q].fame += 1; }
        out.msg = yes.length ? `💐 結婚式！ ${yes.map(q => `${q} さん ${amtOf(q)}${U}`).join("・")} の ご祝儀（出席した 人は たのしさ+2・名声+1）` : "💐 家族だけで 結婚式を あげた";
        return "done";
      }
      if (ng.what === "fund") {
        const inv = yes.map(q => ({ q, amt: Math.min(amtOf(q), Math.max(0, P[q].money)) })).filter(x => x.amt > 0);
        for (const x of inv) { add(x.q, -x.amt); add(p, x.amt); }
        out.msg = inv.length ? `💹 ${inv.map(x => `${x.q} さん ${x.amt}${U}`).join("・")} が 出資！` : "💹 出資は 集まらなかった…";
        doAdv(p, BOARD[ng.ctx.node], mi, out, t => { out.msg += "／" + t; }, inv); return "done";
      }
      if (ng.what === "shop") {
        for (const q of yes) { add(q, -ng.ctx.price); add(p, ng.ctx.price); P[q].fun += 2; }
        if (yes.length) me.fame++;
        out.msg = yes.length ? `🏪 開店セールに ${yes.join("・")} さんが 来た！ +${yes.length * ng.ctx.price}${U}・名声+1（来た 人は たのしさ+2）` : "🏪 開店セール… お客さんは 来なかった";
        return "done";
      }
      if (ng.what === "vote") {
        const n = ng.to.length, bonus = NEW ? Math.floor(me.fame / 3) : 0, votes = yes.length + bonus;   // 版 3：名声 3ごとに 1票（人気者は 勝ちやすい）
        const win = NEW ? votes > 0 && votes * 2 >= n : yes.length * 2 >= n && yes.length > 0, vt = bonus ? `${yes.length}票＋名声 ${bonus}票` : `${yes.length}/${n}票`;
        if (win) { me.fame += 3; for (const q of yes) { add(p, -2); add(q, 2); } out.msg = `🗳️ ${ng.ctx.l}：${vt}で 当選！ 名声+3（投票して くれた 人に お礼 2${U}）`; }
        else { me.fame += 1; out.msg = `🗳️ ${ng.ctx.l}：${vt}… おしくも 落選（立候補した ので 名声+1）`; }
        out.ok = win; return "done";
      }
      if (ng.what === "lotto") {
        const ps = [{ q: p, a: 3 }, ...yes.map(q => ({ q, a: Math.min(amtOf(q), Math.max(0, P[q].money)) })).filter(x => x.a > 0)];
        const pool = ps.reduce((a, x) => a + x.a, 0), r = Math.floor(rnd(seed, mi, 91) * 10) + 1, mul = r <= 7 ? 0 : r <= 9 ? 2 : 3;
        for (const x of ps) add(x.q, Math.round(x.a * mul) - x.a);
        out.roll2 = r; out.tip = "gamble"; out.anim = lottoAnim(mi, mul, ps.length > 1 ? "みんなの 番号" : "");
        out.msg = `🎟️ みんなで ${pool}${U}ぶん 買った（${ps.map(x => `${x.q} ${x.a}`).join("・")}）→ ルーレット ${r}：` + (mul ? `${mul}倍！ 出した 額の わりあいで わけた` : "はずれ…");
        return "done";
      }
      if (ng.what === "gift" && NEW) {    // 版 3：本人は 出さない。あげた 人から 本人へ。あげた 人 たのしさ+1・本人は あげた 人数だけ
        const gv = yes.map(q => ({ q, a: Math.min(amtOf(q), Math.max(0, P[q].money)) })).filter(x => x.a > 0);
        if (!gv.length) { me.fun++; out.msg = "🎂 家族で 誕生日を お祝い たのしさ+1"; return "done"; }
        for (const x of gv) { add(x.q, -x.a); add(p, x.a); P[x.q].fun += 1; }
        me.fun += gv.length;
        out.msg = `🎁 ${gv.map(x => `${x.q} さん（${x.a}${U}）`).join("・")}から プレゼント！ ${p} さん たのしさ+${gv.length}・あげた 人も たのしさ+1`;
        return "done";
      }
      if (ng.what === "gift") {
        const ps = [{ q: p, a: 3 }, ...yes.map(q => ({ q, a: Math.min(amtOf(q), Math.max(0, P[q].money)) })).filter(x => x.a > 0)];
        if (ps.length < 2) { me.fun++; out.msg = "🎂 家族だけで 誕生日会 たのしさ+1"; return "done"; }
        const sh = Math.floor(rnd(seed, mi, 92) * (ps.length - 1)) + 1;      // ずらして 交換（自分の プレゼントは 自分に こない）
        const got = ps.map((x, k) => ps[(k + sh) % ps.length]);
        ps.forEach((x, k) => { add(x.q, got[k].a - x.a); P[x.q].fun += 1; });
        out.msg = "🎁 プレゼント交換！ " + ps.map((x, k) => `${x.q}：${x.a}→${got[k].a}${U}`).join("・") + "（みんな たのしさ+1）";
        return "done";
      }
      if (ng.what === "partner") {
        const q = ng.to[0];
        if (!reps[q] || !reps[q].yes) { out.msg = `${q} さんには ことわられた…`; return "done"; }
        me.partner = { q, rate: reps[q].rate, job: me.job ? me.job.n : "" };
        if (V5) gainSk(me, 2); else if (V4) me.skill += 2;
        out.msg = `🤝 ${q} さんと 共同経営の 契約！（${q} さんの 取り分 ${reps[q].rate}%）${q} さんの 学問と スキルを 業務に 生かせる` + (V4 ? "・いっしょに はたらいて スキル+2" : ""); out.tip = "kigyo"; return "done";
      }
      if (ng.what === "trip") {
        const go = [p, ...yes], share = Math.ceil(ng.ctx.cost / go.length);
        for (const q of go) { add(q, -share); P[q].fun += ng.ctx.f; }
        if (ng.ctx.hob) me.fun += ng.ctx.hob;                // 趣味の 仲間と 旅行：言いだした 人は 趣味の 数だけ さらに
        out.msg = (go.length > 1 ? `👫 ${go.join("・")} で ${ng.ctx.l}！ わりかん ${share}${U}ずつ・みんな たのしさ+${ng.ctx.f}` : `だれも 来られなかった… ひとりで ${ng.ctx.l}（−${share}${U}・たのしさ+${ng.ctx.f}）`) + (ng.ctx.hob ? `／${p} さんは 趣味 ${ng.ctx.hob}つで さらに たのしさ+${ng.ctx.hob}` : "");
        return "done";
      }
      if (ng.what === "hobby") {
        const h = ng.ctx.h, v = ng.ctx.cost, mine = yes.length ? Math.round(v * 0.7) : v;
        me.hobbies.push(h); me.fun += 2; add(p, -mine);
        for (const q of yes) if (!P[q].hobbies.includes(h)) { P[q].hobbies.push(h); P[q].fun += 2; add(q, -v); }
        out.msg = yes.length ? `👫 ${[p, ...yes].join("・")} で ${HOBBIES[h].e} ${HOBBIES[h].n}を はじめた！ ${p} さんは 30%引きの ${mine}${U}` : `だれも のらなかった… ひとりで ${HOBBIES[h].e} ${HOBBIES[h].n}を はじめた（${v}${U}）`;
        return "done";
      }
      return "bad";
    }
    // 受験：合格率で 合否 → 行き先（分かれ道）を きめる
    function exam(p, i, mi, out) {
      const me = P[p], o = pend.opts[i], node = BOARD[pend.node];
      const rate = o.rate, r = rnd(seed, mi, 9) * 100, ok = r < rate;
      const cost = ok ? o.cost : Math.ceil(o.cost / 4);                      // 落ちたら 受験料だけ
      if (cost && !tuition(p, cost, out)) { me.money -= cost; out.delta[p] = (out.delta[p] || 0) - cost; }
      // 不合格でも、まだ 受けて いない 学校が あれば その場で えらびなおせる（併願）
      const failedL = [...(pend.failedL || []), ...(ok ? [] : [o.l])];
      if (!ok && o.base < 100) {
        const rest = pend.opts.filter(x => !failedL.includes(x.l) && !x.dis && !x.ronin);
        if (rest.some(x => x.base < 100) || (node.l === "大学受験" && rest.length)) {
          if (node.l === "大学受験") rest.push({ l: "📚 浪人する", base: 100, rate: 100, pass: 3, fail: 3, cost: 0, ronin: 1, sub: "予備校で 1年 勉強して、もう一度 受ける" });
          out.exam = { l: o.l, rate, ok: false }; out.tip = "juken"; out.retry = 1;
          out.msg = `💧 ${o.l} は 不合格…（合格率 ${rate}%） → ほかの 学校も 受けられるよ`;
          pend = { kind: "exam", p, node: node.id, opts: rest, failedL, remain: pend.remain };
          return true;
        }
      }
      let to = ok ? o.pass : o.fail;
      if (!ok) { const d = node.v.find(x => x.pass === to && x.base < 100); if (d && failedL.includes(d.l)) { const w = node.v.find(x => x.base >= 100); if (w) to = w.pass; } }
      me.branch[node.id] = to;
      const fx = ok ? o.fx : null;
      if (fx === "hs" || fx === "night_hs") me.edu = Math.max(me.edu, 1);
      if (fx === "senmon") me.edu = Math.max(me.edu, 2);
      if (fx === "uni" || fx === "night_uni") me.edu = Math.max(me.edu, 3);
      if (fx === "grad") me.edu = 4;
      if (fx === "pro_grad") { me.edu = 4; if (me.job) me.sal += 10; }
      if (fx === "certs") { gainSk(me, 2); if (me.job) me.sal += 5; }
      // 行き先が「はたらく 道」なら 見習い・新人として はたらきはじめる。落ちて 公立高校へ 行く ときは 高校卒あつかい
      const dest = node.v.find(x => x.pass === me.branch[node.id]) || {};
      if ((dest.fx === "work0" || dest.fx === "work1") && !me.job) { me.job = J(dest.fx === "work0" ? "見習い" : "新人", 0, "🔰"); me.sal = dest.fx === "work0" ? 9 : 13; }
      if (!ok && dest.fx === "hs") me.edu = Math.max(me.edu, 1);
      out.exam = { l: o.l, rate, ok: o.base >= 100 ? null : ok }; if (o.base < 100) out.tip = "juken";
      out.msg = o.base >= 100 ? `${o.l} を えらんだ` : ok ? `🌸 ${o.l} に 合格！（合格率 ${rate}%）` : `💧 ${o.l} は 不合格…（合格率 ${rate}%）` + failText(node, { ...o, fail: to });
      if (out.sch) out.msg += `／🎓 学費 ${out.sch}${U}は 奨学金で（社会人に なってから 給料から かえす）`;
      pend = null;
    }
    const failText = (node, o) => {
      if (node.l === "高校受験") return o.fail === 2 ? " → 公立高校へ" : " → はたらく 道へ";
      if (node.l === "大学受験") return " → 浪人して もう一度 チャレンジ";
      if (node.l === "再チャレンジ") return " → はたらく 道へ（夜間大学の チャンスも あるよ）";
      if (node.l === "大学院受験") return " → 就職活動へ";
      return "（また チャンスが あるよ）";
    };
    let stopped = null, endAsk = null;
    room.moves.forEach((m, mi) => {
      const d = m.d || {};
      if (stopped) return;
      if (d.k === "finish") { stopped = m.by; pend = null; ev.push({ n: ++evN, mi, by: m.by, k: "finish", delta: {}, msg: "ここで ゲームを おわりに した（いまの 状態で 順位を つける）", path: [] }); return; }
      // 「ここで おわる」は みんなに きく：だれかが「つづける」→ とりやめ、人（ロボ いがい）が ぜんいん「おわる」→ おわり
      if (d.k === "endask") {
        if (!P[m.by] || endAsk) return;
        const need = players.filter(q => q !== m.by && !P[q].cpu);
        if (!need.length) { stopped = m.by; pend = null; ev.push({ n: ++evN, mi, by: m.by, k: "finish", delta: {}, msg: "ここで ゲームを おわりに した（いまの 状態で 順位を つける）", path: [] }); return; }
        endAsk = { by: m.by, need, ok: [] };
        ev.push({ n: ++evN, mi, by: m.by, k: "endask", quiet: 1, delta: {}, msg: "", path: [] });
        return;
      }
      if (d.k === "endvote") {
        if (!endAsk) return;
        if (m.by === endAsk.by && !d.yes) { endAsk = null; ev.push({ n: ++evN, mi, by: m.by, k: "endno", quiet: 1, delta: {}, msg: "", path: [] }); return; }   // 言いだした 人が とりけし
        if (!endAsk.need.includes(m.by) || endAsk.ok.includes(m.by)) return;
        if (!d.yes) { ev.push({ n: ++evN, mi, by: m.by, k: "endno", delta: {}, msg: `${m.by} さんは まだ つづけたい みたい。ゲームを つづけるよ`, path: [] }); endAsk = null; return; }
        endAsk = { ...endAsk, ok: [...endAsk.ok, m.by] };
        if (endAsk.need.every(q => endAsk.ok.includes(q))) {
          stopped = endAsk.by; pend = null; endAsk = null;
          ev.push({ n: ++evN, mi, by: m.by, k: "finish", delta: {}, msg: "みんなで きめて、ここで ゲームを おわりに した（いまの 状態で 順位を つける）", path: [] });
        } else ev.push({ n: ++evN, mi, by: m.by, k: "endvote", quiet: 1, delta: {}, msg: "", path: [] });
        return;
      }
      if (d.k === "ready") {               // みんなで 読む 合図：「読んだ！」（force：まだの 人を またずに はじめる）
        const g = pend && pend.gate;
        if (g && !g.open && P[m.by] && (g.need.includes(m.by) || m.by === pend.p)) {
          const ok = g.ok.includes(m.by) ? g.ok : [...g.ok, m.by];
          pend = { ...pend, gate: { ...g, ok, open: !!d.force || g.need.every(q => ok.includes(q)) } };
          ev.push({ n: ++evN, mi, by: m.by, k: "ready", quiet: 1, delta: {}, msg: "", path: [] });
        }
        return;
      }
      const shut = !!(pend && pend.gate && !pend.gate.open);       // みんなが 読む までは 答え・へんじ・入札・きめるを うけつけない
      if (shut && ["reply", "bid", "qans", "nego", "pick"].includes(d.k)) return;
      if (d.k === "reply") {
        if (pend && pend.kind === "nego" && pend.to.includes(m.by) && +d.r === pend.round && !pend.replies[m.by]) {
          const q = m.by, rep = { yes: !!d.yes };
          if (rep.yes && pend.what === "loan") { rep.amt = Math.max(0, Math.min(Math.round(+d.amt || 0), Math.max(0, P[q].money), pend.ctx.need)); rep.rate = RATES.includes(+d.rate) ? +d.rate : 5; if (!rep.amt) rep.yes = false; }
          if (rep.yes && pend.what === "partner") rep.rate = RATES.includes(+d.rate) ? +d.rate : 5;
          if (rep.yes && pend.what === "race") { rep.h = [0, 1, 2, 3].includes(+d.h) ? +d.h : 0; if (P[q].money < 10) rep.yes = false; }
          const AMTS = { guar: [100, 200, 300, 500, 1000], fund: [10, 30, 50, 100], wedding: [3, 5, 10], lotto: [1, 3, 5], gift: [1, 3, 5, 10] }[pend.what];
          if (rep.yes && AMTS) { rep.amt = AMTS.includes(+d.amt) ? +d.amt : AMTS[0]; if (pend.what !== "guar" && rep.amt > Math.max(0, P[q].money)) rep.yes = false; if (pend.what === "guar" && rep.amt > Math.max(0, P[q].money)) rep.yes = false; }
          pend = { ...pend, replies: { ...pend.replies, [q]: rep } };
          ev.push({ n: ++evN, mi, by: q, k: "reply", quiet: 1, delta: {}, msg: "", path: [] });
        }
        return;
      }
      if (d.k === "bid") {               // オークションの 入札：前より 10 以上 高く、自分の 現金まで。いま いちばんの 人は 続けて 出せない
        if (pend && pend.kind === "nego" && pend.what === "auction" && P[m.by]) {
          const c = pend.ctx, a = Math.round(+d.a || 0), min = c.top ? c.top + 10 : c.start;
          if (a >= min && a <= aucCap(P[m.by]) && m.by !== c.by && a <= c.start * 5) {
            pend = { ...pend, ctx: { ...c, top: a, by: m.by, bids: c.bids + 1, log: [...(c.log || []).slice(-4), { q: m.by, a }] } };
            ev.push({ n: ++evN, mi, by: m.by, k: "bid", quiet: 1, delta: {}, msg: "", path: [] });
          }
        }
        return;
      }
      if (d.k === "qans") {              // クイズの 早押し：番の 人いがいも 1回だけ こたえられる（サーバーに とどいた 順）
        if (pend && pend.kind === "quiz" && m.by !== pend.p && P[m.by] && !(pend.fast || []).some(x => x.q === m.by) && +d.i >= 0 && +d.i < pend.opts.length
            && (!V6 || canFast(m.by, pend))) {
          pend = { ...pend, fast: [...(pend.fast || []), { q: m.by, i: +d.i, ok: +d.i === pend.ans }] };
          ev.push({ n: ++evN, mi, by: m.by, k: "qans", quiet: 1, delta: {}, msg: "", path: [] });
        }
        return;
      }
      if (!turn || m.by !== turn) return;
      const p = turn, me = P[p];
      const out = { n: ++evN, mi, by: p, k: d.k, delta: {}, msg: "", path: [] };
      if (d.k === "spin" && !pend) {
        spins++;
        const r = Math.floor(rnd(seed, mi, 0) * 6) + 1;
        out.roll = r;
        if (arrive(p, walk(p, r, out, mi), mi, out)) nextTurn();
        ev.push(out); flushSkip();
      } else if (d.k === "nego" && pend && pend.kind === "nego" && pend.p === p) {
        out.kind = "nego";
        const remain = pend.remain || 0, r = negoAct(p, d, mi, out);
        if (r === "bad") return;
        if (r === "done") {
          pend = null;
          if (remain && !me.done && !me.skip) {
            out.msg += ` → のこり ${remain}マス すすむ`;
            const was = out.msg;
            if (arrive(p, walk(p, remain, fresh(out), mi), mi, out)) nextTurn();
            if (was && !String(out.msg).startsWith(was)) out.msg = was + "／" + out.msg;      // つぎの マスで また 相談に なっても、結果の ことばを 消さない
          }
          else nextTurn();
        }
        ev.push(out); flushSkip();
      } else if (d.k === "pick" && pend && pend.p === p && d.i >= 0 && d.i < pend.opts.length && !pend.opts[d.i].dis) {
        out.kind = pend.kind;
        if (pend.kind === "fork") {
          const o = pend.opts[d.i], node = pend.node, remain = pend.remain;
          me.branch[node] = d.i;
          if (o.fx === "free" && !me.free) { me.free = true; me.civil = false; if (me.sal) me.sal = Math.round(me.sal * 0.7); }
          let civilMsg = "";
          if (o.fx === "civil" && V5) {         // 版 5：公務員は 試験に 合格したら 公共・法律の しごとを えらぶ。落ちたら 会社の 道
            const rate = civilRate(me), ok = rnd(seed, mi, 33) * 100 < rate, pubs = poolOf(me).filter(j => j.c === "pub");
            if (ok && pubs.length) {
              pend = { kind: "civiljob", p, node, remain, ask: `🏛️ 公務員試験に 合格！（合格率 ${rate}%）どの しごとに つく？`,
                       opts: [...pubs.map(j => { const s = salFor(me, j); return { l: `${j.e} ${j.n}`, chip: chipOf(j), big: bigSal(me, s), sub: "景気に 左右されにくい", more: `ふつう ${j.s}${U}・スキル ${effSk(me, j.c)}で ${skPct(me, j) >= 0 ? "+" : ""}${skPct(me, j)}%`, job: j, s }; }).sort((a, b) => b.s - a.s),
                              ...(me.job ? [{ l: `いまの しごとを つづける（${me.job.e} ${me.job.n}）`, sub: `給料 ${me.sal}${U}`, keep: 1 }] : [])] };
              out.msg = `🏛️ 公務員試験に 合格！（合格率 ${rate}%）`; ev.push(out); flushSkip(); return;
            }
            me.branch[node] = 0;           // 会社の 道へ
            civilMsg = `🏛️ 公務員試験は ${ok ? "合格したけど 学歴に あう 空きが なかった" : `不合格…（合格率 ${rate}%）`} 会社で がんばる／`;
          } else if (o.fx === "civil" && !me.civil) { me.civil = true; me.free = false; if (me.sal) me.sal = Math.round(me.sal * 0.9); }
          if (o.fx === "ceo") me.ceo = true;
          pend = null;
          out.msg = (civilMsg ? civilMsg.slice(0, -1) : `${o.l} を えらんだ`) + (remain ? ` → のこり ${remain}マス すすむ` : "");
          if (!remain || arrive(p, walk(p, remain, fresh(out), mi), mi, out)) nextTurn();
        } else {
          const remain = pend.remain || 0;
          const again = pend.kind === "exam" ? exam(p, d.i, mi, out) : choose(p, d.i, mi, out);
          if (!again) {
            if (remain && !me.done && !me.skip) { out.msg += ` → のこり ${remain}マス すすむ`; if (arrive(p, walk(p, remain, fresh(out), mi), mi, out)) nextTurn(); }
            else nextTurn();
          }
        }
        ev.push(out); flushSkip();
      }
    });
    let over = null;
    if ((order.length === n || stopped) && n) {
      const grow = Object.fromEntries(players.map(p => [p, score(p).total - base[p]]));
      const ranks = [...players].sort((a, b) => grow[b] - grow[a] || score(b).total - score(a).total);
      const totalRanks = [...players].sort((a, b) => score(b).total - score(a).total);
      over = { winners: [ranks[0]], ranks, totalRanks, grow, base, base3, phase: ph, stopped: !!stopped,
               text: (stopped ? "途中で おわり／" : "") + `第${ph}期 ${PHASES[ph].n}の 順位：` + ranks.map((p, i) => `${i + 1}位 ${p}（${grow[p] >= 0 ? "+" : ""}${grow[p]}ポイント）`).join("・")
                     + (ph > 1 ? "／通算：" + totalRanks.map(p => `${p} ${score(p).total}`).join("・") : "") };
    }
    if (stopped) turn = null;
    for (const p of players) { const x = P[p]; x.hval = hValue(x); x.bidCap = aucCap(x);
      x.skE = effSk(x); x.skTop = topSk(x); x.skCat = V5 ? curC(x) : ""; x.skTopCat = V5 ? topC(x) : ""; }        // 画面用：つかう スキル（版 5 は フリー＋職種）
    return { phase: ph, players, P, turn, pend, ev, over, order, base, endAsk, econ: econAt(), score: Object.fromEntries(players.map(p => [p, score(p)])) };
  }

  // ---------------------------------------------------------------- 画面
  // 横長の 画面では 左→右、スマホを 縦に 持つと 上→下 に すすむ（同じ 盤を 回して つかう）
  const SQ = 76, STEP = 112, GAP = 165, PAD = 90;
  const CAT = { money: "m", allget: "m", allpay: "m", retire: "m", freework: "m", invest: "m",
                quiz: "s", study: "s", teacher: "s", juku: "s", skill: "s", cert: "s",
                fun: "f", hobby: "f", hbonus: "f", casino: "f", lottery: "f", horse: "f",
                pay: "w", job: "w", promote: "w", mgr: "w", offer: "w", change: "w", keiki: "w", adv: "w",
                marry: "l", baby: "l", house: "l", kids: "l",
                exam: "x", fork: "x", promo: "x", auto: "x", start: "g", goal: "g", fin: "g", health: "l", home: "l", hire: "w", sale: "w", vote: "n", gift: "f", baito: "s", fame: "n", koen: "n" };
  const LEGEND = [["m", "お金"], ["s", "学問・スキル"], ["n", "名声"], ["f", "あそび・趣味"], ["w", "しごと"], ["l", "家族・家"], ["x", "受験・分かれ道"]];
  // 下の バーの ルーレットボタン（本物の ルーレットと 同じ 6色）
  const WHEEL_ICON = `<svg viewBox="-112 -122 224 234" width="100%" height="100%" aria-hidden="true"><circle r="104" fill="#fff"/><path d="M0 0 L0.0 -95.0 A95 95 0 0 1 82.3 -47.5 Z" fill="#ff8a65" stroke="#fff" stroke-width="5"/><path d="M0 0 L82.3 -47.5 A95 95 0 0 1 82.3 47.5 Z" fill="#ffd54f" stroke="#fff" stroke-width="5"/><path d="M0 0 L82.3 47.5 A95 95 0 0 1 0.0 95.0 Z" fill="#81c784" stroke="#fff" stroke-width="5"/><path d="M0 0 L0.0 95.0 A95 95 0 0 1 -82.3 47.5 Z" fill="#64b5f6" stroke="#fff" stroke-width="5"/><path d="M0 0 L-82.3 47.5 A95 95 0 0 1 -82.3 -47.5 Z" fill="#ba68c8" stroke="#fff" stroke-width="5"/><path d="M0 0 L-82.3 -47.5 A95 95 0 0 1 -0.0 -95.0 Z" fill="#f06292" stroke="#fff" stroke-width="5"/><circle r="22" fill="#fff"/><path d="M-20 -118 L20 -118 L0 -84 Z" fill="#e2582f" stroke="#fff" stroke-width="5" stroke-linejoin="round"/></svg>`;
  const BAND_COLORS = ["#e6f4ff", "#eaf7ea", "#fff6e3", "#f1ecff", "#ffeef2", "#e9f6ef", "#fff9e0", "#fff1d6"];
  // まちあるきマップ：道は ゆるく くねる（道ごとに ちがう カーブ・近すぎる 所は 押し広げる）
  function makeLayout(ph, vert) {
    const BOARD = BOARDS[ph].nodes, STAGES = BOARDS[ph].stages;
    const MAXLANE = Math.max(...BOARD.map(n => Math.abs(n.lane))), MAXCOL = Math.max(...BOARD.map(n => n.col));
    const stageAt = id => { let t = STAGES[0]; for (const x of STAGES) if (id >= x[0]) t = x; return t; };
    // うねり：なめらかな ノイズを 重ねて、まっすぐな 所・大きく 曲がる 所・小きざみに ゆれる 所を まぜる（期ごとに ちがう 形）
    const NR = rng(ph * 131 + 17), NT = Array.from({ length: 512 }, () => NR() * 2 - 1);
    const noise = x => { const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10); const a0 = NT[((i % 512) + 512) % 512], a1 = NT[(((i + 1) % 512) + 512) % 512]; return a0 + (a1 - a0) * u; };
    const WAVE = 36, LW = 34, MINSEP = 110, OUT = 190, mid = MAXLANE * GAP + PAD + WAVE + LW + OUT;
    const AC0 = (a, c) => vert ? { x: c, y: a } : { x: a, y: c };          // a＝すすむ 方向、c＝よこ（レーン）方向
    const AL = p => vert ? p.y : p.x, CR = p => vert ? p.x : p.y;            // 画面の 点 → すすむ 方向・よこ方向
    // ① 地図 全体の ゆったりした うねり
    const wv = a => { const x = a / STEP, amp = 0.4 + 0.6 * (noise(x / 11 + 40) + 1) / 2; return WAVE * amp * noise(x / 4.6) + 16 * noise(x / 10 + 300); };
    const AC = (a, c) => AC0(a, c + wv(a));
    // ② 目じるしの 位置（マスの 列・レーン）。レーンごとに 少し ずらして、近すぎたら 押し広げる
    const aOf = id => PAD + BOARD[id].col * STEP;
    const cOff = {};
    const byCol = {}; BOARD.forEach(n => (byCol[n.col] = byCol[n.col] || []).push(n));
    for (const col in byCol) {
      const ns = byCol[col].slice().sort((x, y) => x.lane - y.lane);
      const c = ns.map(n => mid + n.lane * GAP + LW * noise(n.col / 3.1 + 60 + n.lane * 41.3));
      for (let it = 0; it < 8; it++) for (let q = 0; q + 1 < ns.length; q++) {
        const need = MINSEP * Math.max(0.5, (ns[q + 1].lane - ns[q].lane)), d = c[q + 1] - c[q];
        if (d < need) { c[q] -= (need - d) / 2; c[q + 1] += (need - d) / 2; }
      }
      ns.forEach((n, q) => cOff[n.id] = c[q]);
    }
    const cOf = id => cOff[id];
    // となりの 道までの あき（よこに ふくらんで いい はば）
    const roomOf = id => { const n = BOARD[id], ns = byCol[n.col], c = cOf(id); let up = OUT + 20, dn = OUT + 20;
      for (const o of ns) if (o.id !== id) { const d = cOf(o.id) - c; if (d > 0) up = Math.min(up, d / 2 - 46); else dn = Math.min(dn, -d / 2 - 46); }
      return { up: Math.max(4, up), dn: Math.max(4, dn) }; };
    const along = PAD * 2 + MAXCOL * STEP, across = mid * 2;
    const W = vert ? across : along, H = vert ? along : across;
    const r2 = v => Math.round(v * 10) / 10;
    const toD = pts => pts.map((p, i) => (i ? "L" : "M") + r2(p.x) + "," + r2(p.y)).join("");
    const prevs = {}; BOARD.forEach(n => n.next.forEach(m => (prevs[m] = prevs[m] || []).push(n.id)));
    const pick = (ids, lane) => !ids || !ids.length ? null : ids.find(x => BOARD[x].lane === lane) ?? ids[0];
    // 目じるしどうしを なめらかに つなぐ（a, c の 点の ならび）。分かれ道・合流の 根もとは まっすぐ 出て ふわっと 広がる
    const hermite = (a, b, n = 16) => {
      const a1 = aOf(a), a2 = aOf(b), c1 = cOf(a), c2 = cOf(b);
      const p0 = pick(prevs[a], BOARD[a].lane), p3 = pick(BOARD[b].next, BOARD[b].lane);
      let m1 = p0 != null ? (c2 - cOf(p0)) / 2 : c2 - c1, m2 = p3 != null ? (cOf(p3) - c1) / 2 : c2 - c1;
      if (BOARD[a].next.length > 1) m1 = 0;
      if ((prevs[b] || []).length > 1) m2 = 0;
      if (BOARD[a].lane !== BOARD[b].lane) {
        // レーンを かえる 道：分かれ道では 根もとで すぐ よこへ、合流では 最後に よこへ（となりの マスの そばを 通らない）
        const fork = BOARD[a].next.length > 1, merge = (prevs[b] || []).length > 1, d = c2 - c1;
        if (fork && !merge) { m1 = 1.6 * d; m2 = 0; }
        else if (merge && !fork) { m1 = 0; m2 = 1.6 * d; }
        else { m1 *= 0.3; m2 *= 0.3; }
      }
      return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, t2 = t * t, t3 = t2 * t;
        return { a: a1 + (a2 - a1) * t, c: (2 * t3 - 3 * t2 + 1) * c1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c2 + (t3 - t2) * m2 }; });
    };
    const toXY = q => AC(q.a, q.c);
    // ③ 一本道の 区間（チェーン）ごとに「性格」を きめて 不規則に くねらせ、マスは 道の 長さに そって 置きなおす
    const nodePos = {}, edgePts = {};
    const chainNext = id => { const n = BOARD[id]; if (n.next.length !== 1) return null; const m = n.next[0]; return BOARD[m].lane === n.lane && (prevs[m] || []).length === 1 ? m : null; };
    const inChain = new Set();
    const STYLES = ["straight", "wave", "wiggle", "bump", "wave", "bulge", "wiggle", "bump"];
    for (const n of BOARD) {
      const pv = (prevs[n.id] || []).length === 1 ? prevs[n.id][0] : null;
      if (pv != null && chainNext(pv) === n.id) continue;                 // チェーンの 先頭だけ から 歩く
      const ids = [n.id]; let x = n.id; while ((x = chainNext(x)) != null) ids.push(x);
      const k = ids.length - 1; if (k < 3) continue;
      // 長い 区間は いくつかに 分けて、区切りごとに 性格を かえる
      const parts = []; for (let s0 = 0; s0 < k;) { const R = rng(ph * 977 + ids[s0] * 31); const len = Math.min(k - s0, 3 + Math.floor(R() * 6)); parts.push([s0, s0 + (k - s0 - len < 3 ? k - s0 : len)]); s0 = parts[parts.length - 1][1]; }
      for (const [s0, s1] of parts) {
        const seg = ids.slice(s0, s1 + 1), kk = seg.length - 1;
        if (kk < 2) { for (let q = 0; q < kk; q++) { const P = hermite(seg[q], seg[q + 1]).map(toXY); edgePts[seg[q] + ">" + seg[q + 1]] = P; } continue; }
        const R = rng(ph * 7919 + seg[0] * 131);
        const style = STYLES[Math.floor(R() * STYLES.length)], side = R() < 0.5 ? -1 : 1, ph0 = R() * 100;
        const base = []; for (let q = 0; q < kk; q++) { const h = hermite(seg[q], seg[q + 1], 24); base.push(...(q ? h.slice(1) : h)); }
        const rooms = seg.map(roomOf);
        const N = base.length - 1;
        const disp = (u) => {                                              // u: 0..1（区間の 中の 位置）→ よこの ずれ
          const env = Math.pow(Math.sin(Math.PI * u), 0.6);
          switch (style) {
            case "straight": return env * 8 * noise(u * 3 + ph0);
            case "wave": return env * 105 * noise(u * (1.2 + kk / 3) + ph0);
            case "wiggle": return env * (30 * Math.sin(u * Math.PI * kk * (1.1 + R.k)) + 30 * noise(u * 2 + ph0));
            case "bump": { const w = 0.12 + 0.1 * R.k, c0 = 0.3 + 0.4 * R.k2, t = 1 / (1 + Math.exp(-(u - (c0 - w)) * 28)) - 1 / (1 + Math.exp(-(u - (c0 + w)) * 28)); return side * 135 * t + env * 10 * noise(u * 5 + ph0); }
            case "bulge": return side * 160 * Math.pow(Math.sin(Math.PI * u), 1.6) + env * 14 * noise(u * 4 + ph0);
          }
          return 0;
        };
        R.k = R(); R.k2 = R();
        const pts = base.map((q, i) => {
          const u = i / N, f = u * kk, j = Math.min(kk - 1, Math.floor(f)), t = f - j;
          const up = rooms[j].up + (rooms[j + 1].up - rooms[j].up) * t, dn = rooms[j].dn + (rooms[j + 1].dn - rooms[j].dn) * t;
          let d = disp(u); d = d > 0 ? up * Math.tanh(d / up) : -dn * Math.tanh(-d / dn);
          return toXY({ a: q.a, c: q.c + d });
        });
        // 道の 長さに そって マスを 等間かくに
        const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
        const at = s => { let i = 1; while (i < pts.length - 1 && L[i] < s) i++; const f = L[i] > L[i - 1] ? (s - L[i - 1]) / (L[i] - L[i - 1]) : 0; return { i, p: { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f } }; };
        const tot = L[L.length - 1], marks = seg.map((_, q) => at(tot * q / kk));
        seg.forEach((id, q) => { if (q > 0 && q < kk) { nodePos[id] = marks[q].p; inChain.add(id); } });
        for (let q = 0; q < kk; q++) {
          const A = marks[q], B = marks[q + 1];
          edgePts[seg[q] + ">" + seg[q + 1]] = [q ? A.p : pts[0], ...pts.slice(A.i, B.i), q + 1 < kk ? B.p : pts[pts.length - 1]];
        }
      }
    }
    const pos = id => nodePos[id] || toXY({ a: aOf(id), c: cOf(id) });
    // ステージの 帯（まちの 区）
    const bands = STAGES.map(([id, l], k) => {
      const a0 = aOf(id) - STEP / 2, a1 = k + 1 < STAGES.length ? aOf(STAGES[k + 1][0]) - STEP / 2 : along;
      const r = vert ? { left: 0, top: a0, width: W, height: a1 - a0 } : { left: a0, top: 0, width: a1 - a0, height: H };
      return { l, c: BAND_COLORS[k % BAND_COLORS.length], a0, s: Object.fromEntries(Object.entries(r).map(([k2, v]) => [k2, v + "px"])) };
    });
    // 道：くねる 車道。コースを またぐ「わき道」は 点線＋ 橋
    const E = BOARD.flatMap(n => n.next.map(m => ({ a: n.id, b: m, l1: n.lane, l2: BOARD[m].lane, a1: aOf(n.id), a2: aOf(m) })));
    const laneRoad = (a, L) => E.find(e => e.l1 === L && e.l2 === L && e.a1 < a && e.a2 > a);
    const lanesBetween = (l1, l2) => { const out = []; for (let L = -MAXLANE; L <= MAXLANE + 1e-6; L += 0.5) if (L > Math.min(l1, l2) + 1e-6 && L < Math.max(l1, l2) - 1e-6) out.push(L); return out; };
    const crossing = e => e.l1 !== e.l2 && lanesBetween(e.l1, e.l2).some(L => laneRoad(e.a1 + (e.a2 - e.a1) * Math.abs((L - e.l1) / (e.l2 - e.l1)), L));
    const roads = [], paths = [], bridges = [];
    for (const e of E) if (!crossing(e)) { const key = e.a + ">" + e.b; const P = edgePts[key] || (edgePts[key] = hermite(e.a, e.b).map(toXY)); roads.push(toD(P)); }
    // ある レーンの 道で、すすむ 方向の 位置が am の 点（と 向き）
    const onLane = (am, L) => { let best = null;
      for (const e of E) if (e.l1 === L && e.l2 === L && !crossing(e)) { const P = edgePts[e.a + ">" + e.b]; for (let i = 0; i + 1 < P.length; i++) { const u = AL(P[i]) - am, v = AL(P[i + 1]) - am; if (u * v <= 0) { const f = u === v ? 0 : u / (u - v); const p = { x: P[i].x + (P[i + 1].x - P[i].x) * f, y: P[i].y + (P[i + 1].y - P[i].y) * f, ang: Math.atan2(P[i + 1].y - P[i].y, P[i + 1].x - P[i].x) * 180 / Math.PI }; if (!best) best = p; } } }
      return best; };
    let k = 0;
    for (const e of E) if (crossing(e)) {
      // マスの すきま（列と 列の あいだ）を 通る わき道
      const pa = pos(e.a), pb = pos(e.b), am = (AL(pa) + AL(pb)) / 2 + ((k++ % 3) - 1) * 8;
      const m1 = onLane(am, e.l1) || AC(am, cOf(e.a)), m2 = onLane(am, e.l2) || AC(am, cOf(e.b));
      const P = [pa, { x: m1.x, y: m1.y }, { x: m2.x, y: m2.y }, pb];
      edgePts[e.a + ">" + e.b] = P;
      paths.push(toD(P));
      for (const L of lanesBetween(e.l1, e.l2)) { const rp = onLane(am, L); if (!rp) continue;
        const tt = (CR(rp) - CR(m1)) / ((CR(m2) - CR(m1)) || 1), q = { x: m1.x + (m2.x - m1.x) * tt, y: m1.y + (m2.y - m1.y) * tt };
        if (!bridges.some(o => Math.abs(o.x - q.x) < 30 && Math.abs(o.y - q.y) < 30)) bridges.push({ ...q, rot: r2(rp.ang + 90) }); }
    }
    // 区の さかいめを 流れる 川（1つ おき）＋ 道が 川を わたる ところに 橋の 手すり
    const rivers = [], rails = [];
    bands.forEach((b, i) => {
      if (i === 0 || i % 2) return;
      const riverA = c => b.a0 + 16 * noise(c / 90 + i * 37) + 6 * noise(c / 30 + i * 11), pts = [];
      for (let c = -40; c <= across + 40; c += 20) pts.push(AC0(riverA(c), c));
      rivers.push(toD(pts));
      for (const e of E) if (!crossing(e)) { const P = edgePts[e.a + ">" + e.b];
        for (let j = 0; j + 1 < P.length; j++) { const u = AL(P[j]) - riverA(CR(P[j])), v = AL(P[j + 1]) - riverA(CR(P[j + 1]));
          if (u * v <= 0 && u !== v) { const f = u / (u - v); rails.push({ x: r2(P[j].x + (P[j + 1].x - P[j].x) * f), y: r2(P[j].y + (P[j + 1].y - P[j].y) * f), rot: r2(Math.atan2(P[j + 1].y - P[j].y, P[j + 1].x - P[j].x) * 180 / Math.PI) }); break; } } }
    });
    // コースの 横の かざり
    const allPts = Object.values(edgePts).flat();
    // 道の 点を 40px の ます目に わけて おく（近くを さがすのを はやく）
    const GC = 40, grid = new Map(), gk = (i, j) => i * 100003 + j;
    for (const o of allPts) { const k2 = gk(Math.floor(o.x / GC), Math.floor(o.y / GC)); (grid.get(k2) || grid.set(k2, []).get(k2)).push(o); }
    const inBox = (x, y, hx, hy) => { for (let i = Math.floor((x - hx) / GC); i <= Math.floor((x + hx) / GC); i++) for (let j = Math.floor((y - hy) / GC); j <= Math.floor((y + hy) / GC); j++) { const g = grid.get(gk(i, j)); if (g && g.some(o => Math.abs(o.x - x) < hx && Math.abs(o.y - y) < hy)) return true; } return false; };
    const nearRoad = (q, d) => inBox(q.x, q.y, d, d) && allPts.some(o => Math.abs(o.x - q.x) < d && Math.abs(o.y - q.y) < d && Math.hypot(o.x - q.x, o.y - q.y) < d);
    const pts = BOARD.map(nd => pos(nd.id));
    // 期に あった 場面イラスト：道の そばの あいている 所に、すすむ 方向へ 均等に
    const scenes = [];
    if (SCENES && SCENES.byPhase[ph]) {
      const ids = SCENES.byPhase[ph].slice(), rs = rng(ph * 4111 + 3);
      for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rs() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      const SW = SCENES.W, SH = SCENES.H, every = 700, n = Math.floor((along - PAD * 2) / every);
      const free = (x, y) => { if (x - SW / 2 < 8 || y - SH / 2 < 8 || x + SW / 2 > W - 8 || y + SH / 2 > H - 8) return false;
        const hx = SW / 2 + 22, hy = SH / 2 + 22;
        if (inBox(x, y, hx, hy)) return false;
        if (pts.some(o => Math.abs(o.x - x) < SW / 2 + 44 && Math.abs(o.y - y) < SH / 2 + 44)) return false;
        return !scenes.some(o => Math.abs(o.x - x) < SW + 30 && Math.abs(o.y - y) < SH + 30); };
      const dRoad = (x, y) => { for (let r = 1; r < 12; r++) if (inBox(x, y, SW / 2 + 22 + r * 20, SH / 2 + 22 + r * 20)) return r; return 99; };
      for (let k = 0; k < n; k++) {
        const a = PAD + (k + 0.5) * every; let best = null;
        for (const da of [0, -90, 90, -180, 180]) for (let c = 60; c < across - 60; c += 24) {
          const q = AC0(a + da, c); if (!free(q.x, q.y)) continue;
          const sc = dRoad(q.x, q.y) + Math.abs(da) * 0.4;
          if (!best || sc < best.sc) best = { ...q, sc };
        }
        if (best) scenes.push({ x: r2(best.x), y: r2(best.y), id: ids[scenes.length % ids.length] });
      }
    }
    const decor = [], r = rng(20261204);
    BOARD.forEach((nd, i) => {
      if (i % 2 || r() < 0.35) return;
      const th = [0, 0, DECOR_THEMES[stageAt(nd.id)[2]] || DECOR_THEMES.park];
      for (const dc of r() < 0.5 ? [-1, 1] : [1, -1]) {
        const q = AC(aOf(nd.id) + (r() - 0.5) * 16, cOf(nd.id) + dc * (SQ / 2 + 30));
        if (q.x < 24 || q.y < 24 || q.x > W - 24 || q.y > H - 24 || nearRoad(q, 40) || scenes.some(o => Math.abs(o.x - q.x) < 92 && Math.abs(o.y - q.y) < 72) || pts.some(o => Math.abs(o.x - q.x) < 60 && Math.abs(o.y - q.y) < 60) || decor.some(o => Math.abs(o.x - q.x) < 44 && Math.abs(o.y - q.y) < 44)) continue;
        decor.push({ ...q, a: th[2][Math.floor(r() * th[2].length)] }); break;
      }
    });
    // 小さな 木（すきまを うめる・道や マスから はなす）
    const trees = [], rt = rng(7 + ph);
    for (let i = 0; i < Math.round(W * H / 26000); i++) {
      const x = 16 + rt() * (W - 32), y = 16 + rt() * (H - 32);
      const near = pts.some(o => Math.abs(o.x - x) < 56 && Math.abs(o.y - y) < 56) || nearRoad({ x, y }, 34) || scenes.some(o => Math.abs(o.x - x) < 80 && Math.abs(o.y - y) < 60) || decor.some(o => Math.hypot(o.x - x, o.y - y) < 36) || trees.some(o => Math.hypot(o.x - x, o.y - y) < 30);
      if (!near) trees.push({ x: r2(x), y: r2(y), s: r2(0.8 + rt() * 0.5), c: ["#76c062", "#6ab45a", "#86cc6c"][i % 3] });
    }
    const along2 = (from, to) => edgePts[from + ">" + to] || (edgePts[to + ">" + from] ? edgePts[to + ">" + from].slice().reverse() : [pos(from), pos(to)]);
    return { vert, pos, W, H, bands, roads, paths, bridges, decor, rivers, rails, trees, scenes, along: along2 };
  }
  const LAYOUTS = {};
  const layoutFor = ph => LAYOUTS[ph] || (LAYOUTS[ph] = { h: makeLayout(ph, false), v: makeLayout(ph, true) });
  const artSvg = a => `<svg viewBox="0 0 40 40" width="40" height="40">${ART[a]}</svg>`;
  const CHR_COLORS = ["#e0533d", "#2f7ae5", "#2aa267", "#d6941b", "#8a4fd8", "#e04f9a"];

  const life = {
    name: pack.name, emoji: pack.emoji, desc: pack.desc,
    options: [{ key: "phase", label: "どの 期を あそぶ？", def: 1, choices: Object.keys(PHASES).map(Number).map(k => [k, "①②③④"[k - 1] + " " + PHASES[k].n]) }],
    chars: true,
    state: lifeState,
    overlay: true,          // 画面いっぱいの とき、ボタンを 地図の 上に のせる
    // おわった あと：同じ メンバーで つぎの 期へ（ボタンの 文字。つぎが ないときは 空）
    nextPhase: room => { const ph = phaseOf(room); return PHASES[ph + 1] ? `同じ メンバーで 第${ph + 1}期 ${PHASES[ph + 1].n}へ` : ""; },
    // 待っている 部屋：期の えらびなおし・セーブで つづける か 設定を えらぶ か
    waitView: {
      props: ["room", "me", "act"],
      setup(props) {
        const ph = computed(() => phaseOf(props.room));
        const mine = computed(() => (props.room.setup || {})[props.me]);
        const save = computed(() => props.room.lifesave);
        const canSave = computed(() => !!save.value && +save.value.phase === ph.value - 1);
        const ans = reactive({ edu: 3, type: "bal", work: "company", fam: "kids", ret: "retired" });
        if (mine.value && mine.value.mode === "preset" && mine.value.a) Object.assign(ans, mine.value.a);
        const isHost = computed(() => props.room.host === props.me);
        const setPhase = k => props.act("opts", { opts: { ...(props.room.opts || {}), phase: k } });
        const useSave = () => props.act("setup", { mode: "save" }, "セーブの ステータスで 参加する？");
        const usePreset = () => props.act("setup", { mode: "preset", a: { ...ans } }, "この 設定で 参加する？");
        const cards = computed(() => drawTypes(props.room, props.me).map(i => ({ ...ARCHETYPES[i], i })));
        const useType = c => props.act("setup", { mode: "type", t: c.i }, `「${c.e} ${c.n}」で 参加する？`);
        const SN = { study: "学問", skill: "スキル", fun: "たのしさ", fame: "名声", hob: "趣味" };
        const strong = c => Object.entries(c.tilt || {}).filter(([, v]) => v > 0).map(([k]) => SN[k]).join("・") + (Object.values(c.tilt || {}).some(v => v > 0) ? "が とくい" : "");
        // セーブが ある ときは、さきに「セーブで つづける／最初から」を えらぶ
        const pickNew = ref(!!(mine.value && mine.value.mode === "preset"));
        const startNew = () => { pickNew.value = true; };
        const back = () => { pickNew.value = false; };
        const who = computed(() => props.room.players.filter(p => !p.cpu).map(p => ({ n: p.name, s: (props.room.setup || {})[p.name] })));
        return { cards, useType, strong, pickNew, startNew, back, ph, mine, save, canSave, ans, isHost, setPhase, useSave, usePreset, who, PHASES, SETUP_Q, SETUP_FOR, EDU, IH };
      },
      template: `
      <div class="lfw">
        <div class="h3s">どの 期を あそぶ？</div>
        <div class="chips"><button v-for="k in [1, 2, 3, 4]" :key="k" class="chip" :class="{ on: ph === k }" :disabled="!isHost" @click="setPhase(k)">{{ '①②③④'[k - 1] }} {{ PHASES[k].n }}</button></div>
        <small class="muted">{{ PHASES[ph].age }}{{ isHost ? '' : '（えらぶのは 部屋を つくった 人）' }}</small>
        <template v-if="ph > 1">
          <template v-if="canSave && !pickNew">
            <div class="lfw-q">セーブデータが あります。どうやって はじめる？</div>
            <div class="lfw-two">
              <button class="lfw-big" :class="{ on: mine && mine.mode === 'save' }" @click="useSave">
                <b>💾 セーブで つづける</b>
                <small>第{{ save.phase }}期の おわり：{{ EDU[save.edu] }}・お金 {{ save.money }}${U}・{{ save.retired ? '年金ぐらし' : save.job ? save.job.n : 'しごと なし' }}・学問 {{ save.study }}・スキル {{ save.skill }}・名声 {{ save.fame || 0 }}</small>
                <em v-if="mine && mine.mode === 'save'">✅ これで 参加中</em></button>
              <button class="lfw-big" @click="startNew"><b>🆕 最初から</b><small>設定を えらんで「ふつう」の ステータスから</small></button>
            </div>
          </template>
          <div v-else class="lfw-box" :class="{ on: mine && mine.mode === 'type' }">
            <b>🃏 人物タイプを 1つ えらぶ</b>
            <small>{{ canSave ? '' : '第' + (ph - 1) + '期の セーブが ないので、' }}くじで 引いた 3枚から えらんでね。学歴・しごと・家族などは タイプに あわせて ゲームが きめるよ（はじまる ときに 発表）</small>
            <div class="lfw-types">
              <button v-for="c in cards" :key="c.i" class="lfw-type" :class="{ on: mine && mine.mode === 'type' && +mine.t === c.i }" @click="useType(c)">
                <span class="e" v-html="IH(c.e)"></span><b>{{ c.n }}</b><small>{{ c.x }}</small><em>{{ strong(c) }}</em></button>
            </div>
            <button v-if="canSave" class="lf-peek" @click="back">← セーブで つづける ほうに もどる</button>
          </div>
          <div class="lfw-who"><span v-for="w in who" :key="w.n">{{ w.n }}：{{ w.s ? (w.s.mode === 'save' ? '💾 セーブ' : '🃏 タイプ') : 'まだ（くじで きまる）' }}</span></div>
        </template>
        <small v-else class="muted">第1期が おわると ステータスが セーブされて、第2期で つづきから あそべます</small>
      </div>`,
    },
    view: {
      props: ["room", "me", "st", "act"],
      setup(props) {
        const st = computed(() => props.st);
        const PH = phaseOf(props.room), BOARD = BOARDS[PH].nodes, STAGES = BOARDS[PH].stages, LAYOUT = layoutFor(PH), PHN = PHASES[PH];
        const map = ref(null);
        // ---- 向き（縦長なら 上→下）と ズーム ----
        const vert = ref(window.innerHeight > window.innerWidth * 1.1);
        const L = computed(() => vert.value ? LAYOUT.v : LAYOUT.h);
        const zoom = ref(window.innerWidth < 700 ? 0.72 : 0.9);
        const clampZ = z => Math.max(0.08, Math.min(1.6, z));
        function camera(id, smooth = true) {
          const el = map.value; if (!el || id === undefined) return;
          const p = L.value.pos(id), z = zoom.value;
          el.scrollTo({ left: Math.max(0, p.x * z - el.clientWidth / 2), top: Math.max(0, p.y * z - el.clientHeight / 2), behavior: smooth ? "smooth" : "auto" });
        }
        function setZoom(z, keepId) {
          const el = map.value; const old = zoom.value; z = clampZ(z);
          if (!el) { zoom.value = z; return; }
          const cx = (el.scrollLeft + el.clientWidth / 2) / old, cy = (el.scrollTop + el.clientHeight / 2) / old;
          zoom.value = z;
          nextTick(() => { if (keepId !== undefined) camera(keepId, false); else el.scrollTo({ left: cx * z - el.clientWidth / 2, top: cy * z - el.clientHeight / 2 }); });
        }
        const fitAll = () => { const el = map.value; if (!el) return; setZoom(Math.min(el.clientWidth / L.value.W, el.clientHeight / L.value.H)); };
        const onResize = () => {
          const v = window.innerHeight > window.innerWidth * 1.1;
          if (v !== vert.value) { vert.value = v; nextTick(() => camera(st.value.turn ? st.value.P[st.value.turn].pos : 0, false)); }
        };
        window.addEventListener("resize", onResize);
        // ピンチで ズーム（2本ゆび）・Ctrl＋ホイール
        let pinch = null;
        const touchDist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
        const onTouchStart = e => { if (e.touches.length === 2) pinch = { d: touchDist(e.touches), z: zoom.value }; };
        const onTouchMove = e => { if (pinch && e.touches.length === 2) { e.preventDefault(); setZoom(pinch.z * touchDist(e.touches) / pinch.d); } };
        const onTouchEnd = () => { pinch = null; };
        const onWheel = e => { if (e.ctrlKey) { e.preventDefault(); setZoom(zoom.value * (e.deltaY < 0 ? 1.1 : 0.9)); } };
        Vue.onUnmounted(() => window.removeEventListener("resize", onResize));

        // ---- アニメーション（サーバーの 手が ふえたら じゅんばんに 見せる）----
        const disp = reactive({}), mood = reactive({}), hop = reactive({}), seenTips = reactive({}), fly = reactive({}), dust = reactive([]);
        let dustK = 0;
        // ギャンブル・投資の 演出（結果は もう きまって いる。見せるだけ。タップで とばせる）
        const say = reactive({}), anim = ref(null);
        let animDone = null, animK = 0;
        const ANIM_MS = { slot: 2600, race: 4600, lotto: 3900, chart: 2900, meter: 3300, nest: 3300 };
        const SLOT = ["🍒", "🔔", "💎", "🍋", "⭐", "7️⃣"];
        function slotReels(a) {
          const R = k => Math.floor(((a.r * 37 + k * 53) % 97) / 97 * SLOT.length);
          let fin = a.mul >= 3 ? ["7️⃣", "7️⃣", "7️⃣"] : a.mul ? Array(3).fill(SLOT[a.r % 3]) : [SLOT[R(1)], SLOT[R(1)], SLOT[(R(1) + 1 + (a.r % 4)) % SLOT.length]];   // はずれは 2つ そろって 1つ ちがう（おしい！）
          if (!a.mul && fin[0] === "7️⃣") fin = ["🍋", "🍋", "7️⃣"];
          return fin.map((f, k) => [...Array.from({ length: 10 + k * 4 }, (_, j) => SLOT[(j * 5 + k * 2 + a.r) % SLOT.length]), f]);
        }
        function raceFrames(a) {
          return HORSES.map((_, h) => {
            const sp = (a.sp[h] || 50) / 100, fin = h === a.win ? 100 : 74 + sp * 18;
            let f = [0, 0.2 + sp * 0.08, 0.46 + sp * 0.06, 0.72 + sp * 0.06, 1].map(x => x * fin);
            if (a.fun && a.fun[0] === h) f = [0, f[1], f[1] + 2, f[1] + 4, 62 + sp * 10];          // 昼寝・寄り道
            if (a.fun && a.fun[1] === h) f = [0, f[1], f[2], f[2] + 3, 70 + sp * 12];
            if (h === a.win) f = [0, f[1] * 0.9, f[2] * 0.92, f[3] * 0.98, 100];                      // 最後に のびる
            return f;
          });
        }
        function chartPts(a) {
          const n = a.w.length + 1, ys = [1];
          for (let j = 1; j < n; j++) { const t = j / n, target = 1 + (a.mul - 1) * t, wob = ((a.w[j - 1] || 50) / 100 - 0.5) * (a.mul > 3 || a.mul < 0.2 ? 0.9 : 0.35); ys.push(Math.max(0.02, target + wob * (1 - t * 0.5))); }
          ys.push(a.mul);
          const lo = Math.min(...ys, 0.9), hi = Math.max(...ys, 1.1);
          return { pts: ys.map((y, j) => `${(j / (ys.length - 1) * 260 + 10).toFixed(1)},${(110 - (y - lo) / (hi - lo) * 96).toFixed(1)}`).join(" "), base: (110 - (1 - lo) / (hi - lo) * 96).toFixed(1) };
        }
        function playAnim(e) {
          const a = { ...e.anim, by: e.by, step: 0, id: ++animK }, cur = () => anim.value && anim.value.id === a.id;
          if (a.k === "slot") a.reels = slotReels(a);
          if (a.k === "chart") Object.assign(a, chartPts(a));
          anim.value = a;
          const tm = [], T = (ms, f) => tm.push(setTimeout(f, ms)); let stopLoop = () => {};
          if (a.k === "slot") { stopLoop = window.SFX ? window.SFX.loop("reel", 70, 2000) : stopLoop; [1100, 1550, 2000].forEach(ms => T(ms, () => sfx("reelStop"))); T(2150, () => sfx(a.mul >= 3 ? "bigwin" : a.mul ? "win" : "lose")); }
          if (a.k === "race") { stopLoop = window.SFX ? window.SFX.loop("hoof", 240, 3800) : stopLoop; T(3900, () => sfx(a.win === a.pick ? "bigwin" : "fanfare")); }
          if (a.k === "lotto") { stopLoop = window.SFX ? window.SFX.loop("snare", 80, 2400) : stopLoop; T(2450, () => sfx("crash")); T(2750, () => sfx(a.mul ? "bigwin" : "buzz")); }
          if (a.k === "chart") { sfx("sweep", a.mul >= 1, 2.1); T(2300, () => sfx(a.mul >= 1 ? "coin" : "lose")); }
          if (a.k === "meter") { stopLoop = window.SFX ? window.SFX.loop("reel", 90, 2300) : stopLoop; T(2450, () => sfx(a.big ? "bigwin" : a.ok ? "win" : "lose")); }
          if (a.k === "nest") { [300, 800, 1300, 1800].forEach(ms => T(ms, () => sfx("coin"))); T(2300, () => sfx(a.m >= 1.4 ? "bigwin" : "win")); }
          nextTick(() => {
            if (a.k === "meter") {        // 針：左右に ゆれてから 止まる
              const el = document.querySelector(".lf-anim .meter .needle"), r = a.r;
              if (el && el.animate) el.animate([0, 92, 15, 78, Math.min(100, r + 18), Math.max(0, r - 8), r].map(x => ({ left: x + "%" })), { duration: 2400, easing: "ease-in-out", fill: "forwards" });
            }
            if (a.k === "race") {
              const els = document.querySelectorAll(".lf-anim .rh"), F = raceFrames(a);
              els.forEach((el, h) => el.animate(F[h].map(x => ({ left: `calc(${x}% * 0.86)` })), { duration: 3800, easing: "linear", fill: "forwards" }));
            }
          });
          // 実況や 番号を 少しずつ 出す
          const tick = setInterval(() => { if (cur()) anim.value.step++; }, a.k === "race" ? 1100 : 380);
          return new Promise(res => {
            const end = () => { clearInterval(tick); tm.forEach(clearTimeout); stopLoop(); if (cur()) anim.value = null; animDone = null; res(); };
            animDone = end; setTimeout(end, ANIM_MS[a.k] || 2500);
          });
        }
        const skipAnim = () => { if (animDone) animDone(); };
        if (window.__LF_DEBUG) window.__lfAnim = (anim, by) => playAnim({ anim, by: by || props.me });   // テスト用
        // 道の カーブに そって ぴょんと 1マス すすむ（着地で 土けむり）
        function hopTo(p, id) {
          const from = disp[p] ?? 0, P = L.value.along(from, id);
          hop[p] = (hop[p] || 0) + 1; camera(id); sfx("hop");
          const lens = [0]; for (let i = 1; i < P.length; i++) lens.push(lens[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y));
          const tot = lens[lens.length - 1] || 1, T = 300 * SPD(), t0 = performance.now();
          return new Promise(res => {
            const step = now => {
              const u = Math.min(1, (now - t0) / T), d = tot * (u < .5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
              let i = 1; while (i < P.length - 1 && lens[i] < d) i++;
              const s0 = lens[i - 1], s1 = lens[i], f = s1 > s0 ? (d - s0) / (s1 - s0) : 1;
              fly[p] = { x: P[i - 1].x + (P[i].x - P[i - 1].x) * f, y: P[i - 1].y + (P[i].y - P[i - 1].y) * f };
              if (u < 1) return requestAnimationFrame(step);
              disp[p] = id; delete fly[p]; sfx("land");
              const q = L.value.pos(id), k = ++dustK; dust.push({ k, x: q.x, y: q.y + 8 });
              setTimeout(() => { const j = dust.findIndex(x => x.k === k); if (j >= 0) dust.splice(j, 1); }, 500);
              setTimeout(res, 40);
            };
            requestAnimationFrame(step);
          });
        }
        const tipOpen = ref(""), tipList = ref(false);
        const myAge = computed(() => { const me = props.room.players.find(x => x.name === props.me); return me && +me.age; });
        const kidText = ref(!(myAge.value > 12));               // 12さいまで（わからない ときも）は やさしい 文
        // ---- はじまりの アニメーション（ゲームが 始まった ときに 1回だけ。タップで とばせる）----
        const introKey = "lf-intro-" + (props.room.seed || 0);
        window.__lfIntro = window.__lfIntro || {};
        const intro = ref(!props.room.moves.length && !window.__lfIntro[introKey]), introOut = ref(false), introT = [];
        const skipIntro = () => { if (!intro.value || introOut.value) return; introOut.value = true; introT.push(setTimeout(() => { intro.value = false; }, 550)); };
        if (intro.value) { window.__lfIntro[introKey] = 1; introT.push(setTimeout(skipIntro, PH > 1 ? 7000 : 5200)); }   // 途中の 期は タイプの 発表が あるので 少し 長く
        Vue.onUnmounted(() => introT.forEach(clearTimeout));
        const TITLE = [..."みらいすごろく"];
        // 途中で おわる（いまの 状態で 順位）
        // 「ここで おわる」：版 6 から（前から つづく 回も）みんなに きいてから。人が 自分だけなら すぐ おわる
        const humansBut = me => props.room.players.filter(x => !x.cpu && x.name !== me && st.value.P[x.name]).length;
        const finishNow = () => props.act("move", { ply: props.room.moves.length, d: { k: "endask" }, save: true },
          humansBut(props.me) ? "ここで ゲームを おわりに しようと みんなに ききますか？（ぜんいんが「おわる」を えらぶと、いまの 状態で 順位を 出します）"
                              : "ここで ゲームを おわって、いまの 状態で 順位を 出しますか？");
        const endAsk = computed(() => st.value.endAsk || null);
        const endMine = computed(() => !!endAsk.value && endAsk.value.need.includes(props.me) && !endAsk.value.ok.includes(props.me));
        const endVote = yes => props.act("move", { ply: props.room.moves.length, d: { k: "endvote", yes }, save: !!yes });
        // ---- 演出の 速さ（この 端末で おぼえる）：ふつう／はやい
        const speed = ref((() => { try { return localStorage.getItem("lf_speed") === "fast" ? "fast" : "normal"; } catch (e) { return "normal"; } })());
        const SPD = () => speed.value === "fast" ? 0.5 : 1;
        const toggleSpeed = () => { speed.value = speed.value === "fast" ? "normal" : "fast"; try { localStorage.setItem("lf_speed", speed.value); } catch (e) {} };
        // ---- のこりマスと いまの 順位（いつも 見える ように）
        const DIST = (() => { const d = BOARD.map(() => Infinity); for (let i = BOARD.length - 1; i >= 0; i--) d[i] = BOARD[i].next.length ? 1 + Math.min(...BOARD[i].next.map(x => d[x])) : 0; return d; })();
        const leftOf = p => {
          const me = st.value.P[p]; if (!me || me.done) return 0;
          let cur = me.pos, k = 0;
          while (BOARD[cur] && BOARD[cur].next.length && k < 999) {
            const nd = BOARD[cur], b = me.branch ? me.branch[cur] : undefined;
            cur = nd.next.length > 1 && b !== undefined ? nd.next[b] : nd.next.reduce((a, x) => DIST[x] < DIST[a] ? x : a, nd.next[0]);
            k++;
          }
          return k;
        };
        const rankOf = computed(() => {
          const s = st.value, g = q => s.score[q].total - (s.base[q] ?? 0);
          const order = [...s.players].sort((a, b) => g(b) - g(a));
          return Object.fromEntries(s.players.map(q => [q, 1 + order.findIndex(x => g(x) === g(q))]));
        });
        // ---- 放置：画面を ひらいた まま 90秒 手が すすまない 人の 番は、ほかの 人が ロボに 1手 まかせられる
        const nowT = ref(Date.now());
        const nowTimer = setInterval(() => { nowT.value = Date.now(); }, 5000);
        Vue.onUnmounted(() => clearInterval(nowTimer));
        const skew = computed(() => props.room.now ? props.room.now * 1000 - Date.now() : 0);     // サーバーの 時計との ずれ
        const lastMoveT = computed(() => { const m = props.room.moves; return (m.length ? m[m.length - 1].t : props.room.started || 0) * 1000; });
        const idleWho = computed(() => {
          const s = st.value; if (s.over || busy.value || watching.value) return "";
          const who = s.pend && s.pend.kind !== "nego" ? s.pend.p : s.turn;
          if (!who || who === props.me) return "";
          const pl = props.room.players.find(x => x.name === who) || {};
          if (pl.cpu || pl.sub) return "";
          return lastMoveT.value && nowT.value + skew.value - lastMoveT.value > 95000 ? who : "";
        });
        const busy = ref(false), pop = ref(null), wheel = reactive({ show: false, deg: 0, val: 0, trans: false, who: "", out: false });
        let seen = -1, queue = [], running = false, catchUp = null;
        const vsMoves = ref(null);
        const vs = computed(() => vsMoves.value === null ? st.value : lifeState({ ...props.room, moves: props.room.moves.slice(0, vsMoves.value) }));
        // できごとの カード：自分の 番の 人が タップするまで 出しておく（その 人が とじると みんなの 画面も とじる）
        let popDone = null, popN = 0;
        const closePop = (fromMe) => {
          if (!pop.value) return;
          if (fromMe && pop.value.by === props.me && popN) props.act("live", { pop: popN });
          pop.value = null; if (popDone) { const f = popDone; popDone = null; f(); }
        };
        watch(() => { const p = pop.value && pop.value.by; return p ? ((props.room.live || {})[p] || {}).pop : null; }, v => { if (v && v >= popN && pop.value && pop.value.by !== props.me) closePop(false); });
        const waitPop = e => new Promise(res => {
          popDone = res;
          const pl = props.room.players.find(x => x.name === e.by);
          if ((st.value.P[e.by] && st.value.P[e.by].cpu) || (pl && pl.sub)) setTimeout(() => { if (popDone === res) closePop(false); }, 2200);   // ロボ・代打の カードは 少し して 自動で とじる
        });
        const sleep = ms => new Promise(r => setTimeout(r, ms * SPD()));
        const sfx = (k, ...a) => { if (window.SFX) window.SFX.play(k, ...a); };
        const sfxOn = ref(window.SFX ? window.SFX.on : false);
        const toggleSfx = () => { if (window.SFX) sfxOn.value = window.SFX.toggle(); };
        const bgmOn = ref(window.SFX ? window.SFX.bgmOn : false);
        const toggleBgm = () => { if (window.SFX) bgmOn.value = window.SFX.toggleBgm(); };
        const bgmId = window.SFX ? window.SFX.bgm(true) : 0;
        Vue.onUnmounted(() => { if (window.SFX) window.SFX.bgm(false, bgmId); });     // あとから 来た 画面の BGM は 止めない
        watch(() => { const s = st.value; return s.pend && s.pend.p === props.me && s.pend.kind !== "nego" ? s.pend.kind + (s.pend.node ?? "") + props.room.moves.length : ""; }, v => { if (v) sfx("pikon"); });
        // ---- 真ん中の 大きな ルーレット（1タップ目で 回る、2タップ目で ゆっくり 止まる）----
        let raf = 0, freeTimer = 0;
        function freeSpin(who, hold) {
          wheel.show = true; wheel.out = false; wheel.val = 0; wheel.trans = false; wheel.who = who;
          cancelAnimationFrame(raf);
          let last = performance.now();
          let seg = Math.floor(wheel.deg / 60);
          const step = t => { wheel.deg += (t - last) * 0.9; last = t; const s2 = Math.floor(wheel.deg / 60); if (s2 !== seg) { seg = s2; sfx("tick"); } raf = requestAnimationFrame(step); };
          raf = requestAnimationFrame(step);
          clearTimeout(freeTimer);
          if (!hold) freeTimer = setTimeout(() => { if (!wheel.val) { cancelAnimationFrame(raf); wheel.show = false; } }, 8000);
        }
        async function spinWheel(v, who) {
          if (!wheel.show || wheel.val) { freeSpin(who); await sleep(350); }
          cancelAnimationFrame(raf); clearTimeout(freeTimer);
          wheel.who = who;
          await nextTick();
          wheel.trans = true;
          const target = (360 - ((v - 1) * 60 + 30)) % 360;
          wheel.deg = wheel.deg + 360 * 2 + ((target - (wheel.deg % 360)) + 360) % 360;
          // 回って いる あいだ、区切りを こえる たびに カチッ（だんだん ゆっくり）
          let lastA = null, acc = 0, ticking = true;
          const watchTick = () => { if (!ticking) return; const el = document.querySelector(".lf-wsvg"); if (el) { const m = getComputedStyle(el).transform; if (m && m !== "none") { const v2 = m.split("(")[1].split(",").map(Number), a = Math.atan2(v2[1], v2[0]) * 180 / Math.PI; if (lastA !== null) { let d = a - lastA; if (d < -180) d += 360; if (d > 180) d -= 360; acc += Math.abs(d); if (acc >= 60) { acc %= 60; sfx("tick"); } } lastA = a; } } requestAnimationFrame(watchTick); };
          requestAnimationFrame(watchTick);
          await sleep(1900); ticking = false; wheel.val = v; sfx("stop"); await sleep(1000);
          wheel.out = true; await sleep(250);
          wheel.show = false; wheel.out = false; wheel.trans = false; wheel.deg = wheel.deg % 360;
        }
        async function run() {
          if (running) return; running = true; busy.value = true;
          while (queue.length) {
            const e = queue.shift();
            if (e.quiet) { if (e.mi !== undefined) vsMoves.value = e.mi + 1; continue; }
            if (e.mi !== undefined) vsMoves.value = e.mi;          // まだ この 手の 前の 状態を 見せる
            if (e.roll) await spinWheel(e.roll, e.by);
            else if (e.path.length) { pop.value = { by: e.by, msg: e.msg.split("／")[0], delta: {} }; await sleep(1100); pop.value = null; }
            for (const id of e.path) { await hopTo(e.by, id); }
            if (e.anim) await playAnim(e);
            if (e.react) { say[e.by] = e.react; const who = e.by; setTimeout(() => { if (say[who] === e.react) delete say[who]; }, 2600); }
            const d = e.delta[e.by] || 0;
            mood[e.by] = d > 0 || e.ok ? "cheer" : d < 0 || e.ok === false ? "sad" : "";
            // クイズは、こたえた 人いがいには 正解か どうかだけ
            if (e.mi !== undefined) vsMoves.value = e.mi + 1;      // うごき おわってから お金や ゴールを 反映
            popN = e.n;
            pop.value = { by: e.by, msg: e.by === props.me || !e.pub ? e.msg : e.pub, delta: e.delta, roll2: e.roll2, q: e.by === props.me ? e.q : "", tip: e.tip, n: e.n };
            const goalMe = e.by === props.me && /に ゴール！|期 クリア/.test(e.msg || "");
            if (goalMe && window.SFX) window.SFX.jingle();
            else if (!e.anim) { const m = e.msg || ""; if (/昇格|当選|合格！|大成功|ゴール！|クリア/.test(m) && !/不合格/.test(m)) sfx("fanfare"); else if (/不合格|落選|失敗|ざんねん/.test(m)) sfx("buzz"); else if (d > 0) sfx("coin"); else if (d < 0) sfx("lose"); else if (e.ok) sfx("ok"); }
            if (e.tip) seenTips[e.tip] = 1;
            if (queue.length) await sleep(1200); else await waitPop(e);
            mood[e.by] = ""; pop.value = null; popDone = null;
          }
          vsMoves.value = null;
          busy.value = false; running = false;
          if (st.value.turn) camera(st.value.P[st.value.turn].pos);
        }
        function jumpDigest(from) {
          makeDigest(st.value.ev.slice(from));
          catchUp = null; queue = []; seen = st.value.ev.length; vsMoves.value = null;
          for (const p of st.value.players) disp[p] = st.value.P[p].pos;
          nextTick(() => camera(st.value.turn ? st.value.P[st.value.turn].pos : 0, false));
        }
        watch(() => st.value.ev.length, (n) => {
          if (seen < 0) {
            for (const p of st.value.players) disp[p] = st.value.P[p].pos;
            seen = n; nextTick(() => camera(st.value.turn ? st.value.P[st.value.turn].pos : 0, false)); return;
          }
          if (n < seen) { seen = n; for (const p of st.value.players) disp[p] = st.value.P[p].pos; return; }
          if (catchUp && Date.now() < catchUp.until && n - Math.max(seen, catchUp.from) >= 2) { jumpDigest(Math.max(seen, catchUp.from)); return; }
          queue.push(...st.value.ev.slice(seen)); seen = n;
          if (popDone && queue.some(e => !e.quiet)) closePop(false);          // つぎの 手が きたら いまの カードは とじる（へんじ だけ なら そのまま）
          run();
        }, { immediate: true });

        // ---- みんなの 画面が 見おわるまで つぎの ルーレットを 待つ（競馬などを とばした 人が 先に 回すと、ほかの 人の 画面で かさなる）
        // 見おわったら live.seen（できごとの 数）を 送る。まだの 人が いても 8秒で 回せる（だれかが 止まって いても ゲームが すすむ）
        const evLen = computed(() => st.value.ev.length);
        let seenSent = -1;
        watch(() => (busy.value ? -1 : evLen.value), n => { if (n >= 0 && n !== seenSent && !watchingSeat()) { seenSent = n; props.act("live", { seen: n }); } }, { immediate: true });
        function watchingSeat() { return !st.value.P[props.me]; }
        const freeSince = ref(Date.now()), holdNow = ref(Date.now());
        watch(busy, b => { if (!b) freeSince.value = Date.now(); });
        const behind = computed(() => props.room.players.filter(x => !x.cpu && !x.away && !x.sub && x.name !== props.me && st.value.P[x.name])
          .filter(x => (((props.room.live || {})[x.name] || {}).seen ?? -1) < evLen.value).map(x => x.name));
        const holdTick = setInterval(() => { if (behind.value.length) holdNow.value = Date.now(); }, 400);
        Vue.onUnmounted(() => clearInterval(holdTick));
        const holdSpin = computed(() => behind.value.length > 0 && holdNow.value - freeSince.value < 8000);
        const myTurn = computed(() => !st.value.over && st.value.turn === props.me && !busy.value);
        const pendMine = computed(() => myTurn.value && st.value.pend && st.value.pend.p === props.me);
        const send = d => props.act("move", { ply: props.room.moves.length, d, save: roundSave(props.room, st.value.players.length * 2) });
        const armed = ref(false); let spinN = 0;
        const spin = () => {
          if (!myTurn.value || st.value.pend) return;
          if (!wheel.show) { freeSpin(props.me, true); armed.value = true; spinN++; props.act("live", { spin: spinN }); return; }
          if (armed.value) {
            armed.value = false; send({ k: "spin" });
            freeTimer = setTimeout(() => { if (!wheel.val) { cancelAnimationFrame(raf); wheel.show = false; } }, 8000);
          }
        };
        // ルーレットは 自分で 🎡 ボタンを おした ときに 出す（それまでは 地図や 友だちの 位置を 見られる）
        const hideWheel = ref(true), hideSheet = ref(false);
        watch(() => st.value.turn + "|" + props.room.moves.length, () => { hideWheel.value = true; hideSheet.value = false; });
        const ready = computed(() => myTurn.value && !st.value.pend && !wheel.show && !hideWheel.value && !holdSpin.value);
        const pick = i => {
          if (!pendMine.value) return;
          const o = st.value.pend.opts[i], lbl = o.l || "これ";
          props.act("live", { look: i });
          props.act("move", { ply: props.room.moves.length, d: { k: "pick", i }, save: roundSave(props.room, st.value.players.length * 2) }, `「${lbl}」に する？`);
        };
        // 分かれ道を えらぶ ときは、少し 引いて 両方の 道を 見せる
        let zBefore = null;
        watch(() => pendMine.value && st.value.pend && st.value.pend.kind === "fork" ? st.value.pend.node : -1, (node) => {
          if (node >= 0) { zBefore = zoom.value; setZoom(Math.min(zoom.value, 0.5), node); }
          else if (zBefore !== null) { const z = zBefore; zBefore = null; setZoom(z, st.value.P[props.me] ? st.value.P[props.me].pos : undefined); }
        });

        // ---- 自分の 番：1〜6で とまる マスに 数字（分かれ道の 手前で 止まる ことも 見せる）----
        const reach = computed(() => {
          const out = {};
          if (!myTurn.value || st.value.pend) return out;
          const me = st.value.P[props.me]; let cur = me.pos;
          for (let s = 1; s <= 6; s++) {
            const nd = BOARD[cur];
            let bi = nd.next.length > 1 ? me.branch[cur] : 0;
            if (bi === undefined && nd.t === "promo") bi = 0;
            if (bi === undefined) { out[cur] = out[cur] || "stop"; break; }
            const nx = nd.next[bi]; if (nx === undefined) break;
            cur = nx; out[cur] = s;
            if (BOARD[cur].stop) break;
          }
          return out;
        });

        // ---- ロボ ----
        // ---- 友だちへの 相談（へんじ）----
        const RATES = [0, 3, 5, 8, 10, 15];
        // 相談の 種類ごとの ボタンの 文字・金額の えらびかた
        const NGC = {
          loan: { yes: "💴 貸す", no: "貸さない", noShow: "貸せない", sel: true, rates: true, haggle: true },
          guar: { yes: "🖋️ 保証人に なる", no: "ことわる", noShow: "ことわった", sel: true, haggle: true, amts: [100, 200, 300, 500, 1000], amtQ: "保証する 上限は？（ゴールで ローンが 返せて いなければ、この 額まで 肩代わり。お礼に 3%もらえる）" },
          share: { yes: "🏘️ いっしょに 買う", no: "ことわる", noShow: "ことわった", sel: true, single: true },
          partner: { yes: "🤝 手伝う", no: "ことわる", noShow: "ことわった", rates: true, haggle: true },
          trip: { yes: "👍 行く", no: "行かない", noShow: "今回は パス" },
          hobby: { yes: "👍 はじめる", no: "やめておく", noShow: "今回は パス" },
          wedding: { yes: "💐 出席する", no: "欠席する", noShow: "欠席", amts: [3, 5, 10], amtQ: "ご祝儀は いくら？" },
          fund: { yes: "💹 出資する", no: "出資しない", noShow: "出資しない", amts: [10, 30, 50, 100], amtQ: "いくら 出資する？（成功で 2倍・大成功で 3倍・失敗で 0）" },
          shop: { yes: `🛍️ 行く（10${U}）`, no: "行かない", noShow: "行かない" },
          vote: { yes: "🗳️ 投票する", no: "投票しない", noShow: "投票しない" },
          lotto: { yes: "🎟️ お金を 出す", no: "やめておく", noShow: "パス", amts: [1, 3, 5], amtQ: "いくら 出す？" },
          gift: { yes: "🎁 参加する", no: "参加しない", noShow: "不参加", amts: [1, 3, 5, 10], amtQ: "プレゼントの 金額は？" },
          race: { yes: `🏇 馬券を 買う（10${U}）`, no: "見るだけ", noShow: "見るだけ", horse: true },
        };
        const ng = computed(() => st.value.pend && st.value.pend.kind === "nego" && !(st.value.pend.gate && !st.value.pend.gate.open) ? st.value.pend : null);
        const rp = q => ng.value && ng.value.replies[q];
        const negoSel = reactive({});
        watch(() => ng.value && JSON.stringify(ng.value.replies), () => { if (ng.value) for (const q of ng.value.to) { const r = rp(q); if (r && r.yes && negoSel[q] === undefined) negoSel[q] = true; if (!r) delete negoSel[q]; } }, { immediate: true });
        const toggleSel = q => { const on = !negoSel[q]; if (ngc.value.single) for (const k in negoSel) negoSel[k] = false; negoSel[q] = on; };
        const NEWR = computed(() => +((props.room.opts || {}).rv) >= 3);
        const V4R = computed(() => +((props.room.opts || {}).rv) >= 4);
        const V5R = computed(() => +((props.room.opts || {}).rv) >= 5);
        const bidCapOf = q => { const x = st.value.P[q]; return x ? (x.bidCap ?? Math.max(0, x.money)) : 0; };
        // 版 3 の 誕生日会：本人は 出さない。友だちが プレゼントを あげるか どうか
        const GIFT3 = { yes: "🎁 プレゼントを あげる", no: "あげない", noShow: "あげない", amts: [1, 3, 5], amtQ: "いくらの プレゼント？" };
        const ngc = computed(() => ng.value ? (ng.value.what === "gift" && NEWR.value ? GIFT3 : NGC[ng.value.what] || {}) : {});
        const guarCalc = computed(() => { const g = ng.value; if (!g || g.what !== "guar") return null; const extra = g.to.filter(q => rp(q) && rp(q).yes && negoSel[q]).reduce((a, q) => a + rp(q).amt, 0); return { extra, ok: g.ctx.pre || g.ctx.need <= g.ctx.lim + extra }; });
        const loanCalc = computed(() => {
          const g = ng.value; if (!g || g.what !== "loan") return null;
          let left = g.ctx.need, fsum = 0; const rows = [];
          for (const q of g.to.filter(q => rp(q) && rp(q).yes && negoSel[q]).sort((a, b) => rp(a).rate - rp(b).rate)) { const a = Math.min(rp(q).amt, left); if (a > 0) { fsum += a; left -= a; rows.push(q); } }
          return { fsum, bank: left, ok: g.ctx.pre || left <= g.ctx.lim, lim: g.ctx.lim };
        });
        // 共同経営の しくみの 説明（例：100${U}もうけ／50${U}損 の ときに だれが いくら）
        // スキルの 表示（版 5：フリー＋職種ごと。★は 今の 職種）
        const skillLine = q => { const x = st.value.P[q]; if (!x) return "";
          if (!V5R.value) return String(x.skill);
          const cs = Object.entries(x.sk || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
          return `${x.skE}（フリー ${x.skill}` + cs.map(([c, v]) => `・${c === x.skCat ? "★" : ""}${CATS[c] ? CATS[c].n : c} ${v}`).join("") + "）"; };
        // スキルの バー（版 5）：フリー と 職種ごと（★今の 職種）
        // 期の おわりの ふり返り（あなた）：のびの うちわけ・いちばん もうかった／損した できごと・ひとこと
        const review = computed(() => {
          const s = st.value, o = s.over, me = props.me; if (!o || !o.base3 || !o.base3[me] || !s.score[me]) return null;
          const a = o.base3[me], b = s.score[me];
          const parts = [{ n: "💰 お金", v: b.money - a.money }, { n: "😊 幸福度×10", v: (b.happy - a.happy) * 10 }, { n: "🌟 名声×10", v: (b.fame - a.fame) * 10 }];
          const mx = Math.max(1, ...parts.map(x => Math.abs(x.v)));
          const ev = (s.ev || []).filter(e => e.delta && e.delta[me] && e.msg && !e.quiet);
          const pick = f => ev.reduce((best, e) => (!best || f(e.delta[me], best.delta[me]) ? e : best), null);
          const hi = pick((x, y) => x > y), lo = pick((x, y) => x < y);
          const line = e => (e.by === me || !e.pub ? e.msg : e.pub).split("／")[0];
          const weak = [...parts].sort((x, y) => x.v - y.v)[0];
          const hint = weak.n.includes("幸福") ? "幸福度は 1つで 10。家族・ペット・趣味・家も 大事に しよう"
                     : weak.n.includes("名声") ? "名声は 1つで 10。起業の 大成功や 表彰で ふえるよ"
                     : "お金は しごと えらびと スキルが カギ。かけごとは 平均すると 損だよ";
          return { parts: parts.map(x => ({ ...x, w: Math.round(Math.abs(x.v) / mx * 100) })), hi: hi && hi.delta[me] > 0 ? { t: line(hi), v: hi.delta[me] } : null,
                   lo: lo && lo.delta[me] < 0 ? { t: line(lo), v: lo.delta[me] } : null, hint };
        });
        const skillBars = q => { const x = st.value.P[q]; if (!x) return [];
          const rows = [{ k: "free", n: "フリー", v: x.skill, free: true }, ...Object.entries(x.sk || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({ k: c, n: (c === x.skCat ? "★" : "") + (CATS[c] ? CATS[c].e + CATS[c].n : c), v, cur: c === x.skCat }))];
          const mx = Math.max(1, ...rows.map(r => r.v)); return rows.map(r => ({ ...r, w: Math.round(r.v / mx * 100) })); };
        // できごとの 記録（見えて いる ところまで。新しい 順）
        const logOpen = ref(false);
        const logRows = computed(() => {
          const ev = (vs.value.ev || []).filter(e => !e.quiet && (e.msg || e.pub));
          return ev.slice(-60).reverse().map((e, k) => {
            const mine = e.by === props.me, txt = String(mine || !e.pub ? e.msg : e.pub);
            const d = e.delta || {}, dl = Object.keys(d).filter(p => d[p]).map(p => ({ p: p === props.me ? "あなた" : p, v: d[p] }));
            return { k, by: mine ? "あなた" : e.by, chr: (st.value.P[e.by] || {}).chr, lines: txt.split("／").map(x => x.trim()).filter(Boolean), dl, sub: !!(props.room.moves[e.mi] || {}).proxy };
          });
        });
        const partnerInfo = (boss, helper, rate) => {
          const B = st.value.P[boss], H = st.value.P[helper]; if (!B || !H) return null;
          const r = +rate || 0, g = Math.round(100 * r / 100), l = Math.round(50 * r / 100);
          return { boss, helper, r, useStudy: Math.max(B.study, H.study), bossStudy: B.study, helpStudy: H.study, addSkill: Math.floor((H.skTop ?? H.skill) / 2),
                   win: [100 - g, g], lose: [50 - l, l], job: B.job ? B.job.e + " " + B.job.n : "" };
        };
        const negoTitle = computed(() => { const g = ng.value; if (!g) return ""; return { guar: () => g.ctx.pre ? `🖋️ 保証人を たのんだ（いまの 銀行の 上限 ${g.ctx.lim}${U}）` : `🖋️ 保証人を たのんだ（銀行の 上限 ${g.ctx.lim}${U}・必要 ${g.ctx.need}${U}）`, share: () => `🏘️ ${HOUSES[g.ctx.house].e} ${HOUSES[g.ctx.house].n}を いっしょに 買う 人`, wedding: () => "💐 結婚式に 招待した", fund: () => `💹 「${BOARD[g.ctx.node].l}」の 出資を 募集中`, shop: () => "🏪 開店セール！", vote: () => `🗳️ ${g.ctx.l}に 立候補`, lotto: () => "🎟️ 宝くじを みんなで 買う", gift: () => NEWR.value ? "🎂 誕生日会：プレゼントを くれる 人" : "🎂 誕生日会・プレゼント交換", race: () => `🏇 みんなで 競馬（あなたは ${HORSES[g.ctx.pick].e} ${HORSES[g.ctx.pick].n}）`, auction: () => "🔨 オークション", loan: () => g.ctx.pre ? "🏠 家を 買う お金：友だちの へんじ（いくらまで 貸せる？）" : g.ctx.back ? `💸 ${g.ctx.need}${U} 足りない… 友だちの へんじ` : `🏠 家を 買うのに ${g.ctx.need}${U} 足りない。友だちの へんじ`, partner: () => "🤝 共同経営の 相談", trip: () => `🧳 ${g.ctx.l}に さそった（${g.ctx.cost}${U}を わりかん）`, hobby: () => `🎨 ${HOBBIES[g.ctx.h].e} ${HOBBIES[g.ctx.h].n}に さそった` }[g.what](); });
        const negoGo = (a) => {
          const g = ng.value; if (!g || g.p !== props.me) return;
          const sel = Object.keys(negoSel).filter(q => negoSel[q]);
          const ask = a === "haggle" ? "もう一度 考えて もらう？（値切り）" : a === "cancel" ? "やめる？" : g.what === "loan" ? (g.ctx.pre ? `友だち ${loanCalc.value.fsum}${U}を 予算に 入れて 家を えらぶ？` : `友だち ${loanCalc.value.fsum}${U}＋銀行 ${loanCalc.value.bank}${U}で ${g.ctx.back ? "借りる" : "家を 買う"}？`) : g.what === "partner" ? "この 条件で 契約する？" : g.what === "guar" ? (g.ctx.pre ? "この 保証人で 家を えらぶ？" : "この 保証人で 家を 買う？") : g.what === "share" ? `${sel[0] || ""} さんと 共同で 買う？` : "これで きめる？";
          props.act("move", { ply: props.room.moves.length, d: { k: "nego", a, sel } }, ask);
        };
        // へんじを 出す（番で なくても 出せる）
        const myReply = reactive({ amt: 0, rate: 5, step: 1, h: 0 });
        const needsSet = computed(() => { const g = ng.value; if (!g) return false; const c = NGC[g.what] || {}; return g.what === "loan" || !!c.amts || !!c.rates || !!c.horse; });
        const replyYes = () => { if (needsSet.value) myReply.step = 2; else sendReply(true); };     // 金額や ％が いる ときは つぎの 画面へ
        watch(() => ng.value && ng.value.round + "|" + ng.value.p + "|" + ng.value.what, () => { const c = ng.value && NGC[ng.value.what]; myReply.amt = c && c.amts ? c.amts[0] : 0; myReply.rate = 5; myReply.step = 1; }, { immediate: true });
        const amtChoices = computed(() => { const g = ng.value; if (!g || !st.value.P[props.me]) return []; const c = NGC[g.what] || {};
          if (c.amts) return c.amts.filter(a => a <= Math.max(0, st.value.P[props.me].money));
          if (g.what !== "loan") return []; const cap = Math.min(Math.max(0, st.value.P[props.me].money), g.ctx.need);
          return [...new Set([10, 30, 50, 100, 200, 300, 500, 1000].filter(x => x < cap).concat(cap > 0 ? [cap] : []))]; });
        const pInfoA = computed(() => { const g = ng.value; if (!g || g.what !== "partner") return null; const q = g.to[0], r = rp(q) && rp(q).yes ? rp(q).rate : 5; return partnerInfo(g.p, q, r); });
        const pInfoB = computed(() => { const g = ng.value; if (!g || g.what !== "partner") return null; return partnerInfo(g.p, props.me, myReply.rate); });
        const sendReply = yes => {
          const g = ng.value; if (!g) return;
          const d = { k: "reply", r: g.round, yes };
          if (yes && (g.what === "loan" || (NGC[g.what] || {}).amts)) { if (!myReply.amt) return; d.amt = myReply.amt; d.rate = myReply.rate; }
          if (yes && g.what === "partner") d.rate = myReply.rate;
          if (yes && g.what === "race") d.h = myReply.h;
          const c = NGC[g.what] || {};
          const msg = !yes ? `「${c.no}」で いい？` : g.what === "race" ? `${HORSES[myReply.h].e} ${HORSES[myReply.h].n}に 10${U} かける？` : g.what === "loan" ? `${myReply.amt}${U}を 金利 ${myReply.rate}%で 貸す？` : g.what === "partner" ? `取り分 ${myReply.rate}%で 手伝う？` : c.amts ? `${myReply.amt}${U}で「${c.yes}」？` : `「${c.yes}」で いい？`;
          props.act("move", { ply: props.room.moves.length, d }, msg);
        };
        // ロボの へんじ（いちばん はじめに いる 人の 画面が 出す）
        const driverName = computed(() => (props.room.players.find(x => !x.cpu && x.on && !x.away) || {}).name);
        const botLike = q => { const pl = props.room.players.find(x => x.name === q); return !!(pl && (pl.cpu || pl.sub)); };    // ロボ か 代打
        let botSent = {};
        const botTimer = setInterval(() => {
          if (driverName.value !== props.me) return;
          const s0 = st.value, pd = s0.pend;
          if (pd && pd.gate && !pd.gate.open) {           // みんなで 読む 合図：代打の 人は ロボが「読んだ！」
            for (const q of pd.gate.need) {
              if (pd.gate.ok.includes(q) || !botLike(q)) continue;
              const key = "rd|" + props.room.moves.length + "|" + q; if (botSent[key]) continue; botSent[key] = 1;
              setTimeout(() => props.act("move", { ply: props.room.moves.length, as: q, d: { k: "ready" } }), 1200);
            }
            return;
          }
          // 「ここで おわる」の 相談：代打の 人は「おわる」で OK（はなれて いる ので）
          if (s0.endAsk) for (const q of s0.endAsk.need) {
            if (s0.endAsk.ok.includes(q) || !botLike(q)) continue;
            const key = "ev|" + props.room.moves.length + "|" + q; if (botSent[key]) continue; botSent[key] = 1;
            setTimeout(() => props.act("move", { ply: props.room.moves.length, as: q, d: { k: "endvote", yes: true } }), 1000);
          }
          // クイズの 早押し：ロボ・代打も 1回 こたえる（6わり せいかい）
          if (pd && pd.kind === "quiz") for (const q of s0.players) {
            if (q === pd.p || !botLike(q) || (pd.fast || []).some(x => x.q === q) || !fastOk(q, pd)) continue;
            const key = "qa|" + pd.node + "|" + q + "|" + props.room.moves.length; if (botSent[key]) continue; botSent[key] = 1;
            const i = Math.random() < 0.6 ? pd.ans : (pd.ans + 1 + Math.floor(Math.random() * (pd.opts.length - 1))) % pd.opts.length;
            setTimeout(() => { if (st.value.pend && st.value.pend.kind === "quiz") props.act("move", { ply: props.room.moves.length, as: q, d: { k: "qans", i } }); }, 2500 + Math.random() * 4000);
          }
          // オークション：ロボ・代打は 家の 値打ちの 8わりまで ときどき 上乗せ
          if (pd && pd.kind === "nego" && pd.what === "auction") for (const q of s0.players) {
            const c = pd.ctx; if (!botLike(q) || c.by === q) continue;
            const key = "bid|" + c.bids + "|" + q; if (botSent[key]) continue; botSent[key] = 1;
            const next = (c.top || c.start - 10) + [10, 20, 30, 50][Math.floor(Math.random() * 4)];
            if (next > (s0.P[q].bidCap ?? s0.P[q].money) || next > HOUSES[c.house].v * 0.8 || Math.random() < 0.45) continue;
            setTimeout(() => { const c2 = st.value.pend && st.value.pend.ctx; if (c2 && c2.bids === c.bids) props.act("move", { ply: props.room.moves.length, as: q, d: { k: "bid", a: next } }); }, 1500 + Math.random() * 2500);
          }
          const g = ng.value; if (!g) return;
          for (const q of g.to) {
            const pl = props.room.players.find(x => x.name === q); if (!pl || !(pl.cpu || pl.sub) || rp(q)) continue;
            const key = g.p + "|" + g.round + "|" + q + "|" + props.room.moves.length; if (botSent[key]) continue; botSent[key] = 1;
            const me = st.value.P[q], R = Math.random(), d = { k: "reply", r: g.round, yes: false };
            if (g.what === "loan" && me.money > 50) { d.yes = true; d.amt = Math.min(g.ctx.need, Math.max(10, Math.floor(me.money * 0.4 / 10) * 10)); d.rate = [10, 8, 5, 3][Math.min(3, g.round - 1)]; }
            if (g.what === "partner" && R < 0.75) { d.yes = true; d.rate = [10, 8, 5, 3][Math.min(3, g.round - 1)]; }
            if (g.what === "trip" && me.money > g.ctx.cost / 2 + 20 && R < 0.6) d.yes = true;
            if (g.what === "hobby" && me.money > g.ctx.cost + 20 && R < 0.5) d.yes = true;
            if (g.what === "guar" && me.money > 100 && R < 0.6) { d.yes = true; d.amt = [100, 200, 300, 500, 1000].filter(a => a <= me.money * 0.5).pop() || 100; if (d.amt > me.money) d.yes = false; }
            if (g.what === "share" && me.money > g.ctx.price * 0.3 && R < 0.3) d.yes = true;
            if (g.what === "wedding" && me.money > 10) { d.yes = true; d.amt = me.money > 100 ? 10 : me.money > 30 ? 5 : 3; }
            if (g.what === "fund" && me.money > 80 && R < 0.5) { d.yes = true; d.amt = me.money > 500 ? 50 : me.money > 200 ? 30 : 10; }
            if (g.what === "shop" && me.money > 20 && R < 0.6) d.yes = true;
            if (g.what === "vote" && R < 0.6) d.yes = true;
            if (g.what === "lotto" && me.money > 10 && R < 0.5) { d.yes = true; d.amt = R < 0.25 ? 3 : 1; }
            if (g.what === "gift" && me.money > 10 && R < 0.7) { d.yes = true; d.amt = 3; }
            if (g.what === "race" && me.money >= 10 && R < 0.6) { d.yes = true; d.h = Math.floor(Math.random() * HORSES.length); }
            if (g.what === "auction") continue;          // オークションは 入札で（へんじは いらない）
            setTimeout(() => props.act("move", { ply: props.room.moves.length, as: q, d }), 900 + Math.random() * 900);
          }
        }, 700);
        Vue.onUnmounted(() => clearInterval(botTimer));
        const negoSeen = {};
        const decideCpu = (s, who) => {
          if (busy.value) return null;
          const me = s.P[who], pd = s.pend;
          const save = roundSave(props.room, s.players.length * 2);
          if (!pd) return holdSpin.value ? null : { d: { k: "spin" }, save };       // みんなの 画面が 見おわるまで 待つ
          if (pd.gate && !pd.gate.open) return null;          // みんなが 読むまで 待つ
          const R = Math.random();
          let i = pd.opts.length - 1;
          switch (pd.kind) {
            case "houseloan": i = pd.opts[0].dis ? pd.opts.length - 1 : 0; break;
            case "hfund": i = me.money + me.sal * 5 > 300 && R < 0.8 ? 0 : pd.opts.length - 1; break;
            case "hpick": { i = pd.opts.length - 1; let best = -1; pd.opts.forEach((o, k) => { if (o.i !== undefined && !o.dis && HOUSES[o.i].p <= me.money + me.sal * 5 && o.i > best) { best = o.i; i = k; } }); break; }
            case "hfriend": i = pd.opts.length - 1; break;
            case "hself": { const ok = pd.opts.map((o, k) => k).filter(k => pd.opts[k].self !== undefined && !pd.opts[k].dis); i = ok.length ? ok[ok.length - 1] : pd.opts.length - 1; break; }
            case "gfund": i = !pd.opts[0].dis && pd.short <= 80 && R < 0.6 ? 0 : pd.opts.length - 1; break;
            case "cf": i = 0; break;
            case "teacher": i = Math.floor(R * pd.opts.length); break;
            case "lottery": { const ok = pd.opts.map((o, k) => k).filter(k => !pd.opts[k].co); i = ok[Math.floor(R * ok.length)]; break; }
            case "trip": case "hobbyhow": i = 0; break;
            case "joint": i = pd.opts.length - 1; break;
            case "nego": {
              const key = pd.p + "|" + pd.what + "|" + pd.round + "|" + (pd.ctx.bids || 0) + "|" + Object.keys(pd.replies).length;
              negoSeen[key] = negoSeen[key] || Date.now();
              const waited = Date.now() - negoSeen[key];
              if (pd.what === "race") return pd.to.every(q => pd.replies[q]) || waited > 20000 ? { d: { k: "nego", a: "decide" }, save } : null;
              if (pd.what === "auction") return waited > 8000 ? { d: { k: "nego", a: "decide" }, save } : null;
              return { d: { k: "nego", a: "cancel" }, save };
            }
            case "job": { i = pd.opts.length - 1; let b = -1; pd.opts.forEach((o, k) => { if (o.job && o.s * o.rate / 100 > b) { b = o.s * o.rate / 100; i = k; } }); break; }
            case "fork": if (pd.opts[0].goal) { const v = o => { const r = GOALS[o.goal].b(me); return r.m + r.f * 10; }; i = v(pd.opts[0]) >= v(pd.opts[1]) ? 0 : 1; } else i = Math.floor(R * pd.opts.length); break;
            case "exam": { i = pd.opts.length - 1; for (let k = 0; k < pd.opts.length; k++) { const o = pd.opts[k]; if (!o.dis && o.base < 100 && o.rate >= 55 && o.cost <= me.money + 120) { i = k; break; } } if (pd.opts.length === 2 && (pd.opts[0].rate < 40 || pd.opts[0].dis)) i = 1; break; }
            case "juku": i = me.money > BOARD[pd.node].v + 5 && R < 0.7 ? 0 : 1; break;
            case "ryunen": i = R < 0.8 ? 0 : 1; break;
            case "civiljob": { i = 0; let b = -1; pd.opts.forEach((o, k) => { if (o.s > b) { b = o.s; i = k; } }); break; }
            case "rehire": { i = 0; let b = -1; pd.opts.forEach((o, k) => { if (o.s > b) { b = o.s; i = k; } }); break; }
            case "offer": i = R < 0.85 ? 0 : pd.opts.length - 1; break;
            case "change": { i = pd.opts.length - 1; let b = me.sal + 2; pd.opts.forEach((o, k) => { if (o.job && o.rate >= 50 && o.s > b) { b = o.s; i = k; } }); break; }
            case "marry": i = R < 0.8 ? 0 : 1; break;
            case "house": { i = pd.opts.length - 1; let best = -1; pd.opts.forEach((o, k) => { if (o.i !== undefined && !o.dis && HOUSES[o.i].p <= me.money + me.sal * 5 && o.i > best) { best = o.i; i = k; } }); break; }
            case "hobby": i = me.money > BOARD[pd.node].v + 20 && R < 0.7 ? 0 : pd.opts.length - 1; break;
            case "casino": i = me.money > 80 && R < 0.5 ? 1 : 0; break;
            case "lottery": i = me.money > 5 && R < 0.5 ? 1 : 0; break;
            case "horse": i = R < 0.6 ? Math.floor(Math.random() * 4) : 4; break;
            case "invest": if (pd.opts[0].s !== undefined) i = me.money > 60 && R < 0.7 ? Math.floor(Math.random() * (pd.opts.length - 1)) : pd.opts.length - 1;
                           else i = me.money > 150 ? (R < 0.5 ? 2 : 1) : me.money > 60 && R < 0.6 ? 1 : 0; break;
            case "invest2": i = me.money > 150 && R < 0.5 ? 1 : me.money > 40 ? 0 : 2; break;
            case "casino2": i = R < 0.35 && me.money > pd.b2 ? 0 : 1; break;
            case "quiz": i = R < 0.7 ? pd.ans : (pd.ans + 1) % pd.opts.length; break;
            case "chance": i = Math.floor(R * pd.opts.length); break;
            case "rival": { const key = BOARD[pd.node].v[0]; i = 0; let b = 1e9; pd.opts.forEach((o, k) => { if (o.who && s.P[o.who][key] < b) { b = s.P[o.who][key]; i = k; } }); break; }
            case "joint": { i = pd.opts.length - 1; if (R < 0.7) { let b = -1; pd.opts.forEach((o, k) => { if (o.who && (s.P[o.who].skTop ?? s.P[o.who].skill) > b) { b = s.P[o.who].skTop ?? s.P[o.who].skill; i = k; } }); } break; }
          }
          return { d: { k: "pick", i }, save };
        };
        const { isCpu } = useCpu(props, st, decideCpu, [1600, 2400]);
        // 放置の 人の 番を ロボが 1手 だけ 代わりに（サーバーは 90秒 うごきが ない ときだけ 受けつける）
        const robotOnce = () => {
          const who = idleWho.value; if (!who) return;
          const s = st.value;
          let m = null;
          if (s.pend && s.pend.gate && !s.pend.gate.open) m = { d: { k: "ready", force: true } };
          else if (s.turn === who || (s.pend && s.pend.p === who)) { try { m = decideCpu({ ...s, turn: who }, who); } catch (e) { console.error(e); } }
          if (!m) return;
          props.act("move", { ply: props.room.moves.length, as: who, idle: true, ...m }, `${who} さんの 代わりに ロボが 1回 すすめますか？`);
        };
        // 版 6：早押しは 問題の 年齢帯と 同じか 年下の 人だけ
        const TIERS6 = ["幼", "小", "中", "大"];
        const fastOk = (q, pd) => {
          if (!(+((props.room.opts || {}).rv) >= 6) || !pd || !pd.tier) return true;
          const P0 = st.value.P[q]; if (!P0) return false;
          return TIERS6.indexOf(window.LIFE_QUIZ_TIER(P0.cpu ? 10 : P0.age)) <= TIERS6.indexOf(pd.tier);
        };

        // ---- 合図（すぐ 消えて よい もの。サーバーの room.live に 入る）----
        const live = computed(() => props.room.live || {});
        const watching = computed(() => !st.value.P[props.me]);              // 観戦中（自分の 席が ない）
        // 考え中：自分が えらぶ 番に なったら 1回だけ 知らせる（つぎの 手で サーバーが 消す）
        watch(() => pendMine.value && st.value.pend ? st.value.pend.kind + "|" + (st.value.pend.node ?? "") + "|" + props.room.moves.length : "", v => { if (v && !busy.value) props.act("live", { think: st.value.pend.kind }); });
        const thinkOf = p => !busy.value && st.value.pend && st.value.pend.p === p && st.value.pend.kind !== "nego" && (live.value[p] || {}).think;
        const lookOf = computed(() => { const pd = st.value.pend; if (!pd || pendMine.value) return -1; const v = (live.value[pd.p] || {}).look; return typeof v === "number" ? v : -1; });
        // 応援：ほかの 人の 番の あいだ。1.2秒に 1回まで
        let myCheer = 0, lastCheer = 0;
        const canCheer = computed(() => !st.value.over && st.value.turn && st.value.turn !== props.me);
        const cheer = () => { const t = Date.now(); if (t - lastCheer < 1200) return; lastCheer = t; myCheer++; props.act("live", { cheer: myCheer }); };
        const hearts = reactive([]); let heartK = 0, cheerPrimed = false; const cheerSeen = {};
        watch(() => Object.entries(live.value).map(([k, v]) => k + ":" + ((v && v.cheer) || 0)).join(","), () => {
          const first = !cheerPrimed; cheerPrimed = true;
          for (const [k, v] of Object.entries(live.value)) {
            const n = (v && v.cheer) || 0, was = cheerSeen[k] ?? 0;
            cheerSeen[k] = n;
            if (first || n <= was) continue;                                // 入った ときの 分は 出さない
            const to = st.value.turn; if (!to) continue;
            const q = L.value.pos(disp[to] ?? 0), id = ++heartK, from = k.replace("👀", "");
            hearts.push({ id, x: q.x + (Math.random() * 40 - 20), y: q.y - 70, from: from === props.me ? "あなた" : from, e: ["❤️", "📣", "✨", "👏"][id % 4] });
            setTimeout(() => { const j = hearts.findIndex(h => h.id === id); if (j >= 0) hearts.splice(j, 1); }, 1800);
            if (to === props.me) sfx("pikon");
          }
        }, { immediate: true });
        // ルーレット：だれかが 回しはじめたら、みんなの 画面でも その 瞬間に 回る（止まる 数は 手が とどいて から）
        const spinSeen = {};
        watch(() => { const t = st.value.turn; return t ? t + ":" + ((live.value[t] || {}).spin || 0) : ""; }, v => {
          if (!v) return;
          const t = v.slice(0, v.lastIndexOf(":")), n = +v.slice(v.lastIndexOf(":") + 1), was = spinSeen[t];
          spinSeen[t] = n;
          if (was === undefined || n <= was || t === props.me || busy.value || wheel.show) return;
          freeSpin(t, false);
        }, { immediate: true });
        // ---- もどって きた とき：いない あいだの できごとを まとめて 見せる（1つずつの アニメは とばす）----
        const digest = ref(null);
        let hiddenAt = 0, hiddenEv = 0;
        const onVis = () => {
          if (document.visibilityState === "hidden") { hiddenAt = Date.now(); hiddenEv = st.value.ev.length; }
          else if (hiddenAt && Date.now() - hiddenAt > 15000) {
            hiddenAt = 0;
            if (st.value.ev.length - hiddenEv >= 2) jumpDigest(hiddenEv);            // いない あいだに もう 届いて いた 分
            else catchUp = { from: hiddenEv, until: Date.now() + 6000 };            // これから 届く 分
          }
          else hiddenAt = 0;
        };
        document.addEventListener("visibilitychange", onVis);
        Vue.onUnmounted(() => document.removeEventListener("visibilitychange", onVis));
        function makeDigest(evs) {
          const rows = evs.filter(e => !e.quiet && (e.msg || e.pub)).map(e => {
            const mv = props.room.moves[e.mi] || {};
            return { by: e.by === props.me ? "あなた" : e.by, sub: !!mv.proxy, msg: String(e.by === props.me || !e.pub ? e.msg : e.pub).split("／")[0] };
          });
          if (rows.length) digest.value = { rows: rows.slice(-10), more: Math.max(0, rows.length - 10) };
        }
        // ---- 結果発表：さいごの 手が とどいたら、みんなの 画面で 同時に 最下位から 1人ずつ ----
        const cere = ref(null); window.__lfCere = window.__lfCere || {};
        watch(() => !!st.value.over && !pop.value && !busy.value, on => {
          const key = props.room.id + "-" + props.room.no + "-" + props.room.seed;
          if (!on || window.__lfCere[key] || !st.value.over.ranks || st.value.over.ranks.length < 2) return;
          window.__lfCere[key] = 1;
          const n = st.value.over.ranks.length;
          cere.value = { n, shown: 0, done: false, t: [] };
          const c = cere.value;                          // 画面に 反映される ように、入れた あとの もの（reactive）を さわる
          sfx("snare");
          for (let k = 1; k <= n; k++) c.t.push(setTimeout(() => { if (cere.value === c) { c.shown = k; sfx(k === n ? "fanfare" : "pikon"); if (k === n && window.SFX) window.SFX.jingle(); } }, 900 + k * 1100));
          c.t.push(setTimeout(() => { if (cere.value === c) c.done = true; }, 900 + n * 1100 + 2600));
        }, { immediate: true });
        const cereSkip = () => { const c = cere.value; if (!c) return; if (c.shown < c.n) { c.shown = c.n; } else { c.t.forEach(clearTimeout); cere.value = null; } };
        watch(() => cere.value && cere.value.done, d => { if (d) setTimeout(() => { if (cere.value && cere.value.done) cere.value = null; }, 600); });
        // ---- オークション・競馬・早押しの 画面 ----
        const auc = computed(() => { const pd = st.value.pend; return pd && pd.kind === "nego" && pd.what === "auction" ? pd : null; });
        const aucNext = inc => { const c = auc.value.ctx; return (c.top || c.start - 10) + inc; };
        const bid = inc => { if (!auc.value || watching.value) return; props.act("move", { ply: props.room.moves.length, d: { k: "bid", a: aucNext(inc) } }); };
        // みんなで 読む 合図の 画面
        const gate = computed(() => { const pd = st.value.pend; return pd && pd.gate && !pd.gate.open ? pd : null; });
        const gateT = ref(0), gateNow = ref(Date.now());
        watch(() => gate.value && gate.value.p + "|" + gate.value.node + "|" + gate.value.kind + "|" + (gate.value.what || ""), k => { gateT.value = k ? Date.now() : 0; }, { immediate: true });
        const gateTick = setInterval(() => { if (gate.value) gateNow.value = Date.now(); }, 1000);
        Vue.onUnmounted(() => clearInterval(gateTick));
        const gateInfo = computed(() => {
          const g = gate.value; if (!g) return null;
          const by = g.p === props.me ? "あなた" : g.p + " さん";
          if (g.kind === "quiz") return { title: "⚡ クイズ 早押し！", lead: `${by}が 勉強マスに 止まった！`,
            rules: [`${g.p === props.me ? "あなたは" : g.p + " さんは"} ふつうに こたえる`, "ほかの 人も 1回だけ 早押しで こたえられる", `いちばん はやく 正解した 人は ${Math.max(1, Math.ceil(g.reward / 2))}${U} と 学問+1`] };
          const rules = { race: ["馬を えらんで 10" + U + " かけられる（かけない ことも できる）", "当たれば オッズの 倍"], auction: ["入札は いっせいに スタート", "前より 10" + U + " 以上 高く。いちばん 高い 人が 落札（" + (V4R.value ? "お金・家を 売った 分・銀行ローンまで" : "現金だけ") + "）"] }[g.what]
            || [g.p === props.me ? "みんなの へんじを 見てから きめられるよ" : "へんじを したら " + g.p + " さんが きめるよ"];
          return { title: g.p === props.me ? negoTitle.value : `📩 ${g.p} さんからの 相談`, lead: g.req, rules };
        });
        const gateCanGo = computed(() => { const g = gate.value; return !!g && !watching.value && (g.gate.need.includes(props.me) || g.p === props.me) && !g.gate.ok.includes(props.me); });
        const gateForce = computed(() => { const g = gate.value; return !!g && !watching.value && (g.gate.need.includes(props.me) || g.p === props.me) && gateNow.value - gateT.value > 30000; });
        const gateGo = force => props.act("move", { ply: props.room.moves.length, d: { k: "ready", ...(force ? { force: 1 } : {}) } });
        const qFast = computed(() => { const pd = st.value.pend; return pd && pd.kind === "quiz" && !(pd.gate && !pd.gate.open) ? pd : null; });
        const myQ = computed(() => qFast.value && (qFast.value.fast || []).find(x => x.q === props.me));
        const qAns = i => { if (!qFast.value || myQ.value || watching.value || qFast.value.p === props.me || !fastOk(props.me, qFast.value)) return; props.act("move", { ply: props.room.moves.length, d: { k: "qans", i } }); };

        // ---- 表示 ----
        const chrSvg = id => CH.svg(id);
        const sceneSvg = id => SCENES ? SCENES.list[id] : "";
        const colorOf = p => CHR_COLORS[st.value.players.indexOf(p) % CHR_COLORS.length];
        const pieceStyle = p => {
          const id = disp[p] ?? 0, q = fly[p] || L.value.pos(id);
          if (fly[p]) return { left: q.x - 24 + "px", top: q.y - 66 + "px", zIndex: 30 };      // 移動中は 道の まん中を
          const same = st.value.players.filter(x => (disp[x] ?? 0) === id && !fly[x]), k = same.indexOf(p), m = same.length;
          const dx = m > 1 ? (k - (m - 1) / 2) * 20 : 0;
          return { left: q.x - 24 + dx + "px", top: q.y - 66 - (k % 2) * 6 + "px", zIndex: 10 + k };
        };
        const sqStyle = nd => { const q = L.value.pos(nd.id); return { left: q.x - SQ / 2 + "px", top: q.y - SQ / 2 + "px" }; };
        const jobText = me => me.retired ? `🎉年金ぐらし（${me.sal}万）` : (me.job ? `${me.job.e}${me.free ? "フリー" : me.civil ? "公務員" : ""}${me.job.n}${titleOf(me) && titleOf(me) !== me.job.n ? "・" + titleOf(me) : ""}（${me.sal}万）` : me.pos < 12 ? "🎒中学生" : "🎒学生");
        const KIND_TXT = { job: "しごとを えらんで", change: "転職先を えらんで", offer: "引きぬきの 話を 考えて", civiljob: "公務員の しごとを えらんで", rehire: "再就職先を えらんで",
          fork: "道を えらんで", exam: "受ける 学校を えらんで", house: "家を えらんで", hfund: "家の お金を 考えて", invest: "投資を 考えて", invest2: "投資の 額を 考えて",
          casino: "カジノで 考えて", casino2: "カジノで 考えて", lottery: "宝くじを 考えて", horse: "馬を えらんで", hobby: "趣味を 考えて", marry: "結婚を 考えて", chance: "チャンスカードを えらんで",
          rival: "対決の 相手を えらんで", joint: "共同経営の 相手を えらんで", trip: "旅行を 考えて", juku: "塾を 考えて", gfund: "お金の 用意を 考えて" };
        const thinkTxt = p => { const k = st.value.pend && st.value.pend.kind; return (KIND_TXT[k] || "えらんで") + "いる…"; };
        const turnText = computed(() => {
          const s = st.value;
          if (s.over) return "全員 ゴール！";
          if (busy.value) return "…";
          const who = (s.pend ? s.pend.p : s.turn) === props.me ? "あなた" : (s.pend ? s.pend.p : s.turn) + " さん";
          if (s.pend) return s.pend.p === props.me ? (s.pend.kind === "quiz" ? "クイズに こたえてね" : s.pend.kind === "fork" ? "どっちの 道に すすむ？" : s.pend.kind === "exam" ? "どこを 受ける？" : "えらんでね")
                                                   : s.pend.kind === "quiz" ? `${who}が クイズに 挑戦中…` : `${who}が ${KIND_TXT[s.pend.kind] || "えらんで"}います…`;
          return s.turn === props.me ? "" : `${who}の 番`;
        });
        const detail = ref("");
        const legend = ref(false);
        // 自分の 番に なったら 画面の まん中に 大きく「あなたの 番！」
        const myTurnBig = ref(false); let mtT = 0;
        // 自分の 番に なった（ほかの 人の 画面も 見おわって 回せる）とき：「あなたの 番」と 効果音
        watch(() => !intro.value && !busy.value && !pop.value && !anim.value && !st.value.over && !st.value.pend && st.value.turn === props.me && !holdSpin.value, v => { clearTimeout(mtT); myTurnBig.value = v; if (v) { sfx("myturn"); mtT = setTimeout(() => { myTurnBig.value = false; }, 1600); } });
        // 自分の へんじが いる とき（「読んだ！」・友だちからの 相談）：小さな 合図
        watch(() => (gateCanGo.value ? "g" + props.room.moves.length : "") + (ng.value && ng.value.what !== "auction" && ng.value.to.includes(props.me) && !rp(props.me) ? "n" + ng.value.round + "|" + ng.value.what : ""), (v, o) => { if (v && v !== o) sfx("askme"); });
        // 全体マップ（右上）
        const mini = computed(() => {
          const Lv = L.value, w = Lv.vert ? 60 : 200, h = Lv.vert ? 200 : 60;
          return { sx: w / Lv.W, sy: h / Lv.H, w, h };
        });
        function miniJump(e) {
          const el = map.value, r = e.currentTarget.getBoundingClientRect(), m = mini.value, z = zoom.value;
          const x = (e.clientX - r.left) / m.sx, y = (e.clientY - r.top) / m.sy;
          el.scrollTo({ left: x * z - el.clientWidth / 2, top: y * z - el.clientHeight / 2, behavior: "smooth" });
        }
        const fmt = yen;
        const stageName = computed(() => { const me = st.value.P[props.me]; if (!me) return ""; let n = STAGES[0][1]; for (const [id, l] of STAGES) if ((disp[props.me] ?? me.pos) >= id) n = l; return n; });
        // 期が おわったら 自分の ステータスを セーブ（つぎの 期で つづきから）
        const saved = ref(false);
        watch(() => st.value.over, o => {
          if (!o || saved.value || !st.value.P[props.me] || st.value.P[props.me].cpu) return;
          const key = "lf-save-" + props.room.id + "-" + props.room.no + "-" + props.room.seed;
          window.__lfSaved = window.__lfSaved || {};
          saved.value = true;
          if (window.__lfSaved[key]) return;
          window.__lfSaved[key] = 1;
          props.act("lifesave", { data: saveOf(st.value, props.me) });
        }, { immediate: true });
        // 念のため：部屋が「おわり」に なったら もう一度 セーブを 送る（とちゅうで 消えて いても 次の 期へ すすめる ように）
        const resave = () => { const P0 = st.value.P[props.me]; if (st.value.over && P0 && !P0.cpu) props.act("lifesave", { data: saveOf(st.value, props.me) }); };
        watch(() => props.room.status, (v, old) => { if (v === "end" && old && old !== "end") resave(); });
        // 同じ メンバーで つぎの 期へ（順番は いまの まま）。セーブが まだ とどいて いない 人が いたら サーバーが 待つように いう
        const nextPhase = () => { resave(); props.act("nextphase", { order: props.room.players.map(x => x.name) }, `同じ メンバーで 第${PH + 1}期 ${PHASES[PH + 1].n}へ すすむ？`); };
        const openGuide = () => window.dispatchEvent(new Event("lf-guide"));
        // はじめての 人への 案内（この 端末で 1回だけ）。対象の ボタンを 光らせて 1つずつ 説明
        const COACH = [
          { t: "🎡 あなたの 番に なったら、右下の ルーレットを 押して 回そう！", sel: ".lf-spinbtn" },
          { t: "🟥 赤い 枠の マスは 通りかかるだけでも 止まるよ。マスの 色の 意味は「？」で 見られる", sel: ".lf-zoom button[title='マスの 色']" },
          { t: "👤 上の 名前を 押すと、お金・学問・スキル などが 見られるよ", sel: ".lf-p" },
          { t: "📜 で できごとの 記録、📋 で ルールと 攻略法が いつでも 見られるよ", sel: ".lf-bar [title='できごとの 記録'], .lf-zoom [title='ルールと 攻略法']" },
        ];
        const coach = ref(-1);
        let coachSeen = false; try { coachSeen = localStorage.getItem("lf-coach1") === "1"; } catch (e) { coachSeen = false; }
        watch(() => !intro.value && !watching.value && !busy.value && !pop.value && !st.value.over, ok => { if (ok && !coachSeen && coach.value < 0) { coachSeen = true; coach.value = 0; } }, { immediate: true });
        const coachEnd = () => { coach.value = -1; try { localStorage.setItem("lf-coach1", "1"); } catch (e) { /* 保存 できない ときは この 画面だけ */ } };
        const coachNext = () => { if (coach.value < COACH.length - 1) coach.value++; else coachEnd(); };
        watch(coach, v => { document.querySelectorAll(".lf-coachhi").forEach(e => e.classList.remove("lf-coachhi")); if (v >= 0) nextTick(() => document.querySelectorAll(COACH[v].sel).forEach(e => e.classList.add("lf-coachhi"))); });
        const msgLines = m => String(m || "").split("／").map(x => x.trim()).filter(Boolean);
        return { endAsk, endMine, endVote, speed, toggleSpeed, SPD, leftOf, rankOf, idleWho, robotOnce, fastOk, COACH, coach, coachEnd, coachNext, review, thinkTxt, skillBars, logOpen, logRows, msgLines, openGuide, V4R, V5R, skillLine, bidCapOf, behind, holdSpin, gate, gateInfo, gateCanGo, gateForce, gateGo, live, watching, thinkOf, lookOf, canCheer, cheer, hearts, digest, cere, cereSkip, auc, aucNext, bid, qFast, myQ, qAns, needsSet, replyYes, toggleSel, ngc, guarCalc, pInfoA, pInfoB, partnerInfo, RATES, ng, rp, negoSel, loanCalc, negoTitle, negoGo, myReply, amtChoices, sendReply, ARCHETYPES, PHASES, nextPhase, PH, PHN, saved, WHEEL_ICON, intro, introOut, skipIntro, TITLE, titleOf, TIPS, seenTips, tipOpen, tipList, kidText, finishNow, stageName, st: vs, closePop, map, vert, L, zoom, setZoom, fitAll, onTouchStart, onTouchMove, onTouchEnd, onWheel, camera,
                 disp, mood, hop, busy, pop, wheel, ready, armed, hideWheel, hideSheet, myTurn, pendMine, spin, pick, isCpu, reach,
                 chrSvg, colorOf, pieceStyle, sqStyle, fly, dust, sceneSvg, say, anim, skipAnim, HORSES, sfxOn, toggleSfx, bgmOn, toggleBgm, myTurnBig, jobText, turnText, detail, legend, mini, miniJump, fmt,
                 BOARD, CAT, LEGEND, goalIcon, GOALS, HOBBIES, HOUSES, EDU, artSvg, SQ, IH };
      },
      template: `
      <div class="lf" :class="{ vert }">
        <!-- 人：小さな チップ（タップで くわしく）-->
        <div class="lf-ps">
          <button v-for="p in st.players" :key="p" class="lf-p" :class="{ turn: st.turn === p && !st.over, me: p === me, done: st.P[p].done }" :style="{ borderColor: st.turn === p ? colorOf(p) : '' }" @click="detail = detail === p ? '' : p">
            <span class="lf-av" v-html="chrSvg(st.P[p].chr)"></span>
            <span class="lf-pi"><b>{{ p === me ? 'あなた' : p }}<em v-if="(room.players.find(x => x.name === p) || {}).sub" class="lf-sub">🤖代打</em><em v-else-if="(room.players.find(x => x.name === p) || {}).away" class="lf-sub">📶</em></b><small v-if="titleOf(st.P[p])" class="lf-title">{{ titleOf(st.P[p]) }}</small><span class="lf-money" :class="{ neg: st.P[p].money < 0 }">{{ fmt(st.P[p].money) }}</span><small>😊{{ st.score[p].happy }} <span class="lf-fame">🌟{{ st.P[p].fame }}</span></small><small v-if="!st.over" class="lf-left">{{ st.P[p].done ? '🏁ゴール' : '🏁あと' + leftOf(p) }}・{{ rankOf[p] }}位</small></span>
          </button>
        </div>
        <div v-if="detail && st.P[detail]" class="lf-detail" @click="detail = ''">
          <div class="lf-dh"><span class="lf-av" v-html="chrSvg(st.P[detail].chr)"></span><b>{{ detail === me ? 'あなた' : detail }}</b><small>（タップで とじる）</small></div>
          <div v-if="st.P[detail].from === 'type' && ARCHETYPES[st.P[detail].typ]">{{ ARCHETYPES[st.P[detail].typ].e }} {{ ARCHETYPES[st.P[detail].typ].n }}</div>
          <div>{{ jobText(st.P[detail]) }}・{{ EDU[st.P[detail].edu] }}</div>
          <div v-if="st.P[detail].partner">🤝 共同経営：{{ st.P[detail].partner.q }} さんが 手伝い中（取り分 {{ st.P[detail].partner.rate }}%）</div>
          <div v-for="b in st.players.filter(x => st.P[x].partner && st.P[x].partner.q === detail)" :key="'pt' + b">🤝 {{ b }} さんの 会社を 手伝い中（取り分 {{ st.P[b].partner.rate }}%）</div>
          <div>📚学問 {{ st.P[detail].study }}<small class="lf-role">入れるか</small>　🛠️スキル {{ skillLine(detail) }}<small class="lf-role">給料・出世</small>　🌟名声 {{ st.P[detail].fame }}<small class="lf-role">声が かかる</small><template v-if="!st.P[detail].job">　🎮あそび {{ st.P[detail].play }}<b v-if="st.P[detail].play > st.P[detail].study / 2" class="warn">（留年の きけん）</b></template></div>
          <div v-if="V5R && skillBars(detail).length > 1" class="lf-skbars"><div v-for="b in skillBars(detail)" :key="b.k" class="sb" :class="{ cur: b.cur, free: b.free }"><span>{{ b.n }}</span><i><u :style="{ width: b.w + '%' }"></u></i><b>{{ b.v }}</b></div></div>
          <div>💰 {{ fmt(st.P[detail].money) }}<template v-if="st.P[detail].loan">　🏦ローン {{ st.P[detail].loan }}${U}</template><template v-if="st.P[detail].nest">　💤寝かせ中 {{ st.P[detail].nest }}${U}</template><template v-if="st.P[detail].sch">　🎓奨学金 のこり {{ st.P[detail].sch }}${U}</template>　😊幸福度 {{ st.score[detail].happy }}</div>
          <div class="lf-tags"><span v-if="st.P[detail].married"><i v-html="IH('💍')"></i>結婚</span><span v-if="st.P[detail].kids"><i v-html="IH('👶')"></i>×{{ st.P[detail].kids }}</span><span v-if="st.P[detail].pets"><i v-html="IH('🐶')"></i>×{{ st.P[detail].pets }}</span><span v-if="st.P[detail].house >= 0">{{ HOUSES[st.P[detail].house].e }}{{ HOUSES[st.P[detail].house].n }}<template v-if="!HOUSES[st.P[detail].house].rent">（いま {{ st.P[detail].hval }}${U}{{ st.P[detail].co ? '・' + st.P[detail].co + ' さんと 共同' : '' }}）</template></span><span v-else-if="PH > 1">🏡 実家ぐらし</span><span v-for="h in st.P[detail].hobbies" :key="h">{{ HOBBIES[h].e }}{{ HOBBIES[h].n }}</span></div>
        </div>

        <!-- 地図 -->
        <div class="lf-mapwrap">
          <div class="lf-map" ref="map" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd" @wheel="onWheel">
            <div class="lf-zoombox" :style="{ width: L.W * zoom + 'px', height: L.H * zoom + 'px' }">
              <div class="lf-world" :style="{ width: L.W + 'px', height: L.H + 'px', transform: 'scale(' + zoom + ')' }">
                <div v-for="(b, i) in L.bands" :key="'bd' + i" class="lf-band" :style="{ ...b.s, background: b.c }"><span>{{ b.l }}</span></div>
                <span v-for="(d, i) in L.scenes" :key="'sc' + i" class="lf-scene" :style="{ left: d.x + 'px', top: d.y + 'px' }" v-html="sceneSvg(d.id)"></span>
                <span v-for="(d, i) in L.decor" :key="'d' + i" class="lf-art" :style="{ left: d.x + 'px', top: d.y + 'px' }" v-html="artSvg(d.a)"></span>
                <svg class="lf-lines" :width="L.W" :height="L.H">
                  <g class="river"><path v-for="(d, i) in L.rivers" :key="'rv' + i" class="water" :d="d"/><path v-for="(d, i) in L.rivers" :key="'rw' + i" class="shine" :d="d"/></g>
                  <g class="trees"><g v-for="(t, i) in L.trees" :key="'t' + i" :transform="'translate(' + t.x + ',' + t.y + ') scale(' + t.s + ')'"><ellipse cy="9" rx="10" ry="4" fill="#00000014"/><circle r="10" :fill="t.c"/><circle cx="-3" cy="-3" r="4" fill="#a3dc8c"/></g></g>
                  <!-- 道は 層ごとに まとめて かく → 分かれ目・合流で ふちの 線が 出ない -->
                  <path v-for="(d, i) in L.roads" :key="'rg' + i" class="verge" :d="d"/>
                  <path v-for="(d, i) in L.roads" :key="'re' + i" class="curb" :d="d"/>
                  <path v-for="(d, i) in L.roads" :key="'ra' + i" class="road" :d="d"/>
                  <path v-for="(d, i) in L.roads" :key="'rc' + i" class="cline" :d="d"/>
                  <g v-for="(b, i) in L.rails" :key="'rl' + i" class="rail2" :transform="'translate(' + b.x + ',' + b.y + ') rotate(' + b.rot + ')'"><path d="M-20 -21 L20 -21 M-20 21 L20 21"/><circle cx="-20" cy="-21" r="3"/><circle cx="20" cy="-21" r="3"/><circle cx="-20" cy="21" r="3"/><circle cx="20" cy="21" r="3"/></g>
                  <path v-for="(d, i) in L.paths" :key="'p' + i" class="path" :d="d"/>
                  <g v-for="(b, i) in L.bridges" :key="'br' + i" class="bridge" :transform="'translate(' + b.x + ',' + b.y + ') rotate(' + b.rot + ')'">
                    <path class="arch" d="M-13 -24 Q0 -30 13 -24 L13 24 Q0 30 -13 24 Z"/>
                    <path class="plank" d="M-10 -22 L10 -22 M-10 -14 L10 -14 M-10 -6 L10 -6 M-10 2 L10 2 M-10 10 L10 10 M-10 18 L10 18"/>
                    <path class="rail" d="M-13 -26 Q-16 0 -13 26 M13 -26 Q16 0 13 26"/></g>
                </svg>
                <div v-for="nd in BOARD" :key="nd.id" class="lf-sq" :class="['c-' + CAT[nd.t], 't-' + nd.t, { stop: nd.stop, reach: reach[nd.id] !== undefined }]" :style="sqStyle(nd)" :title="nd.x">
                  <span class="ic" v-html="IH(goalIcon(nd))"></span><span class="lb">{{ nd.l }}</span>
                  <span v-if="reach[nd.id] !== undefined" class="lf-reach" :class="{ stopfork: reach[nd.id] === 'stop' }">{{ reach[nd.id] === 'stop' ? '止まって えらぶ' : reach[nd.id] }}</span>
                </div>
                <span v-for="h in hearts" :key="'ht' + h.id" class="lf-heart" :style="{ left: h.x + 'px', top: h.y + 'px' }">{{ h.e }}<small>{{ h.from }}</small></span>
                <span v-for="d in dust" :key="'du' + d.k" class="lf-dust" :style="{ left: d.x + 'px', top: d.y + 'px' }"><i></i><i></i><i></i></span>
                <div v-for="p in st.players" :key="'pc' + p" class="lf-piece" :class="{ turn: st.turn === p && !st.over, fly: !!fly[p] }" :style="pieceStyle(p)">
                  <i class="lf-shd"></i>
                  <span v-if="say[p]" class="lf-say">{{ say[p] }}</span>
                  <span v-else-if="thinkOf(p)" class="lf-think">🤔<i>{{ thinkTxt(p) }}</i></span>
                  <div class="chr" :class="[mood[p], 'h' + ((hop[p] || 0) % 2)]" v-html="chrSvg(st.P[p].chr)"></div>
                  <span class="lf-tag" :style="{ background: colorOf(p) }">{{ p === me ? 'あなた' : p.replace('🤖', '') }}</span>
                </div>
              </div>
            </div>
          </div>
          <!-- 右上：全体マップ・ズーム・色の 意味 -->
          <div class="lf-mini" :style="{ width: mini.w + 'px', height: mini.h + 'px' }" @click="miniJump">
            <svg :width="mini.w" :height="mini.h" :viewBox="'0 0 ' + L.W + ' ' + L.H" preserveAspectRatio="none">
              <rect v-for="(b, i) in L.bands" :key="'mb' + i" :x="parseFloat(b.s.left)" :y="parseFloat(b.s.top)" :width="parseFloat(b.s.width)" :height="parseFloat(b.s.height)" :fill="b.c"/>
              <path v-for="(d, i) in L.rivers" :key="'mr' + i" :d="d" fill="none" stroke="#8fcdf0" stroke-width="2" vector-effect="non-scaling-stroke"/>
              <path v-for="(d, i) in L.roads" :key="'ml' + i" :d="d" fill="none" stroke="#b9aea3" stroke-width="1.4" vector-effect="non-scaling-stroke"/>
              <ellipse v-for="p in st.players" :key="'md' + p" :cx="L.pos(disp[p] ?? 0).x" :cy="L.pos(disp[p] ?? 0).y" :rx="5 / mini.sx" :ry="5 / mini.sy" :fill="colorOf(p)" stroke="#fff" :stroke-width="1.5 / mini.sx"/>
            </svg>
          </div>
          <div class="lf-zoom">
            <button @click="setZoom(zoom * 1.2)" title="大きく">＋</button><button @click="setZoom(zoom / 1.2)" title="小さく">−</button>
            <button @click="fitAll" title="全体を 見る">⤢</button><button @click="camera(st.P[me] ? (disp[me] ?? 0) : 0)" title="自分の 場所へ">◎</button>
            <button @click="legend = !legend" title="マスの 色">？</button>
            <button @click="openGuide" title="ルールと 攻略法">📋</button>
          </div>
          <div v-if="legend" class="lf-legend" @click="legend = false"><span v-for="g in LEGEND" :key="g[0]" class="lg" :class="'c-' + g[0]">{{ g[1] }}</span><small>赤い 枠は 止まる マス</small></div>

          <!-- できごと（まんなかの カード）-->
          <!-- ギャンブル・投資の 演出 -->
          <div v-if="anim" class="lf-anim" :class="'k-' + anim.k" @click="skipAnim">
            <div class="who">{{ anim.by === me ? 'あなた' : anim.by }}</div>
            <template v-if="anim.k === 'slot'">
              <div class="slot"><div v-for="(r, k) in anim.reels" :key="k" class="reel"><div class="strip" :style="{ '--n': r.length - 1, animationDuration: (1.1 + k * 0.45) + 's' }"><span v-for="(x, j) in r" :key="j">{{ x }}</span></div></div></div>
              <div class="lever">{{ anim.step < 6 ? '🎰 スロット！' : anim.mul >= 3 ? '🎉 大当たり！' : anim.mul ? '✨ 当たり！' : '💸 はずれ…' }}</div>
            </template>
            <template v-else-if="anim.k === 'race'">
              <div class="race"><div v-for="(h, i) in HORSES" :key="i" class="lane" :class="{ mine: anim.picks ? anim.picks[me] === i : anim.pick === i }"><span class="no" :style="{ background: h.c }">{{ i + 1 }}</span><span class="rh"><b>🏇</b><small>{{ h.e }}</small></span><span class="goal"></span><small v-if="anim.picks" class="pk">{{ Object.keys(anim.picks).filter(q => anim.picks[q] === i).map(q => q === me ? 'あなた' : q).join('・') }}</small></div></div>
              <div class="caster">🎙️ {{ anim.step < 1 ? 'スタート！ 各馬 いっせいに 飛びだした！' : anim.lines[Math.min(anim.step - 1, anim.lines.length - 1)] }}</div>
            </template>
            <template v-else-if="anim.k === 'lotto'">
              <div class="lotto"><div class="row"><small>当せん番号</small><span v-for="(d, j) in anim.num" :key="j" class="dg" :class="{ on: anim.step > j }">{{ anim.step > j ? d : '?' }}</span></div>
                <div class="row"><small>{{ anim.who || 'あなたの 番号' }}</small><span v-for="(d, j) in anim.mine" :key="j" class="dg mine" :class="{ on: anim.step > 6, hit: anim.step > 6 && d === anim.num[j], miss: anim.step > 6 && d !== anim.num[j] }">{{ anim.step > 6 ? d : '?' }}</span></div></div>
              <div class="lever">{{ anim.step <= 6 ? '🎟️ 抽せん中…' : anim.mul ? '🎉 当たり！' : '😱 おしい！ 1けた ちがい…' }}</div>
            </template>
            <template v-else-if="anim.k === 'chart'">
              <div class="chart"><div class="nm">{{ anim.e }} {{ anim.n }}</div>
                <svg viewBox="0 0 280 120"><line x1="10" :y1="anim.base" x2="270" :y2="anim.base" stroke="#ccc" stroke-dasharray="4 4"/><polyline :points="anim.pts" fill="none" :stroke="anim.mul >= 1 ? '#2aa267' : '#e0533d'" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" class="line"/></svg>
                <div class="res" :class="{ up: anim.mul >= 1 }" :style="{ opacity: anim.step >= 6 ? 1 : 0 }">×{{ anim.mul }}<small>{{ anim.head }}</small></div></div>
            </template>
            <template v-else-if="anim.k === 'meter'">
              <div class="meter"><div class="nm">🚀 {{ anim.l }}</div>
                <div class="bar"><i class="big" :style="{ width: anim.rate * 0.3 + '%' }"></i><i class="ok" :style="{ left: anim.rate * 0.3 + '%', width: anim.rate * 0.7 + '%' }"></i><i class="ng" :style="{ left: anim.rate + '%', width: 100 - anim.rate + '%' }"></i><b class="needle" :style="{ left: '0%' }"></b></div>
                <div class="key"><span class="big">大成功</span><span class="ok">成功 {{ Math.round(anim.rate) }}%</span><span class="ng">失敗</span></div></div>
              <div class="lever">{{ anim.step < 7 ? '🎯 どこで 止まる…？' : anim.big ? '🎉 大成功！' : anim.ok ? '✨ 成功！' : '💥 失敗…' }}<b v-if="anim.step >= 7" :class="anim.d > 0 ? 'up' : 'down'"> {{ anim.d > 0 ? '+' : '' }}{{ fmt(anim.d) }}</b></div>
            </template>
            <template v-else-if="anim.k === 'nest'">
              <div class="nest"><div class="tree" :style="{ transform: 'scale(' + (0.6 + Math.min(1, anim.step / 6) * 0.5 * anim.m) + ')' }">{{ anim.step < 3 ? '🌱' : anim.step < 5 ? '🌿' : '🌳' }}<span v-if="anim.step >= 5" class="coins">💰</span></div>
                <div class="num">{{ fmt(Math.round(anim.base + (anim.got - anim.base) * Math.min(1, anim.step / 6))) }}</div>
                <div class="mul">×{{ (1 + (anim.m - 1) * Math.min(1, anim.step / 6)).toFixed(2) }}</div></div>
              <div class="lever">{{ anim.step < 6 ? '💤 寝かせた お金が そだって いる…' : '🎉 ' + fmt(anim.base) + ' → ' + fmt(anim.got) + '（' + anim.m + '倍）' }}</div>
            </template>
            <div class="skip">タップで とばす</div>
          </div>
          <div v-if="pop || anim" class="lf-popcatch" @click="anim ? skipAnim() : closePop(true)"></div>
          <div v-if="myTurnBig" class="lf-myturn"><span>あなたの 番！</span></div>
          <div v-if="coach >= 0 && !intro" class="lf-coach"><div class="cc"><small>はじめての 人へ {{ coach + 1 }} / {{ COACH.length }}</small><p>{{ COACH[coach].t }}</p>
            <div class="btns"><button class="linkb" @click="coachEnd">とばす</button><button class="btn pri" @click="coachNext">{{ coach === COACH.length - 1 ? 'はじめる！' : 'つぎへ' }}</button></div></div></div>
          <div v-if="pop" class="lf-pop" @click="closePop(true)" :class="{ good: (pop.delta[pop.by] || 0) > 0, bad: (pop.delta[pop.by] || 0) < 0 }">
            <div class="lf-pop-who"><span class="lf-av sm" v-html="chrSvg(st.P[pop.by].chr)"></span>{{ pop.by === me ? 'あなた' : pop.by }}</div>
            <div v-if="pop.q" class="lf-q">Q. {{ pop.q }}</div>
            <div class="lf-pop-msg"><div v-for="(l, k) in msgLines(pop.msg)" :key="k" class="ml" :class="{ first: k === 0 }">{{ l }}</div></div>
            <small class="lf-pop-tap">{{ pop.by === me ? '画面を タップで つぎへ' : pop.by + ' さんが タップすると すすむよ（自分でも とじられる）' }}</small>
            <button v-if="pop.tip && TIPS[pop.tip]" class="lf-tipbtn" @click.stop="tipOpen = pop.tip">📖 まめちしき：{{ TIPS[pop.tip].t }}</button>
            <div class="lf-deltas"><span v-for="(d, p) in pop.delta" :key="p" :class="d > 0 ? 'up' : 'down'">{{ p === me ? 'あなた' : p }} {{ d > 0 ? '+' : '' }}{{ fmt(d) }}</span></div>
          </div>

          <!-- えらぶ（下から 出る シート）-->
          <!-- 友だちへの 相談：頼んだ 人 -->
          <div v-if="!busy && !pop && gate && gateInfo" class="lf-sheet lf-gate">
            <div class="lf-ask">{{ gateInfo.title }}</div>
            <div class="lf-gate-lead">{{ gateInfo.lead }}</div>
            <ul class="lf-gate-rules"><li v-for="(r, k) in gateInfo.rules" :key="k">{{ r }}</li></ul>
            <div class="lf-gate-who"><span v-for="q in gate.gate.need" :key="q" :class="{ ok: gate.gate.ok.includes(q) }">{{ gate.gate.ok.includes(q) ? '✅' : '⏳' }} {{ q === me ? 'あなた' : q }}<small v-if="(room.players.find(x => x.name === q) || {}).sub">🤖代打</small></span></div>
            <button v-if="gateCanGo" class="btn pri lf-gate-go" @click="gateGo(false)">読んだ！</button>
            <div v-else class="lf-gate-wait">{{ watching ? 'みんなが 読み おわるのを まって いるよ' : 'みんなが 読み おわったら いっせいに はじまるよ…' }}</div>
            <button v-if="gateForce && !gateCanGo" class="linkb" @click="gateGo(true)">まだの 人を またずに はじめる</button>
          </div>
          <div v-else-if="!busy && !pop && auc" class="lf-sheet lf-auc">
            <div class="lf-ask"><span v-html="IH('🔨' + HOUSES[auc.ctx.house].e)"></span> {{ HOUSES[auc.ctx.house].n }}の オークション<small>{{ auc.p === me ? 'あなたが 出した 家' : auc.p + ' さんが 出した 家' }}・{{ auc.ctx.start }}${U}から・家の 値打ち {{ HOUSES[auc.ctx.house].v }}${U}・{{ V4R ? 'お金・家を 売った 分・銀行ローンまで' : '現金だけ' }}</small></div>
            <div class="lf-auc-top" :class="{ me: auc.ctx.by === me }">{{ auc.ctx.by ? (auc.ctx.by === me ? 'あなた' : auc.ctx.by) + '：' + auc.ctx.top + '${U}' : 'まだ 入札が ありません' }}<small v-if="auc.ctx.bids">（{{ auc.ctx.bids }}回目）</small></div>
            <div v-if="auc.ctx.log && auc.ctx.log.length" class="lf-auc-log"><span v-for="(x, k) in auc.ctx.log.slice().reverse()" :key="k">{{ x.q === me ? 'あなた' : x.q }} {{ x.a }}${U}</span></div>
            <template v-if="!watching">
              <div class="lf-negq">{{ V4R ? 'あなたが 出せる 上限 ' + fmt(bidCapOf(me)) + '（お金＋家を 売った 分＋銀行ローン）' : 'あなたの お金 ' + fmt(st.P[me].money) }}{{ auc.ctx.by === me ? '・いま あなたが いちばん！' : '' }}</div>
              <div class="chips"><button v-for="inc in [10, 30, 50, 100]" :key="inc" class="chip" :disabled="auc.ctx.by === me || aucNext(inc) > bidCapOf(me)" @click="bid(inc)">🙋 {{ aucNext(inc) }}${U}</button></div>
            </template>
            <div v-if="auc.p === me" class="btns"><button class="btn pri" @click="negoGo('decide')">🔨 落札！ しめきる</button><button class="btn" @click="negoGo('cancel')">中止</button></div>
            <small v-else class="muted">{{ auc.p }} さんが しめきるまで 入札できるよ</small>
          </div>
          <div v-else-if="!busy && !pop && ng && ng.p === me" class="lf-sheet lf-nego">
            <div class="lf-ask">{{ negoTitle }}<small v-if="ngc.haggle">値切り {{ ng.haggles }}/3</small></div>
            <div class="lf-negl">
              <button v-for="q in ng.to" :key="q" class="lf-neg" :class="{ yes: rp(q) && rp(q).yes, no: rp(q) && !rp(q).yes, sel: ngc.sel && negoSel[q] }"
                      :disabled="!(ngc.sel && rp(q) && rp(q).yes)" @click="toggleSel(q)">
                <span class="lf-av sm" v-html="chrSvg(st.P[q].chr)"></span><b>{{ q }}</b>
                <span v-if="!rp(q)" class="w">⏳ へんじ 待ち…</span>
                <span v-else-if="!rp(q).yes" class="w">🙅 {{ ngc.noShow }}</span>
                <span v-else-if="ng.what === 'loan'" class="w">💴 {{ rp(q).amt }}${U}・金利 {{ rp(q).rate }}%<small>返す 合計 {{ Math.round(rp(q).amt * (1 + rp(q).rate / 100)) }}${U}</small><i>{{ negoSel[q] ? '✅' : '⬜' }}</i></span>
                <span v-else-if="ng.what === 'guar'" class="w">🖋️ 上限 +{{ rp(q).amt }}${U}<small>保証料 {{ Math.max(1, Math.round(rp(q).amt * 0.03)) }}${U}</small><i>{{ negoSel[q] ? '✅' : '⬜' }}</i></span>
                <span v-else-if="ng.what === 'partner'" class="w">🤝 取り分 {{ rp(q).rate }}%<small>もうけも 損も {{ rp(q).rate }}% わける</small></span>
                <span v-else-if="ng.what === 'share'" class="w">🏘️ いっしょに 買う！<i>{{ negoSel[q] ? '✅' : '⬜' }}</i></span>
                <span v-else-if="ng.what === 'race'" class="w"><span v-html="IH('🏇' + HORSES[rp(q).h].e)"></span> {{ HORSES[rp(q).h].n }}</span>
                <span v-else-if="rp(q).amt" class="w">👍 {{ rp(q).amt }}${U}</span>
                <span v-else class="w">{{ ngc.yes }}</span>
              </button>
            </div>
            <div v-if="ng.what === 'partner' && pInfoA" class="lf-negx">
              <b>🤝 共同経営の しくみ</b>
              <div>📚 成功率：2人の 学問の 高い ほう（{{ pInfoA.boss }} {{ pInfoA.bossStudy }}・{{ pInfoA.helper }} {{ pInfoA.helpStudy }} → <b>{{ pInfoA.useStudy }}</b>）で 計算</div>
              <div>🛠️ もうけ：{{ pInfoA.helper }} さんの スキルの 半分（+{{ pInfoA.addSkill }}）を たして 大きく なる</div>
              <div>💰 {{ pInfoA.boss }} さんの 会社で <b>100${U} もうかったら</b> → {{ pInfoA.boss }} {{ pInfoA.win[0] }}${U}・{{ pInfoA.helper }} {{ pInfoA.win[1] }}${U}</div>
              <div>💸 <b>50${U} 損したら</b> → {{ pInfoA.boss }} {{ pInfoA.lose[0] }}${U}・{{ pInfoA.helper }} {{ pInfoA.lose[1] }}${U} 負担</div>
              <small>得を したら いっしょに 得を して、損を したら いっしょに 損を する（取り分 {{ pInfoA.r }}%）。対象：起業・大型契約・売上・社員を やとう・講演・しごとの できごと・チャンスカード。{{ pInfoA.boss }} さんが 転職・引退したら 契約は おわり</small>
            </div>
            <div v-if="loanCalc && ng.ctx.pre" class="lf-negsum">友だちから 最大 {{ loanCalc.fsum }}${U} 借りられる（家を えらんだ あとで 使う 額を きめる）</div>
            <div v-else-if="loanCalc" class="lf-negsum" :class="{ bad: !loanCalc.ok }">友だちから {{ loanCalc.fsum }}${U}＋銀行 {{ loanCalc.bank }}${U}（銀行の 上限 {{ loanCalc.lim }}${U}）{{ loanCalc.ok ? '' : '→ 足りない…' }}</div>
            <div v-if="guarCalc && ng.ctx.pre" class="lf-negsum">銀行の 上限 {{ ng.ctx.lim }}${U}＋保証 {{ guarCalc.extra }}${U}＝{{ ng.ctx.lim + guarCalc.extra }}${U}まで 借りられる</div>
            <div v-else-if="guarCalc" class="lf-negsum" :class="{ bad: !guarCalc.ok }">銀行の 上限 {{ ng.ctx.lim }}${U}＋保証 {{ guarCalc.extra }}${U}（必要 {{ ng.ctx.need }}${U}）{{ guarCalc.ok ? '' : '→ 足りない…' }}</div>
            <div class="btns">
              <button class="btn pri" :disabled="(loanCalc && !loanCalc.ok) || (guarCalc && !guarCalc.ok) || (ng.what === 'partner' && !(rp(ng.to[0]) && rp(ng.to[0]).yes)) || (ng.what === 'share' && !Object.keys(negoSel).some(k => negoSel[k]))" @click="negoGo('decide')">{{ ng.what === 'partner' ? '契約する' : 'これで きめる' }}</button>
              <button v-if="ngc.haggle" class="btn" :disabled="ng.haggles >= 3" @click="negoGo('haggle')">💬 値切る（あと {{ 3 - ng.haggles }}回）</button>
              <button class="btn" @click="negoGo('cancel')">やめる</button>
            </div>
          </div>
          <!-- 友だちへの 相談：たのまれた 人（① する／しない → ② 金額や ％を きめる）-->
          <div v-else-if="!busy && !pop && ng && ng.what !== 'auction' && ng.to.includes(me) && !rp(me)" class="lf-sheet lf-nego">
            <template v-if="myReply.step === 1">
              <div class="lf-ask">📩 {{ ng.req }}<small v-if="ng.round > 1">💬 {{ ng.p }} さんが もう一度 考えて ほしいって</small></div>
              <div v-if="ng.what === 'partner' && pInfoB" class="lf-negx">
                <b>🤝 共同経営の しくみ</b>
                <div>📚 成功率：2人の 学問の 高い ほう（{{ pInfoB.boss }} {{ pInfoB.bossStudy }}・あなた {{ pInfoB.helpStudy }} → <b>{{ pInfoB.useStudy }}</b>）で 計算</div>
                <div>🛠️ もうけ：あなたの スキルの 半分（+{{ pInfoB.addSkill }}）を たして 大きく なる</div>
                <div>💰💸 {{ pInfoB.boss }} さんの 会社が もうかれば あなたも もうかり、損を すれば あなたも 損を する（わりあいは つぎの 画面で きめる）</div>
              </div>
              <div v-if="ng.what === 'trip'" class="lf-negq">{{ ng.ctx.l }}：行く 人で わりかん（2人なら {{ Math.ceil(ng.ctx.cost / 2) }}${U}）・たのしさ+{{ ng.ctx.f }}</div>
              <div v-if="ng.what === 'hobby'" class="lf-negq">あなたは {{ ng.ctx.cost }}${U}で <span v-html="IH(HOBBIES[ng.ctx.h].e)"></span> {{ HOBBIES[ng.ctx.h].n }}を はじめられる・たのしさ+2</div>
              <div v-if="ng.what === 'share'" class="lf-negq">あなたも {{ Math.ceil(ng.ctx.price / 2) }}${U}（足りない 分は ローン）で {{ HOUSES[ng.ctx.house].n }}に 住める。家の 値段は 半分ずつ</div>
              <div class="lf-negq">あなたの お金 {{ fmt(st.P[me].money) }}</div>
              <div class="btns">
                <button class="btn pri" @click="replyYes">{{ ngc.yes }}{{ needsSet ? ' ›' : '' }}</button>
                <button class="btn" @click="sendReply(false)">{{ ngc.no }}</button>
              </div>
            </template>
            <template v-else>
              <div class="lf-ask">{{ ngc.yes }}：{{ ng.what === 'loan' ? '金額と 金利を きめてね' : ng.what === 'partner' ? '取り分を きめてね' : ng.what === 'race' ? 'どの 馬に かける？' : '金額を きめてね' }}</div>
              <div v-if="ng.what === 'race'" class="chips lf-horses"><button v-for="(h, i) in HORSES" :key="i" class="chip" :class="{ on: myReply.h === i }" @click="myReply.h = i"><span v-html="IH(h.e)"></span> {{ h.n }}<small>×{{ h.o }}</small></button></div>
              <template v-if="ng.what === 'loan'">
                <div class="lf-negq">いくら 貸す？（あなたの お金 {{ fmt(st.P[me].money) }}）</div>
                <div class="chips"><button v-for="a in amtChoices" :key="a" class="chip" :class="{ on: myReply.amt === a }" @click="myReply.amt = a">{{ a }}${U}</button><span v-if="!amtChoices.length" class="muted small">貸せる お金が ない</span></div>
              </template>
              <template v-else-if="ngc.amts">
                <div class="lf-negq">{{ ngc.amtQ }}（あなたの お金 {{ fmt(st.P[me].money) }}）</div>
                <div class="chips"><button v-for="a in amtChoices" :key="a" class="chip" :class="{ on: myReply.amt === a }" @click="myReply.amt = a">{{ a }}${U}</button><span v-if="!amtChoices.length" class="muted small">お金が たりない</span></div>
              </template>
              <template v-if="ngc.rates">
                <div class="lf-negq">{{ ng.what === 'loan' ? '金利は？' : 'あなたの 取り分は？（もうけも 損も この ％で わける）' }}</div>
                <div class="chips"><button v-for="r in RATES" :key="r" class="chip" :class="{ on: myReply.rate === r }" @click="myReply.rate = r">{{ r }}%</button></div>
                <small v-if="ng.what === 'loan' && myReply.amt" class="muted">給料日 8回で 合計 {{ Math.round(myReply.amt * (1 + myReply.rate / 100)) }}${U} かえって くる</small>
              </template>
              <div v-if="ng.what === 'partner' && pInfoB" class="lf-negx">
                <div>💰 {{ pInfoB.boss }} さんの 会社で <b>100${U} もうかったら</b> → {{ pInfoB.boss }} {{ pInfoB.win[0] }}${U}・あなた {{ pInfoB.win[1] }}${U}</div>
                <div>💸 <b>50${U} 損したら</b> → {{ pInfoB.boss }} {{ pInfoB.lose[0] }}${U}・あなた {{ pInfoB.lose[1] }}${U} 負担</div>
                <small>対象：起業・大型契約・売上・社員を やとう・講演・しごとの できごと・チャンスカード。{{ pInfoB.boss }} さんが 転職・引退したら 契約は おわり</small>
              </div>
              <div class="btns">
                <button class="btn pri" :disabled="(ng.what === 'loan' || ngc.amts) && !myReply.amt" @click="sendReply(true)">この 内容で 返事する</button>
                <button class="btn" @click="myReply.step = 1">‹ もどる</button>
              </div>
            </template>
          </div>
          <div v-else-if="!busy && ng && ng.what !== 'auction'" class="lf-negwait">{{ ng.p === me ? '' : (rp(me) ? '✅ へんじ した。' : '') + ng.p + ' さんが 友だちに 相談中…' }}</div>
          <div v-if="!busy && !pop && !gate && st.pend && st.pend.kind !== 'nego' && !(pendMine && hideSheet)" class="lf-sheet">
            <template v-if="st.pend.kind === 'quiz' && st.pend.p !== me">
              <div class="lf-ask">⚡ 早押し！ {{ st.pend.p }} さんの クイズ<small>{{ watching ? '見て いるよ' : !fastOk(me, st.pend) ? 'この クイズは ' + st.pend.p + ' さんの 年れいむけ。早押しは 同じか 年下の 人だけ（いっしょに 考えてね）' : myQ ? '✅ こたえた！ 結果は ' + st.pend.p + ' さんが こたえたら わかるよ' : 'いちばんに せいかいすると ボーナス（こたえられるのは 1回だけ）' }}</small></div>
              <div class="lf-q2">Q. {{ st.pend.q }}</div>
              <div class="lf-cards"><button v-for="(o, i) in st.pend.opts" :key="i" class="lf-card" :class="{ mine: myQ && myQ.i === i }" :disabled="watching || !!myQ || !fastOk(me, st.pend)" @click="qAns(i)"><b>{{ o.l }}</b></button></div>
            </template>
            <template v-else>
              <div class="lf-ask">{{ st.pend.ask ? st.pend.ask : st.pend.kind === 'quiz' ? '📝 ' + st.pend.q : st.pend.kind === 'chance' ? '🃏 ' + st.pend.q : st.pend.failedL ? '💧 ' + st.pend.failedL.join('・') + ' は 不合格… ほかの 進路を えらぼう' : BOARD[st.pend.node].x }}<small v-if="st.pend.kind === 'fork' && st.pend.remain">えらんだら のこり {{ st.pend.remain }}マス すすむ</small><small v-if="!pendMine">{{ st.pend.p }} さんが えらんでいます</small><small v-if="st.pend.kind === 'quiz' && (st.pend.fast || []).length" class="lf-fast">⚡ {{ st.pend.fast.map(x => x.q).join('・') }} さんが もう こたえた！</small></div>
              <div class="lf-cards">
                <button v-for="(o, i) in st.pend.opts" :key="i" class="lf-card" :class="{ dis: o.dis, peek: lookOf === i }" :disabled="!pendMine || o.dis" @click="pick(i)">
                  <span v-if="lookOf === i" class="lf-peekmark">👀</span>
                  <span v-if="o.chip" class="lf-chip" :class="'cat-' + o.chip.c">{{ o.chip.e }} {{ o.chip.n }}</span>
                  <b v-html="IH(o.l)"></b>
                  <span v-if="o.big" class="lf-big">{{ o.big }}</span>
                  <span v-if="o.rate !== undefined && o.base < 100 && !o.dis" class="lf-rate"><i :style="{ width: o.rate + '%', background: o.rate >= 70 ? '#2aa267' : o.rate >= 40 ? '#e0a800' : '#e0533d' }"></i><em>合格率 {{ o.rate }}%</em></span>
                  <small v-if="o.sub">{{ o.sub }}</small>
                  <small v-if="o.more" class="lf-more">{{ o.more }}</small>
                </button>
              </div>
              <button v-if="pendMine" class="lf-peek" @click="hideSheet = true">地図を 見る</button>
            </template>
          </div>

          <!-- まんなかの ルーレット -->
          <div v-if="wheel.show || ready" class="lf-wover" :class="{ out: wheel.out, ready }">
            <div class="lf-wbox">
              <div class="lf-wwho"><span class="lf-av" v-html="chrSvg(st.P[ready ? me : wheel.who] ? st.P[ready ? me : wheel.who].chr : 0)"></span>{{ ready || wheel.who === me ? 'あなたの ルーレット！' : wheel.who + ' さんの ルーレット' }}</div>
              <div class="lf-wheel" :class="{ tap: ready }">
                <div class="lf-ptr">▼</div>
                <svg viewBox="-100 -100 200 200" :style="{ transform: 'rotate(' + wheel.deg + 'deg)', transition: wheel.trans ? 'transform ' + (1.9 * SPD()) + 's cubic-bezier(.12,.8,.18,1)' : 'none' }" class="lf-wsvg" @click="(ready || armed) && spin()">
                  <circle r="99" fill="#fff"/>
                  <g v-for="k in 6" :key="k"><path :d="'M0 0 L' + (95 * Math.sin((k - 1) * Math.PI / 3)) + ' ' + (-95 * Math.cos((k - 1) * Math.PI / 3)) + ' A95 95 0 0 1 ' + (95 * Math.sin(k * Math.PI / 3)) + ' ' + (-95 * Math.cos(k * Math.PI / 3)) + ' Z'" :fill="['#ff8a65','#ffd54f','#81c784','#64b5f6','#ba68c8','#f06292'][k - 1]" stroke="#fff" stroke-width="2"/>
                    <text :x="64 * Math.sin((k - 0.5) * Math.PI / 3)" :y="-64 * Math.cos((k - 0.5) * Math.PI / 3) + 10" text-anchor="middle">{{ k }}</text></g>
                  <circle r="16" fill="#fff" stroke="#e8ddd2" stroke-width="3"/></svg>
                <div v-if="wheel.val" class="lf-wval">{{ wheel.val }}</div>
              </div>
              <div class="lf-wmsg" :class="{ tapme: ready || armed }" @click="(ready || armed) && spin()">{{ ready ? '👆 タップして 回そう！' : armed ? '✋ もう一度 タップで ストップ！' : wheel.val ? wheel.val + ' マス すすむ！' : 'とまれ〜…' }}</div>
              <button v-if="ready" class="lf-wpeek" @click="hideWheel = true">地図を 見る</button>
            </div>
          </div>

          <!-- はじまりの アニメーション -->
          <div v-if="intro" class="lf-intro" :class="{ out: introOut }" @click="skipIntro">
            <div class="lfi-sun"></div><div class="lfi-cloud c1"></div><div class="lfi-cloud c2"></div><div class="lfi-cloud c3"></div>
            <div class="lfi-title"><span v-for="(ch, k) in TITLE" :key="k" :style="{ animationDelay: (0.2 + k * 0.09) + 's' }">{{ ch }}</span></div>
            <div class="lfi-sub">第{{ PH }}期 {{ PHN.n }}<small>（{{ PHN.age }}）</small></div>
            <div class="lfi-stage">
              <div class="lfi-road"></div>
              <div class="lfi-cast">
                <div v-for="(p, k) in st.players" :key="p" class="lfi-m" :style="{ animationDelay: (1.1 + k * 0.22) + 's' }">
                  <div class="chr lfi-walk" v-html="chrSvg(st.P[p].chr)"></div>
                  <b :style="{ background: colorOf(p) }">{{ p === me ? 'あなた' : p.replace('🤖', '') }}</b>
                </div>
              </div>
            </div>
            <div v-if="PH > 1 && st.P[me] && st.P[me].from === 'type' && ARCHETYPES[st.P[me].typ]" class="lfi-me">
              <b>{{ ARCHETYPES[st.P[me].typ].e }} あなたは「{{ ARCHETYPES[st.P[me].typ].n }}」</b><span>{{ st.P[me].intro }}</span></div>
            <div v-else-if="PH > 1 && st.P[me] && st.P[me].from === 'save'" class="lfi-me"><b>💾 セーブで つづきから</b><span>{{ jobText(st.P[me]) }}・{{ EDU[st.P[me].edu] }}</span></div>
            <div class="lfi-go">スタート！</div>
            <div class="lfi-conf"><i v-for="k in 18" :key="k" :style="{ left: (k * 5.5) + '%', animationDelay: (3 + (k % 6) * 0.12) + 's', background: ['#ff7a59', '#ffd23f', '#4fc3f7', '#7bd88f', '#c792ea'][k % 5] }"></i></div>
            <small class="lfi-skip">タップで とばす</small>
          </div>
          <!-- もどって きた とき：いない あいだの できごと -->
          <div v-if="digest" class="lf-tipbox" @click.self="digest = null">
            <div class="lf-tipcard lf-digest"><b>👋 おかえり！ いない あいだに…</b>
              <div v-for="(r, k) in digest.rows" :key="k" class="lf-dg"><b>{{ r.by }}</b><em v-if="r.sub">🤖代打</em>{{ r.msg }}</div>
              <small v-if="digest.more" class="muted">ほか {{ digest.more }}こ</small>
              <div class="btns"><button class="btn pri" @click="digest = null">OK</button></div></div>
          </div>
          <!-- 結果発表（最下位から 1人ずつ。みんなの 画面で 同時）-->
          <div v-if="cere" class="lf-cere" @click="cereSkip">
            <div class="lf-cere-h">🏆 けっか はっぴょう！</div>
            <div class="lf-cere-l">
              <div v-for="(p, i) in st.over.ranks" :key="p" class="lf-cere-r" :class="{ on: st.over.ranks.length - i <= cere.shown, first: i === 0 }" :style="{ order: i }">
                <b>{{ i + 1 }}位</b><span class="lf-av sm" v-html="chrSvg(st.P[p].chr)"></span><span class="nm">{{ p === me ? 'あなた' : p }}</span><small>+{{ st.over.grow[p] }}</small></div>
            </div>
            <div v-if="cere.shown >= cere.n" class="lfi-conf"><i v-for="k in 24" :key="k" :style="{ left: (k * 4.2) + '%', animationDelay: ((k % 8) * 0.1) + 's', background: ['#ff7a59', '#ffd23f', '#4fc3f7', '#7bd88f', '#c792ea'][k % 5] }"></i></div>
            <small class="lfi-skip">{{ cere.shown < cere.n ? 'タップで ぜんぶ 見る' : 'タップで とじる' }}</small>
          </div>
          <!-- できごとの 記録 -->
          <div v-if="logOpen" class="lf-tipbox" @click.self="logOpen = false">
            <div class="lf-tipcard lf-log"><b>📜 できごとの 記録</b><small>新しい じゅん（さいごの 60こ）</small>
              <div class="lf-logl"><div v-if="!logRows.length" class="muted">まだ なにも ないよ</div>
                <div v-for="r in logRows" :key="r.k" class="lr"><div class="lw"><span v-if="r.chr" class="lf-av sm" v-html="chrSvg(r.chr)"></span><b>{{ r.by }}</b><em v-if="r.sub">🤖代打</em></div>
                  <div class="lm"><div v-for="(l, j) in r.lines" :key="j">{{ l }}</div>
                    <div v-if="r.dl.length" class="ld"><span v-for="x in r.dl" :key="x.p" :class="x.v > 0 ? 'up' : 'down'">{{ x.p }} {{ x.v > 0 ? '+' : '' }}{{ fmt(x.v) }}</span></div></div></div></div>
              <div class="btns"><button class="btn pri" @click="logOpen = false">とじる</button></div></div>
          </div>
          <!-- まめちしき -->
          <div v-if="tipOpen && TIPS[tipOpen]" class="lf-tipbox" @click.self="tipOpen = ''">
            <div class="lf-tipcard"><b>📖 {{ TIPS[tipOpen].t }}</b><p>{{ kidText ? TIPS[tipOpen].k : TIPS[tipOpen].a }}</p>
              <div class="btns"><button class="lf-peek" @click="kidText = !kidText">{{ kidText ? 'くわしく（大人むけ）' : 'やさしく' }}</button><button class="btn pri" @click="tipOpen = ''">とじる</button></div></div>
          </div>
          <div v-if="tipList" class="lf-tipbox" @click.self="tipList = false">
            <div class="lf-tipcard"><b>📖 まめちしき</b><small>ゲームに 出てきた ことばの しくみ。★は この ゲームで 出てきた もの</small>
              <div class="lf-tiplist"><button v-for="(t, k) in TIPS" :key="k" class="lf-peek" @click="tipOpen = k; tipList = false">{{ seenTips[k] ? '★ ' : '' }}{{ t.t }}</button></div>
              <div class="btns"><button class="btn" @click="tipList = false">とじる</button></div></div>
          </div>
          <!-- さいごの 結果 -->
          <div v-if="st.over && !pop && !cere" class="lf-sheet lf-final">
            <div class="lf-ask">{{ st.over.stopped ? '⏹ 途中で おわり（いまの 状態で 順位）' : '🏁 第' + PH + '期 ' + PHN.n + ' おしまい！' }}</div>
            <small class="muted">この 期の 順位は、この 期で ふやした ポイント（資産＋（幸福度＋名声）×10${U}）で きまるよ。資産＝お金＋家の 値段−ローン</small>
            <div v-for="(p, i) in st.over.ranks" :key="p" class="lf-fr"><b>{{ i + 1 }}位</b><span class="lf-av sm" v-html="chrSvg(st.P[p].chr)"></span>{{ p === me ? 'あなた' : p }}
              <small><span v-if="GOALS[st.P[p].goal]" v-html="IH(GOALS[st.P[p].goal].e)"></span>{{ GOALS[st.P[p].goal] ? ' ' + GOALS[st.P[p].goal].n + '・' : '' }}この 期 <b>{{ st.over.grow[p] >= 0 ? '+' : '' }}{{ st.over.grow[p] }}</b>・通算 {{ st.score[p].total }}ポイント（資産 {{ fmt(st.score[p].money) }}・幸福度 {{ st.score[p].happy }}・名声 {{ st.score[p].fame }}）</small></div>
            <div v-if="review" class="lf-review"><b>📈 あなたの ふり返り（この 期の のび）</b>
              <div v-for="x in review.parts" :key="x.n" class="rv"><span>{{ x.n }}</span><i><u :class="x.v >= 0 ? 'up' : 'down'" :style="{ width: x.w + '%' }"></u></i><em :class="x.v >= 0 ? 'up' : 'down'">{{ x.v >= 0 ? '+' : '' }}{{ x.v }}</em></div>
              <div v-if="review.hi" class="rvx up">👍 いちばん もうかった：{{ review.hi.t }}（+{{ fmt(review.hi.v) }}）</div>
              <div v-if="review.lo" class="rvx down">👎 いちばん 損した：{{ review.lo.t }}（{{ fmt(review.lo.v) }}）</div>
              <div class="rvh">💡 {{ review.hint }}</div></div>
            <div v-if="PH > 1" class="lf-sum"><b>通算の 順位</b> <span v-for="(p, i) in st.over.totalRanks" :key="'t' + p">{{ i + 1 }}位 {{ p === me ? 'あなた' : p }}（{{ st.score[p].total }}）</span></div>
            <div v-if="PH === 4 && st.P[me] && st.P[me].hist && st.P[me].hist.length" class="lf-sum"><b>あなたの 人生</b> <span v-for="h in st.P[me].hist" :key="'h' + h.ph">第{{ h.ph }}期 {{ h.place }}位（{{ h.grow >= 0 ? '+' : '' }}{{ h.grow }}）</span><span>第4期 {{ st.over.ranks.indexOf(me) + 1 }}位（{{ st.over.grow[me] >= 0 ? '+' : '' }}{{ st.over.grow[me] }}）</span></div>
            <div v-if="saved && PH < 4" class="lf-savenote">💾 あなたの ステータスを セーブしました。この ボタンで そのまま つづけられます（第{{ PH + 1 }}期の 部屋を あとで つくっても OK）</div>
            <button v-if="PH < 4 && PHASES[PH + 1] && !watching" class="btn pri lf-nextph" :disabled="room.status !== 'end'" @click="nextPhase">{{ room.status === 'end' ? '▶ 同じ メンバーで 第' + (PH + 1) + '期 ' + PHASES[PH + 1].n + 'へ' : '結果を まとめています…' }}</button>
            <div class="btns lf-endbtns"><template v-if="!watching"><button class="btn" @click="act('rematch', { order: room.players.map(x => x.name) }, 'もう一回 第' + PH + '期を あそぶ？')">🔁 もう一回</button><button class="btn" @click="act('leave', {})">🚪 部屋を出て ロビーへ</button></template><button v-else class="btn" @click="act('unwatch', {})">👀 観戦を やめる</button></div>
          </div>
        </div>

        <!-- 下の 操作バー -->
        <!-- 「ここで おわる」の 相談 -->
        <div v-if="endMine && !st.over" class="lf-endask">
          <b>⏹ {{ endAsk.by }} さんが「ここで おわりに したい」って</b>
          <small>みんなが「おわる」を えらぶと、いまの 状態で 順位を 出すよ</small>
          <div class="row"><button class="btn" @click="endVote(false)">まだ つづける</button><button class="btn pri" @click="endVote(true)">おわる</button></div>
        </div>
        <div v-else-if="endAsk && endAsk.by === me && !st.over" class="lf-endwait">⏹ みんなの へんじを まって いるよ（{{ endAsk.ok.length }} / {{ endAsk.need.length }}人）<button class="btn sm" @click="endVote(false)">とりけす</button></div>
        <div v-if="idleWho && !endMine" class="lf-idle">⏳ {{ idleWho }} さんの 番が しばらく 止まって いるよ <button class="btn sm" @click="robotOnce">🤖 ロボに 1回 まかせる</button></div>
        <div class="lf-bar">
          <span class="lf-stagechip">{{ '①②③④'[PH - 1] }} {{ stageName }}</span><span class="lf-econ" :class="st.econ.k"><span v-html="IH(st.econ.e)"></span><span class="lf-econ-n"> {{ st.econ.n }}</span></span>
          <b class="lf-turn">{{ turnText }}</b>
          <button class="lf-iconbtn" title="できごとの 記録" @click="logOpen = true" v-html="IH('📜')"></button>
          <button class="lf-iconbtn" title="まめちしき" @click="tipList = true" v-html="IH('📖')"></button>
          <button class="lf-iconbtn" :class="{ off: !bgmOn }" :title="bgmOn ? 'BGMを けす' : 'BGMを ながす'" @click="toggleBgm" v-html="IH('🎵')"></button>
          <button class="lf-iconbtn" :title="sfxOn ? '効果音を けす' : '効果音を ならす'" @click="toggleSfx" v-html="IH(sfxOn ? '🔊' : '🔇')"></button>
          <button class="lf-iconbtn lf-speed" :class="{ on: speed === 'fast' }" :title="speed === 'fast' ? '演出：はやい（押すと ふつう）' : '演出：ふつう（押すと はやい）'" @click="toggleSpeed">{{ speed === 'fast' ? '⏩' : '▶' }}</button>
          <button v-if="canCheer" class="lf-iconbtn lf-cheer" title="応援する" @click="cheer" v-html="IH('📣')"></button>
          <button v-if="!st.over && !watching" class="lf-iconbtn" title="ここで おわる" @click="finishNow" v-html="IH('⏹')"></button>
          <span v-if="!busy && !st.over && myTurn && !st.pend && holdSpin" class="lf-hold">👀 {{ behind.join('・') }} さんの 画面を まって います…</span>
          <button v-else-if="!busy && !st.over && myTurn && !st.pend" class="lf-iconbtn lf-spinbtn" :class="{ go: hideWheel }" title="ルーレットを まわす" aria-label="ルーレットを まわす" @click="hideWheel = !hideWheel" v-html="WHEEL_ICON"></button>
          <button v-else-if="pendMine && hideSheet" class="btn pri" @click="hideSheet = false">えらぶ</button>
        </div>
      </div>`,
    },
  };
  return { life, test: { lifeState, BOARDS, saveOf, PHASES, SETUP_Q, SETUP_FOR, layoutFor } };
  }
  // パックを 登録すると ONLINE_GAMES に ゲームが ふえる
  window.LIFE_ENGINE = {
    register(pack) {
      const g = make(pack);
      window.ONLINE_GAMES[pack.key] = g.life;
      if (pack.key === "life") window.LIFE_RULES = g.test;       // テスト用
    },
  };
  window.LIFE_CHAR_PICKER = { list: CH.list, svg: CH.svg };   // 待っている 部屋で えらぶ キャラクター（app.js が 使う）
  for (const p of Object.values(window.LIFE_PACKS || {})) window.LIFE_ENGINE.register(p);
})();
