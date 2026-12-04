/* みらいすごろく（人生すごろく。この アプリの オリジナル）。cards.js・life_chars.js・life_quiz.js・life_kanji.js の あとに 読みこむ
   手：{k:"spin"}（ルーレット。出る 数は 部屋の seed と 何手目かで 決まる＝だれも えらべない）
       {k:"pick", i}（しごと・分かれ道・結婚・家・趣味・かけ・クイズの こたえ・転職 など）
   分かれ道は 通りすぎる ときも いったん 止まって えらび、のこりの マスを すすむ
   お金の 単位は 万円。マイナスは 借金（さいごに 1.2倍で 引く） */
(function () {
  "use strict";
  const { ref, reactive, computed, watch, nextTick } = Vue;
  const { useCpu, roundSave, rng } = window.CARD_KIT;
  const CH = window.LIFE_CHARS;

  // ---------------------------------------------------------------- データ
  const JOBS_BASIC = [
    { n: "パン屋さん", s: 22, e: "🥐" }, { n: "大工さん", s: 26, e: "🔨" }, { n: "美容師", s: 24, e: "✂️" }, { n: "バスの 運転手", s: 25, e: "🚌" },
    { n: "農家", s: 21, e: "🌾" }, { n: "動画クリエイター", s: 18, e: "🎥" }, { n: "料理人", s: 25, e: "🍳" }, { n: "消防士", s: 27, e: "🚒" },
  ];
  const JOBS_COLLEGE = [
    { n: "先生", s: 32, e: "🏫" }, { n: "エンジニア", s: 40, e: "💻" }, { n: "お医者さん", s: 52, e: "🩺" }, { n: "研究者", s: 36, e: "🔬" },
    { n: "パイロット", s: 48, e: "✈️" }, { n: "弁護士", s: 46, e: "⚖️" }, { n: "デザイナー", s: 33, e: "🎨" }, { n: "獣医さん", s: 38, e: "🐾" },
  ];
  const JOBS_ALL = [...JOBS_COLLEGE, ...JOBS_BASIC];
  const HOBBIES = [
    { n: "ピアノ", e: "🎹" }, { n: "サッカー", e: "⚽" }, { n: "絵", e: "🖌️" }, { n: "釣り", e: "🎣" }, { n: "ゲーム", e: "🎮" },
    { n: "ギター", e: "🎸" }, { n: "料理", e: "🍰" }, { n: "写真", e: "📷" }, { n: "キャンプ", e: "🏕️" }, { n: "ダンス", e: "💃" },
  ];
  const HOUSES = [
    { n: "アパート", p: 40, v: 30, e: "🏢" }, { n: "一戸建て", p: 120, v: 150, e: "🏠" }, { n: "庭つきの 家", p: 220, v: 280, e: "🏡" }, { n: "お城みたいな 家", p: 400, v: 520, e: "🏰" },
  ];
  const HORSES = [{ n: "サクラ号", o: 2, e: "🐴" }, { n: "イナズマ号", o: 3, e: "⚡" }, { n: "ホシノ号", o: 5, e: "⭐" }, { n: "ダークホース号", o: 10, e: "🌑" }];
  const GOAL_BONUS = [100, 60, 40, 20, 10, 5];

  // マスの 種類：t・ラベル l（短く）・説明 x・あたい v・止まる stop。分かれ道は v に [{ l, fx }]
  const S = (t, l, x, v, stop) => ({ t, l, x: x || l, v, stop: !!stop });
  const Q = (yen) => S("quiz", "クイズ", `勉強マス：正解で +${yen}万円`, yen);
  const PAY = () => S("pay", "給料日", "給料日：給料を もらう（通りすぎても もらえる）");
  const FORK = (l, x, opts) => S("fork", l, x, opts, true);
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
    const last = ids => ids[ids.length - 1];
    // ---- こども時代 ----
    const kid = seq([
      S("start", "スタート", "0さい。人生の はじまり！"),
      S("money", "おこづかい", "はじめての おこづかい +1万円", 1), Q(2),
      S("hobby", "習いごと", "習いごとを はじめる？（2万円）", 2),
      S("money", "お年玉", "お年玉 +3万円", 3), S("money", "おもちゃが…", "おもちゃを こわした −1万円", -1), Q(2),
      S("fun", "遊園地", "遊園地へ！ たのしさ+2（−2万円）", [2, 2]), S("money", "お手伝い", "お手伝い名人 +2万円", 2),
      S("allget", "誕生日会", "お誕生日会：みんなから 1万円ずつ", 1), Q(3),
      S("lottery", "くじ引き", "おまつりの くじ引き（かける？）"), S("money", "作文で 入賞", "作文コンクール入賞 +5万円", 5), Q(3),
      FORK("進路", "進路を えらぶ", [{ l: "🎓 大学へ 行く", sub: "入学金 −30万円・いい 仕事に つける", fx: "college" }, { l: "💼 すぐに はたらく", sub: "はやく お金を かせげる" }]),
    ], 0, 0, 14);
    const uni = seq([
      S("money", "入学金", "大学の 入学金 −30万円", -30), Q(5), S("fun", "サークル", "サークル活動 たのしさ+3（−5万円）", [5, 3]),
      S("hobby", "新しい 趣味", "新しい 趣味を はじめる？（5万円）", 5), S("money", "アルバイト", "アルバイト代 +10万円", 10), Q(5),
      S("skill", "ゼミ", "ゼミで 研究 スキル+1（−3万円）", 3), S("money", "奨学金", "奨学金 +15万円", 15), S("casino", "カジノ", "カジノで かけてみる？"),
      S("quiz", "卒業試験", "卒業試験：正解で +10万円", 10),
    ], -1, 15, 24);
    const work = seq([
      S("money", "初任給", "はじめての 給料 +15万円", 15), Q(5), S("skill", "現場で 修行", "現場で 修行 スキル+1（−0万円）", 0), S("hobby", "新しい 趣味", "新しい 趣味を はじめる？（5万円）", 5),
    ], 1, 16, 23);
    link(last(kid), uni[0]); link(last(kid), work[0]);
    // ---- 社会人（しごと えらび → はたらき方）----
    const a1 = seq([
      S("job", "しごと", "しごとを えらぶ（大学を 出た 人は えらべる しごとが ふえる）", null, true), PAY(),
      S("skill", "スキルアップ", "スキルアップ講座 スキル+1（−8万円）", 8), S("money", "ボーナス", "ボーナス +20万円", 20), Q(10),
      S("casino", "カジノ", "カジノで かけてみる？"), S("change", "転職の 機会", "転職の 機会：ほかの しごとに うつる？"),
      S("fun", "ひとり旅", "ひとり旅 たのしさ+3（−15万円）", [15, 3]), Q(10),
      FORK("はたらき方", "はたらき方を えらぶ", [{ l: "🏢 会社で がんばる", sub: "給料が あんてい。昇進も" }, { l: "🧑‍💻 独立する（フリーランス）", sub: "給料は 7わりに。でも 大きな 仕事が くる", fx: "free" }]),
    ], 0, 25, 34);
    link(last(work), a1[0]); link(last(uni), a1[0]);
    // 会社コース（とちゅうで 管理職 か スペシャリスト）
    const corp = seq([PAY(), S("skill", "研修", "会社の 研修 スキル+1（−0万円）", 0), S("promote", "昇進", "昇進！ 給料 +8万円", 8), Q(10),
      FORK("会社での 道", "会社での 道を えらぶ", [{ l: "👔 管理職コース", sub: "昇進が はやい。ちょっと たいへん" }, { l: "🔧 スペシャリスト", sub: "スキルを みがいて 引きぬきも" }])], -1, 35, 39);
    const mgr = seq([S("mgr", "課長に 昇進", "課長に 昇進！ 給料 +10万円（いそがしくて たのしさ−1）", 10), S("money", "接待", "接待で 出費 −10万円", -10),
      S("allget", "部下から", "部下から お祝い：みんなから 2万円ずつ", 2), S("mgr", "部長に 昇進", "部長に 昇進！ 給料 +15万円（たのしさ−1）", 15), PAY()], -2, 40, 45);
    const spec = seq([S("skill", "専門の 勉強", "専門の 勉強 スキル+1（−10万円）", 10), S("cert", "資格に 挑戦", "資格に 挑戦！ 合格すれば 給料 +12万円", 12),
      S("offer", "引きぬき", "ヘッドハンティング！（スキル2いじょうで 声が かかる）"), Q(10), PAY()], -1, 40, 45);
    link(last(a1), corp[0]); link(last(corp), mgr[0]); link(last(corp), spec[0]);
    // フリーランスコース（とちゅうで 起業 か マイペース）
    const free = seq([S("freework", "大口案件", "はじめての 大口案件！ 収入が 入る", 30), S("skill", "独学", "独学で スキル+1（−5万円）", 5), Q(10),
      S("money", "仕事が ない月", "仕事が ない月… −15万円", -15),
      FORK("フリーの 道", "フリーランスの 道を えらぶ", [{ l: "🚀 会社を おこす", sub: "大もうけ か 大そん！" }, { l: "🌿 マイペースに", sub: "好きな 仕事で たのしく" }])], 1, 35, 39);
    const startup = seq([S("adv", "起業", "会社を おこす！ どうなる？"), S("invest", "出資を 受ける", "投資を する？"), S("money", "資金ぐり", "資金ぐりが たいへん −30万円", -30),
      S("adv", "大型契約", "大型契約に 挑戦！ どうなる？"), S("freework", "売上", "売上が 入る", 40)], 2, 40, 45);
    const mypace = seq([S("freework", "依頼", "知り合いから 依頼", 20), S("fun", "好きな 仕事", "好きな 仕事で たのしさ+3", [0, 3]), S("hobby", "趣味", "趣味を ふやす？（8万円）", 8), Q(10),
      S("freework", "リピーター", "リピーターの 依頼", 25)], 1, 40, 45);
    link(last(a1), free[0]); link(last(free), startup[0]); link(last(free), mypace[0]);
    // ---- 社会人（家族）----
    const a2 = seq([
      S("marry", "結婚？", "すてきな 出会い。結婚する？", null, true), PAY(), S("baby", "家族が ふえる", "家族が ふえた！（結婚して いれば 子ども、まだなら ペット）"),
      S("money", "車の こしょう", "車が こしょう −20万円", -20), S("horse", "競馬場", "競馬場：どの 馬に かける？"),
      S("house", "家を 買う", "家を 買う？", null, true), S("offer", "引きぬき", "ヘッドハンティング！（スキル2いじょうで 声が かかる）"), PAY(),
      S("baby", "家族が ふえる", "家族が ふえた！"), S("change", "転職の 機会", "転職の 機会：ほかの しごとに うつる？"),
      S("skill", "オンライン講座", "オンライン講座 スキル+1（−6万円）", 6), Q(10), S("allpay", "おごる", "みんなに ごはんを おごる：みんなに 3万円ずつ", 3),
      FORK("たのしみ方", "人生の たのしみ方を えらぶ", [{ l: "🛤️ 安全な 道", sub: "こつこつ ためる" }, { l: "🌋 冒険の 道", sub: "大もうけ か 大そん" }]),
    ], 0, 46, 59);
    for (const b of [mgr, spec, startup, mypace]) link(last(b), a2[0]);
    const safe = seq([PAY(), S("money", "積み立て", "こつこつ 積み立て +20万円", 20), Q(10), S("money", "歯医者", "歯医者さん −10万円", -10),
      S("hbonus", "趣味の 大会", "趣味の 大会！ 趣味 1つに つき +10万円", 10), S("cert", "資格に 挑戦", "資格に 挑戦！ 合格すれば 給料 +10万円", 10), Q(10), PAY()], -1, 60, 67);
    const adv0 = seq([S("casino", "カジノ", "大きな カジノ！"), S("horse", "競馬場", "競馬場：どの 馬に かける？"),
      FORK("冒険の 道", "冒険の 道を えらぶ", [{ l: "💹 投資家に なる", sub: "投資で ふやす" }, { l: "🎰 勝負師に なる", sub: "かけごとで 勝負" }])], 1, 60, 63);
    const investor = seq([S("invest", "投資", "投資を する？"), S("money", "配当", "配当金 +30万円", 30), S("money", "暴落", "株が 暴落… −40万円", -40), S("invest", "投資", "投資を する？")], 2, 64, 67);
    const gambler = seq([S("casino", "カジノ", "カジノで 大勝負？"), S("lottery", "宝くじ", "宝くじを 買う？"), S("horse", "競馬場", "競馬場：どの 馬に かける？"), S("casino", "カジノ", "カジノで 大勝負？")], 1, 64, 67);
    link(last(a2), safe[0]); link(last(a2), adv0[0]); link(last(adv0), investor[0]); link(last(adv0), gambler[0]);
    // ---- 円熟期 ----
    const late = seq([
      PAY(), S("allget", "表彰式", "表彰式：みんなから 5万円ずつ", 5), Q(15), S("baby", "家族が ふえる", "家族が ふえた！"),
      S("hbonus", "趣味の 大会", "趣味の 大会！ 趣味 1つに つき +15万円", 15), S("money", "けが", "けがで 入院 −30万円", -30),
      S("offer", "引きぬき", "ヘッドハンティング！（スキル2いじょうで 声が かかる）"), S("promote", "昇進", "昇進！ 給料 +15万円", 15),
      S("fun", "世界一周", "世界一周 たのしさ+8（−80万円）", [80, 8]), S("kids", "学費", "子どもの 学費：子ども 1人に つき −20万円", 20), Q(15),
      S("change", "最後の 転職", "定年前の 転職の 機会：うつる？"), PAY(), S("allpay", "パーティー", "パーティーを ひらく：みんなに 5万円ずつ", 5),
      S("retire", "退職金", "退職金：給料の 3回分 もらう"),
      FORK("老後の くらし", "老後の くらしを えらぶ", [{ l: "🌾 いなかで のんびり", sub: "たのしさ たっぷり" }, { l: "🏙️ 都会で 活躍", sub: "まだまだ かせぐ" }]),
    ], 0, 68, 83);
    for (const b of [safe, investor, gambler]) link(last(b), late[0]);
    const inaka = seq([S("fun", "畑しごと", "畑しごと たのしさ+3（−5万円）", [5, 3]), S("money", "大豊作", "野菜が 大豊作 +20万円", 20), S("fun", "温泉", "温泉旅行 たのしさ+3（−10万円）", [10, 3]),
      S("hbonus", "趣味の 発表会", "趣味の 発表会！ 趣味 1つに つき +10万円", 10), Q(15), S("money", "年金", "年金 +40万円", 40)], -1, 84, 89);
    const tokai = seq([S("money", "再雇用", "再雇用で はたらく +40万円", 40), S("casino", "カジノ", "カジノで かけてみる？"), S("fun", "美術館めぐり", "美術館めぐり たのしさ+2（−5万円）", [5, 2]),
      S("money", "講演会", "講演会の 講師 +20万円", 20), Q(15), S("money", "年金", "年金 +40万円", 40)], 1, 84, 89);
    link(last(late), inaka[0]); link(last(late), tokai[0]);
    const fin = seq([S("allget", "孫の 誕生日", "孫の お祝い：みんなから 3万円ずつ", 3), Q(20), S("goal", "ゴール", "ゴール！ のんびり 老後", null, true)], 0, 90, 92);
    link(last(inaka), fin[0]); link(last(tokai), fin[0]);
    return nodes;
  }
  const BOARD = build();
  const ICON = { start: "🚩", money: "💰", quiz: "📝", hobby: "🎨", fun: "🎡", allget: "🎁", allpay: "🍽️", lottery: "🎟️", fork: "🔀", job: "💼", pay: "💴", marry: "💍",
                 baby: "👶", horse: "🏇", house: "🏠", promote: "📈", casino: "🎰", invest: "📊", adv: "🚀", hbonus: "🏆", kids: "🎒", retire: "🎉", goal: "🏁",
                 skill: "📚", cert: "📜", offer: "🤝", change: "🔁", freework: "💻", mgr: "👔" };

  // 決まった 乱数：手の 番号 mi と salt から 0〜1
  const rnd = (seed, mi, salt = 0) => rng((seed + mi * 7919 + salt * 104729) >>> 0)();
  const yen = v => (v < 0 ? "−" : "") + Math.abs(Math.round(v)) + "万円";

  // ---------------------------------------------------------------- ルール（手を はじめから 並べなおす）
  function lifeState(room) {
    const players = room.players.map(p => p.name), n = players.length, seed = room.seed || 1;
    const info = Object.fromEntries(room.players.map(p => [p.name, p]));
    const used = new Set(Object.values(room.chars || {}).map(Number));
    const freeChars = Array.from({ length: 10 }, (_, i) => i).filter(i => !used.has(i));
    const P = {};
    players.forEach((p, k) => {
      const c = (room.chars || {})[p];
      P[p] = { name: p, chr: c !== undefined ? +c : freeChars.length ? freeChars.shift() : k, pos: 0, money: 10, sal: 0, job: null, college: false, free: false,
               married: false, kids: 0, pets: 0, house: -1, hobbies: [], fun: 0, skill: 0, branch: {}, done: false, place: 0, age: info[p].age, cpu: !!info[p].cpu, bonus: 0 };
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
    const jobName = me => (me.free ? "フリーランスの " : "") + me.job.n;
    const pickJobs = (mi, salt, pool, k) => pool.map((_, i) => i).sort((a, b) => rnd(seed, mi, salt + a) - rnd(seed, mi, salt + b)).slice(0, k).map(i => pool[i]);
    // 止まった マスの 効き目。えらぶ ものが あれば pend を 作って true
    function land(p, node, mi, out) {
      const me = P[p], v = node.v;
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      const say = t => { out.msg = (out.msg ? out.msg + "／" : "") + t; };
      switch (node.t) {
        case "money": add(p, v); say(node.x); break;
        case "fun": if (v[0]) add(p, -v[0]); me.fun += v[1]; say(node.x); break;
        case "allget": for (const q of others(p)) { add(q, -v); add(p, v); } say(node.x); break;
        case "allpay": for (const q of others(p)) { add(q, v); add(p, -v); } say(node.x); break;
        case "promote": case "mgr":
          if (me.job) { me.sal += v; if (node.t === "mgr") me.fun = Math.max(0, me.fun - 1); say(node.x + `（給料 ${me.sal}万円）`); }
          else { add(p, v); say(`まだ しごとが ないので おこづかい +${v}万円`); }
          break;
        case "hbonus": { const k = me.hobbies.length; add(p, k * v); say(k ? `${node.l}！ 趣味 ${k}つで +${k * v}万円` : `${node.l}… 趣味が ないので なにも なし`); break; }
        case "kids": { const k = me.kids; if (k) add(p, -k * v); say(k ? `子どもの 学費 ${k}人分 −${k * v}万円` : "学費… 子どもが いないので なし"); break; }
        case "retire": add(p, me.sal * 3); say(`退職金 +${me.sal * 3}万円`); break;
        case "skill": if (v) add(p, -v); me.skill++; say(`${node.l}！ スキル+1（スキル ${me.skill}）`); break;
        case "cert": {
          const ok = rnd(seed, mi, 7) < 0.35 + me.skill * 0.15;
          if (ok) { if (me.job) { me.sal += v; say(`資格に 合格！ 給料 +${v}万円（給料 ${me.sal}万円）`); } else { add(p, v); say(`資格に 合格！ +${v}万円`); } me.skill++; }
          else { add(p, -5); say("資格は 不合格… 受験料 −5万円（スキルを みがくと 合格しやすい）"); }
          break;
        }
        case "freework": { const d = Math.round(v * (me.free ? 1.6 : 0.6) + me.skill * 4 + rnd(seed, mi, 8) * 15); add(p, d); say(`${node.l}：+${d}万円${me.free ? "（フリーランスは 多め）" : ""}`); break; }
        case "baby":
          if (me.married) { me.kids++; for (const q of others(p)) { add(q, -3); add(p, 3); } say(`赤ちゃんが 生まれた！ みんなから お祝い 3万円ずつ（子ども ${me.kids}人）`); }
          else { me.pets++; me.fun += 2; say("ペットを 家族に むかえた！ たのしさ+2"); }
          break;
        case "pay": say(me.sal ? "給料日！" : "給料日… まだ しごとが ないので なし"); break;
        case "adv": { const r = Math.floor(rnd(seed, mi, 3) * 10) + 1 + Math.min(2, me.skill), d = r <= 4 ? -50 : r <= 8 ? 50 : 200; add(p, d); say(`${node.l}！ ルーレット ${r} → ${d > 0 ? "大成功" : "失敗"} ${d > 0 ? "+" : ""}${yen(d)}`); out.roll2 = r; break; }
        case "offer":
          if (!me.job || me.skill < 2) { say(me.job ? `声は かからなかった…（スキル ${me.skill}／2いじょう 必要）` : "まだ しごとが ないので 声は かからない"); break; }
          { const jobs = pickJobs(mi, 60, (me.college ? JOBS_ALL : JOBS_BASIC).filter(j => j.n !== me.job.n), 2);
            const boost = 8 + me.skill * 3;
            pend = { kind: "offer", p, node: node.id, opts: [...jobs.map(j => ({ l: `${j.e} ${j.n} に うつる`, sub: `給料 ${Math.max(j.s, me.sal) + boost}万円（いい 条件！）`, job: { ...j, s: Math.max(j.s, me.sal) + boost } })), { l: "いまの しごとを つづける", sub: `給料 ${me.sal}万円` }] };
            say(`スキル ${me.skill} が みとめられて 引きぬきの 話が きた！`); return true; }
        case "start": case "goal": break;
        default: {
          // えらぶ マス
          let opts = [], kind = node.t;
          if (kind === "job") {
            const jobs = pickJobs(mi, 20, me.college ? JOBS_ALL : JOBS_BASIC, 3); if (me.college) jobs.sort((a, b) => b.s - a.s);
            opts = jobs.map(j => ({ l: `${j.e} ${j.n}`, sub: `給料 ${j.s}万円`, job: j }));
          } else if (kind === "change") {
            if (!me.job) { say("まだ しごとが ないので 転職は なし"); return false; }
            const jobs = pickJobs(mi, 80, (me.college ? JOBS_ALL : JOBS_BASIC).filter(j => j.n !== me.job.n), 3);
            opts = [...jobs.map(j => { const s = j.s + me.skill * 2; return { l: `${j.e} ${j.n}`, sub: `給料 ${s}万円${s > me.sal ? "（アップ）" : "（ダウン）"}`, job: { ...j, s } }; }), { l: "いまの しごとを つづける", sub: `給料 ${me.sal}万円` }];
          } else if (kind === "fork") opts = v.map(o => ({ ...o }));
          else if (kind === "marry") opts = [{ l: "💍 結婚する", sub: "式 −20万円・みんなから 5万円ずつ・たのしさ+5" }, { l: "🙂 まだ しない" }];
          else if (kind === "house") opts = [...HOUSES.map((h, i) => ({ l: `${h.e} ${h.n}`, sub: `${h.p}万円（さいごに ${h.v}万円で 売れる）`, i })), { l: "買わない" }];
          else if (kind === "hobby") {
            const left = HOBBIES.map((_, i) => i).filter(i => !me.hobbies.includes(i)).sort((a, b) => rnd(seed, mi, 40 + a) - rnd(seed, mi, 40 + b)).slice(0, 3);
            opts = [...left.map(i => ({ l: `${HOBBIES[i].e} ${HOBBIES[i].n}`, sub: `${v}万円・たのしさ+2`, h: i })), { l: "やめておく" }];
          } else if (kind === "casino") opts = [0, 10, 30, 50, 100].map(b => ({ l: b ? `${b}万円 かける` : "かけない", b }));
          else if (kind === "lottery") opts = [0, 1, 3, 5].map(b => ({ l: b ? `${b}万円 かける` : "やらない", b }));
          else if (kind === "horse") opts = [...HORSES.map((h, i) => ({ l: `${h.e} ${h.n}`, sub: `10万円 かけて 当たれば ${h.o}倍`, i })), { l: "かけない" }];
          else if (kind === "invest") opts = [0, 30, 100].map(b => ({ l: b ? `${b}万円 投資` : "しない", b, sub: b ? "1〜3：0倍 / 4〜7：1.5倍 / 8〜10：3倍" : "" }));
          else if (kind === "quiz") { const qz = quizFor(p, mi); pend = { kind, p, node: node.id, q: qz.q, qkind: qz.kind, ans: qz.ans, reward: v, opts: qz.opts.map(l => ({ l })) }; say("勉強マス！ クイズに こたえてね"); return true; }
          pend = { kind, p, node: node.id, opts };
          say(node.x);
          return true;
        }
      }
      return false;
    }
    // r マス すすむ（給料日は 通っても もらえる）。分かれ道・止まる マスで 止まる → { at, remain }
    function walk(p, r, out) {
      const me = P[p];
      let cur = me.pos, left = r;
      while (left > 0) {
        const nd = BOARD[cur];
        if (nd.next.length > 1 && me.branch[cur] === undefined) break;          // 分かれ道（まだ えらんで いない）
        const nx = nd.next.length > 1 ? nd.next[me.branch[cur]] : nd.next[0];
        if (nx === undefined) break;
        cur = nx; left--; out.path.push(cur);
        if (BOARD[cur].t === "pay" && me.sal) { me.money += me.sal; out.delta[p] = (out.delta[p] || 0) + me.sal; out.paid = (out.paid || 0) + me.sal; }
        if (BOARD[cur].stop) break;
      }
      me.pos = cur;
      return { at: cur, remain: left };
    }
    // すすんだ あとの こと：分かれ道なら えらぶ（のこりを おぼえる）、ゴール、マスの 効き目。手番が おわるなら true
    function arrive(p, res, mi, out) {
      const me = P[p], node = BOARD[res.at];
      if (out.paid) out.msg = (out.msg ? out.msg + "／" : "") + `給料日 +${out.paid}万円`;
      if (node.t === "fork") {
        pend = { kind: "fork", p, node: node.id, remain: res.remain, opts: node.v.map(o => ({ ...o })) };
        out.msg = (out.msg ? out.msg + "／" : "") + `分かれ道！ ${node.x}` + (res.remain ? `（のこり ${res.remain}マス）` : "");
        return false;
      }
      if (node.t === "goal") {
        order.push(p); me.done = true; me.place = order.length; me.bonus = GOAL_BONUS[order.length - 1] || 0;
        me.money += me.bonus; out.delta[p] = (out.delta[p] || 0) + me.bonus;
        out.msg = (out.msg ? out.msg + "／" : "") + `ゴール！ ${order.length}ばんめ（ボーナス +${me.bonus}万円）`;
        return true;
      }
      return !land(p, node, mi, out);
    }
    function choose(p, i, mi, out) {
      const me = P[p], k = pend.kind, o = pend.opts[i], node = BOARD[pend.node];
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      const spin = salt => Math.floor(rnd(seed, mi, salt) * 10) + 1;
      if (k === "job") { me.job = o.job; me.sal = o.job.s; if (me.free) me.sal = Math.round(me.sal * 0.7); out.msg = `${o.job.e} ${o.job.n} に なった！ 給料 ${me.sal}万円`; }
      else if (k === "change" || k === "offer") {
        if (o.job) { me.job = o.job; me.sal = me.free ? Math.round(o.job.s * 0.7) : o.job.s; out.msg = `${k === "offer" ? "引きぬかれて " : "転職して "}${o.job.e} ${jobName(me)} に！ 給料 ${me.sal}万円`; }
        else out.msg = "いまの しごとを つづける";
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
        // こたえた 人には 答えまで、ほかの 人には 正解か どうかだけ（同じ 問題で 答えが わからないように）
        if (i === pend.ans) { add(p, pend.reward); out.msg = `せいかい！ +${pend.reward}万円`; out.ok = true; }
        else { out.msg = `ざんねん… 答えは「${pend.opts[pend.ans].l}」`; out.ok = false; }
        out.pub = out.ok ? `クイズに せいかい！ +${pend.reward}万円` : "クイズは ざんねん…";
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
        if (arrive(p, walk(p, r, out), mi, out)) nextTurn();
        ev.push(out);
      } else if (d.k === "pick" && pend && pend.p === p && d.i >= 0 && d.i < pend.opts.length) {
        out.kind = pend.kind;
        if (pend.kind === "fork") {
          // 分かれ道を えらんで、のこりの マスを すすむ
          const o = pend.opts[d.i], node = pend.node, remain = pend.remain;
          me.branch[node] = d.i;
          if (o.fx === "college") me.college = true;
          if (o.fx === "free") { me.free = true; if (me.sal) me.sal = Math.round(me.sal * 0.7); }
          pend = null;
          out.msg = `${o.l} を えらんだ` + (remain ? ` → のこり ${remain}マス すすむ` : "");
          if (!remain || arrive(p, walk(p, remain, out), mi, out)) nextTurn();
        } else {
          choose(p, d.i, mi, out);
          nextTurn();
        }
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
  const COLW = 84, LANE = 98, PAD = 60;
  const posOf = id => { const nd = BOARD[id]; return { x: PAD + nd.col * COLW, y: 270 + nd.lane * LANE + Math.sin(nd.col * 0.8) * 16 }; };
  const WORLD_W = PAD * 2 + Math.max(...BOARD.map(n => n.col)) * COLW, WORLD_H = 540;
  const LINES = BOARD.flatMap(n => n.next.map(m => { const a = posOf(n.id), b = posOf(m); return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }; }));

  const life = {
    name: "みらいすごろく", emoji: "🎲", desc: "ルーレットで 進んで、しごと・転職・独立・結婚・家・趣味・かけごと…。分かれ道が いっぱい！ゴールで いちばん ゆたかな 人の 勝ち（30〜40分）",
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
            if (e.roll) await spinWheel(e.roll, e.by);
            else if (e.path.length) {                                   // 分かれ道を えらんで のこりを すすむ
              pop.value = { by: e.by, msg: e.msg.split("／")[0], delta: {} }; await sleep(1100); pop.value = null;
            }
            for (const id of e.path) { disp[e.by] = id; hop[e.by] = (hop[e.by] || 0) + 1; camera(id); await sleep(330); }
            const d = e.delta[e.by] || 0;
            mood[e.by] = d > 0 || e.ok ? "cheer" : d < 0 || e.ok === false ? "sad" : "";
            // クイズは、こたえた 人いがいには 正解か どうかだけ 見せる
            pop.value = { by: e.by, msg: e.by === props.me || !e.pub ? e.msg : e.pub, delta: e.delta, roll2: e.roll2, q: e.by === props.me ? e.q : "" };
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
            case "fork": i = pd.opts[0].fx === "college" ? (me.money >= 25 && R < 0.65 ? 0 : 1) : R < 0.5 ? 0 : 1; break;
            case "offer": i = R < 0.85 ? 0 : pd.opts.length - 1; break;
            case "change": { i = pd.opts.length - 1; let b = me.sal + 2; pd.opts.forEach((o, k) => { if (o.job && o.job.s > b) { b = o.job.s; i = k; } }); break; }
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
        const jobText = me => (me.job ? `${me.job.e}${me.free ? "フリー" : ""}${me.job.n}（${me.sal}万）` : me.college ? "🎓大学生" : "（しごと まだ）") + (me.skill ? ` 📚${me.skill}` : "");
        const turnText = computed(() => {
          const s = st.value;
          if (s.over) return "全員 ゴール！";
          if (busy.value) return "…";
          const who = s.turn === props.me ? "あなた" : s.turn + " さん";
          if (s.pend) return s.pend.p === props.me ? (s.pend.kind === "quiz" ? "クイズに こたえてね" : s.pend.kind === "fork" ? "どっちの 道に すすむ？" : "えらんでね")
                                                   : s.pend.kind === "quiz" ? `${who}が クイズに 挑戦中…` : `${who}が えらんでいます…`;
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
          <div v-else-if="!busy && st.pend && st.pend.kind === 'quiz' && st.pend.p !== me" class="lf-ask lf-secret">📝 クイズに 挑戦中…<small>問題と 答えは 本人にだけ 見えます。正解か どうかは あとで わかるよ</small></div>
          <template v-else-if="!busy && st.pend">
            <div class="lf-ask">{{ st.pend.kind === 'quiz' ? '📝 ' + st.pend.q : BOARD[st.pend.node].x }}<small v-if="st.pend.kind === 'fork' && st.pend.remain" class="lf-remain">えらんだら のこり {{ st.pend.remain }}マス すすむ</small></div>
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
