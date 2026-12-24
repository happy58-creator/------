<script setup lang="ts">
// 新規登録（招待コードが ある 家族だけ）。登録するのは おうちの人（保護者）。子どもは あとで 家族の 中の メンバーとして 足す
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import Icon from "../Icon.vue";
import { api, ApiError } from "../api";

const route = useRoute();
const router = useRouter();
const f = ref({ code: typeof route.query.code === "string" ? route.query.code : "", family_name: "", login_id: "", password: "", again: "", adult_name: "" });
const codeOk = ref<null | boolean>(null);
const error = ref("");
const busy = ref(false);

async function checkCode() {
  const c = f.value.code.trim();
  codeOk.value = null;
  if (!c) return;
  try { await api.checkInvite(c); codeOk.value = true; error.value = ""; }
  catch (e) { codeOk.value = false; error.value = e instanceof ApiError ? e.message : "つながらなかったよ。"; }
}
onMounted(() => { if (f.value.code) checkCode(); });

async function submit() {
  if (busy.value) return;
  error.value = "";
  const v = f.value;
  if (v.password.length < 8) { error.value = "パスワードは 8文字以上に してね。"; return; }
  if (v.password !== v.again) { error.value = "パスワードが 2回とも 同じに なって いません。"; return; }
  busy.value = true;
  try {
    await api.register({ code: v.code.trim(), family_name: v.family_name, login_id: v.login_id, password: v.password, adult_name: v.adult_name });
    v.password = v.again = "";
    await router.replace("/setup");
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
      <h1><Icon n="home" />新規登録</h1>
      <p>おうちの人（保護者）が 家族の アカウントを 作ります。子どもは このあと 家族の メンバーとして 足します（子どもに ID・パスワードは いりません）。</p>
    </div>
    <form class="box" @submit.prevent="submit">
      <div v-if="error" class="err" role="alert">{{ error }}</div>
      <label class="field">
        <span>招待コード</span>
        <input v-model="f.code" autocapitalize="none" spellcheck="false" autocomplete="off" required @change="checkCode">
        <small v-if="codeOk" class="ok">✓ 使える 招待コードです</small>
      </label>
      <label class="field">
        <span>家族の 名前（例：野上家）</span>
        <input v-model="f.family_name" maxlength="50" required>
      </label>
      <label class="field">
        <span>ログインID（半角の 英小文字・数字・. _ -、3〜32文字）</span>
        <input v-model="f.login_id" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="32" required>
        <small class="muted">家族みんなで 使う ID です。ほかの 家族と 同じ ID は 使えません。</small>
      </label>
      <label class="field">
        <span>パスワード（8文字以上）</span>
        <input v-model="f.password" type="password" autocomplete="new-password" required>
      </label>
      <label class="field">
        <span>パスワード（もう一度）</span>
        <input v-model="f.again" type="password" autocomplete="new-password" required>
      </label>
      <label class="field">
        <span>あなた（おうちの人）の 名前</span>
        <input v-model="f.adult_name" maxlength="30" required>
        <small class="muted">家族の 管理者に なります。つぎの 画面で 4けたの PIN を 決めます。</small>
      </label>
      <button class="btn primary wide" :disabled="busy || codeOk === false">{{ busy ? "登録しています…" : "登録する" }}</button>
      <p class="muted center">登録すると、この 端末は そのまま ログインした 状態に なります。</p>
    </form>
    <p class="center back"><RouterLink to="/login">ログイン画面に もどる</RouterLink></p>
  </main>
</template>

<style scoped>
.narrow { max-width: 460px; padding-top: 1.5rem; }
.field small { display: block; margin-top: .3rem; }
.ok { color: #1f6b3d; font-weight: 700; }
.back { margin-top: 1rem; font-weight: 700; }
.back a { color: var(--purple-deep); }
</style>
