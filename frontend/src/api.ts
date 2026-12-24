// サーバー（FastAPI）との やりとり。ログインの しるしは HttpOnly の クッキー（JavaScript からは 読めない）
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "x-kyouzai": "1", ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (data as { detail?: unknown }).detail;
    throw new ApiError(res.status, typeof d === "string" ? d : "うまく いかなかったよ。もう一度 ためしてね。");
  }
  return data as T;
}

export type Profile = { id: string; name: string; icon: string; color: string; kind: string; pin: boolean };
export type SessionInfo = { family: { name: string }; profile: Profile | null; roles: string[]; profiles: Profile[] };
export type AppItem = { key: string; icon: string; title: string; desc: string; section: string; tag: string; kbd?: string };
export type HomeInfo = { band: "小" | "中" | "高"; sections: { key: string; title: string }[]; apps: AppItem[];
  progress?: { today: number; streak: number } };

export type Device = { id: string; name: string; last: number; since: number; current: boolean };

export type Member = { id: string; name: string; kind: string; birthday: string; grade: string; age: number | null; pin: boolean;
  state: string; admin: boolean; sysadmin: boolean; me: boolean; icon: string; color: string };
export type FamilyInfo = { family: { name: string; login_id: string }; admin: boolean; sysadmin: boolean; needsPin: boolean; members: Member[] };
export type Invite = { id: string; code: string; state: string; expires: number; created: number; by: string; family: string };
export type MemberForm = { name: string; kind: string; birthday: string; grade: string; pin: string };

export const api = {
  session: () => call<SessionInfo>("GET", "/api/session"),
  login: (login_id: string, password: string) => call<{ ok: true }>("POST", "/api/login", { login_id, password }),
  logout: () => call<{ ok: true }>("POST", "/api/logout"),
  pick: (profile_id: string, pin = "") => call<{ ok: true }>("POST", "/api/profile", { profile_id, pin }),
  leave: () => call<{ ok: true }>("DELETE", "/api/profile"),
  home: () => call<HomeInfo>("GET", "/api/home"),
  devices: () => call<{ devices: Device[] }>("GET", "/api/devices"),
  revoke: (id: string) => call<{ ok: true; self: boolean }>("POST", "/api/devices/revoke", { id }),
  revokeOthers: () => call<{ ok: true }>("POST", "/api/devices/revoke-others"),
  password: (old: string, next: string) => call<{ ok: true }>("POST", "/api/password", { old, new: next }),
  // 招待と 新規登録
  invites: () => call<{ invites: Invite[]; days: number }>("GET", "/api/invites"),
  createInvite: (days: number) => call<{ code: string; expires: number }>("POST", "/api/invites", { days }),
  revokeInvite: (id: string) => call<{ ok: true }>("POST", "/api/invites/revoke", { id }),
  checkInvite: (code: string) => call<{ ok: true; expires: number }>("POST", "/api/register/check", { code }),
  register: (b: { code: string; family_name: string; login_id: string; password: string; adult_name: string }) =>
    call<{ ok: true }>("POST", "/api/register", b),
  // 家族メンバー
  family: () => call<FamilyInfo>("GET", "/api/family"),
  addMember: (m: MemberForm) => call<{ ok: true; member: Member }>("POST", "/api/members", m),
  editMember: (id: string, m: Partial<MemberForm>) => call<{ ok: true; member: Member }>("PATCH", `/api/members/${encodeURIComponent(id)}`, m),
  memberState: (id: string, active: boolean) => call<{ ok: true }>("POST", `/api/members/${encodeURIComponent(id)}/state`, { active }),
  memberPin: (id: string, pin: string) => call<{ ok: true }>("POST", `/api/members/${encodeURIComponent(id)}/pin`, { pin }),
  memberAdmin: (id: string, on: boolean) => call<{ ok: true }>("POST", `/api/members/${encodeURIComponent(id)}/admin`, { on }),
  myPin: (old: string, next: string) => call<{ ok: true }>("POST", "/api/me/pin", { old, new: next }),
  loginId: (password: string, login_id: string) => call<{ ok: true; login_id: string }>("POST", "/api/family/login-id", { password, login_id }),
  googleEnabled: () => call<{ enabled: boolean }>("GET", "/api/auth/google/enabled"),
  googleStatus: () => call<{ enabled: boolean; linked: { id: string; email: string; since: number }[] }>("GET", "/api/auth/google/status"),
  googleUnlink: (id: string, password: string, pin: string) => call<{ ok: true }>("POST", "/api/auth/google/unlink", { id, password, pin }),
  familyName: (name: string) => call<{ ok: true }>("POST", "/api/family/name", { name }),
};
