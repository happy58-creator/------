import { reactive } from "vue";
import type { SessionInfo } from "./api";

export const state = reactive<{ session: SessionInfo | null }>({ session: null });

// 行き先（?next=）は 自分の サイトの 中だけ
export function safeNext(q: unknown): string {
  const s = typeof q === "string" ? q : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
}

export const AVATAR_COLORS = ["#7b3fa1", "#e06c9f", "#e8743b", "#2f8f80", "#3f6fc6", "#b0569f", "#c9932c"];
export function avatarColor(id: string, color: string): string {
  if (color) return color;
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
