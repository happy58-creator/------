/* みらいすごろく（人生すごろく。この アプリの オリジナル）。cards.js・life_chars.js・life_quiz.js・life_kanji.js の あとに 読みこむ
   手：{k:"spin"}（ルーレット。出る 数は 部屋の seed と 何手目かで 決まる＝だれも えらべない）
       {k:"pick", i}（受験・しごと・分かれ道・結婚・家・趣味・かけ・クイズの こたえ・転職 など）
   ・中学生から スタート。勉強マス・塾・クイズで「学力」を 上げて、高校・大学・大学院を 受験（合格率は 学力しだい）
     落ちても 浪人・社会人入試・夜間 など チャンスは なんどか ある
   ・学歴で えらべる しごとが かわる。家は 給料に あわせた ローンで 買える 家が きまる
   ・分かれ道は 通りすぎる ときも いったん 止まって えらび、のこりの マスを すすむ
   ・さいごは 生き方で ゴールが かわる（社長の丘・名誉の殿堂・自由の島・しあわせの町）
   お金の 単位は 万円。マイナスは 借金（さいごに 1.2倍で 引く）。家の ローンの のこりも 引く */
(function () {
  "use strict";
  const { ref, reactive, computed, watch, nextTick } = Vue;
  const { useCpu, roundSave, rng } = window.CARD_KIT;
  const CH = window.LIFE_CHARS;

  // ---------------------------------------------------------------- データ
  const EDU = ["中学卒", "高校卒", "専門学校卒", "大学卒", "大学院卒"];
  const J = (n, s, e) => ({ n, s, e });
  const JOBS = {
    basic: [J("パン屋さん", 22, "🥐"), J("大工さん", 26, "🔨"), J("バスの 運転手", 25, "🚌"), J("農家", 21, "🌾"), J("動画クリエイター", 18, "🎥"), J("消防士", 27, "🚒"), J("配達の 仕事", 23, "📦"), J("店長", 26, "🏪")],
    skilled: [J("美容師", 28, "✂️"), J("料理人", 28, "🍳"), J("整備士", 28, "🔧"), J("看護師", 32, "💉"), J("プログラマー", 34, "⌨️"), J("保育士", 26, "🧸")],
    college: [J("先生", 32, "🏫"), J("エンジニア", 40, "💻"), J("デザイナー", 33, "🎨"), J("銀行員", 38, "🏦"), J("記者", 34, "📰"), J("パイロット", 48, "✈️"), J("弁護士", 46, "⚖️")],
    grad: [J("研究者", 46, "🔬"), J("お医者さん", 56, "🩺"), J("大学教授", 50, "🎓"), J("AI研究者", 58, "🤖"), J("獣医さん", 44, "🐾"), J("薬剤師", 45, "💊")],
  };
  const poolFor = edu => edu >= 4 ? [...JOBS.grad, ...JOBS.college] : edu === 3 ? [...JOBS.college, ...JOBS.skilled] : edu === 2 ? [...JOBS.skilled, ...JOBS.basic] : JOBS.basic;
  const ALL_JOBS = [...JOBS.grad, ...JOBS.college, ...JOBS.skilled, ...JOBS.basic];
  const HOBBIES = [
    { n: "ピアノ", e: "🎹" }, { n: "サッカー", e: "⚽" }, { n: "絵", e: "🖌️" }, { n: "釣り", e: "🎣" }, { n: "ゲーム", e: "🎮" },
    { n: "ギター", e: "🎸" }, { n: "料理", e: "🍰" }, { n: "写真", e: "📷" }, { n: "キャンプ", e: "🏕️" }, { n: "ダンス", e: "💃" },
  ];
  const HOUSES = [
    { n: "アパート", p: 40, v: 30, e: "🏢" }, { n: "マンション", p: 150, v: 160, e: "🏬" }, { n: "一戸建て", p: 250, v: 280, e: "🏠" },
    { n: "庭つきの 家", p: 400, v: 450, e: "🏡" }, { n: "お城みたいな 家", p: 700, v: 800, e: "🏰" },
  ];
  const LOAN_X = 8, LOAN_RATE = 1.1, LOAN_TIMES = 8;   // 借りられる 上限＝給料×8。返すのは 1.1倍を 給料日 8回で
  const HORSES = [{ n: "サクラ号", o: 2, e: "🐴" }, { n: "イナズマ号", o: 3, e: "⚡" }, { n: "ホシノ号", o: 5, e: "⭐" }, { n: "ダークホース号", o: 10, e: "🌑" }];
  const GOAL_BONUS = [100, 60, 40, 20, 10, 5];
  // ゴール：ボーナスは 学歴ではなく、それまでに つみあげた もの（お金・スキル・学力・家族・趣味・たのしさ）で きまる
  const GOALS = {
    rich: { n: "大富豪の 丘", e: "🏰", x: "お金持ちの ゴール：持っている お金の 2わり＋50万円", b: me => ({ m: Math.max(0, Math.round(me.money * 0.2)) + 50, f: 0 }) },
    boss: { n: "社長室", e: "🏢", x: "会社を ひっぱる ゴール：給料の 5回分＋スキル×10万円", b: me => ({ m: me.sal * 5 + me.skill * 10, f: 0 }) },
    star: { n: "スターの 殿堂", e: "🌟", x: "人気者の ゴール：趣味 1つに つき +20万円・たのしさ+6", b: me => ({ m: me.hobbies.length * 20, f: 6 }) },
    dr: { n: "名誉博士", e: "🎓", x: "学びを きわめた ゴール：（学力＋スキル）×8万円", b: me => ({ m: (me.study + me.skill) * 8, f: 0 }) },
    family: { n: "大家族の 家", e: "🏡", x: "家族の ゴール：子ども×40＋ペット×15＋結婚して いれば 50万円", b: me => ({ m: me.kids * 40 + me.pets * 15 + (me.married ? 50 : 0), f: 2 }) },
    master: { n: "町の 名人", e: "🍵", x: "地域の 人気者：趣味 1つに つき +30万円・たのしさ+3", b: me => ({ m: me.hobbies.length * 30, f: 3 }) },
    island: { n: "南の 島", e: "🏝️", x: "のんびりの ゴール：たのしさ+10", b: () => ({ m: 0, f: 10 }) },
    travel: { n: "世界の 旅人", e: "🌏", x: "冒険の ゴール：+60万円・たのしさ+6", b: () => ({ m: 60, f: 6 }) },
  };
  const goalPreview = (me, g) => { const r = GOALS[g].b(me); return `いまなら +${r.m}万円` + (r.f ? `・たのしさ+${r.f}` : ""); };

  // マスの 種類：t・ラベル l（短く）・説明 x・あたい v・止まる stop。分かれ道は v に [{ l, sub, fx }]、受験は v に [{ l, base, per, cost, pass, fail, fx }]
  const S = (t, l, x, v, stop) => ({ t, l, x: x || l, v, stop: !!stop });
  const Q = yen => S("quiz", "クイズ", `勉強マス：正解で +${yen}万円・学力+1`, yen);
  const PAY = () => S("pay", "給料日", "給料日：給料を もらう（通りすぎても もらえる）");
  const STUDY = (l, x, v = 1) => S("study", l, x, v);
  const FORK = (l, x, opts) => S("fork", l, x, opts, true);
  const EXAM = (l, x, opts) => S("exam", l, x, opts, true);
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
    const last = ids => ids[ids.length - 1];
    const at = (ids, col) => ids.find(id => Math.abs(nodes[id].col - col) < 0.6) ?? ids[0];
    // ====== 中学生 ======
    STAGES.push([0, "中学生"]);
    const jh = seq([
      S("start", "スタート", "中学1年生。ここから 人生が はじまる！"),
      STUDY("宿題", "宿題を がんばる 学力+1"), Q(2), S("money", "お年玉", "お年玉 +3万円", 3),
      S("juku", "塾", "塾に かよう？（5万円で 学力+2）", 5), S("fun", "部活", "部活で 大会！ たのしさ+2", [0, 2]), Q(2),
      STUDY("テスト勉強", "テスト勉強 学力+1"), S("money", "お手伝い", "お手伝い +2万円", 2), S("hobby", "習いごと", "習いごとを はじめる？（3万円）", 3),
      STUDY("模試", "模試を 受ける 学力+1"),
      EXAM("高校受験", "高校受験！ どこを 受ける？（学力が 高いほど 受かりやすい）", [
        { l: "🏯 難関高校", base: 10, per: 9, cost: 5, pass: 0, fail: 2, fx: "hs", sub: "勉強が いっぱい。大学受験に 強い" },
        { l: "🏫 私立高校", base: 45, per: 7, cost: 30, pass: 1, fail: 2, fx: "hs", sub: "学費は 高め。行事が たのしい" },
        { l: "🏠 公立高校", base: 75, per: 5, cost: 5, pass: 2, fail: 3, fx: "hs", sub: "ふつうの 高校生活" },
        { l: "💼 はたらく", base: 100, per: 0, cost: 0, pass: 3, fail: 3, fx: "work0", sub: "見習いとして はたらく（あとで 定時制・夜間も ある）" },
      ]),
    ], 0, 0, 11);
    // ====== 高校 ======
    STAGES.push([nodes.length, "高校"]);
    const hsHard = seq([S("money", "学費", "学費 −10万円", -10), STUDY("授業", "むずかしい 授業 学力+1"), Q(3), STUDY("課題", "課題が いっぱい 学力+1"),
      S("fun", "文化祭", "文化祭 たのしさ+2", [0, 2]), S("promo", "進級チェック", "進級チェック：あそびすぎて いると 留年（学費 −10万円・1回 休み）。退学も できる", 10), Q(3), S("juku", "予備校", "予備校に かよう？（10万円で 学力+2）", 10), STUDY("模試", "全国模試 学力+1"), STUDY("自習", "自習室で がんばる 学力+1")], -2, 12, 21);
    const hsPriv = seq([S("money", "学費", "私立の 学費 −25万円", -25), S("fun", "修学旅行", "修学旅行 たのしさ+3", [0, 3]), Q(3), STUDY("授業", "授業 学力+1"),
      S("hobby", "部活", "部活に 入る？（5万円）", 5), S("promo", "進級チェック", "進級チェック：あそびすぎて いると 留年（学費 −25万円・1回 休み）。退学も できる", 25), Q(3), S("juku", "塾", "塾に かよう？（8万円で 学力+2）", 8), S("fun", "体育祭", "体育祭 たのしさ+2", [0, 2]), STUDY("模試", "模試 学力+1")], -1, 12, 21);
    const hsPub = seq([S("money", "教科書代", "教科書代 −3万円", -3), Q(3), S("fun", "部活", "部活で 大会！ たのしさ+2", [0, 2]), STUDY("授業", "授業 学力+1"),
      S("money", "バイト", "アルバイト +5万円", 5), S("promo", "進級チェック", "進級チェック：あそびすぎて いると 留年（学費 −5万円・1回 休み）。退学も できる", 5), Q(3), S("juku", "塾", "塾に かよう？（8万円で 学力+2）", 8), S("lottery", "おまつり", "おまつりの くじ引き（かける？）"), STUDY("模試", "模試 学力+1")], 0, 12, 21);
    // はたらく 道（中学卒・高校卒・大学受験に 落ちた 人が とちゅうから 合流）
    const work1 = seq([S("money", "見習い", "見習いの 給料 +4万円", 4), S("skill", "修行", "現場で 修行 スキル+1（0万円）", 0), PAY(), Q(3),
      S("money", "先輩の おごり", "先輩に おごって もらった +2万円", 2), S("skill", "修行", "現場で 修行 スキル+1（0万円）", 0),
      EXAM("定時制高校", "定時制高校に かよう？（はたらきながら 高校卒に）", [{ l: "🌙 定時制に かよう", base: 40, per: 6, cost: 5, pass: 0, fail: 0, fx: "night_hs", sub: "合格すると 高校卒に" }, { l: "このまま はたらく", base: 100, per: 0, cost: 0, pass: 0, fail: 0 }]),
      PAY(), S("money", "残業", "残業代 +6万円", 6), S("hobby", "趣味", "趣味を はじめる？（5万円）", 5), Q(3)], 2, 12, 22);
    link(last(jh), hsHard[0]); link(last(jh), hsPriv[0]); link(last(jh), hsPub[0]); link(last(jh), work1[0]);
    // ====== 大学受験 ======
    const ex2 = seq([EXAM("大学受験", "大学受験！ どこを 受ける？", [
      { l: "🏛️ 難関大学", base: -20, per: 7, cost: 40, pass: 0, fail: 3, fx: "uni", sub: "大学院にも すすみやすい" },
      { l: "🎓 私立大学", base: 25, per: 5, cost: 80, pass: 1, fail: 3, fx: "uni", sub: "学費は 高い。キャンパスライフ" },
      { l: "🛠️ 専門学校", base: 80, per: 3, cost: 40, pass: 2, fail: 3, fx: "senmon", sub: "手に 職を つける" },
      { l: "💼 就職する", base: 100, per: 0, cost: 0, pass: 4, fail: 4, fx: "work1", sub: "高校卒で はたらく" },
    ])], 0, 22, 22);
    for (const h of [hsHard, hsPriv, hsPub]) link(last(h), ex2[0]);
    STAGES.push([nodes.length, "大学・専門"]);
    const uniHard = seq([S("money", "学費", "学費 −20万円", -20), STUDY("講義", "講義 学力+1"), Q(5), S("skill", "ゼミ", "ゼミで 研究 スキル+1（−3万円）", 3),
      S("fun", "留学", "短期留学 たのしさ+3（−20万円）", [20, 3]), Q(5), STUDY("研究室", "研究室で 学力+2", 2), S("money", "奨学金", "奨学金 +20万円", 20), S("promo", "進級チェック", "進級チェック：あそびすぎて いると 留年（学費 −20万円・1回 休み）。退学も できる", 20),
      Q(5), STUDY("卒論", "卒業論文 学力+1"), S("money", "家庭教師", "家庭教師の バイト +12万円", 12), STUDY("学会", "学会で 発表 学力+1"), S("skill", "インターン", "インターン スキル+1（0万円）", 0)], -2, 23, 36);
    const uniPriv = seq([S("money", "学費", "私立の 学費 −40万円", -40), S("fun", "サークル", "サークル たのしさ+3（−5万円）", [5, 3]), Q(5), S("money", "バイト", "アルバイト +10万円", 10),
      S("hobby", "新しい 趣味", "新しい 趣味を はじめる？（5万円）", 5), Q(5), S("skill", "資格の 勉強", "資格の 勉強 スキル+1（−5万円）", 5), S("fun", "学園祭", "学園祭 たのしさ+2", [0, 2]), S("promo", "進級チェック", "進級チェック：あそびすぎて いると 留年（学費 −40万円・1回 休み）。退学も できる", 40),
      Q(5), STUDY("ゼミ", "ゼミ 学力+1"), S("casino", "カジノ", "大人の あそび… かけてみる？"), S("skill", "インターン", "インターン スキル+1（0万円）", 0), STUDY("卒論", "卒業論文 学力+1")], -1, 23, 36);
    const senmon = seq([S("money", "学費", "専門学校の 学費 −20万円", -20), S("skill", "実習", "実習 スキル+1（0万円）", 0), Q(5), S("skill", "実習", "実習 スキル+1（0万円）", 0),
      S("cert", "資格試験", "資格試験！ 合格すれば スキル+1・+10万円", 10), S("money", "バイト", "アルバイト +10万円", 10), Q(5), S("fun", "作品展", "作品展 たのしさ+2", [0, 2]),
      S("skill", "現場研修", "現場研修 スキル+1（0万円）", 0), Q(5), S("money", "コンテスト", "技能コンテスト入賞 +15万円", 15), S("promo", "進級チェック", "進級チェック：あそびすぎて いると 留年（学費 −20万円・1回 休み）。退学も できる", 20), S("hobby", "趣味", "趣味を はじめる？（5万円）", 5),
      S("cert", "資格試験", "資格試験！ 合格すれば スキル+1・+10万円", 10), S("skill", "インターン", "インターン スキル+1（0万円）", 0), Q(5), S("money", "就職祝い", "就職祝い +10万円", 10),
      S("fun", "卒業旅行", "卒業旅行 たのしさ+3（−10万円）", [10, 3]), S("skill", "実習", "仕上げの 実習 スキル+1（0万円）", 0), S("money", "親から", "親から おこづかい +5万円", 5), STUDY("復習", "復習 学力+1")], 0, 23, 43);
    const ronin = seq([STUDY("予備校", "浪人生活… 予備校で 学力+2（−10万円）", 2), Q(5), STUDY("自習", "自習室に こもる 学力+1"), S("money", "バイト", "アルバイト +5万円", 5), STUDY("模試", "模試 学力+1"),
      EXAM("再チャレンジ", "もう一度 大学受験！", [
        { l: "🏛️ 難関大学", base: -15, per: 7, cost: 40, pass: 0, fail: 3, fx: "uni" }, { l: "🎓 私立大学", base: 30, per: 5, cost: 80, pass: 1, fail: 3, fx: "uni" },
        { l: "🛠️ 専門学校", base: 85, per: 3, cost: 40, pass: 2, fail: 3, fx: "senmon" }, { l: "💼 就職する", base: 100, per: 0, cost: 0, pass: 3, fail: 3, fx: "work1" },
      ])], 1, 23, 28);
    const work2 = seq(Array.from({ length: 21 }, (_, k) => [
      PAY(), S("skill", "仕事を おぼえる", "仕事を おぼえる スキル+1（0万円）", 0), Q(5), S("money", "ボーナス", "ボーナス +5万円", 5), S("fun", "社員旅行", "社員旅行 たのしさ+2", [0, 2]),
      S("hobby", "趣味", "趣味を ふやす？（5万円）", 5), S("money", "残業", "残業代 +5万円", 5),
      EXAM("夜間大学", "夜間大学に かよう？（はたらきながら 大学卒に）", [{ l: "🌙 夜間大学に かよう", base: 0, per: 5, cost: 30, pass: 0, fail: 0, fx: "night_uni", need: 1, sub: "合格すると 大学卒に（高校卒が 必要）" }, { l: "このまま はたらく", base: 100, per: 0, cost: 0, pass: 0, fail: 0 }]),
      S("casino", "カジノ", "カジノで かけてみる？"), S("skill", "資格の 勉強", "資格の 勉強 スキル+1（−5万円）", 5), S("money", "ボーナス", "ボーナス +5万円", 5), Q(5), PAY(),
      S("skill", "リーダーに", "チームリーダーに スキル+1（0万円）", 0), S("money", "表彰", "社内表彰 +5万円", 5), S("fun", "ひとり旅", "ひとり旅 たのしさ+3（−10万円）", [10, 3]), Q(5),
      S("cert", "資格試験", "資格試験！ 合格すれば スキル+1・+10万円", 10), PAY(), S("money", "副業", "週末の 副業 +5万円", 5), S("skill", "転職の 準備", "転職の 準備 スキル+1（0万円）", 0),
    ][k]), 2, 23, 43);
    link(last(work1), work2[0]);
    const e2 = ex2[0];
    link(e2, uniHard[0]); link(e2, uniPriv[0]); link(e2, senmon[0]); link(e2, ronin[0]); link(e2, work2[0]);
    const rn = last(ronin);
    link(rn, at(uniHard, 29)); link(rn, at(uniPriv, 29)); link(rn, at(senmon, 29)); link(rn, at(work2, 29));
    // 進級チェックの 2つめの 行き先＝退学して はたらく 道へ（同じ くらいの 位置）
    for (const [lane, work] of [[hsHard, work1], [hsPriv, work1], [hsPub, work1], [uniHard, work2], [uniPriv, work2], [senmon, work2]])
      for (const id of lane) if (nodes[id].t === "promo") link(id, at(work, Math.min(nodes[last(work)].col, Math.round(nodes[id].col) + 1)));
    // ====== 大学院受験 ======
    const ex3 = seq([EXAM("大学院受験", "大学院に すすむ？（学力が 高いほど 受かりやすい。院卒は いい 仕事に つける）", [
      { l: "🔬 大学院を 受ける", base: -40, per: 5, cost: 60, pass: 0, fail: 1, fx: "grad", sub: "研究者・お医者さん などに なれる" },
      { l: "💼 就職活動を する", base: 100, per: 0, cost: 0, pass: 1, fail: 1 },
    ])], -1, 37, 37);
    link(last(uniHard), ex3[0]); link(last(uniPriv), ex3[0]);
    const grad = seq([STUDY("研究", "研究 学力+2", 2), S("money", "TA", "TA（授業の 手伝い） +10万円", 10), S("fun", "国際学会", "国際学会 たのしさ+3（−10万円）", [10, 3]), S("skill", "論文", "論文が のる スキル+2（0万円）", 0), Q(8), STUDY("修了", "修士論文 学力+1")], -2, 38, 43);
    const shukatsu = seq([S("skill", "インターン", "インターン スキル+1（0万円）", 0), S("money", "内定祝い", "内定祝い +5万円", 5), Q(8), S("fun", "卒業旅行", "卒業旅行 たのしさ+3（−15万円）", [15, 3]), S("money", "バイト", "アルバイト +10万円", 10), STUDY("卒業", "卒業 学力+1")], -1, 38, 43);
    link(ex3[0], grad[0]); link(ex3[0], shukatsu[0]);
    // ====== 社会人 ======
    STAGES.push([nodes.length, "社会人"]);
    const c1 = seq([
      S("job", "しごと", "しごとを えらぶ（学歴や スキルで えらべる しごとが かわる）", null, true), PAY(),
      S("skill", "スキルアップ", "スキルアップ講座 スキル+1（−8万円）", 8), S("money", "ボーナス", "ボーナス +20万円", 20), Q(10),
      S("change", "転職の 機会", "転職の 機会：ほかの しごとに うつる？"),
      EXAM("社会人大学院", "はたらきながら 大学院へ？（社会人入試）", [{ l: "🔬 受ける", base: -30, per: 3, sper: 4, cost: 50, pass: 0, fail: 0, fx: "pro_grad", need: 3, sub: "合格すると 院卒・給料 +10万円（大学卒が 必要）" }, { l: "受けない", base: 100, per: 0, cost: 0, pass: 0, fail: 0 }]),
      S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）"),
      FORK("はたらき方", "はたらき方を えらぶ", [
        { l: "🏢 会社で がんばる", sub: "昇進も ある" }, { l: "🏛️ 公務員に なる", sub: "給料は ふつう。とても あんてい", fx: "civil" },
        { l: "🧑‍💻 独立する（フリーランス）", sub: "給料は 7わりに。でも 大きな 仕事が くる", fx: "free" }]),
    ], 0, 44, 52);
    for (const b of [grad, shukatsu, senmon, work2]) link(last(b), c1[0]);
    const corp = seq([PAY(), S("skill", "研修", "会社の 研修 スキル+1（0万円）", 0), S("promote", "昇進", "昇進！ 給料 +8万円", 8), S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）"),
      FORK("会社での 道", "会社での 道を えらぶ", [{ l: "👔 管理職コース", sub: "昇進が はやい。ちょっと たいへん" }, { l: "🔧 スペシャリスト", sub: "スキルを みがいて 引きぬきも" }])], -1, 53, 57);
    const mgr = seq([S("mgr", "課長に 昇進", "課長に 昇進！ 給料 +10万円（いそがしくて たのしさ−1）", 10), S("money", "接待", "接待で 出費 −10万円", -10),
      S("allget", "部下から", "部下から お祝い：みんなから 2万円ずつ", 2), S("mgr", "部長に 昇進", "部長に 昇進！ 給料 +15万円（たのしさ−1）", 15), PAY(), S("mgr", "役員に", "役員に 抜てき！ 給料 +20万円（たのしさ−1）", 20)], -2, 58, 63);
    const spec = seq([S("skill", "専門の 勉強", "専門の 勉強 スキル+1（−10万円）", 10), S("cert", "資格に 挑戦", "資格に 挑戦！ 合格すれば 給料 +12万円", 12),
      S("offer", "引きぬき", "ヘッドハンティング！（スキル3いじょうで 声が かかる）"), Q(10), PAY(), S("cert", "上級資格", "上級資格に 挑戦！ 合格すれば 給料 +15万円", 15)], -1, 58, 63);
    const civil = seq([PAY(), S("money", "安定ボーナス", "安定の ボーナス +15万円", 15), Q(10), S("fun", "地域の おまつり", "地域の おまつりを 手伝う たのしさ+2", [0, 2]), S("skill", "研修", "研修 スキル+1（0万円）", 0),
      PAY(), S("promote", "昇格", "昇格！ 給料 +6万円", 6), S("money", "異動", "異動で 引っこし −5万円", -5), Q(10), S("money", "安定ボーナス", "安定の ボーナス +15万円", 15), PAY()], 0, 53, 63);
    const free = seq([S("freework", "大口案件", "はじめての 大口案件！ 収入が 入る", 30), S("skill", "独学", "独学で スキル+1（−5万円）", 5), Q(10),
      S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）"),
      FORK("フリーの 道", "フリーランスの 道を えらぶ", [{ l: "🚀 会社を おこす", sub: "大もうけ か 大そん！", fx: "ceo" }, { l: "🌿 マイペースに", sub: "好きな 仕事で たのしく" }])], 1, 53, 57);
    const startup = seq([S("adv", "起業", "会社を おこす！ どうなる？"), S("invest", "出資を 受ける", "投資を する？"), S("money", "資金ぐり", "資金ぐりが たいへん −30万円", -30),
      S("adv", "大型契約", "大型契約に 挑戦！ どうなる？"), S("freework", "売上", "売上が 入る", 40), S("adv", "上場？", "会社を 上場させる？ どうなる？")], 2, 58, 63);
    const mypace = seq([S("freework", "依頼", "知り合いから 依頼", 20), S("fun", "好きな 仕事", "好きな 仕事で たのしさ+3", [0, 3]), S("hobby", "趣味", "趣味を ふやす？（8万円）", 8), Q(10),
      S("freework", "リピーター", "リピーターの 依頼", 25), S("fun", "旅しながら", "旅を しながら 仕事 たのしさ+3（−10万円）", [10, 3])], 1, 58, 63);
    link(last(c1), corp[0]); link(last(c1), civil[0]); link(last(c1), free[0]);
    link(last(corp), mgr[0]); link(last(corp), spec[0]); link(last(free), startup[0]); link(last(free), mypace[0]);
    // ====== 家族 ======
    STAGES.push([nodes.length, "家族"]);
    const a2 = seq([
      S("marry", "結婚？", "すてきな 出会い。結婚する？", null, true), PAY(), S("baby", "家族が ふえる", "家族が ふえた！（結婚して いれば 子ども、まだなら ペット）"),
      S("money", "車を 買う", "車を 買う −20万円", -20), S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）"),
      S("house", "家を 買う", "家を 買う？（給料に あわせて ローンが 組める）", null, true), S("offer", "引きぬき", "ヘッドハンティング！（スキル3いじょうで 声が かかる）"), PAY(),
      S("baby", "家族が ふえる", "家族が ふえた！"), S("change", "転職の 機会", "転職の 機会：ほかの しごとに うつる？"),
      S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）"), Q(10), S("allpay", "おごる", "みんなに ごはんを おごる：みんなに 3万円ずつ", 3),
      FORK("たのしみ方", "人生の たのしみ方を えらぶ", [{ l: "🛤️ 安全な 道", sub: "こつこつ ためる" }, { l: "🎨 趣味に 生きる", sub: "たのしさ たっぷり" }, { l: "🌋 冒険の 道", sub: "大もうけ か 大そん" }]),
    ], 0, 64, 77);
    for (const b of [mgr, spec, civil, startup, mypace]) link(last(b), a2[0]);
    const safe = seq([PAY(), S("money", "積み立て", "こつこつ 積み立て +20万円", 20), Q(10), S("money", "歯医者", "歯医者さん −10万円", -10),
      S("hbonus", "趣味の 大会", "趣味の 大会！ 趣味 1つに つき +10万円", 10), S("cert", "資格に 挑戦", "資格に 挑戦！ 合格すれば 給料 +10万円", 10), Q(10), PAY()], -1, 78, 85);
    const hobbyL = seq([S("hobby", "趣味", "趣味を ふやす？（10万円）", 10), S("fun", "発表会", "発表会 たのしさ+3", [0, 3]), S("hbonus", "趣味の 大会", "趣味の 大会！ 趣味 1つに つき +15万円", 15), Q(10),
      S("fun", "仲間と 旅行", "趣味の 仲間と 旅行 たのしさ+3（−15万円）", [15, 3]), S("hobby", "趣味", "趣味を ふやす？（10万円）", 10), S("freework", "趣味が 仕事に", "趣味が 仕事に なった！", 20), PAY()], 0, 78, 85);
    const adv0 = seq([S("casino", "カジノ", "大きな カジノ！"), S("horse", "競馬場", "競馬場：どの 馬に かける？"),
      FORK("冒険の 道", "冒険の 道を えらぶ", [{ l: "💹 投資家に なる", sub: "投資で ふやす" }, { l: "🎰 勝負師に なる", sub: "かけごとで 勝負" }])], 1, 78, 80);
    const investor = seq([S("invest", "投資", "投資を する？"), S("money", "配当", "配当金 +30万円", 30), S("money", "暴落", "株が 暴落… −40万円", -40), S("invest", "投資", "投資を する？")], 2, 82, 85);
    const gambler = seq([S("casino", "カジノ", "カジノで 大勝負？"), S("lottery", "宝くじ", "宝くじを 買う？"), S("horse", "競馬場", "競馬場：どの 馬に かける？"), S("casino", "カジノ", "カジノで 大勝負？")], 1, 82, 85);
    link(last(a2), safe[0]); link(last(a2), hobbyL[0]); link(last(a2), adv0[0]); link(last(adv0), investor[0]); link(last(adv0), gambler[0]);
    // ====== 円熟期 ======
    STAGES.push([nodes.length, "円熟期"]);
    const KEIKI = () => S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）");
    const late = seq([
      PAY(), Q(15), S("baby", "家族が ふえる", "家族が ふえた！"),
      S("hbonus", "趣味の 大会", "趣味の 大会！ 趣味 1つに つき +15万円", 15), KEIKI(),
      S("promote", "昇進", "昇進！ 給料 +15万円", 15), S("kids", "学費", "子どもの 学費：子ども 1人に つき −20万円", 20), Q(15),
      EXAM("学び直し", "大学院で 学び直す？", [{ l: "🔬 受ける", base: -25, per: 3, sper: 4, cost: 50, pass: 0, fail: 0, fx: "pro_grad", need: 3, sub: "合格すると 院卒・給料 +10万円（大学卒が 必要）" }, { l: "受けない", base: 100, per: 0, cost: 0, pass: 0, fail: 0 }]),
      S("change", "最後の 転職", "定年前の 転職の 機会：うつる？"), KEIKI(), PAY(),
      S("retire", "退職金", "退職金：給料の 3回分 もらう"),
      FORK("人生の 後半", "人生の 後半を どう すごす？（この 先は どんどん 分かれて、いろんな ゴールが ある）", [
        { l: "🏙️ まだまだ 活躍する", sub: "その 先に 大富豪・社長室・スター・名誉博士" }, { l: "🌾 自分らしく くらす", sub: "その 先に 大家族・町の名人・南の島・世界の旅人" }]),
    ], 0, 86, 99);
    for (const b of [safe, hobbyL, investor, gambler]) link(last(b), late[0]);
    STAGES.push([nodes.length, "ゴールへの 道"]);
    const gfork = (l, a, b) => FORK(l, `${l}：どっちの ゴールを めざす？`, [a, b].map(k => ({ l: `${GOALS[k].e} ${GOALS[k].n}`, sub: GOALS[k].x, goal: k })));
    // 1だんめ（2本）
    const L1a = seq([S("money", "再雇用", "再雇用で はたらく +40万円", 40), S("casino", "カジノ", "カジノで かけてみる？"), S("skill", "講師に", "講師として 教える スキル+1（0万円）", 0), Q(15), S("money", "年金", "年金 +40万円", 40),
      FORK("活躍の しかた", "活躍の しかたを えらぶ", [{ l: "💼 ビジネスで", sub: "大富豪の丘・社長室" }, { l: "🎤 名声で", sub: "スターの殿堂・名誉博士" }])], -2, 100, 105);
    const L1b = seq([S("fun", "畑しごと", "畑しごと たのしさ+3（−5万円）", [5, 3]), S("money", "大豊作", "野菜が 大豊作 +20万円", 20), S("baby", "家族が ふえる", "家族が ふえた！"), Q(15), S("money", "年金", "年金 +40万円", 40),
      FORK("くらし方", "くらし方を えらぶ", [{ l: "👨‍👩‍👧 家族・地域と", sub: "大家族の家・町の名人" }, { l: "🌍 冒険の 旅へ", sub: "南の島・世界の旅人" }])], 2, 100, 105);
    link(last(late), L1a[0]); link(last(late), L1b[0]);
    // 2だんめ（4本）
    const L2 = [
      [L1a, -3, [S("invest", "投資", "投資を する？"), S("money", "不動産", "不動産収入 +30万円", 30), S("keiki", "景気の 波", "景気の 波：好景気なら 昇給・ボーナス、不景気なら 減給や 倒産も…（公務員は あんしん）"), Q(15), gfork("ビジネスの 頂上", "rich", "boss")]],
      [L1a, -1, [S("fun", "テレビ出演", "テレビに 出演！ たのしさ+3", [0, 3]), S("hobby", "趣味", "趣味を ふやす？（10万円）", 10), STUDY("本を 書く", "本を 書く 学力+1"), Q(15), gfork("名声の 頂上", "star", "dr")]],
      [L1b, 1, [S("baby", "孫が 生まれる", "家族が ふえた！"), S("allget", "家族の 集まり", "家族の 集まり：みんなから 3万円ずつ", 3), S("hobby", "地域の サークル", "地域の サークルに 入る？（5万円）", 5), Q(15), gfork("ふるさとの 道", "family", "master")]],
      [L1b, 3, [S("fun", "船旅", "船旅 たのしさ+4（−20万円）", [20, 4]), S("lottery", "宝くじ", "宝くじを 買う？"), S("fun", "山のぼり", "山のぼり たのしさ+3（−5万円）", [5, 3]), Q(15), gfork("旅の 道", "island", "travel")]],
    ].map(([from, lane, list]) => { const ids = seq(list, lane, 106, 110); link(last(from), ids[0]); return ids; });
    // 3だんめ（8本）→ ゴール
    STAGES.push([nodes.length, "ゴール"]);
    const L3 = [
      ["rich", -3.5, [S("money", "株が 大当たり", "株が 大当たり +50万円", 50), S("casino", "VIPカジノ", "VIPカジノで 大勝負？"), Q(20)]],
      ["boss", -2.5, [S("promote", "会長に", "会長に しゅうにん！ 給料 +20万円", 20), S("allpay", "社員に ごちそう", "みんなに ごちそう：みんなに 5万円ずつ", 5), Q(20)]],
      ["star", -1.5, [S("fun", "コンサート", "大ホールで コンサート たのしさ+4", [0, 4]), S("money", "グッズが 売れる", "グッズが 売れた +30万円", 30), Q(20)]],
      ["dr", -0.5, [STUDY("研究", "研究を つづける 学力+2", 2), S("skill", "講演", "世界で 講演 スキル+1（0万円）", 0), Q(20)]],
      ["family", 0.5, [S("baby", "ひ孫", "家族が ふえた！"), S("fun", "家族旅行", "家族旅行 たのしさ+3（−15万円）", [15, 3]), Q(20)]],
      ["master", 1.5, [S("hbonus", "名人戦", "名人戦！ 趣味 1つに つき +15万円", 15), S("fun", "弟子が できる", "弟子が できた たのしさ+3", [0, 3]), Q(20)]],
      ["island", 2.5, [S("fun", "海で のんびり", "海で のんびり たのしさ+3", [0, 3]), S("money", "島の カフェ", "島で カフェを ひらく +20万円", 20), Q(20)]],
      ["travel", 3.5, [S("fun", "世界一周", "世界一周 たのしさ+6（−60万円）", [60, 6]), S("money", "旅行記が 本に", "旅行記が 本に なった +30万円", 30), Q(20)]],
    ].map(([g, lane, list], k) => {
      const ids = seq([...list, S("goal", GOALS[g].n, GOALS[g].x, g, true)], lane, 111, 114);
      link(last(L2[k >> 1]), ids[0]);
      return ids;
    });
    return nodes;
  }
  const BOARD = build();
  const ICON = { start: "🚩", money: "💰", quiz: "📝", hobby: "🎨", fun: "🎡", allget: "🎁", allpay: "🍽️", lottery: "🎟️", fork: "🔀", job: "💼", pay: "💴", marry: "💍",
                 baby: "👶", horse: "🏇", house: "🏠", promote: "📈", casino: "🎰", invest: "📊", adv: "🚀", hbonus: "🏆", kids: "🎒", retire: "🎉", goal: "🏁",
                 skill: "🛠️", promo: "🎒", keiki: "📉", cert: "📜", offer: "🤝", change: "🔁", freework: "💻", mgr: "👔", study: "📚", juku: "✏️", exam: "📝", auto: "🧭" };
  const goalIcon = nd => nd.t === "goal" ? GOALS[nd.v].e : ICON[nd.t];

  // 決まった 乱数：手の 番号 mi と salt から 0〜1
  const rnd = (seed, mi, salt = 0) => rng((seed + mi * 7919 + salt * 104729) >>> 0)();
  const yen = v => (v < 0 ? "−" : "") + Math.abs(Math.round(v)) + "万円";
  const passRate = (o, me) => Math.max(o.base >= 100 ? 100 : 5, Math.min(o.base >= 100 ? 100 : 95, Math.round(o.base + o.per * me.study + (o.sper || 0) * me.skill)));

  // ---------------------------------------------------------------- ルール（手を はじめから 並べなおす）
  function lifeState(room) {
    const players = room.players.map(p => p.name), n = players.length, seed = room.seed || 1;
    const info = Object.fromEntries(room.players.map(p => [p.name, p]));
    const used = new Set(Object.values(room.chars || {}).map(Number));
    const freeChars = Array.from({ length: 10 }, (_, i) => i).filter(i => !used.has(i));
    const P = {};
    players.forEach((p, k) => {
      const c = (room.chars || {})[p];
      P[p] = { name: p, chr: c !== undefined ? +c : freeChars.length ? freeChars.shift() : k, pos: 0, money: 10, sal: 0, job: null, edu: 0, study: 0, skill: 0,
               free: false, civil: false, ceo: false, mgr: 0, married: false, kids: 0, pets: 0, house: -1, loan: 0, repay: 0, hobbies: [], fun: 0, play: 0, skip: 0, repeat: 0,
               branch: {}, done: false, place: 0, goal: "", age: info[p].age, cpu: !!info[p].cpu, bonus: 0 };
    });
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
    const econAt = () => { const idx = Math.floor(spins / Math.max(1, n) / 3); if (!idx) return ECON[1]; const r = rnd(seed, idx, 77); return r < 0.33 ? ECON[0] : r < 0.66 ? ECON[1] : ECON[2]; };
    const usedQ = new Set();
    const quizFor = (p, mi) => {
      const age = P[p].cpu ? 10 : P[p].age;
      const qz = window.LIFE_QUIZ_MAKE(age, rng((seed + mi * 7919 + 555) >>> 0), usedQ);
      usedQ.add(qz.key);
      return qz;
    };
    const jobName = me => (me.free ? "フリーランスの " : me.civil ? "公務員の " : "") + me.job.n;
    const pickJobs = (mi, salt, pool, k) => pool.map((_, i) => i).sort((a, b) => rnd(seed, mi, salt + a) - rnd(seed, mi, salt + b)).slice(0, k).map(i => pool[i]);
    const salFor = (me, j) => Math.round((j.s + (me.edu >= 4 ? 12 : me.edu === 3 ? 5 : me.edu === 2 ? 2 : 0) + me.skill * 2) * (me.free ? 0.7 : me.civil ? 0.9 : 1));
    const loanLimit = me => me.job ? me.sal * LOAN_X : 0;
    function land(p, node, mi, out) {
      const me = P[p], v = node.v;
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      const say = t => { out.msg = (out.msg ? out.msg + "／" : "") + t; };
      switch (node.t) {
        case "money": add(p, v); say(node.x); break;
        case "fun": if (v[0]) add(p, -v[0]); me.fun += v[1]; say(node.x);
          if (!me.job && v[1] >= 3) { me.play++; say(`たのしすぎて あそび+1（あそび ${me.play}）`); } break;
        case "promo": {
          // 進級チェック：あそびが 学力より 多すぎると 留年
          // あそびが 学力の 半分より 多いと 留年の きけん（多いほど 高い）
          const over = me.play - me.study / 2, risk = Math.min(0.8, over * 0.3);
          if (over <= 0 || rnd(seed, mi, 41) >= risk) { say(`進級できた！（学力 ${me.study}・あそび ${me.play}）`); me.play = Math.max(0, me.play - 2); break; }
          pend = { kind: "ryunen", p, node: node.id, opts: [{ l: "📚 留年して つづける", sub: `学費 −${v}万円・1回 休み` }, { l: "🚪 退学して はたらく", sub: "学校を やめて しごとを はじめる" }] };
          say(`あそびすぎて 留年… （学力 ${me.study}・あそび ${me.play}・留年の きけん ${Math.round(risk * 100)}%）`); return true;
        }
        case "keiki": {
          const ec = econAt();
          if (!me.job) { add(p, ec.k === "up" ? 3 : 0); say(`いまは ${ec.e}${ec.n}。まだ はたらいて いないので ${ec.k === "up" ? "おこづかい +3万円" : "えいきょう なし"}`); break; }
          if (me.civil) { add(p, 5); say(`${ec.e}${ec.n}。公務員は あんてい：ボーナス +5万円`); break; }
          if (ec.k === "up") { if (me.free) { add(p, 40); say(`${ec.e}好景気！ 仕事が どんどん くる +40万円`); } else { me.sal += 5; add(p, 20); say(`${ec.e}好景気！ 昇給 +5万円（給料 ${me.sal}万円）・ボーナス +20万円`); } break; }
          if (ec.k === "flat") { add(p, 5); say(`${ec.e}景気は ふつう。ボーナス +5万円`); break; }
          // 不景気
          if (me.free) { add(p, -20); say(`${ec.e}不景気… 仕事が へった −20万円`); break; }
          if (rnd(seed, mi, 31) < (me.ceo ? 0.35 : 0.25)) {
            const jobs = pickJobs(mi, 90, poolFor(me.edu).filter(j => j.n !== me.job.n), 3);
            pend = { kind: "rehire", p, node: node.id, opts: jobs.map(j => { const s2 = Math.round(salFor(me, j) * 0.85); return { l: `${j.e} ${j.n}`, sub: `給料 ${s2}万円（再就職は ちょっと 下がる）`, job: j, s: s2 }; }) };
            say(`${ec.e}不景気で 会社が 倒産… あたらしい しごとを さがそう`); return true;
          }
          me.sal = Math.max(8, Math.round(me.sal * 0.9)); say(`${ec.e}不景気… 減給（給料 ${me.sal}万円）`); break;
        }
        case "study": me.study += v; say(`${node.x}・止まって ボーナス（通った 分も あわせて 学力 ${me.study}）`); break;
        case "allget": for (const q of others(p)) { add(q, -v); add(p, v); } say(node.x); break;
        case "allpay": for (const q of others(p)) { add(q, v); add(p, -v); } say(node.x); break;
        case "promote": case "mgr":
          if (me.job) { me.sal += v; if (node.t === "mgr") { me.fun = Math.max(0, me.fun - 1); me.mgr++; } say(node.x + `（給料 ${me.sal}万円）`); }
          else { add(p, v); say(`まだ しごとが ないので おこづかい +${v}万円`); }
          break;
        case "hbonus": { const k = me.hobbies.length; add(p, k * v); say(k ? `${node.l}！ 趣味 ${k}つで +${k * v}万円` : `${node.l}… 趣味が ないので なにも なし`); break; }
        case "kids": { const k = me.kids; if (k) add(p, -k * v); say(k ? `子どもの 学費 ${k}人分 −${k * v}万円` : "学費… 子どもが いないので なし"); break; }
        case "retire": add(p, me.sal * 3); say(`退職金 +${me.sal * 3}万円`); break;
        case "skill": if (v) add(p, -v); me.skill += node.x.includes("スキル+2") ? 2 : 1; say(`${node.l}！ スキル アップ（スキル ${me.skill}）`); break;
        case "cert": {
          const ok = rnd(seed, mi, 7) < 0.3 + me.skill * 0.08 + me.study * 0.03;
          if (ok) { me.skill++; if (me.job) { me.sal += v; say(`${node.l} 合格！ 給料 +${v}万円（給料 ${me.sal}万円）`); } else { add(p, v); say(`${node.l} 合格！ +${v}万円`); } }
          else { add(p, -5); say(`${node.l}は 不合格… 受験料 −5万円（スキルを みがくと 合格しやすい）`); }
          break;
        }
        case "freework": { const d = Math.round((v * (me.free ? 1.6 : 0.6) + me.skill * 4 + rnd(seed, mi, 8) * 15) * econAt().m); add(p, d); say(`${node.l}：+${d}万円${me.free ? "（フリーランスは 多め）" : ""}`); break; }
        case "baby":
          if (me.married) { me.kids++; for (const q of others(p)) { add(q, -3); add(p, 3); } say(`赤ちゃんが 生まれた！ みんなから お祝い 3万円ずつ（子ども ${me.kids}人）`); }
          else { me.pets++; me.fun += 2; say("ペットを 家族に むかえた！ たのしさ+2"); }
          break;
        case "pay": say(me.sal ? "給料日！" : "給料日… まだ しごとが ないので なし"); break;
        case "adv": { const r = Math.floor(rnd(seed, mi, 3) * 10) + 1 + Math.min(2, Math.floor(me.skill / 2)), d = r <= 4 ? -50 : r <= 8 ? 60 : 200; add(p, d); say(`${node.l}！ ルーレット ${r} → ${d > 0 ? "大成功" : "失敗"} ${d > 0 ? "+" : ""}${yen(d)}`); out.roll2 = r; break; }
        case "offer":
          if (!me.job || me.skill < 3) { say(me.job ? `声は かからなかった…（スキル ${me.skill}／3いじょう 必要）` : "まだ しごとが ないので 声は かからない"); break; }
          { const jobs = pickJobs(mi, 60, poolFor(Math.max(me.edu, 3)).filter(j => j.n !== me.job.n), 2);
            const boost = 8 + me.skill * 2;
            pend = { kind: "offer", p, node: node.id, opts: [...jobs.map(j => { const s = Math.max(salFor(me, j), me.sal) + boost; return { l: `${j.e} ${j.n} に うつる`, sub: `給料 ${s}万円（いい 条件！）`, job: j, s }; }), { l: "いまの しごとを つづける", sub: `給料 ${me.sal}万円` }] };
            say(`スキル ${me.skill} が みとめられて 引きぬきの 話が きた！`); return true; }
        case "start": case "goal": case "auto": break;
        default: {
          let opts = [], kind = node.t;
          if (kind === "job") {
            const jobs = pickJobs(mi, 20, poolFor(me.edu), 3).sort((a, b) => b.s - a.s);
            opts = jobs.map(j => ({ l: `${j.e} ${j.n}`, sub: `給料 ${salFor(me, j)}万円`, job: j, s: salFor(me, j) }));
          } else if (kind === "change") {
            if (!me.job) { say("まだ しごとが ないので 転職は なし"); return false; }
            const jobs = pickJobs(mi, 80, poolFor(me.edu).filter(j => j.n !== me.job.n), 3);
            opts = [...jobs.map(j => { const s = salFor(me, j); return { l: `${j.e} ${j.n}`, sub: `給料 ${s}万円${s > me.sal ? "（アップ）" : "（ダウン）"}`, job: j, s }; }), { l: "いまの しごとを つづける", sub: `給料 ${me.sal}万円` }];
          } else if (kind === "exam") {
            opts = v.map(o => { const r = passRate(o, me), dis = (o.need || 0) > me.edu;
              return { ...o, rate: r, dis, sub: dis ? `${EDU[o.need]}が 必要です` : (o.base >= 100 ? "" : `合格率 ${r}%（学力 ${me.study}）・`) + (o.cost ? `合格したら ${o.cost}万円（落ちたら ${Math.ceil(o.cost / 4)}万円）・` : "") + (o.sub || "") }; });
          } else if (kind === "juku") opts = [{ l: `✏️ かよう（${v}万円）`, sub: "学力+2", j: 1 }, { l: "かよわない" }];
          else if (kind === "marry") opts = [{ l: "💍 結婚する", sub: "式 −20万円・みんなから 5万円ずつ・たのしさ+5" }, { l: "🙂 まだ しない" }];
          else if (kind === "house") {
            const lim = loanLimit(me), can = Math.max(0, me.money) + lim;
            opts = [...HOUSES.map((h, i) => { const loan = Math.max(0, h.p - Math.max(0, me.money)); const ok = h.p <= can && !(me.house >= 0);
              return { l: `${h.e} ${h.n}`, sub: ok ? `${h.p}万円` + (loan ? `（ローン ${loan}万円 → 給料日に ${Math.ceil(loan * LOAN_RATE / LOAN_TIMES)}万円ずつ 返す）` : "（現金で 買える）") : `${h.p}万円・借りられる 上限を こえています`, i, dis: !ok }; }),
              { l: "買わない", sub: me.job ? `借りられる 上限 ${lim}万円（給料×${LOAN_X}）` : "しごとが ないと ローンは 組めない" }];
          } else if (kind === "hobby") {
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
    // r マス すすむ。給料日は 通っても もらえる（ローンも ここで 返す）。自動の 分かれ道は そのまま、えらぶ 分かれ道・止まる マスで 止まる
    function walk(p, r, out) {
      const me = P[p];
      let cur = me.pos, left = r;
      while (left > 0) {
        const nd = BOARD[cur];
        if (nd.next.length > 1 && me.branch[cur] === undefined && nd.t === "promo") me.branch[cur] = 0;
        if (nd.next.length > 1 && me.branch[cur] === undefined) {
          if (nd.t !== "auto") break;
          me.goal = goalOf(me); me.branch[cur] = nd.v.indexOf(me.goal);
        }
        const nx = nd.next.length > 1 ? nd.next[me.branch[cur]] : nd.next[0];
        if (nx === undefined) break;
        cur = nx; left--; out.path.push(cur);
        if (BOARD[cur].t === "study") { me.study++; out.studied = (out.studied || 0) + 1; }
        if (!me.job && ["fun", "hobby", "lottery", "casino"].includes(BOARD[cur].t)) { me.play++; out.played = (out.played || 0) + 1; }
        if (BOARD[cur].t === "pay" && me.sal) {
          const got = me.civil ? me.sal : Math.round(me.sal * econAt().m);
          me.money += got; out.delta[p] = (out.delta[p] || 0) + got; out.paid = (out.paid || 0) + got;
          if (me.loan > 0) { const r2 = Math.min(me.loan, me.repay); me.loan -= r2; me.money -= r2; out.delta[p] -= r2; out.repaid = (out.repaid || 0) + r2; }
        }
        if (BOARD[cur].stop) break;
      }
      me.pos = cur;
      return { at: cur, remain: left };
    }
    function arrive(p, res, mi, out) {
      const me = P[p], node = BOARD[res.at];
      if (out.paid) out.msg = (out.msg ? out.msg + "／" : "") + `給料日 +${out.paid}万円` + (out.repaid ? `（ローン −${out.repaid}万円）` : "");
      if (out.studied && BOARD[res.at].t !== "study") out.msg = (out.msg ? out.msg + "／" : "") + `勉強マスを 通って 学力+${out.studied}`;
      if (out.played) out.msg = (out.msg ? out.msg + "／" : "") + `あそびマスを 通って あそび+${out.played}`;
      if (node.t === "fork") {
        pend = { kind: "fork", p, node: node.id, remain: res.remain, opts: node.v.map(o => o.goal ? { ...o, sub: `${o.sub}（${goalPreview(me, o.goal)}）` } : { ...o }) };
        out.msg = (out.msg ? out.msg + "／" : "") + `分かれ道！ ${node.x}` + (res.remain ? `（のこり ${res.remain}マス）` : "");
        return false;
      }
      if (node.t === "goal") {
        const g = node.v, G = GOALS[g], r = G.b(me), ob = GOAL_BONUS[order.length] || 0;
        order.push(p); me.done = true; me.place = order.length; me.goal = g;
        me.bonus = r.m + ob; me.fun += r.f; me.money += me.bonus; out.delta[p] = (out.delta[p] || 0) + me.bonus;
        out.msg = (out.msg ? out.msg + "／" : "") + `${G.e} ${G.n} に ゴール！ ${order.length}ばんめ（ゴール ボーナス +${r.m}万円${r.f ? `・たのしさ+${r.f}` : ""}・ゴール順 +${ob}万円）`;
        return true;
      }
      return !land(p, node, mi, out);
    }
    function choose(p, i, mi, out) {
      const me = P[p], k = pend.kind, o = pend.opts[i], node = BOARD[pend.node];
      const add = (who, d) => { P[who].money += d; out.delta[who] = (out.delta[who] || 0) + d; };
      const spin = salt => Math.floor(rnd(seed, mi, salt) * 10) + 1;
      if (k === "job") { me.job = o.job; me.sal = o.s; out.msg = `${o.job.e} ${jobName(me)} に なった！ 給料 ${me.sal}万円`; }
      else if (k === "rehire") { me.job = o.job; me.sal = o.s; out.msg = `${o.job.e} ${jobName(me)} に 再就職！ 給料 ${me.sal}万円`; }
      else if (k === "ryunen") {
        if (i === 0) { add(p, -node.v); me.skip = 1; me.repeat++; me.play = 0; out.msg = `留年… 学費 −${node.v}万円・1回 休み（あそびは リセット）`; }
        else {
          me.branch[node.id] = 1; me.play = 0;
          const uni = node.lane !== undefined && BOARD.findIndex(x => x.l === "大学受験") < node.id;
          me.job = J(uni ? "新人" : "見習い", 0, "🔰"); me.sal = uni ? 13 : 9;
          out.msg = `退学して はたらく ことに した（${uni ? "新人" : "見習い"}・給料 ${me.sal}万円）`;
        }
      }
      else if (k === "change" || k === "offer") {
        if (o.job) { me.job = o.job; me.sal = o.s; out.msg = `${k === "offer" ? "引きぬかれて " : "転職して "}${o.job.e} ${jobName(me)} に！ 給料 ${me.sal}万円`; }
        else out.msg = "いまの しごとを つづける";
      } else if (k === "juku") {
        if (o.j) { add(p, -node.v); me.study += 2; out.msg = `塾で がんばった！ 学力+2（学力 ${me.study}）`; } else out.msg = "塾には かよわない";
      } else if (k === "marry") {
        if (i === 0) { me.married = true; me.fun += 5; add(p, -20); for (const q of others(p)) { add(q, -5); add(p, 5); } out.msg = "結婚！ おめでとう！ みんなから お祝い 5万円ずつ"; }
        else out.msg = "まだ 結婚は しない。自分の ペースで！";
      } else if (k === "house") {
        if (o.i !== undefined && !o.dis) {
          const h = HOUSES[o.i], cash = Math.min(h.p, Math.max(0, me.money)), loan = h.p - cash;
          me.house = o.i; add(p, -cash);
          if (loan > 0) { me.loan += Math.ceil(loan * LOAN_RATE); me.repay = Math.ceil(me.loan / LOAN_TIMES); }
          out.msg = `${h.e} ${h.n} を 買った！` + (loan ? `（ローン ${loan}万円・給料日に ${me.repay}万円ずつ 返す）` : "");
        } else out.msg = "家は 買わない";
      } else if (k === "hobby") {
        if (o.h !== undefined) { me.hobbies.push(o.h); me.fun += 2; add(p, -node.v); out.msg = `趣味 ${HOBBIES[o.h].e} ${HOBBIES[o.h].n} を はじめた！ たのしさ+2`; if (!me.job) { me.play++; out.msg += "（あそび+1）"; } }
        else out.msg = "今回は やめておく";
      } else if (k === "casino" || k === "lottery") {
        if (!o.b) out.msg = "かけない";
        else {
          const r = spin(1), mul = k === "casino" ? (r <= 5 ? 0 : r <= 8 ? 2 : r === 9 ? 3 : 5) : (r <= 6 ? 0 : r <= 9 ? 2 : 5);
          add(p, o.b * mul - o.b); out.roll2 = r; if (!me.job) me.play++;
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
        if (i === pend.ans) { add(p, pend.reward); me.study++; out.msg = `せいかい！ +${pend.reward}万円・学力+1`; out.ok = true; }
        else { out.msg = `ざんねん… 答えは「${pend.opts[pend.ans].l}」`; out.ok = false; }
        out.pub = out.ok ? `クイズに せいかい！ +${pend.reward}万円` : "クイズは ざんねん…";
        out.q = pend.q;
      }
      pend = null;
    }
    // 受験：合格率で 合否 → 行き先（分かれ道）を きめる
    function exam(p, i, mi, out) {
      const me = P[p], o = pend.opts[i], node = BOARD[pend.node];
      const rate = o.rate, r = rnd(seed, mi, 9) * 100, ok = r < rate;
      const cost = ok ? o.cost : Math.ceil(o.cost / 4);                      // 落ちたら 受験料だけ
      if (cost) { me.money -= cost; out.delta[p] = (out.delta[p] || 0) - cost; }
      me.branch[node.id] = ok ? o.pass : o.fail;
      const fx = ok ? o.fx : null;
      if (fx === "hs" || fx === "night_hs") me.edu = Math.max(me.edu, 1);
      if (fx === "senmon") me.edu = Math.max(me.edu, 2);
      if (fx === "uni" || fx === "night_uni") me.edu = Math.max(me.edu, 3);
      if (fx === "grad") me.edu = 4;
      if (fx === "pro_grad") { me.edu = 4; if (me.job) me.sal += 10; }
      // 行き先が「はたらく 道」なら 見習い・新人として はたらきはじめる。落ちて 公立高校へ 行く ときは 高校卒あつかい
      const dest = node.v.find(x => x.pass === me.branch[node.id]) || {};
      if ((dest.fx === "work0" || dest.fx === "work1") && !me.job) { me.job = J(dest.fx === "work0" ? "見習い" : "新人", 0, "🔰"); me.sal = dest.fx === "work0" ? 9 : 13; }
      if (!ok && dest.fx === "hs") me.edu = Math.max(me.edu, 1);
      out.exam = { l: o.l, rate, ok: o.base >= 100 ? null : ok };
      out.msg = o.base >= 100 ? `${o.l} を えらんだ` : ok ? `🌸 ${o.l} に 合格！（合格率 ${rate}%）` : `💧 ${o.l} は 不合格…（合格率 ${rate}%）` + failText(node, o);
      pend = null;
    }
    const failText = (node, o) => {
      if (node.l === "高校受験") return o.fail === 2 ? " → 公立高校へ" : " → はたらく 道へ";
      if (node.l === "大学受験") return " → 浪人して もう一度 チャレンジ";
      if (node.l === "再チャレンジ") return " → はたらく 道へ（夜間大学の チャンスも あるよ）";
      if (node.l === "大学院受験") return " → 就職活動へ";
      return "（また チャンスが あるよ）";
    };
    room.moves.forEach((m, mi) => {
      const d = m.d || {};
      if (!turn || m.by !== turn) return;
      const p = turn, me = P[p];
      const out = { n: ++evN, by: p, k: d.k, delta: {}, msg: "", path: [] };
      if (d.k === "spin" && !pend) {
        spins++;
        const r = Math.floor(rnd(seed, mi, 0) * 6) + 1;
        out.roll = r;
        if (arrive(p, walk(p, r, out), mi, out)) nextTurn();
        ev.push(out); flushSkip();
      } else if (d.k === "pick" && pend && pend.p === p && d.i >= 0 && d.i < pend.opts.length && !pend.opts[d.i].dis) {
        out.kind = pend.kind;
        if (pend.kind === "fork") {
          const o = pend.opts[d.i], node = pend.node, remain = pend.remain;
          me.branch[node] = d.i;
          if (o.fx === "free") { me.free = true; if (me.sal) me.sal = Math.round(me.sal * 0.7); }
          if (o.fx === "civil") { me.civil = true; if (me.sal) me.sal = Math.round(me.sal * 0.9); }
          if (o.fx === "ceo") me.ceo = true;
          pend = null;
          out.msg = `${o.l} を えらんだ` + (remain ? ` → のこり ${remain}マス すすむ` : "");
          if (!remain || arrive(p, walk(p, remain, out), mi, out)) nextTurn();
        } else if (pend.kind === "exam") { exam(p, d.i, mi, out); nextTurn(); }
        else { choose(p, d.i, mi, out); nextTurn(); }
        ev.push(out); flushSkip();
      }
    });
    // 順位＝お金（持っている お金＋家の 値段−ローン。借金は 1.2倍）＋ 幸福度（1ポイント＝10万円ぶん）
    const happy = me => me.fun + me.kids * 3 + me.pets + (me.married ? 3 : 0) + me.hobbies.length + (me.house >= 0 ? 2 : 0);
    const score = p => {
      const me = P[p];
      const m0 = me.money - me.loan + (me.house >= 0 ? HOUSES[me.house].v : 0);
      const money = m0 < 0 ? Math.round(m0 * 1.2) : m0, h = happy(me);
      return { money, happy: h, total: money + h * 10 };
    };
    let over = null;
    if (order.length === n && n) {
      const ranks = [...players].sort((a, b) => score(b).total - score(a).total);
      over = { winners: [ranks[0]], ranks, text: ranks.map((p, i) => `${i + 1}位 ${p}（お金 ${score(p).money}万円・幸福度 ${score(p).happy}）`).join("・") };
    }
    return { players, P, turn, pend, ev, over, order, econ: econAt(), score: Object.fromEntries(players.map(p => [p, score(p)])) };
  }

  // ---------------------------------------------------------------- 背景の かざり（コースの 横に ちょこんと。シンプルな 絵）
  const ART = {
    tree: '<rect x="18" y="24" width="4" height="12" fill="#8d6e4a"/><circle cx="20" cy="18" r="11" fill="#6cbf73"/><circle cx="15" cy="21" r="6" fill="#5aae62"/>',
    pine: '<rect x="18" y="30" width="4" height="7" fill="#8d6e4a"/><path d="M20 4 L31 20 L25 20 L33 31 L7 31 L15 20 L9 20Z" fill="#4f9d69"/>',
    flower: '<path d="M20 22 V36" stroke="#5aae62" stroke-width="2"/><circle cx="20" cy="18" r="4" fill="#ffcf4a"/><circle cx="15" cy="18" r="3.5" fill="#ff8fa3"/><circle cx="25" cy="18" r="3.5" fill="#ff8fa3"/><circle cx="20" cy="13" r="3.5" fill="#ff8fa3"/><circle cx="20" cy="23" r="3.5" fill="#ff8fa3"/>',
    school: '<rect x="5" y="16" width="30" height="20" fill="#f3e6d3"/><path d="M3 17 L20 6 L37 17Z" fill="#c9705a"/><circle cx="20" cy="14" r="3" fill="#fff" stroke="#8a7" stroke-width="1"/><rect x="17" y="27" width="6" height="9" fill="#a0785a"/><rect x="8" y="21" width="5" height="4" fill="#9fd3f0"/><rect x="27" y="21" width="5" height="4" fill="#9fd3f0"/>',
    office: '<rect x="10" y="4" width="20" height="32" fill="#8fa8c8"/><g fill="#dff1ff"><rect x="13" y="8" width="4" height="4"/><rect x="23" y="8" width="4" height="4"/><rect x="13" y="15" width="4" height="4"/><rect x="23" y="15" width="4" height="4"/><rect x="13" y="22" width="4" height="4"/><rect x="23" y="22" width="4" height="4"/></g><rect x="17" y="29" width="6" height="7" fill="#5a6c88"/>',
    house: '<rect x="9" y="18" width="22" height="17" fill="#fff4e0"/><path d="M6 19 L20 7 L34 19Z" fill="#e0785a"/><rect x="17" y="25" width="6" height="10" fill="#b0805a"/><rect x="11" y="22" width="5" height="4" fill="#9fd3f0"/>',
    car: '<rect x="5" y="20" width="30" height="10" rx="4" fill="#ff7a59"/><path d="M11 20 L15 13 H26 L30 20Z" fill="#ffa88f"/><circle cx="12" cy="31" r="3.5" fill="#444"/><circle cx="28" cy="31" r="3.5" fill="#444"/>',
    bus: '<rect x="4" y="12" width="32" height="18" rx="4" fill="#ffc94a"/><g fill="#dff1ff"><rect x="7" y="15" width="6" height="5"/><rect x="15" y="15" width="6" height="5"/><rect x="23" y="15" width="6" height="5"/></g><circle cx="11" cy="31" r="3.5" fill="#444"/><circle cx="29" cy="31" r="3.5" fill="#444"/>',
    student: '<circle cx="20" cy="10" r="5" fill="#f2c9a5"/><rect x="14" y="16" width="12" height="13" rx="3" fill="#3d5a8a"/><rect x="15" y="29" width="4" height="7" fill="#333"/><rect x="21" y="29" width="4" height="7" fill="#333"/><rect x="25" y="18" width="6" height="8" fill="#c94f4f"/>',
    worker: '<circle cx="20" cy="10" r="5" fill="#f2c9a5"/><rect x="14" y="16" width="12" height="13" rx="3" fill="#44505e"/><path d="M20 16 L18 22 L20 26 L22 22Z" fill="#d9534f"/><rect x="15" y="29" width="4" height="7" fill="#333"/><rect x="21" y="29" width="4" height="7" fill="#333"/><rect x="26" y="22" width="7" height="6" fill="#7a5a3a"/>',
    factory: '<path d="M4 36 V20 L12 25 V20 L20 25 V20 L28 25 V10 H34 V36Z" fill="#b8a99a"/><rect x="29" y="5" width="4" height="6" fill="#8a7d70"/>',
    bench: '<rect x="6" y="20" width="28" height="4" fill="#b0805a"/><rect x="6" y="14" width="28" height="3" fill="#b0805a"/><rect x="9" y="24" width="3" height="10" fill="#7a5a3a"/><rect x="28" y="24" width="3" height="10" fill="#7a5a3a"/>',
    field: '<rect x="4" y="22" width="32" height="13" rx="2" fill="#c9a06a"/><g stroke="#6cbf73" stroke-width="3"><path d="M9 22 V16"/><path d="M16 22 V15"/><path d="M23 22 V16"/><path d="M30 22 V15"/></g>',
    onsen: '<ellipse cx="20" cy="30" rx="15" ry="6" fill="#9fd3f0"/><g stroke="#c9b8d8" stroke-width="2" fill="none"><path d="M13 22 q3 -4 0 -8 q-3 -4 0 -8"/><path d="M20 22 q3 -4 0 -8 q-3 -4 0 -8"/><path d="M27 22 q3 -4 0 -8 q-3 -4 0 -8"/></g>',
    flag: '<rect x="12" y="6" width="3" height="30" fill="#8a7d70"/><path d="M15 6 L32 11 L15 17Z" fill="#ff7a59"/>',
  };
  const DECOR_THEMES = [
    [0, 11, ["tree", "school", "flower", "bench"]],
    [12, 22, ["school", "tree", "student", "flower"]],
    [23, 43, ["school", "student", "tree", "factory", "worker"]],
    [44, 63, ["office", "worker", "car", "bus", "tree"]],
    [64, 85, ["house", "tree", "car", "flower", "bench"]],
    [86, 105, ["field", "pine", "onsen", "bench", "tree"]],
    [106, 120, ["flag", "flower", "tree", "pine", "house"]],
  ];
  // ---------------------------------------------------------------- 画面
  // 分かれ道は 上下に ひろく（レーンの あいだ 150px）。マスの よこの あいだも ひろめ
  const COLW = 104, LANE = 150, PAD = 70, MID = 640;
  const posOf = id => { const nd = BOARD[id]; return { x: PAD + nd.col * COLW, y: MID + nd.lane * LANE }; };
  const WORLD_W = PAD * 2 + Math.max(...BOARD.map(n => n.col)) * COLW, WORLD_H = MID * 2;
  // コースの 横に、ときどき 小さな 絵を おく（ほかの マスや 線に かからない ところだけ）
  const DECOR = (() => {
    const r = rng(20261204), out = [], pts = BOARD.map(nd => posOf(nd.id));
    BOARD.forEach((nd, k) => {
      if (k % 2 || r() < 0.35) return;
      const q = posOf(nd.id), th = DECOR_THEMES.find(t => nd.col >= t[0] - 0.5 && nd.col <= t[1] + 0.5) || DECOR_THEMES[0];
      for (const dy of r() < 0.5 ? [-62, 62] : [62, -62]) {
        const x = q.x + (r() - 0.5) * 20, y = q.y + dy;
        if (y < 30 || y > WORLD_H - 20 || pts.some(o => Math.abs(o.x - x) < 56 && Math.abs(o.y - y) < 56) || out.some(o => Math.abs(o.x - x) < 44 && Math.abs(o.y - y) < 44)) continue;
        out.push({ x, y, a: th[2][Math.floor(r() * th[2].length)] }); break;
      }
    });
    return out;
  })();
  const artSvg = a => `<svg viewBox="0 0 40 40" width="40" height="40">${ART[a]}</svg>`;
  const STAGE_LABELS = STAGES.map(([id, l]) => ({ l, x: posOf(id).x - 30 }));
  const EDGES = BOARD.flatMap(n => n.next.map(m => { const a = posOf(n.id), b = posOf(m); return { a: n.id, b: m, x1: a.x, y1: a.y, x2: b.x, y2: b.y }; }));
  const cross = (e, f) => {                       // 線分 e と f が まじわるか（はしっこを 共有する ものは のぞく）
    if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) return false;
    const d = (x1, y1, x2, y2, x3, y3) => (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
    return d(e.x1, e.y1, e.x2, e.y2, f.x1, f.y1) * d(e.x1, e.y1, e.x2, e.y2, f.x2, f.y2) < 0 && d(f.x1, f.y1, f.x2, f.y2, e.x1, e.y1) * d(f.x1, f.y1, f.x2, f.y2, e.x2, e.y2) < 0;
  };
  // ほかの コースを またぐ 道は、列と 列の あいだ（マスの すきま）に まっすぐ 縦の 橋を かける
  const crossing = EDGES.filter(e => Math.abs(e.y2 - e.y1) > 40 && EDGES.some(f => f !== e && cross(e, f)));
  const LINES = EDGES.filter(e => !crossing.includes(e));
  const BRIDGES = crossing.map((e, k) => {
    const xm = e.x1 + COLW / 2 + ((k % 3) - 1) * 11;
    LINES.push({ x1: e.x1, y1: e.y1, x2: xm, y2: e.y1 }, { x1: xm, y1: e.y2, x2: e.x2, y2: e.y2 });
    return { x1: xm, y1: e.y1, x2: xm, y2: e.y2, r1: [xm - 9, e.y1, xm - 9, e.y2], r2: [xm + 9, e.y1, xm + 9, e.y2] };
  });

  const life = {
    name: "みらいすごろく", emoji: "🎲", desc: "中学生から スタート。受験・しごと・転職・独立・結婚・家（ローン）・趣味・かけごと…。生き方で ゴールも かわる！（40分くらい）",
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
        function freeSpin(who, hold) {
          wheel.show = true; wheel.out = false; wheel.val = 0; wheel.trans = false; wheel.who = who;
          cancelAnimationFrame(raf);
          let last = performance.now();
          const step = t => { wheel.deg += (t - last) * 0.9; last = t; raf = requestAnimationFrame(step); };
          raf = requestAnimationFrame(step);
          clearTimeout(freeTimer);
          if (!hold) freeTimer = setTimeout(() => { if (!wheel.val) { cancelAnimationFrame(raf); wheel.show = false; } }, 8000);   // とどかなかった とき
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
        const armed = ref(false);
        const spin = () => {
          if (!myTurn.value || st.value.pend) return;
          if (!wheel.show) { freeSpin(props.me, true); armed.value = true; return; }        // 1タップ目：回しはじめる
          if (armed.value) {                                                              // 2タップ目：ゆっくり 止まる
            armed.value = false; send({ k: "spin" });
            freeTimer = setTimeout(() => { if (!wheel.val) { cancelAnimationFrame(raf); wheel.show = false; } }, 8000);
          }
        };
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
            case "fork": if (pd.opts[0].goal) { const v = o => { const r = GOALS[o.goal].b(me); return r.m + r.f * 10; }; i = v(pd.opts[0]) >= v(pd.opts[1]) ? 0 : 1; } else i = Math.floor(R * pd.opts.length); break;
            case "exam": { i = pd.opts.length - 1; for (let k = 0; k < pd.opts.length; k++) { const o = pd.opts[k]; if (o.base < 100 && o.rate >= 55 && o.cost <= me.money + 120) { i = k; break; } } if (pd.opts.length === 2 && pd.opts[0].rate < 40) i = 1; break; }
            case "juku": i = me.money > BOARD[pd.node].v + 5 && R < 0.7 ? 0 : 1; break;
            case "ryunen": i = R < 0.8 ? 0 : 1; break;
            case "rehire": { i = 0; let b = -1; pd.opts.forEach((o, k) => { if (o.s > b) { b = o.s; i = k; } }); break; }
            case "offer": i = R < 0.85 ? 0 : pd.opts.length - 1; break;
            case "change": { i = pd.opts.length - 1; let b = me.sal + 2; pd.opts.forEach((o, k) => { if (o.job && o.job.s > b) { b = o.job.s; i = k; } }); break; }
            case "marry": i = R < 0.8 ? 0 : 1; break;
            case "house": { i = pd.opts.length - 1; let best = -1; pd.opts.forEach((o, k) => { if (o.i !== undefined && !o.dis && HOUSES[o.i].p <= me.money + me.sal * 5 && HOUSES[o.i].p > best) { best = HOUSES[o.i].p; i = k; } }); break; }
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
        const jobText = me => (me.job ? `${me.job.e}${me.free ? "フリー" : me.civil ? "公務員" : ""}${me.job.n}（${me.sal}万）・${EDU[me.edu]}` : me.pos < 12 ? "🎒中学生" : `🎒学生（${EDU[me.edu]}）`);
        const statText = me => `📚学力${me.study}` + (!me.job ? ` 🎮あそび${me.play}${me.play > me.study / 2 ? "⚠️" : ""}` : "") + ` 🛠️スキル${me.skill}` + (me.loan ? ` 🏦ローン${me.loan}` : "");
        const turnText = computed(() => {
          const s = st.value;
          if (s.over) return "全員 ゴール！";
          if (busy.value) return "…";
          const who = s.turn === props.me ? "あなた" : s.turn + " さん";
          if (s.pend) return s.pend.p === props.me ? (s.pend.kind === "quiz" ? "クイズに こたえてね" : s.pend.kind === "fork" ? "どっちの 道に すすむ？" : s.pend.kind === "exam" ? "どこを 受ける？（合格率を 見て えらぼう）" : "えらんでね")
                                                   : s.pend.kind === "quiz" ? `${who}が クイズに 挑戦中…` : `${who}が えらんでいます…`;
          return s.turn === props.me ? "あなたの 番！ ルーレットを 回そう" : `${who}の 番`;
        });
        const nodeTitle = nd => nd.x;
        const fmt = yen;
        return { st, map, disp, mood, hop, busy, pop, wheel, ready, armed, hideWheel, myTurn, pendMine, spin, pick, isCpu, CHARS, chrSvg, seat, pieceStyle, sqStyle,
                 BOARD, ICON, goalIcon, LINES, BRIDGES, WORLD_W, WORLD_H, jobText, statText, turnText, nodeTitle, fmt, HOBBIES, HOUSES, stageOf, DECOR, STAGE_LABELS, GOALS, artSvg };
      },
      template: `
      <div class="lf">
        <div class="lf-ps">
          <div v-for="p in st.players" :key="p" class="lf-p" :class="{ turn: st.turn === p && !st.over, me: p === me, done: st.P[p].done }">
            <div class="lf-av" v-html="chrSvg(st.P[p].chr)"></div>
            <div class="lf-pi"><b>{{ p === me ? 'あなた' : p }}</b>
              <span class="lf-money" :class="{ neg: st.P[p].money < 0 }">{{ fmt(st.P[p].money) }}</span>
              <small>{{ jobText(st.P[p]) }}</small><small>{{ statText(st.P[p]) }}</small>
              <small class="lf-tags"><span v-if="st.P[p].married">💍</span><span v-for="k in st.P[p].kids" :key="'k'+k">👶</span><span v-for="k in st.P[p].pets" :key="'p'+k">🐶</span><span v-if="st.P[p].house >= 0">{{ HOUSES[st.P[p].house].e }}</span><span v-for="h in st.P[p].hobbies" :key="'h'+h">{{ HOBBIES[h].e }}</span><span>😊幸福{{ st.score[p].happy }}</span><span v-if="st.P[p].done">{{ GOALS[st.P[p].goal] ? GOALS[st.P[p].goal].e : '🏁' }}{{ st.P[p].place }}着</span></small></div>
          </div>
        </div>
        <div class="lf-map" ref="map">
          <div class="lf-world" :style="{ width: WORLD_W + 'px', height: WORLD_H + 'px' }">
            <div v-for="(sl, i) in STAGE_LABELS" :key="'sl' + i" class="lf-stage" :style="{ left: sl.x + 'px' }">{{ sl.l }}</div>
            <span v-for="(d, i) in DECOR" :key="'d' + i" class="lf-art" :style="{ left: d.x + 'px', top: d.y + 'px' }" v-html="artSvg(d.a)"></span>
            <svg class="lf-lines" :width="WORLD_W" :height="WORLD_H"><line v-for="(l, i) in LINES" :key="i" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2"/>
              <g v-for="(b, i) in BRIDGES" :key="'b' + i" class="lf-bridge"><line class="deck" :x1="b.x1" :y1="b.y1" :x2="b.x2" :y2="b.y2"/><line class="plank" :x1="b.x1" :y1="b.y1" :x2="b.x2" :y2="b.y2"/>
                <line class="rail" :x1="b.r1[0]" :y1="b.r1[1]" :x2="b.r1[2]" :y2="b.r1[3]"/><line class="rail" :x1="b.r2[0]" :y1="b.r2[1]" :x2="b.r2[2]" :y2="b.r2[3]"/></g></svg>
            <div v-for="nd in BOARD" :key="nd.id" class="lf-sq" :class="['t-' + nd.t, { stop: nd.stop }]" :style="sqStyle(nd)" :title="nodeTitle(nd)">
              <span class="ic">{{ goalIcon(nd) }}</span><span class="lb">{{ nd.l }}</span></div>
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
              <svg viewBox="-100 -100 200 200" :style="{ transform: 'rotate(' + wheel.deg + 'deg)', transition: wheel.trans ? 'transform 1.9s cubic-bezier(.12,.8,.18,1)' : 'none' }" class="lf-wsvg" @click="(ready || armed) && spin()">
                <circle r="99" fill="#fff"/>
                <g v-for="k in 6" :key="k"><path :d="'M0 0 L' + (95 * Math.sin((k - 1) * Math.PI / 3)) + ' ' + (-95 * Math.cos((k - 1) * Math.PI / 3)) + ' A95 95 0 0 1 ' + (95 * Math.sin(k * Math.PI / 3)) + ' ' + (-95 * Math.cos(k * Math.PI / 3)) + ' Z'" :fill="['#ff8a65','#ffd54f','#81c784','#64b5f6','#ba68c8','#f06292'][k - 1]" stroke="#fff" stroke-width="2"/>
                  <text :x="64 * Math.sin((k - 0.5) * Math.PI / 3)" :y="-64 * Math.cos((k - 0.5) * Math.PI / 3) + 10" text-anchor="middle">{{ k }}</text></g>
                <circle r="16" fill="#fff" stroke="#e8ddd2" stroke-width="3"/></svg>
              <div v-if="wheel.val" class="lf-wval">{{ wheel.val }}</div>
            </div>
            <div class="lf-wmsg" :class="{ tapme: ready || armed }" @click="(ready || armed) && spin()">{{ ready ? '👆 タップして 回そう！' : armed ? '✋ もう一度 タップで ストップ！' : wheel.val ? wheel.val + ' マス すすむ！' : 'とまれ〜…' }}</div>
            <button v-if="ready" class="lf-wpeek" @click="hideWheel = true">盤面を 見る</button>
          </div>
        </div>
        <div class="lf-panel">
          <div class="lf-turn"><span class="lf-econ" :class="st.econ.k">{{ st.econ.e }} {{ st.econ.n }}</span><b>{{ turnText }}</b></div>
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
              <button v-for="(o, i) in st.pend.opts" :key="i" class="lf-opt" :class="{ dis: o.dis }" :disabled="!pendMine || o.dis" @click="pick(i)"><b>{{ o.l }}</b><small v-if="o.sub">{{ o.sub }}</small></button>
            </div>
          </template>
          <button v-else-if="!busy && !st.over" class="btn pri lf-spin" :disabled="!myTurn" @click="hideWheel = false">🎡 ルーレットを 出す</button>
          <div v-if="st.over" class="lf-final">
            <div v-for="(p, i) in st.over.ranks" :key="p" class="lf-fr"><b>{{ i + 1 }}位</b><span class="lf-av sm" v-html="chrSvg(st.P[p].chr)"></span>{{ p === me ? 'あなた' : p }}
              <small>{{ GOALS[st.P[p].goal] ? GOALS[st.P[p].goal].e + ' ' + GOALS[st.P[p].goal].n + '・' : '' }}お金 {{ fmt(st.score[p].money) }}（家の 値段を 入れて ローンを 引いた あと）＋ 幸福度 {{ st.score[p].happy }}（×10万円）＝ <b>{{ st.score[p].total }}ポイント</b></small></div>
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
