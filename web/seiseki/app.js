/* せいせきの履歴（画面はぜんぶ JavaScript）。
   ・まとめ（はじめの 画面）：この 週の がんばり・12週の カレンダー・アプリごとの カード（回数・さいご・ベスト・さいきんの 点）・週の レポート
   ・アプリを 押すと くわしく：数字・グラフ・しぼりこみ（コースなど）・日ごとの 記録（ひらくと くわしく・PDF・録音）
   Python へ：summary・load・pdf・voice・lock・report（どれも nonce つき。kit.js） */
"use strict";
const { createApp, reactive, computed } = Vue;
const ICON = { 計算: "calc", 国語: "book", 英語: "lang", スピーキング: "mic", タイピング: "keyboard", プログラミング: "code", 漢字: "pen", 連打: "zap", チェス: "crown", ストーリー: "swords",
  ITパスポート: "monitor", 基本情報: "terminal", 学習: "checkc", ログイン: "lock", 入力チェック: "alarm", ボードゲーム: "grid", オンライン対戦: "globe", トランプ: "gift" };
const NAME = { 計算: "算数・数学", 国語: "国語", 英語: "英語", スピーキング: "スピーキング", タイピング: "タイピング", プログラミング: "プログラミング", 漢字: "漢字", 連打: "連打ゲーム",
  チェス: "チェス", ストーリー: "ストーリー", ITパスポート: "ITパスポート", 基本情報: "基本情報", 学習: "まなんだ 単元", ログイン: "ログイン", 入力チェック: "入力チェック",
  ボードゲーム: "オセロ・五目並べ", オンライン対戦: "オンライン対戦", トランプ: "トランプ" };
const PAGE = 40;
const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WIN = ["勝ち", "かち", "勝利", "クリア", "1位"];

