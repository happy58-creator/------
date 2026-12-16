<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import Icon from "../Icon.vue";
import { api, ApiError, type Profile } from "../api";
import { avatarColor, safeNext, state } from "../state";

const route = useRoute();
const router = useRouter();
const profiles = computed(() => state.session?.profiles ?? []);
const asking = ref<Profile | null>(null);   // PIN を 聞いて いる 人
const pin = ref("");
const error = ref("");
const busy = ref(false);

async function go(p: Profile, code = "") {
  busy.value = true;
  error.value = "";
  try {
    await api.pick(p.id, code);
    await router.replace(safeNext(route.query.next));
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : "つながらなかったよ。";
    pin.value = "";
  } finally {
    busy.value = false;
  }
}

function choose(p: Profile) {
  if (busy.value) return;
  if (p.pin) {
    asking.value = p;
    pin.value = "";
    error.value = "";
  } else {
    go(p);
  }
}

function press(d: string) {
  if (busy.value || !asking.value) return;
  if (d === "del") { pin.value = pin.value.slice(0, -1); return; }
  if (pin.value.length >= 4) return;
  pin.value += d;
  if (pin.value.length === 4) go(asking.value, pin.value);
}

function onKey(e: KeyboardEvent) {
  if (!asking.value) return;
  if (/^[0-9]$/.test(e.key)) press(e.key);
  else if (e.key === "Backspace") press("del");
  else if (e.key === "Escape") asking.value = null;
}

onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));

async function logout() {
  await api.logout().catch(() => {});
  state.session = null;
  router.replace("/login");
}
</script>

<template>
  <main class="page">
    <div class="hero">
      <h1>だれが つかう？</h1>
      <p>{{ state.session?.family.name }}</p>
    </div>
    <div v-if="error && !asking" class="err" role="alert">{{ error }}</div>
    <div class="people">
      <button v-for="p in profiles" :key="p.id" class="person" :disabled="busy" @click="choose(p)">
        <span class="avatar" :style="{ background: avatarColor(p.id, p.color) }"><Icon :n="p.icon" /></span>
        <span class="name">{{ p.name }}</span>
        <span v-if="p.pin" class="lock"><Icon n="lock" /></span>
      </button>
    </div>
    <p class="center"><button class="btn small" @click="logout"><Icon n="back" />この 端末から ログアウト</button></p>

    <div v-if="asking" class="sheet" @click.self="asking = null">
      <div class="pad box" role="dialog" aria-label="PIN を 入れる">
        <span class="avatar" :style="{ background: avatarColor(asking.id, asking.color) }"><Icon :n="asking.icon" /></span>
        <h2>{{ asking.name }} の PIN</h2>
        <div class="dots" :class="{ shake: error }">
          <i v-for="i in 4" :key="i" :class="{ on: pin.length >= i }" />
        </div>
        <div v-if="error" class="err">{{ error }}</div>
        <div class="keys">
          <button v-for="d in ['1','2','3','4','5','6','7','8','9']" :key="d" @click="press(d)">{{ d }}</button>
          <button class="ghost" @click="asking = null">やめる</button>
          <button @click="press('0')">0</button>
          <button class="ghost" aria-label="1つ けす" @click="press('del')"><Icon n="back" /></button>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.people { display: grid; grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr)); gap: 1rem; margin-bottom: 2rem; }
.person {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: .6rem;
  padding: 1.2rem .5rem 1rem; border-radius: var(--radius); border: 1px solid var(--line); background: #fff;
  box-shadow: var(--shadow); cursor: pointer; transition: transform .1s ease;
}
.person:hover { transform: translateY(-3px); }
.person:active { transform: scale(.97); }
.name { font-weight: 900; font-size: 1.1rem; }
.lock { position: absolute; top: .6rem; right: .7rem; color: var(--ink-soft); }
.sheet { position: fixed; inset: 0; background: rgba(40, 20, 50, .45); display: grid; place-items: center; padding: 1rem; z-index: 10; }
.pad { width: min(22rem, 100%); display: flex; flex-direction: column; align-items: center; gap: .8rem; }
.pad h2 { margin: 0; font-size: 1.2rem; }
.dots { display: flex; gap: .9rem; margin: .3rem 0; }
.dots i { width: .95rem; height: .95rem; border-radius: 50%; border: 2px solid var(--purple); }
.dots i.on { background: var(--purple); }
.dots.shake { animation: shake .3s; }
@keyframes shake { 25% { transform: translateX(-6px); } 75% { transform: translateX(6px); } }
.keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: .6rem; width: 100%; }
.keys button {
  min-height: 3.6rem; border-radius: 1rem; border: 1px solid var(--line); background: #fbf7ff;
  font-size: 1.4rem; font-weight: 700; cursor: pointer;
}
.keys button:active { background: #efe3fa; }
.keys .ghost { background: transparent; font-size: .95rem; border-color: transparent; }
.pad .err { width: 100%; text-align: center; margin: 0; }
</style>
