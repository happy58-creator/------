/* ひとり用 トランプ（コンピューター対戦）：神経衰弱・ババ抜き・七並べ・大富豪。
   ルール・画面・ロボの 考え方は オンライン対戦と 同じ もの（online/games.js・cards.js の コピー）を つかい、
   サーバーの かわりに この 画面の 中で「部屋」を つくって 手を 並べる。オンラインには つながない。
   Python へ：{ type: "game_over", id, game, players, result }（同じ ゲームは 1回だけ） */
(function () {
  "use strict";
  const { createApp, reactive, computed, watch, ref } = Vue;
  const G = window.ONLINE_GAMES;
  const LIST = ["memory", "baba", "sevens", "daifugo"];
  const RANGE = { memory: [2, 4], baba: [2, 6], sevens: [2, 6], daifugo: [3, 6] };     // 自分を 入れた 人数
  const ME = "あなた", CPUS = ["🤖ロボA", "🤖ロボB", "🤖ロボC", "🤖ロボD", "🤖ロボE"];
  const MATTA_SEC = 15, MATTA_MAX = 2;
  const KEY = "kz_cards_v1";
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } };
  const keep = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} };
  const saved = load();

  const S = reactive({ game: LIST.includes(saved.game) ? saved.game : "memory", n: saved.n || 2, opts: saved.opts || {}, room: null, err: "", sent: {} });
  const defOpts = g => Object.fromEntries((G[g].options || []).map(o => [o.key, o.def]));
  const optsOf = g => ({ ...defOpts(g), ...((S.opts || {})[g] || {}) });
  const clampN = g => { const [a, b] = RANGE[g]; S.n = Math.min(b, Math.max(a, S.n)); };
  clampN(S.game);

  function start() {
    const g = S.game, players = [{ name: ME, on: true }, ...CPUS.slice(0, S.n - 1).map(n => ({ name: n, cpu: true }))];
    const now = Date.now() / 1000;
    S.room = { id: "local-" + uid(), no: 1, game: g, players, cpus: players.filter(p => p.cpu).map(p => p.name), host: ME,
               moves: [], status: "play", result: null, seed: Math.floor(Math.random() * 2 ** 31), opts: optsOf(g), started: now, now, live: {} };
    S.err = "";
    keep({ game: S.game, n: S.n, opts: S.opts });
    window.scrollTo && window.scrollTo(0, 0);
  }
  // サーバーの かわり（online.py の move・loose・matta と 同じ きまり）
  function act(op, body = {}) {
    const r = S.room; if (!r) return;
    const now = Date.now() / 1000; r.now = now;
    if (op === "move") {
      if (r.status !== "play" || +body.ply !== r.moves.length) return;
      const d = body.d && typeof body.d === "object" ? body.d : {};
      if (d.from && ((r.live[d.from] || {}).wait || 0) > now) { S.err = `${d.from === ME ? "あなた" : d.from + " さん"}が 待った中です`; return; }
      const who = r.cpus.includes(body.as) ? body.as : ME;
      r.moves.push({ by: who, d, t: now });
    } else if (op === "loose") {
      r.moves.push({ by: ME, d: body.d, t: now });
    } else if (op === "matta") {
      const mine = r.live[ME] = r.live[ME] || {};
      if (body.on) {
        if (mine.mk !== String(body.key)) { mine.mk = String(body.key); mine.mc = 0; }
        if ((mine.wait || 0) > now) return;
        if ((mine.mc || 0) >= MATTA_MAX) { S.err = `待ったは ${MATTA_MAX}回まで です`; return; }
        mine.mc = (mine.mc || 0) + 1; mine.wait = now + MATTA_SEC;
      } else mine.wait = 0;
    }
    // live（指の 位置）などは ひとり用では いらない
  }
  setInterval(() => { if (S.room) S.room.now = Date.now() / 1000; }, 1000);

  const app = createApp({
    setup() {
      const st = computed(() => { if (!S.room) return null; try { return G[S.room.game].state(S.room, ME); } catch (e) { console.error(e); return null; } });
      // 決着
      watch(() => st.value && st.value.over, o => {
        const r = S.room; if (!o || !r || r.status !== "play") return;
        r.status = "end"; r.result = o;
        const win = (o.winners || []).includes(ME), sfx = k => window.SFX && window.SFX.play(k);
        setTimeout(() => sfx(o.draw ? "ok" : win ? "bigwin" : (o.winners || []).length ? "lose" : "fanfare"), 500);
        if (!S.sent[r.id]) {
          S.sent[r.id] = 1;
          const rank = (o.ranks || []).indexOf(ME);
          Streamlit.setValue({ type: "game_over", id: r.id, game: G[r.game].name, players: r.players.length,
                               result: o.draw ? "引き分け" : win ? "勝ち" : rank >= 0 ? `${rank + 1}位` : "負け", nonce: uid() });
        }
      });
      // 効果音（カードを 出す・めくる・自分の 番）
      let seen = 0, myT = null;
      watch(() => S.room && S.room.moves.length, n => {
        const r = S.room, s = st.value; if (!r || !s || !window.SFX) return;
        const add = r.moves.slice(seen); seen = n;
        for (const m of add.slice(-2)) { const d = m.d || {}; if (d.k === "ord") continue; window.SFX.play(r.game === "memory" ? "flip" : d.k === "pass" ? "tick" : "card"); if (r.game === "memory" && s.last && s.last.t === m.t) setTimeout(() => window.SFX.play(s.last.ok ? "coin" : "nope"), 450); }
        if (s.turn === ME && myT !== ME && r.status === "play") setTimeout(() => window.SFX.play("pikon"), 300);
        myT = s.turn;
      });
      watch(() => S.room && S.room.id, () => { seen = 0; myT = null; });
      const snd = ref(window.SFX ? window.SFX.on : false);
      const toggleSnd = () => { if (window.SFX) snd.value = window.SFX.toggle(); };
      const pick = g => { S.game = g; clampN(g); };
      const setOpt = (k, v) => { S.opts = { ...S.opts, [S.game]: { ...optsOf(S.game), [k]: v } }; };
      const quit = () => { if (S.room && S.room.status === "play" && !confirm("とちゅうで やめますか？")) return; S.room = null; };
      const ranking = computed(() => {
        const r = S.room, o = r && r.result; if (!o) return [];
        const ranks = o.ranks && o.ranks.length ? o.ranks : [...(o.winners || []), ...r.players.map(p => p.name).filter(p => !(o.winners || []).includes(p))];
        return ranks.map((p, i) => ({ p, i: i + 1 }));
      });
      return { S, G, LIST, RANGE, st, act, start, pick, setOpt, optsOf, quit, ranking, ME, snd, toggleSnd };
    },
    template: `
    <div class="wrap">
      <template v-if="!S.room">
        <div class="card">
          <div class="h3">あそぶ ゲーム</div>
          <div class="games">
            <button v-for="g in LIST" :key="g" class="gcard" :class="{ on: S.game === g }" @click="pick(g)"><span>{{ G[g].emoji }}</span><b>{{ G[g].name }}</b><small>{{ G[g].desc.replace(/ロボも 入れられるよ|全員の 画面で 同じ カードが めくれるよ/g, '') }}</small></button>
          </div>
          <div class="opts">
            <div class="opt"><span>コンピューターの 人数</span>
              <div class="chips"><button v-for="k in RANGE[S.game][1] - 1" :key="k" v-show="k + 1 >= RANGE[S.game][0]" class="chip" :class="{ on: S.n === k + 1 }" @click="S.n = k + 1">🤖 {{ k }}人</button></div></div>
            <div v-for="o in (G[S.game].options || [])" :key="o.key" class="opt"><span>{{ o.label }}</span>
              <div class="chips"><button v-for="c in o.choices" :key="String(c[0])" class="chip" :class="{ on: optsOf(S.game)[o.key] === c[0] }" @click="setOpt(o.key, c[0])">{{ c[1] }}</button></div></div>
          </div>
          <button class="btn pri wide" @click="start">▶ はじめる</button>
        </div>
      </template>
      <template v-else>
        <div class="cg-top"><button class="back" @click="quit">‹ やめる</button><b>{{ G[S.room.game].emoji }} {{ G[S.room.game].name }}</b><button class="sndbtn" @click="toggleSnd">{{ snd ? '🔊' : '🔇' }}</button></div>
        <div v-if="S.err" class="err" @click="S.err = ''">{{ S.err }}</div>
        <div v-if="S.room.status === 'end'" class="card cg-res">
          <div class="big">{{ S.room.result.draw ? '🤝 引き分け' : (S.room.result.winners || []).includes(ME) ? '🎉 あなたの 勝ち！' : '😢 ざんねん…' }}</div>
          <div class="muted small">{{ S.room.result.text }}</div>
          <div v-if="ranking.length > 2" class="rank"><div v-for="x in ranking" :key="x.p" :class="{ me: x.p === ME }"><span>{{ x.i }}位</span><span>{{ x.p }}</span></div></div>
          <div class="btns"><button class="btn pri" @click="start">🔄 もう一回</button><button class="btn" @click="S.room = null">ゲームを えらぶ</button></div>
        </div>
        <component v-if="st" :key="S.room.id" :is="'g-' + S.room.game" :room="S.room" :me="ME" :st="st" :act="act"></component>
      </template>
    </div>`,
  });
  for (const g of LIST) app.component("g-" + g, G[g].view);
  app.mount("#app");
  Streamlit.ready(() => {});
})();
