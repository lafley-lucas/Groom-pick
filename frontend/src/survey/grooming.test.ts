/** 그루밍 난이도 — derivation 분기 + 세션 저장/조회 round-trip + 손상값 graceful. */
import { describe, it, expect, beforeEach } from "vitest";
import {
  deriveLevel,
  getGrooming,
  setGrooming,
  clearGrooming,
  groomingResultLine,
  type GroomingAnswers,
} from "./grooming";

beforeEach(() => sessionStorage.clear());

describe("deriveLevel", () => {
  it("full 털정리는 숙련(advanced)", () => {
    expect(deriveLevel({ brow: "novice", hair: "full" })).toBe("advanced");
    expect(deriveLevel({ brow: "can", hair: "full" })).toBe("advanced");
  });
  it("눈썹 안 해봤고 면도만이면 초보(beginner)", () => {
    expect(deriveLevel({ brow: "novice", hair: "minimal" })).toBe("beginner");
  });
  it("그 사이는 중급(intermediate)", () => {
    expect(deriveLevel({ brow: "can", hair: "minimal" })).toBe("intermediate");
    expect(deriveLevel({ brow: "can", hair: "some" })).toBe("intermediate");
    expect(deriveLevel({ brow: "novice", hair: "some" })).toBe("intermediate");
  });
});

describe("session round-trip", () => {
  it("set → get 으로 같은 답이 돌아온다", () => {
    const a: GroomingAnswers = { brow: "can", hair: "some" };
    setGrooming(a);
    expect(getGrooming()).toEqual(a);
  });
  it("값이 없으면 null", () => {
    expect(getGrooming()).toBeNull();
  });
  it("clear 후엔 null", () => {
    setGrooming({ brow: "can", hair: "full" });
    clearGrooming();
    expect(getGrooming()).toBeNull();
  });
  it("손상된/구버전 값은 null 처리(graceful)", () => {
    sessionStorage.setItem("gp_grooming", JSON.stringify({ brow: "bogus", hair: "full" }));
    expect(getGrooming()).toBeNull();
    sessionStorage.setItem("gp_grooming", "not-json{");
    expect(getGrooming()).toBeNull();
  });
});

describe("groomingResultLine", () => {
  it("레벨별로 진단·불안 톤 없이 신뢰 라인을 만든다", () => {
    expect(groomingResultLine({ brow: "novice", hair: "minimal" })).toContain("가장 쉬운");
    expect(groomingResultLine({ brow: "can", hair: "full" })).toContain("디테일");
    // 진단 단어가 새어들지 않는다(#8 정신).
    for (const a of [
      { brow: "can", hair: "some" },
      { brow: "novice", hair: "some" },
    ] as GroomingAnswers[]) {
      expect(groomingResultLine(a)).not.toMatch(/진단/);
    }
  });
});
