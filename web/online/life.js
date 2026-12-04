/* みらいすごろく（人生すごろく。この アプリの オリジナル）。cards.js・life_chars.js・life_quiz.js の あとに 読みこむ
   手：{k:"spin"}（ルーレット。出る 数は 部屋の seed と 何手目かで 決まる＝だれも えらべない）
       {k:"pick", i}（しごと・分かれ道・結婚・家・趣味・かけ・クイズの こたえ など）
   お金の 単位は 万円。マイナスは 借金（さいごに 1.2倍で 引く） */
(function () {
  "use strict";
  const { ref, reactive, computed, watch, nextTick } = Vue;
  const { useCpu, roundSave, rng } = window.CARD_KIT;
  const CH = window.LIFE_CHARS, QUIZ = window.LIFE_QUIZ, TIER = window.LIFE_QUIZ_TIER;

  // ---------------------------------------------------------------- データ
  const JOBS_BASIC = [
    { n: "パン屋さん", s: 22, e: "🥐" }, { n: "大工さん", s: 26, e: "🔨" }, { n: "美容師", s: 24, e: "✂️" }, { n: "バスの 運転手", s: 25, e: "🚌" },
    { n: "農家", s: 21, e: "🌾" }, { n: "動画クリエイター", s: 18, e: "🎥" }, { n: "料理人", s: 25, e: "🍳" }, { n: "消防士", s: 27, e: "🚒" },
  ];
  const JOBS_COLLEGE = [
    { n: "先生", s: 32, e: "🏫" }, { n: "エンジニア", s: 40, e: "💻" }, { n: "お医者さん", s: 52, e: "🩺" }, { n: "研究者", s: 36, e: "🔬" },
    { n: "パイロット", s: 48, e: "✈️" }, { n: "弁護士", s: 46, e: "⚖️" }, { n: "デザイナー", s: 33, e: "🎨" }, { n: "獣医さん", s: 38, e: "🐾" },
  ];
  const HOBBIES = [
    { n: "ピアノ", e: "🎹" }, { n: "サッカー", e: "⚽" }, { n: "絵", e: "🖌️" }, { n: "釣り", e: "🎣" }, { n: "ゲーム", e: "🎮" },
    { n: "ギター", e: "🎸" }, { n: "料理", e: "🍰" }, { n: "写真", e: "📷" }, { n: "キャンプ", e: "🏕️" }, { n: "ダンス", e: "💃" },
  ];
  const HOUSES = [
    { n: "アパート", p: 40, v: 30, e: "🏢" }, { n: "一戸建て", p: 120, v: 150, e: "🏠" }, { n: "庭つきの 家", p: 220, v: 280, e: "🏡" }, { n: "お城みたいな 家", p: 400, v: 520, e: "🏰" },
  ];
  const HORSES = [{ n: "サクラ号", o: 2, e: "🐴" }, { n: "イナズマ号", o: 3, e: "⚡" }, { n: "ホシノ号", o: 5, e: "⭐" }, { n: "ダークホース号", o: 10, e: "🌑" }];
  const GOAL_BONUS = [100, 60, 40, 20, 10, 5];

  // マスの 種類：t・ラベル l（短く）・説明 x・あたい v・止まる stop
  const S = (t, l, x, v, stop) => ({ t, l, x: x || l, v, stop: !!stop });
  const STAGES = [];
  function build() {
    const nodes = [];
    const seq = (list, lane, c0, c1) => {             // c0〜c1 の あいだに 等間かくで ならべる
      const ids = [];
      list.forEach((sq, k) => {
        const id = nodes.length;
        nodes.push({ ...sq, id, lane, col: list.length === 1 ? c0 : c0 + (c1 - c0) * k / (list.length - 1), next: [] });
        if (k) nodes[id - 1].next.push(id);
        ids.push(id);
      });
      return ids;
    };
    const link = (a, b) => nodes[a].next.push(b);
    // ---- こども時代 ----
    const kid = seq([
      S("start", "スタート", "0さい。人生の はじまり！"),
      S("money", "おこづかい", "はじめての おこづかい +1万円", 1),
      S("quiz", "クイズ", "勉強マス：正解で +2万円", 2),
      S("hobby", "習いごと", "習いごとを はじめる？（2万円）", 2),
      S("money", "お年玉", "お年玉 +3万円", 3),
      S("money", "おもちゃが…", "おもちゃを こわした −1万円", -1),
      S("quiz", "クイズ", "勉強マス：正解で +2万円", 2),
      S("fun", "遊園地", "遊園地へ！ たのしさ+2（−2万円）", [2, 2]),
      S("money", "お手伝い", "お手伝い名人 +2万円", 2),
      S("allget", "誕生日会", "お誕生日会：みんなから 1万円ずつ", 1),
      S("quiz", "クイズ", "勉強マス：正解で +3万円", 3),
      S("lottery", "くじ引き", "おまつりの くじ引き（かける？）"),
      S("money", "作文で 入賞", "作文コンクール入賞 +5万円", 5),
      S("quiz", "クイズ", "勉強マス：正解で +3万円", 3),
      S("fork", "進路", "進路を えらぶ：大学へ 行く（入学金 −30万円・いい 仕事に つける）／すぐに はたらく", ["🎓 大学へ 行く", "💼 すぐに はたらく"], true),
    ], 0, 0, 14);
    STAGES.push([0, "こども時代"]);
    const uni = seq([
      S("money", "入学金", "大学の 入学金 −30万円", -30), S("quiz", "クイズ", "勉強マス：正解で +5万円", 5),
      S("fun", "サークル", "サークル活動 たのしさ+3（−5万円）", [5, 3]), S("hobby", "新しい 趣味", "新しい 趣味を はじめる？（5万円）", 5),
      S("money", "アルバイト", "アルバイト代 +10万円", 10), S("quiz", "クイズ", "勉強マス：正解で +5万円", 5),
      S("money", "教科書代", "教科書代 −5万円", -5), S("money", "奨学金", "奨学金 +15万円", 15), S("casino", "カジノ", "カジノで かけてみる？"),
      S("quiz", "卒業試験", "卒業試験：正解で +10万円", 10),
    ], -1, 15, 24);
    const work = seq([
      S("money", "初任給", "はじめての 給料 +15万円", 15), S("quiz", "クイズ", "勉強マス：正解で +5万円", 5),
      S("money", "大活躍", "現場で 大活躍 +10万円", 10), S("hobby", "新しい 趣味", "新しい 趣味を はじめる？（5万円）", 5),
    ], 1, 16, 23);
    link(kid[kid.length - 1], uni[0]); link(kid[kid.length - 1], work[0]);
    // ---- 社会人 ----
    const ADULT_N = 31;
    const adult = seq([
      S("job", "しごと", "しごとを えらぶ（大学を 出た 人は えらべる しごとが ふえる）", null, true),
      S("pay", "給料日", "給料日：給料を もらう（通りすぎても もらえる）"),
      S("fun", "ひとり旅", "ひとり旅 たのしさ+3（−15万円）", [15, 3]),
      S("money", "ボーナス", "ボーナス +20万円", 20),
      S("casino", "カジノ", "カジノで かけてみる？"),
      S("quiz", "クイズ", "勉強マス：正解で +10万円", 10),
      S("marry", "結婚？", "すてきな 出会い。結婚する？", null, true),
      S("money", "引っこし", "引っこし −10万円", -10),
      S("pay", "給料日", "給料日"),
      S("hobby", "趣味", "趣味を ふやす？（10万円）", 10),
      S("baby", "家族が ふえる", "家族が ふえた！（結婚して いれば 子ども、まだなら ペット）"),
      S("money", "車の こしょう", "車が こしょう −20万円", -20),
      S("horse", "競馬場", "競馬場：どの 馬に かける？"),
      S("quiz", "クイズ", "勉強マス：正解で +10万円", 10),
      S("house", "家を 買う", "家を 買う？", null, true),
      S("pay", "給料日", "給料日"),
      S("promote", "昇進", "昇進！ 給料 +10万円", 10),
      S("money", "宝くじ", "宝くじ 3等 +50万円", 50),
      S("fun", "家族旅行", "旅行 たのしさ+4（−30万円）", [30, 4]),
      S("baby", "家族が ふえる", "家族が ふえた！"),
      S("allpay", "おごる", "みんなに ごはんを おごる：みんなに 3万円ずつ", 3),
      S("quiz", "クイズ", "勉強マス：正解で +10万円", 10),
      S("pay", "給料日", "給料日"),
      S("fun", "コンサート", "大好きな コンサート たのしさ+2（−3万円）", [3, 2]),
      S("money", "スマホを 落とした", "スマホを 落とした −8万円", -8),
      S("casino", "カジノ", "カジノで かけてみる？"),
      S("hobby", "趣味", "趣味を ふやす？（10万円）", 10),
      S("money", "副業", "週末の 副業 +12万円", 12),
      S("quiz", "クイズ", "勉強マス：正解で +10万円", 10),
      S("allget", "結婚式の 二次会", "二次会の 幹事：みんなから 2万円ずつ", 2),
      S("fork", "分かれ道", "安全な 道（こつこつ）／冒険の 道（大もうけ か 大そん）", ["🛤️ 安全な 道", "🌋 冒険の 道"], true),
    ], 0, 25, 25 + ADULT_N - 1);
    STAGES.push([adult[0], "社会人"]);
    link(uni[uni.length - 1], adult[0]); link(work[work.length - 1], adult[0]);
    const safe = seq([
      S("pay", "給料日", "給料日"), S("money", "積み立て", "こつこつ 積み立て +20万円", 20), S("quiz", "クイズ", "勉強マス：正解で +10万円", 10),
      S("money", "歯医者", "歯医者さん −10万円", -10), S("hbonus", "趣味の 大会", "趣味の 大会！ 趣味 1つに つき +10万円", 10),
      S("money", "表彰", "会社で 表彰 +15万円", 15), S("quiz", "クイズ", "勉強マス：正解で +10万円", 10), S("pay", "給料日", "給料日"),
    ], -1, 25 + ADULT_N, 25 + ADULT_N + 9);
    const adv = seq([
      S("invest", "投資", "投資を する？"), S("casino", "カジノ", "大きな カジノ！"), S("adv", "起業", "会社を おこす！ どうなる？"),
      S("horse", "競馬場", "競馬場：どの 馬に かける？"), S("money", "台風", "台風の ひがい −40万円", -40), S("invest", "投資", "投資を する？"),
      S("money", "発明", "発明が 大ヒット +80万円", 80),
    ], 1, 25 + ADULT_N, 25 + ADULT_N + 9);
    link(adult[adult.length - 1], safe[0]); link(adult[adult.length - 1], adv[0]);
    // ---- 円熟期 ----
    const LATE_N = 33;
    const late = seq([
      S("pay", "給料日", "給料日"),
      S("allget", "表彰式", "表彰式：みんなから 5万円ずつ", 5),
      S("quiz", "クイズ", "勉強マス：正解で +15万円", 15),
      S("baby", "家族が ふえる", "家族が ふえた！"),
      S("hbonus", "趣味の 大会", "趣味の 大会！ 趣味 1つに つき +15万円", 15),
      S("money", "けが", "けがで 入院 −30万円", -30),
      S("casino", "カジノ", "カジノで かけてみる？"),
      S("pay", "給料日", "給料日"),
      S("promote", "昇進", "昇進！ 給料 +15万円", 15),
      S("fun", "世界一周", "世界一周 たのしさ+8（−80万円）", [80, 8]),
      S("kids", "学費", "子どもの 学費：子ども 1人に つき −20万円", 20),
      S("quiz", "クイズ", "勉強マス：正解で +15万円", 15),
      S("invest", "投資", "投資を する？"),
      S("pay", "給料日", "給料日"),
      S("allpay", "パーティー", "パーティーを ひらく：みんなに 5万円ずつ", 5),
      S("horse", "競馬場", "競馬場：どの 馬に かける？"),
      S("quiz", "クイズ", "勉強マス：正解で +15万円", 15),
      S("hbonus", "趣味の 発表会", "趣味の 発表会！ 趣味 1つに つき +10万円", 10),
      S("money", "家の 修理", "家の 修理 −20万円", -20),
      S("pay", "給料日", "給料日"),
      S("fun", "キャンプ", "家族で キャンプ たのしさ+2（−5万円）", [5, 2]),
      S("money", "ポイント", "ためた ポイントで +6万円", 6),
      S("hobby", "趣味", "新しい 趣味を はじめる？（15万円）", 15),
      S("lottery", "福引き", "商店街の 福引き（かける？）"),
      S("money", "ぎっくり腰", "ぎっくり腰 −10万円", -10),
      S("quiz", "クイズ", "勉強マス：正解で +15万円", 15),
      S("baby", "家族が ふえる", "家族が ふえた！"),
      S("fun", "温泉", "温泉旅行 たのしさ+3（−10万円）", [10, 3]),
      S("retire", "退職金", "退職金：給料の 3回分 もらう"),
      S("money", "年金", "年金 +40万円", 40),
      S("allget", "孫の 誕生日", "孫の お祝い：みんなから 3万円ずつ", 3),
      S("quiz", "クイズ", "勉強マス：正解で +20万円", 20),
      S("goal", "ゴール", "ゴール！ のんびり 老後", null, true),
    ], 0, 25 + ADULT_N + 10, 25 + ADULT_N + 10 + LATE_N - 1);
    STAGES.push([late[0], "円熟期"]);
    link(safe[safe.length - 1], late[0]); link(adv[adv.length - 1], late[0]);
    return nodes;
  }
  const BOARD = build();
  const GOAL = BOARD.findIndex(n => n.t === "goal");
  const ICON = { start: "🚩", money: "💰", quiz: "📝", hobby: "🎨", fun: "🎡", allget: "🎁", allpay: "🍽️", lottery: "🎟️", fork: "🔀", job: "💼", pay: "💴", marry: "💍",
                 baby: "👶", horse: "🏇", house: "🏠", promote: "📈", casino: "🎰", invest: "📊", adv: "🚀", hbonus: "🏆", kids: "🎒", retire: "🎉", goal: "🏁" };

  // 決まった 乱数：手の 番号 mi と salt から 0〜1
  const rnd = (seed, mi, salt = 0) => rng((seed + mi * 7919 + salt * 104729) >>> 0)();
  const yen = v => (v < 0 ? "−" : "") + Math.abs(Math.round(v)) + "万円";

  // ---------------------------------------------------------------- ルール（手を はじめから 並べなおす）
  function lifeState(room) {
    const players = room.players.map(p => p.name), n = players.length, seed = room.seed || 1;
    const info = Object.fromEntries(room.players.map(p => [p.name, p]));
    const used = new Set(Object.values(room.chars || {}).map(Number));
    const free = Array.from({ length: 10 }, (_, i) => i).filter(i => !used.has(i));
    const P = {};
    players.forEach((p, k) => {
      const c = (room.chars || {})[p];
      P[p] = { name: p, chr: c !== undefined ? +c : free.length ? free.shift() : k, pos: 0, money: 10, sal: 0, job: null, college: false, married: false,
               kids: 0, pets: 0, house: -1, hobbies: [], fun: 0, branch: {}, done: false, place: 0, age: info[p].age, cpu: !!info[p].cpu, bonus: 0 };
    });
    const order = [];
    let turn = players[0], pend = null, ev = [], evN = 0;
    const others = p => players.filter(q => q !== p);
    const nextTurn = () => {
      if (order.length === n) { turn = null; return; }
      const i = players.indexOf(turn);
      for (let k = 1; k <= n; k++) { const q = players[(i + k) % n]; if (!P[q].done) { turn = q; return; } }
    };
    const usedQ = new Set();                          // この ゲームで もう 出た 問題（くりかえさない）
    const quizFor = (p, mi) => {
      const age = P[p].cpu ? 10 : P[p].age;
      const qz = window.LIFE_QUIZ_MAKE(age, rng((seed + mi * 7919 + 555) >>> 0), usedQ);
      usedQ.add(qz.key);
      return qz;
    };
    // 止まった マスの 効き目。えらぶ ものが あれば pend を 作って true
    function land(p, node, mi, out) {
      const me = P[p], v = node.v;
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      switch (node.t) {
        case "money": add(p, v); out.msg = node.x; break;
        case "fun": add(p, -v[0]); me.fun += v[1]; out.msg = node.x; break;
        case "allget": for (const q of others(p)) { add(q, -v); add(p, v); } out.msg = node.x; break;
        case "allpay": for (const q of others(p)) { add(q, v); add(p, -v); } out.msg = node.x; break;
        case "promote": if (me.job) { me.sal += v; out.msg = node.x + `（いまの 給料 ${me.sal}万円）`; } else { add(p, v); out.msg = `昇進… まだ しごとが ないので おこづかい +${v}万円`; } break;
        case "hbonus": { const k = me.hobbies.length; add(p, k * v); out.msg = k ? `${node.l}！ 趣味 ${k}つで +${k * v}万円` : `${node.l}… 趣味が ないので なにも なし`; break; }
        case "kids": { const k = me.kids; if (k) add(p, -k * v); out.msg = k ? `子どもの 学費 ${k}人分 −${k * v}万円` : "学費… 子どもが いないので なし"; break; }
        case "retire": add(p, me.sal * 3); out.msg = `退職金 +${me.sal * 3}万円`; break;
        case "baby":
          if (me.married) { me.kids++; for (const q of others(p)) { add(q, -3); add(p, 3); } out.msg = `赤ちゃんが 生まれた！ みんなから お祝い 3万円ずつ（子ども ${me.kids}人）`; }
          else { me.pets++; me.fun += 2; out.msg = "ペットを 家族に むかえた！ たのしさ+2"; }
          break;
        case "pay": out.msg = me.sal ? "給料日！" : "給料日… まだ しごとが ないので なし"; break;
        case "adv": { const r = Math.floor(rnd(seed, mi, 3) * 10) + 1, d = r <= 4 ? -50 : r <= 8 ? 50 : 200; add(p, d); out.msg = `起業！ ルーレット ${r} → ${d > 0 ? "大成功" : "失敗"} ${d > 0 ? "+" : ""}${yen(d)}`; out.roll2 = r; break; }
        case "start": case "goal": break;
        default: {
          // えらぶ マス
          let opts = [], kind = node.t;
          if (kind === "job") {
            const pool = me.college ? [...JOBS_COLLEGE, ...JOBS_BASIC] : JOBS_BASIC;
            const ix = pool.map((_, i) => i).sort((a, b) => rnd(seed, mi, 20 + a) - rnd(seed, mi, 20 + b)).slice(0, 3);
            const jobs = ix.map(i => pool[i]); if (me.college) jobs.sort((a, b) => b.s - a.s);
            opts = jobs.map(j => ({ l: `${j.e} ${j.n}`, sub: `給料 ${j.s}万円`, job: j }));
          } else if (kind === "fork") opts = v.map(l => ({ l }));
          else if (kind === "marry") opts = [{ l: "💍 結婚する", sub: "式 −20万円・みんなから 5万円ずつ・たのしさ+5" }, { l: "🙂 まだ しない" }];
          else if (kind === "house") opts = [...HOUSES.map((h, i) => ({ l: `${h.e} ${h.n}`, sub: `${h.p}万円（さいごに ${h.v}万円で 売れる）`, i })), { l: "買わない" }];
          else if (kind === "hobby") {
            const left = HOBBIES.map((_, i) => i).filter(i => !me.hobbies.includes(i)).sort((a, b) => rnd(seed, mi, 40 + a) - rnd(seed, mi, 40 + b)).slice(0, 3);
            opts = [...left.map(i => ({ l: `${HOBBIES[i].e} ${HOBBIES[i].n}`, sub: `${v}万円・たのしさ+2`, h: i })), { l: "やめておく" }];
          } else if (kind === "casino") opts = [0, 10, 30, 50, 100].map(b => ({ l: b ? `${b}万円 かける` : "かけない", b }));
          else if (kind === "lottery") opts = [0, 1, 3, 5].map(b => ({ l: b ? `${b}万円 かける` : "やらない", b }));
          else if (kind === "horse") opts = [...HORSES.map((h, i) => ({ l: `${h.e} ${h.n}`, sub: `10万円 かけて 当たれば ${h.o}倍`, i })), { l: "かけない" }];
          else if (kind === "invest") opts = [0, 30, 100].map(b => ({ l: b ? `${b}万円 投資` : "しない", b, sub: b ? "1〜3：0倍 / 4〜7：1.5倍 / 8〜10：3倍" : "" }));
          else if (kind === "quiz") { const qz = quizFor(p, mi); pend = { kind, p, node: node.id, q: qz.q, tier: qz.tier, qkind: qz.kind, ans: qz.ans, reward: v, opts: qz.opts.map(l => ({ l })) }; out.msg = "勉強マス！ クイズに こたえてね"; return true; }
          pend = { kind, p, node: node.id, opts };
          out.msg = node.x;
          return true;
        }
      }
      return false;
    }
    function choose(p, i, mi, out) {
      const me = P[p], k = pend.kind, o = pend.opts[i], node = BOARD[pend.node];
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      const spin = salt => Math.floor(rnd(seed, mi, salt) * 10) + 1;
      if (k === "job") { me.job = o.job; me.sal = o.job.s; out.msg = `${o.job.e} ${o.job.n} に なった！ 給料 ${o.job.s}万円`; }
      else if (k === "fork") {
        me.branch[node.id] = i;
        if (node.v[0].includes("大学") && i === 0) { me.college = true; add(p, 0); }
        out.msg = `${o.l} を えらんだ`;
      } else if (k === "marry") {
        if (i === 0) { me.married = true; me.fun += 5; add(p, -20); for (const q of others(p)) { add(q, -5); add(p, 5); } out.msg = "結婚！ おめでとう！ みんなから お祝い 5万円ずつ"; }
        else out.msg = "まだ 結婚は しない。自分の ペースで！";
      } else if (k === "house") {
        if (o.i !== undefined) { me.house = o.i; add(p, -HOUSES[o.i].p); out.msg = `${HOUSES[o.i].e} ${HOUSES[o.i].n} を 買った！`; }
        else out.msg = "家は 買わない";
      } else if (k === "hobby") {
        if (o.h !== undefined) { me.hobbies.push(o.h); me.fun += 2; add(p, -node.v); out.msg = `趣味 ${HOBBIES[o.h].e} ${HOBBIES[o.h].n} を はじめた！ たのしさ+2`; }
        else out.msg = "今回は やめておく";
      } else if (k === "casino" || k === "lottery") {
        if (!o.b) out.msg = "かけない";
        else {
          const r = spin(1), mul = k === "casino" ? (r <= 5 ? 0 : r <= 8 ? 2 : r === 9 ? 3 : 5) : (r <= 6 ? 0 : r <= 9 ? 2 : 5);
          add(p, o.b * mul - o.b); out.roll2 = r;
          out.msg = `ルーレット ${r} → ` + (mul ? `${mul}倍！ +${yen(o.b * mul - o.b)}` : `はずれ… −${yen(o.b)}`);
          if (mul >= 3) me.fun += 2;
        }
      } else if (k === "horse") {
        if (o.i === undefined) out.msg = "かけない";
        else {
          const r = spin(2), win = r <= 4 ? 0 : r <= 7 ? 1 : r <= 9 ? 2 : 3;
          out.roll2 = r;
          if (win === o.i) { add(p, 10 * HORSES[win].o - 10); me.fun += 2; out.msg = `${HORSES[win].e} ${HORSES[win].n} が 1着！ 当たり +${yen(10 * HORSES[win].o - 10)}`; }
          else { add(p, -10); out.msg = `1着は ${HORSES[win].e} ${HORSES[win].n}… はずれ −10万円`; }
        }
      } else if (k === "invest") {
        if (!o.b) out.msg = "投資は しない";
        else { const r = spin(4), mul = r <= 3 ? 0 : r <= 7 ? 1.5 : 3; const d = Math.round(o.b * mul - o.b); add(p, d); out.roll2 = r; out.msg = `ルーレット ${r} → ${mul}倍 ${d >= 0 ? "+" : ""}${yen(d)}`; }
      } else if (k === "quiz") {
        if (i === pend.ans) { add(p, pend.reward); out.msg = `せいかい！ +${pend.reward}万円`; out.ok = true; }
        else { out.msg = `ざんねん… 答えは「${pend.opts[pend.ans].l}」`; out.ok = false; }
        out.q = pend.q;
      }
      pend = null;
    }
    room.moves.forEach((m, mi) => {
      const d = m.d || {};
      if (!turn || m.by !== turn) return;
      const p = turn, me = P[p];
      const out = { n: ++evN, by: p, k: d.k, delta: {}, msg: "", path: [] };
      if (d.k === "spin" && !pend) {
        const r = Math.floor(rnd(seed, mi, 0) * 6) + 1;
        out.roll = r;
        let cur = me.pos, paid = 0;
        for (let s = 0; s < r; s++) {
          const nd = BOARD[cur];
          const nx = nd.next.length > 1 ? nd.next[me.branch[cur] || 0] : nd.next[0];
          if (nx === undefined) break;
          cur = nx; out.path.push(cur);
          if (BOARD[cur].t === "pay" && me.sal) { me.money += me.sal; paid += me.sal; }
          if (BOARD[cur].stop) break;
        }
        if (paid) out.delta[p] = paid;
        me.pos = cur;
        const node = BOARD[cur];
        if (node.t === "goal") {
          order.push(p); me.done = true; me.place = order.length; me.bonus = GOAL_BONUS[order.length - 1] || 0;
          me.money += me.bonus; out.delta[p] = (out.delta[p] || 0) + me.bonus;
          out.msg = `ゴール！ ${order.length}ばんめ（ボーナス +${me.bonus}万円）`;
          nextTurn();
        } else if (!land(p, node, mi, out)) {
          if (paid && !out.msg) out.msg = `給料日を 通った！ +${paid}万円`; else if (paid) out.msg = `給料 +${paid}万円／` + out.msg;
          nextTurn();
        } else if (paid) out.msg = `給料 +${paid}万円／` + out.msg;
        ev.push(out);
      } else if (d.k === "pick" && pend && pend.p === p && d.i >= 0 && d.i < pend.opts.length) {
        out.kind = pend.kind;
        choose(p, d.i, mi, out);
        nextTurn();
        ev.push(out);
      }
    });
    // 点数：お金（借金は 1.2倍）＋家＋家族＋たのしさ
    const score = p => {
      const me = P[p];
      const money = me.money < 0 ? Math.round(me.money * 1.2) : me.money, house = me.house >= 0 ? HOUSES[me.house].v : 0;
      return { money, house, family: me.kids * 20 + me.pets * 5, fun: me.fun * 10, total: money + house + me.kids * 20 + me.pets * 5 + me.fun * 10 };
    };
    let over = null;
    if (order.length === n && n) {
      const ranks = [...players].sort((a, b) => score(b).total - score(a).total);
      over = { winners: [ranks[0]], ranks, text: ranks.map((p, i) => `${i + 1}位 ${p}（${score(p).total}万円ぶん）`).join("・") };
    }
    return { players, P, turn, pend, ev, over, order, score: Object.fromEntries(players.map(p => [p, score(p)])) };
  }

  // ---------------------------------------------------------------- 画面
  const COLW = 84, LANE = 104, PAD = 60;
  const posOf = id => { const nd = BOARD[id]; return { x: PAD + nd.col * COLW, y: 200 + nd.lane * LANE + Math.sin(nd.col * 0.8) * 22 }; };
  const WORLD_W = PAD * 2 + Math.max(...BOARD.map(n => n.col)) * COLW, WORLD_H = 400;
  const LINES = BOARD.flatMap(n => n.next.map(m => { const a = posOf(n.id), b = posOf(m); return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }; }));

  const life = {
    name: "みらいすごろく", emoji: "🎲", desc: "ルーレットで 進んで、しごと・結婚・家・趣味・かけごと…。ゴールで いちばん ゆたかな 人の 勝ち！（30〜40分）",
    options: [],
    chars: true,
    state: lifeState,
    view: {
      props: ["room", "me", "st", "act"],
      setup(props) {
        const st = computed(() => props.st);
        const map = ref(null);
        // ---- アニメーション（サーバーの 手が ふえたら じゅんばんに 見せる）----
        const disp = reactive({}), mood = reactive({}), hop = reactive({});
        const busy = ref(false), pop = ref(null), wheel = reactive({ show: false, deg: 0, val: 0, trans: false, who: "", out: false });
        let seen = -1, queue = [], running = false;
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        function camera(id, smooth = true) {
          const el = map.value; if (!el || id === undefined) return;
          const p = posOf(id);
          el.scrollTo({ left: Math.max(0, p.x - el.clientWidth / 2), top: Math.max(0, p.y - el.clientHeight / 2), behavior: smooth ? "smooth" : "auto" });
        }
        // ---- 真ん中の 大きな ルーレット ----
        // 自分が おしたら すぐ 回りはじめる（結果が とどくまで 空回り）→ とどいたら ゆっくり 止まる
        let raf = 0, freeTimer = 0;
        function freeSpin(who) {
          wheel.show = true; wheel.out = false; wheel.val = 0; wheel.trans = false; wheel.who = who;
          cancelAnimationFrame(raf);
          let last = performance.now();
          const step = t => { wheel.deg += (t - last) * 0.9; last = t; raf = requestAnimationFrame(step); };
          raf = requestAnimationFrame(step);
          clearTimeout(freeTimer);
          freeTimer = setTimeout(() => { if (!wheel.val) { cancelAnimationFrame(raf); wheel.show = false; } }, 8000);   // とどかなかった とき
        }
        async function spinWheel(v, who) {
          if (!wheel.show || wheel.val) { freeSpin(who); await sleep(350); }   // ほかの 人の 番：ここで 回しはじめる
          cancelAnimationFrame(raf); clearTimeout(freeTimer);
          wheel.who = who;
          await nextTick();
          wheel.trans = true;
          const target = (360 - ((v - 1) * 60 + 30)) % 360;
          wheel.deg = wheel.deg + 360 * 2 + ((target - (wheel.deg % 360)) + 360) % 360;
          await sleep(1900); wheel.val = v; await sleep(1000);
          wheel.out = true; await sleep(250);
          wheel.show = false; wheel.out = false; wheel.trans = false; wheel.deg = wheel.deg % 360;
        }
        async function run() {
          if (running) return; running = true; busy.value = true;
          while (queue.length) {
            const e = queue.shift();
            if (e.roll) {
              await spinWheel(e.roll, e.by);
              for (const id of e.path) { disp[e.by] = id; hop[e.by] = (hop[e.by] || 0) + 1; camera(id); await sleep(330); }
            }
            const d = e.delta[e.by] || 0;
            mood[e.by] = d > 0 || e.ok ? "cheer" : d < 0 || e.ok === false ? "sad" : "";
            pop.value = { by: e.by, msg: e.msg, delta: e.delta, roll2: e.roll2, q: e.q };
            await sleep(e.k === "pick" ? 2200 : 1900);
            mood[e.by] = ""; pop.value = null;
          }
          busy.value = false; running = false;
          if (st.value.turn) camera(st.value.P[st.value.turn].pos);
        }
        watch(() => st.value.ev.length, (n) => {
          if (seen < 0) {                                             // はじめて ひらいた とき：今の 場所に おく
            for (const p of st.value.players) disp[p] = st.value.P[p].pos;
            seen = n; nextTick(() => camera(st.value.turn ? st.value.P[st.value.turn].pos : 0, false)); return;
          }
          if (n < seen) { seen = n; for (const p of st.value.players) disp[p] = st.value.P[p].pos; return; }   // もう一回
          queue.push(...st.value.ev.slice(seen)); seen = n; run();
        }, { immediate: true });

        const myTurn = computed(() => !st.value.over && st.value.turn === props.me && !busy.value);
        const pendMine = computed(() => myTurn.value && st.value.pend && st.value.pend.p === props.me);
        const send = d => props.act("move", { ply: props.room.moves.length, d, save: roundSave(props.room, st.value.players.length * 2) });
        const spin = () => { if (myTurn.value && !st.value.pend && !wheel.show) { freeSpin(props.me); send({ k: "spin" }); } };
        // 自分の 番に なったら、真ん中に ルーレットを 出して「タップして 回そう」（盤面を 見たい ときは しまえる）
        const hideWheel = ref(false);
        watch(() => st.value.turn + "|" + props.room.moves.length, () => { hideWheel.value = false; });
        const ready = computed(() => myTurn.value && !st.value.pend && !wheel.show && !hideWheel.value);
        const pick = i => { if (pendMine.value) send({ k: "pick", i }); };

        // ---- ロボ ----
        const { isCpu } = useCpu(props, st, (s, who) => {
          if (busy.value) return null;
          const me = s.P[who], pd = s.pend;
          const save = roundSave(props.room, s.players.length * 2);
          if (!pd) return { d: { k: "spin" }, save };
          const R = Math.random();
          let i = pd.opts.length - 1;
          switch (pd.kind) {
            case "job": i = 0; { let b = -1; pd.opts.forEach((o, k) => { if (o.job.s > b) { b = o.job.s; i = k; } }); } break;
            case "fork": i = BOARD[pd.node].v[0].includes("大学") ? (me.money >= 25 && R < 0.65 ? 0 : 1) : (R < 0.4 ? 1 : 0); break;
            case "marry": i = R < 0.8 ? 0 : 1; break;
            case "house": { i = pd.opts.length - 1; let best = -1; pd.opts.forEach((o, k) => { if (o.i !== undefined && HOUSES[o.i].p <= me.money - 30 && HOUSES[o.i].p > best) { best = HOUSES[o.i].p; i = k; } }); break; }
            case "hobby": i = me.money > BOARD[pd.node].v + 20 && R < 0.7 ? 0 : pd.opts.length - 1; break;
            case "casino": i = me.money > 80 && R < 0.5 ? 1 : 0; break;
            case "lottery": i = me.money > 5 && R < 0.5 ? 1 : 0; break;
            case "horse": i = R < 0.6 ? Math.floor(Math.random() * 4) : 4; break;
            case "invest": i = me.money > 150 ? (R < 0.5 ? 2 : 1) : me.money > 60 && R < 0.6 ? 1 : 0; break;
            case "quiz": i = R < 0.7 ? pd.ans : (pd.ans + 1) % pd.opts.length; break;
          }
          return { d: { k: "pick", i }, save };
        }, [1600, 2400]);

        const CHARS = CH.list;
        const chrSvg = id => CH.svg(id);
        const seat = p => st.value.players.indexOf(p);
        const pieceStyle = p => {
          const id = disp[p] ?? 0, q = posOf(id);
          const same = st.value.players.filter(x => (disp[x] ?? 0) === id), k = same.indexOf(p), m = same.length;
          const dx = m > 1 ? (k - (m - 1) / 2) * 22 : 0;
          return { left: q.x - 24 + dx + "px", top: q.y - 58 - (k % 2) * 6 + "px", zIndex: 10 + k };
        };
        const sqStyle = nd => { const q = posOf(nd.id); return { left: q.x - 32 + "px", top: q.y - 32 + "px" }; };
        const stageOf = id => { let s = STAGES[0][1]; for (const [i, l] of STAGES) if (id >= i && BOARD[id].lane === 0) s = l; return s; };
        const jobText = me => me.job ? `${me.job.e}${me.job.n}（${me.sal}万）` : me.college ? "🎓大学生" : "（しごと まだ）";
        const turnText = computed(() => {
          const s = st.value;
          if (s.over) return "全員 ゴール！";
          if (busy.value) return "…";
          const who = s.turn === props.me ? "あなた" : s.turn + " さん";
          if (s.pend) return s.pend.p === props.me ? (s.pend.kind === "quiz" ? "クイズに こたえてね" : "えらんでね") : `${who}が えらんでいます…`;
          return s.turn === props.me ? "あなたの 番！ ルーレットを 回そう" : `${who}の 番`;
        });
        const nodeTitle = nd => nd.x;
        const fmt = yen;
        return { st, map, disp, mood, hop, busy, pop, wheel, ready, hideWheel, myTurn, pendMine, spin, pick, isCpu, CHARS, chrSvg, seat, pieceStyle, sqStyle,
                 BOARD, ICON, LINES, WORLD_W, WORLD_H, jobText, turnText, nodeTitle, fmt, HOBBIES, HOUSES, stageOf };
      },
      template: `
      <div class="lf">
        <div class="lf-ps">
          <div v-for="p in st.players" :key="p" class="lf-p" :class="{ turn: st.turn === p && !st.over, me: p === me, done: st.P[p].done }">
            <div class="lf-av" v-html="chrSvg(st.P[p].chr)"></div>
            <div class="lf-pi"><b>{{ p === me ? 'あなた' : p }}</b>
              <span class="lf-money" :class="{ neg: st.P[p].money < 0 }">{{ fmt(st.P[p].money) }}</span>
              <small>{{ jobText(st.P[p]) }}</small>
              <small class="lf-tags"><span v-if="st.P[p].married">💍</span><span v-for="k in st.P[p].kids" :key="'k'+k">👶</span><span v-for="k in st.P[p].pets" :key="'p'+k">🐶</span><span v-if="st.P[p].house >= 0">{{ HOUSES[st.P[p].house].e }}</span><span v-for="h in st.P[p].hobbies" :key="'h'+h">{{ HOBBIES[h].e }}</span><span v-if="st.P[p].fun">😊{{ st.P[p].fun }}</span><span v-if="st.P[p].done">🏁{{ st.P[p].place }}位</span></small></div>
          </div>
        </div>
        <div class="lf-map" ref="map">
          <div class="lf-world" :style="{ width: WORLD_W + 'px', height: WORLD_H + 'px' }">
            <svg class="lf-lines" :width="WORLD_W" :height="WORLD_H"><line v-for="(l, i) in LINES" :key="i" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2"/></svg>
            <div v-for="nd in BOARD" :key="nd.id" class="lf-sq" :class="['t-' + nd.t, { stop: nd.stop }]" :style="sqStyle(nd)" :title="nodeTitle(nd)">
              <span class="ic">{{ ICON[nd.t] }}</span><span class="lb">{{ nd.l }}</span></div>
            <div v-for="p in st.players" :key="'pc' + p" class="lf-piece" :style="pieceStyle(p)">
              <div class="chr" :class="[mood[p], 'h' + ((hop[p] || 0) % 2)]" v-html="chrSvg(st.P[p].chr)"></div>
              <span class="lf-tag" :class="{ me: p === me }">{{ p === me ? 'あなた' : p.replace('🤖', '') }}</span>
            </div>
          </div>
        </div>
        <div v-if="wheel.show || ready" class="lf-wover" :class="{ out: wheel.out, ready }">
          <div class="lf-wbox">
            <div class="lf-wwho"><span class="lf-av" v-html="chrSvg(st.P[ready ? me : wheel.who] ? st.P[ready ? me : wheel.who].chr : 0)"></span>{{ ready || wheel.who === me ? 'あなたの ルーレット！' : wheel.who + ' さんの ルーレット' }}</div>
            <div class="lf-wheel" :class="{ tap: ready }">
              <div class="lf-ptr">▼</div>
              <svg viewBox="-100 -100 200 200" :style="{ transform: 'rotate(' + wheel.deg + 'deg)', transition: wheel.trans ? 'transform 1.9s cubic-bezier(.12,.8,.18,1)' : 'none' }" class="lf-wsvg" @click="ready && spin()">
                <circle r="99" fill="#fff"/>
                <g v-for="k in 6" :key="k"><path :d="'M0 0 L' + (95 * Math.sin((k - 1) * Math.PI / 3)) + ' ' + (-95 * Math.cos((k - 1) * Math.PI / 3)) + ' A95 95 0 0 1 ' + (95 * Math.sin(k * Math.PI / 3)) + ' ' + (-95 * Math.cos(k * Math.PI / 3)) + ' Z'" :fill="['#ff8a65','#ffd54f','#81c784','#64b5f6','#ba68c8','#f06292'][k - 1]" stroke="#fff" stroke-width="2"/>
                  <text :x="64 * Math.sin((k - 0.5) * Math.PI / 3)" :y="-64 * Math.cos((k - 0.5) * Math.PI / 3) + 10" text-anchor="middle">{{ k }}</text></g>
                <circle r="16" fill="#fff" stroke="#e8ddd2" stroke-width="3"/></svg>
              <div v-if="wheel.val" class="lf-wval">{{ wheel.val }}</div>
            </div>
            <div class="lf-wmsg" :class="{ tapme: ready }" @click="ready && spin()">{{ ready ? '👆 タップして 回そう！' : wheel.val ? wheel.val + ' マス すすむ！' : 'くるくる…' }}</div>
            <button v-if="ready" class="lf-wpeek" @click="hideWheel = true">盤面を 見る</button>
          </div>
        </div>
        <div class="lf-panel">
          <div class="lf-turn"><b>{{ turnText }}</b></div>
          <div v-if="pop" class="lf-pop" :class="{ good: (pop.delta[pop.by] || 0) > 0, bad: (pop.delta[pop.by] || 0) < 0 }">
            <div class="lf-pop-who"><span class="lf-av sm" v-html="chrSvg(st.P[pop.by].chr)"></span>{{ pop.by === me ? 'あなた' : pop.by }}</div>
            <div v-if="pop.q" class="lf-q">Q. {{ pop.q }}</div>
            <div class="lf-pop-msg">{{ pop.msg }}</div>
            <div class="lf-deltas"><span v-for="(d, p) in pop.delta" :key="p" :class="d > 0 ? 'up' : 'down'">{{ p === me ? 'あなた' : p }} {{ d > 0 ? '+' : '' }}{{ fmt(d) }}</span></div>
          </div>
          <template v-else-if="!busy && st.pend">
            <div class="lf-ask">{{ st.pend.kind === 'quiz' ? '📝 ' + st.pend.q : BOARD[st.pend.node].x }}</div>
            <div class="lf-opts">
              <button v-for="(o, i) in st.pend.opts" :key="i" class="lf-opt" :disabled="!pendMine" @click="pick(i)"><b>{{ o.l }}</b><small v-if="o.sub">{{ o.sub }}</small></button>
            </div>
          </template>
          <button v-else-if="!busy && !st.over" class="btn pri lf-spin" :disabled="!myTurn" @click="hideWheel = false">🎡 ルーレットを 出す</button>
          <div v-if="st.over" class="lf-final">
            <div v-for="(p, i) in st.over.ranks" :key="p" class="lf-fr"><b>{{ i + 1 }}位</b><span class="lf-av sm" v-html="chrSvg(st.P[p].chr)"></span>{{ p === me ? 'あなた' : p }}
              <small>お金 {{ fmt(st.score[p].money) }}・家 {{ st.score[p].house }}・家族 {{ st.score[p].family }}・たのしさ {{ st.score[p].fun }} ＝ <b>{{ st.score[p].total }}万円ぶん</b></small></div>
          </div>
        </div>
      </div>`,
    },
  };
  // 待っている 部屋で えらぶ キャラクター（app.js が 使う）
  window.LIFE_CHAR_PICKER = { list: CH.list, svg: CH.svg };
  window.ONLINE_GAMES.life = life;
  window.LIFE_RULES = { lifeState, BOARD };       // テスト用
})();
