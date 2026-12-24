<script setup lang="ts">
// 登録した あとの 初期設定：① あなたの PIN ② 子ども（家族の メンバー）を 足す。あとから 設定の 画面でも 変えられる
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import Icon from "../Icon.vue";
import { api, ApiError, type FamilyInfo } from "../api";
import { state } from "../state";

const router = useRouter();
const info = ref<FamilyInfo | null>(null);
const error = ref("");
const busy = ref(false);
const pin = ref({ a: "", b: "" });
const kid = ref({ name: "", birthday: "", grade: "" });
const step = computed(() => (info.value?.needsPin ? 1 : 2));
const kids = computed(() => (info.value?.members ?? []).filter((m) => m.kind === "子ども"));

async function load() {
  try { info.value = await api.family(); }
  catch (e) { error.value = e instanceof ApiError ? e.message : "読みこめませんでした。"; }
}
onMounted(load);

async function savePin() {
  error.value = "";
  if (!/^\d{4}$/.test(pin.value.a)) { error.value = "PIN は 4けたの 数字に してね。"; return; }
  if (pin.value.a !== pin.value.b) { error.value = "PIN が 2回とも 同じに なって いません。"; return; }
  busy.value = true;
  try { await api.myPin("", pin.value.a); pin.value = { a: "", b: "" }; await load(); }
  catch (e) { error.value = e instanceof ApiError ? e.message : "うまく いきませんでした。"; }
  busy.value = false;
}

async function addKid() {
  error.value = "";
  busy.value = true;
  try {
    await api.addMember({ name: kid.value.name, kind: "子ども", birthday: kid.value.birthday, grade: kid.value.grade, pin: "" });
    kid.value = { name: "", birthday: "", grade: "" };
    await load();
  } catch (e) { error.value = e instanceof ApiError ? e.message : "うまく いきませんでした。"; }
  busy.value = false;
}

async function done() {
  state.session = await api.session().catch(() => state.session);
  router.replace("/");
}
</script>

<template>
  <main class="page narrow">
    <div class="hero">
      <h1><Icon n="sliders" />はじめの 設定</h1>
      <p v-if="info">「{{ info.family.name }}」を 作りました。あと 少しで 使えます。</p>
    </div>
    <div v-if="error" class="err" role="alert">{{ error }}</div>

    <form v-if="info && step === 1" class="box" @submit.prevent="savePin">
      <h2>① あなたの PIN（4けたの 数字）</h2>
      <p class="muted">「だれが使う？」で あなたを えらぶ ときに 入れます。子どもが おうちの人の 画面（設定など）に 入らない ための ものです。</p>
      <label class="field"><span>PIN</span><input v-model="pin.a" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
      <label class="field"><span>PIN（もう一度）</span><input v-model="pin.b" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
      <button class="btn primary wide" :disabled="busy">PIN を 決める</button>
    </form>

    <template v-if="info && step === 2">
      <div class="box">
        <h2>② 子どもを 足す</h2>
        <p class="muted">子どもは 家族の 中の メンバーです（ID・パスワードは いりません）。誕生日を 入れると、年れいに 合った 問題や 言葉に なります。</p>
        <ul v-if="kids.length" class="kids">
          <li v-for="m in kids" :key="m.id"><Icon n="smile" /><b>{{ m.name }}</b><span class="muted">{{ m.age != null ? m.age + "さい" : "" }}{{ m.grade ? "・" + m.grade : "" }}</span></li>
        </ul>
        <form @submit.prevent="addKid">
          <label class="field"><span>名前</span><input v-model="kid.name" maxlength="30" required></label>
          <label class="field"><span>誕生日</span><input v-model="kid.birthday" type="date"></label>
          <label class="field"><span>学年（なくても よい）</span><input v-model="kid.grade" maxlength="16" placeholder="例：小3"></label>
          <button class="btn wide" :disabled="busy || !kid.name.trim()"><Icon n="users" />この 子を 足す</button>
        </form>
      </div>
      <p class="muted center">大人を 足す・名前や PIN を 変える などは、あとから ホームの「設定」で できます。</p>
      <button class="btn primary wide" @click="done">はじめる</button>
    </template>
  </main>
</template>

<style scoped>
.narrow { max-width: 480px; padding-top: 1.5rem; }
.box { margin-bottom: 1rem; }
h2 { font-size: 1.05rem; margin: 0 0 .4rem; color: var(--purple-deep); }
.kids { list-style: none; padding: 0; margin: .6rem 0 1rem; display: flex; flex-direction: column; gap: .4rem; }
.kids li { display: flex; align-items: center; gap: .5rem; padding: .5rem .7rem; border: 1px solid var(--line); border-radius: .8rem; background: #fff; }
</style>
