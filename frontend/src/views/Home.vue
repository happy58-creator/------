<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import Icon from "../Icon.vue";
import { api, type HomeInfo } from "../api";
import { avatarColor, state } from "../state";
import Family from "./Family.vue";
import Security from "./Security.vue";

const router = useRouter();
const home = ref<HomeInfo | null>(null);
const error = ref("");
const TAB_KEY = "kz-home-tab";
// Google 連携から もどった とき：?tab=settings&g=知らせ
const q0 = new URLSearchParams(location.search);
const gNotice = q0.get("g") || "";
const tab = ref(q0.get("tab") === "settings" ? "settings" : sessionStorageGet(TAB_KEY) || "study");
if (q0.get("tab") || q0.get("g")) history.replaceState(null, "", location.pathname);
const me = computed(() => state.session?.profile);
const isAdmin = computed(() => me.value?.kind === "大人" && (state.session?.roles ?? []).some((r) => r === "家族の管理者" || r === "システム管理者"));

function sessionStorageGet(k: string) {
  try { return sessionStorage.getItem(k); } catch { return null; }
}
function pickTab(k: string) {
  tab.value = k;
  try { sessionStorage.setItem(TAB_KEY, k); } catch { /* 保存できなくても よい */ }
  window.scrollTo({ top: 0 });
}

// 年齢に 合わせた 言葉：[小学生, 中学生, 高校生以上]
const by = (s: string, m = s, h = m) => (home.value?.band === "小" ? s : home.value?.band === "中" ? m : h);
const TAB_ICONS: Record<string, string> = { study: "books", game: "gamepad", record: "clip", settings: "sliders" };
const tabs = computed(() => [...(home.value?.sections ?? []), { key: "settings", title: by("せってい", "設定") }]);
const items = computed(() => (home.value?.apps ?? []).filter((a) => a.section === tab.value));

// さいきん 使った アプリ（この 端末・この 人ごと。ホームの いちばん上に「つづきから」）
const RECENT_KEY = computed(() => "kz-recent-" + (me.value?.id ?? ""));
const recentKeys = ref<string[]>([]);
function loadRecent() {
  try { recentKeys.value = JSON.parse(localStorage.getItem(RECENT_KEY.value) || "[]"); } catch { recentKeys.value = []; }
}
function remember(key: string) {
  const list = [key, ...recentKeys.value.filter((k) => k !== key)].slice(0, 6);
  try { localStorage.setItem(RECENT_KEY.value, JSON.stringify(list)); } catch { /* 保存できなくても よい */ }
}
const recent = computed(() => recentKeys.value.map((k) => home.value?.apps.find((a) => a.key === k)).filter((a) => !!a).slice(0, 3));
const progress = computed(() => home.value?.progress ?? { today: 0, streak: 0 });
const cheer = computed(() => {
  const p = progress.value;
  if (p.today > 0) return by("きょうも がんばってるね！", "今日も がんばってるね！", "今日も おつかれさまです。");
  if (p.streak > 0) return by("きょうも やれば れんぞく記録が のびるよ！", "今日も やれば 連続記録が のびるよ！", "今日も 続けると 連続記録が のびます。");
  return by("なにから はじめる？", "何から はじめる？", "何から はじめますか？");
});
const heroText = computed(() => {
  const t = tabs.value.find((x) => x.key === tab.value)?.title ?? "";
  const sub: Record<string, string> = {
    study: by("やりたい べんきょうを えらんでね！", "学習したい教材を選ぼう。", "学習したい教材を選んでください。"),
    game: by("あそびたい ゲームを えらんでね！", "遊びたいゲームを選ぼう。", "遊びたいゲームを選んでください。"),
    record: by("これまでの 点数を 見よう！", "これまでの成績を振り返ろう。", "これまでの成績を確認できます。"),
    settings: "",
  };
  return { title: t, sub: sub[tab.value] ?? "" };
});

onMounted(async () => {
  try {
    loadRecent();
    home.value = await api.home();
    if (!tabs.value.some((t) => t.key === tab.value)) pickTab("study");
  } catch {
    error.value = "よみこめなかったよ。ページを 開きなおしてね。";
  }
});

async function switchUser() {
  await api.leave().catch(() => {});
  router.push("/who");
}
async function logout() {
  await api.logout().catch(() => {});
  state.session = null;
  router.replace("/login");
}
</script>

