/* 基本情報技術者試験 学習（教材の中のページ。ITパスポートの画面をもとに、科目A・科目Bに合わせたもの）。画面はぜんぶここ（Vue）。
   データ：data.js（window.ITP：解説・問題・用語）。
   記録：この端末（localStorage）と、Python 経由で Googleスプレッドシート（「基本情報」シート）の両方。
   Python → 画面：stats（スプレッドシートの記録から作った問題ごとの成績）、sessions（模試の履歴）、ai（AIの答え）、user
   画面 → Python：{ type: "log", ... }（1回分の結果）／{ type: "ask", ... }（AIに質問） */
const { createApp, reactive, computed, watch, nextTick } = Vue;
const D = window.ITP || { lessons: [], questions: [], terms: [] };

// ---- 分野 ----
const FIELDS = {
  T: { name: "テクノロジ系", short: "テクノロジ", color: "#3466d6" },
  M: { name: "マネジメント系", short: "マネジメント", color: "#23966a" },
  S: { name: "ストラテジ系", short: "ストラテジ", color: "#e07a2f" },
  B: { name: "科目B", short: "科目B", color: "#7b3fa1" },
};
const CATS = [
  ["T01", "基礎理論"], ["T02", "アルゴリズムとプログラミング"], ["T03", "コンピュータ構成要素"], ["T04", "システム構成要素"], ["T05", "ソフトウェア"], ["T06", "ハードウェア"],
  ["T07", "ユーザーインタフェース"], ["T08", "情報メディア"], ["T09", "データベース"], ["T10", "ネットワーク"], ["T11", "セキュリティ"], ["T12", "AI技術・AI駆動開発"],
  ["M12", "システム開発技術"], ["M13", "ソフトウェア開発管理技術"], ["M14", "プロジェクトマネジメント"], ["M15", "サービスマネジメント"], ["M16", "システム監査"],
  ["S17", "システム戦略"], ["S18", "システム企画"], ["S19", "経営戦略マネジメント"], ["S20", "技術戦略マネジメント"], ["S21", "ビジネスインダストリ"], ["S22", "企業活動"], ["S23", "法務"], ["S24", "データ・AIの利活用"],
  ["B1", "アルゴリズムとプログラミング（科目B）"], ["B2", "情報セキュリティ（科目B）"],
].map(([id, name]) => ({ id, name, f: id[0] }));
const CAT = Object.fromEntries(CATS.map(c => [c.id, c]));
const KANA = ["ア", "イ", "ウ", "エ", "オ", "カ", "キ", "ク", "ケ", "コ", "サ", "シ"];
const Q = D.questions.filter(q => CAT[q.cat] && Array.isArray(q.choices) && q.choices.length >= 2 && q.choices.length <= KANA.length);
const QID = Object.fromEntries(Q.map(q => [q.id, q]));
const LESSON = Object.fromEntries((D.lessons || []).map(l => [l.cat, l]));
const TERMS = (D.terms || []).filter(t => t.term && t.def);

// 模試の形（n のキー：1文字なら分野、2文字以上なら中分類）
const EXAMS = {
  A: { name: "科目A 模試", n: { T: 41, M: 7, S: 12 }, min: 90 },
  B: { name: "科目B 模試", n: { B1: 16, B2: 4 }, min: 100 },
  miniA: { name: "科目A ミニ模試", n: { T: 14, M: 2, S: 4 }, min: 30 },
  miniB: { name: "科目B ミニ模試", n: { B1: 4, B2: 1 }, min: 25 },
};
const PASS_TOTAL = 600;             // 科目A・科目B それぞれ 600点以上（分野ごとの基準点はない）
const GROUP = { T: ["テクノロジ", "#3466d6"], M: ["マネジメント", "#23966a"], S: ["ストラテジ", "#e07a2f"], B: ["科目B", "#7b3fa1"], B1: ["アルゴリズム", "#7b3fa1"], B2: ["セキュリティ", "#c2416e"] };
const inGroup = (q, g) => g.length === 1 ? q.cat[0] === g : q.cat === g;

// ---- 毎日の学習・合格までの目安（共通の道具は exam_kit.js）----
const K = window.ExamKit;
const TARGET = q => q.cat[0] === "B" ? 300 : 90;     // 1問の 本番の目安（秒）：科目A 90分÷60問、科目B 100分÷20問
const DAILY = q => q.cat[0] !== "B";                  // 今日の10問は 科目A（科目Bは 1問 5分 かかるので 別に）
const GOALS = [
  { k: "A", name: "科目A", color: "#3466d6", pass: 600, n: 60, of: q => q.cat[0] !== "B" },
  { k: "B", name: "科目B", color: "#7b3fa1", pass: 600, n: 20, of: q => q.cat[0] === "B" },
];

// ---- 科目B トレース練習（trace.js：scripts/build_fe_trace.py が 擬似言語を 実際に 動かして 作った 答え）----
const TR = (window.FE_TRACE || []).filter(t => t.code && t.call);
const TRID = Object.fromEntries(TR.map(t => [t.id, t]));
const trNorm = v => String(v ?? "").normalize("NFKC").replace(/[\s{}（）()]/g, "").replace(/、/g, ",").replace(/^真$/, "true").replace(/^偽$/, "false").replace(/^−/, "-").toLowerCase();

// ---- 2027年度からの 新しい分野（IPA の シラバス案 Ver.0.1 の 大分類。配分などは まだ 未公表）----
const NF = { 1: "ビジネス変革", 2: "データ・AIの利活用", 3: "組織活動", 4: "デジタル技術", 5: "システムの開発・運用", 6: "セキュリティ", 7: "倫理・コンプライアンス" };
const NF_OF_CAT = { T01: 4, T02: 5, T03: 4, T04: 4, T05: 4, T06: 4, T07: 4, T08: 4, T09: 4, T10: 4, T11: 6, T12: 4, M12: 5, M13: 5, M14: 1, M15: 1, M16: 3, S17: 1, S18: 1, S19: 1, S20: 1, S21: 1, S22: 3, S23: 7, S24: 2, B1: 5, B2: 6 };
const NF_OF_Q = { "T12-010": 5, "T12-011": 5, "T12-012": 5 };       // 分野と ちがう 大分類に 入る 問題
const nfOf = q => NF_OF_Q[q.id] || NF_OF_CAT[q.cat] || 4;

// ---- 保存（この端末） ----
const LS_KEY = "fe_v1";
function loadLocal() { try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch (e) { return {}; } }
// 記録は 人ごとに 分けて 端末に 置く（きょうだいで 同じ 端末を 使っても まざらない）。だれか わかるまでは 前の 置き場所
const BLANK = () => ({ stats: {}, flags: {}, known: {}, sessions: [], exam: null, examDate: "", unsent: [],
  days: [], cardSrs: {}, why: {}, whyN: {}, reported: {}, today: null, syncT: {}, trace: {} });
const nk = u => String(u || "").normalize("NFKC").replace(/\s+/g, "");
const keyOf = u => u ? `${LS_KEY}:${nk(u)}` : LS_KEY;
const local = Object.assign(BLANK(), loadLocal());
function persist() { try { localStorage.setItem(keyOf(local.owner), JSON.stringify(local)); } catch (e) { } }

