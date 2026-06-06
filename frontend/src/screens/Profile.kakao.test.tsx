/** Profile 카카오 로그인 경로 — 세션이 잡히면 닉네임 표시 + postAuthLink(토큰) 호출 + 로그아웃 버튼. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockLink = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getProgress: () =>
      Promise.resolve({
        level: 1,
        level_name: "관리 새싹",
        total_xp: 0,
        xp_into_level: 0,
        xp_per_level: 100,
        total_score: 0,
        streak_days: 0,
        collection: [],
        rewards: [],
        all_card_codes: [],
      }),
    postAuthLink: (t: string) => mockLink(t),
  };
});

// 로그인된 Supabase 클라이언트를 모킹(네트워크 없음).
vi.mock("../supabase", () => ({
  supabase: {
    auth: {
      getSession: () =>
        Promise.resolve({
          data: { session: { access_token: "tok-1", user: { user_metadata: { name: "민준" } } } },
        }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: () => Promise.resolve({}),
      signInWithOAuth: () => Promise.resolve({}),
    },
  },
}));

import Profile from "./Profile";

beforeEach(() => {
  mockLink.mockReset();
  mockLink.mockResolvedValue({ linked: true, nickname: "민준", avatar_url: null });
});

describe("Profile — 카카오 로그인됨", () => {
  it("shows the nickname + 로그아웃 and links the token once", async () => {
    render(
      <MemoryRouter>
        <Profile />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/민준님 · 카카오 연결됨/)).toBeTruthy();
    expect(screen.getByText("로그아웃")).toBeTruthy();
    await waitFor(() => expect(mockLink).toHaveBeenCalledWith("tok-1"));
  });
});
