<script setup lang="ts">
// 設定：家族の メンバー（追加・編集・停止・PIN・管理者）、自分の PIN、家族の ログインID、招待コード（システム管理者）
import { computed, onMounted, ref } from "vue";
import Icon from "../Icon.vue";
import { api, ApiError, type FamilyInfo, type Invite, type Member } from "../api";

const info = ref<FamilyInfo | null>(null);
const err = ref("");
const msg = ref("");
const busy = ref(false);
const open = ref("");                       // 開いて いる 欄（"add" / "edit:ID" / "pin:ID" / "mypin" / "loginid" / "name"）
const form = ref({ name: "", kind: "子ども", birthday: "", grade: "", pin: "", pin2: "" });
const pw = ref({ old: "", a: "", b: "", password: "", login_id: "" });
const invites = ref<Invite[]>([]);
const days = ref(7);
const newCode = ref("");
const gStatus = ref<{ enabled: boolean; linked: { id: string; email: string; since: number }[] } | null>(null);
const gUnlink = ref({ id: "", password: "", pin: "" });
const props = defineProps<{ notice?: string }>();

const admin = computed(() => !!info.value?.admin);
const members = computed(() => info.value?.members ?? []);

async function load() {
  try {
    info.value = await api.family();
    if (info.value.sysadmin) invites.value = (await api.invites()).invites;
    if (info.value.admin) gStatus.value = await api.googleStatus().catch(() => null);
  } catch (e) { err.value = e instanceof ApiError ? e.message : "読みこめませんでした。"; }
}
onMounted(() => { if (props.notice) msg.value = props.notice; load(); });
const googleLink = () => { location.href = "/api/auth/google/link"; };
const googleUnlink = () => run(() => api.googleUnlink(gUnlink.value.id, gUnlink.value.password, gUnlink.value.pin), "Google の 連携を 外しました。");

async function run(fn: () => Promise<unknown>, ok: string) {
  if (busy.value) return;
  busy.value = true; err.value = ""; msg.value = "";
  try { await fn(); msg.value = ok; open.value = ""; await load(); }
  catch (e) { err.value = e instanceof ApiError ? e.message : "うまく いきませんでした。"; }
  busy.value = false;
}

function toggle(k: string, m?: Member) {
  err.value = ""; msg.value = "";
  if (open.value === k) { open.value = ""; return; }
  open.value = k;
  form.value = { name: m?.name ?? "", kind: m?.kind ?? "子ども", birthday: m?.birthday ?? "", grade: m?.grade ?? "", pin: "", pin2: "" };
  pw.value = { old: "", a: "", b: "", password: "", login_id: info.value?.family.login_id ?? "" };
}

const addMember = () => {
  if (form.value.kind === "大人" && form.value.pin !== form.value.pin2) { err.value = "PIN が 2回とも 同じに なって いません。"; return; }
  run(() => api.addMember({ ...form.value }), `「${form.value.name}」さんを 足しました。`);
};
const editMember = (m: Member) => run(() => api.editMember(m.id, { name: form.value.name, birthday: form.value.birthday, grade: form.value.grade }), "直しました。");
const resetPin = (m: Member) => {
  if (form.value.pin !== form.value.pin2) { err.value = "PIN が 2回とも 同じに なって いません。"; return; }
  run(() => api.memberPin(m.id, form.value.pin), form.value.pin ? `${m.name} さんの PIN を 決めなおしました。` : `${m.name} さんの PIN を はずしました。`);
};
const setState = (m: Member) => {
  const stop = m.state === "使用中";
  if (stop && !confirm(`${m.name} さんを 停止しますか？（記録は のこります。「だれが使う？」に 出なく なります）`)) return;
  run(() => api.memberState(m.id, !stop), stop ? `${m.name} さんを 停止しました。` : `${m.name} さんを 再開しました。`);
};
const setAdmin = (m: Member) => {
  const on = !m.admin;
  if (!confirm(on ? `${m.name} さんを 家族の 管理者に しますか？（メンバーや パスワードを 変えられる ように なります）` : `${m.name} さんを 管理者から はずしますか？`)) return;
  run(() => api.memberAdmin(m.id, on), on ? `${m.name} さんを 管理者に しました。` : `${m.name} さんを 管理者から はずしました。`);
};
const myPin = () => {
  if (pw.value.a !== pw.value.b) { err.value = "新しい PIN が 2回とも 同じに なって いません。"; return; }
  run(() => api.myPin(pw.value.old, pw.value.a), "PIN を かえました。");
};
const loginId = () => run(() => api.loginId(pw.value.password, pw.value.login_id), "ログインID を かえました。つぎから 新しい ID で ログインしてね（成績や セーブは そのまま）。");
const famName = () => run(() => api.familyName(form.value.name), "家族の 名前を かえました。");

