/** 카카오 로그인 헬퍼 — 기기→계정 연결 재시도·중복 합치기·성공 기록, 복귀 경로 기록/만료. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h = vi.hoisted(() => ({
  postAuthLink: vi.fn(),
  getSession: vi.fn(),
  signIn: vi.fn(() => Promise.resolve({})),
}));

vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  return { ...actual, postAuthLink: h.postAuthLink };
});
vi.mock("./supabase", () => ({
  supabase: { auth: { getSession: h.getSession, signInWithOAuth: h.signIn } },
}));

import { HttpError } from "./api";
import { linkKakaoSession, loginWithKakao, popLoginReturn } from "./auth";

const SESSION = { access_token: "tok-1", user: { id: "kakao-user-1", user_metadata: { name: "테스터" } } };

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  h.postAuthLink.mockReset();
  h.getSession.mockReset().mockResolvedValue({ data: { session: SESSION } });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("linkKakaoSession", () => {
  it("세션이 없으면 아무 요청도 보내지 않는다", async () => {
    h.getSession.mockResolvedValue({ data: { session: null } });
    expect(await linkKakaoSession()).toBeNull();
    expect(h.postAuthLink).not.toHaveBeenCalled();
  });

  it("서버가 일시적으로 실패하면(잠든 서버·5xx) 재시도해서 연결을 끝낸다", async () => {
    vi.useFakeTimers();
    h.postAuthLink
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new HttpError("/api/auth/link", 503))
      .mockResolvedValueOnce({ linked: true, nickname: "서버닉", avatar_url: null });
    const p = linkKakaoSession();
    await vi.runAllTimersAsync();
    expect(await p).toBe("서버닉");
    expect(h.postAuthLink).toHaveBeenCalledTimes(3);
  });

  it("연결에 성공한 (계정, 기기)는 기록해 두고 다음엔 요청 없이 끝낸다", async () => {
    h.postAuthLink.mockResolvedValue({ linked: true, nickname: "테스터", avatar_url: null });
    await linkKakaoSession();
    await linkKakaoSession();
    expect(h.postAuthLink).toHaveBeenCalledTimes(1);
  });

  it("끝내 실패하면 기록을 남기지 않아 다음 진입 때 다시 시도한다", async () => {
    vi.useFakeTimers();
    h.postAuthLink.mockRejectedValue(new TypeError("Failed to fetch"));
    const p = linkKakaoSession();
    await vi.runAllTimersAsync();
    expect(await p).toBeNull();
    expect(h.postAuthLink).toHaveBeenCalledTimes(4); // 첫 시도 + 재시도 3번

    h.postAuthLink.mockReset().mockResolvedValue({ linked: true, nickname: null, avatar_url: null });
    await linkKakaoSession();
    expect(h.postAuthLink).toHaveBeenCalledTimes(1);
  });

  it("이 기기가 다른 계정에 이미 연결(409)이면 같은 요청을 반복하지 않는다", async () => {
    h.postAuthLink.mockRejectedValue(new HttpError("/api/auth/link", 409));
    expect(await linkKakaoSession()).toBeNull();
    expect(h.postAuthLink).toHaveBeenCalledTimes(1);
  });

  it("여러 화면이 동시에 불러도 서버 요청은 한 번만 나간다", async () => {
    h.postAuthLink.mockResolvedValue({ linked: true, nickname: "테스터", avatar_url: null });
    await Promise.all([linkKakaoSession(), linkKakaoSession(), linkKakaoSession()]);
    expect(h.postAuthLink).toHaveBeenCalledTimes(1);
  });
});

describe("로그인 복귀 경로", () => {
  it("loginWithKakao가 적어 둔 경로를 한 번만 꺼낸다", () => {
    loginWithKakao("/test/precision");
    expect(popLoginReturn()).toBe("/test/precision");
    expect(popLoginReturn()).toBeNull();
  });

  it("10분이 지난 기록과 외부 주소는 따르지 않는다", () => {
    sessionStorage.setItem("gp_login_return", JSON.stringify({ path: "/test/quick", at: Date.now() - 11 * 60 * 1000 }));
    expect(popLoginReturn()).toBeNull();
    sessionStorage.setItem("gp_login_return", JSON.stringify({ path: "//evil.example", at: Date.now() }));
    expect(popLoginReturn()).toBeNull();
  });
});
