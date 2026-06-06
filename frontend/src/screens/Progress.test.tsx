/**
 * Progress screen tests (⑦, §6.3). Verifies:
 *  - the progress screen DOES render the absolute groomed-state score (allowed HERE only),
 *  - earned 도감 cards render and not-yet-earned codes render as locked silhouettes,
 *  - no comparison-to-others / leaderboard surface (#6) — only the user's own collection.
 *
 * The api module is mocked so the test is network-free and deterministic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { copy, rewardLabel } from "../copy";
import type { ProgressResponse } from "../api";

const mockGetProgress = vi.fn();

vi.mock("../api", () => ({
  getProgress: () => mockGetProgress(),
}));

import Progress from "./Progress";

const FIXTURE: ProgressResponse = {
  level: 2,
  level_name: "관리 입문",
  total_xp: 120,
  xp_into_level: 20,
  xp_per_level: 100,
  total_score: 73,
  streak_days: 5,
  collection: [{ code: "first_scan", earned_at: "2026-01-01T00:00:00Z" }],
  rewards: [{ kind: "surprise", period_key: "streak:7", awarded_at: "2026-01-08T00:00:00Z" }],
  all_card_codes: ["first_scan", "first_eyebrow_quest", "first_routine"],
};

function renderProgress() {
  return render(
    <MemoryRouter initialEntries={["/progress"]}>
      <Progress />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockGetProgress.mockReset();
});

describe("Progress screen", () => {
  it("renders the absolute groomed-state score here (allowed only on /progress, §6.3)", async () => {
    mockGetProgress.mockResolvedValue(FIXTURE);
    const { container } = renderProgress();
    await waitFor(() => expect(screen.getByText(copy.progress.scoreLabel)).toBeTruthy());
    // The number (73) IS allowed to appear on this surface.
    expect(container.textContent).toContain("73");
  });

  it("shows earned cards and locks the not-yet-earned ones (own collection only, #6)", async () => {
    mockGetProgress.mockResolvedValue(FIXTURE);
    renderProgress();
    // first_scan is earned -> friendly name; the other two are locked silhouettes.
    expect(await screen.findByText(copy.cardName.first_scan)).toBeTruthy();
    const locked = screen.getAllByText(copy.progress.lockedCard);
    expect(locked.length).toBe(2);
  });

  it("renders the rewards ledger with a friendly label, not the raw bucket string", async () => {
    mockGetProgress.mockResolvedValue(FIXTURE);
    const { container } = renderProgress();
    // The reward shows its friendly label ("7일 연속 인증 축하 …")…
    expect(await screen.findByText(new RegExp(rewardLabel("surprise", "streak:7")))).toBeTruthy();
    // …and the internal bucket string ("streak:7") is never leaked to the user.
    expect(container.textContent).not.toContain("streak:7");
  });
});
