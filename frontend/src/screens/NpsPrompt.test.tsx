/**
 * ⑨ NPS widget tests (M1 / D7). Verifies:
 *  - choosing a rating posts that rating to /api/nps,
 *  - after answering it collapses to the ack (doesn't nag),
 *  - the widget renders NO absolute groomed-state score (M5/§6.3).
 *
 * The api module is mocked so the test is network-free and deterministic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { copy } from "../copy";

const mockPostNps = vi.fn();

vi.mock("../api", () => ({
  postNps: (rating: number) => mockPostNps(rating),
}));

import NpsPrompt from "./NpsPrompt";

beforeEach(() => {
  mockPostNps.mockReset();
  mockPostNps.mockResolvedValue({ ok: true });
});

describe("NpsPrompt widget (M1)", () => {
  it("posts the chosen rating to /api/nps", async () => {
    render(<NpsPrompt />);
    fireEvent.click(screen.getByRole("button", { name: "9" }));
    await waitFor(() => expect(mockPostNps).toHaveBeenCalledWith(9));
  });

  it("collapses to the ack after answering and does not nag", async () => {
    render(<NpsPrompt />);
    fireEvent.click(screen.getByRole("button", { name: "7" }));
    expect(await screen.findByText(copy.nps.thanks)).toBeTruthy();
    // the scale buttons are gone after answering (no nag).
    expect(screen.queryByRole("button", { name: "0" })).toBeNull();
  });

  it("renders NO absolute groomed-state score (M5/§6.3)", () => {
    const { container } = render(<NpsPrompt />);
    // the 0–10 scale digits are fine; a "NN점" groomed-state score is not.
    expect(container.textContent).not.toMatch(/\d{2,3}\s*점/);
  });
});
