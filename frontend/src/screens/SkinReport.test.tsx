/** 리포트 화면: stash에서 읽어 타입 히어로/밴드/루틴 렌더, severe면 피부과 카드, CTA→/trouble. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SkinReport from "./SkinReport";
import { REPORT_STASH_KEY } from "../survey/reportStash";
import type { SkinReport as SkinReportData } from "../api";

const navigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});

const h = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("../ga", () => ({ trackEvent: h.trackEvent }));

const REPORT: SkinReportData = {
  baumann_type: "OSPW",
  type_name: "예민 지성형",
  axes: {},
  flags: { combination: false, dehydration: false },
  safety_gate: "none",
  concern_bands: [
    { dim: "sebum", label: "유분", level: "watch", score: 90 },
    { dim: "hydration", label: "수분", level: "normal", score: 50 },
  ],
  effect_tags: ["미백", "진정"],
  routine: {
    base: ["CL-S", "TO-S", "MO-OS", "SU-S"],
    addons: ["aging"],
    steps: [
      {
        slot_id: "cleanser",
        category: "클렌징",
        time_of_day: "both",
        product_primary: { id: "1", name: "약산성 젤", category: "클렌징", price_band: "₩10,000", source_url: null, edu_note: "왜 골랐나", is_starter: true },
        product_alt: null,
        rest: [],
      },
      {
        slot_id: "toner",
        category: "토너",
        time_of_day: "am",
        product_primary: null,
        product_alt: null,
        rest: [],
      },
    ],
  },
  confidence: "low",
};

beforeEach(() => {
  navigate.mockClear();
  h.trackEvent.mockClear();
  sessionStorage.clear();
});

describe("SkinReport", () => {
  it("stash 리포트로 타입 코드+이름과 밴드를 그린다", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText("OSPW")).toBeInTheDocument();
    expect(screen.getByText(/예민 지성형/)).toBeInTheDocument();
    expect(screen.getByText("유분")).toBeInTheDocument();
    expect(screen.getByText(/약산성 젤/)).toBeInTheDocument();
  });

  it("effect_tags 칩을 노출하고, 토너/수분세럼은 '전체 루틴 보기' 안에 접혀 있다가 클릭하면 펼쳐진다", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText("미백")).toBeInTheDocument();
    expect(screen.getByText("진정")).toBeInTheDocument();
    const summary = screen.getByText(/전체 루틴 보기/);
    const details = summary.closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    expect(screen.getByText(/토너 · 준비 중/)).toBeInTheDocument();
  });

  it("'답변 기반(측정 아님)' 문구를 노출한다(#4)", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText(/답변 기반/)).toBeInTheDocument();
  });

  // 사진 트랙 off(테스트 env = prod 기본, F-6): CTA는 v2 정밀 리포트로 간다.
  it("CTA를 누르면 v2 정밀 리포트(/test/precision)로 간다(사진 off)", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    fireEvent.click(screen.getByText(/정밀 리포트로 확정하기/));
    expect(navigate).toHaveBeenCalledWith("/test/precision");
  });

  it("severe면 피부과 권유 카드, 루틴 제품 숨김", () => {
    sessionStorage.setItem(
      REPORT_STASH_KEY,
      JSON.stringify({ ...REPORT, safety_gate: "severe", routine: { base: [], addons: [], steps: [] } }),
    );
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText(/피부과/)).toBeInTheDocument();
    expect(screen.queryByText(/약산성 젤/)).not.toBeInTheDocument();
  });

  it("stash 없으면 /start로 리다이렉트", () => {
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(navigate).toHaveBeenCalledWith("/start", { replace: true });
  });

  it("저신뢰(low)면 정밀 리포트 권유 보조 문구가 보인다(사진 off)", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText(/정밀 리포트가 훨씬 정확해요/)).toBeInTheDocument();
  });

  it("마운트 시 report_view가 타입·게이트·신뢰도로 발화한다", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(h.trackEvent).toHaveBeenCalledWith("report_view", {
      baumann_type: "OSPW",
      safety_gate: "none",
      confidence: "low",
    });
  });

  it("사진 off에선 report_to_photo가 발화하지 않는다(F-6)", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    fireEvent.click(screen.getByText(/정밀 리포트로 확정하기/));
    expect(h.trackEvent).not.toHaveBeenCalledWith("report_to_photo", expect.anything());
  });

  it("stash 없으면(리다이렉트) report_view 미발화", () => {
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(h.trackEvent).not.toHaveBeenCalledWith("report_view", expect.anything());
  });
});