// 招待コード（システム管理者だけ）
const link = (code: string) => `${location.origin}/register?code=${encodeURIComponent(code)}`;
async function makeInvite() {
  await run(async () => { newCode.value = (await api.createInvite(days.value)).code; }, "招待コードを 作りました。下の リンクか コードを 相手に 伝えてね。");
}
const revoke = (iv: Invite) => { if (confirm("この 招待を 取り消しますか？")) run(() => api.revokeInvite(iv.id), "取り消しました。"); };
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); msg.value = "コピーしました。"; } catch { msg.value = text; }
}
const day = (t: number) => { const d = new Date(t * 1000); return `${d.getMonth() + 1}/${d.getDate()}`; };
</script>

<template>
  <div v-if="info" class="box fam">
    <h2><Icon n="users" />家族の メンバー</h2>
    <div v-if="err" class="err" role="alert">{{ err }}</div>
    <div v-if="msg" class="ok">{{ msg }}</div>
    <p v-if="!admin" class="muted">メンバーの 追加や 変更は 家族の 管理者が できます。</p>

    <ul class="mem">
      <li v-for="m in members" :key="m.id" :class="{ off: m.state !== '使用中' }">
        <div class="row1">
          <b>{{ m.name }}</b>
          <span class="tag">{{ m.kind }}</span>
          <span v-if="m.admin" class="tag adm">管理者</span>
          <span v-if="m.state !== '使用中'" class="tag stop">停止中</span>
          <span v-if="m.kind === '大人' && !m.pin" class="tag warn">PIN なし</span>
          <span class="muted">{{ m.age != null ? m.age + "さい" : "" }}{{ m.grade ? "・" + m.grade : "" }}{{ m.me ? "（あなた）" : "" }}</span>
        </div>
        <div v-if="admin" class="acts">
          <button class="btn small" @click="toggle('edit:' + m.id, m)">編集</button>
          <button v-if="!m.me" class="btn small" @click="toggle('pin:' + m.id, m)">PIN</button>
          <button v-if="!m.me" class="btn small" @click="setState(m)">{{ m.state === "使用中" ? "停止" : "再開" }}</button>
          <button v-if="m.kind === '大人' && !m.sysadmin && m.state === '使用中'" class="btn small" @click="setAdmin(m)">{{ m.admin ? "管理者を はずす" : "管理者に する" }}</button>
        </div>
        <form v-if="open === 'edit:' + m.id" class="sub" @submit.prevent="editMember(m)">
          <label class="field"><span>名前</span><input v-model="form.name" maxlength="30" required></label>
          <label class="field"><span>誕生日</span><input v-model="form.birthday" type="date"></label>
          <label class="field"><span>学年</span><input v-model="form.grade" maxlength="16"></label>
          <button class="btn primary small" :disabled="busy">保存</button>
        </form>
        <form v-if="open === 'pin:' + m.id" class="sub" @submit.prevent="resetPin(m)">
          <p class="muted">{{ m.kind === "大人" ? "新しい PIN（4けた）を 決めます。" : "4けたの 数字。空に すると PIN なしに なります。" }}</p>
          <label class="field"><span>新しい PIN</span><input v-model="form.pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" :required="m.kind === '大人'"></label>
          <label class="field"><span>もう一度</span><input v-model="form.pin2" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password"></label>
          <button class="btn primary small" :disabled="busy">決める</button>
        </form>
      </li>
    </ul>

    <template v-if="admin">
      <button class="btn wide" @click="toggle('add')"><Icon n="users" />メンバーを 足す</button>
      <form v-if="open === 'add'" class="sub" @submit.prevent="addMember">
        <label class="field"><span>名前</span><input v-model="form.name" maxlength="30" required></label>
        <div class="kind">
          <label><input v-model="form.kind" type="radio" value="子ども"> 子ども</label>
          <label><input v-model="form.kind" type="radio" value="大人"> 大人</label>
        </div>
        <label class="field"><span>誕生日</span><input v-model="form.birthday" type="date"></label>
        <label class="field"><span>学年（なくても よい）</span><input v-model="form.grade" maxlength="16" placeholder="例：小3"></label>
        <template v-if="form.kind === '大人'">
          <label class="field"><span>PIN（4けた・大人は いります）</span><input v-model="form.pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
          <label class="field"><span>PIN（もう一度）</span><input v-model="form.pin2" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
        </template>
        <button class="btn primary wide" :disabled="busy">足す</button>
      </form>
    </template>

    <h2><Icon n="lock" />自分の PIN</h2>
    <p v-if="info.needsPin" class="warnbox">⚠️ あなたの PIN が まだ ありません。子どもが おうちの人の 画面に 入れない ように、PIN を 決めてね。</p>
    <button class="btn wide" @click="toggle('mypin')">{{ info.needsPin ? "自分の PIN を 決める" : "自分の PIN を かえる" }}</button>
    <form v-if="open === 'mypin'" class="sub" @submit.prevent="myPin">
      <label v-if="!info.needsPin" class="field"><span>いまの PIN</span><input v-model="pw.old" type="password" inputmode="numeric" maxlength="4" autocomplete="current-password" required></label>
      <label class="field"><span>新しい PIN</span><input v-model="pw.a" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
      <label class="field"><span>もう一度</span><input v-model="pw.b" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
      <button class="btn primary small" :disabled="busy">かえる</button>
    </form>

    <template v-if="admin">
      <h2><Icon n="home" />家族の アカウント</h2>
      <p class="muted">家族の 名前：<b>{{ info.family.name }}</b>・ログインID：<b>{{ info.family.login_id }}</b></p>
      <div class="acts">
        <button class="btn small" @click="toggle('name', { name: info.family.name } as Member)">家族の 名前を かえる</button>
        <button class="btn small" @click="toggle('loginid')">ログインID を かえる</button>
      </div>
      <form v-if="open === 'name'" class="sub" @submit.prevent="famName">
        <label class="field"><span>家族の 名前</span><input v-model="form.name" maxlength="50" required></label>
        <button class="btn primary small" :disabled="busy">かえる</button>
      </form>
      <form v-if="open === 'loginid'" class="sub" @submit.prevent="loginId">
        <label class="field"><span>新しい ログインID</span><input v-model="pw.login_id" autocapitalize="none" spellcheck="false" maxlength="32" required></label>
        <label class="field"><span>家族の パスワード（かくにん）</span><input v-model="pw.password" type="password" autocomplete="current-password" required></label>
        <p class="muted">成績や セーブは 家族に ひもづいて いるので、そのまま のこります。パスワードは 下の「家族の パスワードを かえる」から。</p>
        <button class="btn primary small" :disabled="busy">かえる</button>
      </form>
    </template>

    <template v-if="admin && gStatus && gStatus.enabled">
      <h2><Icon n="lock" />Google で ログイン</h2>
      <p class="muted">つなぐと、ログイン画面の「Google で ログイン」でも 入れます（ID・パスワードも そのまま 使えます）。1つの Google アカウントは 1つの 家族に だけ つなげます。</p>
      <ul v-if="gStatus.linked.length" class="inv">
        <li v-for="g in gStatus.linked" :key="g.id">
          <span class="tag adm">連携中</span><b>{{ g.email || "（メールなし）" }}</b><span class="muted">{{ day(g.since) }}から</span>
          <button class="btn small" @click="toggle('gun:' + g.id); gUnlink = { id: g.id, password: '', pin: '' }">外す</button>
          <form v-if="open === 'gun:' + g.id" class="sub" style="width:100%" @submit.prevent="googleUnlink">
            <p class="muted">たしかめの ため、家族の パスワード か 自分の PIN の どちらかを 入れてね。</p>
            <label class="field"><span>家族の パスワード</span><input v-model="gUnlink.password" type="password" autocomplete="current-password"></label>
            <label class="field"><span>または 自分の PIN</span><input v-model="gUnlink.pin" type="password" inputmode="numeric" maxlength="4"></label>
            <button class="btn primary small" :disabled="busy">外す</button>
          </form>
        </li>
      </ul>
      <button class="btn wide" @click="googleLink">Google アカウントを つなぐ</button>
    </template>

    <template v-if="info.sysadmin">
      <h2><Icon n="lock" />招待コード（システム管理者だけ）</h2>
      <p class="muted">新しい 家族が 登録する ための コードです。1回だけ 使えて、期限が すぎると 使えなく なります。</p>
      <div class="acts">
        <select v-model.number="days"><option :value="1">1日</option><option :value="3">3日</option><option :value="7">7日</option><option :value="14">14日</option><option :value="30">30日</option></select>
        <button class="btn small" :disabled="busy" @click="makeInvite">招待コードを 作る</button>
      </div>
      <div v-if="newCode" class="newcode">
        <div>コード：<b>{{ newCode }}</b> <button class="btn small" @click="copy(newCode)">コピー</button></div>
        <div class="lnk">{{ link(newCode) }} <button class="btn small" @click="copy(link(newCode))">リンクを コピー</button></div>
      </div>
      <ul class="inv">
        <li v-for="iv in invites" :key="iv.id">
          <span class="tag" :class="{ adm: iv.state === '未使用', stop: iv.state !== '未使用' && iv.state !== '使用済み' }">{{ iv.state }}</span>
          <code>{{ iv.code }}</code>
          <span class="muted">{{ day(iv.created) }}作成・{{ iv.by }}{{ iv.state === "未使用" ? "・" + day(iv.expires) + "まで" : "" }}{{ iv.family ? "・" + iv.family : "" }}</span>
          <button v-if="iv.state === '未使用'" class="btn small" @click="copy(link(iv.code))">リンク</button>
          <button v-if="iv.state === '未使用'" class="btn small" @click="revoke(iv)">取り消す</button>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.fam { display: flex; flex-direction: column; gap: .7rem; max-width: 30rem; margin: 1rem auto 0; }