createApp({
  components: { ic: Ic },
  methods: { I(n, c) { return Icon.svg(n, c); }, iO: e => Icon.of(e), iL: s => Icon.lead(s), iX: s => Icon.strip(s) },
  setup() {
    const L = Kit.load("hist_v2", {});
    const S = reactive({ ready: false, args: {}, who: L.who ?? null, sum: {}, sumBusy: false, sheet: L.sheet || "", view: L.view || "sum",
      data: {}, busy: "", filter: "", pdfBusy: -1, toast: "", more: PAGE, open: -1, voice: {}, vbusy: "", playing: "",
      rep: { open: false, offset: 1, busy: false, err: "", data: null } });
    const keep = () => Kit.save("hist_v2", { who: S.who, sheet: S.sheet, view: S.view });
    const who = computed(() => (S.who === null ? S.args.me : S.who));                 // "" は みんな（管理者だけ）
    function onArgs(a) {
      const first = !S.ready;
      S.args = a; S.ready = true; Kit.takeReply(a);
      if (!a.admin) S.who = null;
      if (first) { loadSum(); if (S.view === "sheet" && S.sheet) load(S.sheet); }
    }
    let toastT = 0;
    function toast(m) { Kit.placeToast(); S.toast = m; clearTimeout(toastT); toastT = setTimeout(() => S.toast = "", 2600); }

    // ---- まとめ
    function loadSum(fresh) {
      const name = who.value;
      if (S.sum[name] && !fresh) return;
      S.sumBusy = true;
      Kit.ask({ type: "summary", name }, r => {
        S.sumBusy = false;
        if (r.error) { toast(r.error); return; }
        S.sum[r.summary.name] = r.summary;
      });
    }
    const sum = computed(() => S.sum[who.value] || null);
    function pickWho(n) { S.who = n; S.rep.data = null; S.filter = ""; S.more = PAGE; S.open = -1; keep(); loadSum(); }
    // この 週（月曜から）の 7日と、12週の カレンダー
    const today = ymd(new Date());
    const week = computed(() => {
      const d = new Date(); const off = (d.getDay() + 6) % 7; d.setDate(d.getDate() - off);
      const days = (sum.value || {}).days || {};
      return Array.from({ length: 7 }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); const k = ymd(x); return { k, w: WEEK[x.getDay()], n: (days[k] || [0])[0], future: k > today, today: k === today }; });
    });
    const weekDays = computed(() => week.value.filter(x => x.n > 0).length);
    const weekCount = computed(() => week.value.reduce((a, x) => a + x.n, 0));
    const streak = computed(() => {
      const days = (sum.value || {}).days || {}; const d = new Date(); let n = 0;
      if (!days[ymd(d)]) d.setDate(d.getDate() - 1);
      while (days[ymd(d)]) { n++; d.setDate(d.getDate() - 1); }
      return n;
    });
    const heat = computed(() => {
      const days = (sum.value || {}).days || {}; const d = new Date(); const off = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - off - 7 * 11);                                     // 12週前の 月曜
      const cols = [];
      for (let w = 0; w < 12; w++) {
        const col = [];
        for (let i = 0; i < 7; i++) { const x = new Date(d); x.setDate(d.getDate() + w * 7 + i); const k = ymd(x); const n = (days[k] || [0])[0]; col.push({ k, n, lv: k > today ? -1 : n === 0 ? 0 : n < 3 ? 1 : n < 6 ? 2 : 3 }); }
        cols.push({ col, m: w === 0 || col[0].k.slice(8) <= "07" ? +col[0].k.slice(5, 7) + "月" : "" });
      }
      return cols;
    });
    const items = computed(() => (sum.value || {}).items || []);
    const study = computed(() => items.value.filter(x => x.study));
    const games = computed(() => items.value.filter(x => !x.study));
    function spark(v) {
      if (!v || v.length < 2) return "";
      const W = 100, H = 28, mx = Math.max(...v), mn = Math.min(...v), sp = mx - mn || 1;
      return v.map((y, i) => `${(i * W / (v.length - 1)).toFixed(1)},${(H - 3 - (y - mn) / sp * (H - 6)).toFixed(1)}`).join(" ");
    }

    // ---- くわしく（1つの アプリ）
    function open(sheet) { S.sheet = sheet; S.view = "sheet"; S.filter = ""; S.more = PAGE; S.open = -1; keep(); load(sheet); Kit.top(); }
    function back() { S.view = "sum"; keep(); Kit.top(); }
    function load(sheet, fresh) {
      if (S.data[sheet] && !fresh) return;
      S.busy = sheet;
      Kit.ask({ type: "load", sheet, fresh: !!fresh }, r => {
        if (S.busy === sheet) S.busy = "";
        if (r.error) { toast(r.error); return; }
        S.data[r.sheet] = { cols: r.cols, rows: r.rows, view: r.view || {}, locks: r.locks, lockMax: r.lockMax, keep: r.keep };
        if (fresh) loadSum(true);
      });
    }
    const cur = computed(() => S.data[S.sheet] || null);
    const V = computed(() => (cur.value || {}).view || {});
    // 名前は すき間・全角半角の ちがいを 同じ 人と みる（サーバーの kzctx.name_key と 同じ きまり）
    const nameKey = s => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
    const mine = computed(() => ((cur.value || {}).rows || []).filter(r => !who.value || nameKey(r["名前"]) === nameKey(who.value))
      .sort((a, b) => String(a["日時"]).localeCompare(String(b["日時"])) || a._i - b._i));          // 古い 順（表示は 新しい 順に する）
    const fcol = computed(() => (V.value.labels || [])[0] || "");
    const filters = computed(() => {
      if (!fcol.value) return [];
      const m = {};
      for (const r of mine.value) { const k = String(r[fcol.value] ?? "").trim(); if (k) m[k] = (m[k] || 0) + 1; }
      const list = Object.entries(m).sort((a, b) => b[1] - a[1]);
      return list.length > 1 && list.length <= 16 ? list : [];
    });
    const rows = computed(() => (S.filter ? mine.value.filter(r => String(r[fcol.value]).trim() === S.filter) : mine.value));
    const scoreCol = computed(() => V.value.score || "");
    const resCol = computed(() => V.value.result || "");
    const num = v => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : null; };
    const scores = computed(() => rows.value.map(r => num(r[scoreCol.value])).filter(v => v !== null));
    const stats = computed(() => {
      const s = scores.value, out = [{ t: "回数", v: rows.value.length, u: "回" }];
      if (s.length) out.push({ t: "ベスト", v: Math.max(...s), u: unit.value }, { t: "平均", v: Math.round(s.reduce((a, b) => a + b, 0) / s.length * 10) / 10, u: unit.value }, { t: "さいご", v: s[s.length - 1], u: unit.value });
      if (resCol.value) { const w = rows.value.filter(r => WIN.some(x => String(r[resCol.value]).includes(x))).length; out.push({ t: "勝ち", v: w, u: "回" }, { t: "勝率", v: rows.value.length ? Math.round(w / rows.value.length * 100) : 0, u: "%" }); }
      return out;
    });
    const unit = computed(() => (scoreCol.value === "点数" ? "点" : scoreCol.value === "回数" ? "回" : ""));
    const chart = computed(() => {
      const pts = rows.value.map(r => ({ y: num(r[scoreCol.value]), d: String(r["日時"]).slice(5, 10).replace("-", "/") })).filter(p => p.y !== null).slice(-30);
      if (pts.length < 2) return null;
      const W = 320, H = 130, top = 12, bot = 22, v = pts.map(p => p.y);
      const pct = scoreCol.value === "点数" && Math.max(...v) <= 100;
      const max = pct ? 100 : Math.max(...v), min = pct ? 0 : Math.min(...v), span = max - min || 1;
      const xy = pts.map((p, i) => [10 + i * (W - 20) / (pts.length - 1), top + (1 - (p.y - min) / span) * (H - top - bot)]);
      const bi = v.indexOf(Math.max(...v));
      return { W, H, line: xy.map(p => p.map(n => n.toFixed(1)).join(",")).join(" "), area: `10,${H - bot} ` + xy.map(p => p.map(n => n.toFixed(1)).join(",")).join(" ") + ` ${W - 10},${H - bot}`,
        xy, best: xy[bi], bestV: v[bi], from: pts[0].d, to: pts[pts.length - 1].d, grid: pct ? [100, 80, 50, 0] : [max, min], y: g => top + (1 - (g - min) / span) * (H - top - bot), bot };
    });
    // 記録：日ごとに まとめる（新しい 順）
    const dayLabel = d => {
      const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
      if (d === ymd(t)) return "今日"; if (d === ymd(y)) return "きのう";
      const x = new Date(d.replace(/-/g, "/"));
      return `${x.getMonth() + 1}月${x.getDate()}日（${WEEK[x.getDay()]}）` + (x.getFullYear() !== t.getFullYear() ? ` ${x.getFullYear()}年` : "");
    };
    const groups = computed(() => {
      const out = [];
      for (const r of [...rows.value].reverse().slice(0, S.more)) {
        const d = String(r["日時"]).slice(0, 10);
        if (!out.length || out[out.length - 1].d !== d) out.push({ d, label: dayLabel(d), rows: [] });
        out[out.length - 1].rows.push(r);
      }
      return out;
    });
    const label = r => (V.value.labels || []).map(c => String(r[c] ?? "").trim()).filter(Boolean).join("・") || "—";
    const detailCols = computed(() => ((cur.value || {}).cols || []).filter(c => !["日時", "名前"].includes(c)));
    const tone = r => {
      if (resCol.value) return WIN.some(x => String(r[resCol.value]).includes(x)) ? "good" : String(r[resCol.value]).includes("引き") ? "mid" : "low";
      const n = num(r[scoreCol.value]);
      if (n === null || scoreCol.value !== "点数") return "";
      return n >= 80 ? "good" : n >= 50 ? "mid" : "low";
    };
    const badge = r => (resCol.value ? String(r[resCol.value] || "—") : scoreCol.value && r[scoreCol.value] !== "" ? r[scoreCol.value] : "");
    function openPdf(r) {
      S.pdfBusy = r._i;
      Kit.ask({ type: "pdf", sheet: S.sheet, i: r._i }, x => { S.pdfBusy = -1; if (x.error) toast(x.error); else Kit.openPdf(x.pdf); });
    }
    function csv() {
      const cols = (cur.value || {}).cols || [];
      const q = s => `"${String(s ?? "").replace(/"/g, '""')}"`;
      const text = "\ufeff" + [cols.map(q).join(","), ...rows.value.map(r => cols.map(c => q(r[c])).join(","))].join("\r\n");
      const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
      const a = document.createElement("a"); a.href = url; a.download = `履歴_${S.sheet}.csv`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    const when = d => String(d || "").slice(0, 16);
    const time = d => String(d || "").slice(11, 16);
    const ago = d => {
      const t = String(d || "").slice(0, 10); if (!t) return "";
      const n = Math.round((new Date(today.replace(/-/g, "/")) - new Date(t.replace(/-/g, "/"))) / 864e5);
      return n <= 0 ? "今日" : n === 1 ? "きのう" : n < 7 ? `${n}日前` : n < 31 ? `${Math.floor(n / 7)}週間前` : `${Math.floor(n / 30)}か月前`;
    };
    KZ.ready(onArgs);

    // ---- 録音（AI英語スピーキング「話す」）：聞く・鍵をかける
    function openVoice(r) {
      if (S.voice[r._rec]) { S.voice[r._rec].show = !S.voice[r._rec].show; return; }
      S.vbusy = r._rec;
      Kit.ask({ type: "voice", sheet: S.sheet, key: r._rec }, x => {
        S.vbusy = "";
        if (x.error) { toast(x.error); return; }
        S.voice[x.key] = { ...x, show: true };
      });
    }
    let audio = null;
    function play(key, k) {
      const v = S.voice[key], b64 = v && v.clips[k]; if (!b64) return;
      try { audio && audio.pause(); } catch (e) {}
      audio = new Audio(`data:${v.mime};base64,${b64}`); S.playing = key + k;
      audio.onended = audio.onerror = () => { if (S.playing === key + k) S.playing = ""; };
      audio.play().catch(() => { S.playing = ""; toast("このブラウザでは 再生できないみたい"); });
    }
    function lock(r) {
      const on = !r._lock;
      S.vbusy = "L" + r._rec;
      Kit.ask({ type: "lock", sheet: S.sheet, key: r._rec, on }, x => {
        S.vbusy = "";
        if (x.error) { toast(x.error); return; }
        toast(x.msg);
        if (x.ok) { r._lock = x.lock; const d = S.data[S.sheet]; if (d && d.locks != null) d.locks = x.locks; }
      });
    }
    // ---- 週の レポート（おうちの人向け。1人ずつ）
    function report(remake) {
      const R = S.rep;
      R.busy = true; R.err = "";
      Kit.ask({ type: "report", name: who.value || S.args.me, offset: R.offset, remake: !!remake }, x => {
        R.busy = false;
        if (x.error) { R.err = x.error; return; }
        R.data = x;
      });
    }
    function repOpen() { S.rep.open = !S.rep.open; if (S.rep.open && !S.rep.data) report(false); }
    function repSet(v) { S.rep.offset = v; S.rep.data = null; report(false); }
    return { S, ICON, NAME, who, pickWho, sum, week, weekDays, weekCount, streak, heat, items, study, games, spark, open, back, load, loadSum, cur, V, rows, mine,
      filters, fcol, stats, chart, groups, label, detailCols, tone, badge, openPdf, csv, when, time, ago, openVoice, play, lock, report, repOpen, repSet };
  },
  template: `
<div class="wrap" v-if="S.ready">
  <div v-if="S.toast" class="toast"><ic v-if="iL(S.toast)[0]" :n="iL(S.toast)[0]"></ic>{{ iX(iL(S.toast)[1]) }}</div>

  <div v-if="S.args.admin && (S.args.people || []).length > 1" class="people">
    <button v-for="p in S.args.people" :key="p" class="pp" :class="{ on: who === p }" @click="pickWho(p)">{{ p }}</button>
    <button class="pp" :class="{ on: who === '' }" @click="pickWho('')">みんな</button>
  </div>

  <!-- ===================== まとめ ===================== -->
  <template v-if="S.view === 'sum'">
    <div class="hero hist"><div class="hero-t"><div class="logo"><ic n="clip"></ic></div><div><b>{{ who ? who + ' さんの 記録' : 'みんなの 記録' }}</b><small>がんばりを ふりかえろう！</small></div></div></div>
    <div v-if="S.sumBusy && !sum" class="card center wait"><div class="spin"></div>読みこみ中…</div>
    <template v-else-if="sum">
      <div class="card wk">
        <div class="wk-h"><b>この 週</b><span><em>{{ weekDays }}</em>日 <small>/ 7日</small></span><span><em>{{ weekCount }}</em>回</span><span v-if="streak" class="fire">🔥<em>{{ streak }}</em>日 れんぞく</span></div>
        <div class="wk-d"><div v-for="d in week" :key="d.k" class="wd" :class="{ on: d.n > 0, today: d.today, fut: d.future }"><i>{{ d.n > 0 ? '✓' : '' }}</i><small>{{ d.w }}</small></div></div>
        <div class="heat-h small muted">12週の カレンダー（こい色ほど たくさん）</div>
        <div class="heat"><div v-for="(c, w) in heat" :key="w" class="hc"><small>{{ c.m }}</small><i v-for="x in c.col" :key="x.k" :class="'lv' + x.lv" :title="x.k + '：' + x.n + '回'"></i></div></div>
      </div>

      <div v-if="!items.length" class="card center muted empty">まだ 記録が ないよ。<br>べんきょうや ゲームを すると、ここに たまっていくよ！</div>
      <template v-for="grp in [['べんきょう', study], ['ゲーム', games]]" :key="grp[0]">
        <div v-if="grp[1].length" class="h3 sec">{{ grp[0] }}</div>
        <div class="apps">
          <button v-for="x in grp[1]" :key="x.sheet" class="app" @click="open(x.sheet)">
            <div class="app-h"><span class="ai"><ic :n="ICON[x.sheet] || 'file'"></ic></span><b>{{ NAME[x.sheet] || x.sheet }}</b><ic n="fwd" class="go"></ic></div>
            <div class="app-n">
              <span><em>{{ x.count }}</em>回</span>
              <span v-if="x.best != null">ベスト <em>{{ x.best }}</em>{{ x.unit }}</span>
              <span v-else-if="x.games">勝ち <em>{{ x.wins }}</em>/{{ x.games }}</span>
            </div>
            <svg v-if="spark(x.recent)" class="spk" viewBox="0 0 100 28" preserveAspectRatio="none"><polyline :points="spark(x.recent)" /></svg>
            <div class="app-f"><span>{{ ago(x.last) }}</span><span v-if="x.label" class="lb">{{ x.label }}</span></div>
          </button>
        </div>
      </template>

      <div class="card rep">
        <button class="rep-h" @click="repOpen"><ic n="chart"></ic><b>週の レポート</b><small>{{ who || S.args.me }} さんの 1週間を AIが まとめるよ（おうちの人向け）</small><ic :n="S.rep.open ? 'up' : 'down'"></ic></button>
        <template v-if="S.rep.open">
          <div class="chips"><button class="chip" :class="{ on: S.rep.offset === 1 }" @click="repSet(1)">先週</button><button class="chip" :class="{ on: S.rep.offset === 0 }" @click="repSet(0)">今週（ここまで）</button></div>
          <div v-if="S.rep.busy" class="center wait"><div class="spin"></div>まとめています…</div>
          <div v-else-if="S.rep.err" class="small" style="color:#b91c1c">{{ S.rep.err }}</div>
          <template v-else-if="S.rep.data">
            <div class="rep-w"><b>{{ S.rep.data.week }}</b>　学習した日：{{ S.rep.data.days }}日</div>
            <div v-if="!S.rep.data.facts.length" class="small muted">この週の 記録は ないよ</div>
            <div v-else class="rep-f"><span v-for="f in S.rep.data.facts" :key="f['教科']" class="rf"><ic :n="ICON[f['教科']] || 'file'"></ic>{{ f['教科'] }} {{ f['回数'] }}回<template v-if="f['平均点'] != null">・平均{{ f['平均点'] }}点</template><template v-if="f['正答率']">・正答率{{ f['正答率'] }}</template></span></div>
            <div v-if="S.rep.data.report" class="rep-ai">
              <p>{{ S.rep.data.report.summary }}</p>
              <div v-if="S.rep.data.report.good.length" class="rg"><b><ic n="thumb"></ic>よかった点</b><ul><li v-for="(g, k) in S.rep.data.report.good" :key="k">{{ g }}</li></ul></div>
              <div v-if="S.rep.data.report.next.length" class="rn"><b><ic n="target"></ic>来週の おすすめ</b><ul><li v-for="(g, k) in S.rep.data.report.next" :key="k">{{ g }}</li></ul></div>
              <div v-if="S.rep.data.report.praise" class="rp"><ic n="star"></ic>{{ S.rep.data.report.praise }}</div>
              <div class="small muted">AIが 作成（{{ when(S.rep.data.made) }}）　<button class="linkb" @click="report(true)">作りなおす（AIを1回）</button></div>
            </div>
            <button v-else-if="S.rep.data.facts.length" class="btn pri" @click="report(true)"><ic n="spark"></ic>AIに レポートを 書いてもらう（1回）</button>
          </template>
        </template>
      </div>
      <button class="btn ghost" @click="loadSum(true)"><ic n="refresh"></ic>さいしんに する</button>
    </template>
  </template>

  <!-- ===================== くわしく ===================== -->
  <template v-else>
    <div class="dt-top">
      <button class="bk" @click="back"><ic n="back"></ic>まとめ</button>
      <b><ic :n="ICON[S.sheet] || 'file'"></ic>{{ NAME[S.sheet] || S.sheet }}</b>
      <button class="bk icon" title="読みなおす" @click="load(S.sheet, true)"><ic n="refresh"></ic></button>
    </div>
    <div v-if="S.busy === S.sheet && !cur" class="card center wait"><div class="spin"></div>読みこみ中…</div>
    <template v-else-if="cur">
      <div v-if="filters.length" class="filt">
        <button class="fc" :class="{ on: !S.filter }" @click="S.filter = ''; S.more = 40">すべて <small>{{ mine.length }}</small></button>
        <button v-for="f in filters" :key="f[0]" class="fc" :class="{ on: S.filter === f[0] }" @click="S.filter = f[0]; S.more = 40">{{ f[0] }} <small>{{ f[1] }}</small></button>
      </div>
      <div v-if="!rows.length" class="card center muted empty">まだ 記録が ないよ</div>
      <template v-else>
        <div class="stats">
          <div v-for="s in stats" :key="s.t"><small>{{ s.t }}</small><b>{{ s.v }}<i>{{ s.u }}</i></b></div>
        </div>
        <div v-if="chart" class="card chart">
          <div class="ch-h"><b>うつりかわり</b><small>さいきん {{ Math.min(30, rows.length) }}回</small></div>
          <svg :viewBox="'0 0 ' + chart.W + ' ' + chart.H">
            <g v-for="g in chart.grid" :key="g"><line x1="10" :x2="chart.W - 10" :y1="chart.y(g)" :y2="chart.y(g)" class="gl" /><text x="12" :y="chart.y(g) - 3" class="gt">{{ g }}</text></g>
            <polygon :points="chart.area" class="ar" />
            <polyline :points="chart.line" class="ln" />
            <circle v-for="(p, k) in chart.xy" :key="k" :cx="p[0]" :cy="p[1]" r="2.6" class="pt" />
            <circle :cx="chart.best[0]" :cy="chart.best[1]" r="5" class="bp" />
            <text :x="Math.min(chart.W - 40, Math.max(20, chart.best[0]))" :y="Math.max(10, chart.best[1] - 8)" class="bt" text-anchor="middle">👑{{ chart.bestV }}</text>
            <text x="10" :y="chart.H - 6" class="gt">{{ chart.from }}</text><text :x="chart.W - 10" :y="chart.H - 6" class="gt" text-anchor="end">{{ chart.to }}</text>
          </svg>
        </div>

        <div v-for="g in groups" :key="g.d" class="day">
          <div class="day-h">{{ g.label }}<small>{{ g.rows.length }}回</small></div>
          <div class="list">
            <div v-for="r in g.rows" :key="r._i" class="rec" :class="{ open: S.open === r._i }">
              <button class="rhead" @click="S.open = S.open === r._i ? -1 : r._i">
                <span class="tm">{{ time(r['日時']) }}</span>
                <span class="grow"><b>{{ label(r) }}<ic v-if="r._lock" n="lock" class="lk"></ic><ic v-else-if="r._rec" n="headphones" class="hp"></ic></b><small v-if="!who">{{ r['名前'] }}</small></span>
                <em v-if="badge(r) !== ''" class="sc" :class="tone(r)">{{ badge(r) }}<i v-if="!V.result && V.score === '点数'">点</i></em>
                <ic :n="S.open === r._i ? 'up' : 'down'" class="achev"></ic>
              </button>
              <div v-if="S.open === r._i" class="rbody">
                <div v-for="c in detailCols" :key="c" class="kv"><span>{{ c }}</span><b>{{ r[c] === '' ? '—' : r[c] }}</b></div>
                <div v-if="r._rec" class="voice">
                  <div class="vrow">
                    <button class="btn" :disabled="S.vbusy === r._rec" @click="openVoice(r)"><ic n="headphones"></ic>{{ S.vbusy === r._rec ? '読みこみ中…' : (S.voice[r._rec] && S.voice[r._rec].show ? '録音を とじる' : '録音を 聞く') }}</button>
                    <button class="btn lockb" :class="{ on: r._lock }" :disabled="S.vbusy === 'L' + r._rec" @click="lock(r)"><ic n="lock"></ic>{{ r._lock ? '鍵をはずす' : '鍵をかける' }}</button>
                  </div>
                  <div class="small muted">鍵をかけた録音は 消えません{{ cur.locks != null ? '（' + cur.locks + ' / ' + cur.lockMax + '）' : '（1人' + cur.lockMax + '回まで）' }}。鍵のない録音は 新しい{{ cur.keep }}回だけ残ります</div>
                  <div v-if="S.voice[r._rec] && S.voice[r._rec].show" class="vlist">
                    <div v-for="(t, k) in S.voice[r._rec].texts" :key="k" v-show="t" class="vitem">
                      <button class="vplay" :class="{ live: S.playing === r._rec + k }" :disabled="!S.voice[r._rec].clips[k]" @click="play(r._rec, k)"><ic :n="S.voice[r._rec].clips[k] ? 'play' : 'x'"></ic></button>
                      <span class="grow">{{ t }}<small v-if="!S.voice[r._rec].clips[k]" class="muted">（録音なし）</small></span>
                    </div>
                  </div>
                </div>
                <div v-else-if="r._gone" class="small muted" style="margin:6px 0">録音は もう残っていません（新しい{{ cur.keep }}回と、鍵をかけた回だけ残ります）</div>
                <button v-if="r._pdf" class="btn pdf" :disabled="S.pdfBusy === r._i" @click="openPdf(r)"><ic n="file"></ic>{{ S.pdfBusy === r._i ? 'PDFを 作っています…' : 'そのときの 結果を PDFで 見る' }}</button>
              </div>
            </div>
          </div>
        </div>
        <button v-if="rows.length > S.more" class="btn" @click="S.more += 40">もっと 見る（あと {{ rows.length - S.more }}回）</button>
        <button class="btn ghost" @click="csv"><ic n="save"></ic>CSVで ダウンロード</button>
        <div class="small muted center" style="margin-top:10px">保存先：{{ S.args.storage }}</div>
      </template>
    </template>
  </template>
</div>
<div v-else class="loading">読みこみ中…</div>`,
}).mount("#app");
