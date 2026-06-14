// 피부타입 설문 단일 출처 — 단독 테스트(SkinTypeTest)와 통합 설문(IntakeSurvey)이 공유한다.
// 진단 아님(#8): 관찰 가능한 사실만 묻고 타입은 서버가 계산, 결과 카피는 "~에 가까워"가 계약.
// 보기 코드(A/B/C/D)는 서버 SkinTypeRequest와 1:1 닫힌 집합(B2) — 절대 임의 변경 금지.
import type { SkinTypeAnswers } from "../api";

export const SKIN_QUESTIONS: {
  key: keyof SkinTypeAnswers;
  question: string;
  options: { code: string; label: string }[];
}[] = [
  {
    key: "q1",
    question: "주말에 세수하고 귀찮아서 아무것도 안 바르면, 좀 지나서 얼굴이 어때?",
    options: [
      { code: "A", label: "가뭄 난 것처럼 당기고 푸석해" },
      { code: "B", label: "코랑 이마(T존)만 개기름 끼고, 볼은 당겨" },
      { code: "C", label: "얼굴 전체에 기름이 번들거려 (근데 속은 당김)" },
      { code: "D", label: "아무 느낌 없고 그냥 편안해" },
    ],
  },
  {
    key: "q2",
    question: "환절기나 겨울만 되면 얼굴이 하얗게 뜨거나 찢어질 듯이 당겨?",
    options: [
      { code: "A", label: "겨울엔 늘 하얗게 뜨고 보습 필수야" },
      { code: "B", label: "가끔 컨디션 안 좋으면 그래" },
      { code: "C", label: "그런 적 거의 없어, 늘 맨들맨들해" },
    ],
  },
  {
    key: "q3",
    question: "화장품 새로 바꾸거나 면도하고 나면 얼굴 따갑고 붉어져?",
    options: [
      { code: "A", label: "툭하면 뒤집어지고 엄청 따가워" },
      { code: "B", label: "가끔 독한 거 바르면 화끈거려" },
      { code: "C", label: "아무거나 막 발라도 멀쩡해" },
    ],
  },
];

// B4 타입 카드: 라벨 + 한 줄 특징. "~에 가까워"는 결과 헤드라인에서 조립(#8 단정 금지).
export const TYPE_CARD: Record<string, { label: string; trait: string }> = {
  dry: { label: "건성", trait: "수분이 잘 마르는 편이라 보습이 1순위야" },
  oily: { label: "지성", trait: "유분이 많은 편이라 가벼운 제형이 잘 맞아" },
  combination: { label: "복합성", trait: "T존은 기름지고 볼·속은 당기는 편이야. 한국 남자한테 제일 흔해" },
  normal: { label: "중성", trait: "밸런스 좋은 편이야. 기본만 잘 챙기면 돼" },
};

export const STEP_NAME: Record<string, string> = {
  cleansing: "클렌징",
  toner: "토너",
  moisture: "보습",
  suncream: "선크림",
};

export const TIME_LABEL: Record<string, string> = { both: "아침·저녁", am: "아침", pm: "저녁" };

// 통합 설문이 확정한 피부타입 코드를 세션에 남겨, 사진 결과 화면이 '타입 확인' 칩으로 띄운다
// (스캔 응답엔 타입 라벨이 없으므로 — 설문이 그 신뢰 신호를 보강한다). 이미지·PII 0.
const SKIN_TYPE_KEY = "gp_skintype";

export function setSkinTypeCode(code: string): void {
  try {
    sessionStorage.setItem(SKIN_TYPE_KEY, code);
  } catch {
    /* 저장 실패는 무시 — 칩은 보너스지 게이트가 아니다. */
  }
}

export function getSkinTypeCode(): string | null {
  try {
    return sessionStorage.getItem(SKIN_TYPE_KEY);
  } catch {
    return null;
  }
}

// 코드 → 표시 라벨(건성/지성/…). 미지의 코드면 null(칩 생략, graceful).
export function skinTypeLabel(code: string | null): string | null {
  return code ? TYPE_CARD[code]?.label ?? null : null;
}
