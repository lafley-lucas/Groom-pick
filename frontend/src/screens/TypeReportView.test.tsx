// 공통 타입 리포트 템플릿(§B-3) — 추정 배지/정밀 CTA/severe 게이트/부인 문구/금지 카피.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { SkinReportFull } from "../api";

const h = vi.hoisted(() => ({ postReportFeedback: vi.fn(() => Promise.resolve({ ok: true })) }));
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, postReportFeedback: h.postReportFeedback };
});

import TypeReportView from "./TypeReportView";

const BASE: SkinReportFull = {
  instrument_id: "baumann_male_64_v2",
  type_code: "OSPW",
  nickname: "풀옵션 관리형 지성",
  result_copy: { headline: "저자극 + 선크림 한 줄기로 잡혀요.", tips: ["순한 세안."] },
  axes: {
    OD: {
      axis_name: "유분 균형", first_label: "지성", second_label: "건성",
      pole: "O", sum: 70, strength_band: "strong_first", strength_label: "매우 강함",
    },
  },
  routing: { base: "oily_sensitive", addons: [] },
  effect_tags: ["#개기름컷"],
  care_directions: ["자외선 차단을 우선해요."],
  products: [],
  disclaimer: "이 리포트는 시각 인지·관리 방향용이며 의학적 진단을 대체하지 않습니다.",
  confidence: "high",
  safety_gate: "none",
  estimate: false,
};

function renderView(report: SkinReportFull) {
  return render(
    <MemoryRouter>
      <TypeReportView report={report} onRetake={() => {}} />
    </MemoryRouter>,
  );
}

beforeEach(() => h.postReportFeedback.mockClear());

describe("TypeReportView", () => {
  it("정밀 트랙: 별명+코드, 추정 배지·정밀 CTA 없음(CP-4)", () => {
    const { container } = renderView(BASE);
    expect(screen.getByText("OSPW")).toBeInTheDocument();
    expect(screen.getByText("풀옵션 관리형 지성")).toBeInTheDocument();
    expect(screen.queryByText("간단 체크 기반 추정")).toBeNull();
    expect(screen.queryByText(/정밀 리포트로 확정하기/)).toBeNull();
    // 부인 문구 외 "진단" 카피 금지(F-5) — 부인 문구 1회만 존재해야 한다.
    const count = (container.textContent?.match(/진단/g) ?? []).length;
    expect(count).toBe(1);
  });

  it("퀵 트랙(estimate): 추정 배지 + 정밀 확정 CTA, 경계 축이면 강조 문구(CP-4)", () => {
    renderView({
      ...BASE,
      instrument_id: "quick_male_12_v2",
      estimate: true,
      axes: { OD: { ...BASE.axes.OD, strength_band: "weak", strength_label: "약함(경계)" } },
    });
    expect(screen.getByText("간단 체크 기반 추정")).toBeInTheDocument();
    expect(screen.getByText(/정밀 리포트로 확정하기/)).toBeInTheDocument();
    expect(screen.getByText(/경계에 걸친 축이 있어요/)).toBeInTheDocument();
  });

  it("severe 게이트: 추천받기 버튼 대신 피부과 권유(CP-7)", () => {
    const { container } = renderView({ ...BASE, safety_gate: "severe" });
    expect(screen.getByText(/피부과 상담/)).toBeInTheDocument();
    expect(container.textContent).not.toContain("화장품 추천받기");
  });

  it("제품 리스트 없음 — '추천받기' 버튼이 /test/picks로 리포트를 넘긴다(2026-07-23 설계)", () => {
    const { container } = render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<TypeReportView report={BASE} onRetake={() => {}} />} />
          <Route path="/test/picks" element={<div>picks-probe</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(container.textContent).not.toContain("구매하러 가기");
    fireEvent.click(screen.getByText("내 타입 화장품 추천받기"));
    expect(screen.getByText("picks-probe")).toBeInTheDocument();
  });

  it("confidence=low면 정밀 재응시 넛지(CP-10)", () => {
    renderView({ ...BASE, confidence: "low" });
    expect(screen.getByText(/정밀 리포트로 다시 재보는 걸 권장/)).toBeInTheDocument();
  });

  it("마이크로 피드백 👍 클릭 → report-feedback 적재(§B-3-9)", () => {
    renderView(BASE);
    fireEvent.click(screen.getByText(/👍 맞아요/));
    expect(h.postReportFeedback).toHaveBeenCalledWith("baumann_male_64_v2", true);
    expect(screen.getByText(/고마워요/)).toBeInTheDocument();
  });
});