// ---- 小道具 ----
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pct = (c, n) => n ? Math.round(c / n * 100) : 0;
const pad2 = n => String(n).padStart(2, "0");
const fmtTime = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const app = createApp({
  components: { ic: Ic, 'rd-bar': window.ExamReader.Bar, 'rd-set': window.ExamReader.Settings },
  methods: { I(n, c) { return Icon.svg(n, c); }, iO: e => Icon.of(e), iL: s => Icon.lead(s), iX: s => Icon.strip(s) },
  setup() {
    const S = reactive({
      view: "home", user: "", ai: {}, aiWait: "", server: {}, serverSessions: [],
      // 学ぶ
      lessonCat: "", learnField: "T",
      // 演習・模試の進行
      run: null,            // { mode, title, ids, i, answers:{id:choice}, flags:{}, checked:{}, start, limit, done, result }
      setup: { nf: 1, scope: "cat", f: "T", cat: "T01", n: 10, order: "smart" },
      // 用語カード
      cards: null,          // { list:[...], i, flip }
      cardScope: "all",
      reviewFilter: "all",
      examDate: local.examDate || "",
      tick: 0, toast: "", confirm: null,
      memoAt: null, memoReady: false,
      serverDays: [], chat: {}, chatIn: {}, report: null, coach: "", coachWait: false, lastAi: "",
      tr: null,             // トレース練習：{ id, ans:{"行-列": 値}, fin, checked, start, focus }
    });
    const L = reactive(local);
    // 使う 人が きまった／かわった：その 人の 記録に 入れかえる。前の（だれの とも 決まって いない）記録は、はじめに 開いた 人の ものに
    function switchOwner(u) {
      let data = null;
      try { data = JSON.parse(localStorage.getItem(keyOf(u)) || "null"); } catch (e) { data = null; }
      if (!data && !local.owner) { data = JSON.parse(JSON.stringify(local)); try { localStorage.removeItem(LS_KEY); } catch (e) { } }
      for (const k of Object.keys(L)) delete L[k];
      Object.assign(L, BLANK(), data || {}, { owner: u });
      persist();
    }
    // この画面は、教材のページの中の背の高い枠（iframe）。画面の真ん中に出すと見えないところに出てしまうので、
    // いま見えている場所（外側のページのスクロール位置）を調べて、そこに出す
    function visibleTop() {
      return KZ.view().top;                 // 枠の 中でも ページ そのもの でも
    }
    function visibleHeight() { return KZ.view().height; }
    const place = (name, ratio) => document.documentElement.style.setProperty(name, Math.round(visibleTop() + visibleHeight() * ratio) + "px");
    let toastTimer = 0;
    const toast = m => { place("--tt", 0.04); S.toast = m; clearTimeout(toastTimer); toastTimer = setTimeout(() => S.toast = "", 2400); };
    const send = v => KZ.setValue({ ...v, nonce: uid() });
    const sendLog = v => KZ.sendSure({ ...v, nonce: uid() }, S.user);   // 成績は とどくまで 送りなおす
    const top = () => { window.scrollTo(0, 0); try { window.frameElement && window.frameElement.scrollIntoView({ block: "start" }); } catch (e) { } };

    // ---- 成績（この端末＋スプレッドシート） ----
    // 1問ごと：{ n: 解いた回数, c: 正解の回数, last: 1/0（いちばん新しい結果）, t: 日時 }
    const stat = id => {
      const a = L.stats[id], b = S.server[id];
      if (a && b) return (b.n > a.n ? b : a);
      return a || b || null;
    };
    function record(id, ok) {
      const prev = stat(id) || { n: 0, c: 0, k: 0 };
      const s = L.stats[id] = { ...prev };
      s.k = ok ? (prev.n ? (prev.last ? Math.max(1, prev.k || 1) : 0) : 0) + 1 : 0;     // 続けて 正解した 回数（復習の 間かくに 使う）
      s.n++; if (ok) s.c++; s.last = ok ? 1 : 0; s.t = Date.now();
      const d = K.todayNo(); if (!L.days.includes(d)) L.days = [...L.days, d].slice(-200);
    }
    const catStat = computed(() => {
      void S.tick;
      const out = {};
      for (const c of CATS) out[c.id] = { n: 0, c: 0, seen: 0, total: 0, wrong: 0 };
      for (const q of Q) {
        const o = out[q.cat]; o.total++;
        const s = stat(q.id); if (!s) continue;
        o.seen++; o.n += s.n; o.c += s.c; if (s.last === 0) o.wrong++;
      }
      return out;
    });
    const fieldStat = computed(() => {
      const out = Object.fromEntries(Object.keys(FIELDS).map(k => [k, { n: 0, c: 0, seen: 0, total: 0 }]));
      for (const c of CATS) { const a = catStat.value[c.id], o = out[c.f]; o.n += a.n; o.c += a.c; o.seen += a.seen; o.total += a.total; }
      return out;
    });
    const allStat = computed(() => Object.values(fieldStat.value).reduce((a, b) => ({ n: a.n + b.n, c: a.c + b.c, seen: a.seen + b.seen, total: a.total + b.total }), { n: 0, c: 0, seen: 0, total: 0 }));
    const weakIds = computed(() => { void S.tick; return Q.filter(q => { const s = stat(q.id); return s && (s.last === 0 || (s.n >= 2 && s.c / s.n < 0.6)); }).map(q => q.id); });
    const flagIds = computed(() => Object.keys(L.flags).filter(id => QID[id]));
    const sessions = computed(() => {
      const seen = new Set(), out = [];
      for (const s of [...L.sessions, ...S.serverSessions]) { if (!s.key || seen.has(s.key)) continue; seen.add(s.key); out.push(s); }
      return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    });
    const examSessions = computed(() => sessions.value.filter(s => EXAMS[s.mode]));
    const weakCats = computed(() => CATS.map(c => ({ ...c, s: catStat.value[c.id] })).filter(c => c.s.n >= 3).sort((a, b) => a.s.c / a.s.n - b.s.c / b.s.n).slice(0, 5));
    const daysLeft = computed(() => {
      if (!S.examDate) return null;
      const d = Math.ceil((new Date(S.examDate + "T00:00:00") - new Date(today() + "T00:00:00")) / 86400000);
      return d;
    });
    watch(() => S.examDate, v => { if (L.examDate !== v) { L.examDate = v; L.syncT = { ...(L.syncT || {}), examDate: Date.now() }; persist(); } });
    watch(() => S.confirm, v => { if (v) place("--mt", 0.25); });
    watch(() => S.report, v => { if (v) place("--mt", 0.12); });

    // ---- 今日の10問（間隔を あけた 復習 ＋ 新しい問題）----
    const dueIds = computed(() => { void S.tick; return K.dueList(Q.filter(DAILY).map(q => q.id), stat); });
    const todayInfo = computed(() => { void S.tick; const t = L.today; return t && t.d === K.todayNo() ? t : { d: K.todayNo(), runs: 0, n: 0, c: 0 }; });
    const todayCount = computed(() => { void S.tick; const t = K.todayNo(); return Q.filter(q => { const s = L.stats[q.id]; return s && s.t && K.dayNo(s.t) === t; }).length; });
    const todayPlan = computed(() => { const rev = Math.min(dueIds.value.length, 6); return { rev, fresh: 10 - rev }; });
    // 新しい問題：まだ 解いていない 問題が 多くて、解いた割合が 低い 分野から（本番の 出題数の 比に 近く）
    function freshIds(n, skip) {
      const out = [], pool = {};
      for (const q of Q) if (DAILY(q) && !stat(q.id) && !skip.has(q.id)) (pool[q.cat] = pool[q.cat] || []).push(q.id);
      for (const c in pool) pool[c] = shuffle(pool[c]);
      while (out.length < n) {
        const cats = Object.keys(pool).filter(c => pool[c].length); if (!cats.length) break;
        const wt = c => (1 - catStat.value[c].seen / Math.max(1, catStat.value[c].total)) * catStat.value[c].total + 0.5;
        let r = Math.random() * cats.reduce((a, c) => a + wt(c), 0), pickC = cats[0];
        for (const c of cats) { r -= wt(c); if (r <= 0) { pickC = c; break; } }
        out.push(pool[pickC].shift());
      }
      return out;
    }
    function startToday() {
      const rev = dueIds.value.slice(0, 6), skip = new Set(rev);
      let ids = [...rev, ...freshIds(10 - rev.length, skip)];
      if (ids.length < 10) ids.push(...pickIds(Q.filter(DAILY).map(q => q.id).filter(id => !ids.includes(id)), 10 - ids.length, "smart"));
      startDrill(shuffle(ids), "今日の10問", "today");
    }
    const streakDays = computed(() => { void S.tick; return K.streak([...L.days, ...S.serverDays.map(K.strNo)]); });
    const paceText = computed(() => {
      const d = daysLeft.value;
      if (d === null) return "";
      if (d < 0) return "試験日を 過ぎています。次の 試験日を 入れなおしてください。";
      const unseen = Q.filter(q => DAILY(q) && !stat(q.id)).length;
      if (!unseen) return `試験まで ${d}日。全部の問題を 1回は 解きました。あとは 復習と 模試で 仕上げましょう。`;
      return `試験まで ${d}日：まだ解いていない ${unseen}問 → 1日 ${Math.ceil(unseen / Math.max(1, d))}問 で ぜんぶに 届きます（復習は 別に）。`;
    });

    // ---- 合格までの 目安（解いた問題の 出来から 予想。難しい問題ほど 重く）----
    const goalEst = computed(() => {
      void S.tick;
      const out = GOALS.map(g => ({ ...g, ...K.estimate(Q.filter(g.of), stat) }));
      for (const g of out) if (g.from) {          // 合わせた 予想（まだ 解いていない 分野が あれば 出さない）
        const parts = g.from.map(k => out.find(x => x.k === k));
        g.score = parts.every(x => x.score != null) ? Math.round(parts.reduce((a, x) => a + x.score * x.n, 0) / parts.reduce((a, x) => a + x.n, 0)) : null;
        g.sure = parts.every(x => x.sure);
      }
      for (const g of out) g.need = g.score != null && g.score < g.pass ? Math.max(1, Math.ceil((g.pass - g.score) / 1000 * g.n)) : 0;
      return out;
    });
    const goalNote = computed(() => goalEst.value.some(g => !g.sure) ? "まだ 解いた問題が 少ない分野が あるので、ざっくりの 目安です（各 15問 以上で 安定します）。" : "最近の 出来を 重く、難しい問題ほど 重く 計算した 目安です。");

    // ---- 用語カードの 復習 ----
    const cardStat = t => { const c = L.cardSrs[t.term]; return c ? { t: c.t, last: c.k > 0 ? 1 : 0, k: c.k } : null; };
    const dueCards = computed(() => { void S.tick; const today = K.todayNo(); return TERMS.filter(t => { const d = K.dueDay(cardStat(t)); return d != null && d <= today; }); });

    // ---- 2027年度からの 分野で 見た 成績 ----
    const nfStat = computed(() => {
      void S.tick;
      return Object.entries(NF).map(([k, name]) => {
        const qs = Q.filter(q => nfOf(q) === +k); let n = 0, c = 0, seen = 0;
        for (const q of qs) { const s = stat(q.id); if (s) { seen++; n += s.n; c += s.c; } }
        return { k: +k, name, total: qs.length, seen, n, c };
      });
    });

    // ---- 1問に かかった 時間 ----
    function tickTime() {
      const r = S.run; if (!r || r.done || !r.qt) return;
      const id = r.ids[r.i], now = Date.now();
      if (!r.checked[id]) r.qt[id] = Math.min(1800, (r.qt[id] || 0) + (now - (r.at || now)) / 1000);
      r.at = now;
    }
    const qNow = computed(() => { void S.tick; const r = S.run; if (!r || !r.qt || !cur.value) return 0; const id = cur.value.id; return (r.qt[id] || 0) + (r.checked[id] || r.done ? 0 : (Date.now() - r.at) / 1000); });
    const examPace = computed(() => {
      void S.tick; const r = S.run; if (!r || !r.limit) return "";
      const done = r.ids.filter(id => r.answers[id] != null), used = r.limit - remain.value;
      if (done.length < 3) return "";
      const want = done.reduce((a, id) => a + TARGET(QID[id]), 0), diff = Math.round((used - want) / 60);
      return `ペース：${done.length}問 で ${fmtTime(used)}（目安 ${fmtTime(want)}）` + (diff > 1 ? `…${diff}分 おくれ気味` : diff < -1 ? `…${-diff}分 よゆう` : "…ちょうど よい");
    });
    const timeInfo = computed(() => {
      const r = S.run; if (!r || !r.result || !r.qt) return null;
      const xs = r.ids.filter(id => r.qt[id] > 0).map(id => ({ id, s: r.qt[id] }));
      if (xs.length < 2) return null;
      const avg = xs.reduce((a, x) => a + x.s, 0) / xs.length, target = xs.reduce((a, x) => a + TARGET(QID[x.id]), 0) / xs.length;
      return { avg, target, slow: [...xs].sort((a, b) => b.s / TARGET(QID[b.id]) - a.s / TARGET(QID[a.id])).slice(0, 5) };
    });

    // ---- まちがえた 理由 ----
    function setWhy(id, k) {
      const r = S.run; if (!r || !r.why) return;
      const prev = r.why[id]; if (prev === k) return;
      if (prev && L.whyN[prev]) L.whyN[prev]--;
      r.why[id] = k; L.why[id] = k; L.whyN[k] = (L.whyN[k] || 0) + 1; persist(); S.tick++;
    }
    const whyList = counts => { const tot = Object.values(counts).reduce((a, b) => a + b, 0); return K.REASONS.map(([k, name, tip]) => ({ k, name, tip, n: counts[k] || 0, p: tot ? (counts[k] || 0) / tot * 100 : 0 })).filter(x => x.n).sort((a, b) => b.n - a.n); };
    const runWhy = computed(() => { const r = S.run; if (!r || !r.why) return []; const c = {}; for (const id in r.why) c[r.why[id]] = (c[r.why[id]] || 0) + 1; return whyList(c); });
    const allWhy = computed(() => { void S.tick; return whyList(L.whyN); });
    function askCoach() {
      S.coachWait = true;
      const weak = weakCats.value.map(c => `${c.name} ${pct(c.s.c, c.s.n)}%`);
      KZ.setValue({ type: "coach", nonce: uid(), reasons: Object.fromEntries(allWhy.value.map(w => [w.name, w.n])), weak,
        estimate: goalEst.value.map(g => `${g.name}：予想 ${g.score ?? "—"}点（合格ライン ${g.pass}点・${g.seen}/${g.total}問 解いた）`),
        days_left: daysLeft.value, today: `今日 ${todayCount.value}問・${streakDays.value}日 連続`, pace: paceText.value });
    }

    // ---- 科目B トレース練習 ----
    const trGiven = (t, r, c) => r === 0 || (t.given || []).includes(t.watch[c]);       // 1行目と given の 列は はじめから 見せる
    const trIsArr = (t, c) => t.rows.some(r => String(r.vals[c]).startsWith("{"));
    const trNext = computed(() => { void S.tick; return TR.find(t => !(L.trace[t.id] && L.trace[t.id].ok)) || null; });
    const trDone = computed(() => { void S.tick; return TR.filter(t => L.trace[t.id] && L.trace[t.id].ok).length; });
    const trAfter = computed(() => { void S.tick; const i = TR.findIndex(t => S.tr && t.id === S.tr.id); return [...TR.slice(i + 1), ...TR.slice(0, i)].find(t => !(L.trace[t.id] && L.trace[t.id].ok)) || null; });
    function openTrace(id) { S.tr = { id, ans: {}, fin: "", checked: false, start: Date.now(), focus: 0 }; S.view = "traceRun"; top(); }
    const trCur = computed(() => S.tr ? TRID[S.tr.id] : null);
    const trTarget = t => t.kind === "read" ? 90 : 240;
    const trSecs = computed(() => { void S.tick; return S.tr ? ((S.tr.end || Date.now()) - S.tr.start) / 1000 : 0; });
    const trCell = (r, c) => { const t = trCur.value, x = S.tr; if (!t || !x || !x.checked || trGiven(t, r, c)) return ""; return trNorm(x.ans[r + "-" + c]) === trNorm(t.rows[r].vals[c]) ? "ok" : "ng"; };
    const trFinOk = computed(() => !!(S.tr && trCur.value && trNorm(S.tr.fin) === trNorm(trCur.value.result)));
    const trScore = computed(() => {
      const t = trCur.value, x = S.tr; if (!t || !x || !x.checked) return null;
      let c = 0, n = 0;
      if (t.kind === "trace") t.rows.forEach((row, r) => row.vals.forEach((v, k) => { if (!trGiven(t, r, k)) { n++; if (trCell(r, k) === "ok") c++; } }));
      n++; if (trFinOk.value) c++;
      return { c, n };
    });
    function trCheck() {
      const x = S.tr, t = trCur.value; if (!x || !t || x.checked) return;
      x.checked = true; x.end = Date.now();
      const sc = trScore.value, ok = sc.c === sc.n, secs = Math.round((x.end - x.start) / 1000);
      const old = L.trace[t.id] || { n: 0 };
      L.trace[t.id] = { ok: ok || !!old.ok, last: ok ? 1 : 0, n: old.n + 1, t: Date.now() };
      const d = K.todayNo(); if (!L.days.includes(d)) L.days = [...L.days, d].slice(-200);
      persist(); S.tick++;
      sendLog({ type: "log", key: uid(), mode: "trace", title: "トレース練習：" + t.title, c: sc.c, n: sc.n, secs, rows: [[t.id, ok ? 1 : 0, secs]] });
      nextTick(() => { const el = document.querySelector(".trres"); if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" }); });
    }

    // ---- 「この問題 おかしい？」 ----
    function openReport(q) { S.report = { id: q.id, what: "", note: "" }; }
    function sendReport() {
      const x = S.report; if (!x || !x.what) return;
      send({ type: "report", id: x.id, what: x.what, note: x.note });
      L.reported[x.id] = 1; persist(); S.report = null; toast("送りました。見直して 直します");
    }

    // ---- 問題を選ぶ ----
    // smart：まだ解いていない → まちがえた → 正答率が低い の順に多めに（同じくらいならランダム）
    function pickIds(pool, n, order) {
      if (order === "random") return shuffle(pool).slice(0, n);
      const score = id => { const s = stat(id); if (!s) return 0 + Math.random(); if (s.last === 0) return 1 + Math.random(); return 2 + s.c / s.n + Math.random(); };
      if (order === "seq") return pool.slice(0, n);
      return [...pool].sort((a, b) => score(a) - score(b)).slice(0, n);
    }
    function examIds(kind) {
      const ids = [];
      for (const f of Object.keys(EXAMS[kind].n)) {
        const pool = Q.filter(q => inGroup(q, f)).map(q => q.id);
        // 中分類が偏らないように、中分類ごとに順番に1問ずつ取る（各中分類の中は smart の順）
        const byCat = {};
        for (const id of pickIds(pool, pool.length, "smart")) (byCat[QID[id].cat] = byCat[QID[id].cat] || []).push(id);
        const lists = Object.values(byCat).map(shuffle);
        const want = EXAMS[kind].n[f], got = [];
        const weight = l => l.length;
        while (got.length < want && lists.some(l => l.length)) {
          // 問題数の多い中分類ほど多めに出す（本番の出題比率に近づける）
          const avail = lists.filter(l => l.length), total = avail.reduce((a, l) => a + weight(l), 0);
          let r = Math.random() * total, pickL = avail[0];
          for (const l of avail) { r -= weight(l); if (r <= 0) { pickL = l; break; } }
          got.push(pickL.shift());
        }
        ids.push(...shuffle(got));
      }
      return ids;
    }

    // ---- 演習（1問ずつ答え合わせ） ----
    function startDrill(ids, title, mode) {
      if (!ids.length) { toast("出せる問題がありません"); return; }
      S.run = { mode: mode || "drill", title, ids, i: 0, answers: {}, checked: {}, flags: {}, start: Date.now(), limit: 0, done: false, result: null, key: uid(), qt: {}, at: Date.now(), why: {} };
      S.view = "run"; top();
    }
    function startFromSetup() {
      const st = S.setup;
      let pool = st.scope === "cat" ? Q.filter(q => q.cat === st.cat) : st.scope === "field" ? Q.filter(q => q.cat[0] === st.f) : st.scope === "weak" ? weakIds.value.map(id => QID[id])
        : st.scope === "flag" ? flagIds.value.map(id => QID[id]) : st.scope === "new" ? Q.filter(q => !stat(q.id)) : st.scope === "nf" ? Q.filter(q => nfOf(q) === st.nf) : Q;
      const ids = pickIds(pool.map(q => q.id), st.n === "all" ? pool.length : +st.n, st.order);
      const title = st.scope === "cat" ? CAT[st.cat].name : st.scope === "field" ? FIELDS[st.f].name : st.scope === "nf" ? "2027年の分野：" + NF[st.nf] : { weak: "苦手な問題", flag: "見直し（★）", new: "まだ解いていない問題", all: "全分野" }[st.scope];
      startDrill(ids, title, "drill");
    }
    function drillCat(cat, n) { startDrill(pickIds(Q.filter(q => q.cat === cat).map(q => q.id), n || 10, "smart"), CAT[cat].name, "drill"); }

    // ---- 模試（最後にまとめて採点） ----
    function startExam(kind) {
      if (L.exam && L.exam.kind) {
        S.confirm = { msg: "とちゅうの模試があります。続けますか？", ok: "続ける", cancel: "新しく始める", fn: () => resumeExam(), no: () => { L.exam = null; persist(); startExam(kind); } };
        return;
      }
      const ids = examIds(kind);
      S.run = { mode: kind, title: EXAMS[kind].name, ids, i: 0, answers: {}, checked: {}, flags: {}, start: Date.now(), limit: EXAMS[kind].min * 60, done: false, result: null, key: uid(), kind, qt: {}, at: Date.now(), why: {} };
      saveExam(); S.view = "run"; top();
    }
    function saveExam() { const r = S.run; if (!r || !r.limit || r.done) return; L.exam = { kind: r.kind, ids: r.ids, i: r.i, answers: r.answers, flags: r.flags, start: r.start, limit: r.limit, key: r.key, title: r.title, qt: r.qt }; persist(); }
    function resumeExam() {
      const e = L.exam; if (!e) return;
      S.run = { mode: e.kind, title: e.title, ids: e.ids, i: e.i || 0, answers: e.answers || {}, checked: {}, flags: e.flags || {}, start: e.start, limit: e.limit, done: false, result: null, key: e.key, kind: e.kind, qt: e.qt || {}, at: Date.now(), why: {} };
      S.view = "run"; top();
      if (remain.value <= 0) finishRun(true);
    }
    const isExam = computed(() => S.run && !!S.run.limit);
    const remain = computed(() => { void S.tick; const r = S.run; return r && r.limit ? r.limit - (Date.now() - r.start) / 1000 : 0; });
    setInterval(() => {
      S.tick++;
      if (S.run && S.run.limit && !S.run.done && remain.value <= 0) { toast("時間です。採点します"); finishRun(true); }
    }, 1000);

    const cur = computed(() => S.run ? QID[S.run.ids[S.run.i]] : null);
    function choose(k) {
      const r = S.run, q = cur.value; if (!r || !q || r.done) return;
      if (!isExam.value && r.checked[q.id]) return;
      tickTime();
      r.answers[q.id] = k;
      if (!isExam.value) {                    // 演習：すぐ答え合わせ
        r.checked[q.id] = true; record(q.id, k === q.answer); persist(); S.tick++;
        nextTick(() => { const el = document.querySelector(".fb"); if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" }); });
      } else saveExam();
    }
    function go(i) { const r = S.run; if (!r) return; tickTime(); r.i = Math.max(0, Math.min(r.ids.length - 1, i)); if (isExam.value) saveExam(); S.navOpen = false; top(); }
    function next() { const r = S.run; if (r.i < r.ids.length - 1) go(r.i + 1); else finishAsk(); }
    function toggleFlag(id) { if (L.flags[id]) delete L.flags[id]; else L.flags[id] = 1; L.syncT = { ...(L.syncT || {}), flags: Date.now() }; persist(); }
    function toggleMark(id) { const r = S.run; r.flags[id] = !r.flags[id]; saveExam(); }
    function finishAsk() {
      const r = S.run; if (!r) return;
      if (isExam.value) {
        const blank = r.ids.filter(id => r.answers[id] == null).length, marked = r.ids.filter(id => r.flags[id]).length;
        S.confirm = { msg: `採点しますか？${blank ? `<br><b>未回答 ${blank}問</b>` : ""}${marked ? `<br>見直しマーク ${marked}問` : ""}`, ok: "採点する", fn: () => finishRun(false) };
      } else finishRun(false);
    }
    function finishRun(timeUp) {
      const r = S.run; if (!r || r.done) return;
      tickTime();
      const ids = isExam.value ? r.ids : r.ids.filter(id => r.answers[id] != null);
      // 模試は出題のまとまりごと、演習は分野ごとに集計
      const groups = isExam.value ? Object.keys(EXAMS[r.kind].n) : Object.keys(FIELDS);
      const per = Object.fromEntries(groups.map(g => [g, [0, 0]])), rows = [], gq = {};
      for (const id of ids) {
        const q = QID[id], ok = r.answers[id] === q.answer, f = groups.find(g => inGroup(q, g)) || groups[0];
        per[f][1]++; if (ok) per[f][0]++; (gq[f] = gq[f] || []).push(q);
        rows.push([id, ok ? 1 : 0, Math.round(r.qt[id] || 0)]);
        if (isExam.value) record(id, ok);
      }
      const c = rows.filter(x => x[1]).length, n = rows.length;
      const okOf = q => r.answers[q.id] === q.answer;
      const fieldScore = Object.fromEntries(Object.keys(per).map(f => [f, K.weighted(gq[f] || [], okOf)]));
      const total = n ? K.weighted(ids.map(id => QID[id]), okOf) : 0;
      const pass = isExam.value ? total >= PASS_TOTAL : null;
      const secs = Math.round((Date.now() - r.start) / 1000);
      const why = {}; for (const id in r.why) why[r.why[id]] = (why[r.why[id]] || 0) + 1;
      if (r.mode === "today") { const t = todayInfo.value; L.today = { d: t.d, runs: t.runs + 1, n: t.n + n, c: t.c + c }; }
      r.result = { c, n, total, fieldScore, per, pass, secs, timeUp, groups };
      r.done = true; S.reviewFilter = isExam.value ? "wrong" : "all";
      if (isExam.value) { L.exam = null; }
      const sess = { key: r.key, date: new Date().toISOString().slice(0, 16).replace("T", " "), mode: r.mode, title: r.title, c, n, total, pass, f: per, secs };
      L.sessions = [sess, ...L.sessions].slice(0, 60);
      persist(); S.tick++;
      if (n) sendLog({ type: "log", key: r.key, mode: r.mode, title: r.title, c, n, total, pass, per, secs, rows, why });
      setTimeout(flushMemo, 1500);
      S.view = "result"; top();
    }
    function quitRun() {
      const r = S.run;
      if (r && !r.done && Object.keys(r.answers).length && !isExam.value) { finishRun(false); return; }
      if (r && isExam.value && !r.done) { saveExam(); toast("模試はとちゅうで保存しました。ホームの「続ける」から再開できます"); }
      S.run = null; S.view = "home"; top();
    }
    const reviewIds = computed(() => {
      const r = S.run; if (!r) return [];
      const ids = r.ids.filter(id => r.answers[id] != null || isExam.value);
      if (S.reviewFilter === "wrong") return ids.filter(id => r.answers[id] !== QID[id].answer);
      if (S.reviewFilter === "mark") return ids.filter(id => r.flags[id]);
      return ids;
    });
    function retryWrong() {
      const r = S.run; const ids = r.ids.filter(id => r.answers[id] != null && r.answers[id] !== QID[id].answer || (isExam.value && r.answers[id] == null));
      startDrill(shuffle(ids), "まちがえた問題をもう一度", "drill");
    }
    function openReview(id) {         // 結果画面から1問を開いて解説を見る
      const r = S.run; r.i = r.ids.indexOf(id); S.view = "review"; top();
    }

    // ---- AIに質問 ----
    function askAI(q, extra, follow) {
      const r = S.run, mine = r ? r.answers[q.id] : null;
      const nonce = uid(); S.aiWait = q.id;
      const chat = S.chat[q.id] || [];
      if (follow) { S.chat[q.id] = [...chat, { who: "me", text: extra }]; S.chatIn[q.id] = ""; }
      KZ.setValue({ type: "ask", nonce, id: q.id, q: strip(q.q), choices: q.choices.map(strip), answer: q.answer, mine, exp: strip(q.exp), extra: extra || "", follow: follow ? chat : null });
      S.aiQ = { id: q.id, nonce };
    }
    function askMore(q) { const t = String(S.chatIn[q.id] || "").trim(); if (t) askAI(q, t, true); }
    const strip = h => String(h || "").replace(/<br\s*\/?>/g, "\n").replace(/<\/(tr|p|li|pre|div)>/g, "\n").replace(/<\/t[dh]>/g, " | ").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const aiFor = id => (S.chat[id] || []).length ? S.chat[id] : null;
    // ---- AIに 似た問題を 作ってもらう（記録には 入れない、確かめ用） ----
    function askSimilar(q) {
      const r = S.run, mine = r ? r.answers[q.id] : null;
      const nonce = uid(); S.simWait = q.id;
      KZ.setValue({ type: "ask", mode: "similar", nonce, id: q.id, q: strip(q.q), choices: q.choices.map(strip), answer: q.answer, mine, exp: strip(q.exp) });
      S.simQ = { id: q.id, nonce };
    }
    const simFor = id => (S.sims || {})[id] || null;
    function simPick(id, k) { const x = simFor(id); if (x && x.pick == null) x.pick = k; }
    const aiHtml = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");

    // ---- 用語カード ----
    function startCards(scope) {
      S.cardScope = scope;
      if (scope === "due") {
        const due = shuffle(dueCards.value), fresh = shuffle(TERMS.filter(t => !L.cardSrs[t.term] && !L.known[t.term]));
        const list = [...due.slice(0, 20), ...fresh.slice(0, Math.max(5, 15 - due.length))];
        if (!list.length) { toast("今日の 用語は ありません"); return; }
        S.cards = { list, i: 0, flip: false, know: 0, again: 0 }; S.view = "cards"; top(); return;
      }
      let list = scope === "all" ? TERMS : scope === "unknown" ? TERMS.filter(t => !L.known[t.term]) : TERMS.filter(t => (t.cat || "")[0] === scope || t.cat === scope);
      if (!list.length) { toast("カードがありません"); return; }
      S.cards = { list: shuffle(list), i: 0, flip: false, know: 0, again: 0 };
      S.view = "cards"; top();
    }
    function cardMark(know) {
      const c = S.cards, t = c.list[c.i];
      if (know) { L.known[t.term] = 1; c.know++; } else { delete L.known[t.term]; c.again++; }
      const old = L.cardSrs[t.term] || { k: 0 };
      L.cardSrs[t.term] = { k: know ? old.k + 1 : 0, t: Date.now() };     // 覚えた → 3日・7日・14日… 後に もう一度
      persist();
      if (c.i < c.list.length - 1) { c.i++; c.flip = false; } else { toast(`おわり！ 覚えた ${c.know}・もう一度 ${c.again}`); S.view = "cardsHome"; setTimeout(flushMemo, 300); }
    }
    const knownCount = computed(() => { void S.tick; return Object.keys(L.known).length; });

    // ---- 学習メモを 端末を こえて 引きつぐ（スプレッドシートの「学習メモ」タブ）----
    // 用語カードの復習・まちがえた理由・★見直し・試験日・トレース練習。問題ごとの成績は もともと スプレッドシート。
    const memoOf = () => ({ v: 1, cardSrs: L.cardSrs, why: L.why, whyN: L.whyN, trace: L.trace || {}, flags: L.flags, examDate: L.examDate, syncT: L.syncT || {} });
    function mergeMemo(m) {
      if (!m || typeof m !== "object") return;
      for (const [t, x] of Object.entries(m.cardSrs || {})) {         // 用語：新しく 付けたほうを 使う
        const a = L.cardSrs[t];
        if (x && (!a || (x.t || 0) > (a.t || 0))) { L.cardSrs[t] = x; if (x.k > 0) L.known[t] = 1; else delete L.known[t]; }
      }
      for (const [id, k] of Object.entries(m.why || {})) if (!L.why[id]) L.why[id] = k;
      for (const [k, n] of Object.entries(m.whyN || {})) L.whyN[k] = Math.max(L.whyN[k] || 0, n || 0);
      L.trace = L.trace || {};
      for (const [id, x] of Object.entries(m.trace || {})) {
        const a = L.trace[id];
        if (x && (!a || (x.t || 0) > (a.t || 0))) L.trace[id] = { ...x, ok: !!(x.ok || (a && a.ok)) };
      }
      const st = m.syncT || {}, mine = L.syncT || {};
      if ((st.flags || 0) > (mine.flags || 0)) { L.flags = { ...(m.flags || {}) }; mine.flags = st.flags; }
      if ((st.examDate || 0) > (mine.examDate || 0)) { L.examDate = m.examDate || ""; S.examDate = L.examDate; mine.examDate = st.examDate; }
      L.syncT = { ...mine };
      persist(); S.tick++;
    }
    let memoTimer = null, memoSent = "";
    function flushMemo() {
      clearTimeout(memoTimer); memoTimer = null;
      if (!S.user || !S.memoReady) return;
      const text = JSON.stringify(memoOf());
      if (text === memoSent) return;
      memoSent = text; send({ type: "memo", data: JSON.parse(text) });
    }
    const queueMemo = () => { if (!memoTimer) memoTimer = setTimeout(flushMemo, 15000); };     // 変わったら 15秒 まとめて 送る
    watch(() => [L.cardSrs, L.why, L.trace, L.flags, L.syncT], queueMemo, { deep: true });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushMemo(); });

    // ---- サーバーから ----
    KZ.ready(args => {
      S.user = args.user || "";
      if (S.user && nk(local.owner) !== nk(S.user)) switchOwner(S.user);
      if (KZ.settle(args.acked, S.user)) toast("前に 保存できなかった 結果を 保存しています…");
      if (args.stats) S.server = args.stats;
      if (args.sessions) S.serverSessions = args.sessions;
      if (args.ai && args.ai.nonce && S.simQ && args.ai.nonce === S.simQ.nonce) {
        S.sims = { ...(S.sims || {}), [args.ai.id]: args.ai.sim ? { ...args.ai.sim, pick: null } : { err: args.ai.simErr || "うまく作れませんでした" } };
        S.simWait = ""; S.simQ = null;
      } else if (args.ai && args.ai.nonce && args.ai.nonce !== S.lastAi && (!S.aiQ || args.ai.nonce === S.aiQ.nonce)) {
        S.lastAi = args.ai.nonce; S.ai = args.ai;
        if (args.ai.id === "__coach__") { S.coach = args.ai.text; S.coachWait = false; }
        else if (args.ai.id && args.ai.text) { S.chat[args.ai.id] = [...(S.chat[args.ai.id] || []), { who: "ai", text: args.ai.text }]; S.aiWait = ""; }
      }
      if (args.days) S.serverDays = args.days;
      if (args.memo && args.memo.at && args.memo.at !== S.memoAt) {         // ひらいたときに 1回：別の 端末の 記録を まぜる
        S.memoAt = args.memo.at; mergeMemo(args.memo.data);
        memoSent = JSON.stringify(memoOf()) === JSON.stringify({ ...args.memo.data }) ? JSON.stringify(memoOf()) : "";
        S.memoReady = true; if (!memoSent) queueMemo();
      }
      S.tick++;
    });

    function goView(v) { S.view = v; S.lessonCat = ""; top(); }
    const fieldOf = cat => FIELDS[cat[0]];
    const lessonOf = cat => LESSON[cat];
    // ---- 読み上げ（exam_reader.js）----
    const RD = window.ExamReader; RD.addTerms(TERMS);
    const pick = RD.pick;
    // 画面を 読むときは、いま 読んでいる 文に 色が つく（画面が かわったら 止める）
    watch(() => [S.view, S.lessonCat, S.run && S.run.i, S.run && S.run.ids && S.run.ids[0]], () => RD.stopDom());
    const app = () => document.querySelector("#app");
    const termText = t => `${t.yomi || t.term}。${t.def}`;
    // 演習画面の 🔊：問題 → 選択肢（画面の 文に 色）
    const readQ = () => { const q = cur.value; if (q) RD.read(`${CAT[q.cat].name}・${q.topic || q.id}`, RD.dom([...app().querySelectorAll(".qcard [data-rd], .choices [data-rd]")]), { dom: true }); };
    const readA = () => {
      const q = cur.value; if (!q) return;
      const a = app(), ch = a.querySelectorAll(".choices [data-rd]")[q.answer], exp = a.querySelector(".fb .exp");
      RD.read(`${CAT[q.cat].name}・${q.topic || q.id}（解説）`, [
        { t: "正解は、", hl: a.querySelector(".fb .fb-h"), gap: 700, unit: 0 },
        { t: `${KANA[q.answer]}、${q.choices[q.answer]}、です。`, hl: ch, gap: 900 },
        { t: pick(["では、解説です。", "解説です。", "ポイントを 見て みましょう。"]), hl: exp, gap: 600 },
        ...RD.dom([exp]).map(x => ({ ...x, unit: 0 })),
      ], { dom: true });
    };
    // 学ぶ → レッスン：画面の 文を 上から（文ごとに 色）
    const readLesson = cat => nextTick(() => RD.read(CAT[cat].name, [...RD.dom(app()), { t: "この レッスンは、ここまでです。おつかれさまでした。", gap: 0 }], { dom: true }));
    // 聞き流し 用（画面を 見なくても わかるように、つなぎの ことばを 入れる）
    function lessonItems(cat, u0 = 0, first = true) {
      const l = LESSON[cat]; if (!l) return [];
      const nm = CAT[cat].name;
      const it = [{ t: `${first ? "" : pick(["次の 単元は、", "続いて、"])}${nm}。${l.summary || ""}`, gap: 1000, label: nm, unit: u0, show: { h: nm, text: l.summary || "" } }];
      (l.sections || []).forEach((s, i) => it.push({ t: `${i ? (i % 2 ? "次は、" : "続いて、") : "まずは、"}${s.h}、です。`, gap: 600, label: nm + "・" + s.h, unit: u0 + i + 1, show: { h: s.h, text: s.body } }, { t: s.body, gap: 1200 }));
      let u = u0 + (l.sections || []).length + 1;
      if ((l.tips || []).length) it.push({ t: "ここで、試験の ツボです。" + l.tips.join("。"), gap: 1200, label: nm + "・試験のツボ", unit: u++, show: { h: "試験のツボ", text: l.tips.join("<br>") } });
      const ts = TERMS.filter(t => t.cat === cat);
      if (ts.length) { it.push({ t: "大事な 用語を 確認しましょう。", gap: 500, label: nm + "・重要用語", unit: u++ }); ts.forEach(t => it.push({ t: termText(t), gap: 1000, show: { h: t.term + (t.yomi ? "（" + t.yomi + "）" : ""), text: t.def } })); }
      return it;
    }
    // 聞き流し（問題 → 考える時間 → 正解と解説 → 次 … ／ レッスン ／ 用語）
    S.ls = { what: "q", scope: "f", f: Object.keys(FIELDS)[0], cat: CATS[0].id, n: 10, order: "random" };
    const lsCats = () => S.ls.scope === "all" ? CATS : S.ls.scope === "f" ? CATS.filter(c => c.f === S.ls.f) : CATS.filter(c => c.id === S.ls.cat);
    function startListen() {
      const cats = lsCats(), set = new Set(cats.map(c => c.id)), o = S.ls;
      if (o.what === "lesson") {
        const it = []; let u = 0;
        cats.forEach((c, k) => { const li = lessonItems(c.id, u, k === 0); if (li.length) { it.push(...li); u = Math.max(...li.filter(x => x.unit != null).map(x => x.unit)) + 1; } });
        it.push({ t: "これで おしまいです。おつかれさまでした。", gap: 0 });
        return RD.read("聞き流し：レッスン", it);
      }
      if (o.what === "term") {
        let ts = TERMS.filter(t => set.has(t.cat)); ts = o.order === "random" ? shuffle(ts) : ts; if (o.n) ts = ts.slice(0, o.n);
        return RD.read("聞き流し：用語", [...ts.map((t, i) => ({ t: termText(t), gap: 1400, label: `${i + 1}語目・${t.term}`, unit: i, show: { h: t.term + (t.yomi ? "（" + t.yomi + "）" : ""), text: t.def } })),
          { t: "これで おしまいです。おつかれさまでした。", gap: 0 }]);
      }
      let qs = Q.filter(q => set.has(q.cat)); qs = o.order === "random" ? shuffle(qs) : qs; if (o.n) qs = qs.slice(0, o.n);
      const it = [];
      qs.forEach((q, i) => {
        const n = i + 1, lb = `第${n}問・${q.topic || CAT[q.cat].name}`, sh = part => ({ qid: q.id, part });
        const intro = n === 1 ? "では、第1問です。" : n === qs.length && qs.length > 2 ? `最後の 問題です。第${n}問。` : pick([`じゃあ、次の 問題。第${n}問です。`, `続いて、第${n}問。`, `第${n}問です。`]);
        it.push({ t: intro, gap: 500, label: lb, unit: i, show: sh("q") }, { t: q.q, gap: 900 });
        q.choices.forEach((c, k) => it.push({ t: `${KANA[k]}、${c}`, gap: 650, show: sh(k) }));
        if (RD.R.think > 0) it.push({ t: pick(["さあ、どれでしょう。", "どれだと 思いますか。", "考えて みましょう。"]), gap: 200, show: sh("think") }, { wait: RD.R.think * 1000, waitText: "考える時間…" });
        it.push({ t: "正解は、", gap: 700, show: sh("ans") }, { t: `${KANA[q.answer]}、${q.choices[q.answer]}、です。`, gap: 900 },
                { t: pick(["では、解説です。", "解説です。", "ポイントを 見て みましょう。"]), gap: 500, show: sh("exp") }, { t: q.exp, gap: 1600 });
      });
      it.push({ t: "これで おしまいです。おつかれさまでした。", gap: 0, show: null });
      RD.read("聞き流し：問題", it);
    }
    const npQ = computed(() => RD.R.show && RD.R.show.qid ? QID[RD.R.show.qid] : null);
    const npAfter = computed(() => RD.R.show && ["ans", "exp"].includes(RD.R.show.part));
    const lsCount = computed(() => { const set = new Set(lsCats().map(c => c.id)); return S.ls.what === "lesson" ? set.size : S.ls.what === "term" ? TERMS.filter(t => set.has(t.cat)).length : Q.filter(q => set.has(q.cat)).length; });
    const termsOf = cat => TERMS.filter(t => t.cat === cat);
    const qCount = cat => Q.filter(q => q.cat === cat).length;
    function openLesson(cat) { S.lessonCat = cat; S.view = "lesson"; top(); }
    const lessonIdx = computed(() => CATS.findIndex(c => c.id === S.lessonCat));

    return { RD, readQ, readA, readLesson, startListen, lsCount, npQ, npAfter, S, L, FIELDS, CATS, CAT, KANA, Q, QID, EXAMS, PASS_TOTAL, GROUP, TERMS, pct, fmtTime, stat, catStat, fieldStat, allStat, weakIds, flagIds, sessions, examSessions, weakCats, daysLeft,
      K, NF, nfOf, nfStat, TARGET, GOALS, dueIds, todayInfo, todayCount, todayPlan, startToday, streakDays, paceText, goalEst, goalNote, dueCards, qNow, examPace, timeInfo,
      TR, trGiven, trIsArr, trNext, trAfter, trDone, openTrace, trCur, trTarget, trSecs, trCell, trFinOk, trScore, trCheck,
      setWhy, runWhy, allWhy, askCoach, askMore, openReport, sendReport,
      startDrill, startFromSetup, drillCat, startExam, resumeExam, isExam, remain, cur, choose, go, next, toggleFlag, toggleMark, finishAsk, finishRun, quitRun, reviewIds, retryWrong, openReview,
      askAI, aiFor, askSimilar, simFor, simPick, aiHtml, startCards, cardMark, knownCount, goView, fieldOf, lessonOf, termsOf, qCount, openLesson, lessonIdx };
  },
  template: `
<div class="wrap">
  <div v-if="S.toast" class="toast"><ic v-if="iL(S.toast)[0]" :n="iL(S.toast)[0]"></ic>{{ iX(iL(S.toast)[1]) }}</div>

  <!-- ===== ホーム ===== -->
  <template v-if="S.view === 'home'">
    <div class="hero">
      <div class="hero-t"><span class="logo">FE</span><div><b>基本情報技術者</b><small>科目A・科目B＋2027年度の 新範囲（案）・オリジナル問題 {{ Q.length }}問</small></div></div>
      <div class="dday" @click="goView('date')"><small>試験まで</small><b :class="{ tbd: daysLeft === null }">{{ daysLeft === null ? '未定' : daysLeft >= 0 ? daysLeft : '—' }}</b><small v-if="daysLeft !== null">日</small></div>
    </div>
    <div v-if="L.exam" class="card resume" @click="resumeExam">
      <div><b>とちゅうの{{ L.exam.title }}</b><small>{{ Object.keys(L.exam.answers || {}).length }} / {{ L.exam.ids.length }}問 回答ずみ・のこり {{ fmtTime(L.exam.limit - (Date.now() - L.exam.start) / 1000) }}</small></div><span class="go">続ける ›</span>
    </div>
    <div class="card today">
      <div class="today-h"><b>今日のメニュー</b><span v-if="streakDays" class="streak"><ic n="spark"></ic>{{ streakDays }}日 連続</span></div>
      <button class="row tdo" @click="startToday"><span class="ico"><ic n="target"></ic></span>
        <span class="grow"><b>{{ todayInfo.runs ? 'もう10問' : '今日の10問' }}</b><small>復習 {{ todayPlan.rev }}問 ＋ 新しい問題 {{ todayPlan.fresh }}問{{ todayInfo.runs ? '（今日のぶんは 終わり！）' : '' }}</small></span>
        <span v-if="todayInfo.runs" class="done-mark">✓</span><span class="go">›</span></button>
      <button class="row tdo" @click="startCards('due')"><span class="ico"><ic n="layers"></ic></span>
        <span class="grow"><b>今日の用語</b><small>復習 {{ dueCards.length }}語 ＋ 新しい用語</small></span><span class="go">›</span></button>
      <button v-if="RD.OK" class="row tdo" @click="goView('listen')"><span class="ico">🎧</span>
        <span class="grow"><b>聞き流し</b><small>問題・解説・用語を 読み上げ（仕事中や 移動中に）</small></span><span class="go">›</span></button>
      <button class="row tdo" @click="goView('trace')"><span class="ico"><ic n="puzzle"></ic></span>
        <span class="grow"><b>科目B：トレース練習</b><small>擬似言語を 1行ずつ 追う 練習（1日 1〜2問）</small></span><span class="go">›</span></button>
      <div class="small muted tline">今日 解いた問題 {{ todayCount }}問{{ dueIds.length > todayPlan.rev ? '・復習を待っている問題 ' + dueIds.length + '問' : '' }}</div>
      <div class="small tline" v-if="paceText">{{ paceText }}</div>
      <div class="small muted tline" v-else>試験日が 決まったら <a href="#" @click.prevent="goView('date')">入れる</a> と、1日の 目安を 出します（未定のままでも 使えます）。</div>
    </div>
    <div class="card goal">
      <div class="h3">合格までの 目安<small class="muted">（解いた問題の 出来から 予想）</small></div>
      <div v-for="g in goalEst" :key="g.k" class="fscore">
        <span :style="{ color: g.color }">{{ g.name }}</span>
        <div class="bar"><i :style="{ width: (g.score || 0) / 10 + '%', background: g.color }"></i><em :style="{ left: g.pass / 10 + '%' }"></em></div>
        <b :class="{ ng: g.score != null && g.score < g.pass }">{{ g.score ?? '—' }}</b>
        <small>{{ g.score == null ? 'まだ' : g.score >= g.pass ? '合格圏' : 'あと約' + g.need + '問' }}</small>
      </div>
      <small class="muted">{{ goalNote }}線＝合格ライン。</small>
    </div>
    <div class="card prog">
      <div class="prog-top"><div><small>正答率</small><b>{{ allStat.n ? pct(allStat.c, allStat.n) + '%' : '—' }}</b></div><div><small>解いた問題</small><b>{{ allStat.seen }}<i>/{{ allStat.total }}</i></b></div><div><small>苦手</small><b>{{ weakIds.length }}<i>問</i></b></div></div>
      <div v-for="(f, k) in FIELDS" :key="k" class="fbar">
        <span class="fname" :style="{ color: f.color }">{{ f.short }}</span>
        <div class="bar"><i :style="{ width: (fieldStat[k].total ? fieldStat[k].seen / fieldStat[k].total * 100 : 0) + '%', background: f.color }"></i></div>
        <span class="fval">{{ fieldStat[k].n ? pct(fieldStat[k].c, fieldStat[k].n) + '%' : '—' }}</span>
      </div>
      <small class="muted">バー＝解いた割合　右＝正答率</small>
    </div>
    <div class="menu">
      <button class="mi big ex" @click="startExam('A')"><span class="ico"><ic n="target"></ic></span><b>科目A 模試</b><small>60問・90分・合否判定（600点）</small></button>
      <button class="mi big exb" @click="startExam('B')"><span class="ico"><ic n="puzzle"></ic></span><b>科目B 模試</b><small>20問・100分（アルゴリズム16問・セキュリティ4問）</small></button>
      <button class="mi" @click="startExam('miniA')"><span class="ico"><ic n="timer"></ic></span><b>科目A ミニ</b><small>20問・30分</small></button>
      <button class="mi" @click="startExam('miniB')"><span class="ico"><ic n="timer"></ic></span><b>科目B ミニ</b><small>5問・25分</small></button>
      <button class="mi" @click="goView('learn')"><span class="ico"><ic n="book"></ic></span><b>学ぶ</b><small>分野ごとの解説</small></button>
      <button class="mi" @click="goView('setup')"><span class="ico"><ic n="pen"></ic></span><b>問題演習</b><small>1問ずつ解説つき</small></button>
      <button class="mi" @click="S.setup.scope = 'weak'; S.setup.n = 20; startFromSetup()" :disabled="!weakIds.length"><span class="ico"><ic n="again"></ic></span><b>苦手を解く</b><small>{{ weakIds.length }}問</small></button>
      <button class="mi" @click="goView('cardsHome')"><span class="ico"><ic n="layers"></ic></span><b>用語カード</b><small>{{ knownCount }} / {{ TERMS.length }}語 覚えた</small></button>
      <button class="mi" @click="S.setup.scope = 'flag'; S.setup.n = 'all'; startFromSetup()" :disabled="!flagIds.length"><span class="ico"><ic n="star"></ic></span><b>見直し</b><small>★をつけた {{ flagIds.length }}問</small></button>
      <button class="mi" @click="goView('stats')"><span class="ico"><ic n="chart"></ic></span><b>成績</b><small>模試の記録・苦手分野</small></button>
    </div>
    <div class="card" v-if="weakCats.length">
      <div class="h3">苦手な分野</div>
      <button v-for="c in weakCats" :key="c.id" class="row" @click="drillCat(c.id)"><span class="tag" :style="{ background: FIELDS[c.f].color }">{{ c.id }}</span><span class="grow">{{ c.name }}</span><b>{{ pct(c.s.c, c.s.n) }}%</b><span class="go">解く ›</span></button>
    </div>
    <div class="card small">
      <div class="h3">試験日</div>
      <input type="date" v-model="S.examDate" class="date"> <button v-if="S.examDate" class="btn ghost small" @click="S.examDate = ''">未定に もどす</button>
      <div class="muted">未定のままでも 使えます。入れると「試験まで◯日」と、1日に 解く問題数の 目安が 出ます。</div>
    </div>
    <div class="card small muted">
      <b>科目A</b>：四肢択一 60問／90分（テクノロジ系 約41問・マネジメント系 約7問・ストラテジ系 約12問）。<br>
      <b>科目B</b>：多肢選択 20問／100分（アルゴリズムとプログラミング 16問〔擬似言語〕・情報セキュリティ 4問）。<br>
      <b>合格基準</b>：科目A・科目Bともに 600点以上（1000点満点）。<br>
      本番はIRT（問題の難しさで重みが変わる）で採点されます。このアプリの点数は、難しい問題（●の多い問題）ほど 配点を 重くした 目安です（本番の IRT に 近づけたもの）。
    </div>
  </template>

  <template v-else-if="S.view === 'date'">
    <div class="bar-top"><button class="back" @click="goView('home')">‹ ホーム</button><b>試験日</b><span></span></div>
    <div class="card"><input type="date" v-model="S.examDate" class="date"> <button v-if="S.examDate" class="btn ghost small" @click="S.examDate = ''">未定に もどす</button>
      <p class="muted small">予約したら 入れてください。「試験まで◯日」と、1日に 解く問題数の 目安が 出ます。</p>
      <p class="small" v-if="paceText">{{ paceText }}</p></div>
    <button class="btn pri wide" @click="goView('home')">ホームへ</button>
  </template>

  <!-- ===== 科目B トレース練習 ===== -->
  <template v-else-if="S.view === 'trace'">
    <div class="bar-top"><button class="back" @click="goView('home')">‹ ホーム</button><b>トレース練習</b><span></span></div>
    <div class="card small">
      科目Bの アルゴリズム問題は、<b>変数の 値を 1行ずつ 追えるか</b>（トレース）で 決まります。★の 行を 実行した 直後の 値を 表に 書いて、答え合わせを しましょう。
      答えは 擬似言語を 実際に 動かして 出したものです。<div class="muted" style="margin-top:4px">できた {{ trDone }} / {{ TR.length }}問</div>
      <button v-if="trNext" class="btn pri wide" style="margin-top:10px" @click="openTrace(trNext.id)">おすすめの 1問：{{ trNext.title }}</button>
    </div>
    <div class="card"><div class="h3">トレース（表を うめる）</div>
      <button v-for="t in TR.filter(t => t.kind === 'trace')" :key="t.id" class="row trrow" @click="openTrace(t.id)">
        <span class="mk" :class="L.trace[t.id] ? (L.trace[t.id].ok ? 'o' : 'x') : ''">{{ L.trace[t.id] ? (L.trace[t.id].ok ? '○' : '△') : '・' }}</span>
        <span class="grow">{{ t.title }}</span><span class="lv">{{ '●'.repeat(t.level) }}{{ '○'.repeat(3 - t.level) }}</span><span class="go">›</span></button>
    </div>
    <div class="card"><div class="h3">読み方ドリル（結果だけ 答える）</div>
      <button v-for="t in TR.filter(t => t.kind === 'read')" :key="t.id" class="row trrow" @click="openTrace(t.id)">
        <span class="mk" :class="L.trace[t.id] ? (L.trace[t.id].ok ? 'o' : 'x') : ''">{{ L.trace[t.id] ? (L.trace[t.id].ok ? '○' : '△') : '・' }}</span>
        <span class="grow">{{ t.title }}</span><span class="lv">{{ '●'.repeat(t.level) }}{{ '○'.repeat(3 - t.level) }}</span><span class="go">›</span></button>
    </div>
  </template>

  <template v-else-if="S.view === 'traceRun' && S.tr && trCur">
    <div class="bar-top"><button class="back" @click="goView('trace')">‹ 一覧</button><b>{{ trCur.title }}</b>
      <span class="qtime" :class="{ over: trSecs > trTarget(trCur) }"><ic n="timer"></ic>{{ fmtTime(trSecs) }}<i>／{{ fmtTime(trTarget(trCur)) }}</i></span></div>
    <div class="card"><div class="small">{{ trCur.desc }}</div>
      <div class="code"><div v-for="(ln, k) in trCur.code.split('\\n')" :key="k" class="cl" :class="{ tstar: (trCur.at || []).includes(k + 1), thot: trCur.kind === 'trace' && trCur.rows[S.tr.focus] && trCur.rows[S.tr.focus].line === k + 1 }"><i>{{ k + 1 }}</i><span>{{ ln }}</span></div></div>
      <div class="small">実行：<code>{{ trCur.call }}</code></div>
    </div>
    <div class="card" v-if="trCur.kind === 'trace'">
      <div class="h3">★の 行を 実行した 直後の 値<small class="muted">（1行目は 例。配列は 3, 1, 2 のように）</small></div>
      <div class="ttw"><table class="tt">
        <tr><th>回</th><th v-for="w in trCur.watch" :key="w">{{ w }}</th></tr>
        <tr v-for="(row, r) in trCur.rows" :key="r" :class="{ focus: S.tr.focus === r }">
          <td class="muted">{{ r + 1 }}</td>
          <td v-for="(v, c) in row.vals" :key="c" :class="trCell(r, c)">
            <span v-if="trGiven(trCur, r, c)" class="given">{{ v }}</span>
            <template v-else><input :class="{ wide: trIsArr(trCur, c) }" v-model="S.tr.ans[r + '-' + c]" :disabled="S.tr.checked" @focus="S.tr.focus = r" inputmode="text">
              <small v-if="trCell(r, c) === 'ng'" class="right">{{ v }}</small></template>
          </td>
        </tr>
      </table></div>
    </div>
    <div class="card">
      <div class="h3">{{ trCur.kind === 'trace' ? '最後の 戻り値（結果）' : 'このプログラムの 結果は？' }}</div>
      <input class="fin" v-model="S.tr.fin" :disabled="S.tr.checked" placeholder="答え（true／false、配列は 1, 2, 3）" @keydown.enter="trCheck">
      <span v-if="S.tr.checked" class="fin-m" :class="trFinOk ? 'ok' : 'ng'">{{ trFinOk ? '○' : '× 正解は ' + trCur.result }}</span>
    </div>
    <button v-if="!S.tr.checked" class="btn pri wide" @click="trCheck">答え合わせ</button>
    <div v-else class="card fb trres" :class="trScore.c === trScore.n ? 'good' : 'bad'">
      <div class="fb-h">{{ trScore.c === trScore.n ? 'ぜんぶ 正解！' : trScore.c + ' / ' + trScore.n + ' 正解' }}<span>{{ fmtTime(trSecs) }}</span></div>
      <div class="rich exp">{{ trCur.explain }}</div>
      <div class="btns"><button class="btn" @click="openTrace(trCur.id)">もう一度</button><button class="btn pri" @click="trAfter ? openTrace(trAfter.id) : goView('trace')">{{ trAfter ? '次の問題 ›' : '一覧へ' }}</button></div>
    </div>
  </template>

  <!-- ===== 学ぶ ===== -->
  <template v-else-if="S.view === 'learn'">
    <div class="bar-top"><button class="back" @click="goView('home')">‹ ホーム</button><b>学ぶ</b><button v-if="RD.OK" class="rd-btn" @click="goView('listen')">🎧 聞き流し</button></div>
    <div class="seg"><button v-for="(f, k) in FIELDS" :key="k" :class="{ on: S.learnField === k }" :style="S.learnField === k ? { background: f.color } : {}" @click="S.learnField = k">{{ f.short }}</button></div>
    <div class="list">
      <button v-for="c in CATS.filter(c => c.f === S.learnField)" :key="c.id" class="lrow" @click="openLesson(c.id)">
        <span class="tag" :style="{ background: FIELDS[c.f].color }">{{ c.id }}</span>
        <span class="grow"><b>{{ c.name }}</b><small>{{ qCount(c.id) }}問・用語 {{ termsOf(c.id).length }}語{{ catStat[c.id].n ? '・正答率 ' + pct(catStat[c.id].c, catStat[c.id].n) + '%' : '' }}</small></span>
        <span class="ring" :style="{ '--p': (catStat[c.id].total ? catStat[c.id].seen / catStat[c.id].total * 100 : 0) + '%', '--c': FIELDS[c.f].color }"></span>
      </button>
    </div>
  </template>

  <template v-else-if="S.view === 'lesson'">
    <div class="bar-top"><button class="back" @click="S.view = 'learn'; S.lessonCat = ''">‹ 一覧</button><b>{{ CAT[S.lessonCat].name }}</b><span></span></div>
    <template v-if="lessonOf(S.lessonCat)">
      <div class="card lesson-head" data-rd-sec :style="{ borderTopColor: fieldOf(S.lessonCat).color }">
        <small :style="{ color: fieldOf(S.lessonCat).color }">{{ fieldOf(S.lessonCat).name }}・{{ S.lessonCat }}</small>
        <h2 data-rd data-rd-unit :data-rd-label="CAT[S.lessonCat].name" :data-rd-say="CAT[S.lessonCat].name + '。'">{{ CAT[S.lessonCat].name }}</h2><p data-rd>{{ lessonOf(S.lessonCat).summary }}</p><button v-if="RD.OK" class="rd-btn" @click="readLesson(S.lessonCat)">🎧 このレッスンを 聞く</button>
      </div>
      <div v-for="(s, i) in lessonOf(S.lessonCat).sections" :key="i" class="card sec" data-rd-sec><h3 data-rd data-rd-unit :data-rd-label="s.h" :data-rd-say="(i ? (i % 2 ? '次は、' : '続いて、') : 'まずは、') + s.h + '、です。'" data-rd-gap="500">{{ s.h }}</h3><div class="rich" data-rd v-html="s.body"></div></div>
      <div class="card tips" data-rd-sec v-if="(lessonOf(S.lessonCat).tips || []).length"><h3 data-rd data-rd-unit data-rd-label="試験のツボ" data-rd-say="ここで、試験の ツボです。" data-rd-gap="500">試験のツボ</h3><ul><li v-for="(t, i) in lessonOf(S.lessonCat).tips" :key="i" data-rd v-html="t"></li></ul></div>
      <div class="card" data-rd-sec v-if="termsOf(S.lessonCat).length"><h3 data-rd data-rd-unit data-rd-label="重要用語" data-rd-say="大事な 用語を 確認しましょう。" data-rd-gap="500">重要用語</h3>
        <div v-for="t in termsOf(S.lessonCat)" :key="t.term" class="term" data-rd :data-rd-say="(t.yomi || t.term) + '。' + t.def" data-rd-gap="1000"><b>{{ t.term }}</b><small v-if="t.yomi">{{ t.yomi }}</small><p>{{ t.def }}</p></div></div>
    </template>
    <div v-else class="card muted">この分野の解説はまだありません</div>
    <div class="btns sticky"><button class="btn" @click="lessonIdx > 0 && openLesson(CATS[lessonIdx - 1].id)" :disabled="lessonIdx <= 0">‹ 前</button><button class="btn pri" @click="drillCat(S.lessonCat)">この分野を10問解く</button><button class="btn" @click="lessonIdx < CATS.length - 1 && openLesson(CATS[lessonIdx + 1].id)" :disabled="lessonIdx >= CATS.length - 1">次 ›</button></div>
  </template>

  <!-- ===== 演習の設定 ===== -->
  <template v-else-if="S.view === 'setup'">
    <div class="bar-top"><button class="back" @click="goView('home')">‹ ホーム</button><b>問題演習</b><span></span></div>
    <div class="card">
      <div class="h3">範囲</div>
      <div class="chips">
        <button v-for="o in [['cat','分野をえらぶ'],['nf','2027年の分野'],['field','大分類'],['all','全分野'],['new','まだ解いていない'],['weak','苦手'],['flag','★見直し']]" :key="o[0]" class="chip" :class="{ on: S.setup.scope === o[0] }" @click="S.setup.scope = o[0]">{{ o[1] }}</button>
      </div>
      <div v-if="S.setup.scope === 'field'" class="chips" style="margin-top:10px"><button v-for="(f, k) in FIELDS" :key="k" class="chip" :class="{ on: S.setup.f === k }" @click="S.setup.f = k">{{ f.name }}</button></div>
      <div v-if="S.setup.scope === 'nf'" class="catgrid">
        <div class="cg-h">2027年度からの 大分類（IPA の シラバス案。出題数の 配分は まだ 未公表）</div>
        <button v-for="g in nfStat" :key="g.k" class="cg" :class="{ on: S.setup.nf === g.k }" @click="S.setup.nf = g.k">{{ g.name }}<small>{{ g.n ? pct(g.c, g.n) + '%' : g.total + '問' }}</small></button>
      </div>
      <div v-if="S.setup.scope === 'cat'" class="catgrid">
        <template v-for="(f, k) in FIELDS" :key="k"><div class="cg-h" :style="{ color: f.color }">{{ f.name }}</div>
          <button v-for="c in CATS.filter(c => c.f === k)" :key="c.id" class="cg" :class="{ on: S.setup.cat === c.id }" :style="S.setup.cat === c.id ? { background: f.color, borderColor: f.color } : {}" @click="S.setup.cat = c.id">{{ c.name }}<small>{{ catStat[c.id].n ? pct(catStat[c.id].c, catStat[c.id].n) + '%' : qCount(c.id) + '問' }}</small></button>
        </template>
      </div>
    </div>
    <div class="card">
      <div class="h3">問題数</div>
      <div class="chips"><button v-for="n in [5, 10, 20, 30, 'all']" :key="n" class="chip" :class="{ on: S.setup.n === n }" @click="S.setup.n = n">{{ n === 'all' ? 'ぜんぶ' : n + '問' }}</button></div>
      <div class="h3" style="margin-top:14px">出す順番</div>
      <div class="chips"><button v-for="o in [['smart','おすすめ（未回答・まちがい優先）'],['random','ランダム']]" :key="o[0]" class="chip" :class="{ on: S.setup.order === o[0] }" @click="S.setup.order = o[0]">{{ o[1] }}</button></div>
    </div>
    <button class="btn pri wide" @click="startFromSetup">はじめる</button>
  </template>

  <!-- ===== 問題（演習・模試） ===== -->
  <template v-else-if="(S.view === 'run' || S.view === 'review') && S.run && cur">
    <div class="bar-top run-top">
      <button class="back" @click="S.view === 'review' ? (S.view = 'result') : quitRun()">{{ S.view === 'review' ? '‹ 結果' : (isExam ? '中断' : '‹ やめる') }}</button>
      <b>{{ S.run.i + 1 }}<i>/{{ S.run.ids.length }}</i></b>
      <span v-if="isExam && S.view === 'run'" class="timer" :class="{ low: remain < 600 }"><ic n="timer"></ic>{{ fmtTime(remain) }}</span>
      <button v-else class="star" :class="{ on: L.flags[cur.id] }" @click="toggleFlag(cur.id)">{{ L.flags[cur.id] ? '★' : '☆' }}</button>
    </div>
    <div class="pbar"><i :style="{ width: ((S.run.i + 1) / S.run.ids.length * 100) + '%' }"></i></div>
    <div class="card qcard">
      <div class="qmeta"><span class="tag" :style="{ background: fieldOf(cur.cat).color }">{{ fieldOf(cur.cat).short }}</span><span>{{ CAT[cur.cat].name }}</span><span class="muted">{{ cur.topic }}</span>
        <span class="lv">{{ '●'.repeat(cur.level || 2) }}{{ '○'.repeat(3 - (cur.level || 2)) }}</span>
        <span v-if="S.view === 'run' && !isExam" class="qtime" :class="{ over: qNow > TARGET(cur) }" title="この問題に かかっている 時間／本番の 目安"><ic n="timer"></ic>{{ fmtTime(qNow) }}<i>／{{ fmtTime(TARGET(cur)) }}</i></span></div>
      <div class="qtext rich" data-rd v-html="cur.q"></div><div v-if="RD.OK" class="rd-line"><button class="rd-btn" @click="readQ">🔊 問題を 読む</button></div>
    </div>
    <div class="choices">
      <button v-for="(c, k) in cur.choices" :key="k" class="ch" data-rd :data-rd-say="KANA[k] + '、' + c" data-rd-gap="600"
        :class="{ sel: S.run.answers[cur.id] === k, ok: (S.run.checked[cur.id] || S.view === 'review') && k === cur.answer, ng: (S.run.checked[cur.id] || S.view === 'review') && S.run.answers[cur.id] === k && k !== cur.answer }"
        @click="S.view === 'run' && choose(k)"><span class="kana">{{ KANA[k] }}</span><span class="rich" v-html="c"></span></button>
    </div>

    <!-- 解説（演習は答えたあと・結果から開いたとき） -->
    <div v-if="S.run.checked[cur.id] || S.view === 'review'" class="card fb" :class="S.run.answers[cur.id] === cur.answer ? 'good' : 'bad'">
      <div class="fb-h">{{ S.run.answers[cur.id] == null ? '未回答' : S.run.answers[cur.id] === cur.answer ? '正解！' : '不正解' }}<span>正解は <b>{{ KANA[cur.answer] }}</b></span></div>
      <div v-if="RD.OK" class="rd-line"><button class="rd-btn" @click="readA">🔊 正解と 解説を 読む</button></div>
      <div class="rich exp" v-html="cur.exp"></div>
      <div class="why"><div v-for="(w, k) in cur.why || []" :key="k" class="w" :class="{ right: k === cur.answer }"><span class="kana">{{ KANA[k] }}</span><span class="rich" v-html="w"></span></div></div>
      <div class="tlist" v-if="(cur.terms || []).length"><span v-for="t in cur.terms" :key="t" class="tchip">{{ t }}</span></div>
      <div v-if="S.run.answers[cur.id] != null && S.run.answers[cur.id] !== cur.answer && S.run.why" class="reason">
        <div class="rh">まちがえた理由は？<small>（えらぶと、くせと 直し方が わかります）</small></div>
        <div class="chips"><button v-for="x in K.REASONS" :key="x[0]" class="chip" :class="{ on: S.run.why[cur.id] === x[0] }" @click="setWhy(cur.id, x[0])">{{ x[1] }}</button></div>
        <div v-if="S.run.why[cur.id]" class="tipbox">{{ K.REASON[S.run.why[cur.id]].tip }}</div>
      </div>
      <div class="ai">
        <button v-if="!aiFor(cur.id)" class="btn ghost" :disabled="S.aiWait === cur.id" @click="askAI(cur)"><ic v-if="iL(S.aiWait === cur.id ? 'AIが考えています…' : '🤖 AIにもっとくわしく聞く')[0]" :n="iL(S.aiWait === cur.id ? 'AIが考えています…' : '🤖 AIにもっとくわしく聞く')[0]"></ic>{{ iX(iL(S.aiWait === cur.id ? 'AIが考えています…' : '🤖 AIにもっとくわしく聞く')[1]) }}</button>
        <div v-else class="aians"><div class="ai-h"><ic n="spark"></ic>AIの解説</div>
          <div v-for="(m, j) in aiFor(cur.id)" :key="j" :class="m.who === 'me' ? 'me-q' : 'ai-a'" v-html="aiHtml(m.text)"></div>
          <div v-if="S.aiWait === cur.id" class="muted small">AIが 考えています…</div>
          <div class="askmore"><input v-model="S.chatIn[cur.id]" placeholder="続けて 質問（例：なぜ ウ は ちがうの？）" @keydown.enter.prevent="askMore(cur)" :disabled="S.aiWait === cur.id">
            <button class="btn pri small" :disabled="S.aiWait === cur.id || !String(S.chatIn[cur.id] || '').trim()" @click="askMore(cur)">聞く</button></div>
          <button class="btn ghost small" :disabled="S.aiWait === cur.id" @click="askAI(cur, '別の例えや覚え方でもう一度')">別の説明を聞く</button></div>
      </div>
      <div class="ai sim">
        <button v-if="!simFor(cur.id) || simFor(cur.id).err" class="btn ghost" :disabled="S.simWait === cur.id" @click="askSimilar(cur)"><ic :n="S.simWait === cur.id ? 'hourglass' : 'puzzle'"></ic>{{ S.simWait === cur.id ? 'AIが 似た問題を 作っています…' : 'AIに 似た問題を 作ってもらう（理解の 確かめ）' }}</button>
        <div v-if="simFor(cur.id) && simFor(cur.id).err" class="small" style="color:#b91c1c;margin-top:4px">{{ simFor(cur.id).err }}</div>
        <div v-else-if="simFor(cur.id)" class="aians simq">
          <div class="ai-h"><ic n="puzzle"></ic>似た問題（AIが 作成・記録には 入りません）</div>
          <div v-html="aiHtml(simFor(cur.id).q)"></div>
          <button v-for="(c, k) in simFor(cur.id).choices" :key="k" class="simc" :class="{ ok: simFor(cur.id).pick != null && k === simFor(cur.id).answer, ng: simFor(cur.id).pick === k && k !== simFor(cur.id).answer }" @click="simPick(cur.id, k)"><span class="kana">{{ KANA[k] }}</span><span v-html="aiHtml(c)"></span></button>
          <div v-if="simFor(cur.id).pick != null" class="simexp"><b>{{ simFor(cur.id).pick === simFor(cur.id).answer ? '正解！ 理解できています' : '不正解。正解は ' + KANA[simFor(cur.id).answer] }}</b><div v-html="aiHtml(simFor(cur.id).exp)"></div>
            <button class="btn ghost small" :disabled="S.simWait === cur.id" @click="askSimilar(cur)">もう1問 作ってもらう</button></div>
        </div>
      </div>
      <div class="rep"><button class="link" @click="openReport(cur)" :disabled="!!L.reported[cur.id]">{{ L.reported[cur.id] ? '報告ずみ（ありがとうございます）' : 'この問題 おかしい？' }}</button></div>
      <div class="btns"><button class="btn" @click="go(S.run.i - 1)" :disabled="S.run.i === 0">‹ 前</button>
        <button v-if="S.view === 'run'" class="btn pri" @click="next">{{ S.run.i < S.run.ids.length - 1 ? '次の問題 ›' : '結果を見る' }}</button>
        <button v-else class="btn pri" @click="S.run.i < S.run.ids.length - 1 ? go(S.run.i + 1) : (S.view = 'result')">{{ S.run.i < S.run.ids.length - 1 ? '次 ›' : '結果へ' }}</button></div>
    </div>

    <!-- 模試の操作 -->
    <template v-if="isExam && S.view === 'run'">
      <div class="btns"><button class="btn" @click="go(S.run.i - 1)" :disabled="S.run.i === 0">‹ 前</button>
        <button class="btn mark" :class="{ on: S.run.flags[cur.id] }" @click="toggleMark(cur.id)"><ic v-if="iL(S.run.flags[cur.id] ? '🚩 見直しマーク' : '🏳 見直す')[0]" :n="iL(S.run.flags[cur.id] ? '🚩 見直しマーク' : '🏳 見直す')[0]"></ic>{{ iX(iL(S.run.flags[cur.id] ? '🚩 見直しマーク' : '🏳 見直す')[1]) }}</button>
        <button class="btn pri" @click="S.run.i < S.run.ids.length - 1 ? go(S.run.i + 1) : finishAsk()">{{ S.run.i < S.run.ids.length - 1 ? '次 ›' : '採点へ' }}</button></div>
      <div class="card navgrid">
        <div class="h3">問題一覧<small class="muted">（押すとその問題へ）</small></div>
        <div v-if="examPace" class="small pace">{{ examPace }}</div>
        <div class="grid"><button v-for="(id, i) in S.run.ids" :key="id" class="nb" :class="{ cur: i === S.run.i, done: S.run.answers[id] != null, mk: S.run.flags[id] }" @click="go(i)">{{ i + 1 }}</button></div>
        <button class="btn pri wide" style="margin-top:12px" @click="finishAsk">採点する</button>
      </div>
    </template>
    <div v-if="!isExam && S.view === 'run' && !S.run.checked[cur.id]" class="muted small center">選ぶと、すぐに答えと解説が出ます</div>
  </template>

  <!-- ===== 結果 ===== -->
  <template v-else-if="S.view === 'result' && S.run && S.run.result">
    <div class="bar-top"><button class="back" @click="S.run = null; goView('home')">‹ ホーム</button><b>結果</b><span></span></div>
    <div class="card score" :class="S.run.result.pass === true ? 'pass' : S.run.result.pass === false ? 'fail' : ''">
      <small>{{ S.run.title }}{{ S.run.result.timeUp ? '（時間切れ）' : '' }}</small>
      <template v-if="S.run.result.pass !== null"><div class="verdict">{{ S.run.result.pass ? '合格ライン' : 'あと少し' }}</div>
        <div class="total"><b>{{ S.run.result.total }}</b><i>/1000</i></div></template>
      <div v-else class="total"><b>{{ S.run.result.c }}</b><i>/{{ S.run.result.n }}問 正解</i></div>
      <div class="sub">{{ S.run.result.c }} / {{ S.run.result.n }}問 正解・{{ fmtTime(S.run.result.secs) }}</div>
      <div class="sub" v-if="S.run.result.pass === false && S.run.result.total < PASS_TOTAL">合格ラインまで あと約 {{ Math.ceil((PASS_TOTAL - S.run.result.total) / 1000 * S.run.result.n) }}問</div>
    </div>
    <div class="card" v-if="S.run.result.pass !== null">
      <div v-for="k in S.run.result.groups" :key="k" class="fscore">
        <span :style="{ color: GROUP[k][1] }">{{ GROUP[k][0] }}</span>
        <div class="bar"><i :style="{ width: (S.run.result.fieldScore[k] || 0) / 10 + '%', background: GROUP[k][1] }"></i><em style="left:60%"></em></div>
        <b>{{ S.run.result.fieldScore[k] ?? '—' }}</b><small>{{ S.run.result.per[k][0] }}/{{ S.run.result.per[k][1] }}</small>
      </div>
      <small class="muted">合格の目安：600点以上（線の位置）。分野ごとの基準点はありません</small>
    </div>
    <div class="btns"><button class="btn" @click="retryWrong">まちがいをもう一度</button><button class="btn pri" @click="S.run = null; goView('home')">ホームへ</button></div>
    <div class="card" v-if="timeInfo">
      <div class="h3">時間の使い方</div>
      <div class="small">1問あたり 平均 <b>{{ fmtTime(timeInfo.avg) }}</b>（本番の目安 {{ fmtTime(timeInfo.target) }}）{{ timeInfo.avg > timeInfo.target * 1.1 ? '…少し ゆっくりです。わからない問題は 先に 進んで、あとで 戻りましょう' : '…ペースは 大丈夫です' }}</div>
      <div class="rh" style="margin-top:8px">時間が かかった 問題</div>
      <button v-for="x in timeInfo.slow" :key="x.id" class="rv" @click="openReview(x.id)">
        <span class="mk" :class="S.run.answers[x.id] === QID[x.id].answer ? 'o' : 'x'">{{ S.run.answers[x.id] === QID[x.id].answer ? '○' : S.run.answers[x.id] == null ? '−' : '×' }}</span>
        <span class="grow"><small>{{ S.run.ids.indexOf(x.id) + 1 }}. {{ CAT[QID[x.id].cat].name }}・{{ QID[x.id].topic }}</small></span><span class="tm" :class="{ over: x.s > TARGET(QID[x.id]) }">{{ fmtTime(x.s) }}</span><span class="go">›</span>
      </button>
    </div>
    <div class="card" v-if="runWhy.length">
      <div class="h3">まちがえ方の くせ（この回）</div>
      <div v-for="w in runWhy" :key="w.k" class="wrow"><span class="grow">{{ w.name }}</span><div class="bar mini"><i :style="{ width: w.p + '%', background: 'var(--pri)' }"></i></div><b>{{ w.n }}</b></div>
      <div class="tipbox">{{ runWhy[0].tip }}</div>
    </div>
    <div class="card">
      <div class="h3">ふり返り</div>
      <div class="chips"><button v-for="o in [['wrong','まちがい'],['all','ぜんぶ'],['mark','見直しマーク']]" :key="o[0]" class="chip" :class="{ on: S.reviewFilter === o[0] }" @click="S.reviewFilter = o[0]">{{ o[1] }}</button></div>
      <div v-if="!reviewIds.length" class="muted small" style="padding:10px 2px">ありません</div>
      <button v-for="id in reviewIds" :key="id" class="rv" @click="openReview(id)">
        <span class="mk" :class="S.run.answers[id] === QID[id].answer ? 'o' : 'x'">{{ S.run.answers[id] === QID[id].answer ? '○' : S.run.answers[id] == null ? '−' : '×' }}</span>
        <span class="grow"><small>{{ S.run.ids.indexOf(id) + 1 }}. {{ CAT[QID[id].cat].name }}・{{ QID[id].topic }}</small><span class="qs" v-html="QID[id].q"></span></span><span class="go">›</span>
      </button>
    </div>
  </template>

  <!-- ===== 用語カード ===== -->
  <template v-else-if="S.view === 'cardsHome'">
    <div class="bar-top"><button class="back" @click="goView('home')">‹ ホーム</button><b>用語カード</b><span></span></div>
    <div class="card"><div class="h3">どのカードで練習する？</div>
      <button class="row" @click="startCards('due')"><span class="grow"><b>今日の用語</b><small class="muted">　覚えた用語を 間を あけて もう一度</small></span><b>{{ dueCards.length }}語</b><span class="go">›</span></button>
      <button class="row" @click="startCards('unknown')"><span class="grow"><b>まだ覚えていない用語</b></span><b>{{ TERMS.length - knownCount }}語</b><span class="go">›</span></button>
      <button class="row" @click="startCards('all')"><span class="grow"><b>ぜんぶ</b></span><b>{{ TERMS.length }}語</b><span class="go">›</span></button>
      <button v-for="(f, k) in FIELDS" :key="k" class="row" @click="startCards(k)"><span class="tag" :style="{ background: f.color }">{{ k }}</span><span class="grow">{{ f.name }}</span><b>{{ TERMS.filter(t => (t.cat || '')[0] === k).length }}語</b><span class="go">›</span></button>
    </div>
    <div class="muted small center">カードを押すと意味が出ます。「覚えた」「もう一度」で進みます</div>
  </template>
  <template v-else-if="S.view === 'cards' && S.cards">
    <div class="bar-top"><button class="back" @click="S.view = 'cardsHome'">‹ もどる</button><b>{{ S.cards.i + 1 }}<i>/{{ S.cards.list.length }}</i></b><span></span></div>
    <div class="flash" :class="{ flip: S.cards.flip }" @click="S.cards.flip = !S.cards.flip">
      <div class="face front"><small>{{ (CAT[S.cards.list[S.cards.i].cat] || {}).name }}</small><b>{{ S.cards.list[S.cards.i].term }}</b><i v-if="S.cards.list[S.cards.i].yomi">{{ S.cards.list[S.cards.i].yomi }}</i><span class="hint">タップで意味</span></div>
      <div class="face back"><b>{{ S.cards.list[S.cards.i].term }}</b><p>{{ S.cards.list[S.cards.i].def }}</p></div>
    </div>
    <div class="btns"><button class="btn" @click="cardMark(false)">もう一度</button><button class="btn pri" @click="cardMark(true)">覚えた</button></div>
  </template>

  <!-- ===== 成績 ===== -->
  <template v-else-if="S.view === 'listen'">
    <div class="bar-top"><button class="back" @click="goView('home')">‹ ホーム</button><b>🎧 聞き流し</b><span></span></div>
    <div v-if="RD.R.on && !RD.R.dom && RD.R.show" class="card rd-np">
      <div class="rd-np-h">🔊 いま 読んでいる ところ<span v-if="RD.R.label">　{{ RD.R.label }}</span></div>
      <template v-if="npQ">
        <div class="rd-np-q rich" :class="{ now: RD.R.show.part === 'q' }" v-html="npQ.q"></div>
        <div v-for="(c, k) in npQ.choices" :key="k" class="rd-np-c" :class="{ now: RD.R.show.part === k, ok: npAfter && k === npQ.answer }"><b>{{ KANA[k] }}</b><span class="rich" v-html="c"></span></div>
        <div v-if="RD.R.show.part === 'think'" class="small muted" style="margin-top:6px">🤔 考える時間{{ RD.R.waitLeft ? '… あと ' + RD.R.waitLeft + '秒' : '' }}</div>
        <div v-if="npAfter" class="rd-np-x rich" :class="{ now: RD.R.show.part === 'exp' }"><b>正解は {{ KANA[npQ.answer] }}</b><br><span v-html="npQ.exp"></span></div>
      </template>
      <template v-else><div class="rd-np-big"><b>{{ RD.R.show.h }}</b></div><div class="rich" style="margin-top:6px;line-height:1.7" v-html="RD.R.show.text"></div></template>
    </div>
    <div class="card">
      <p class="small muted">画面を 見なくても、読み上げを 聞きながら 勉強できます。問題は「問題 → 選択肢 → 考える時間 → 正解と解説」の じゅんに 自動で 進みます。<br>※ 画面を 消したり ほかの アプリに 切りかえると 止まります（画面は つけたままに なります）。</p>
      <div class="rd-set">
        <div class="rd-row"><span>聞く もの</span><button v-for="w in [['q','問題'],['lesson','レッスン（解説）'],['term','用語']]" :key="w[0]" class="chip" :class="{ on: S.ls.what === w[0] }" @click="S.ls.what = w[0]">{{ w[1] }}</button></div>
        <div class="rd-row"><span>範囲</span><button v-for="w in [['all','ぜんぶ'],['f','分野'],['cat','単元']]" :key="w[0]" class="chip" :class="{ on: S.ls.scope === w[0] }" @click="S.ls.scope = w[0]">{{ w[1] }}</button></div>
        <div v-if="S.ls.scope === 'f'" class="rd-row"><span></span><button v-for="(f, k) in FIELDS" :key="k" class="chip" :class="{ on: S.ls.f === k }" @click="S.ls.f = k">{{ f.short }}</button></div>
        <div v-if="S.ls.scope === 'cat'" class="rd-row"><span></span><select v-model="S.ls.cat"><option v-for="c in CATS" :key="c.id" :value="c.id">{{ c.id }} {{ c.name }}</option></select></div>
        <div v-if="S.ls.what !== 'lesson'" class="rd-row"><span>数</span><button v-for="n in [10, 20, 50, 0]" :key="n" class="chip" :class="{ on: S.ls.n === n }" @click="S.ls.n = n">{{ n ? n : 'ぜんぶ' }}</button></div>
        <div v-if="S.ls.what !== 'lesson'" class="rd-row"><span>じゅんばん</span><button v-for="w in [['random','ランダム'],['seq','順番']]" :key="w[0]" class="chip" :class="{ on: S.ls.order === w[0] }" @click="S.ls.order = w[0]">{{ w[1] }}</button></div>
      </div>
      <rd-set :think="S.ls.what === 'q'"></rd-set>
      <button class="btn pri wide" @click="startListen">▶ 聞きはじめる（{{ S.ls.what === 'lesson' ? lsCount + '単元' : (S.ls.n ? Math.min(S.ls.n, lsCount) : lsCount) + (S.ls.what === 'term' ? '語' : '問') }}）</button>
    </div>
  </template>

  <template v-else-if="S.view === 'stats'">
    <div class="bar-top"><button class="back" @click="goView('home')">‹ ホーム</button><b>成績</b><span></span></div>
    <div class="card"><div class="h3">模試の記録</div>
      <div v-if="!examSessions.length" class="muted small">まだありません</div>
      <div v-for="s in examSessions.slice(0, 20)" :key="s.key" class="srow">
        <span class="grow"><b>{{ s.title || (EXAMS[s.mode] || {}).name }}</b><small>{{ s.date }}</small></span>
        <span class="pill" :class="s.pass ? 'p' : 'f'">{{ s.pass ? '合格ライン' : '不合格ライン' }}</span><b class="big">{{ s.total }}</b>
      </div>
    </div>
    <div class="card"><div class="h3">まちがえ方の くせ（これまで）</div>
      <div v-if="!allWhy.length" class="muted small">まちがえたときに 理由を えらぶと、ここに たまります</div>
      <div v-for="w in allWhy" :key="w.k" class="wrow"><span class="grow">{{ w.name }}</span><div class="bar mini"><i :style="{ width: w.p + '%', background: 'var(--pri)' }"></i></div><b>{{ w.n }}</b></div>
      <div v-if="allWhy.length" class="tipbox">{{ allWhy[0].tip }}</div>
      <button class="btn ghost wide" style="margin-top:10px" :disabled="S.coachWait" @click="askCoach"><ic n="spark"></ic>{{ S.coachWait ? 'AIが 考えています…' : 'AIに これからの 勉強の アドバイスを もらう' }}</button>
      <div v-if="S.coach" class="aians" style="margin-top:10px"><div class="ai-h"><ic n="spark"></ic>AIコーチ</div><div v-html="aiHtml(S.coach)"></div></div>
    </div>
    <div class="card"><div class="h3">2027年度からの 分野で 見た 正答率<small class="muted">（シラバス案の 大分類）</small></div>
      <button v-for="g in nfStat" :key="g.k" class="srow cat" @click="S.setup.scope = 'nf'; S.setup.nf = g.k; S.setup.n = 10; startFromSetup()">
        <span class="grow">{{ g.name }}<small>{{ g.seen }}/{{ g.total }}問 解いた</small></span>
        <div class="bar mini"><i :style="{ width: (g.n ? g.c / g.n * 100 : 0) + '%', background: 'var(--pri)' }"></i></div>
        <b>{{ g.n ? pct(g.c, g.n) + '%' : '—' }}</b></button>
    </div>
    <div class="card"><div class="h3">分野ごとの正答率</div>
      <template v-for="(f, k) in FIELDS" :key="k"><div class="cg-h" :style="{ color: f.color }">{{ f.name }}</div>
        <button v-for="c in CATS.filter(c => c.f === k)" :key="c.id" class="srow cat" @click="drillCat(c.id)">
          <span class="grow">{{ c.name }}<small>{{ catStat[c.id].seen }}/{{ catStat[c.id].total }}問 解いた</small></span>
          <div class="bar mini"><i :style="{ width: (catStat[c.id].n ? catStat[c.id].c / catStat[c.id].n * 100 : 0) + '%', background: f.color }"></i></div>
          <b>{{ catStat[c.id].n ? pct(catStat[c.id].c, catStat[c.id].n) + '%' : '—' }}</b></button>
      </template>
    </div>
  </template>

  <div v-if="S.report" class="modal" @click.self="S.report = null"><div class="sheet">
    <div class="msg">この問題の どこが おかしいですか？<small class="muted" style="display:block;font-weight:400;font-size:12px">{{ S.report.id }}・送ると あとで 見直して 直します</small></div>
    <div class="chips"><button v-for="o in ['正解が おかしい', '解説が まちがい・わかりにくい', '問題文・選択肢の 誤字', '古い 情報', 'その他']" :key="o" class="chip" :class="{ on: S.report.what === o }" @click="S.report.what = o">{{ o }}</button></div>
    <textarea v-model="S.report.note" class="note" rows="3" placeholder="気づいたこと（なくても 大丈夫）"></textarea>
    <div class="btns"><button class="btn" @click="S.report = null">やめる</button><button class="btn pri" :disabled="!S.report.what" @click="sendReport">送る</button></div>
  </div></div>
  <div v-if="S.confirm" class="modal" @click.self="S.confirm = null"><div class="sheet">
    <div class="msg" v-html="S.confirm.msg"></div>
    <div class="btns"><button class="btn" @click="S.confirm.no ? (S.confirm.no(), S.confirm = null) : (S.confirm = null)">{{ S.confirm.cancel || 'やめる' }}</button><button class="btn pri" @click="S.confirm.fn(); S.confirm = null">{{ S.confirm.ok }}</button></div>
  </div></div>
<rd-bar></rd-bar>
</div>`,
});
app.mount("#app");
