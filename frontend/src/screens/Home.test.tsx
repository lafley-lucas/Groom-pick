/** Home smoke — 인사 + 분석 시작 CTA가 렌더되고, 절대점수는 노출되지 않는다(M5). */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getProgress: () =>
      Promise.resolve({
        level: 3,
        level_name: "관리 입문",
        total_xp: 240,
        xp_into_level: 40,
        xp_per_level: 100,
        total_score: 77,
        streak_days: 0,
        collection: [],
        rewards: [],
        all_card_codes: [],
      }),
    getCurrentQuest: () => Promise.resolve({ quest: null, locked_axes: [] }),
    getHomePickup: () => Promise.resolve({ card: null }),
  };
});

import Home from "./Home";

describe("Home screen", () => {
  it("renders the lead headline and the start-scan CTA", async () => {
    const { container } = render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/사진으로 분석 시작/)).toBeTruthy();
    expect(screen.getByText(/사진 한 장이면 돼/)).toBeTruthy();
    // M5: the absolute groomed-state score (77) must NOT appear on home.
    expect(container.textContent).not.toContain("77");
  });
});
