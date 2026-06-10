/** Home smoke — 인사 + 분석 시작 CTA가 렌더되고, 절대점수는 노출되지 않는다(M5).
 *  + 눈썹·피부 완료 후 next_locked(털정리) '출시 알림 받기' 카드. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  currentQuest: { quest: null, locked_axes: [], next_locked: null } as {
    quest: unknown;
    locked_axes: unknown[];
    next_locked: { axis: string; display_name: string } | null;
  },
  notify: vi.fn(() => Promise.resolve({ axis: "shave", already_requested: false })),
}));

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
    getCurrentQuest: () => Promise.resolve(h.currentQuest),
    getHomePickup: () => Promise.resolve({ card: null }),
    postAxisNotify: h.notify,
  };
});

import Home from "./Home";

beforeEach(() => {
  h.currentQuest = { quest: null, locked_axes: [], next_locked: null };
  h.notify.mockClear();
});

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

  it("눈썹·피부 완료 후 next_locked(털정리)면 '출시 알림 받기'를 띄우고, 누르면 수요 신호를 보낸다", async () => {
    h.currentQuest = { quest: null, locked_axes: [], next_locked: { axis: "shave", display_name: "털정리" } };
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );
    const btn = await screen.findByText("출시 알림 받기");
    expect(screen.getByText(/다음 퀘스트를 준비중이에요/)).toBeTruthy();
    expect(screen.getByText(/다음은 털정리/)).toBeTruthy();
    fireEvent.click(btn);
    expect(h.notify).toHaveBeenCalledWith("shave");
    expect(await screen.findByText("알림 신청 완료 ✓")).toBeTruthy();
  });
});
