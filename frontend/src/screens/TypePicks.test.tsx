// 타입 맞춤 추천 페이지 — 그룹핑/초간단 카드/단계별 토글/리다이렉트/severe 방어(2026-07-23 설계).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ProductCard, SkinReportFull } from "../api";

const h = vi.hoisted(() => ({ postProductAction: vi.fn(() => Promise.resolve({})) }));
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, postProductAction: h.postProductAction };
});

import TypePicks, { groupByCategory, stepName } from "./TypePicks";

function product(id: string, category: string, name: string): ProductCard {
  return {
    id, name, category,
    price_band: "₩12,900", source_url: "https://example.com/p", vendor: "올리브영",
    edu_note: "아침저녁 세안 후 부드럽게 사용해요. 자극이 느껴지면 빈도를 줄여요.",
    is_starter: false, brand: "브랜드A", ingredients: "판테놀",
  };
}

const REPORT: SkinReportFull = {
  instrument_id: "quick_male_12_v2",
  type_code: "OSPW",
  nickname: "풀옵션 관리형 지성",
  result_copy: { headline: "", tips: [] },
  axes: {},
  routing: { base: "oily_sensitive", addons: [] },
  effect_tags: [],
  care_directions: [],
  products: [
    product("c1", "CL-S", "순한 클렌저"), product("c2", "CL-S", "대안 클렌저1"), product("c3", "CL-S", "대안 클렌저2"),
    product("t1", "TO-S", "진정 토너"),
    product("m1", "MO-OS", "수분 젤"),
    product("s1", "SU-S", "무기자차 선크림"),
  ],
  disclaimer: "이 리포트는 자가 인지·관리 방향용이며 의학적 진단을 대체하지 않습니다.",
  confidence: "med",
  safety_gate: "none",
  estimate: true,
};

function renderPicks(report: SkinReportFull | null) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/test/picks", state: report ? { report } : null }]}>
      <Routes>
        <Route path="/test/picks" element={<TypePicks />} />
        <Route path="/test" element={<div>test-probe</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  h.postProductAction.mockClear();
});

describe("TypePicks", () => {
  it("단계별 그룹핑 — 대표 1개씩, 루틴 순서·이름 매핑", () => {
    renderPicks(REPORT);
    expect(screen.getByText("OSPW 타입 추천템")).toBeInTheDocument();
    expect(screen.getByText("1 · 클렌징")).toBeInTheDocument();
    expect(screen.getByText("2 · 토너")).toBeInTheDocument();
    expect(screen.getByText("3 · 보습")).toBeInTheDocument();
    expect(screen.getByText("4 · 선크림")).toBeInTheDocument();
    expect(screen.getByText("순한 클렌저")).toBeInTheDocument();
    expect(screen.queryByText("대안 클렌저1")).toBeNull(); // 접힘
  });

  it("초간단 카드 — 사용법·성분 텍스트 없음(compact)", () => {
    const { container } = renderPicks(REPORT);
    expect(container.textContent).not.toContain("세안 후 부드럽게");
    expect(container.textContent).not.toContain("핵심성분");
  });

  it("단계별 토글 — 그 단계 대안 2개만 펼쳐진다", () => {
    renderPicks(REPORT);
    fireEvent.click(screen.getByText(/다른 추천템 보기 \(2\)/));
    expect(screen.getByText("대안 클렌저1")).toBeInTheDocument();
    expect(screen.getByText("대안 클렌저2")).toBeInTheDocument();
    // 다른 단계(대안 없음)는 영향 없음 — 화면 전체가 쏟아지지 않는다.
    expect(screen.getAllByText(/구매하러 가기/).length).toBe(6);
  });

  it("클릭 시 instrument_id가 실려 적재된다(CP-8)", () => {
    renderPicks(REPORT);
    fireEvent.click(screen.getByText("순한 클렌저"));
    expect(h.postProductAction).toHaveBeenCalledWith(
      expect.objectContaining({ productId: "c1", instrumentId: "quick_male_12_v2" }),
    );
  });

  it("리포트 없으면(state·스태시 모두) /test로 리다이렉트", () => {
    renderPicks(null);
    expect(screen.getByText("test-probe")).toBeInTheDocument();
  });

  it("state 없어도 스태시가 있으면 렌더(새로고침 생존)", () => {
    sessionStorage.setItem("gp_type_report_v2", JSON.stringify(REPORT));
    renderPicks(null);
    expect(screen.getByText("OSPW 타입 추천템")).toBeInTheDocument();
  });

  it("severe 리포트 딥링크 → 제품 없이 피부과 권유만(F-7)", () => {
    const { container } = renderPicks({ ...REPORT, safety_gate: "severe" });
    expect(screen.getByText(/피부과 상담/)).toBeInTheDocument();
    expect(container.textContent).not.toContain("구매하러 가기");
  });
});

describe("groupByCategory / stepName", () => {
  it("도착 순서 보존 + SE-H 이름", () => {
    const g = groupByCategory([product("a", "CL-O", "a"), product("b", "SE-H", "b"), product("c", "SE-H", "c")]);
    expect(g.map((x) => x.category)).toEqual(["CL-O", "SE-H"]);
    expect(stepName("SE-H")).toBe("수분세럼");
    expect(stepName("CL-O")).toBe("클렌징");
    expect(stepName("unknown_cat")).toBe("unknown_cat");
  });
});
