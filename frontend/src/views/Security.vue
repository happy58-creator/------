<script setup lang="ts">
// 大人だけ：家族の ログイン中の 端末（なくした スマホを 取り消す）と、家族の パスワードの 変更
import { onMounted, ref } from "vue";
import Icon from "../Icon.vue";
import { api, ApiError, type Device } from "../api";

const emit = defineEmits<{ gone: [] }>();
const list = ref<Device[]>([]);
const msg = ref("");
const err = ref("");
const busy = ref(false);
const pw = ref({ old: "", next: "", again: "" });
const openPw = ref(false);
const all = ref(false);
const SHOW = 5;

async function load() {
  try { list.value = (await api.devices()).devices; } catch { err.value = "端末の 一覧を 読みこめませんでした。"; }
}
onMounted(load);

const ago = (t: number) => {
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 3600) return "1時間以内";
  if (s < 86400) return `${Math.floor(s / 3600)}時間前`;
  return `${Math.floor(s / 86400)}日前`;
};
const day = (t: number) => { const d = new Date(t * 1000); return `${d.getMonth() + 1}/${d.getDate()}`; };

async function revoke(d: Device) {
  const q = d.current ? "この 端末から ログアウトします。よろしいですか？" : `「${d.name}」（最後に 使ったのは ${ago(d.last)}）を ログアウトさせます。よろしいですか？`;
  if (!confirm(q)) return;
  busy.value = true; err.value = ""; msg.value = "";
  try {
    const r = await api.revoke(d.id);
    if (r.self) { emit("gone"); return; }
    msg.value = `「${d.name}」を ログアウトさせました。`;
    await load();
  } catch (e) { err.value = e instanceof ApiError ? e.message : "うまく いきませんでした。"; }
  busy.value = false;
}

async function revokeOthers() {
  if (!confirm(`この 端末 以外の ${list.value.length - 1}台を ぜんぶ ログアウトさせます。よろしいですか？`)) return;
  busy.value = true; err.value = ""; msg.value = "";
  try { await api.revokeOthers(); msg.value = "この 端末 以外を ログアウトさせました。"; await load(); }
  catch (e) { err.value = e instanceof ApiError ? e.message : "うまく いきませんでした。"; }
  busy.value = false;
}

async function changePw() {
  err.value = ""; msg.value = "";
  if (pw.value.next.length < 8) { err.value = "新しい パスワードは 8文字以上に してください。"; return; }
  if (pw.value.next !== pw.value.again) { err.value = "新しい パスワードが 2回とも 同じに なって いません。"; return; }
  if (!confirm("パスワードを かえると、この 端末 以外は ぜんぶ ログアウトします（スマホの 通知も 設定しなおしに なります）。かえますか？")) return;
  busy.value = true;
  try {
    await api.password(pw.value.old, pw.value.next);
    pw.value = { old: "", next: "", again: "" }; openPw.value = false;
    msg.value = "パスワードを かえました。ほかの 端末は 新しい パスワードで 入りなおしてください。";
    await load();
  } catch (e) { err.value = e instanceof ApiError ? e.message : "うまく いきませんでした。"; }
  busy.value = false;
}
</script>

<template>
  <div class="box sec">
    <h2><Icon n="lock" />家族の ログインと 端末</h2>
    <div v-if="err" class="err">{{ err }}</div>
    <div v-if="msg" class="ok">{{ msg }}</div>
    <p class="muted">この 家族で ログインして いる 端末です。なくした スマホや、もう 使わない 端末は「ログアウト」で 締め出せます。</p>
    <ul class="devs">
      <li v-for="d in (all ? list : list.slice(0, SHOW))" :key="d.id">
        <div class="grow"><b>{{ d.name }}</b><span v-if="d.current" class="now">この 端末</span>
          <small>最後に 使った：{{ ago(d.last) }}・{{ day(d.since) }}から</small></div>
        <button class="btn small" :disabled="busy" @click="revoke(d)">ログアウト</button>
      </li>
    </ul>
    <button v-if="list.length > SHOW && !all" class="btn small" @click="all = true">ぜんぶ 見る（{{ list.length }}台）</button>
    <button v-if="list.length > 1" class="btn wide" :disabled="busy" @click="revokeOthers"><Icon n="lock" />この 端末 以外を ぜんぶ ログアウト</button>
    <button v-if="!openPw" class="btn wide" @click="openPw = true"><Icon n="lock" />家族の パスワードを かえる</button>
    <form v-else class="pw" @submit.prevent="changePw">
      <label class="field"><span>いまの パスワード</span><input v-model="pw.old" type="password" autocomplete="current-password" required></label>
      <label class="field"><span>新しい パスワード（8文字以上）</span><input v-model="pw.next" type="password" autocomplete="new-password" required></label>
      <label class="field"><span>新しい パスワード（もう一度）</span><input v-model="pw.again" type="password" autocomplete="new-password" required></label>
      <p class="muted">かえると、この 端末 以外は ぜんぶ ログアウトします。</p>
      <div class="row"><button type="button" class="btn" @click="openPw = false">やめる</button><button class="btn primary" :disabled="busy">かえる</button></div>
    </form>
  </div>
</template>

<style scoped>
.sec { display: flex; flex-direction: column; gap: .7rem; max-width: 30rem; margin: 1rem auto 0; }
h2 { font-size: 1rem; margin: 0; color: var(--purple-deep); display: flex; align-items: center; gap: .35em; }
.muted { margin: 0; font-size: .85rem; }
.ok { background: #e6f6ec; color: #1f6b3d; border-radius: .8rem; padding: .6rem .9rem; font-weight: 700; }
.devs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .4rem; }
.devs li { display: flex; align-items: center; gap: .6rem; padding: .55rem .7rem; border: 1px solid var(--line); border-radius: .8rem; background: #fff; }
.grow { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: .1rem .5rem; }
.grow small { width: 100%; color: var(--ink-soft); font-size: .78rem; }
.now { font-size: .72rem; font-weight: 800; padding: .05rem .5rem; border-radius: 99px; background: #e6e3ff; color: #4a3fb0; }
.row { display: flex; gap: .6rem; justify-content: flex-end; }
</style>
