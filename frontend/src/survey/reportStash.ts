// 바우만 리포트 세션 stash — IntakeSurvey가 쓰고 SkinReport가 읽는다. 이미지·PII 0(#9): 타입/밴드/
// 루틴(제품 카드)만. 세션 종료 시 소멸. 의존성 없는 작은 모듈(SkinReport가 카메라 import를 안 끌도록).
import type { SkinReport } from "../api";

export const REPORT_STASH_KEY = "gp_skin_report";

export function stashReport(report: SkinReport): void {
  try {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(report));
  } catch {
    /* 저장 실패는 무시 — /report가 GET 폴백으로 칩만 띄운다. */
  }
}

export function readReport(): SkinReport | null {
  try {
    const raw = sessionStorage.getItem(REPORT_STASH_KEY);
    return raw ? (JSON.parse(raw) as SkinReport) : null;
  } catch {
    return null;
  }
}
