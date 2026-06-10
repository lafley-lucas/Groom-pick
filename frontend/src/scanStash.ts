// 카카오 로그인 리다이렉트 왕복 동안 분석 결과(ScanResponse)를 잠깐 보관한다.
// ⚠️ 사진은 절대 담지 않는다(#9 — ScanResponse엔 이미지 필드가 없고 점수/밴드/추천만 있다).
// 같은 탭 sessionStorage라 OAuth 왕복(다른 출처로 갔다 와도)에 유지되고, 탭을 닫으면 사라진다.
import type { ScanResponse } from "./api";

const KEY = "groompick_pending_scan";

export function stashScan(scan: ScanResponse): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(scan));
  } catch {
    /* best-effort — 보관 실패는 로그인 흐름을 막지 않는다 */
  }
}

/** 보관해둔 결과를 꺼내고(있으면) 즉시 비운다. 없으면 null. */
export function popScan(): ScanResponse | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    return JSON.parse(raw) as ScanResponse;
  } catch {
    return null;
  }
}
