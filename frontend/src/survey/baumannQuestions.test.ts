/** 바우만 14문항 데이터 무결성 — 백엔드 닫힌 집합과 1:1, 12 baumann + 2 grooming. */
import { describe, it, expect } from "vitest";
import { BAUMANN_QUESTIONS, GROOMING_QUESTIONS, baumannTypeName } from "./baumannQuestions";

describe("문항 데이터", () => {
  it("바우만 12 + 그루밍 2 = 14문항", () => {
    expect(BAUMANN_QUESTIONS).toHaveLength(12);
    expect(GROOMING_QUESTIONS).toHaveLength(2);
  });

  it("바우만 키는 q1..q12 순서다(백엔드 BaumannRequest와 1:1)", () => {
    expect(BAUMANN_QUESTIONS.map((q) => q.key)).toEqual(
      ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11", "q12"],
    );
  });

  it("모든 보기는 코드+라벨을 가진다(빈 값 없음)", () => {
    for (const q of [...BAUMANN_QUESTIONS, ...GROOMING_QUESTIONS]) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      for (const o of q.options) {
        expect(o.code).toBeTruthy();
        expect(o.label).toBeTruthy();
      }
    }
  });

  it("진단 단어가 문항에 새지 않는다(#8)", () => {
    for (const q of BAUMANN_QUESTIONS) {
      expect(q.question).not.toMatch(/진단/);
    }
  });
});

describe("baumannTypeName", () => {
  it("코드+플래그로 친근한 이름을 만든다(설계 카피)", () => {
    expect(baumannTypeName("OSPW", { combination: false })).toContain("지성");
    expect(baumannTypeName("DRNT", { combination: false })).toContain("건성");
    expect(baumannTypeName("OSPW", { combination: true })).toContain("복합");
  });
});
