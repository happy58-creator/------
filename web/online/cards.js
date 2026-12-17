/* オンライン対戦の トランプ ゲーム（七並べ・神経衰弱・大富豪）。games.js の あとに 読みこむ。
   ゲームの 形は games.js の 説明と おなじ。ロボ（room.players[].cpu）の 手は、部屋に いる 人の うち
   いちばん 前の 人の 画面が 代わりに 送る（useCpu）。 */
(function () {
  "use strict";
  const { ref, computed, watch } = Vue;

  // ---------------------------------------------------------------- 共通
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const shuffle = (xs, r) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const SUITS = ["S", "H", "D", "C"], SUIT = { S: "♠", H: "♥", D: "♦", C: "♣" };
  const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const rankOf = c => c === "JK" ? 0 : +c.slice(1);
  const suitOf = c => c === "JK" ? "" : c[0];
  const makeDeck = (jokers = 0, suits = SUITS) => [...suits.flatMap(s => Array.from({ length: 13 }, (_, i) => s + (i + 1))), ...Array(jokers).fill("JK").map((j, i) => i ? j + i : j)];
  const isJoker = c => c.startsWith("JK");
  const cardName = c => isJoker(c) ? "ジョーカー" : SUIT[c[0]] + RANKS[rankOf(c)];
  const deal = (deck, players) => { const h = Object.fromEntries(players.map(p => [p, []])); deck.forEach((c, i) => h[players[i % players.length]].push(c)); return h; };
  const ranking = (n) => ({ 2: ["大富豪", "大貧民"], 3: ["大富豪", "平民", "大貧民"], 4: ["大富豪", "富豪", "貧民", "大貧民"],
                            5: ["大富豪", "富豪", "平民", "貧民", "大貧民"], 6: ["大富豪", "富豪", "平民", "平民", "貧民", "大貧民"] }[n] || []);

  // カード 1枚の 表示
  const PCard = {
    props: ["c", "sm", "on", "dim", "can"],
    setup(p) {
      const red = computed(() => p.c && (p.c[0] === "H" || p.c[0] === "D"));
      return { red, RANKS, SUIT, rankOf, isJoker };
    },
    template: `<div class="pc2" :class="{ red, jk: c && isJoker(c), sm, on, dim, can, back: !c }">
      <template v-if="!c"></template>
      <template v-else-if="isJoker(c)"><b>🃏</b><small>JOKER</small></template>
      <template v-else><b>{{ RANKS[rankOf(c)] }}</b><small>{{ SUIT[c[0]] }}</small></template></div>`,
  };

  // ロボの 手番：decide(st) → { d, save? } か null（null なら 何も しない）
  function useCpu(props, st, decide, wait = [900, 1700]) {
    // ロボ：ロボの 席と、はなれて 30秒 たった 人の 席（代打。p.sub は app.js が つける）
    const isCpu = name => { const p = props.room.players.find(x => x.name === name) || {}; return !!(p.cpu || p.sub); };
    // 代わりに 指す 人：いま いる（はなれて いない）人の いちばん 前
    const driver = computed(() => (props.room.players.find(p => !p.cpu && p.on && !p.away) || {}).name);
    let cpuPly = -1;
    const timer = setInterval(() => {
      const s = st.value;
      if (!s || !props.room || s.over || props.room.status !== "play" || driver.value !== props.me || !isCpu(s.turn)) return;
      const ply = props.room.moves.length;
      if (cpuPly === ply) return;
      cpuPly = ply;
      const who = s.turn;
      setTimeout(() => {
        if (!props.room || !st.value || props.room.moves.length !== ply || st.value.turn !== who) { cpuPly = -1; return; }
        let m = null;
        try { m = decide(st.value, who); } catch (e) { console.error(e); }
        if (m) props.act("move", { ply, as: who, ...m }); else cpuPly = -1;      // まだ 待つ（あとで もう一度 考える）
      }, wait[0] + Math.random() * (wait[1] - wait[0]));
    }, 400);
    Vue.onUnmounted(() => clearInterval(timer));
    return { isCpu };
  }
  // 1周（全員が 1回ずつ）ごとに スプレッドシートへ 保存
  const roundSave = (room, n) => (room.moves.length + 1) % Math.max(1, n) === 0;
  const seatFrom = (players, me) => { const i = Math.max(0, players.indexOf(me)); return [...players.slice(i + 1), ...players.slice(0, i)]; };

  // ============================================================ 七並べ
  // 手：{k:"play", c} / {k:"pass"}。パスの 上限を こえたら 脱落（のこりの カードは 場に 出す）
  const sevens = {
    name: "七並べ", emoji: "7️⃣", desc: "7の となりに じゅんばんに 出していく。パスしすぎると 脱落！ロボも 入れられるよ",
    options: [{ key: "pass", label: "パスは 何回まで？", choices: [[3, "3回"], [5, "5回"], [0, "何回でも"]], def: 3 }],
    state(room) {
      const players = room.players.map(p => p.name), n = players.length, r = rng(room.seed || 1);
      const limit = +(room.opts.pass ?? 3);
      const hands = deal(shuffle(makeDeck(0), r), players);
      const placed = Object.fromEntries(SUITS.map(s => [s, new Set([7])]));
      const sortH = h => h.sort((a, b) => SUITS.indexOf(a[0]) - SUITS.indexOf(b[0]) || rankOf(a) - rankOf(b));
      for (const p of players) { hands[p] = sortH(hands[p].filter(c => rankOf(c) !== 7)); }
      const passes = Object.fromEntries(players.map(p => [p, 0]));
      const done = players.filter(p => !hands[p].length), out = [];
      const active = () => players.filter(p => !done.includes(p) && !out.includes(p));
      const ends = s => { let lo = 7, hi = 7; while (placed[s].has(lo - 1)) lo--; while (placed[s].has(hi + 1)) hi++; return [lo, hi]; };
      const canPlay = c => { const [lo, hi] = ends(c[0]); const k = rankOf(c); return k === lo - 1 || k === hi + 1; };
      const nextOf = p => { const i = players.indexOf(p); for (let k = 1; k <= n; k++) { const q = players[(i + k) % n]; if (active().includes(q)) return q; } return null; };
      let turn = active()[0] || players[0], last = null;
      for (const m of room.moves) {
        const d = m.d || {};
        if (active().length < 2 || m.by !== turn) continue;
        if (d.k === "play") {
          const h = hands[turn];
          if (!h.includes(d.c) || !canPlay(d.c)) continue;
          h.splice(h.indexOf(d.c), 1); placed[d.c[0]].add(rankOf(d.c));
          last = { by: turn, k: "play", c: d.c };
          if (!h.length) done.push(turn);
        } else if (d.k === "pass") {
          passes[turn]++;
          last = { by: turn, k: "pass", n: passes[turn] };
          if (limit && passes[turn] > limit) {               // 脱落：手札は 場に ならべる
            for (const c of hands[turn]) placed[c[0]].add(rankOf(c));
            last.out = [...hands[turn]]; hands[turn] = []; out.push(turn);
          }
        } else continue;
        turn = nextOf(turn) || turn;
      }
      let over = null;
      const act = active();
      if (act.length <= 1 && n >= 2) {
        const order = [...done, ...act, ...[...out].reverse()];
        over = { winners: [order[0]], ranks: order, text: order.map((p, i) => `${i + 1}位 ${p}${out.includes(p) ? "（脱落）" : ""}`).join("・") };
      }
      const myPlayable = p => (hands[p] || []).filter(canPlay);
      return { players, hands, placed: Object.fromEntries(SUITS.map(s => [s, [...placed[s]]])), passes, limit, done, out, turn, last, over,
               ends: Object.fromEntries(SUITS.map(s => [s, ends(s)])), playable: Object.fromEntries(players.map(p => [p, myPlayable(p)])) };
    },
    view: {
      props: ["room", "me", "st", "act"],
      components: { PCard },
      setup(props) {
        const st = computed(() => props.st);
        const myTurn = computed(() => !st.value.over && st.value.turn === props.me);
        const sel = ref("");
        watch(() => props.room.moves.length, () => { sel.value = ""; });
        const can = c => myTurn.value && st.value.playable[props.me].includes(c);
        const send = d => props.act("move", { ply: props.room.moves.length, d, save: roundSave(props.room, st.value.players.length) });
        const tap = c => { if (!can(c)) return; if (sel.value === c) { send({ k: "play", c }); } else sel.value = c; };
        const play = () => { if (sel.value && can(sel.value)) send({ k: "play", c: sel.value }); };
        const pass = () => send({ k: "pass" });
        const passLeft = p => st.value.limit ? Math.max(0, st.value.limit - st.value.passes[p]) : "∞";
        // ロボ：出せる カードの うち、その 先の カードを 自分が 持っている ものを 先に（自分の 道を ひらく）
        const { isCpu } = useCpu(props, st, (s, who) => {
          const can = s.playable[who];
          if (!can.length) return { d: { k: "pass" }, save: roundSave(props.room, s.players.length) };
          const mine = new Set(s.hands[who]);
          const score = c => { const k = rankOf(c), dir = k < 7 ? -1 : 1; let v = 0; for (let x = k + dir; x >= 1 && x <= 13; x += dir) if (mine.has(c[0] + x)) v += 2; return v + Math.random(); };
          const c = [...can].sort((a, b) => score(b) - score(a))[0];
          return { d: { k: "play", c }, save: roundSave(props.room, s.players.length) };
        });
        const rowCards = s => Array.from({ length: 13 }, (_, i) => i + 1).map(k => ({ k, c: s + k, on: st.value.placed[s].includes(k) }));
        const lastText = computed(() => {
          const l = st.value.last; if (!l) return "7を ならべて スタート！";
          const who = l.by === props.me ? "あなた" : l.by + " さん";
          if (l.k === "play") return `${who}が ${cardName(l.c)} を 出した`;
          return l.out ? `${who}は パスしすぎて 脱落… 手札を 場に ならべた` : `${who}は パス（${l.n}回目）`;
        });
        const others = computed(() => seatFrom(st.value.players, props.me));
        return { st, myTurn, sel, can, tap, play, pass, passLeft, isCpu, rowCards, SUITS, SUIT, lastText, others };
      },
      template: `
      <div class="cg">
        <div class="cg-opps">
          <div v-for="p in others" :key="p" class="cg-opp" :class="{ turn: st.turn === p && !st.over, out: st.done.includes(p) || st.out.includes(p) }">
            <b>{{ p }}</b><small>{{ st.done.includes(p) ? 'あがり' : st.out.includes(p) ? '脱落' : (st.hands[p] || []).length + '枚' }}</small>
            <small class="pl-pass">パス のこり {{ passLeft(p) }}</small>
          </div>
        </div>
        <div class="sv-table">
          <div v-for="s in SUITS" :key="s" class="sv-row" :class="{ red: s === 'H' || s === 'D' }">
            <span class="sv-s">{{ SUIT[s] }}</span>
            <span v-for="x in rowCards(s)" :key="x.k" class="sv-c" :class="{ on: x.on, seven: x.k === 7 }">{{ x.on ? ['','A','2','3','4','5','6','7','8','9','10','J','Q','K'][x.k] : '' }}</span>
          </div>
        </div>
        <div class="bb-msg"><b>{{ st.over ? '' : myTurn ? 'あなたの 番！ 出せる カードは 光っているよ' : st.turn + ' さんの 番' }}</b><small>{{ lastText }}</small></div>
        <div class="bb-me" :class="{ drawn: myTurn }">
          <div class="bb-meh">あなたの 手札（{{ (st.hands[me] || []).length }}枚）<small>パス のこり {{ passLeft(me) }}　・　光る カードを タップ → もう一度 タップ か「出す」</small></div>
          <div class="cg-hand"><p-card v-for="c in st.hands[me]" :key="c" :c="c" :can="can(c)" :on="sel === c" :dim="myTurn && !can(c)" @click="tap(c)"></p-card>
            <div v-if="!(st.hands[me] || []).length" class="muted small">手札は もう ないよ</div></div>
          <div v-if="myTurn" class="bb-tools">
            <button class="btn pri" :disabled="!sel" @click="play">出す</button>
            <button class="btn warn" @click="pass">パス{{ st.limit ? '（のこり ' + passLeft(me) + '回）' : '' }}</button>
          </div>
        </div>
      </div>`,
    },
  };

  // ============================================================ 神経衰弱
  // 手：{k:"flip", i}。2枚 同じ 数字なら もらえて もう一度。ちがえば つぎの 人
  const memory = {
    name: "神経衰弱", emoji: "🧠", desc: "うらがえしの カードを 2枚 めくって、同じ 数字なら ゲット！全員の 画面で 同じ カードが めくれるよ",
    options: [{ key: "size", label: "カードの 数", choices: [[26, "26まい（♠♥）"], [40, "40まい（A〜10）"], [52, "52まい"]], def: 26 }],
    state(room) {
      const players = room.players.map(p => p.name), n = players.length, r = rng(room.seed || 1);
      const size = +(room.opts.size || 26);
      let deck = size === 26 ? makeDeck(0, ["S", "H"]) : size === 40 ? makeDeck(0).filter(c => rankOf(c) <= 10) : makeDeck(0);
      const board = shuffle(deck, r);
      const taken = {}, pts = Object.fromEntries(players.map(p => [p, 0]));
      let turn = players[0], open = [], last = null, flips = [];
      for (const m of room.moves) {
        const d = m.d || {};
        if (d.k !== "flip" || m.by !== turn || !(d.i >= 0 && d.i < board.length) || taken[d.i] !== undefined || open.includes(d.i)) continue;
        open.push(d.i); flips.push({ i: d.i, c: board[d.i] });
        if (open.length === 2) {
          const [a, b] = open, ok = rankOf(board[a]) === rankOf(board[b]);
          last = { by: turn, a, b, ok, t: m.t };
          if (ok) { taken[a] = taken[b] = turn; pts[turn]++; }
          else turn = players[(players.indexOf(turn) + 1) % n];
          open = [];
        }
      }
      let over = null;
      if (Object.keys(taken).length === board.length) {
        const best = Math.max(...players.map(p => pts[p])), winners = players.filter(p => pts[p] === best);
        over = { winners, draw: winners.length === n && n > 1, text: players.map(p => `${p} ${pts[p]}組`).join("・") + (winners.length > 1 ? "（引き分け）" : `／${winners[0]} さんの 勝ち`) };
      }
      return { players, board, taken, pts, turn, open, last, flips, over, size };
    },
    view: {
      props: ["room", "me", "st", "act"],
      components: { PCard },
      setup(props) {
        const st = computed(() => props.st);
        const myTurn = computed(() => !st.value.over && st.value.turn === props.me);
        // まちがえた 2枚は 2.5秒 見せてから うらに もどす（つぎの 人が めくったら すぐ もどす）
        const tick = ref(0); const tm = setInterval(() => tick.value++, 300); Vue.onUnmounted(() => clearInterval(tm));
        let off = 0;                                   // サーバーの 時計との ずれ
        watch(() => props.room.now, v => { if (v) off = v - Date.now() / 1000; }, { immediate: true });
        const shown = computed(() => {
          tick.value;
          const s = st.value, show = new Set(s.open), l = s.last;
          if (l && !l.ok && !s.open.length && Date.now() / 1000 + off - l.t < 2.5) { show.add(l.a); show.add(l.b); }
          return show;
        });
        const flip = i => { if (!myTurn.value || st.value.taken[i] !== undefined || st.value.open.includes(i)) return; props.act("move", { ply: props.room.moves.length, d: { k: "flip", i }, save: roundSave(props.room, st.value.players.length * 2) }); };
        // ロボ：さいきん 見た カード（12枚まで）を おぼえていて、ペアが わかれば めくる
        const { isCpu } = useCpu(props, st, (s) => {
          const memo = new Map();
          for (const f of s.flips.slice(-12)) if (s.taken[f.i] === undefined) memo.set(f.i, f.c);
          const hidden = s.board.map((_, i) => i).filter(i => s.taken[i] === undefined && !s.open.includes(i));
          let pick;
          if (s.open.length === 1) {
            const r0 = rankOf(s.board[s.open[0]]);
            pick = [...memo].find(([i, c]) => i !== s.open[0] && rankOf(c) === r0 && hidden.includes(i));
            pick = pick ? pick[0] : null;
          } else {
            const seen = [...memo].filter(([i]) => hidden.includes(i));
            for (const [i, c] of seen) if (seen.some(([j, e]) => j !== i && rankOf(e) === rankOf(c))) { pick = i; break; }
          }
          if (pick == null) { const unknown = hidden.filter(i => !memo.has(i)); const pool = unknown.length ? unknown : hidden; pick = pool[Math.floor(Math.random() * pool.length)]; }
          return { d: { k: "flip", i: pick }, save: roundSave(props.room, s.players.length * 2) };
        }, [1700, 2500]);
        const cols = computed(() => st.value.board.length > 26 ? 8 : 6);
        const COLORS = ["#e0533d", "#2f7ae5", "#2aa267", "#d6941b", "#8a4fd8", "#e04f9a"];
        const colorOf = p => COLORS[st.value.players.indexOf(p) % COLORS.length];
        const lastText = computed(() => {
          const l = st.value.last; if (!l) return "2枚 めくって、同じ 数字なら ゲット！";
          const who = l.by === props.me ? "あなた" : l.by + " さん";
          return l.ok ? `${who}が ${RANKS[rankOf(st.value.board[l.a])]} の ペアを ゲット！ もう一度` : `${who}：ざんねん、ちがう 数字`;
        });
        return { st, myTurn, shown, flip, isCpu, cols, colorOf, lastText };
      },
      template: `
      <div class="cg">
        <div class="mm-score"><span v-for="p in st.players" :key="p" class="mm-p" :class="{ turn: st.turn === p && !st.over }" :style="{ borderColor: colorOf(p) }"><i :style="{ background: colorOf(p) }"></i>{{ p === me ? 'あなた' : p }} <b>{{ st.pts[p] }}</b>組</span></div>
        <div class="bb-msg"><b>{{ st.over ? '' : myTurn ? (st.open.length ? 'もう 1枚 めくってね' : 'あなたの 番！ 2枚 めくってね') : st.turn + ' さんが めくっています…' }}</b><small>{{ lastText }}</small></div>
        <div class="mm-board" :style="{ gridTemplateColumns: 'repeat(' + cols + ', 1fr)' }">
          <div v-for="(c, i) in st.board" :key="i" class="mm-cell" @click="flip(i)">
            <p-card v-if="st.taken[i] !== undefined" :c="c" sm dim :style="{ outline: '3px solid ' + colorOf(st.taken[i]) }"></p-card>
            <p-card v-else-if="shown.has(i)" :c="c" sm on></p-card>
            <p-card v-else :c="null" sm :can="myTurn"></p-card>
          </div>
        </div>
      </div>`,
    },
  };

  // ============================================================ 大富豪
  // 強さ：3 < 4 < … < K < A < 2 < ジョーカー（革命中は 逆。ジョーカーは いつも いちばん 強い）
  // 手：{k:"play", cs:[カード…]} / {k:"pass"}。同じ 数字の 1〜4枚（ジョーカーは 何にでも なる）、階段（同じ マークで 3枚以上 つづく）
  const STR = c => isJoker(c) ? 13 : (rankOf(c) + 10) % 13;          // 3→0 … K→10, A→11, 2→12
  function analyze(cs, stairs) {
    if (!cs.length) return null;
    const jk = cs.filter(isJoker).length, nj = cs.filter(c => !isJoker(c));
    if (!nj.length) return cs.length === 1 ? { type: "set", n: 1, str: 13, jk: true } : null;
    if (nj.every(c => rankOf(c) === rankOf(nj[0])) && cs.length <= 5) return { type: "set", n: cs.length, str: STR(nj[0]) };
    if (stairs && cs.length >= 3 && nj.every(c => suitOf(c) === suitOf(nj[0]))) {
      const ss = nj.map(STR).sort((a, b) => a - b);
      if (new Set(ss).size !== ss.length || ss[ss.length - 1] > 12) return null;
      const gaps = ss[ss.length - 1] - ss[0] + 1 - ss.length;
      if (gaps > jk) return null;
      let lo = ss[0], hi = ss[ss.length - 1] + (jk - gaps);
      if (hi > 12) { lo -= hi - 12; hi = 12; }
      if (lo < 0) return null;
      return { type: "seq", n: cs.length, str: hi, lo };
    }
    return null;
  }
  const value = (a, rev) => a.jk ? 99 : a.type === "seq" ? (rev ? -a.lo : a.str) : (rev ? -a.str : a.str);
  const beats = (a, f, rev) => !f ? true : a.type === f.type && a.n === f.n && !f.jk && value(a, rev) > value(f, rev);
  const daifugo = {
    name: "大富豪", emoji: "👑", desc: "強い カードを 出しあって、はやく 手札を なくした 人が 大富豪！革命・8切り・階段あり",
    options: [
      { key: "rule", label: "ルール", choices: [["full", "8切り・革命・階段"], ["simple", "かんたん（なし）"]], def: "full" },
      { key: "swap", label: "2回目から カード交換", choices: [[1, "する"], [0, "しない"]], def: 1 },
    ],
    state(room) {
      const players = room.players.map(p => p.name), n = players.length, r = rng(room.seed || 1);
      const full = (room.opts.rule || "full") === "full";
      const hands = deal(shuffle(makeDeck(1), r), players);
      const sortH = h => h.sort((a, b) => STR(a) - STR(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
      // カード交換（前の 回の 順位が わかる とき）：大貧民→大富豪 2枚、貧民→富豪 1枚（強い カード）。お返しは 弱い カード
      let swaps = [];
      const prev = (room.prev || []).filter(p => players.includes(p));
      if (+(room.opts.swap ?? 1) && prev.length === n && n >= 2) {
        const give = (from, to, k, strong) => {
          sortH(hands[from]);
          const cs = strong ? hands[from].slice(-k) : hands[from].slice(0, k);
          hands[from] = hands[from].filter(c => !cs.includes(c)); hands[to].push(...cs);
          swaps.push({ from, to, cs });
        };
        give(prev[n - 1], prev[0], 2, true); give(prev[0], prev[n - 1], 2, false);
        if (n >= 4) { give(prev[n - 2], prev[1], 1, true); give(prev[1], prev[n - 2], 1, false); }
      }
      for (const p of players) sortH(hands[p]);
      const done = players.filter(p => !hands[p].length);
      const active = () => players.filter(p => !done.includes(p));
      const nextOf = p => { const i = players.indexOf(p); for (let k = 1; k <= n; k++) { const q = players[(i + k) % n]; if (active().includes(q)) return q; } return null; };
      let turn = active()[0] || players[0], field = null, lastBy = null, passed = new Set(), rev = false, last = null, log = [];
      for (const m of room.moves) {
        const d = m.d || {};
        if (active().length < 2 || m.by !== turn) continue;
        if (d.k === "play") {
          const cs = Array.isArray(d.cs) ? d.cs : [], h = hands[turn];
          if (!cs.length || new Set(cs).size !== cs.length || !cs.every(c => h.includes(c))) continue;
          const a = analyze(cs, full);
          if (!a || !beats(a, field && field.a, rev)) continue;
          hands[turn] = h.filter(c => !cs.includes(c));
          const eight = full && cs.some(c => !isJoker(c) && rankOf(c) === 8);
          const revo = full && a.n >= 4 && a.type === "set";
          if (revo) rev = !rev;
          field = { cs, a, by: turn }; lastBy = turn; passed = new Set();
          last = { by: turn, k: "play", cs, eight, revo };
          log.push(last);
          if (!hands[turn].length) done.push(turn);
          if (eight) {                                          // 8切り：場を ながして 同じ 人から（あがったら つぎの 人）
            field = null;
            turn = active().includes(turn) ? turn : nextOf(turn);
          } else turn = nextOf(turn);
        } else if (d.k === "pass") {
          if (!field) continue;                                 // 場が からの ときは パスできない
          passed.add(turn); last = { by: turn, k: "pass" };
          turn = nextOf(turn);
          const others = active().filter(p => p !== lastBy);
          if (others.every(p => passed.has(p))) {               // みんな パス → 場を ながす
            field = null; passed = new Set();
            turn = active().includes(lastBy) ? lastBy : nextOf(lastBy);
            last = { ...last, clear: true };
          }
        } else continue;
        if (active().length < 2) break;
      }
      let over = null;
      if (active().length <= 1 && n >= 2) {
        const order = [...done, ...active()], titles = ranking(n);
        over = { winners: [order[0]], ranks: order, text: order.map((p, i) => `${titles[i] || i + 1 + "位"} ${p}`).join("・") };
      }
      return { players, hands, done, turn, field, lastBy, passed: [...passed], rev, last, log, over, full, swaps, titles: ranking(n) };
    },
    view: {
      props: ["room", "me", "st", "act"],
      components: { PCard },
      setup(props) {
        const st = computed(() => props.st);
        const myTurn = computed(() => !st.value.over && st.value.turn === props.me);
        const sel = ref([]);
        watch(() => props.room.moves.length, () => { sel.value = []; });
        const toggle = c => { if (!myTurn.value) return; const i = sel.value.indexOf(c); if (i >= 0) sel.value.splice(i, 1); else sel.value.push(c); };
        const check = computed(() => {
          if (!sel.value.length) return { ok: false, why: "" };
          const a = analyze(sel.value, st.value.full);
          if (!a) return { ok: false, why: "その 組み合わせは 出せないよ" };
          if (!beats(a, st.value.field && st.value.field.a, st.value.rev)) return { ok: false, why: st.value.field ? "場の カードより 強く ないと 出せないよ（枚数も そろえてね）" : "" };
          return { ok: true, why: "" };
        });
        const send = d => props.act("move", { ply: props.room.moves.length, d, save: roundSave(props.room, st.value.players.length) });
        const play = () => { if (check.value.ok) send({ k: "play", cs: [...sel.value] }); };
        const pass = () => send({ k: "pass" });
        // ロボ：出せる なかで いちばん 弱い もの。リードは 枚数の 多い 弱い 組から。2・ジョーカーは 手札が 少なく なるまで とっておく
        const { isCpu } = useCpu(props, st, (s, who) => {
          const h = s.hands[who], f = s.field && s.field.a, rev = s.rev;
          const cands = [];
          const byRank = {};
          for (const c of h) if (!isJoker(c)) (byRank[rankOf(c)] = byRank[rankOf(c)] || []).push(c);
          const jks = h.filter(isJoker);
          for (const cs of Object.values(byRank)) for (let k = 1; k <= cs.length; k++) { cands.push(cs.slice(0, k)); if (jks.length && k + 1 <= 4) cands.push([...cs.slice(0, k), jks[0]]); }
          if (jks.length) cands.push([jks[0]]);
          if (s.full) for (const su of SUITS) {
            const ss = h.filter(c => suitOf(c) === su).sort((a, b) => STR(a) - STR(b));
            for (let i = 0; i < ss.length; i++) { const run = [ss[i]]; for (let j = i + 1; j < ss.length && STR(ss[j]) === STR(run[run.length - 1]) + 1; j++) { run.push(ss[j]); if (run.length >= 3) cands.push([...run]); } }
          }
          const ok = cands.map(cs => ({ cs, a: analyze(cs, s.full) })).filter(x => x.a && beats(x.a, f, rev));
          if (!ok.length) return f ? { d: { k: "pass" }, save: roundSave(props.room, s.players.length) } : null;
          const strong = x => x.cs.some(c => isJoker(c) || STR(c) >= 12);
          const few = h.length <= 4;
          const pool = ok.filter(x => few || !strong(x) || ok.every(strong));
          const best = (pool.length ? pool : ok).sort((x, y) => (f ? 0 : y.cs.length - x.cs.length) || value(x.a, rev) - value(y.a, rev) || x.cs.length - y.cs.length)[0];
          if (f && !few && strong(best) && Math.random() < 0.6) return { d: { k: "pass" }, save: roundSave(props.room, s.players.length) };
          return { d: { k: "play", cs: best.cs }, save: roundSave(props.room, s.players.length) };
        });
        const others = computed(() => seatFrom(st.value.players, props.me));
        const title = p => { const i = st.value.done.indexOf(p); return i >= 0 ? st.value.titles[i] || (i + 1) + "位" : ""; };
        const lastText = computed(() => {
          const l = st.value.last;
          if (!l) return st.value.swaps.length ? "カード交換を したよ" : "強い カードを 出しあおう！";
          const who = l.by === props.me ? "あなた" : l.by + " さん";
          if (l.k === "pass") return `${who}は パス` + (l.clear ? " → みんな パスで 場が ながれた" : "");
          return `${who}が ${l.cs.map(cardName).join("・")} を 出した` + (l.revo ? " → 革命！" : "") + (l.eight ? " → 8切り！" : "");
        });
        const swapText = computed(() => st.value.swaps.filter(s => s.from === props.me || s.to === props.me)
          .map(s => s.from === props.me ? `${s.to} さんに ${s.cs.map(cardName).join("・")} を わたした` : `${s.from} さんから ${s.cs.map(cardName).join("・")} を もらった`));
        return { st, myTurn, sel, toggle, check, play, pass, isCpu, others, title, lastText, swapText };
      },
      template: `
      <div class="cg">
        <div class="cg-opps">
          <div v-for="p in others" :key="p" class="cg-opp" :class="{ turn: st.turn === p && !st.over, out: st.done.includes(p), passed: st.passed.includes(p) }">
            <b>{{ p }}</b><small>{{ title(p) || (st.hands[p] || []).length + '枚' }}</small><small v-if="st.passed.includes(p)" class="pl-pass">パス</small>
          </div>
        </div>
        <div class="df-field" :class="{ rev: st.rev }">
          <div class="df-tag"><span v-if="st.rev" class="df-rev">革命中！ 弱い ほうが 強い</span><span v-else>場</span></div>
          <div v-if="st.field" class="df-cards"><p-card v-for="c in st.field.cs" :key="c" :c="c"></p-card><small>{{ st.field.by === me ? 'あなた' : st.field.by }}</small></div>
          <div v-else class="muted small">（からっぽ：すきな カードを 出せる）</div>
        </div>
        <div class="bb-msg"><b>{{ st.over ? '' : myTurn ? (st.field ? 'あなたの 番！ 場より 強い カードを 出すか パス' : 'あなたの 番！ すきな カードを 出してね') : st.turn + ' さんの 番' }}</b><small>{{ lastText }}</small>
          <small v-for="t in swapText" :key="t" class="df-swap">🔁 {{ t }}</small></div>
        <div class="bb-me" :class="{ drawn: myTurn }">
          <div class="bb-meh">あなたの 手札（{{ (st.hands[me] || []).length }}枚）<span v-if="title(me)" class="df-title">{{ title(me) }}</span>
            <small>出す カードを タップで えらんで「出す」。同じ 数字は まとめて 出せるよ{{ st.full ? '（同じ マークの 3枚 つづきも OK）' : '' }}</small></div>
          <div class="cg-hand"><p-card v-for="c in st.hands[me]" :key="c" :c="c" :on="sel.includes(c)" @click="toggle(c)"></p-card>
            <div v-if="!(st.hands[me] || []).length" class="muted small">あがり！</div></div>
          <div v-if="myTurn" class="bb-tools">
            <button class="btn pri" :disabled="!check.ok" @click="play">出す{{ sel.length ? '（' + sel.length + '枚）' : '' }}</button>
            <button class="btn warn" :disabled="!st.field" @click="pass">パス</button>
          </div>
          <div v-if="myTurn && check.why" class="df-why">{{ check.why }}</div>
        </div>
      </div>`,
    },
  };

  Object.assign(window.ONLINE_GAMES, { sevens, memory, daifugo });
  window.CARD_RULES = { analyze, beats, value, STR };          // テスト用
  window.CARD_KIT = { useCpu, roundSave, rng, shuffle, seatFrom };   // ほかの ゲーム（life.js）でも 使う
})();
