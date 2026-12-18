/* オンライン対戦の 画面（ロビー・部屋・結果）。ゲームの 中身は games.js。サーバーとの やりとりは online.py
   Python から：me・room（入っている 部屋。なければ null）・lobby（ロビーの 中身）・online（いま いる 人）・games・stamps・err
   Python へ：{ op, room, ... , nonce }（op：create・join・leave・open・lobby・start・rematch・move・secret・end・resign・offer・answer・invite・stamp・watch・unwatch・live）
   常時接続：部屋に いま つながって いる 人（kz:presence）で「はなれた 人」を すぐ 出す。はなれて 30秒 たつと ロボが 代打（ゲームの 部品が 指す） */
(function () {
  "use strict";
  const { createApp, reactive, computed, watch, ref } = Vue;
  const GAMES = window.ONLINE_GAMES, SOON = window.ONLINE_SOON || [];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  const app = createApp({
    setup() {
      const S = reactive({ me: "", room: null, lobby: null, online: [], meta: {}, stamps: [], err: "", busy: false,
                           pick: "", opts: {}, max: 0, code: "", confirm: null, toast: "", inviteOpen: false, sentEnd: {}, full: false, small: {}, order: null, wstep: {},
                           rtOn: false, present: new Set(), tick: 0 });
      // サーバーへ 送る：つづけて 送ると 前の 値が 上書きされて 消えることが あるので、
      // 1つずつ 順番に（前の 返事＝画面の 更新が 来てから つぎ。来なくても 2.5秒で つぎ）
      const SQ = []; let inflight = 0, lastSent = 0;
      function pump() {
        if (!SQ.length) return;
        if (inflight && Date.now() - lastSent < 2500) return;
        const v = SQ.shift(); inflight = 1; lastSent = Date.now();
        S.busy = true; KZ.setValue({ ...v, nonce: uid() }); setTimeout(() => { S.busy = false; }, 4000);
      }
      function send(v) {
        if (v.op === "live") { const j = SQ.findIndex(x => x.op === "live" && x.room === v.room); if (j >= 0) { SQ[j] = { ...SQ[j], ...v }; return; } }   // 指の 位置などは 新しい ほうだけ（ほかの 合図は まとめる）
        SQ.push(v); pump();
      }
      setInterval(pump, 400);
      // ゲームの 部品から：free は「順番の ない 手」。サーバーには ply つきの move で 送る
      // いま 画面に 見えている ところの まんなか（iframe が 長い ときも、見えている 場所の 中央に 出す）
      // かくにんの 箱（.modal は 画面に 固定）の たての 位置：枠の 中では 枠（背が 高い）の 中の 見えて いる 所の まんなか、
      // ページ そのもの なら 画面の まんなか
      function visibleMid() {
        const v = KZ.view();
        return Math.round((v.framed ? v.top : 0) + v.height / 2);
      }
      function act(op, body, ask) {
        const go = () => {
          if (!S.room) return;                     // もう 部屋を 出ている
          if (op === "free") send({ op: "move", room: S.room.id, ply: S.room.moves.length, ...body });
          else send({ op, room: S.room.id, ...body });
        };
        if (ask) S.confirm = { msg: ask, go, y: visibleMid() }; else go();
      }
      // ---- はなれた 人：常時接続が あれば その 部屋に つながって いない 人、なければ 20秒 見に こない 人 ----
      // p.away（はなれて いる）・p.awaySec（何秒 前から）・p.sub（ロボが 代打して よい：30秒）
      const awaySince = {};
      function annotate() {
        const r = S.room; if (!r) return;
        const now = Date.now();
        for (const p of r.players) {
          if (p.cpu || p.name === S.me) { p.away = false; p.awaySec = 0; p.sub = false; continue; }
          const away = S.rtOn ? !S.present.has(p.name) : !p.on;
          if (away) awaySince[p.name] = awaySince[p.name] || now; else delete awaySince[p.name];
          p.away = away; p.awaySec = away ? Math.floor((now - awaySince[p.name]) / 1000) : 0;
          p.sub = away && p.awaySec >= 30 && r.status === "play" && !!(S.meta[r.game] && S.meta[r.game].cpu);
        }
      }
      window.addEventListener("kz:presence", (e) => {
        const d = e.detail;
        if (!d) { S.rtOn = false; annotate(); return; }                       // 常時接続が 切れた：見に くる 形に もどる
        if (!S.room || d.topic !== "online:room:" + S.room.id) return;
        S.present = new Set(d.names || []); S.rtOn = true; annotate();
      });
      setInterval(() => { annotate(); S.tick++; }, 1000);
      // 招待が とどいたら 知らせる（ロビーに いる とき）
      let knownInv = null;
      // 招待を スマホの 通知で 受ける 設定（ロビーの いちばん下）
      watch(() => !S.room && !!S.lobby, (v) => { if (v) Vue.nextTick(() => { const el = document.getElementById("kzPush"); if (el && window.KZPUSH && !el.dataset.m) { el.dataset.m = "1"; KZPUSH.mount(el, { app: "kyouzai", topics: [["invite", "ゲームに 招待された"]] }); } }); }, { immediate: true });
      watch(() => S.lobby && S.lobby.invites.map(r => r.id).join(","), (v) => {
        const ids = v ? v.split(",").filter(Boolean) : [];
        if (knownInv && ids.some(id => !knownInv.includes(id))) {
          const r = S.lobby.invites.find(x => !knownInv.includes(x.id));
          toast(`📨 ${r.host} さんから 招待が とどいたよ！`);
          if (window.SFX) window.SFX.play("pikon");
          try { navigator.vibrate && navigator.vibrate(120); } catch (e) { /* */ }
        }
        knownInv = ids;
      });
      KZ.ready(a => {
        S.me = a.me || ""; S.room = a.room || null; S.lobby = a.lobby || null; S.online = a.online || []; S.meta = a.games || {};
        S.stamps = a.stamps || []; S.err = a.err || ""; S.busy = false;
        if (a.askJoin) setTimeout(() => joinRoom(a.askJoin), 50);      // 招待リンクで 来たが 前の 部屋が ある → 閉じるか 聞く
        if (!S.room) { S.rtOn = false; S.present = new Set(); }
        annotate();
        inflight = 0; setTimeout(pump, 80);
        if (S.full) cover();                       // 読み直しで iframe の 形が もどされても、かぶせ直す
      });

      // ---- 画面いっぱい（盤の ゲームが はじまったら ページの 上に かぶせて 広げる）----
      const BIG = { chess: 8, othello: 8, gomoku: 15, baba: 1, sevens: 1, memory: 1, daifugo: 1, life: 1 };
      const pdoc = () => { try { return window.parent.document; } catch (e) { return null; } };
      let saved = null, pover = "";
      function cover() {
        if (!window.frameElement) return KZ.full(true);   // 枠が ない（ページ そのもの）：余白を かくして 画面いっぱいに
        const fe = window.frameElement, pd = pdoc(); if (!fe || !pd) return false;
        if (saved === null) { saved = fe.getAttribute("style") || ""; pover = pd.documentElement.style.overflow; }
        for (const [k, v] of [["position", "fixed"], ["inset", "0"], ["left", "0"], ["top", "0"], ["width", "100vw"], ["height", "100dvh"], ["max-width", "none"], ["z-index", "999990"], ["background", "#fff8f3"], ["border", "0"]])
          fe.style.setProperty(k, v, "important");
        pd.documentElement.style.overflow = "hidden";
        return true;
      }
      function fit() {                             // 盤の 大きさ：画面の 幅と 高さ（ボタンなどの 分を のぞく）の 小さい ほう
        const W = window.innerWidth, H = window.innerHeight;
        const bs = Math.max(240, Math.floor(Math.min(W - 24, H - 240)));
        const r = document.documentElement.style;
        r.setProperty("--bs", bs + "px");
        r.setProperty("--sq-othello", Math.floor((bs - 4) / 8 - 2) + "px");
        r.setProperty("--sq-gomoku", Math.floor((bs - 8) / 15) + "px");
      }
      function enterFull() {
        if (S.full) return;
        S.full = true; window.__holdHeight = true;
        document.body.classList.add("full");
        if (!cover()) { S.full = false; window.__holdHeight = false; document.body.classList.remove("full"); return; }
        fit(); setTimeout(fit, 120);
      }
      function exitFull() {
        if (!S.full) return;
        S.full = false;
        document.body.classList.remove("full");
        const fe = window.frameElement, pd = pdoc();
        if (!fe) KZ.full(false);
        if (fe && saved !== null) fe.setAttribute("style", saved);
        if (pd) pd.documentElement.style.overflow = pover;
        saved = null; window.__holdHeight = false;
        for (const k of ["--bs", "--sq-othello", "--sq-gomoku"]) document.documentElement.style.removeProperty(k);
        setTimeout(() => KZ.setHeight(), 60);
      }
      window.addEventListener("resize", () => { if (S.full) fit(); });
      // 部屋の 対戦が はじまったら 広げる（自分で 小さく したら、その 回は もう 広げない）。部屋を 出たら もどす
      watch(() => S.room && [S.room.id, S.room.no, S.room.status, S.room.game].join("|"), () => {
        const r = S.room;
        if (!r) { exitFull(); return; }
        if (r.status === "play" && BIG[r.game] && !S.small[r.id + "-" + r.no]) enterFull();
      }, { immediate: true });
      // 画面いっぱいの とき、地図の 上に ボタンを のせる ゲーム（みらいすごろく など）
      watch(() => !!(S.full && S.room && GAMES[S.room.game] && GAMES[S.room.game].overlay), on => document.body.classList.toggle("ovl", on), { immediate: true });
      const shrink = () => { if (S.room) S.small[S.room.id + "-" + S.room.no] = 1; exitFull(); };
      // 部屋を 出る：ゲームが おわって いれば そのまま 出る（負けの 注意は 出さない）
      // ロビーの 一覧から 部屋を 閉じる（自分だけ・ロボだけ・おわった 部屋は 閉じる。ほかの 人が いる 対戦中は ぬける＝ロボが ひきつぐ）
      const others = r => r.players.filter(p => p !== S.me && !/^🤖/.test(p)).length;
      const closeWord = r => r.status === "play" && others(r) ? "ぬける" : "閉じる";
      const closeRoom = r => {
        const msg = r.status === "play" && others(r) ? `部屋 ${r.id} から ぬけますか？（あなたの 席は ロボが ひきついで、ゲームは つづきます）` : `部屋 ${r.id} を 閉じますか？（もう もどれません）`;
        S.confirm = { msg, y: visibleMid(), go: () => send({ op: "leave", room: r.id }) };
      };
      const leave = () => {
        if (S.room.watching) { act("unwatch", {}); return; }
        const r = S.room, over = r.status === "end" || !!(st.value && st.value.over);
        if (r.status === "wait" || over) { act("leave", {}, over ? "部屋を 出て ロビーに もどりますか？（ゲームは もう おわって います）" : "部屋を 出て ロビーに もどりますか？"); return; }
        const cpu = S.meta[r.game] && S.meta[r.game].cpu;
        act("leave", {}, cpu ? "とちゅうで 部屋を 出ますか？（あなたの 席は ロボが ひきついで、ゲームは つづきます）"
          : r.players.filter(p => !p.cpu).length <= 2 ? "たいせん中に 出ると 負けに なります。出ますか？" : "とちゅうで 部屋を 出ますか？");
      };
      // ---- 回る 順番を きめてから はじめる（順番の ある ゲームだけ。いちばん 上の 人から スタート）----
      function begin(op) {
        const r = S.room, m = S.meta[r.game] || {};
        if (!m.order) { act(op, {}); return; }
        const list = r.players.map(p => p.name);
        S.order = { op, list, loser: r.result && r.result.loser && list.includes(r.result.loser) ? r.result.loser : "" };
      }
      const orderMove = (i, d) => { const l = S.order.list, j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; };
      const orderRandom = () => { const l = S.order.list; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } };
      const orderRotate = () => { const l = S.order.list; l.push(l.shift()); };
      const orderFrom = name => { const l = S.order.list, i = l.indexOf(name); if (i > 0) S.order.list = [...l.slice(i), ...l.slice(0, i)]; };
      const orderGo = () => { const o = S.order; S.order = null; act(o.op, { order: [...o.list] }); };
      const takenBy = id => { const ch = (S.room && S.room.chars) || {}; return Object.keys(ch).find(k => ch[k] === id) || ""; };
      const isBig = computed(() => !!(S.room && BIG[S.room.game]));

      // ---- ロビー ----
      function choose(k) {
        S.pick = k; const g = GAMES[k];
        S.opts = Object.fromEntries((g.options || []).map(o => [o.key, o.def]));
        S.max = S.meta[k] ? S.meta[k].max : 2;
      }
      // 部屋は 1人 1つまで：前の 部屋が あれば「閉じますか？」と 聞いてから
      const myRooms = (but) => ((S.lobby && S.lobby.mine) || []).filter(r => !r.left && r.id !== but);
      const replaceAsk = (what, go, but) => {
        const old = myRooms(but);
        if (!old.length) { go(); return; }
        const r = old[0], busyRoom = r.status === "play" && r.players.some(p => p !== S.me && !/^🤖/.test(p));
        const msg = `部屋は 1人 1つまでです。前の 部屋（${gname(r.game)}・部屋 ${r.id}${old.length > 1 ? ` ほか ${old.length - 1}つ` : ""}）を 閉じて、${what}？` + (busyRoom ? "（対戦中なので、あなたの 席は ロボが ひきつぎます）" : "");
        S.confirm = { msg, y: visibleMid(), go };
      };
      const create = () => replaceAsk("新しい 部屋を 作りますか", () => send({ op: "create", game: S.pick, opts: S.opts, max: S.max }));
      const joinRoom = id => replaceAsk(`部屋 ${id} に 入りますか`, () => send({ op: "join", room: id }), id);
      const joinCode = () => { const c = String(S.code).normalize("NFKC").replace(/\D/g, ""); if (c.length === 4) joinRoom(c); else S.err = "部屋番号は 4けたの 数字です"; };
      const gname = k => (GAMES[k] ? GAMES[k].emoji + " " + GAMES[k].name : k);
      const optText = r => (GAMES[r.game] && GAMES[r.game].options || []).map(o => { const c = o.choices.find(c => c[0] == (r.opts || {})[o.key]); return c ? c[1] : ""; }).filter(Boolean).join("・");

      // ---- 部屋 ----
      const G = computed(() => S.room && GAMES[S.room.game]);
      // 待っている 部屋を 2つの 画面に 分ける ゲーム（① 期・設定 → ② キャラクターと はじめる）
      const wkey = () => S.room ? S.room.id + "-" + S.room.no : "";
      const twoStep = computed(() => !!(G.value && G.value.waitView));
      const step2 = computed(() => !twoStep.value || S.wstep[wkey()] === "char");
      const goStep = n => { S.wstep[wkey()] = n === 2 ? "char" : ""; window.scrollTo && window.scrollTo(0, 0); };
      const st = computed(() => {
        if (!G.value) return null;
        try { return G.value.state(S.room, S.me); } catch (e) { console.error(e); return null; }
      });
      // ルールが 決着を 見つけたら サーバーへ（同じ 部屋の 同じ 回は 1回だけ）
      watch(() => [st.value && st.value.over, S.room && S.room.status], () => {
        const r = S.room, s = st.value;
        if (!r || !s || !s.over || r.status !== "play") return;
        const key = r.id + "-" + r.no;
        if (S.sentEnd[key]) return;
        S.sentEnd[key] = Date.now();
        send({ op: "end", room: r.id, result: s.over });
      });
      // とどかなかった ときの ために：決着して いるのに 部屋が「プレイ中」の ままなら 6秒ごとに 送りなおす
      setInterval(() => {
        const r = S.room, s = st.value;
        if (!r || !s || !s.over || r.status !== "play") return;
        const key = r.id + "-" + r.no;
        if (S.sentEnd[key] && Date.now() - S.sentEnd[key] > 6000) { S.sentEnd[key] = Date.now(); send({ op: "end", room: r.id, result: s.over }); }
      }, 3000);
      // ---- 効果音（みらいすごろく 以外の ゲーム。すごろくは 自分の 画面で 鳴らす）----
      const snd = ref(window.SFX ? window.SFX.on : false);
      const toggleSnd = () => { if (window.SFX) snd.value = window.SFX.toggle(); };
      const sfx = k => { if (window.SFX) window.SFX.play(k); };
      let sKey = "", sN = 0, sTurn = null, sScore = null, sStatus = "";
      const turnOf = (g, s) => !s ? null : g === "chess" ? s.side[s.turn] : (g === "othello" || g === "gomoku") ? s.side[s.s.turn] : s.turn;
      watch(() => S.room ? [S.room.id, S.room.no, S.room.moves.length, S.room.status].join("|") : "", () => {
        const r = S.room, s = st.value;
        if (!r || r.game === "life" || !s) { sKey = ""; return; }
        const key = r.id + "-" + r.no;
        if (key !== sKey) { sKey = key; sN = r.moves.length; sTurn = turnOf(r.game, s); sScore = s.score ? { ...s.score } : null; sStatus = r.status; return; }   // 入った ときは 鳴らさない
        const add = r.moves.slice(sN); sN = r.moves.length;
        for (const m of add.slice(-3)) {
          if (m.k === "x") continue;
          const d = m.d || {}, mine = m.by === S.me;
          if (r.game === "chess") { const san = s.sans[s.sans.length - 1] || ""; sfx(/\+/.test(san) ? "check" : /x/.test(san) ? "capture" : mine ? "place" : "place2"); }
          else if (r.game === "othello" || r.game === "gomoku") {
            sfx(mine ? "place" : "place2");
            if (r.game === "othello" && s.score && sScore) { const k = Object.keys(s.score), fl = Math.min(8, Math.max(0, Math.max(...k.map(c => Math.abs((s.score[c] || 0) - (sScore[c] || 0)))) - 1)); for (let i = 0; i < fl; i++) setTimeout(() => sfx("flip"), 120 + i * 70); }
          }
          else if (r.game === "memory") { sfx("flip"); if (s.last && s.last.t === m.t) setTimeout(() => sfx(s.last.ok ? "coin" : "nope"), 450); }
          else if (r.game === "janken" || r.game === "amida") sfx("tick");
          else if (d.k !== "ord") sfx(d.k === "pass" ? "tick" : "card");
        }
        sScore = s.score ? { ...s.score } : null;
        const t = turnOf(r.game, s);
        if (r.status === "play" && t === S.me && sTurn !== S.me && add.length) setTimeout(() => sfx("pikon"), 300);
        sTurn = t;
        if (r.status === "end" && sStatus === "play") {
          const res = r.result || {};
          setTimeout(() => sfx(res.draw ? "ok" : (res.winners || []).includes(S.me) ? "bigwin" : (res.winners || []).length ? "lose" : "fanfare"), 500);
        }
        sStatus = r.status;
      });
      const isHost = computed(() => S.room && S.room.host === S.me);
      const canStart = computed(() => S.room && S.room.players.length >= S.room.min);
      const link = computed(() => {
        if (!S.room) return "";
        try { const u = new URL(window.parent.location.href); u.search = "?room=" + S.room.id; return u.toString(); } catch (e) { return ""; }
      });
      async function copyLink() {
        const t = link.value || S.room.id;
        try { await navigator.clipboard.writeText(t); toast("招待リンクを コピーしました"); }
        catch (e) { toast("部屋番号は " + S.room.id + " です"); }
      }
      function toast(t) { S.toast = t; setTimeout(() => { if (S.toast === t) S.toast = ""; }, 2500); }
      const invitable = computed(() => S.room ? S.online.filter(n => !S.room.players.some(p => p.name === n)) : []);
      // 前に いっしょに あそんだ 人（まだ 部屋に いない・招待して いない 人）
      const mates = computed(() => S.room && S.lobby ? (S.lobby.mates || []).filter(n => !S.room.players.some(p => p.name === n) && !(S.room.invited || []).includes(n)) : []);
      const inviteMates = () => { if (mates.value.length) { act("invite", { names: [...mates.value] }); toast(`${mates.value.length}人に 招待を 送りました`); } };
      const resultText = computed(() => {
        const r = S.room && S.room.result; if (!r) return "";
        if (r.draw) return "引き分け";
        return r.winners && r.winners.includes(S.me) ? "あなたの 勝ち！" : r.winners && r.winners.length ? r.winners.join("・") + " さんの 勝ち" : "おわり";
      });
      const stampsNow = computed(() => (S.room ? S.room.stamps : []).slice(-4));
      const stampOpen = ref(false);
      // ルール表・攻略法（みらいすごろく）：部屋の 上の ボタン・ゲーム中の 📖 ボタン（lf-guide の 合図）から 開く
      const guide = reactive({ open: false, tab: "rules" });
      watch(() => !!S.room, on => document.documentElement.classList.toggle("kz-inroom", on), { immediate: true });
      const openGuide = () => { guide.open = true; };
      window.addEventListener("lf-guide", openGuide);
      const stampSvg = e => (window.LIFE_ICONS ? window.LIFE_ICONS.stamp(e) : "");

      return { joinRoom, closeRoom, closeWord, guide, openGuide, mates, inviteMates, twoStep, step2, goStep, snd, toggleSnd, S, GAMES, SOON, window, takenBy, send, act, leave, begin, orderMove, orderRandom, orderRotate, orderFrom, orderGo, enterFull, shrink, isBig, choose, create, joinCode, gname, optText, G, st, isHost, canStart, link, copyLink, invitable, resultText, stampsNow, stampOpen, stampSvg };
    },
    template: `
    <div class="wrap">
      <div v-if="S.err" class="err" @click="S.err = ''">{{ S.err }}</div>

      <!-- ===== ロビー ===== -->
      <template v-if="!S.room">
        <div class="hero"><div><b>オンライン対戦</b><small>{{ S.me }} さん。別の家の 人とも あそべるよ</small></div></div>
        <div v-if="S.lobby && S.lobby.invites.length" class="card inv">
          <div class="h3">あなたへの 招待</div>
          <button v-for="r in S.lobby.invites" :key="r.id" class="row" @click="joinRoom(r.id)">
            <span class="grow"><b>{{ gname(r.game) }}</b><small>{{ r.host }} さんの 部屋（{{ r.id }}）・{{ r.players.length }}/{{ r.max }}人</small></span><span class="go">入る ›</span></button>
        </div>
        <div v-if="S.lobby && S.lobby.mine.length" class="card">
          <div class="h3">参加中の 部屋</div>
          <button v-for="r in S.lobby.mine" :key="r.id" class="row" @click="r.left ? joinRoom(r.id) : send({ op: 'open', room: r.id })">
            <span class="grow"><b>{{ gname(r.game) }}</b><small>部屋 {{ r.id }}・{{ r.players.join('・') }}・{{ r.left ? 'ロボが 代わりに あそんでいます（押すと もどれる）' : r.status === 'wait' ? '待っている' : r.status === 'play' ? 'たいせん中' : 'おわった' }}</small></span><span class="go">もどる ›</span>
            <span v-if="!r.left" class="rmclose" role="button" :title="'部屋 ' + r.id + ' を ' + closeWord(r)" @click.stop="closeRoom(r)">✕</span></button>
        </div>

        <div class="card">
          <div class="h3">部屋を 作る</div>
          <div class="games">
            <button v-for="(g, k) in GAMES" :key="k" class="gcard" :class="{ on: S.pick === k }" @click="choose(k)"><span>{{ g.emoji }}</span><b>{{ g.name }}</b><small>{{ g.desc }}</small></button>
            <div v-for="g in SOON" :key="g.name" class="gcard soon"><span>{{ g.emoji }}</span><b>{{ g.name }}</b><small>じゅんび中</small></div>
          </div>
          <div v-if="S.pick" class="opts">
            <div v-for="o in GAMES[S.pick].options" :key="o.key" class="opt"><span>{{ o.label }}</span>
              <div class="chips"><button v-for="c in o.choices" :key="c[0]" class="chip" :class="{ on: S.opts[o.key] == c[0] }" @click="S.opts[o.key] = c[0]">{{ c[1] }}</button></div></div>
            <div v-if="S.meta[S.pick] && S.meta[S.pick].max > S.meta[S.pick].min" class="opt"><span>何人まで？</span>
              <div class="chips"><button v-for="n in S.meta[S.pick].max - S.meta[S.pick].min + 1" :key="n" class="chip" :class="{ on: S.max === n + S.meta[S.pick].min - 1 }" @click="S.max = n + S.meta[S.pick].min - 1">{{ n + S.meta[S.pick].min - 1 }}人</button></div></div>
            <button v-if="S.pick === 'life' && window.LIFE_GUIDE" class="btn wide guidebtn2" @click="openGuide">📖 ルールと 攻略法を 見る</button>
            <button class="btn pri wide" :disabled="S.busy" @click="create">部屋を 作る</button>
          </div>
        </div>

        <div class="card">
          <div class="h3">部屋番号で 入る</div>
          <div class="codein"><input v-model="S.code" inputmode="numeric" maxlength="4" placeholder="4けたの 番号" @keydown.enter="joinCode"><button class="btn pri" :disabled="S.busy" @click="joinCode">入る</button></div>
          <template v-if="S.lobby && S.lobby.open.length">
            <div class="h3s">いま 入れる 部屋</div>
            <button v-for="r in S.lobby.open" :key="r.id" class="row" @click="joinRoom(r.id)">
              <span class="grow"><b>{{ gname(r.game) }}</b><small>{{ r.host }} さん（{{ r.id }}）・{{ r.players.length }}/{{ r.max }}人{{ optText(r) ? '・' + optText(r) : '' }}</small></span><span class="go">入る ›</span></button>
          </template>
          <div class="muted small" v-if="S.online.length">いま オンライン：{{ S.online.join('・') }}</div>
        </div>
        <div v-if="S.lobby && S.lobby.watch && S.lobby.watch.length" class="card">
          <div class="h3">👀 観戦できる 部屋</div>
          <button v-for="r in S.lobby.watch" :key="'w' + r.id" class="row" @click="send({ op: 'watch', room: r.id })">
            <span class="grow"><b>{{ gname(r.game) }}</b><small>{{ r.players.join('・') }}・たいせん中{{ r.watchers ? '・👀 ' + r.watchers + '人が 見ています' : '' }}</small></span><span class="go">見る ›</span></button>
        </div>
        <div v-if="S.lobby" class="card" id="kzPush"></div>
      </template>

      <!-- ===== 部屋 ===== -->
      <template v-else>
        <div class="top"><button class="back" @click="send({ op: 'lobby' })">‹ ロビー</button>
          <button class="leavebtn" @click="leave">{{ S.room.watching ? '👀 観戦を やめる' : '🚪 部屋を出る' }}</button><button v-if="S.room.game !== 'life'" class="sndbtn" :title="snd ? '効果音を けす' : '効果音を ならす'" @click="toggleSnd">{{ snd ? '🔊' : '🔇' }}</button><b>{{ gname(S.room.game) }}<small v-if="S.room.watching" class="watchtag">👀 観戦中</small></b>
          <button class="code" @click="copyLink" title="押すと 招待リンクを コピー">部屋 <b>{{ S.room.id }}</b></button>
          <button v-if="isBig && S.full" class="fsbtn" @click="shrink" title="小さく もどす">✕</button>
          <button v-else-if="isBig && S.room.status !== 'wait'" class="fsbtn" @click="enterFull" title="画面いっぱいに">⛶</button></div>
        <div class="players">
          <span v-for="p in S.room.players" :key="p.name" class="pl" :class="{ me: p.name === S.me, cpu: p.cpu, away: p.away }"><i v-if="!p.cpu" :class="p.away ? 'off' : 'on'"></i>{{ p.name }}<em v-if="p.name === S.room.host">👑</em><small v-if="p.cpu && !p.name.startsWith('🤖')">（ロボが 代わりに）</small><small v-else-if="p.sub" class="awaytag">🤖 代打中</small><small v-else-if="p.away" class="awaytag">📶 はなれています</small></span>
          <span v-for="n in S.room.invited" :key="'i' + n" class="pl inv">✉ {{ n }}（招待中）</span>
          <span v-if="S.room.watching" class="pl watchme">👀 観戦中（スタンプと 応援が できるよ）</span>
          <span v-else-if="S.room.watchers && S.room.watchers.length" class="pl inv">👀 {{ S.room.watchers.join('・') }}</span>
          <button v-if="S.room.game === 'life' && window.LIFE_GUIDE" class="guidebtn" @click="openGuide">📖 ルール・攻略法</button>
        </div>

        <div v-if="S.room.status === 'wait'" class="card waitbox" :class="{ compact: twoStep }">
          <div class="big">{{ S.room.players.length }} / {{ S.room.max }} 人</div>
          <div class="muted">{{ optText(S.room) }}</div>
          <p class="small">相手に 部屋番号 <b>{{ S.room.id }}</b> を 伝えるか、招待リンクを 送ってね。</p>
          <div v-if="S.room.watching" class="note">👀 観戦中です。ゲームが はじまるのを 待っています…</div>
          <template v-else>
          <div class="btns"><button class="btn" @click="copyLink">招待リンクを コピー</button><button class="btn" @click="S.inviteOpen = !S.inviteOpen">オンラインの 人を 招待</button></div>
          <div v-if="mates.length" class="mates"><small class="muted">前に いっしょに あそんだ 人：{{ mates.join('・') }}</small><button class="btn" @click="inviteMates">📨 まとめて 招待</button></div>
          <div v-if="S.inviteOpen" class="chips">
            <span v-if="!invitable.length" class="muted small">いま オンラインの 人は いません（このページを 開いている 人が 出ます）</span>
            <button v-for="n in invitable" :key="n" class="chip" @click="act('invite', { name: n }); S.inviteOpen = false">{{ n }}</button></div>
          <template v-if="!step2">
            <component :is="'w-' + S.room.game" :room="S.room" :me="S.me" :act="act"></component>
            <button class="btn pri wide" @click="goStep(2)">つぎへ：キャラクターを えらぶ ›</button>
          </template>
          <template v-else>
          <button v-if="twoStep" class="btn wstep-back" @click="goStep(1)">‹ もどる（{{ optText(S.room) || '設定' }}）</button>
          <div v-if="S.meta[S.room.game] && S.meta[S.room.game].chars && window.LIFE_CHAR_PICKER" class="chrpick">
            <div class="h3s">キャラクターを えらんでね</div>
            <div class="chrgrid">
              <button v-for="c in window.LIFE_CHAR_PICKER.list" :key="c.id" class="chrbtn" :class="{ on: S.room.chars[S.me] === c.id, taken: takenBy(c.id) && takenBy(c.id) !== S.me }"
                      :disabled="!!takenBy(c.id) && takenBy(c.id) !== S.me" @click="act('char', { c: c.id }, '「' + c.name + '」に する？')">
                <span class="chrsv" v-html="window.LIFE_CHAR_PICKER.svg(c.id)"></span><b>{{ c.name }}</b><small>{{ takenBy(c.id) ? (takenBy(c.id) === S.me ? 'あなた' : takenBy(c.id)) : c.kind }}</small></button>
            </div>
            <div class="muted small">えらばなかった 人と ロボには、あいている キャラが つきます</div>
          </div>
          <div v-if="isHost && S.room.cpuOk" class="btns cpubtns">
            <button class="btn" :disabled="S.room.players.length >= S.room.max || S.busy" @click="act('cpu', { add: 1 })">🤖 ロボを 入れる</button>
            <button class="btn" :disabled="!S.room.players.some(p => p.cpu) || S.busy" @click="act('cpu', { add: 0 })">ロボを へらす</button></div>
          <div v-else-if="S.room.cpuOk" class="muted small">人数が たりないときは、{{ S.room.host }} さんが ロボを 入れられます</div>
          <template v-if="S.order && S.order.op === 'start'"><div class="sheet order inl">         <p class="oh">回る 順番を きめてね</p>         <small class="muted">いちばん 上の 人から スタート。自分の つぎの 人から カードを 引くよ</small>         <ol class="olist"><li v-for="(n, i) in S.order.list" :key="n"><span class="on">{{ i + 1 }}</span><b>{{ n }}</b><em v-if="i === 0">さいしょ</em>           <button class="ob" :disabled="i === 0" @click="orderMove(i, -1)">▲</button><button class="ob" :disabled="i === S.order.list.length - 1" @click="orderMove(i, 1)">▼</button></li></ol>         <div class="btns"><button class="btn" @click="orderRandom">🎲 ランダム</button><button class="btn" @click="orderRotate">↻ 1人 ずらす</button>           <button v-if="S.order.loser" class="btn" @click="orderFrom(S.order.loser)">🃏 ババの {{ S.order.loser }} から</button></div>         <div class="btns"><button class="btn" @click="S.order = null">やめる</button><button class="btn pri" :disabled="S.busy" @click="orderGo">この 順番で はじめる</button></div></div></template>
          <button v-else-if="isHost" class="btn pri wide" :disabled="!canStart || S.busy" @click="begin('start')">{{ canStart ? 'はじめる' : 'あと ' + (S.room.min - S.room.players.length) + '人 待っています' }}</button>
          <div v-else class="note">{{ S.room.host }} さんが はじめるのを 待っています…</div>
          </template>
          </template>
        </div>

        <div v-else class="card game">
          <component v-if="st" :key="S.room.id + '-' + S.room.no" :is="'g-' + S.room.game" :room="S.room" :me="S.me" :st="st" :act="act"></component>
          <div v-else class="note">読みこめませんでした</div>
        </div>

        <div v-if="S.room.status === 'end'" class="card result">
          <div class="res-h">{{ resultText }}</div>
          <div class="small">{{ S.room.result && S.room.result.text }}</div>
          <template v-if="S.order && (S.order.op === 'rematch' || S.order.op === 'nextphase')"><div class="sheet order inl">         <p class="oh">回る 順番を きめてね</p>         <small class="muted">いちばん 上の 人から スタート。自分の つぎの 人から カードを 引くよ</small>         <ol class="olist"><li v-for="(n, i) in S.order.list" :key="n"><span class="on">{{ i + 1 }}</span><b>{{ n }}</b><em v-if="i === 0">さいしょ</em>           <button class="ob" :disabled="i === 0" @click="orderMove(i, -1)">▲</button><button class="ob" :disabled="i === S.order.list.length - 1" @click="orderMove(i, 1)">▼</button></li></ol>         <div class="btns"><button class="btn" @click="orderRandom">🎲 ランダム</button><button class="btn" @click="orderRotate">↻ 1人 ずらす</button>           <button v-if="S.order.loser" class="btn" @click="orderFrom(S.order.loser)">🃏 ババの {{ S.order.loser }} から</button></div>         <div class="btns"><button class="btn" @click="S.order = null">やめる</button><button class="btn pri" :disabled="S.busy" @click="orderGo">この 順番で はじめる</button></div></div></template>
          <div v-else-if="S.room.watching" class="btns"><button class="btn" @click="act('unwatch', {})">👀 観戦を やめて ロビーへ</button></div>
          <div v-else class="btns"><button v-if="G && G.nextPhase && G.nextPhase(S.room)" class="btn pri" :disabled="S.busy" @click="begin('nextphase')">▶ {{ G.nextPhase(S.room) }}</button><button class="btn" :class="{ pri: !(G && G.nextPhase && G.nextPhase(S.room)) }" :disabled="S.busy" @click="begin('rematch')">もう一回</button><button class="btn" :disabled="S.busy" @click="act('leave', {})">🚪 部屋を出て ロビーへ</button></div>
        </div>

        <!-- スタンプ：はじめは かくして おく。押すと 一覧、✕ で とじる。絵は キャラクターの 表情（life_icons.js） -->
        <div class="stampbox">
          <button v-if="!stampOpen" class="stampopen" @click="stampOpen = true" title="スタンプを ひらく"><span v-if="stampSvg('👍')" v-html="stampSvg('👍')"></span><template v-else>👍</template>スタンプ</button>
          <div v-else class="stampbar">
            <button v-for="s in S.stamps" :key="s" class="st" :title="s" @click="act('stamp', { s })"><span v-if="stampSvg(s)" v-html="stampSvg(s)"></span><template v-else>{{ s }}</template></button>
            <button class="stclose" title="スタンプを とじる" @click="stampOpen = false">✕</button>
          </div>
        </div>
        <div class="floats"><div v-for="x in stampsNow" :key="x.t + x.by" class="float"><span v-if="stampSvg(x.s)" v-html="stampSvg(x.s)"></span><span v-else>{{ x.s }}</span><small>{{ x.by }}</small></div></div>
      </template>

      <div v-if="S.confirm" class="modal" @click.self="S.confirm = null"><div class="sheet confirm" :style="{ top: S.confirm.y + 'px' }"><p>{{ S.confirm.msg }}</p>
        <div class="btns"><button class="btn" @click="S.confirm = null">やめる</button><button class="btn pri" @click="S.confirm.go(); S.confirm = null">はい</button></div></div></div>
      <div v-if="guide.open && window.LIFE_GUIDE" class="modal guidem" @click.self="guide.open = false"><div class="sheet guide">
        <div class="gh"><b>{{ window.LIFE_GUIDE.title }}</b><button class="gx" @click="guide.open = false">✕ とじる</button></div>
        <div class="gtabs"><button v-for="t in window.LIFE_GUIDE.tabs" :key="t.k" :class="{ on: guide.tab === t.k }" @click="guide.tab = t.k">{{ t.n }}</button></div>
        <div class="gbody" v-html="(window.LIFE_GUIDE.tabs.find(t => t.k === guide.tab) || window.LIFE_GUIDE.tabs[0]).html"></div>
        <button class="btn wide" @click="guide.open = false">ゲームに もどる</button></div></div>
      <div v-if="S.toast" class="toast">{{ S.toast }}</div>
    </div>`,
  });
  for (const [k, g] of Object.entries(GAMES)) app.component("g-" + k, g.view);
  for (const [k, g] of Object.entries(GAMES)) if (g.waitView) app.component("w-" + k, g.waitView);
  app.mount("#app");
})();
