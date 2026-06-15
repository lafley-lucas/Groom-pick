// 바우만 빠른 진단 14문항 단일 출처(2026-06-16 spec). 보기 코드는 백엔드 BaumannRequest와
// 1:1 닫힌 집합 — 절대 임의 변경 금지. q1~q12는 서버로(POST /api/skin-report), 그루밍 2문항은
// sessionStorage 전용(grooming.ts). 진단 아님(#8): 관찰/습관만 묻고 타입은 서버가 계산.
import type { BaumannAnswers } from "../api";
import type { GroomingAnswers } from "./grooming";

export interface SurveyOption {
  code: string;
  label: string;
}
export interface SurveyQuestion<K> {
  key: K;
  question: string;
  hint?: string;
  options: SurveyOption[];
}

export const BAUMANN_QUESTIONS: SurveyQuestion<keyof BaumannAnswers>[] = [
  {
    key: "q1",
    question: "주말에 세수하고 아무것도 안 바르면 얼굴 기름기가 어때?",
    hint: "대충 평소 느낌이면 돼. 1분이면 끝나.",
    options: [
      { code: "whole_oily", label: "전체적으로 번들거려" },
      { code: "tzone_only", label: "T존(이마·코)만 기름지고 볼·턱은 보통·건조" },
      { code: "neutral", label: "별로 안 기름져요, 보통" },
      { code: "dry", label: "전체적으로 당기고 푸석" },
    ],
  },
  {
    key: "q2",
    question: "기름은 도는데 동시에 속은 당기거나 건조할 때 있어?",
    options: [
      { code: "yes", label: "그렇다" },
      { code: "no", label: "아니다" },
      { code: "unsure", label: "잘 모르겠어" },
    ],
  },
  {
    key: "q3",
    question: "면도하고 나면 화끈거리거나 뾰루지·붉은점 생겨?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "없음 / 면도 안 함" },
    ],
  },
  {
    key: "q4",
    question: "열·매운음식·술·당황하면 얼굴 잘 붉어져?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "거의 없음" },
    ],
  },
  {
    key: "q5",
    question: "새 화장품이나 특정 향에 따갑거나 가렵거나 트러블 나?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "거의 없음" },
    ],
  },
  {
    key: "q6",
    question: "아토피·지루성·접촉성 피부염 겪었거나 관리 중이야?",
    options: [
      { code: "yes", label: "있다 / 관리 중" },
      { code: "some", label: "트러블이 가끔" },
      { code: "none", label: "없다" },
    ],
  },
  {
    key: "q7",
    question: "여드름·상처 자국이 거뭇하게 오래 남아?",
    options: [
      { code: "long", label: "오래 감" },
      { code: "some", label: "조금" },
      { code: "short", label: "금방 옅어져" },
    ],
  },
  {
    key: "q8",
    question: "일상에서 자외선(야외·운동·군대 등) 많이 받고 선크림 잘 안 발라?",
    options: [
      { code: "yes", label: "그렇다" },
      { code: "mid", label: "보통" },
      { code: "indoor", label: "실내 위주 / 잘 발라요" },
    ],
  },
  {
    key: "q9",
    question: "나이대가 어떻게 돼?",
    options: [
      { code: "u20", label: "20대 이하" },
      { code: "30s", label: "30대" },
      { code: "40s", label: "40대" },
      { code: "50p", label: "50대+" },
    ],
  },
  {
    key: "q10",
    question: "지금 얼굴에 올라온 트러블 상태는?",
    options: [
      { code: "none", label: "없음 / 거의 없음" },
      { code: "mild", label: "좁쌀 몇 개 국소" },
      { code: "severe", label: "넓게 붉고 붓거나 곪음·아픔" },
    ],
  },
  {
    key: "q11",
    question: "면도는 주로 어떻게 해?",
    options: [
      { code: "electric", label: "전기면도" },
      { code: "wet", label: "습식 날 면도" },
      { code: "none", label: "거의 안 함" },
    ],
  },
  {
    key: "q12",
    question: "제품 제형 취향은?",
    options: [
      { code: "no_sticky", label: "끈적이는 거 싫어" },
      { code: "any", label: "상관없어" },
      { code: "rich", label: "촉촉·리치한 게 좋아" },
    ],
  },
];

export const GROOMING_QUESTIONS: SurveyQuestion<keyof GroomingAnswers>[] = [
  {
    key: "brow",
    question: "눈썹 정리, 할 줄 알아?",
    options: [
      { code: "can", label: "할 줄 알아" },
      { code: "novice", label: "안 해봤어" },
    ],
  },
  {
    key: "hair",
    question: "털 정리는 어디까지 해?",
    options: [
      { code: "full", label: "수염·눈썹·코털·구렛나루까지 다 해" },
      { code: "some", label: "눈썹이랑 면도 정도만" },
      { code: "minimal", label: "면도만 해" },
    ],
  },
];

// 친근한 타입명(설계 카피 — 보정 가능). 4글자 코드는 화면이 따로 크게 보여준다.
export function baumannTypeName(
  baumannType: string,
  flags: { combination: boolean },
): string {
  const od = baumannType[0];
  const sens = baumannType[1];
  const skinWord = od === "O" ? "지성" : "건성";
  const sensWord = sens === "S" ? "예민" : "단단";
  const combo = flags.combination ? " 복합" : "";
  return `${sensWord} ${skinWord}${combo}형`;
}

// 컨셉 밴드 라벨(서버 _CONCERN_BAND_DIMS와 일치). dim → 한글 라벨.
export const CONCERN_BAND_LABEL: Record<string, string> = {
  sebum: "유분",
  hydration: "수분",
  redness: "민감",
  pigment: "색소",
  wrinkle: "탄력",
};
