/* 算数・数学マスター（画面はぜんぶ JavaScript）。
   問題作りと答え合わせは Python（math_units.py・math_check.py）。ここは画面と動きだけ。
   Python へ送るもの（nonce つき）：
     start（10問ほしい）・check（答え合わせ）・ai（AI先生の解説）・learned（学んだ ✓）・example（数字を変えた例題）
   Python から来るもの：args（単元の一覧・学ぶの教材・学んだ ✓・ベスト）と reply（送ったものへの返事） */
"use strict";
const { createApp, reactive, computed, nextTick, watch } = Vue;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MIX = "__mix__";
const TOTAL = 10;

// $...$（文の中）と $$...$$（1行）を KaTeX で。ほかの文字はそのまま（改行は <br>）
function tex(src) {
  const s = String(src ?? "");
  let out = "", i = 0;
  while (i < s.length) {
    const dd = s.startsWith("$$", i), d = !dd && s[i] === "$";
    if (dd || d) {
      const mark = dd ? "$$" : "$", end = s.indexOf(mark, i + mark.length);
      if (end > i) {
        const body = s.slice(i + mark.length, end);
        try { out += katex.renderToString(body, { displayMode: dd, throwOnError: false, strict: false }); }
        catch (e) { out += esc(body); }
        i = end + mark.length;
        continue;
      }
    }
    const next = s.slice(i).search(/\$/);
    const chunk = next < 0 ? s.slice(i) : s.slice(i, i + (next || 1));
    out += esc(chunk).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
    i += chunk.length;
  }
  return out;
}

// 答えの入力を助けるボタン（スマホのキーボードで打ちにくい記号）
const KEYS = ["√", "π", "²", "/", "±", "(", ")", "≧", "≦", ",", "x", "="];

