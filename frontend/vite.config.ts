/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev server on :5173 (matches FRONTEND_ORIGIN in backend .env.example).
// /api is proxied to the FastAPI backend so the browser never needs CORS in dev.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // 테스트는 개발자의 .env.local(실제 Turnstile/Supabase 키)에 의존하면 안 된다 — 비워서 고정한다.
    // (안 그러면 키가 채워진 로컬에선 turnstileEnabled=true가 되어 Capture 버튼 게이팅/위젯 테스트가 깨짐.)
    env: {
      VITE_TURNSTILE_SITE_KEY: "",
      VITE_SUPABASE_URL: "",
      VITE_SUPABASE_ANON_KEY: "",
      VITE_API_BASE_URL: "",
    },
  },
});
