<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import Icon from "../Icon.vue";
import { api, ApiError } from "../api";
import { safeNext } from "../state";

const route = useRoute();
const router = useRouter();
const loginId = ref("");
const password = ref("");
const error = ref(typeof route.query.g === "string" ? route.query.g : "");   // Google ログインから もどって きた ときの 知らせ
const busy = ref(false);
const google = ref(false);
onMounted(async () => { google.value = (await api.googleEnabled().catch(() => ({ enabled: false }))).enabled; });
// 同じ ブラウザの 中で Google へ（ホーム画面の アプリでも ログインが のこる）
const googleLogin = () => { location.href = "/api/auth/google/start"; };

async function submit() {
  if (busy.value) return;
  error.value = "";
  busy.value = true;
  try {
    await api.login(loginId.value, password.value);
    password.value = "";
    await router.replace({ path: "/who", query: route.query.next ? { next: safeNext(route.query.next) } : {} });
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : "つながらなかったよ。もう一度 ためしてね。";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="page narrow">
    <div class="hero">
      <h1><Icon n="home" />きょうざい</h1>
      <p>家族の ログインID と パスワードを 入れてね</p>
    </div>
    <form class="box" @submit.prevent="submit">
      <div v-if="error" class="err" role="alert">{{ error }}</div>
      <label class="field">
        <span>ログインID</span>
        <input v-model="loginId" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      </label>
      <label class="field">
        <span>パスワード</span>
        <input v-model="password" type="password" autocomplete="current-password" required>
      </label>
      <button class="btn primary wide" :disabled="busy">{{ busy ? "たしかめています…" : "ログイン" }}</button>
      <p class="muted center">この 端末は 30日間 ログインした ままに なります。</p>
      <template v-if="google">
        <div class="or"><span>または</span></div>
        <button type="button" class="btn wide" @click="googleLogin">Google で ログイン</button>
        <p class="muted center">設定の 画面で Google を つないだ 家族だけ 使えます。</p>
      </template>
    </form>
    <p class="center reg"><RouterLink to="/register">招待コードを もらった 方の 新規登録は こちら</RouterLink></p>
  </main>
</template>

<style scoped>
.narrow { max-width: 440px; padding-top: 2rem; }
.reg { margin-top: 1.2rem; font-weight: 700; }
.or { display: flex; align-items: center; gap: .6rem; color: var(--ink-soft); font-size: .85rem; margin: 1rem 0 .8rem; }
.or::before, .or::after { content: ""; flex: 1; border-top: 1px solid var(--line); }
.reg a { color: var(--purple-deep); }
</style>
