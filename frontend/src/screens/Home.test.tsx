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
  it("renders the lead headline and the survey-first CTA (사진 off 기본, F-6)", async () => {
    const { container } = render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );
    // 사진 트랙 off(테스트 env = prod 기본): 히어로는 투트랙 테스트 진입(§B-1), 사진 카피 없음(CP-1).
    expect(await screen.findByText(/피부 타입 테스트/)).toBeTruthy();
    expect(screen.getByText(/설문 1분이면 끝/)).toBeTruthy();
    expect(container.textContent).not.toContain("사진 한 장이면 끝");
    expect(container.textContent).not.toContain("설문 + 사진 통합 분석");
    // M5: the absolute groomed-state score (77) must NOT appear on home.
    expect(container.textContent).not.toContain("77");
  });

  it("눈썹·피부 완료 후 next_locked(털정리)면 퀘스트 카드가 알림 신청으로 동작한다(수요 신호)", async () => {
    h.currentQuest = { quest: null, locked_axes: [], next_locked: { axis: "shave", display_name: "털정리" } };
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );
    // 캐러셀 퀘스트 카드: '오늘의 퀘스트' 타이틀(고정) + "다음은 털정리 — 눌러서 출시 알림 받기" 서브.
    const hint = await screen.findByText(/다음은 털정리/);
    expect(screen.getByText("오늘의 퀘스트")).toBeTruthy();
    expect(hint.textContent).toContain("출시 알림 받기");
    // 카드(버튼) 탭 = 출시 알림 신청.
    fireEvent.click(hint.closest("button")!);
    expect(h.notify).toHaveBeenCalledWith("shave");
    expect(await screen.findByText(/알림 신청 완료 ✓/)).toBeTruthy();
  });
});
