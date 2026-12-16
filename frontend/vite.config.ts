import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// 開発中（npm run dev）は /api と アイコンを FastAPI（8000番）へ まわす
export default defineConfig({
  plugins: [vue()],
  server: { proxy: { "/api": "http://127.0.0.1:8000", "/manifest": "http://127.0.0.1:8000" } },
  build: { outDir: "dist", emptyOutDir: true },
});
