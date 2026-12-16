<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import Icon from "../Icon.vue";
import { api, type HomeInfo } from "../api";
import { avatarColor, state } from "../state";

const router = useRouter();
const home = ref<HomeInfo | null>(null);
const error = ref("");
const TAB_KEY = "kz-home-tab";
const tab = ref(sessionStorageGet(TAB_KEY) || "study");
const me = computed(() => state.session?.profile);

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
const TAB_ICONS: Record<string, string> = { study: "books", game: "gamepad", record: "clip", home: "home", settings: "sliders" };
const tabs = computed(() => [...(home.value?.sections ?? []), { key: "settings", title: by("せってい", "設定") }]);
const items = computed(() => (home.value?.apps ?? []).filter((a) => a.section === tab.value));
const heroText = computed(() => {
  const t = tabs.value.find((x) => x.key === tab.value)?.title ?? "";
  const sub: Record<string, string> = {
    study: by("やりたい べんきょうを えらんでね！", "学習したい教材を選ぼう。", "学習したい教材を選んでください。"),
    game: by("あそびたい ゲームを えらんでね！", "遊びたいゲームを選ぼう。", "遊びたいゲームを選んでください。"),
    record: by("これまでの 点数を 見よう！", "これまでの成績を振り返ろう。", "これまでの成績を確認できます。"),
    home: "家族で 共有する 家計簿と 買い物リスト。",
    settings: "",
  };
  return { title: t, sub: sub[tab.value] ?? "" };
});

onMounted(async () => {
  try {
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
    <div v-if="home" class="hero">
      <h1><Icon :n="TAB_ICONS[tab] ?? 'home'" />{{ heroText.title }}</h1>
      <p v-if="heroText.sub">{{ heroText.sub }}</p>
    </div>

    <div v-if="tab !== 'settings'" class="cards">
      <RouterLink v-for="a in items" :key="a.key" :to="`/a/${a.key}`" class="card" :class="`sec-${a.section}`">
        <span v-if="a.tag === 'AI'" class="tag ai"><Icon n="spark" />{{ by("AIつき", "AI搭載") }}</span>
        <span v-else-if="a.tag" class="tag">{{ a.tag }}</span>
        <span class="emoji"><Icon :n="a.icon" /></span>
        <h3>{{ a.title }}</h3>
        <p>{{ a.desc }}</p>
        <span class="open"><Icon n="play" />{{ by("あそぶ", "ひらく", "開く") }}</span>
      </RouterLink>
    </div>

    <div v-else-if="me" class="box settings">
      <div class="who">
        <span class="avatar" :style="{ background: avatarColor(me.id, me.color) }"><Icon :n="me.icon" /></span>
        <div>
          <b>{{ me.name }}</b> さん
          <div class="muted">{{ state.session?.family.name }}<template v-for="r in state.session?.roles" :key="r">・{{ r }}</template></div>
        </div>
      </div>
      <button class="btn wide" @click="switchUser"><Icon n="users" />{{ by("ほかの 人に かわる", "利用者を切り替える") }}</button>
      <button class="btn wide" @click="logout"><Icon n="lock" />この 端末から ログアウト</button>
      <p class="muted">名前・アイコン・PIN などの 設定は、これから ここに ふえます。</p>
    </div>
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
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); gap: .9rem; }
.card {
  position: relative; display: flex; flex-direction: column; text-decoration: none;
  border-radius: var(--radius); padding: 1.1rem 1.1rem .9rem; border: 1px solid var(--line); background: #fff;
  box-shadow: var(--shadow); transition: transform .1s ease, box-shadow .15s ease;
}
.card:hover { transform: translateY(-3px); box-shadow: 0 8px 20px rgba(120, 80, 60, .18); }
.card .emoji {
  width: 3rem; height: 3rem; border-radius: 14px; display: grid; place-items: center;
  background: linear-gradient(135deg, #f3e9ff, #ffe9f1); color: var(--purple);
}
.card.sec-game .emoji { background: linear-gradient(135deg, #fff0e0, #ffe7c7); color: #d0661f; }
.card.sec-record .emoji { background: linear-gradient(135deg, #e2f6ef, #d6f0f0); color: #2f8f80; }
.card.sec-home .emoji { background: linear-gradient(135deg, #e5efff, #dcecf7); color: #3f6fc6; }
.card .emoji .ic { width: 1.7rem; height: 1.7rem; }
.card h3 { margin: .55rem 0 .2rem; font-size: 1.15rem; }
.card p { margin: 0 0 .7rem; font-size: .9rem; color: var(--ink-soft); flex: 1; }
.card .open { align-self: flex-start; font-weight: 700; color: var(--purple); display: inline-flex; gap: .3em; align-items: center; }
.tag { position: absolute; top: 1rem; right: 1rem; font-size: .72rem; font-weight: 700; padding: .1rem .6rem; border-radius: 99px; background: #ffe9d6; color: #b4531f; }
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
