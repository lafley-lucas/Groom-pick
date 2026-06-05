/**
 * Result-screen CTA navigation audit (⑤/⑥ scan -> quest/recommendation).
 *
 * Regression guard for a class of bug: every "proceed / continue to the quest" button on the
 * result screens used to navigate("/capture"), bouncing the user back to the photo-select
 * screen instead of the quest + product recommendations. The "retake / 다시 찍기" buttons
 * correctly go to /capture (a fresh scan); the "proceed / 이어가기" buttons must go to /quest.
 *
 * S-LowConf on a first scan still generates a quest (backend: is_face_visible && is_first_scan),
 * and the rescan branches reuse the existing open quest; Quest.tsx degrades gracefully if none.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScanResponse } from "../api";
import { copy } from "../copy";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

import ResultLowConf from "./ResultLowConf";
import RescanHold from "./RescanHold";
import ResultRescan from "./ResultRescan";

function base(overrides: Partial<ScanResponse> = {}): ScanResponse {
  return {
    branch: "S-LowConf",
    suppress_score: true,
    prompt_version: "vtest",
    model: "mock",
    is_face_visible: true,
    overall_score: 55,
    overall_band_label_key: "ongoing",
    overall_note: "",
    scan_id: "scan-nav",
    axes: [
      { axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "neat", quest: "trim" },
      { axis: "skin", score: 50, band_label_key: "start", observations: "shine", quest: "spf" },
    ],
    ...overrides,
  };
}

function renderScreen(node: React.ReactNode) {
  return render(<MemoryRouter>{node}</MemoryRouter>);
}

beforeEach(() => navigateMock.mockReset());

describe("result-screen proceed/continue CTAs go to /quest (not /capture)", () => {
  it("ResultLowConf: '이대로 진행하기' -> /quest with scan state", () => {
    renderScreen(<ResultLowConf scan={base()} />);
    fireEvent.click(screen.getByText(copy.resultLowConf.proceed));
    const [to, opts] = navigateMock.mock.calls[0];
    expect(to).toBe("/quest");
    expect((opts as { state?: { scan?: ScanResponse } })?.state?.scan?.scan_id).toBe("scan-nav");
  });

  it("ResultLowConf: '다시 찍기' still goes to /capture (fresh scan)", () => {
    renderScreen(<ResultLowConf scan={base()} />);
    fireEvent.click(screen.getByText(copy.resultLowConf.retake));
    expect(navigateMock.mock.calls[0][0]).toBe("/capture");
  });

  it("RescanHold: '이번엔 그냥 진행하기' -> /quest", () => {
    renderScreen(<RescanHold scan={base({ branch: "S-Rescan-Hold" })} />);
    fireEvent.click(screen.getByText(copy.rescanHold.proceed));
    expect(navigateMock.mock.calls[0][0]).toBe("/quest");
  });

  it("RescanHold: '같은 조명에서 다시 찍기' still goes to /capture", () => {
    renderScreen(<RescanHold scan={base({ branch: "S-Rescan-Hold" })} />);
    fireEvent.click(screen.getByText(copy.rescanHold.retake));
    expect(navigateMock.mock.calls[0][0]).toBe("/capture");
  });

  it("ResultRescan: '퀘스트 이어가기' -> /quest", () => {
    const scan = base({
      branch: "S-Rescan-Valid",
      before_after: {
        comparable: true,
        any_improvement: false,
        axes: [
          { axis: "eyebrow", band_before: "start", band_after: "start", direction: "same", improvement: false },
        ],
      },
    });
    renderScreen(<ResultRescan scan={scan} />);
    fireEvent.click(screen.getByText(copy.rescanValid.cta));
    expect(navigateMock.mock.calls[0][0]).toBe("/quest");
  });
});
