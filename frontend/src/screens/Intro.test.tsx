import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Intro from "./Intro";
import { copy } from "../copy";

// 인트로/스플래시 게이팅 검증 — 스토리지 플래그만으로 분기하므로 네트워크/라우터 불필요.
//  - 첫 방문: 풀 인트로(헤드라인+CTA), CTA 탭으로 닫히고 '봤음' 마킹.
//  - 재방문(세션 첫 진입): 스플래시가 0.9초 뒤 자동 종료.
//  - 같은 세션 재진입: 아무것도 안 그림(라우트 이동마다 안 뜸).

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Intro", () => {
  it("first visit: shows the full intro and dismisses on CTA tap (marks seen)", async () => {
    vi.useFakeTimers();
    render(<Intro />);
    expect(screen.getByText(copy.intro.cta)).toBeTruthy();

    fireEvent.click(screen.getByText(copy.intro.cta));
    // 300ms 페이드아웃 뒤 완전히 내려간다.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.queryByText(copy.intro.cta)).toBeNull();
    expect(localStorage.getItem("gp_intro_seen")).toBe("1");
    expect(sessionStorage.getItem("gp_splash_done")).toBe("1");
  });

  it("revisit (new session): shows the quick splash, auto-dismisses after ~0.9s", async () => {
    vi.useFakeTimers();
    localStorage.setItem("gp_intro_seen", "1");
    render(<Intro />);
    // 스플래시(워드마크만) — 풀 인트로 CTA는 없어야 한다.
    expect(screen.getByLabelText("시작 화면")).toBeTruthy();
    expect(screen.queryByText(copy.intro.cta)).toBeNull();

    // 900ms 표시(→ closing 시작) 후, 별도 act에서 300ms 페이드 타이머를 마저 돌린다
    // (페이드 타이머는 closing 이펙트가 커밋된 뒤에야 스케줄되므로 두 단계로 advance).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.queryByLabelText("시작 화면")).toBeNull();
  });

  it("same session re-entry: renders nothing (no flash on route changes)", () => {
    localStorage.setItem("gp_intro_seen", "1");
    sessionStorage.setItem("gp_splash_done", "1");
    const { container } = render(<Intro />);
    expect(container.firstChild).toBeNull();
  });
});
