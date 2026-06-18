/** 통합 설문 14문항(바우만12+그루밍2) → 완료 시 postSkinReport + /report 이동. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import IntakeSurvey from "./IntakeSurvey";

const navigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});

const postSkinReport = vi.fn();
vi.mock("../api", () => ({ postSkinReport: (a: unknown) => postSkinReport(a) }));
vi.mock("../camera/useFaceLandmarker", () => ({ preloadFaceLandmarker: vi.fn() }));

const h = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("../ga", () => ({ trackEvent: h.trackEvent }));

beforeEach(() => {
  navigate.mockClear();
  postSkinReport.mockReset();
  postSkinReport.mockResolvedValue({ baumann_type: "DRNT", safety_gate: "none" });
  sessionStorage.clear();
  h.trackEvent.mockClear();
});

function answerAll() {
  // 14문항: 각 화면의 첫 보기를 누른다(자동 진행).
  for (let i = 0; i < 14; i++) {
    const first = screen.getAllByRole("button")[0];
    fireEvent.click(first);
  }
}

describe("IntakeSurvey", () => {
  it("14문항을 한 화면씩 진행하고 진행표시가 보인다", () => {
    render(<MemoryRouter><IntakeSurvey /></MemoryRouter>);
    expect(screen.getByText(/1\/14/)).toBeInTheDocument();
  });

  it("완료 시 postSkinReport 호출 + 리포트 stash + /report 이동", async () => {
    render(<MemoryRouter><IntakeSurvey /></MemoryRouter>);
    answerAll();
    await waitFor(() => expect(postSkinReport).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/report"));
    expect(sessionStorage.getItem("gp_skin_report")).toContain("DRNT");
    expect(h.trackEvent).toHaveBeenCalledWith("survey_complete");
  });

  it("postSkinReport 실패 시 폴백으로 /trouble 이동(흐름 유지)", async () => {
    postSkinReport.mockRejectedValue(new Error("net"));
    render(<MemoryRouter><IntakeSurvey /></MemoryRouter>);
    answerAll();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/trouble"));
    expect(h.trackEvent).toHaveBeenCalledWith("report_unavailable");
  });
});
