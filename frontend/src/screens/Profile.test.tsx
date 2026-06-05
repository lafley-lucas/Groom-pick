/** Profile smoke — 프로필 헤더 + 카카오(준비중) + 익명 기기 ID 표기. */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getProgress: () =>
      Promise.resolve({
        level: 2,
        level_name: "관리 새싹",
        total_xp: 80,
        total_score: 0,
        streak_days: 0,
        collection: [],
        rewards: [],
        all_card_codes: [],
      }),
  };
});

import Profile from "./Profile";

describe("Profile screen", () => {
  it("renders profile header, kakao-pending row, and an anonymous device id", async () => {
    render(
      <MemoryRouter>
        <Profile />
      </MemoryRouter>,
    );
    expect(await screen.findByText("프로필")).toBeTruthy();
    expect(screen.getByText("카카오로 로그인")).toBeTruthy();
    expect(screen.getByText(/익명 기기 ID/)).toBeTruthy();
  });
});
