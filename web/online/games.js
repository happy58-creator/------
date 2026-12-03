/* オンライン対戦の ゲームたち。1つの ゲーム ＝ 次の 形の 部品（新しい ゲームは ここに 1つ 足して、online.py の GAMES に 1行 足す）
   {
     name, emoji, desc,            // ロビーに 出す もの
     options: [{ key, label, choices: [[値, 表示], ...], def }],   // 部屋を 作るときに えらぶ
     state(room, me) → 盤や 点数など（room.moves を はじめから 並べなおして 作る。全員 同じ 結果に なる）
                       over を 入れると 決着（{ winners: [名前], draw, text }）→ 画面が サーバーに 知らせる
     view: Vue の 部品（props：room・me・st・act）。act(op, 中身) で サーバーへ（move・secret・free など）
   }
   サーバー（online.py）は ルールを 知らない。手を 順番に 並べて 配るだけ。おかしな 手は ここで 無視する */
(function () {
  "use strict";
  const { ref, computed, watch } = Vue;

  // 部屋の seed から 全員 同じ 乱数を 作る
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const shuffle = (xs, r) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const COLORS = ["#e0533d", "#2f7ae5", "#2aa267", "#d6941b", "#8a4fd8", "#e04f9a", "#1aa3a3", "#6b7280"];

  // ============================================================ じゃんけん（同時に 出す：secret）
  const HAND = { g: { e: "✊", n: "グー" }, c: { e: "✌️", n: "チョキ" }, p: { e: "🖐️", n: "パー" } };
  const BEAT = { g: "c", c: "p", p: "g" };          // g は c に 勝つ
  const janken = {
    name: "じゃんけん", emoji: "✊", desc: "全員が 出すまで 手は かくれたまま。勝ちのこりで 1人に なるまで！",
    options: [{ key: "need", label: "何回 勝ったら 優勝？", choices: [[1, "1回"], [2, "2回"], [3, "3回"]], def: 2 }],
    state(room) {
      const players = room.players.map(p => p.name), need = +(room.opts.need || 2);
      const pts = Object.fromEntries(players.map(p => [p, 0]));
      let alive = [...players], match = 1, last = null, round = 0;
      const log = [];
      for (const m of room.moves) {
        if (m.k !== "reveal") continue;
        round++;
        const hands = m.d || {}, kinds = [...new Set(alive.map(p => hands[p]).filter(Boolean))];
        let kind = "aiko", winners = [];
        if (kinds.length === 2) {
          const win = BEAT[kinds[0]] === kinds[1] ? kinds[0] : kinds[1];
          winners = alive.filter(p => hands[p] === win); kind = "win";
        }
        last = { hands, alive: [...alive], kind, winners, match, champ: null };
        if (kind === "win") {
          alive = winners;
          if (alive.length === 1) { pts[alive[0]]++; last.champ = alive[0]; alive = [...players]; match++; }
        }
        log.push(last);
      }
      const best = players.find(p => pts[p] >= need);
      return { players, need, pts, alive, match, round, last, log,
               over: best ? { winners: [best], text: `${best} さんが ${need}回 勝って 優勝！（${players.map(p => p + " " + pts[p] + "勝").join("・")}）` } : null };
    },
    view: {
      props: ["room", "me", "st", "act"],
      setup(props) {
        const shown = ref(props.st.round), anim = ref(false);
        watch(() => props.st.round, (n, o) => { if (n > o) { anim.value = true; setTimeout(() => { anim.value = false; shown.value = n; }, 1300); } else shown.value = n; });
        const amIn = computed(() => props.st.alive.includes(props.me));
        const sent = computed(() => props.room.secretRound === props.st.round && props.room.secretIn.includes(props.me));
        const pick = k => props.act("secret", { round: props.st.round, need: props.st.alive, d: k });
        const msg = computed(() => {
          const l = props.st.last; if (!l) return "";
          if (l.kind === "aiko") return "あいこ！ もう一回";
          if (l.champ) return `${l.champ} さんの 勝ち！（${l.match}試合目）`;
          return `${l.winners.join("・")} さんが 勝ちのこり`;
        });
        return { HAND, shown, anim, amIn, sent, pick, msg };
      },
      template: `
      <div class="jk">
        <div class="jk-score"><div v-for="p in st.players" :key="p" class="jk-p" :class="{ out: !st.alive.includes(p) && room.status === 'play' }">
          <b>{{ p }}</b><span>{{ '★'.repeat(st.pts[p]) }}<i>{{ '☆'.repeat(Math.max(0, st.need - st.pts[p])) }}</i></span></div></div>
        <div class="jk-stage">
          <div v-if="anim" class="jk-anim">じゃん・けん・ぽん！</div>
          <template v-else-if="st.last">
            <div class="jk-hands"><div v-for="p in st.last.alive" :key="p" class="jk-h" :class="{ win: st.last.winners.includes(p) }">
              <span>{{ HAND[st.last.hands[p]] ? HAND[st.last.hands[p]].e : '？' }}</span><small>{{ p }}</small></div></div>
            <div class="jk-msg">{{ msg }}</div>
          </template>
          <div v-else class="jk-msg">{{ st.match }}試合目。手を えらんでね</div>
        </div>
        <template v-if="room.status === 'play'">
          <div v-if="!amIn" class="note">今回は 見学中（勝ちのこりが 決まるまで 待ってね）</div>
          <div v-else-if="sent" class="note">出しました：<b>{{ HAND[room.mine] ? HAND[room.mine].e + ' ' + HAND[room.mine].n : '' }}</b>　みんなを 待っています…</div>
          <div v-else class="jk-btns"><button v-for="(h, k) in HAND" :key="k" class="jk-b" @click="pick(k)"><span>{{ h.e }}</span>{{ h.n }}</button></div>
          <div class="waiting"><span v-for="p in st.alive" :key="p" :class="{ ok: room.secretRound === st.round && room.secretIn.includes(p) }">{{ p }} {{ room.secretRound === st.round && room.secretIn.includes(p) ? '✔' : '…' }}</span></div>
        </template>
      </div>`,
    },
  };

  // ============================================================ くじ引き（あみだ。場所えらび：free、ひらく：主催者）
  function amidaBoard(room) {
    const n = room.players.length, r = rng(room.seed || 1), ROWS = 10, rungs = [];
    for (let y = 0; y < ROWS; y++) {
      let prev = -2;
      for (let i = 0; i < n - 1; i++) if (i !== prev + 1 && r() < 0.42) { rungs.push({ y, i }); prev = i; }
    }
    for (let i = 0; i < n - 1; i++) if (!rungs.some(g => g.i === i)) rungs.push({ y: Math.floor(r() * ROWS), i });  // どの すきまにも 1本は
    const prizes = room.opts.mode === "rank" ? shuffle([...Array(n)].map((_, i) => `${i + 1}位`), r)
      : shuffle(["あたり", ...Array(n - 1).fill("はずれ")], r);
    return { n, ROWS, rungs: rungs.sort((a, b) => a.y - b.y), prizes };
  }
  function amidaTrace(b, col) {
    const pts = [[col, 0]]; let c = col;
    for (let y = 0; y < b.ROWS; y++) {
      const g = b.rungs.find(g => g.y === y && (g.i === c || g.i === c - 1));
      if (g) { pts.push([c, y + 0.5]); c = g.i === c ? c + 1 : c - 1; pts.push([c, y + 0.5]); }
    }
    pts.push([c, b.ROWS]);
    return { end: c, pts };
  }
  const amida = {
    name: "くじ引き", emoji: "🎁", desc: "あみだくじ。みんなが 自分の 端末で 場所を えらんで、いっせいに ひらく！",
    options: [{ key: "mode", label: "あそびかた", choices: [["hit", "あたりは 1人"], ["rank", "じゅんい 決め"]], def: "hit" }],
    state(room) {
      const players = room.players.map(p => p.name), b = amidaBoard(room);
      const picks = {}; let opened = false;
      for (const m of room.moves) {
        const d = m.d || {};
        if (d.k === "pick" && players.includes(m.by) && !(m.by in picks) && d.col >= 0 && d.col < b.n && !Object.values(picks).includes(d.col)) picks[m.by] = d.col;
        if (d.k === "open" && Object.keys(picks).length === players.length) opened = true;
      }
      const res = {};
      if (opened) for (const p of players) res[p] = b.prizes[amidaTrace(b, picks[p]).end];
      let over = null;
      if (opened) {
        const order = room.opts.mode === "rank" ? [...players].sort((x, y) => parseInt(res[x]) - parseInt(res[y])) : players;
        const hit = room.opts.mode === "rank" ? [order[0]] : players.filter(p => res[p] === "あたり");
        over = { winners: hit, text: order.map(p => `${p}：${res[p]}`).join("・") };
      }
      return { players, b, picks, opened, res, over, all: Object.keys(picks).length === players.length };
    },
    view: {
      props: ["room", "me", "st", "act"],
      setup(props) {
        const W = 64, H = 26, X = i => 32 + i * W, Y = y => 46 + y * H;
        const owner = computed(() => Object.fromEntries(Object.entries(props.st.picks).map(([p, c]) => [c, p])));
        const color = p => COLORS[props.st.players.indexOf(p) % COLORS.length];
        const mine = computed(() => props.st.picks[props.me]);
        const pathOf = p => amidaTrace(props.st.b, props.st.picks[p]).pts.map(([c, y]) => `${X(c)},${Y(y)}`).join(" ");
        const pick = c => { if (mine.value === undefined && owner.value[c] === undefined) props.act("free", { d: { k: "pick", col: c } }); };
        const open = () => props.act("free", { d: { k: "open" } });
        return { W, H, X, Y, owner, color, mine, pathOf, pick, open };
      },
      template: `
      <div class="am">
        <svg :viewBox="'0 0 ' + (X(st.b.n - 1) + 32) + ' ' + (Y(st.b.ROWS) + 46)" class="am-svg">
          <g v-for="c in st.b.n" :key="'c' + c">
            <line :x1="X(c - 1)" :y1="Y(0)" :x2="X(c - 1)" :y2="Y(st.b.ROWS)" class="am-v"/>
            <g class="am-top" :class="{ free: owner[c - 1] === undefined && mine === undefined && room.status === 'play' }" @click="pick(c - 1)">
              <circle :cx="X(c - 1)" :cy="20" r="16" :fill="owner[c - 1] ? color(owner[c - 1]) : '#fff'" :stroke="owner[c - 1] ? color(owner[c - 1]) : '#c9bfd3'" stroke-width="2"/>
              <text :x="X(c - 1)" :y="25" text-anchor="middle" class="am-n" :fill="owner[c - 1] ? '#fff' : '#8a7f92'">{{ owner[c - 1] ? owner[c - 1].slice(0, 2) : c }}</text>
            </g>
            <text :x="X(c - 1)" :y="Y(st.b.ROWS) + 26" text-anchor="middle" class="am-prize" :class="{ hit: st.opened && st.b.prizes[c - 1] === 'あたり' }">{{ st.opened ? st.b.prizes[c - 1] : '？' }}</text>
          </g>
          <g v-if="st.opened">
            <line v-for="(g, k) in st.b.rungs" :key="'r' + k" :x1="X(g.i)" :y1="Y(g.y + 0.5)" :x2="X(g.i + 1)" :y2="Y(g.y + 0.5)" class="am-h"/>
            <polyline v-for="p in st.players" :key="'p' + p" :points="pathOf(p)" class="am-path" :stroke="color(p)"/>
          </g>
          <rect v-else :x="12" :y="Y(0.3)" :width="X(st.b.n - 1) + 8" :height="Y(st.b.ROWS - 0.6) - Y(0)" rx="10" class="am-cover"/>
          <text v-if="!st.opened" :x="(X(st.b.n - 1) + 32) / 2" :y="Y(st.b.ROWS / 2) + 6" text-anchor="middle" class="am-q">ひらくまで ひみつ</text>
        </svg>
        <div v-if="st.opened" class="am-res"><span v-for="p in st.players" :key="p" :style="{ borderColor: color(p) }"><b :style="{ color: color(p) }">{{ p }}</b> {{ st.res[p] }}</span></div>
        <template v-else-if="room.status === 'play'">
          <div class="note" v-if="mine === undefined">上の まるを おして、自分の 場所を えらんでね</div>
          <div class="note" v-else-if="!st.all">えらんだよ！ みんなを 待っています（{{ Object.keys(st.picks).length }}/{{ st.players.length }}）</div>
          <div v-if="st.all"><button v-if="room.host === me" class="btn pri wide" @click="open">ひらく！</button>
            <div v-else class="note">{{ room.host }} さんが ひらくのを 待っています…</div></div>
        </template>
      </div>`,
    },
  };

  // ============================================================ チェス（交互に 指す：move）
  const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
  const chess = {
    name: "チェス", emoji: "♟️", desc: "交互に 指す 本格チェス。持ち時間・投了・引き分けの 申し出つき。",
    options: [
      { key: "first", label: "白（先手）", choices: [["host", "部屋を 作った人"], ["guest", "あとから 入った人"]], def: "host" },
      { key: "clock", label: "持ち時間（1人）", choices: [[0, "なし"], [5, "5分"], [10, "10分"], [30, "30分"]], def: 0 },
    ],
    state(room) {
      const E = window.ChessEngine, g = new E.Game(), players = room.players.map(p => p.name);
      const sans = [], ucis = [], times = []; let bad = false;
      for (const m of room.moves) {
        if (m.k === "x") continue;
        const mv = g.findMove(String(m.d || ""));
        if (!mv) { bad = true; break; }
        sans.push(g.san(mv)); g.make(mv); ucis.push(String(m.d)); times.push(m.t);
      }
      const side = { w: players[0], b: players[1] }, status = g.status();
      // 持ち時間：それぞれの 手番に かかった 時間を 足す
      const lim = +(room.opts.clock || 0) * 60, used = { w: 0, b: 0 };
      let prevT = room.started || (times[0] || room.now);
      times.forEach((t, i) => { used[i % 2 ? "b" : "w"] += t - prevT; prevT = t; });
      let over = null;
      const R = { checkmate: "チェックメイト", stalemate: "ステイルメイト（引き分け）", fifty: "50手ルールで 引き分け", repetition: "同じ形が 3回で 引き分け", insufficient: "駒が たりないので 引き分け" };
      if (status.over) over = status.winner ? { winners: [side[status.winner]], text: `${R[status.reason]}！ ${side[status.winner]} さんの 勝ち（${sans.length}手）` }
        : { draw: true, winners: [], text: R[status.reason] };
      return { E, g, players, side, sans, ucis, status, bad, lim, used, prevT, over, turn: g.turn, last: ucis[ucis.length - 1] || "" };
    },
    view: {
      props: ["room", "me", "st", "act"],
      setup(props) {
        const E = window.ChessEngine;      // 「待った」は 相手が「いいよ」を 押したときだけ もどる（online.py の answer）
        const sel = ref(-1), promo = ref(null), tick = ref(0), offset = ref(0);
        setInterval(() => tick.value++, 500);
        watch(() => props.room.now, n => { offset.value = n - Date.now() / 1000; }, { immediate: true });
        const myColor = computed(() => props.st.side.w === props.me ? "w" : props.st.side.b === props.me ? "b" : null);
        const flip = computed(() => myColor.value === "b");
        const squares = computed(() => { const out = []; for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) out.push(r * 8 + f); return flip.value ? out.reverse() : out; });
        const myTurn = computed(() => props.room.status === "play" && myColor.value === props.st.turn && !props.st.status.over);
        const targets = computed(() => sel.value < 0 ? [] : props.st.status.over ? [] : (props.st.status.moves || []).filter(m => m.from === sel.value));
        const lastSq = computed(() => props.st.last ? [E.sqFrom(props.st.last.slice(0, 2)), E.sqFrom(props.st.last.slice(2, 4))] : []);
        const checkSq = computed(() => props.st.status.check ? props.st.g.kings[props.st.turn] : -1);
        function tap(sq) {
          if (!myTurn.value) return;
          const p = props.st.g.board[sq];
          const t = targets.value.filter(m => m.to === sq);
          if (t.length) {
            if (t.length > 1 || t[0].promo) { promo.value = t; return; }
            send(t[0]); return;
          }
          sel.value = p && E.colorOf(p) === myColor.value ? sq : -1;
        }
        function send(m) { props.act("move", { ply: props.room.moves.length, d: E.uci(m) }); sel.value = -1; promo.value = null; }
        const left = c => {           // のこり 時間（秒）
          void tick.value; const st = props.st; if (!st.lim) return null;
          let u = st.used[c];
          if (props.room.status === "play" && st.turn === c) u += Date.now() / 1000 + offset.value - st.prevT;
          return Math.max(0, st.lim - u);
        };
        watch(tick, () => {             // 時間切れ（手番の 人の 時間が 0）→ 決着
          const st = props.st, c = st.turn;
          if (st.lim && props.room.status === "play" && left(c) === 0 && !st.over)
            props.act("end", { result: { winners: [st.side[c === "w" ? "b" : "w"]], text: `${st.side[c]} さんの 時間切れ` } });
        });
        const fmt = s => s == null ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
        const glyph = p => GLYPH[E.typeOf(p)] + "\uFE0E";   // 絵文字ではなく 文字で（iPhone で ♟ が 黒い 絵文字に ならないように）
        const pairs = computed(() => { const out = []; for (let i = 0; i < props.st.sans.length; i += 2) out.push([i / 2 + 1, props.st.sans[i], props.st.sans[i + 1] || ""]); return out.slice(-8); });
        const myMoves = computed(() => props.room.moves.filter(m => m.by === props.me && m.k !== "x").length);
        return { E, sel, promo, myColor, flip, squares, myTurn, targets, lastSq, checkSq, tap, send, left, fmt, glyph, pairs, myMoves };
      },
      template: `
      <div class="ch">
        <div class="ch-side" :class="{ turn: st.turn === (flip ? 'w' : 'b') && room.status === 'play' }">
          <span class="dot" :class="flip ? 'w' : 'b'"></span>{{ st.side[flip ? 'w' : 'b'] }}<b v-if="st.lim" class="clk">{{ fmt(left(flip ? 'w' : 'b')) }}</b></div>
        <div class="ch-board">
          <div v-for="sq in squares" :key="sq" class="sq" @click="tap(sq)"
            :class="[((sq >> 3) + (sq & 7)) % 2 ? 'l' : 'd', { sel: sel === sq, last: lastSq.includes(sq), chk: checkSq === sq, tgt: targets.some(m => m.to === sq) }]">
            <span v-if="st.g.board[sq]" class="pc" :class="E.colorOf(st.g.board[sq])">{{ glyph(st.g.board[sq]) }}</span>
            <i v-if="targets.some(m => m.to === sq)" :class="st.g.board[sq] ? 'cap' : 'mv'"></i>
          </div>
        </div>
        <div class="ch-side" :class="{ turn: st.turn === (flip ? 'b' : 'w') && room.status === 'play' }">
          <span class="dot" :class="flip ? 'b' : 'w'"></span>{{ st.side[flip ? 'b' : 'w'] }}（あなた）<b v-if="st.lim" class="clk">{{ fmt(left(flip ? 'b' : 'w')) }}</b></div>
        <div class="note" v-if="room.status === 'play'">{{ st.bad ? 'ルールに 合わない 手が とどいたので、とまっています' : myTurn ? (st.status.check ? 'チェック！ あなたの 番です' : 'あなたの 番です') : (st.side[st.turn] + ' さんの 番です…') }}</div>
        <div class="ch-moves" v-if="pairs.length"><span v-for="p in pairs" :key="p[0]"><i>{{ p[0] }}.</i> {{ p[1] }} {{ p[2] }}</span></div>
        <div v-if="promo" class="ch-promo"><span>どの 駒に なる？</span>
          <button v-for="m in promo" :key="m.promo" @click="send(m)"><span class="pc" :class="myColor">{{ glyph(myColor === 'w' ? m.promo.toUpperCase() : m.promo) }}</span></button></div>
        <div class="ch-acts" v-if="room.status === 'play' && myColor">
          <button class="btn" @click="act('offer', { what: 'undo' })" :disabled="!!(room.offer && room.offer.by === me) || !myMoves">{{ room.offer && room.offer.by === me && room.offer.what === 'undo' ? '待ったを お願い中…' : '待った（1手もどす）' }}</button>
          <button class="btn" @click="act('offer', { what: 'draw' })" :disabled="!!(room.offer && room.offer.by === me)">{{ room.offer && room.offer.by === me && room.offer.what === 'draw' ? '引き分けを 申し出中…' : '引き分けを 申し出る' }}</button>
          <button class="btn ng" @click="act('resign', {}, '投了しますか？')">投了する</button>
        </div>
        <div v-if="room.offer && room.offer.by !== me && room.status === 'play'" class="offer">
          {{ room.offer.by }} さんから {{ room.offer.what === 'undo' ? '「待った」（1手もどしたい）の お願い' : '引き分けの 申し出' }}
          <button class="btn pri" @click="act('answer', { yes: true })">{{ room.offer.what === 'undo' ? 'いいよ' : '受ける' }}</button><button class="btn" @click="act('answer', { yes: false })">ことわる</button></div>
      </div>`,
    },
  };

  // ============================================================ マス目の ゲーム（オセロ・五目並べ。ルールは boardgames.js）
  // 手：マスの 番号（オセロの パスは −1）。黒（先手）＝ players[0]。打てる 所が ない 人の 画面が 自動で パスを 送る
  function gridGame(key, emoji, desc) {
    const R = () => window.BoardGames[key];
    return {
      name: window.BoardGames[key].name, emoji, desc,
      options: [{ key: "first", label: "黒（先手）", choices: [["host", "部屋を 作った人"], ["guest", "あとから 入った人"]], def: "host" }],
      state(room) {
        const g = R(), players = room.players.map(p => p.name);
        let s = g.init(), bad = false;
        for (const m of room.moves) {
          if (m.k === "x") continue;
          const i = +m.d, legal = g.legal(s);
          const n = i < 0 ? (key === "othello" && !legal.length ? g.play(s, -1) : null) : legal.includes(i) ? g.play(s, i) : null;
          if (!n) { bad = true; break; }
          s = n;
        }
        const side = { 1: players[0], 2: players[1] }, o = g.over(s);
        const over = o ? (o.winner ? { winners: [side[o.winner]], text: `${side[o.winner]} さんの 勝ち！ ${o.text}` } : { draw: true, winners: [], text: "引き分け " + o.text }) : null;
        return { g, s, side, bad, over, line: o && o.line ? o.line : [], legal: o ? [] : g.legal(s), score: key === "othello" ? g.score(s) : null };
      },
      view: {
        props: ["room", "me", "st", "act"],
        setup(props) {
          const myColor = computed(() => props.st.side[1] === props.me ? 1 : props.st.side[2] === props.me ? 2 : 0);
          const myTurn = computed(() => props.room.status === "play" && !props.st.over && myColor.value === props.st.s.turn);
          const N = computed(() => props.st.g.N);
          const sent = ref(-2);
          watch(() => [myTurn.value, props.st.legal.length, props.room.moves.length], () => {   // 打てる 所が ない → パスを 送る
            if (key === "othello" && myTurn.value && !props.st.legal.length && sent.value !== props.room.moves.length) {
              sent.value = props.room.moves.length;
              setTimeout(() => props.act("move", { ply: props.room.moves.length, d: -1 }), 900);
            }
          }, { immediate: true });
          const tap = i => { if (myTurn.value && props.st.legal.includes(i)) props.act("move", { ply: props.room.moves.length, d: i }); };
          const stars = [48, 56, 112, 168, 176];
          const sq = computed(() => key === "othello" ? "var(--sq-othello, min(11vw, 52px))" : "var(--sq-gomoku, min(6.2vw, 30px))");   // 画面いっぱいの ときは app.js が きめる
          return { key, myColor, myTurn, N, tap, stars, sq };
        },
        template: `
        <div class="bgm">
          <div class="bg-info">
            <span :class="{ turn: st.s.turn === 1 && room.status === 'play' }"><i class="stone b"></i>{{ st.side[1] }}<b v-if="st.score">{{ st.score[0] }}</b></span>
            <span :class="{ turn: st.s.turn === 2 && room.status === 'play' }"><i class="stone w"></i>{{ st.side[2] }}<b v-if="st.score">{{ st.score[1] }}</b></span>
          </div>
          <div :class="['bgrid', key]" :style="{ gridTemplateColumns: 'repeat(' + N + ', ' + sq + ')', '--sq': sq }">
            <div v-for="(v, i) in st.s.b" :key="i" class="cell" @click="tap(i)"
              :class="{ can: myTurn && key === 'othello' && st.legal.includes(i), last: st.s.last === i, win: st.line.includes(i), play: myTurn && !v,
                        eT: i < N, eB: i >= N * (N - 1), eL: i % N === 0, eR: i % N === N - 1, star: key === 'gomoku' && stars.includes(i) }">
              <span v-if="v" :class="['disc', v === 1 ? 'b' : 'w', { flip: st.s.flipped && st.s.flipped.includes(i) }]" :key="i + '-' + v"></span>
            </div>
          </div>
          <div class="note" v-if="room.status === 'play'">{{ st.bad ? 'ルールに 合わない 手が とどいたので、とまっています'
            : myTurn ? (key === 'othello' && !st.legal.length ? '打てる 所が ないので パスします…' : 'あなたの 番です') : (st.side[st.s.turn] + ' さんの 番です…') }}</div>
          <div class="ch-acts" v-if="room.status === 'play' && myColor">
            <button class="btn" @click="act('offer', { what: 'undo' })" :disabled="!!(room.offer && room.offer.by === me) || !room.moves.some(m => m.by === me && m.k !== 'x')">{{ room.offer && room.offer.by === me && room.offer.what === 'undo' ? '待ったを お願い中…' : '待った（1手もどす）' }}</button>
            <button class="btn ng" @click="act('resign', {}, '投了しますか？')">投了する</button>
          </div>
          <div v-if="room.offer && room.offer.by !== me && room.status === 'play'" class="offer">
            {{ room.offer.by }} さんから {{ room.offer.what === 'undo' ? '「待った」（1手もどしたい）の お願い' : '引き分けの 申し出' }}
            <button class="btn pri" @click="act('answer', { yes: true })">{{ room.offer.what === 'undo' ? 'いいよ' : '受ける' }}</button><button class="btn" @click="act('answer', { yes: false })">ことわる</button></div>
        </div>`,
      },
    };
  }
  const othello = gridGame("othello", "⚫", "はさんで ひっくり返す 定番ゲーム。角を とったら 強い！");
  const gomoku = gridGame("gomoku", "⚪", "たて・よこ・ななめに 5つ ならべたら 勝ち。");


  // ============================================================ ババ抜き（トランプ。ロボも 入れられる）
  // 手：{k:"draw", from, i}（i＝相手の 手札の 左から 何枚目）／{k:"ord", o:[カード…]}（自分の 手札の 並べかえ。順番は 関係ない）
  // 指の 位置・待った は room.live（メモリだけ）
  const SUIT = { S: "♠", H: "♥", D: "♦", C: "♣" }, RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const rankOf = c => c === "JK" ? 0 : +c.slice(1), cardName = c => c === "JK" ? "ババ（ジョーカー）" : SUIT[c[0]] + RANKS[rankOf(c)];
  const isRed = c => c[0] === "H" || c[0] === "D";
  function dropPairs(hand) {                 // 同じ 数字の 2枚を 捨てる（3枚なら 1枚 のこる）
    const keep = [], seen = {};
    for (const c of hand) { const k = rankOf(c); if (k && seen[k] !== undefined) { keep.splice(keep.indexOf(seen[k]), 1); delete seen[k]; } else { if (k) seen[k] = c; keep.push(c); } }
    return keep;
  }
  const baba = {
    name: "ババ抜き", emoji: "🃏", desc: "となりの 人から 1枚ずつ 引いて ペアを 捨てる。さいごに ババを 持っていた 人の 負け！ロボも 入れられるよ",
    options: [],
    state(room) {
      const players = room.players.map(p => p.name), n = players.length, r = rng(room.seed || 1);
      const deck = shuffle([...["S", "H", "D", "C"].flatMap(su => Array.from({ length: 13 }, (_, i) => su + (i + 1))), "JK"], r);
      const hands = Object.fromEntries(players.map(p => [p, []]));
      deck.forEach((c, i) => hands[players[i % n]].push(c));
      for (const p of players) hands[p] = shuffle(dropPairs(hands[p]), r);   // はじめの 並びは ばらばら（ババの 場所が わからないように）
      const done = players.filter(p => !hands[p].length);
      const active = () => players.filter(p => hands[p].length);
      const nextOf = i => { for (let k = 1; k <= n; k++) { const q = players[(i + k) % n]; if (hands[q].length && k < n) return q; } return null; };
      let turn = active()[0] || players[0], draws = 0, last = null;
      const log = [];
      for (const m of room.moves) {
        const d = m.d || {};
        if (d.k === "ord") {
          const h = hands[m.by], o = Array.isArray(d.o) ? d.o : [];
          if (h && o.length === h.length && o.every(c => h.includes(c)) && new Set(o).size === o.length) hands[m.by] = [...o];
          continue;
        }
        if (d.k !== "draw" || active().length < 2 || m.by !== turn) continue;
        const from = nextOf(players.indexOf(turn));
        if (d.from !== from || !(d.i >= 0 && d.i < hands[from].length)) continue;
        const card = hands[from].splice(d.i, 1)[0], h = hands[turn];
        const mate = card !== "JK" ? h.find(c => rankOf(c) === rankOf(card)) : null;
        if (mate) h.splice(h.indexOf(mate), 1); else h.push(card);
        draws++;
        last = { by: turn, from, card, mate, i: d.i, n: draws };
        log.push(last);
        for (const q of [from, turn]) if (!hands[q].length && !done.includes(q)) done.push(q);
        if (active().length >= 2) turn = nextOf(players.indexOf(turn));      // 引いた 人の つぎの 人（あがった 人は とばす）
      }
      const alive = active();
      let over = null;
      if (alive.length === 1 && n >= 2) {
        const loser = alive[0];
        over = { winners: players.filter(p => p !== loser), loser,
                 text: done.map((p, i) => `${i + 1}位 ${p}`).join("・") + `／ババを 持っていたのは ${loser} さん` };
      }
      const from = alive.length >= 2 ? nextOf(players.indexOf(turn)) : null;
      return { players, hands, done, turn, from, draws, last, log, alive, over };
    },
    view: {
      props: ["room", "me", "st", "act"],
      setup(props) {
        const st = computed(() => props.st);
        const live = computed(() => props.room.live || {});
        const now = computed(() => props.room.now || Date.now() / 1000);
        const isCpu = name => (props.room.players.find(p => p.name === name) || {}).cpu;
        const myTurn = computed(() => !st.value.over && st.value.turn === props.me);
        const beingDrawn = computed(() => !st.value.over && st.value.from === props.me);
        const waitLeft = name => { const w = (live.value[name] || {}).wait || 0; return Math.max(0, Math.ceil(w - now.value)); };
        const opps = computed(() => { const P = st.value.players, i = Math.max(0, P.indexOf(props.me)); return [...P.slice(i + 1), ...P.slice(0, i)]; });

        // ---- 自分の 手札（並べかえは すぐ 画面に 出して、サーバーへも 送る）----
        const local = ref(null);
        const hand = computed(() => {
          const h = st.value.hands[props.me] || [], o = local.value;
          return o && o.length === h.length && o.every(c => h.includes(c)) ? o : h;
        });
        watch(() => (st.value.hands[props.me] || []).join(","), () => {
          const h = st.value.hands[props.me] || [], o = local.value;
          if (o && !(o.length === h.length && o.every(c => h.includes(c)))) local.value = null;   // 引いた・引かれた → サーバーの 並びに もどす
        });
        function setOrder(o) {
          local.value = [...o];
          props.act("loose", { d: { k: "ord", o: [...o] } });
        }
        const shuffleMine = () => { const r = rng(Date.now() & 0x7fffffff); setOrder(shuffle(hand.value, r)); pickSwap.value = -1; };
        const sortMine = () => { setOrder([...hand.value].sort((a, b) => (rankOf(a) || 99) - (rankOf(b) || 99) || a.localeCompare(b))); pickSwap.value = -1; };
        // タップで 選んで、べつの カードを タップ → そこへ 動かす／ドラッグでも 動かせる
        const pickSwap = ref(-1), drag = ref(null);
        function cardDown(e, i) {
          drag.value = { i, x: e.clientX, y: e.clientY, moved: false, order: [...hand.value], to: i };
          try { e.target.setPointerCapture(e.pointerId); } catch (er) {}
        }
        function cardMove(e) {
          const d = drag.value; if (!d) return;
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
          d.moved = true;
          const el = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset && x.dataset.bbi !== undefined);
          if (!el) return;
          const j = +el.dataset.bbi; if (j === d.to) return;
          const o = [...d.order]; const [c] = o.splice(d.i, 1); o.splice(j, 0, c);
          d.to = j; local.value = o;
        }
        function cardUp(e, i) {
          const d = drag.value; drag.value = null;
          if (d && d.moved) { if (d.to !== d.i) setOrder(local.value); else local.value = d.order; return; }
          if (pickSwap.value < 0) { pickSwap.value = i; return; }
          if (pickSwap.value === i) { pickSwap.value = -1; return; }
          const o = [...hand.value]; const [c] = o.splice(pickSwap.value, 1); o.splice(i, 0, c);
          pickSwap.value = -1; setOrder(o);
        }
        // 引かれる 側に 見える「相手の 指」
        const finger = computed(() => {
          if (!beingDrawn.value) return -1;
          const v = live.value[st.value.turn] || {};
          return typeof v.f === "number" && now.value - (v.ft || 0) < 30 ? v.f : -1;
        });
        // 待った
        const mattaKey = computed(() => String(st.value.draws));
        const mattaLeft = computed(() => { const v = live.value[props.me] || {}; return v.mk === mattaKey.value ? 2 - (v.mc || 0) : 2; });
        const matta = on => props.act("matta", { on, key: mattaKey.value });

        // ---- 引く 側 ----
        const sel = ref(-1);
        watch(() => st.value.draws + "|" + st.value.turn, () => { sel.value = -1; });
        const fromN = computed(() => st.value.from ? (st.value.hands[st.value.from] || []).length : 0);
        let lastLive = 0;
        function point(i) {
          if (!myTurn.value) return;
          if (sel.value === i) { take(); return; }
          sel.value = i;
          const t = Date.now(); if (t - lastLive > 250) { lastLive = t; props.act("live", { f: i }); }
        }
        function take() {
          if (!myTurn.value || sel.value < 0 || waitLeft(st.value.from)) return;
          const alive = st.value.alive.length;
          props.act("move", { ply: props.room.moves.length, d: { k: "draw", from: st.value.from, i: sel.value }, save: (st.value.draws + 1) % alive === 0 });
        }

        // ---- ロボ（部屋に いる 人の うち、いちばん 前の 人の 画面が 代わりに 引く）----
        const driver = computed(() => (props.room.players.find(p => !p.cpu && p.on) || {}).name);
        let cpuPly = -1;
        const timer = setInterval(() => {
          const s = st.value;
          if (s.over || props.room.status !== "play" || driver.value !== props.me || !isCpu(s.turn) || !s.from) return;
          if (waitLeft(s.from)) return;
          const ply = props.room.moves.length;
          if (cpuPly === ply) return;
          cpuPly = ply;
          const n = (s.hands[s.from] || []).length;
          setTimeout(() => {
            if (!props.room || props.room.moves.length !== ply || waitLeft(s.from)) { cpuPly = -1; return; }
            props.act("move", { ply, as: s.turn, d: { k: "draw", from: s.from, i: Math.floor(Math.random() * n) }, save: (s.draws + 1) % s.alive.length === 0 });
          }, 900 + Math.random() * 1300);
        }, 500);
        Vue.onUnmounted(() => clearInterval(timer));

        // ---- 文 ----
        const lastText = computed(() => {
          const l = st.value.last; if (!l) return "カードを 配って、ペアを 捨てたよ。";
          const who = l.by === props.me ? "あなた" : l.by + " さん", whom = l.from === props.me ? "あなた" : l.from + " さん";
          if (l.by === props.me) return `${whom}から ${cardName(l.card)} を 引いた` + (l.mate ? " → ペアで 捨てた！" : l.card === "JK" ? " … ババだ！" : "");
          if (l.from === props.me) return `${who}に ${cardName(l.card)} を 引かれた` + (l.mate ? "（ペアで 捨てられた）" : "");
          return `${who}が ${whom}から 1枚 引いた` + (l.mate ? "（ペアで 捨てた）" : "");
        });
        const statusText = computed(() => {
          const s = st.value;
          if (s.over) return s.over.loser === props.me ? "ババが のこっちゃった…" : "あがり！";
          if (s.done.includes(props.me)) return `あがり！（${s.done.indexOf(props.me) + 1}位）みんなを 見守ってね`;
          if (myTurn.value) return waitLeft(s.from) ? `${s.from} さんが「待った！」中…（あと ${waitLeft(s.from)} 秒）` : `${s.from} さんの カードを 1枚 えらんでね（もう一度 タップで 引く）`;
          if (beingDrawn.value) return `${s.turn} さんが あなたの カードを えらんでいます…`;
          return `${s.turn} さんが ${s.from} さんから 引く 番です`;
        });
        return { st, live, myTurn, beingDrawn, waitLeft, opps, hand, isCpu, SUIT, RANKS, rankOf, isRed, cardName,
                 shuffleMine, sortMine, pickSwap, drag, cardDown, cardMove, cardUp, finger, matta, mattaLeft,
                 sel, fromN, point, take, lastText, statusText };
      },
      template: `
      <div class="bb">
        <div class="bb-opps">
          <div v-for="p in opps" :key="p" class="bb-opp" :class="{ turn: st.turn === p && !st.over, target: st.from === p && !st.over, out: st.done.includes(p) }">
            <div class="bb-nm">{{ p }}<small v-if="st.done.includes(p)">あがり {{ st.done.indexOf(p) + 1 }}位</small><small v-else>{{ (st.hands[p] || []).length }}枚</small></div>
            <div class="bb-mini"><i v-for="k in Math.min(12, (st.hands[p] || []).length)" :key="k"></i></div>
            <div v-if="waitLeft(p)" class="bb-wait">待った！ {{ waitLeft(p) }}</div>
          </div>
        </div>
        <div class="bb-msg"><b>{{ statusText }}</b><small>{{ lastText }}</small></div>

        <div v-if="myTurn" class="bb-pick" :class="{ waiting: waitLeft(st.from) }">
          <div class="bb-pickh">{{ st.from }} さんの カード（{{ fromN }}枚）</div>
          <div class="bb-backs">
            <button v-for="i in fromN" :key="i" class="bb-back" :class="{ on: sel === i - 1 }" @click="point(i - 1)"></button>
          </div>
          <button class="btn pri" :disabled="sel < 0 || !!waitLeft(st.from)" @click="take">このカードを 引く</button>
        </div>

        <div class="bb-me" :class="{ drawn: beingDrawn }">
          <div class="bb-meh">あなたの 手札（{{ hand.length }}枚）<small v-if="hand.length > 1">ドラッグ か、2枚を じゅんに タップで 並べかえ</small></div>
          <div class="bb-hand" @pointermove="cardMove">
            <div v-for="(c, i) in hand" :key="c" class="bb-card" :class="{ red: isRed(c), jk: c === 'JK', sel: pickSwap === i, lift: drag && drag.moved && drag.order[drag.i] === c, fing: finger === i }"
                 :data-bbi="i" @pointerdown="cardDown($event, i)" @pointerup="cardUp($event, i)">
              <template v-if="c === 'JK'"><b>🃏</b><small>ババ</small></template>
              <template v-else><b>{{ RANKS[rankOf(c)] }}</b><small>{{ SUIT[c[0]] }}</small></template>
              <span v-if="finger === i" class="bb-finger">👆</span>
            </div>
            <div v-if="!hand.length" class="muted small">手札は もう ないよ</div>
          </div>
          <div class="bb-tools" v-if="hand.length && !st.over">
            <button class="btn" @click="shuffleMine">🔀 シャッフル</button>
            <button class="btn" @click="sortMine">🔢 数字順</button>
            <template v-if="beingDrawn">
              <button v-if="waitLeft(me)" class="btn pri" @click="matta(false)">どうぞ（あと {{ waitLeft(me) }} 秒）</button>
              <button v-else class="btn warn" :disabled="mattaLeft <= 0" @click="matta(true)">✋ 待った！（のこり {{ mattaLeft }}回）</button>
            </template>
          </div>
        </div>
      </div>`,
    },
  };

  window.ONLINE_GAMES = { janken, amida, chess, othello, gomoku, baba };
  window.ONLINE_SOON = [];
})();
