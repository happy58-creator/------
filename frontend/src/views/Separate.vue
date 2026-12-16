<script setup lang="ts">
// 家計簿・買い物：教材とは 別の アプリ。教材への リンクや ログインは ここに 置かない
import { computed } from "vue";
const props = defineProps<{ app: "kakeibo" | "kaimono" }>();
const name = computed(() => (props.app === "kakeibo" ? "家計簿" : "買い物"));
</script>

<template>
  <main class="sep" :class="app">
    <img :src="`/icons/${app}-180.png`" alt="">
    <h1>{{ name }}</h1>
    <p>じゅんび中です。もうすぐ 使えるように なります。</p>
    <p class="hint">この 画面で「ホーム画面に 追加」すると、「{{ name }}」の アイコンが できます。</p>
  </main>
</template>

<style scoped>
.sep { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .4rem; padding: 2rem; text-align: center; }
.sep.kakeibo { background: #dcf3ec; }
.sep.kaimono { background: #fde4dc; }
img { width: 7rem; height: 7rem; border-radius: 1.6rem; box-shadow: 0 8px 18px rgba(139, 90, 82, .2); }
h1 { margin: .8rem 0 0; color: #8b5a52; }
p { margin: .2rem 0; color: #6b5d68; }
.hint { font-size: .85rem; margin-top: 1rem; }
</style>
