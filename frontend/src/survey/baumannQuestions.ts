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
    question: "주말에 세수하고 아무것도 안 바르면 얼굴 기름기가 어떤가요?",
    hint: "평소 느낌이면 충분해요. 1분이면 끝나요.",
    options: [
      { code: "whole_oily", label: "전체적으로 번들거려요" },
      { code: "tzone_only", label: "T존(이마·코)만 기름지고 볼·턱은 보통·건조해요" },
      { code: "neutral", label: "별로 안 기름지고 보통이에요" },
      { code: "dry", label: "전체적으로 당기고 푸석해요" },
    ],
  },
  {
    key: "q2",
    question: "기름은 도는데 속은 당기거나 건조할 때가 있나요?",
    options: [
      { code: "yes", label: "그래요" },
      { code: "no", label: "아니에요" },
      { code: "unsure", label: "잘 모르겠어요" },
    ],
  },
  {
    key: "q3",
    question: "면도하고 나면 화끈거리거나 뾰루지·붉은 점이 생기나요?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "없음 / 면도 안 함" },
    ],
  },
  {
    key: "q4",
    question: "열·매운 음식·술·긴장하면 얼굴이 잘 붉어지나요?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "거의 없음" },
    ],
  },
  {
    key: "q5",
    question: "새 화장품이나 특정 향에 따갑거나 가렵거나 트러블이 생기나요?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "거의 없음" },
    ],
  },
  {
    key: "q6",
    question: "아토피·지루성·접촉성 피부염을 겪었거나 관리 중인가요?",
    options: [
      { code: "yes", label: "있어요 / 관리 중" },
      { code: "some", label: "트러블이 가끔" },
      { code: "none", label: "없어요" },
    ],
  },
  {
    key: "q7",
    question: "여드름·상처 자국이 거뭇하게 오래 남나요?",
    options: [
      { code: "long", label: "오래 남아요" },
      { code: "some", label: "조금 남아요" },
      { code: "short", label: "금방 옅어져요" },
    ],
  },
  {
    key: "q8",
    question: "야외·운동·군대 등으로 자외선을 많이 받고, 선크림은 잘 안 바르나요?",
    options: [
      { code: "yes", label: "그래요" },
      { code: "mid", label: "보통이에요" },
      { code: "indoor", label: "실내 위주 / 잘 발라요" },
    ],
  },
  {
    key: "q9",
    question: "나이대가 어떻게 되나요?",
    options: [
      { code: "u20", label: "20대 이하" },
      { code: "30s", label: "30대" },
      { code: "40s", label: "40대" },
      { code: "50p", label: "50대+" },
    ],
  },
  {
    key: "q10",
    question: "지금 얼굴에 올라온 트러블은 어느 정도인가요?",
    options: [
      { code: "none", label: "없음 / 거의 없음" },
      { code: "mild", label: "좁쌀 몇 개 정도" },
      { code: "severe", label: "넓게 붉고 붓거나 곪고 아픔" },
    ],
  },
  {
    key: "q11",
    question: "면도는 주로 어떻게 하나요?",
    options: [
      { code: "electric", label: "전기면도" },
      { code: "wet", label: "습식 날 면도" },
      { code: "none", label: "거의 안 함" },
    ],
  },
  {
    key: "q12",
    question: "선호하는 제품 제형은요?",
    options: [
      { code: "no_sticky", label: "끈적이는 건 싫어요" },
      { code: "any", label: "상관없어요" },
      { code: "rich", label: "촉촉하고 리치한 게 좋아요" },
    ],
  },
];

export const GROOMING_QUESTIONS: SurveyQuestion<keyof GroomingAnswers>[] = [
  {
    key: "brow",
    question: "눈썹 정리, 할 줄 아세요?",
    options: [
      { code: "can", label: "할 줄 알아요" },
      { code: "novice", label: "안 해봤어요" },
    ],
  },
  {
    key: "hair",
    question: "털 정리는 어디까지 하세요?",
    options: [
      { code: "full", label: "수염·눈썹·코털·구레나룻까지 다 해요" },
      { code: "some", label: "눈썹이랑 면도 정도만 해요" },
      { code: "minimal", label: "면도만 해요" },
    ],
  },
];

