/**
 * ⑨ Felt-feedback widget tests (C1). Verifies:
 *  - the two questions post felt_score_ok and felt_obs_ok as SEPARATE calls (never combined),
 *  - each shows the "고마워요" ack after answering,
 *  - the widget renders NO absolute groomed-state score (M5/§6.3).
 *
 * The api module is mocked so the test is network-free and deterministic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { copy } from "../copy";

const mockPostFeedback = vi.fn();

vi.mock("../api", () => ({
  postFeedback: (scanId: string, feedback: Record<string, boolean>) =>
    mockPostFeedback(scanId, feedback),
}));

import FeltFeedback from "./FeltFeedback";

beforeEach(() => {
  mockPostFeedback.mockReset();
  mockPostFeedback.mockResolvedValue({
    scan_id: "scan-1",
    felt_score_ok: true,
    felt_obs_ok: null,
  });
});

describe("FeltFeedback widget (C1)", () => {
  it("posts felt_score_ok and felt_obs_ok as SEPARATE calls (never one combined)", async () => {
    render(<FeltFeedback scanId="scan-1" />);

    // (a) score question -> posts ONLY felt_score_ok
    const scoreYes = within(copy.feedback.scoreQ).getByText(copy.feedback.yes);
    fireEvent.click(scoreYes);
    await waitFor(() =>
      expect(mockPostFeedback).toHaveBeenCalledWith("scan-1", { felt_score_ok: true }),
    );

    // (b) observations question -> posts ONLY felt_obs_ok
    const obsNo = within(copy.feedback.obsQ).getByText(copy.feedback.no);
    fireEvent.click(obsNo);
    await waitFor(() =>
      expect(mockPostFeedback).toHaveBeenCalledWith("scan-1", { felt_obs_ok: false }),
    );

    // two DISTINCT calls, each carrying exactly one key (C1 — never collapsed into one).
    expect(mockPostFeedback).toHaveBeenCalledTimes(2);
    for (const call of mockPostFeedback.mock.calls) {
      expect(Object.keys(call[1])).toHaveLength(1);
    }
  });

  it("shows the 고마워요 ack after answering a question", async () => {
    render(<FeltFeedback scanId="scan-1" />);
    const scoreYes = within(copy.feedback.scoreQ).getByText(copy.feedback.yes);
    fireEvent.click(scoreYes);
    expect(await screen.findByText(copy.feedback.thanks)).toBeTruthy();
  });

  it("renders NO absolute groomed-state score (M5/§6.3)", () => {
    const { container } = render(<FeltFeedback scanId="scan-1" />);
    // a bare 2–3 digit "NN점" must not appear in this widget.
    expect(container.textContent).not.toMatch(/\d{2,3}\s*점/);
  });
});

// Scope a query to the question whose prompt text matches `prompt` (each question is a
// sibling block: the prompt <p> then its yes/no buttons).
function within(prompt: string) {
  const node = screen.getByText(prompt).parentElement as HTMLElement;
  return {
    getByText(label: string) {
      const btns = Array.from(node.querySelectorAll("button"));
      const btn = btns.find((b) => b.textContent === label);
      if (!btn) throw new Error(`button "${label}" not found under "${prompt}"`);
      return btn;
    },
  };
}
