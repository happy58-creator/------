/* オセロ・五目並べ（ひとり用：CPU対戦・2人対戦）。ルールと CPU は boardgames.js（オンライン対戦と 共通）。
   チェスと 同じ しくみ：はじめたら 画面いっぱい・CPU が ふきだしで ひとこと・ヒント・1手もどす・続きから あそべる（この端末）
   Python へ：{ type: "game_over", id, game, mode, level, result, moves }（同じ ゲームは 1回だけ 記録） */
(function () {
  "use strict";
  const { createApp, reactive, computed, nextTick } = Vue;
  const BG = window.BoardGames;
  const LV = { easy: "かんたん", normal: "ふつう", hard: "つよい", expert: "さいきょう" };
  const HINTS = { easy: 8, normal: 5, hard: 3, expert: 2 };
  const KEY = "kz_boards_v1";
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pickOne = xs => xs[Math.floor(Math.random() * xs.length)];
  const STONE = { 1: "黒", 2: "白" };

  const TALK = {
    open: ["よろしくね！ 負けないよ😎", "さあ、はじめよう！", "どこから 攻めてくるかな？", "じっくり いこうね"],
    calm: ["ふむふむ…", "なるほど、そう来たか", "まだまだ 互角だよ", "次は どこに しようかな…", "いい勝負だね"],
    good: ["おっ、いい手！", "うーん、それは 痛いなあ😣", "やるね…！", "ちょっと 押されてきたかも"],
    bad: ["おや？ そこで いいの？😏", "チャンス、見つけちゃった！", "ふふふ…"],
    winning: ["このまま 押しきるよ！", "形勢は こっちが 有利だね😄", "あきらめないで、まだ 逆転できるよ？"],
    losing: ["くっ… 苦しくなってきた💦", "まいったな…", "でも まだ あきらめないよ！", "強いね…！"],
    // オセロ
    cornerLost: ["角を とられた…😭", "あっ、角が！ そこは 大事なのに…", "角かあ… やられた"],
    cornerGot: ["角、いただき！😆", "角を とったよ。ここは もう ひっくり返らない！", "よし、角ゲット！"],
    bigFlip: n => [`まとめて ${n}枚 ひっくり返した！`, `${n}枚 いただき😆`],
    bigFlipped: n => [`うわっ、${n}枚も！`, `${n}枚も 返された…💦`],
    cpuPass: ["打てるところが ない… パス💦", "うーん、パスするしか ない…"],
    youPass: ["パスだね。続けて 打つよ！", "打てるところが ないみたい。もう一回 わたしの 番！"],
    endO: ["もうすぐ 終盤！ 石の 数が 大事に なるよ", "あと 少しで 盤が うまるね"],
    // 五目並べ
    three: ["おっと、三つ ならんだ！ ふさがなきゃ", "三つ ならびだね。気をつけないと…"],
    four: ["4つ！ あぶない…💦", "リーチだね… 止めるよ！"],
    blocked: ["ふさいだよ！", "そこは 通さないよ😤", "あぶなかった〜"],
    myThree: ["三つ ならんだよ。どうする？", "ここを のばしたら…😏"],
    myFour: ["リーチ！ 止められるかな？", "4つ ならんだよ！"],
  };

  createApp({
    setup() {
      const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } })();
      const S = reactive({
        game: saved.game || "othello", mode: saved.mode || "cpu", color: saved.color || 1, level: saved.level || "normal",
        next: { mode: saved.mode || "cpu", color: saved.color || 1 },
        games: saved.games || {},          // ゲームごとの 局面の 記録 { othello: { hist: [局面...], id, mode, color, level, hints, reported } }
        thinking: false, hint: -1, sound: saved.sound !== false, full: false, wide: false, talk: "", talkLow: false, result: false, sq: 48, tick: 0,
      });
      const G = computed(() => BG[S.game]);
      const cur = computed(() => S.games[S.game]);
      const st = computed(() => cur.value ? cur.value.hist[cur.value.hist.length - 1] : G.value.init());
      const over = computed(() => G.value.over(st.value));
      const legal = computed(() => G.value.legal(st.value));
      const human = c => S.mode === "pvp" || c === S.color;
      const myTurn = computed(() => !over.value && !S.thinking && human(st.value.turn));
      const score = computed(() => S.game === "othello" ? G.value.score(st.value) : null);
      const winLine = computed(() => over.value && over.value.line ? over.value.line : []);
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ game: S.game, mode: S.mode, color: S.color, level: S.level, sound: S.sound, games: S.games })); } catch (e) {} };

      // ---- 音（置いた音）----
      let ac = null;
      function beep(f = 520, t = 0.07) {
        if (!S.sound) return;
        try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); const o = ac.createOscillator(), g = ac.createGain();
          o.frequency.value = f; o.type = "triangle"; g.gain.setValueAtTime(0.15, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + t);
          o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + t); } catch (e) {}
      }

      // ---- ゲームの 進行 ----
      function newGame() {
        S.mode = S.next.mode; S.color = S.next.color;
        S.games[S.game] = { hist: [G.value.init()], id: uid(), mode: S.mode, color: S.color, level: S.level, hints: 0, reported: false };
        S.hint = -1; S.result = false; S.thinking = false; hush(); talkState.ev = null; talkState.gap = 0; talkState.endSaid = false;
        save(); fit();
        if (S.mode === "cpu") setTimeout(() => talk(pickOne(TALK.open)), 300);
        advance();
      }
      function push(next, idx) {
        const before = st.value;
        cur.value.hist.push(next); S.hint = -1;
        beep(idx < 0 ? 300 : 520 + (next.flipped ? next.flipped.length * 20 : 0));
        save();
        react(before, next, idx);
        const o = G.value.over(next);
        if (o) { finish(o); return; }
        advance();
      }
      // 次へ 進める：オセロで 打てる 所が なければ 自動で パス、CPU の 番なら CPU が 打つ
      function advance() {
        if (!cur.value || over.value) return;
        if (S.game === "othello" && !legal.value.length) {
          const at = cur.value.hist.length, gid = cur.value.id;
          setTimeout(() => { if (!cur.value || cur.value.id !== gid || cur.value.hist.length !== at) return; push(G.value.play(st.value, -1), -1); }, 800);
          return;
        }
        cpuMaybe();
      }
      function tap(i) {
        if (!myTurn.value || !legal.value.includes(i)) return;
        if (!S.full && cur.value.hist.length <= 1) enterFull();       // はじめの 1手で 画面いっぱいに
        const n = G.value.play(st.value, i); if (n) push(n, i);
      }
      function cpuMaybe() {
        if (S.mode !== "cpu" || over.value || human(st.value.turn) || S.thinking) return;
        S.thinking = true;
        const at = cur.value.hist.length, gid = cur.value.id;
        setTimeout(() => {
          if (!cur.value || cur.value.id !== gid || cur.value.hist.length !== at) { S.thinking = false; return; }
          const s = st.value, m = G.value.ai(s, S.level);
          S.thinking = false;
          const n = G.value.play(s, m); if (n) push(n, m);
        }, 450 + Math.random() * 350);
      }
      function finish(o) {
        hush();
        setTimeout(() => { S.result = true; }, 500);
        const c = cur.value; if (!c || c.reported) return;
        c.reported = true; save();
        const res = o.winner === 0 ? "引き分け" : S.mode === "cpu" ? (o.winner === S.color ? "勝ち" : "負け") : `${STONE[o.winner]}の勝ち`;
        KZ.setValue({ type: "game_over", id: c.id, game: G.value.name, mode: S.mode === "cpu" ? "CPU対戦" : "2人対戦",
                             level: S.mode === "cpu" ? LV[S.level] : "", result: res + (S.game === "othello" ? `（${o.text}）` : ""), moves: st.value.n });
      }
      const resultView = computed(() => {
        const o = over.value; if (!o) return null;
        if (o.winner === 0) return { emoji: "🤝", text: "引き分け！ " + o.text };
        if (S.mode === "pvp") return { emoji: "🎉", text: `${STONE[o.winner]}の 勝ち！ ${o.text}` };
        return o.winner === S.color ? { emoji: "🏆", text: `あなたの 勝ち！ ${o.text}` } : { emoji: "🤖", text: `CPUの 勝ち… ${o.text}` };
      });
      function undo() {
        const c = cur.value; if (!c || c.hist.length <= 1) return;
        S.thinking = false; hush(); S.hint = -1;
        c.hist.pop();
        if (S.mode === "cpu") while (c.hist.length > 1 && !human(c.hist[c.hist.length - 1].turn)) c.hist.pop();   // あなたの 番まで もどす
        while (c.hist.length > 1 && st.value.pass && S.game === "othello" && !G.value.legal(st.value).length) c.hist.pop();
        if (c.reported) { c.reported = false; c.id = uid(); }
        S.result = false; talkState.ev = null; save();
        advance();
      }
      const canUndo = computed(() => cur.value && cur.value.hist.length > (S.mode === "cpu" && S.color === 2 ? 2 : 1) && !S.thinking);
      const hintsLeft = computed(() => Math.max(0, (S.mode === "cpu" ? HINTS[S.level] : 5) - (cur.value ? cur.value.hints : 0)));
      function hint() {
        if (!myTurn.value || hintsLeft.value <= 0) return;
        S.hint = G.value.ai(st.value, "hard"); cur.value.hints++; save();
      }

      // ---- CPUの ひとこと（1〜2手に 1回）----
      const talkState = { ev: null, gap: 0, endSaid: false, timer: 0 };
      function talk(t) {
        S.talk = t; S.talkLow = false; clearTimeout(talkState.timer);
        talkState.timer = setTimeout(() => { S.talk = ""; }, 5000);
      }
      function hush() { clearTimeout(talkState.timer); S.talk = ""; }
      function react(before, after, idx) {
        if (S.mode !== "cpu" || G.value.over(after)) return;
        const cpu = BG.other(S.color), byCpu = before.turn === cpu, g = G.value;
        const now = g.evalFor(after, cpu), prev = talkState.ev ?? now; talkState.ev = now;
        const big = S.game === "othello" ? 60 : 90;
        if (byCpu) talkState.gap++;
        let say = null;
        if (S.game === "othello") {
          const n = (after.flipped || []).length;
          if (idx < 0) say = pickOne(byCpu ? TALK.cpuPass : TALK.youPass);
          else if (g.isCorner(idx)) say = pickOne(byCpu ? TALK.cornerGot : TALK.cornerLost);
          else if (n >= 5) say = pickOne(byCpu ? TALK.bigFlip(n) : TALK.bigFlipped(n));
          else if (!talkState.endSaid && after.b.filter(x => !x).length <= 12) { talkState.endSaid = true; say = pickOne(TALK.endO); }
        } else if (idx >= 0) {
          const rs = g.runs(after, idx), four = rs.some(([k, o]) => k === 4 && o), three = rs.some(([k, o]) => k === 3 && o === 2);
          if (!byCpu) say = four ? pickOne(TALK.four) : three ? pickOne(TALK.three) : null;
          else {
            const blocked = (() => { const b = [...before.b]; b[idx] = S.color; return g.runs({ b }, idx).some(([k, o]) => k >= 4 || (k === 3 && o === 2)); })();
            say = four ? pickOne(TALK.myFour) : blocked ? pickOne(TALK.blocked) : three ? pickOne(TALK.myThree) : null;
          }
        }
        if (!say && !byCpu) {                                   // あなたの 手：形勢が 大きく 動いたときだけ
          if (now - prev > big) say = pickOne(TALK.bad); else if (prev - now > big) say = pickOne(TALK.good);
        }
        if (!say && byCpu && (talkState.gap >= 2 || Math.random() < 0.5))
          say = pickOne(now > big * 1.5 ? TALK.winning : now < -big * 1.5 ? TALK.losing : TALK.calm);
        if (!say) return;
        talkState.gap = 0; talk(say);
      }

      // ---- 盤の 大きさ・画面いっぱい（チェスと 同じ しくみ）----
      const FULL = { mode: "", saved: "", pover: "" };
      const pdoc = () => { try { return window.parent.document; } catch (e) { return null; } };
      function fit() {
        const N = G.value.N, W = window.innerWidth, H = window.innerHeight;
        let room;
        if (S.full) { S.wide = W > H * 1.15; room = S.wide ? Math.min(W - 300 - 40, H - 44 - 60 - 16) : Math.min(W - 28, H - 44 - 60 - 190); }
        else room = W >= 680 ? W - 260 - 30 : W - 12;
        S.sq = Math.max(16, Math.min(S.game === "othello" ? 110 : 64, Math.floor(room / N)));
      }
      function enterFull() {
        if (S.full) return;
        const fe = window.frameElement, pd = pdoc();
        S.full = true; window.__holdHeight = true;
        const cover = () => {
          if (!fe || !pd) return;
          FULL.mode = "cover"; FULL.saved = fe.getAttribute("style") || ""; FULL.pover = pd.documentElement.style.overflow;
          for (const [k, v] of [["position", "fixed"], ["inset", "0"], ["left", "0"], ["top", "0"], ["width", "100vw"], ["height", "100dvh"], ["max-width", "none"], ["z-index", "999990"], ["background", "#fffaf3"], ["border", "0"]])
            fe.style.setProperty(k, v, "important");
          pd.documentElement.style.overflow = "hidden";
        };
        if (!fe) { FULL.mode = "page"; KZ.full(true); setTimeout(fit, 80); setTimeout(fit, 400); return; }   // 枠が ない（ページ そのもの）：余白を かくして 画面いっぱいに
        let p = null;
        try { const req = fe && (fe.requestFullscreen || fe.webkitRequestFullscreen); if (req && pd && (pd.fullscreenEnabled || pd.webkitFullscreenEnabled)) p = req.call(fe); } catch (e) { p = null; }
        if (p && p.then) { FULL.mode = "fs"; p.catch(cover); } else if (!p) cover(); else FULL.mode = "fs";
        setTimeout(fit, 80); setTimeout(fit, 400);
      }
      function exitFull() {
        if (!S.full) return;
        const fe = window.frameElement, pd = pdoc();
        S.full = false;
        try { if (pd && (pd.fullscreenElement || pd.webkitFullscreenElement)) (pd.exitFullscreen || pd.webkitExitFullscreen).call(pd); } catch (e) {}
        if (FULL.mode === "page") KZ.full(false);
        if (fe && FULL.mode === "cover") { fe.setAttribute("style", FULL.saved); if (pd) pd.documentElement.style.overflow = FULL.pover; }
        FULL.mode = ""; window.__holdHeight = false;
        fit(); setTimeout(() => KZ.setHeight(), 80);
      }
      try {
        const pd = pdoc();
        const h = () => { if (S.full && FULL.mode === "fs" && !(pd.fullscreenElement || pd.webkitFullscreenElement)) exitFull(); };
        if (pd) { pd.addEventListener("fullscreenchange", h); pd.addEventListener("webkitfullscreenchange", h); }
      } catch (e) {}
      window.addEventListener("resize", fit);

      function setGame(k) { if (S.game === k) return; S.game = k; S.hint = -1; S.result = false; hush(); fit(); save(); if (!S.games[k]) newGame(); else advance(); }
      function start() { newGame(); enterFull(); }
      const statusText = computed(() => {
        if (over.value) return resultView.value.text;
        if (S.thinking) return `🤖 CPU（${STONE[st.value.turn]}）が 考え中…`;
        if (S.game === "othello" && !legal.value.length) return "打てるところが ないので パス";
        const who = S.mode === "cpu" ? (human(st.value.turn) ? `あなた（${STONE[st.value.turn]}）` : `CPU（${STONE[st.value.turn]}）`) : STONE[st.value.turn];
        return `👉 ${who}の 番だよ`;
      });
      const explain = computed(() => S.game === "othello"
        ? "相手の 石を はさむと、自分の 色に ひっくり返るよ。●の 所に 置けるよ。角は ひっくり返されないので 強い！"
        : "たて・よこ・ななめに 5つ ならべたら 勝ち。相手の「ひらいた3つ」「4つ」は 早めに ふさごう。");
      const changed = computed(() => cur.value && cur.value.hist.length > 1 && !over.value && (S.next.mode !== S.mode || (S.next.mode === "cpu" && S.next.color !== S.color)));
      const cellStyle = computed(() => ({ "--sq": S.sq + "px" }));

      KZ.ready(() => { if (!S.games[S.game]) newGame(); else { fit(); advance(); } });
      fit();
      return { S, G, st, over, legal, myTurn, score, winLine, tap, undo, canUndo, hint, hintsLeft, start, newGame, enterFull, exitFull, setGame,
               statusText, explain, changed, resultView, cellStyle, LV, STONE, save };
    },
    template: `
    <div :class="['app', S.game, { full: S.full, wide: S.wide }]" :style="cellStyle">
      <div class="bar" v-if="!S.full">
        <div class="seg"><button :class="{ on: S.game === 'othello' }" @click="setGame('othello')">⚫ オセロ</button><button :class="{ on: S.game === 'gomoku' }" @click="setGame('gomoku')">⚪ 五目並べ</button></div>
        <div class="seg"><button :class="{ on: S.next.mode === 'cpu' }" @click="S.next.mode = 'cpu'">🤖 CPUと対戦</button><button :class="{ on: S.next.mode === 'pvp' }" @click="S.next.mode = 'pvp'">👥 2人で対戦</button></div>
        <div class="seg" v-if="S.next.mode === 'cpu'"><button :class="{ on: S.next.color === 1 }" @click="S.next.color = 1">黒（先手）</button><button :class="{ on: S.next.color === 2 }" @click="S.next.color = 2">白（後手）</button></div>
        <label class="level" v-if="S.next.mode === 'cpu'">つよさ <select v-model="S.level" @change="save()"><option v-for="(n, k) in LV" :key="k" :value="k">{{ n }}</option></select></label>
        <button class="primary" @click="start">🆕 新しいゲーム</button>
        <button class="ghostbtn" @click="enterFull">⛶ 画面いっぱい</button>
      </div>
      <p class="note" v-if="!S.full && changed">「新しいゲーム」を おすと、えらんだ 設定で はじまるよ。</p>
      <div class="fullbar" v-if="S.full"><b>{{ S.game === 'othello' ? '⚫ オセロ' : '⚪ 五目並べ' }}</b><button @click="exitFull">✕ もとの 大きさ</button></div>

      <div class="main">
        <div class="board-col">
          <div v-if="S.talk" class="talk" :key="S.talk"><span class="face">🤖</span>{{ S.talk }}</div>
          <div class="info" v-if="score"><span class="stone b"></span><b>{{ score[0] }}</b><span class="vs">−</span><b>{{ score[1] }}</b><span class="stone w"></span></div>
          <div :class="['board', S.game]" :style="{ gridTemplateColumns: 'repeat(' + G.N + ', var(--sq))' }">
            <div v-for="(v, i) in st.b" :key="i" class="cell" @click="tap(i)"
              :class="{ can: myTurn && S.game === 'othello' && legal.includes(i), last: st.last === i, hint: S.hint === i, win: winLine.includes(i),
                        top: i < G.N, bottom: i >= G.N * (G.N - 1), left: i % G.N === 0, right: i % G.N === G.N - 1,
                        star: S.game === 'gomoku' && [48, 56, 112, 168, 176].includes(i), play: myTurn && !v }">
              <span v-if="v" :class="['disc', v === 1 ? 'b' : 'w', { flip: st.flipped && st.flipped.includes(i) }]" :key="i + '-' + v"></span>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="status" :class="{ think: S.thinking }">{{ statusText }}</div>
          <div class="tools">
            <button class="hintbtn" @click="hint" :disabled="!myTurn || hintsLeft <= 0">💡 ヒント（のこり{{ hintsLeft }}回）</button>
            <button @click="undo" :disabled="!canUndo">↩️ 1手もどす</button>
            <button @click="S.sound = !S.sound; save()">{{ S.sound ? '🔊 音あり' : '🔇 音なし' }}</button>
          </div>
          <div class="explain">{{ explain }}</div>
          <div class="muted">{{ st.n }}手目{{ S.mode === 'cpu' ? '・CPU：' + LV[S.level] : '' }}</div>
        </div>
      </div>

      <div class="overlay" v-if="S.result && resultView" @click.self="S.result = false">
        <div class="dialog"><div class="big">{{ resultView.emoji }}</div><p>{{ resultView.text }}</p>
          <button class="primary" @click="start">🔄 もう一回あそぶ</button><button @click="S.result = false">👀 盤面を見る</button></div>
      </div>
    </div>`,
  }).mount("#app");
})();
