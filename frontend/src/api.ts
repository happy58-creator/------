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
};
