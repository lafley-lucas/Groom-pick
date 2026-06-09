/** SkinPlanView (B-full §5.3) — 5단계 아코디언, 상태별 렌더, 루틴 머지 토글(§5.4 / CP-6,7). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { SkinPlan } from "../api";

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getSkinRoutine: () => mockGet(),
    postSkinRoutine: (o: string[]) => mockPost(o),
  };
});

import SkinPlanView from "./SkinPlanView";

function plan(): SkinPlan {
  return {
    band: "관리 필요",
    observations: "전반적으로 균일한 편이에요.",
    medical_routing: false,
    steps: [
      {
        category: "cleansing", order: 1, state: "recommend", time_of_day: "both",
        product_primary: {
          id: "p1", name: "독도 클렌저", category: "cleansing", price_band: "₩15,000",
          source_url: "https://example.com/p1", edu_note: "약산성", is_starter: true,
        },
        product_alt: null, rest: [],
      },
      { category: "toner", order: 2, state: "recommend", time_of_day: "both", product_primary: null, product_alt: null, rest: [] },
      { category: "moisture", order: 3, state: "owned", time_of_day: "both", product_primary: null, product_alt: null, rest: [] },
      { category: "suncream", order: 4, state: "recommend", time_of_day: "am", product_primary: null, product_alt: null, rest: [] },
      { category: "spot_bha", order: 5, state: "medical", time_of_day: "pm", product_primary: null, product_alt: null, rest: [] },
    ],
  };
}

beforeEach(() => {
  mockGet.mockResolvedValue({ owned: ["moisture"] });
  mockPost.mockReset();
});

describe("SkinPlanView", () => {
  it("renders the 2-band chip and 5 ordered steps", () => {
    render(<SkinPlanView plan={plan()} />);
    expect(screen.getByText("관리 필요")).toBeTruthy();
    expect(screen.getByText("클렌징")).toBeTruthy();
    expect(screen.getByText("선크림")).toBeTruthy();
  });

  it("a recommend step WITH a product shows the product + link-out (first step open by default)", () => {
    render(<SkinPlanView plan={plan()} />);
    expect(screen.getByText("독도 클렌저")).toBeTruthy();
    expect(screen.getByText(/구매하러 가기/)).toBeTruthy();
  });

  it("a recommend step WITHOUT a product shows the '준비중' placeholder when expanded", () => {
    render(<SkinPlanView plan={plan()} />);
    fireEvent.click(screen.getByText("토너"));
    expect(screen.getByText(/준비중/)).toBeTruthy();
  });

  it("the medical step shows the dermatology card and the '진단 아님' line (#8)", () => {
    render(<SkinPlanView plan={plan()} />);
    fireEvent.click(screen.getByText("스팟 케어"));
    expect(screen.getByText(/피부과 상담/)).toBeTruthy();
    expect(screen.getByText(/진단은 아니에요/)).toBeTruthy();
  });

  it("an owned step reads '보유중' (not re-recommended)", () => {
    render(<SkinPlanView plan={plan()} />);
    expect(screen.getAllByText(/보유중/).length).toBeGreaterThanOrEqual(1);
  });

  it("단계별 아침/저녁 칩을 보여준다", () => {
    render(<SkinPlanView plan={plan()} />);
    expect(screen.getByText("토너")).toBeTruthy();          // 토너 단계 노출
    expect(screen.queryByText("진정")).toBeNull();          // 진정 제외
    expect(screen.getAllByText("아침·저녁").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("아침")).toBeTruthy();          // 선크림
    expect(screen.getByText("저녁")).toBeTruthy();          // 스팟
  });

  it("routine-merge toggle saves the picked categories (§5.4, CP-7)", async () => {
    mockPost.mockResolvedValue({ owned: ["cleansing", "moisture"] });
    render(<SkinPlanView plan={plan()} />);
    fireEvent.click(screen.getByText(/이미 쓰는 게 있어요/));
    const boxes = screen.getAllByRole("checkbox");
    fireEvent.click(boxes[0]); // cleansing (ORDERED_CATS[0])
    fireEvent.click(screen.getByText("저장"));
    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockPost.mock.calls[0][0]).toContain("cleansing");
    expect(await screen.findByText(/저장됐어요/)).toBeTruthy();
  });
});
