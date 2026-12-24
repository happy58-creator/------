import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import { api, ApiError } from "./api";
import { state } from "./state";
import "./style.css";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: () => import("./views/Login.vue"), meta: { open: true } },
    { path: "/register", component: () => import("./views/Register.vue"), meta: { open: true } },
    { path: "/setup", component: () => import("./views/Setup.vue") },
    { path: "/who", component: () => import("./views/Who.vue"), meta: { noProfile: true } },
    { path: "/", component: () => import("./views/Home.vue") },
    { path: "/a/:key", component: () => import("./views/AppPage.vue") },
    // 家計簿・買い物は 教材とは 別の アプリ（教材の ログインを 通らない）
    { path: "/kakeibo/:rest(.*)*", component: () => import("./views/Separate.vue"), props: { app: "kakeibo" }, meta: { open: true } },
    { path: "/kaimono/:rest(.*)*", component: () => import("./views/Separate.vue"), props: { app: "kaimono" }, meta: { open: true } },
    { path: "/:rest(.*)*", redirect: "/" },
  ],
});

// どの 画面も、ログイン → だれが使う？ → 行きたい 画面 の じゅん
router.beforeEach(async (to) => {
  if (to.meta.open) return true;
  try {
    state.session = await api.session();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return { path: "/login", query: to.fullPath !== "/" ? { next: to.fullPath } : {} };
    throw e;
  }
  if (!state.session.profile && !to.meta.noProfile) return { path: "/who", query: to.fullPath !== "/" ? { next: to.fullPath } : {} };
  // 家族の 管理者で PIN が まだ ない 大人は、まず はじめの 設定（PIN）へ。子どもや ほかの 人の 利用は 止めない
  const p = state.session.profile;
  const admin = state.session.roles.some((r) => r === "家族の管理者" || r === "システム管理者");
  if (p && p.kind === "大人" && admin && !p.pin && to.path !== "/setup") return { path: "/setup" };
  return true;
});

createApp(App).use(router).mount("#app");
