<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import Icon from "../Icon.vue";
import { api, ApiError } from "../api";
import { safeNext } from "../state";

const route = useRoute();
const router = useRouter();
const loginId = ref("");
const password = ref("");
const error = ref("");
const busy = ref(false);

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
    </form>
  </main>
</template>

<style scoped>
.narrow { max-width: 440px; padding-top: 2rem; }
</style>