<template>
  <header class="top">
    <span class="brand"><Icon n="home" />きょうざい</span>
    <button v-if="me" class="chip" @click="switchUser" :title="by('ほかの 人に かわる', '利用者を切り替える')">
      <span class="avatar sm" :style="{ background: avatarColor(me.id, me.color) }"><Icon :n="me.icon" /></span>
      {{ me.name }}
      <Icon n="refresh" />
    </button>
  </header>
  <main class="page">
    <div v-if="error" class="err">{{ error }}</div>
    <template v-if="home && tab !== 'settings'">
      <section class="greet">
        <div class="hello">
          <b>{{ me?.name }} さん</b>
          <span>{{ cheer }}</span>
        </div>
        <div class="stats">
          <div class="stat"><b>{{ progress.today }}</b><small>{{ by("きょう やった", "今日の 学習", "今日の 学習") }}</small></div>
          <div class="stat fire" :class="{ on: progress.streak > 0 }"><b>{{ progress.streak }}<i>{{ by("日", "日", "日") }}</i></b><small>{{ by("れんぞく", "連続") }}</small></div>
        </div>
      </section>

      <section v-if="recent.length" class="recent">
        <h2>{{ by("つづきから", "続きから") }}</h2>
        <div class="pills">
          <a v-for="a in recent" :key="'r' + a!.key" :href="`/a/${a!.key}`" class="pill" :class="`sec-${a!.section}`" @click="remember(a!.key)">
            <span class="emoji"><Icon :n="a!.icon" /></span><span class="t">{{ a!.title }}</span>
          </a>
        </div>
      </section>

      <h2 class="sec"><Icon :n="TAB_ICONS[tab] ?? 'home'" />{{ heroText.title }}</h2>
      <div class="cards">
        <a v-for="a in items" :key="a.key" :href="`/a/${a.key}`" class="card" :class="`sec-${a.section}`" @click="remember(a.key)">
          <span class="emoji"><Icon :n="a.icon" /></span>
          <span v-if="a.tag === 'AI'" class="tag ai"><Icon n="spark" />AI</span>
          <span v-else-if="a.tag" class="tag">{{ a.tag }}</span>
          <h3>{{ a.title }}</h3>
          <p>{{ a.desc }}</p>
          <p v-if="a.kbd" class="kbd">{{ a.kbd }}</p>
        </a>
      </div>
    </template>
    <div v-if="home && tab === 'settings'" class="hero">
      <h1><Icon n="sliders" />{{ heroText.title }}</h1>
    </div>

    <div v-if="me && tab === 'settings'" class="box settings">
      <div class="who">
        <span class="avatar" :style="{ background: avatarColor(me.id, me.color) }"><Icon :n="me.icon" /></span>
        <div>
          <b>{{ me.name }}</b> さん
          <div class="muted">{{ state.session?.family.name }}<template v-for="r in state.session?.roles" :key="r">・{{ r }}</template></div>
        </div>
      </div>
      <button class="btn wide" @click="switchUser"><Icon n="users" />{{ by("ほかの 人に かわる", "利用者を切り替える") }}</button>
      <button class="btn wide" @click="logout"><Icon n="lock" />この 端末から ログアウト</button>
    </div>
    <Family v-if="me && tab === 'settings' && me.kind === '大人'" :notice="gNotice" />
    <Security v-if="me && tab === 'settings' && isAdmin" @gone="logout" />
  </main>

  <nav v-if="home" class="foot">
    <button v-for="t in tabs" :key="t.key" :class="{ on: t.key === tab }" @click="pickTab(t.key)">
      <Icon :n="TAB_ICONS[t.key] ?? 'dot'" />
      <span>{{ t.title }}</span>
    </button>
  </nav>
</template>