createApp({
  components: { ic: Ic },
  methods: { I(n, c) { return Icon.svg(n, c); }, iO: e => Icon.of(e), iL: s => Icon.lead(s), iX: s => Icon.strip(s) },
  setup() {
    const L = (() => { try { return JSON.parse(sessionStorage.getItem("calc_v1") || "{}"); } catch (e) { return {}; } })();
    const S = reactive({
      ready: false, args: {},
      tab: L.tab || "practice",           // practice（練習問題）・learn（学ぶ）
      view: "home",                       // home・lesson・play・result
      grade: L.grade || "", course: L.course || "", unit: L.unit || MIX,
      lesson: "", open: {}, stage: "", review: false,                // 学ぶ：開いている単元
      set: null, answers: [], blankAsk: 0, // 問題（Python から）と、入れた答え
      result: null, ai: null, aiWait: false,
      focus: -1, howto: false, all: false, toast: "",
      examples: {}, exWait: "", busy: "",
    });
    const keep = () => { try { sessionStorage.setItem("calc_v1", JSON.stringify({ tab: S.tab, grade: S.grade, course: S.course, unit: S.unit })); } catch (e) {} };

    // ---- Python とのやりとり ----
    const waits = {};                      // nonce → 返事が来たらすること
    function ask(v, then) { const nonce = uid(); waits[nonce] = then; KZ.setValue({ ...v, nonce }); }
    let lastReply = "", loaded = false;
    function onArgs(a) {
      S.args = a; S.ready = true;
      const r = a.reply;
      if (r && r.nonce && r.nonce !== lastReply) { lastReply = r.nonce; const f = waits[r.nonce]; delete waits[r.nonce]; if (f) f(r); }
      if (!S.grade || !allowed.value.includes(S.grade)) S.grade = me.value.grade && allowed.value.includes(me.value.grade) ? me.value.grade : allowed.value[allowed.value.length - 1] || "小3";
      if (!S.stage) S.stage = stageOf(myHeadGrade());
      fixCourse();
      if (!loaded) { loaded = true; loadSaved(); }
    }
    const C = computed(() => S.args.cat || { grades: [], gradeNames: {}, courses: {}, unitNames: {}, byGrade: {} });
    const me = computed(() => S.args.me || { grade: "小3", maxGrade: null, band: "小" });
    // えらべる学年：管理者（と年齢がわからない人）は全部。ほかの人は、いまの学年まで（下の学年はふくしゅうに使える）
    const allowed = computed(() => {
      const gs = C.value.grades, m = me.value.maxGrade, k = gs.indexOf(m);
      return m && k >= 0 ? gs.slice(0, k + 1) : gs;
    });
    const STAGES = [["小", "小学校"], ["中", "中学校"], ["高", "高校"]];
    const stageOf = g => String(g || "小")[0];
    const gradeRows = computed(() => STAGES.map(([k, name]) => ({ k, name, grades: allowed.value.filter(g => g[0] === k) })).filter(r => r.grades.length));
    const shortGrade = g => g.slice(1) + "年";
    const myHeadGrade = () => ({ 高3: "高2" }[me.value.grade] || me.value.grade || "小3");
    const learned = computed(() => new Set(S.args.learned || []));
    const bestOf = (g, c, u) => (S.args.best || {})[`${g}|${c}|${u}`];

    // ---- 練習問題のえらび方 ----
    const courses = computed(() => (C.value.byGrade[S.grade] || {}).courses || []);
    function fixCourse() { if (!courses.value.includes(S.course)) S.course = courses.value[0] || ""; }
    const units = computed(() => ((C.value.byGrade[S.grade] || {}).units || {})[S.course] || []);
    const nowUnits = computed(() => ((C.value.byGrade[S.grade] || {}).now || {})[S.course] || []);
    const unitName = u => u === MIX ? "いろいろ（まとめ）" : (C.value.unitNames[u] || u);
    const doneCount = computed(() => units.value.filter(u => learned.value.has(u)).length);
    function pickGrade(g) { S.grade = g; fixCourse(); S.unit = MIX; keep(); }
    function pickCourse(c) { S.course = c; S.unit = MIX; keep(); }
    function pickUnit(u) { S.unit = u; keep(); }

    // ---- この 端末に のこす もの（人ごと）：とちゅうの 問題・にがての 単元 ----
    const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
    const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch (e) { return d; } };
    const RUN = () => "calc_run:" + (me.value.who || ""), WEAK = () => "calc_weak:" + (me.value.who || "");
    const saved = reactive({ run: null, weak: {} });
    function loadSaved() { saved.run = load(RUN(), null); saved.weak = load(WEAK(), {}); }
    function saveRun() {
      if (S.view !== "play" || !S.set) return;
      saved.run = { set: S.set, answers: S.answers.map(String), at: Date.now() }; store(RUN(), saved.run);
    }
    function dropRun() { saved.run = null; store(RUN(), null); }
    watch(() => S.answers, saveRun, { deep: true });
    const runAnswered = computed(() => saved.run ? saved.run.answers.filter(a => String(a).trim()).length : 0);
    function resume() {
      const r = saved.run; if (!r) return;
      S.set = r.set; S.answers = r.set.questions.map((_, i) => r.answers[i] || ""); S.blankAsk = 0; S.result = null; S.ai = null; S.focus = -1;
      S.view = "play"; top();
    }
    // にがて：まちがえた 単元を 数えておき、まちがい直しで できたら へらす
    const weakList = computed(() => Object.entries(saved.weak).filter(([u, w]) => w && w.n > 0 && C.value.unitNames[u]).sort((a, b) => b[1].n - a[1].n));
    function noteWeak(set, rows) {
      const w = { ...saved.weak };
      set.questions.forEach((q, i) => {
        const cur = w[q.unit] || { n: 0, grade: set.grade, course: set.course };
        if (!rows[i].ok) w[q.unit] = { n: Math.min(3, cur.n + 1), grade: set.grade, course: set.course };
        else if (cur.n > 0) { if (cur.n <= 1) delete w[q.unit]; else w[q.unit] = { ...cur, n: cur.n - 1 }; }
      });
      saved.weak = w; store(WEAK(), w);
    }
    function weakUnits() {          // にがての 単元から 10問まで（にがての 回数ぶん）
      const out = [];
      for (const [u, w] of weakList.value) for (let k = 0; k < w.n; k++) out.push(u);
      return out.slice(0, TOTAL);
    }
    function practiceWeak() {
      const top1 = weakList.value[0]; if (!top1) return;
      const g = allowed.value.includes(top1[1].grade) ? top1[1].grade : S.grade;
      retry(weakUnits(), g, top1[1].course || S.course);
    }
    function forgetWeak() { saved.weak = {}; store(WEAK(), {}); }

    // ---- 10問 ----
    function start(g, c, u) {
      if (g) { S.grade = g; S.course = c; S.unit = u; keep(); }
      go({ type: "start", grade: S.grade, course: S.course, unit: S.unit }, S.grade, S.course, S.unit);
    }
    // まちがい直し：その 単元から 数字を 変えた 問題（1つの 単元に 1問ずつ）
    function retry(units, g, c) {
      if (!units.length) return;
      go({ type: "start", grade: g, course: c, unit: MIX, units }, g, c, MIX);
    }
    function go(req, g, c, u) {
      S.busy = "start";
      ask(req, r => {
        S.busy = "";
        if (r.error || !r.questions) { toast(r.error || "うまくいかなかったよ"); return; }
        S.set = { id: r.id, grade: g, course: c, unit: u, questions: r.questions, retry: !!r.retry };
        S.answers = r.questions.map(() => ""); S.blankAsk = 0; S.result = null; S.ai = null; S.focus = -1;
        S.view = "play"; top(); saveRun();
      });
    }
    const filled = computed(() => S.answers.filter(a => String(a).trim()).length);
    function submit(force) {
      const blanks = S.answers.length - filled.value;
      if (blanks && !force) { S.blankAsk = blanks; nextTick(() => { const el = document.querySelector(".blank"); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }); return; }
      S.blankAsk = 0; S.busy = "check"; S.result = null; S.ai = null;
      S.view = "result"; top();
      const set = S.set;
      ask({ type: "check", id: set.id, answers: S.answers.map(a => String(a)), spec: { grade: set.grade, course: set.course, unit: set.unit } }, r => {
        S.busy = "";
        if (r.error || !r.rows) { toast(r.error || "うまくいかなかったよ"); S.view = "play"; return; }
        S.result = r; dropRun(); noteWeak(set, r.rows);
        if (r.score === 100) party();
        if (r.wrong && r.wrong.length) {          // まちがえた問題があれば、AI先生の解説をたのむ（答えは先に見せる）
          S.aiWait = true;
          ask({ type: "ai", id: set.id }, x => { S.aiWait = false; S.ai = x.notes || null; });
        }
      });
    }
    // 答えの入力：Enter で次の問題へ（変換の確定の Enter はそのまま）
    function onKey(e, i) {
      if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      const next = document.querySelector(`[data-ans="${i + 1}"]`);
      if (next) { next.focus(); next.scrollIntoView({ block: "center", behavior: "smooth" }); } else e.target.blur();
    }
    function insert(i, k) {
      const el = document.querySelector(`[data-ans="${i}"]`); if (!el) return;
      const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
      const add = k === "√" ? "√" : k;
      S.answers[i] = el.value.slice(0, a) + add + el.value.slice(b);
      nextTick(() => { el.focus(); const p = a + add.length; try { el.setSelectionRange(p, p); } catch (e) {} });
    }
    let blurT = 0;
    const onFocus = i => { clearTimeout(blurT); S.focus = i; };
    const onBlur = () => { blurT = setTimeout(() => S.focus = -1, 150); };

    // ---- 学ぶ ----
    const order = computed(() => S.args.order || []);            // [見出し, 学年, 科目, 単元]
    const lessons = computed(() => S.args.lessons || {});
    const heads = computed(() => {
      const out = [], ok = new Set(allowed.value);
      order.value.forEach((it, n) => {
        if (!ok.has(it[1])) return;                    // まだ習っていない学年は出さない（管理者は全部）
        let h = out[out.length - 1];
        if (!h || h.head !== it[0]) out.push(h = { head: it[0], grade: it[1], items: [] });
        h.items.push({ n: n + 1, head: it[0], grade: it[1], course: it[2], uid: it[3] });
      });
      for (const h of out) h.done = h.items.filter(x => learned.value.has(x.uid)).length;
      return out;
    });
    const stageHeads = computed(() => heads.value.filter(h => stageOf(h.grade) === S.stage));
    const stages = computed(() => STAGES.filter(([k]) => heads.value.some(h => stageOf(h.grade) === k)));
    const isOpen = h => S.open[h.head] ?? (h.head === myHead.value);
    function toggle(h) { S.open[h.head] = !isOpen(h); }
    function pickStage(k) { S.stage = k; }
    // 選んで いる 段階に 単元が ない（ボタンが 1つ だけで かくれて いる ときも）→ 単元の ある 段階に する。
    // しないと 一覧が からっぽの まま、切りかえる ボタンも 出ない
    watch(stages, v => { if (v.length && !v.some(([k]) => k === S.stage)) S.stage = (v.find(([k]) => k === stageOf(myHeadGrade())) || v[0])[0]; }, { immediate: true });
    const learnAll = computed(() => heads.value.reduce((a, h) => a + h.items.length, 0));
    const learnDone = computed(() => heads.value.reduce((a, h) => a + h.done, 0));
    const reviewUnits = computed(() => units.value.filter(u => !nowUnits.value.includes(u)));
    const showReview = computed(() => S.review || reviewUnits.value.includes(S.unit));
    const myHead = computed(() => { const g = { 高3: "高2" }[me.value.grade] || me.value.grade; const it = order.value.find(x => x[1] === g); return it ? it[0] : ""; });
    function openLesson(u) { S.lesson = u; S.view = "lesson"; top(); }
    const lessonAt = computed(() => order.value.findIndex(it => it[3] === S.lesson));
    const lessonItem = computed(() => order.value[lessonAt.value] || null);
    function stepLesson(d) { const it = order.value[lessonAt.value + d]; if (it) openLesson(it[3]); }
    const example = u => S.examples[u] || (S.args.examples || {})[u] || null;
    function moreExample(u) {
      S.exWait = u;
      ask({ type: "example", uid: u }, r => { S.exWait = ""; if (r.ex) S.examples[u] = { ...r.ex, open: true }; });
    }
    function markLearned(it) {
      ask({ type: "learned", uid: it[3], grade: it[1] }, r => toast(r && r.ok === false ? "⚠️ 保存 できなかったよ。少し あとで もう一度 押してね" : "✓ 学んだ！ に しました"));
    }
    const showEx = reactive({});

    // ---- 小物 ----
    let toastT = 0;
    function toast(m) { place(); S.toast = m; clearTimeout(toastT); toastT = setTimeout(() => S.toast = "", 2200); }
    function place() { document.documentElement.style.setProperty("--tt", KZ.view().top + 10 + "px"); }
    function top() { nextTick(() => { window.scrollTo(0, 0); try { window.frameElement && window.frameElement.scrollIntoView({ block: "start" }); } catch (e) {} }); }
    function home(tab) {
      if (tab) { S.tab = tab; keep(); }
      S.view = "home"; top();
      if (S.tab === "learn") toMine();
    }
    function setTab(t) { S.tab = t; keep(); if (t === "learn") toMine(); }
    // 学ぶの目次は、いまの学年のところを見せる
    function toMine() {}
    // 10問のとちゅうで「やめる」：答えを入れていたら、もう一度押したときにやめる
    let quitAt = 0;
    function quit() {           // とちゅうの 答えは この 端末に のこる（ホームの「つづきから」で 再開）
      if (!filled.value) dropRun();
      home();
      if (filled.value) toast("とちゅうまでの 答えは のこしたよ。「つづきから」で 再開できます");
    }
    function party() {
      const box = document.createElement("div"); box.className = "party";
      const vw = KZ.view(); box.style.top = vw.top + "px"; box.style.height = vw.height + "px";
      for (let k = 0; k < 40; k++) { const i = document.createElement("i"); i.style.left = Math.random() * 100 + "%"; i.style.animationDelay = Math.random() * .6 + "s"; i.style.background = ["#f2b33d", "#e0577f", "#3a5bd9", "#2db56a", "#9b5de5"][k % 5]; box.appendChild(i); }
      document.body.appendChild(box); setTimeout(() => box.remove(), 2600);
    }
    function openPdf(b64) {             // 表彰状：トップの画面のビューアで開く（common.py の「PDFを見る」と同じしくみ）
      try {
        const doc = window.parent.document, b = doc.createElement("button");
        b.dataset.pdf = b64; b.style.display = "none"; doc.body.appendChild(b); b.click(); b.remove();
      } catch (e) {
        const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank");
      }
    }
    const hero = computed(() => ({ 小: ["算数マスター", "学年と たんげんを えらんで、10問の チャレンジに ちょうせんしよう！"],
      中: ["数学マスター", "学年と単元を選んで、10問のチャレンジに挑戦しよう！"], 高: ["数学マスター", "科目と単元を選んで、10問の演習に取り組もう。"] }[me.value.band] || ["算数マスター", ""]));

    KZ.ready(onArgs);
    return { S, C, me, MIX, TOTAL, KEYS, tex, learned, bestOf, courses, units, nowUnits, unitName, doneCount, pickGrade, pickCourse, pickUnit,
      start, filled, submit, learnAll, reviewUnits, showReview, allowed, gradeRows, shortGrade, stageHeads, stages, isOpen, toggle, pickStage, onKey, insert, onFocus, onBlur, heads, lessons, learnDone, myHead, openLesson, lessonAt, lessonItem, stepLesson,
      example, moreExample, markLearned, showEx, home, setTab, quit, openPdf, hero, order,
      saved, runAnswered, resume, dropRun, weakList, practiceWeak, forgetWeak, retry, weakUnits };
  },
  template: `
<div class="wrap" v-if="S.ready">
  <div v-if="S.toast" class="toast"><ic v-if="iL(S.toast)[0]" :n="iL(S.toast)[0]"></ic>{{ iX(iL(S.toast)[1]) }}</div>

  <!-- ホーム -->
  <template v-if="S.view === 'home'">
    <div class="hero"><div class="hero-t"><div class="logo">∑</div><div><b>{{ hero[0] }}</b><small>{{ hero[1] }}</small></div></div></div>
    <div class="seg two"><button :class="{ on: S.tab === 'practice' }" @click="setTab('practice')"><ic n="flag"></ic>練習問題</button><button :class="{ on: S.tab === 'learn' }" @click="setTab('learn')"><ic n="book"></ic>学ぶ</button></div>

    <template v-if="S.tab === 'practice'">
      <div v-if="saved.run" class="card resume">
        <div class="h3"><ic n="pen"></ic>とちゅうの 問題が あるよ</div>
        <div class="small">{{ C.gradeNames[saved.run.set.grade] }}・{{ saved.run.set.retry ? 'まちがい直し' : unitName(saved.run.set.unit) }}（{{ runAnswered }} / {{ saved.run.set.questions.length }}問 答えた）</div>
        <div class="row2" style="margin-top:8px"><button class="btn" @click="dropRun()">すてる</button><button class="btn pri" @click="resume()"><ic n="flag"></ic>つづきから</button></div>
      </div>
      <div v-if="weakList.length" class="card weak">
        <div class="h3"><ic n="again"></ic>にがての 出し直し<span class="small muted">まちがえた 単元から、数字を 変えて 出すよ</span></div>
        <div class="chips"><span v-for="[u, w] in weakList.slice(0, 6)" :key="u" class="chip">{{ unitName(u) }}<b v-if="w.n > 1"> ×{{ w.n }}</b></span></div>
        <div class="row2" style="margin-top:8px"><button class="btn" @click="forgetWeak()">リセット</button><button class="btn pri" :disabled="!!S.busy" @click="practiceWeak()"><ic n="flag"></ic>にがてを 練習（{{ weakUnits().length }}問）</button></div>
      </div>
      <div class="card">
        <div class="h3"><ic n="cap"></ic>学年<span v-if="me.maxGrade" class="small muted">{{ C.gradeNames[me.maxGrade] }}までえらべるよ</span></div>
        <div v-if="allowed.length > 1" class="grades">
          <div v-for="r in gradeRows" :key="r.k" class="grow-row"><span class="gname">{{ r.name }}</span>
            <div class="gbtns"><button v-for="g in r.grades" :key="g" :class="{ on: S.grade === g }" @click="pickGrade(g)">{{ shortGrade(g) }}</button></div></div>
        </div>
        <div v-else class="small"><b>{{ C.gradeNames[S.grade] }}</b> の問題が出るよ</div>
        <template v-if="courses.length > 1">
          <div class="h3" style="margin-top:12px"><ic n="books"></ic>科目</div>
          <div class="chips"><button v-for="c in courses" :key="c" class="chip" :class="{ on: S.course === c }" @click="pickCourse(c)">{{ C.courses[c].name }}</button></div>
          <div class="small muted" style="margin-top:4px">{{ (C.courses[S.course] || {}).desc }}</div>
        </template>
        <div v-else-if="S.course" class="small muted" style="margin-top:6px"><ic n="books"></ic>{{ C.courses[S.course].name }}：{{ C.courses[S.course].desc }}</div>
      </div>
      <div class="h3" style="margin:14px 4px 6px"><ic n="pen"></ic>単元<span class="small muted">学んだ ✓ {{ doneCount }} / {{ units.length }}</span></div>
      <div class="list">
        <button v-for="u in [MIX, ...nowUnits]" :key="u" class="urow" :class="{ on: S.unit === u }" @click="pickUnit(u)">
          <span class="radio"></span>
          <span class="grow"><b>{{ unitName(u) }}</b><small v-if="u === MIX">この学年の単元を まぜて出すよ</small></span>
          <i v-if="learned.has(u)" class="ok">✓</i>
          <em v-if="bestOf(S.grade, S.course, u) != null" class="best"><ic n="trophy"></ic>{{ bestOf(S.grade, S.course, u) }}</em>
        </button>
        <template v-if="reviewUnits.length">
          <button class="rvhead" @click="S.review = !showReview"><ic n="again"></ic>前の学年の ふくしゅう（{{ reviewUnits.length }}）<span>{{ showReview ? '▲' : '▼' }}</span></button>
          <template v-if="showReview">
            <button v-for="u in reviewUnits" :key="u" class="urow rv" :class="{ on: S.unit === u }" @click="pickUnit(u)">
              <span class="radio"></span><span class="grow"><b>{{ unitName(u) }}</b></span>
              <i v-if="learned.has(u)" class="ok">✓</i>
              <em v-if="bestOf(S.grade, S.course, u) != null" class="best"><ic n="trophy"></ic>{{ bestOf(S.grade, S.course, u) }}</em>
            </button>
          </template>
        </template>
      </div>
      <button class="big" :disabled="!!S.busy" @click="start()"><template v-if="S.busy === 'start'">つくっています…</template><template v-else><ic n="flag"></ic>{{ TOTAL }}問に挑戦！</template></button>
    </template>

    <template v-else>
      <div class="lsum"><span><ic n="book"></ic>学んだ単元</span><b>{{ learnDone }}</b><i>/ {{ learnAll }}</i><div class="bar"><i :style="{ width: (learnAll ? learnDone / learnAll * 100 : 0) + '%' }"></i></div></div>
      <div v-if="stages.length > 1" class="seg" :style="{ gridTemplateColumns: 'repeat(' + stages.length + ',1fr)' }">
        <button v-for="[k, name] in stages" :key="k" :class="{ on: S.stage === k }" @click="pickStage(k)">{{ name }}</button>
      </div>
      <div class="acc">
        <template v-for="h in stageHeads" :key="h.head">
          <button class="ahead" :class="{ open: isOpen(h), mine: h.head === myHead }" @click="toggle(h)">
            <b class="grow">{{ h.head }}<em v-if="h.head === myHead">いまの学年</em></b>
            <span class="adone" :class="{ all: h.done === h.items.length }">✓ {{ h.done }}/{{ h.items.length }}</span><span class="achev">{{ isOpen(h) ? '▲' : '▼' }}</span>
          </button>
          <div v-if="isOpen(h)" class="abody">
            <button v-for="it in h.items" :key="it.uid" class="lrow" @click="openLesson(it.uid)">
              <span class="num">{{ it.n }}</span><b class="grow">{{ unitName(it.uid) }}</b><i v-if="learned.has(it.uid)" class="ok">✓</i><span class="chev">›</span>
            </button>
          </div>
        </template>
      </div>
    </template>
  </template>

  <!-- 学ぶ（1つの単元） -->
  <template v-else-if="S.view === 'lesson' && lessonItem">
    <div class="bar-top"><button class="back" @click="home('learn')">‹ 目次</button><b>{{ lessonItem[0] }}</b><span></span></div>
    <div class="card lesson">
      <div class="lt"><span class="num">{{ lessonAt + 1 }}</span><h2>{{ unitName(S.lesson) }}</h2><i v-if="learned.has(S.lesson)" class="ok big">✓</i></div>
      <p class="intro" v-html="I('bulb') + '' + tex(lessons[S.lesson].intro)"></p>
      <div class="sub">おぼえよう</div>
      <ul class="points"><li v-for="(p, k) in lessons[S.lesson].points" :key="k" v-html="tex(p)"></li></ul>
      <div v-if="lessons[S.lesson].caution" class="caution" v-html="I('warn') + '' + tex(lessons[S.lesson].caution)"></div>
    </div>
    <div class="card">
      <div class="sub"><ic n="pen"></ic>例題</div>
      <div class="q" v-html="tex(lessons[S.lesson].example.q)"></div>
      <ol class="steps"><li v-for="(st, k) in lessons[S.lesson].example.steps" :key="k" v-html="tex(st)"></li></ol>
      <div class="ans"><ic n="point"></ic>答え：<b v-html="tex(lessons[S.lesson].example.answer)"></b></div>
    </div>
    <div class="card" v-if="example(S.lesson)">
      <div class="sub"><ic n="again"></ic>数字を変えた例題</div>
      <div class="q" v-html="tex(example(S.lesson).q)"></div>
      <button v-if="!showEx[S.lesson]" class="btn" @click="showEx[S.lesson] = true">答えを見る</button>
      <template v-else>
        <div class="ans"><ic n="point"></ic>答え：<b>{{ example(S.lesson).show }}</b></div>
        <div class="small muted" style="margin-top:4px" v-html="I('note') + '' + tex(example(S.lesson).explain)"></div>
      </template>
      <button class="link" :disabled="S.exWait === S.lesson" @click="showEx[S.lesson] = false; moreExample(S.lesson)">{{ S.exWait === S.lesson ? 'つくっています…' : 'ほかの数字で ›' }}</button>
    </div>
    <div class="row2">
      <button v-if="learned.has(S.lesson)" class="btn done" disabled>✓ 学んだ！</button>
      <button v-else class="btn ok" @click="markLearned(lessonItem)"><ic n="checkc"></ic>学んだ！</button>
      <button class="btn pri" :disabled="!!S.busy" @click="start(lessonItem[1], lessonItem[2], lessonItem[3])"><ic n="flag"></ic>この単元を練習</button>
    </div>
    <div class="row2" style="margin-top:8px">
      <button class="btn" :disabled="lessonAt <= 0" @click="stepLesson(-1)">‹ 前の単元</button>
      <button class="btn" :disabled="lessonAt >= order.length - 1" @click="stepLesson(1)">次の単元 ›</button>
    </div>
  </template>

  <!-- 10問 -->
  <template v-else-if="S.view === 'play' && S.set">
    <div class="bar-top"><button class="back" @click="quit()">‹ やめる</button><b>{{ C.gradeNames[S.set.grade] }}・{{ S.set.retry ? 'まちがい直し' : unitName(S.set.unit) }}</b><span class="cnt">{{ filled }}/{{ S.set.questions.length }}</span></div>
    <div class="small muted" style="margin:-4px 4px 8px">わからない問題は 空らんのままでも OK。ぜんぶできたら 一番下の「答えあわせ」を押してね。</div>
    <button class="howto-b" @click="S.howto = !S.howto"><ic n="pen"></ic>答えの書き方 {{ S.howto ? '▲' : '▼' }}</button>
    <div v-if="S.howto" class="card small howto">
      <div><b>分数</b> 3/4　<b>帯分数</b> 2と1/3　<b>小数</b> 0.25</div>
      <div><b>ルート</b> √3、2√3、√(x+1)（ルートの中は いちばん小さく、分母は有理化）</div>
      <div><b>円周率</b> π　<b>累乗</b> x^2 または x²　<b>かけ算</b> 2x、3(x+1)</div>
      <div><b>答えが2つ</b> x=2, -3 や x=±√3　<b>連立方程式</b> x=1, y=2　<b>座標</b> (2, -3)</div>
      <div><b>不等式</b> x&gt;3、x≧-1/2（&gt;= でもOK）　<b>複素数</b> 3+2i</div>
      <div class="muted">全角で打っても、単位（cm・度・通り など）をつけても OK。下の記号ボタンも使えるよ</div>
    </div>
    <div v-for="(q, i) in S.set.questions" :key="S.set.id + i" class="card qcard" :class="{ filled: String(S.answers[i]).trim() }">
      <div class="qh"><b>問 {{ i + 1 }}</b><small>{{ unitName(q.unit) }}</small></div>
      <div class="q" v-html="tex(q.q)"></div>
      <div v-if="q.hint" class="small muted" v-html="tex(q.hint)"></div>
      <input class="ans-in" :data-ans="i" v-model="S.answers[i]" placeholder="答えを入力" autocomplete="off" autocapitalize="off" spellcheck="false"
        @keydown="onKey($event, i)" @focus="onFocus(i)" @blur="onBlur">
      <div v-if="S.focus === i" class="keys" @mousedown.prevent @touchstart.prevent.stop>
        <button v-for="k in KEYS" :key="k" @mousedown.prevent @touchend.prevent="insert(i, k)" @click="insert(i, k)">{{ k }}</button>
      </div>
    </div>
    <div v-if="S.blankAsk" class="card blank">
      <b>まだ {{ S.blankAsk }}問 空らんだよ。このまま答えあわせしてもいい？</b>
      <div class="row2" style="margin-top:10px"><button class="btn" @click="S.blankAsk = 0">もどって答える</button><button class="btn pri" @click="submit(true)">このまま答えあわせ</button></div>
    </div>
    <button v-else class="big red" @click="submit(false)"><ic n="alarm"></ic>答えあわせをする！</button>
  </template>

  <!-- 結果 -->
  <template v-else-if="S.view === 'result'">
    <div v-if="!S.result" class="card center wait"><div class="spin"></div>答えあわせ中…</div>
    <template v-else>
      <h2 class="center" style="margin-top:6px"><ic n="trophy"></ic>{{ S.result.retry ? 'まちがい直し おつかれさま！' : 'チャレンジ おつかれさま！' }}</h2>
      <div class="card score">
        <div><small>今回の点数</small><b>{{ S.result.score }}</b><i>/ 100点</i></div>
        <div><small>正解</small><b>{{ S.result.correct }}</b><i>/ {{ S.result.n }}問</i></div>
        <div v-if="!S.result.retry"><small>ベスト</small><b>{{ S.result.best }}</b><i>点</i></div>
      </div>
      <div v-if="S.result.newBest" class="note good"><ic n="party"></ic>ベストスコア更新！</div>
      <div v-if="S.result.blank" class="small muted center">未入力の問題が {{ S.result.blank }}問 あったよ。</div>
      <div class="note" :class="S.result.score >= 80 ? 'good' : 'warn'"><ic n="chat"></ic>{{ S.result.comment }}</div>
      <button v-if="S.result.pdf" class="btn pdf" @click="openPdf(S.result.pdf)"><ic n="file"></ic>表彰状を 見る</button>

      <template v-if="S.result.wrong.length">
        <div class="h3" style="margin:16px 4px 8px"><ic n="eye"></ic>まちがえた問題を 見なおそう（{{ S.result.wrong.length }}問）</div>
        <div v-for="(i, n) in S.result.wrong" :key="i" class="card">
          <div class="qh"><b>問 {{ i + 1 }}</b><small>{{ unitName(S.set.questions[i].unit) }}</small></div>
          <div class="q" v-html="tex(S.set.questions[i].q)"></div>
          <div class="cmp"><span>あなたの答え</span><code>{{ S.result.rows[i].user || '（未入力）' }}</code><span>正しい答え</span><b>{{ S.result.rows[i].show }}</b></div>
          <div v-if="S.result.rows[i].note && S.result.rows[i].note !== '（未入力）'" class="small hintline"><ic n="bulb"></ic>{{ S.result.rows[i].note }}</div>
          <div v-if="S.ai && S.ai[n]" class="aibox"><b><ic n="spark"></ic>AI先生の解説</b><div v-html="tex(S.ai[n])"></div><div class="small muted" v-html="I('note') + '解き方のポイント：' + tex(S.result.rows[i].explain)"></div></div>
          <div v-else-if="S.aiWait" class="aibox wait"><div class="spin sm"></div>AI先生が 解説を 書いているよ…</div>
          <div v-else class="aibox" v-html="I('note') + '解き方：' + tex(S.result.rows[i].explain)"></div>
        </div>
      </template>
      <button class="link" style="margin:6px 4px" @click="S.all = !S.all"><ic n="chart"></ic>全部の結果を{{ S.all ? 'とじる' : '見る' }}</button>
      <div v-if="S.all" class="list">
        <div v-for="(r, i) in S.result.rows" :key="i" class="rrow"><span class="mk" :class="r.ok ? 'o' : 'x'"><ic :n="r.ok ? 'o' : 'x'"></ic></span>
          <div class="grow"><div class="q sm" v-html="tex(S.set.questions[i].q)"></div><small>あなた：{{ r.user || '（未入力）' }}　正解：{{ r.show }}</small></div></div>
      </div>
      <button v-if="S.result.wrong.length" class="big" style="margin-top:14px" :disabled="!!S.busy" @click="retry(S.result.wrong.map(i => S.set.questions[i].unit), S.set.grade, S.set.course)"><ic n="again"></ic>まちがえた {{ S.result.wrong.length }}問を 数字を変えて もう一度</button>
      <div class="row2" style="margin-top:14px">
        <button class="btn pri" :disabled="!!S.busy" @click="start(S.set.grade, S.set.course, S.set.unit)"><ic n="again"></ic>同じ単元で もう一度</button>
        <button class="btn" @click="home('practice')"><ic n="refresh"></ic>単元を えらびなおす</button>
      </div>
    </template>
  </template>
</div>
<div v-else class="loading">読みこみ中…</div>`,
}).mount("#app");
