import { describe, it, expect } from "vitest";
import { splitFirstSentence } from "./text";

describe("splitFirstSentence (A0.1 카피 다이어트)", () => {
  it("마침표로 첫 문장만 떼고 나머지를 rest로", () => {
    const { first, rest } = splitFirstSentence("약산성이라 안 당겨요. 미온수로 30초, 문지르지 마세요.");
    expect(first).toBe("약산성이라 안 당겨요.");
    expect(rest).toBe("미온수로 30초, 문지르지 마세요.");
  });

  it("줄바꿈도 문장 경계로 본다", () => {
    const { first, rest } = splitFirstSentence("토너는 기초 한 층\n화장솜이나 손으로 두드려요");
    expect(first).toBe("토너는 기초 한 층");
    expect(rest).toBe("화장솜이나 손으로 두드려요");
  });

  it("종결부호 없는 한 덩어리는 전체가 first, rest는 빈 문자열(토글 없음)", () => {
    const { first, rest } = splitFirstSentence("결 방향으로 살살");
    expect(first).toBe("결 방향으로 살살");
    expect(rest).toBe("");
  });

  it("null/빈 입력은 빈 결과", () => {
    expect(splitFirstSentence(null)).toEqual({ first: "", rest: "" });
    expect(splitFirstSentence("   ")).toEqual({ first: "", rest: "" });
  });

  it("소수점(숫자.숫자)은 문장 경계가 아니다 — 클렌징 한줄소개가 짤리지 않는다", () => {
    const { first, rest } = splitFirstSentence(
      "약산성(pH 6.5)이라 세안 후 당기지 않고 장벽을 지켜줘요. 히알루론산·판테놀로 수분도 챙김.",
    );
    expect(first).toBe("약산성(pH 6.5)이라 세안 후 당기지 않고 장벽을 지켜줘요.");
    expect(rest).toBe("히알루론산·판테놀로 수분도 챙김.");
  });
});