<style scoped>
.top {
  position: sticky; top: 0; z-index: 5; display: flex; align-items: center; justify-content: space-between;
  padding: .6rem 1rem; padding-top: max(.6rem, env(safe-area-inset-top));
  background: rgba(255, 247, 240, .92); backdrop-filter: blur(8px); border-bottom: 1px solid var(--line);
}
.brand { font-weight: 900; color: var(--purple-deep); display: flex; align-items: center; gap: .35em; }
.chip {
  display: inline-flex; align-items: center; gap: .45rem; padding: .2rem .7rem .2rem .25rem; border-radius: 999px;
  border: 1px solid var(--line); background: #fff; font-weight: 700; cursor: pointer;
}
.chip > .ic { color: var(--ink-soft); }
.greet {
  display: flex; align-items: center; gap: .8rem; padding: .9rem 1rem; margin-bottom: 1rem; border-radius: 1.2rem;
  background: linear-gradient(135deg, #fff1dc, #ffe2e7 55%, #e9e8ff); box-shadow: 0 6px 18px rgba(120, 80, 60, .10);
}
.hello { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: .15rem; }
.hello b { font-size: 1.15rem; color: var(--purple-deep); font-weight: 900; }
.hello span { font-size: .8rem; line-height: 1.45; color: #584b62; }
.stats { display: flex; gap: .45rem; }
.stat { min-width: 3.6rem; padding: .35rem .5rem; border-radius: .9rem; background: rgba(255, 255, 255, .8); text-align: center; display: flex; flex-direction: column; }
.stat b { font-size: 1.35rem; line-height: 1.1; color: var(--purple-deep); font-weight: 900; }
.stat b i { font-style: normal; font-size: .75rem; margin-left: .1em; }
.stat small { font-size: .68rem; color: var(--ink-soft); font-weight: 700; white-space: nowrap; }
.stat.fire.on { background: #fff3e3; }
.stat.fire.on b { color: #e0621f; }
.stat.fire.on b::before { content: "🔥"; font-size: .9rem; margin-right: .1em; }
h2 { font-size: 1rem; margin: 0 0 .55rem; color: var(--purple-deep); display: flex; align-items: center; gap: .35em; }
h2.sec { margin-top: .2rem; }
.recent { margin-bottom: 1rem; }
.pills { display: flex; gap: .5rem; overflow-x: auto; padding-bottom: .2rem; scrollbar-width: none; }
.pill {
  flex: none; display: inline-flex; align-items: center; gap: .5rem; min-height: 3rem; padding: .35rem .9rem .35rem .4rem;
  border-radius: 999px; background: #fff; border: 1px solid var(--line); box-shadow: var(--shadow); text-decoration: none; font-weight: 700;
}
.pill .emoji { width: 2.2rem; height: 2.2rem; border-radius: 999px; display: grid; place-items: center; background: linear-gradient(135deg, #f3e9ff, #ffe9f1); color: var(--purple); }
.pill.sec-game .emoji { background: linear-gradient(135deg, #fff0e0, #ffe7c7); color: #d0661f; }
.pill .t { font-size: .92rem; white-space: nowrap; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(10rem, 44vw), 1fr)); gap: .65rem; }
.card {
  position: relative; display: flex; flex-direction: column; text-decoration: none; min-height: 8.6rem;
  border-radius: 1.1rem; padding: .85rem .85rem .8rem; border: 1px solid var(--line); background: #fff;
  box-shadow: var(--shadow); transition: transform .1s ease, box-shadow .15s ease;
}
.card:hover { transform: translateY(-3px); box-shadow: 0 8px 20px rgba(120, 80, 60, .18); }
.card:active { transform: scale(.97); }
.card .emoji {
  width: 2.6rem; height: 2.6rem; border-radius: 12px; display: grid; place-items: center;
  background: linear-gradient(135deg, #f3e9ff, #ffe9f1); color: var(--purple);
}
.card.sec-game .emoji { background: linear-gradient(135deg, #fff0e0, #ffe7c7); color: #d0661f; }
.card.sec-record .emoji { background: linear-gradient(135deg, #e2f6ef, #d6f0f0); color: #2f8f80; }
.card .emoji .ic { width: 1.5rem; height: 1.5rem; }
.card h3 { margin: .5rem 0 .2rem; font-size: 1rem; line-height: 1.3; }
.card p {
  margin: 0; font-size: .78rem; line-height: 1.45; color: var(--ink-soft);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.tag { position: absolute; top: .7rem; right: .7rem; font-size: .72rem; font-weight: 800; padding: .1rem .5rem; border-radius: 99px; background: #ffe9d6; color: #b4531f; }
.kbd { margin: .45rem 0 0; font-size: .8rem; font-weight: 800; color: #4a3fb0; background: #efedff; border-radius: .6rem; padding: .3rem .55rem; }
.tag.ai { background: #e6e3ff; color: #4a3fb0; display: inline-flex; gap: .2em; align-items: center; }
.settings { display: flex; flex-direction: column; gap: .8rem; max-width: 30rem; margin: 0 auto; }
.who { display: flex; align-items: center; gap: 1rem; font-size: 1.15rem; }
.foot {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 5; display: flex; justify-content: center;
  background: rgba(255, 255, 255, .96); backdrop-filter: blur(8px); border-top: 1px solid var(--line);
  padding-bottom: env(safe-area-inset-bottom);
}
.foot button {
  flex: 1; max-width: 7rem; display: flex; flex-direction: column; align-items: center; gap: .15rem;
  padding: .55rem 0 .5rem; border: 0; background: none; cursor: pointer; color: var(--ink-soft); font-size: .78rem; font-weight: 700;
}
.foot button .ic { width: 1.45rem; height: 1.45rem; }
.foot button.on { color: var(--purple); }
</style>
