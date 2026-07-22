// v2 타입 리포트 스태시 — SurveyV2(쓰기/복원)와 TypePicks(읽기)가 공유하는 단일 출처.
// sessionStorage 실패(시크릿 모드 등)는 조용히 무시 — 스태시 없이도 흐름은 동작한다.
import type { SkinReportFull } from "../api";

export const TYPE_REPORT_STASH_KEY = "gp_type_report_v2";

export function stashTypeReport(report: SkinReportFull): void {
  try {
    sessionStorage.setItem(TYPE_REPORT_STASH_KEY, JSON.stringify(report));
  } catch {
    /* noop */
  }
}

// instrumentId를 주면 그 instrument의 리포트일 때만 돌려준다(트랙별 복원용).
export function readStashedTypeReport(instrumentId?: string): SkinReportFull | null {
  try {
    const raw = sessionStorage.getItem(TYPE_REPORT_STASH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SkinReportFull;
    if (instrumentId && parsed.instrument_id !== instrumentId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearStashedTypeReport(): void {
  try {
    sessionStorage.removeItem(TYPE_REPORT_STASH_KEY);
  } catch {
    /* noop */
  }
}
