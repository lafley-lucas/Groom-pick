/**
 * ⑨ Felt-feedback widget tests (C1). Verifies:
 *  - 글자 다이어트 후: 점수 질문(scoreQ)은 더 이상 렌더되지 않고, 관찰 질문(obsQ)만 felt_obs_ok 전송,
 *  - 답하면 "고마워요" ack 노출,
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
  it("renders ONLY the observation question (score question removed) and posts felt_obs_ok alone", async () => {
    render(<FeltFeedback scanId="scan-1" />);

    // 글자 다이어트: 점수 질문은 더 이상 렌더되지 않는다.
    expect(screen.queryByText(copy.feedback.scoreQ)).toBeNull();

    // observation question -> posts ONLY felt_obs_ok
    const obsNo = within(copy.feedback.obsQ).getByText(copy.feedback.no);
    fireEvent.click(obsNo);
    await waitFor(() =>
      expect(mockPostFeedback).toHaveBeenCalledWith("scan-1", { felt_obs_ok: false }),
    );

    // exactly one call, carrying exactly one key (C1 — never a combined accuracy question).
    expect(mockPostFeedback).toHaveBeenCalledTimes(1);
    expect(Object.keys(mockPostFeedback.mock.calls[0][1])).toHaveLength(1);
  });

  it("shows the 고마워요 ack after answering the question", async () => {
    render(<FeltFeedback scanId="scan-1" />);
    const obsYes = within(copy.feedback.obsQ).getByText(copy.feedback.yes);
    fireEvent.click(obsYes);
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
