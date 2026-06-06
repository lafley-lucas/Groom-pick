// Supabase 클라이언트 (Phase 2 카카오 로그인). 프론트는 공개 anon 키만 쓴다(A4: service_role 금지).
// 키(VITE_SUPABASE_*)가 없으면 null — 로그인 버튼이 '준비중'으로 폴백해 설정 전에도 앱이 안 깨진다.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && anon ? createClient(url, anon) : null;