h2 { font-size: 1rem; margin: .4rem 0 0; color: var(--purple-deep); display: flex; align-items: center; gap: .35em; }
.ok { background: #e6f6ec; color: #1f6b3d; border-radius: .8rem; padding: .6rem .9rem; font-weight: 700; word-break: break-all; }
.mem, .inv { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .45rem; }
.mem li, .inv li { border: 1px solid var(--line); border-radius: .8rem; background: #fff; padding: .55rem .7rem; }
.mem li.off { opacity: .6; }
.row1 { display: flex; flex-wrap: wrap; align-items: baseline; gap: .3rem .45rem; }
.tag { font-size: .72rem; font-weight: 800; padding: .05rem .5rem; border-radius: 99px; background: #eee; color: #555; }
.tag.adm { background: #e6e3ff; color: #4a3fb0; }
.tag.stop { background: #f3e1e1; color: #8a2d2d; }
.tag.warn { background: #fff1d6; color: #8a5a00; }
.acts { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .45rem; align-items: center; }
.sub { margin-top: .6rem; padding: .7rem; border-radius: .8rem; background: #faf8ff; border: 1px dashed #d7d0f2; }
.warnbox { background: #fff4dc; color: #7a5200; border-radius: .8rem; padding: .6rem .9rem; font-weight: 700; margin: 0; }
.kind { display: flex; gap: 1.2rem; margin: 0 0 .8rem; font-weight: 700; }
.newcode { background: #f3f0ff; border-radius: .8rem; padding: .6rem .8rem; display: flex; flex-direction: column; gap: .4rem; word-break: break-all; }
.lnk { font-size: .82rem; }
.inv li { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem .5rem; }
.inv code { font-size: .85rem; }
select { font: inherit; padding: .35rem .5rem; border-radius: .6rem; border: 1px solid var(--line); }
</style>
