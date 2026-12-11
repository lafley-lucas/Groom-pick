/** AuthSync — 카카오 왕복 후 허용목록 밖(Site URL)으로 떨어져도 원래 화면으로, 세션이 있으면 연결. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const h = vi.hoisted(() => ({
  getSession: vi.fn(),
  postAuthLink: vi.fn(),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, postAuthLink: h.postAuthLink };
});
vi.mock("../supabase", () => ({
  supabase: {
    auth: {
      getSession: h.getSession,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

import AuthSync from "./AuthSync";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthSync />
      <Routes>
        <Route path="/" element={<div>home-screen</div>} />
        <Route path="/test/quick" element={<div>quick-screen</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const SESSION = { access_token: "tok-1", user: { id: "kakao-user-1", user_metadata: {} } };

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  h.getSession.mockReset().mockResolvedValue({ data: { session: SESSION } });
  h.postAuthLink.mockReset().mockResolvedValue({ linked: true, nickname: null, avatar_url: null });
});

describe("AuthSync", () => {
  it("로그인 후 홈으로 떨어지면 적어 둔 설문 경로로 옮기고 기기를 연결한다", async () => {
    sessionStorage.setItem("gp_login_return", JSON.stringify({ path: "/test/quick", at: Date.now() }));
    renderAt("/");
    expect(await screen.findByText("quick-screen")).toBeTruthy();
    await waitFor(() => expect(h.postAuthLink).toHaveBeenCalledWith("tok-1"));
    expect(sessionStorage.getItem("gp_login_return")).toBeNull();
  });

  it("복귀 기록이 없으면 어디로도 옮기지 않는다", async () => {
    renderAt("/");
    await waitFor(() => expect(h.postAuthLink).toHaveBeenCalled());
    expect(screen.getByText("home-screen")).toBeTruthy();
  });

  it("세션이 없으면 연결 요청을 보내지 않는다", async () => {
    h.getSession.mockResolvedValue({ data: { session: null } });
    renderAt("/");
    await waitFor(() => expect(h.getSession).toHaveBeenCalled());
    expect(h.postAuthLink).not.toHaveBeenCalled();
  });
});
