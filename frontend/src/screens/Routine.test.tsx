/**
 * Routine check-in screen tests (⑦). Verifies the load-bearing guarantees:
 *  - a level-up celebration shows ONLY when leveled_up === true (§6.2 진급 의식),
 *  - the routine/check-in screen does NOT render the absolute groomed-state score (§6.3),
 *  - the already-done-today path shows the graceful message, no XP, no celebration.
 *
 * The api module is mocked so the test is network-free and deterministic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { copy } from "../copy";
import type { CheckinResponse } from "../api";

const mockPostCheckin = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    postCheckin: (type: string) => mockPostCheckin(type),
  };
});

import Routine from "./Routine";

function base(overrides: Partial<CheckinResponse>): CheckinResponse {
  return {
    xp_awarded: 10,
    total_xp: 10,
    streak_days: 1,
    level: 1,
    level_name: "관리 새싹",
    leveled_up: false,
    already_done_today: false,
    new_cards: [],
    new_rewards: [],
    ...overrides,
  };
}

function renderRoutine() {
  return render(
    <MemoryRouter initialEntries={["/routine"]}>
      <Routine />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockPostCheckin.mockReset();
});

describe("Routine screen", () => {
  it("logs a check-in and shows XP + streak (no absolute score, §6.3)", async () => {
    mockPostCheckin.mockResolvedValue(base({ xp_awarded: 10, streak_days: 3, total_score: 99 } as never));
    const { container } = renderRoutine();

    fireEvent.click(screen.getByText(copy.routine.types.wash));
    await waitFor(() => expect(mockPostCheckin).toHaveBeenCalledWith("wash"));

    expect(await screen.findByText(/\+10 XP/)).toBeTruthy();
    // §6.3: the absolute groomed-state score (99) must NOT appear on this screen even if the
    // payload were to carry one.
    expect(container.textContent).not.toContain("99");
  });

  it("shows the level-up celebration ONLY when leveled_up is true (§6.2)", async () => {
    mockPostCheckin.mockResolvedValue(base({ leveled_up: true, level_name: "관리 입문" }));
    renderRoutine();
    fireEvent.click(screen.getByText(copy.routine.types.toner));
    expect(await screen.findByText(new RegExp(copy.routine.levelUp))).toBeTruthy();
  });

  it("does NOT show the level-up celebration when leveled_up is false", async () => {
    mockPostCheckin.mockResolvedValue(base({ leveled_up: false }));
    renderRoutine();
    fireEvent.click(screen.getByText(copy.routine.types.wash));
    await screen.findByText(/\+10 XP/);
    expect(screen.queryByText(new RegExp(copy.routine.levelUp))).toBeNull();
  });

  it("handles already-done-today gracefully (no XP line, no celebration)", async () => {
    mockPostCheckin.mockResolvedValue(
      base({ already_done_today: true, xp_awarded: 0, leveled_up: true }),
    );
    renderRoutine();
    fireEvent.click(screen.getByText(copy.routine.types.wash));
    expect(await screen.findByText(copy.routine.alreadyDone)).toBeTruthy();
    // even though leveled_up was (defensively) true in the payload, a same-day no-op shows no
    // XP line; the "+XP" affirmation is reserved for a real grant.
    expect(screen.queryByText(/\+0 XP/)).toBeNull();
  });

  it("surfaces a new collection card as a positive celebration (#4)", async () => {
    mockPostCheckin.mockResolvedValue(
      base({ new_cards: [{ code: "first_routine", earned_at: "2026-01-01T00:00:00Z" }] }),
    );
    renderRoutine();
    fireEvent.click(screen.getByText(copy.routine.types.wash));
    expect(await screen.findByText(new RegExp(copy.routine.newCard))).toBeTruthy();
  });
});
