// 그루밍 난이도 — 통합 설문 2문항의 답과 파생 레벨. 프론트 전용(백엔드 미반영, demand 후속).
// 저장은 sessionStorage(이미지·PII 0 → #9/A5 무관). 세션 종료 시 소멸. 결과 화면이 읽어
// "물어본 걸 반영했다"는 신뢰 라인을 그린다(제품 점수는 바꾸지 않는다 — #5/#8 정직).

export type BrowSkill = "can" | "novice"; // Q4: 눈썹 정리 할 줄 알아?
export type HairScope = "full" | "some" | "minimal"; // Q5: 털 정리는 어디까지?

export interface GroomingAnswers {
  brow: BrowSkill;
  hair: HairScope;
}

export type GroomingLevel = "beginner" | "intermediate" | "advanced";

const KEY = "gp_grooming";

// 닫힌 집합 검증 — 손상된/구버전 세션 값은 무시(없는 것처럼 graceful).
function isAnswers(v: unknown): v is GroomingAnswers {
  if (!v || typeof v !== "object") return false;
  const a = v as Record<string, unknown>;
  return (
    (a.brow === "can" || a.brow === "novice") &&
    (a.hair === "full" || a.hair === "some" || a.hair === "minimal")
  );
}

export function setGrooming(a: GroomingAnswers): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* 저장 실패(프라이빗 모드 등)는 무시 — 개인화는 보너스지 게이트가 아니다. */
  }
}

export function getGrooming(): GroomingAnswers | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isAnswers(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearGrooming(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* no-op */
  }
}

// 파생 레벨 — 가장 손이 많이 가는 'full'은 숙련, 처음+최소는 초보, 그 사이는 중급.
export function deriveLevel(a: GroomingAnswers): GroomingLevel {
  if (a.hair === "full") return "advanced";
  if (a.brow === "novice" && a.hair === "minimal") return "beginner";
  return "intermediate";
}

// 결과 화면 한 줄 — 해요체, 진단·불안 톤 0(#4/#8). "물어본 걸 반영"하는 신뢰 라인.
export function groomingResultLine(a: GroomingAnswers): string {
  const level = deriveLevel(a);
  if (level === "beginner") {
    return "눈썹은 아직 안 해보셨다고 했죠? 그래서 가장 쉬운 한 끗부터 골랐어요.";
  }
  if (level === "advanced") {
    return "이미 꼼꼼하게 관리하고 계시네요. 그럼 놓치기 쉬운 디테일만 짚어드릴게요.";
  }
  // intermediate
  return a.brow === "can"
    ? "기본은 손에 익으셨으니, 거기서 한 단계만 더 올려봐요."
    : "면도는 익숙하시죠? 눈썹만 살짝 더하면 인상이 한결 깔끔해져요.";
}
