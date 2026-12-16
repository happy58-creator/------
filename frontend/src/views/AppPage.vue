<script setup lang="ts">
// アプリの 入口。ひっこしが 終わるまでは「ひっこし中」と 出す（Streamlit 版は 止めた）。
// この URL（/a/〇〇）で ホーム画面に 追加すると、アプリごとの アイコンに なる（サーバーが 入れる）
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import Icon from "../Icon.vue";
import { api, type AppItem } from "../api";

const route = useRoute();
const app = ref<AppItem | null>(null);
const missing = ref(false);
const key = computed(() => String(route.params.key ?? ""));
// ホーム画面アイコンは 3つ（教材・家計簿・買い物）
const homeIcon = computed(() => (key.value === "kakeibo" || key.value === "kaimono" ? key.value : "kyouzai"));
const homeName = computed(() => ({ kakeibo: "家計簿", kaimono: "買い物" } as Record<string, string>)[homeIcon.value] ?? "教材");

onMounted(async () => {
  const h = await api.home();
  app.value = h.apps.find((a) => a.key === key.value) ?? null;
  missing.value = !app.value;
});
</script>

<template>
  <main class="page narrow">
    <RouterLink to="/" class="btn small back"><Icon n="home" />ホームに もどる</RouterLink>
    <div v-if="app" class="box center">
      <img class="appicon" :src="`/icons/${homeIcon}-180.png`" alt="">
      <h1>{{ app.title }}</h1>
      <p class="muted">この アプリは いま 新しい 版へ ひっこし中です。もうすぐ 使えるように なります。</p>
      <RouterLink class="btn primary wide" to="/"><Icon n="home" />ホームに もどる</RouterLink>
      <p class="muted hint"><Icon n="info" />この 画面で「ホーム画面に 追加」すると、「{{ homeName }}」の アイコンが できます。</p>
    </div>
    <div v-else-if="missing" class="box center">
      <p>この アプリは ここでは 使えないよ。</p>
    </div>
  </main>
</template>

<style scoped>
.narrow { max-width: 440px; padding-top: 1.2rem; }
.back { margin-bottom: 1rem; }
.appicon { width: 6rem; height: 6rem; border-radius: 1.4rem; box-shadow: 0 8px 18px rgba(84, 43, 105, .25); }
h1 { margin: .8rem 0 .4rem; color: var(--purple-deep); }
.hint { margin-top: 1rem; }
</style>
