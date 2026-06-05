/**
 * ResultFirst CTA navigation (⑤ scan -> first quest/recommendation).
 *
 * Regression guard: the "첫 퀘스트 시작하기" CTA must take the user to the QUEST screen
 * (/quest — where the first quest + product recommendations live), NOT back to /capture.
 * The old code navigated to /capture, so the user bounced back to the photo-select screen
 * instead of seeing recommendations.
 *
 * The scan is forwarded as router state so the quest screen's opt-in F3 marker detail has
 * the per-axis scores (Quest.tsx reads location.state.scan; #9: scores only, no image).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScanResponse } from "../api";
import { copy } from "../copy";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

import ResultFirst from "./ResultFirst";

const scan: ScanResponse = {
  branch: "S-First",
  suppress_score: true,
  prompt_version: "vtest",
  model: "mock",
  is_face_visible: true,
  overall_score: 58,
  overall_band_label_key: "ongoing",
  overall_note: "",
  scan_id: "scan-1",
  axes: [
    { axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "neat", quest: "trim" },
    { axis: "skin", score: 55, band_label_key: "ongoing", observations: "shine", quest: "spf" },
  ],
};

describe("ResultFirst CTA", () => {
  it("navigates to the quest screen (/quest), NOT back to /capture", () => {
    navigateMock.mockReset();
    render(
      <MemoryRouter>
        <ResultFirst scan={scan} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText(copy.resultFirst.cta));

    expect(navigateMock).toHaveBeenCalledTimes(1);
    const [to] = navigateMock.mock.calls[0];
    expect(to).toBe("/quest");
    expect(to).not.toBe("/capture");
  });

  it("forwards the scan as router state so the quest marker detail has axis scores", () => {
    navigateMock.mockReset();
    render(
      <MemoryRouter>
        <ResultFirst scan={scan} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText(copy.resultFirst.cta));
    const [, opts] = navigateMock.mock.calls[0];
    expect((opts as { state?: { scan?: ScanResponse } })?.state?.scan?.scan_id).toBe("scan-1");
  });
});
