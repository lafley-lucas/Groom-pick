// PHOTO_ENABLED=off(테스트 env = prod 기본) — 사진 라우트 딥링크가 /test로 게이트된다(F-6/CP-1).
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "../App";
import { PHOTO_ENABLED } from "./photo";

beforeEach(() => {
  // Intro 오버레이(첫 방문 풀스크린)와 스플래시를 건너뛰어 라우트 본문만 검증.
  localStorage.setItem("gp_intro_seen", "1");
  sessionStorage.setItem("gp_splash_done", "1");
});

describe("photo gate (F-6)", () => {
  it("기본값은 off — env 미설정이면 사진 트랙이 닫힌다", () => {
    expect(PHOTO_ENABLED).toBe(false);
  });

  it.each(["/capture", "/trouble", "/analyzing", "/result", "/scan-error"])(
    "%s 딥링크가 트랙 선택으로 돌아온다",
    async (path) => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );
      expect(await screen.findByText(/어떤 걸로 해볼까요/)).toBeInTheDocument();
    },
  );

  it("/start(v1 설문)도 /test로 소프트 클로즈된다(§6)", async () => {
    render(
      <MemoryRouter initialEntries={["/start"]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/어떤 걸로 해볼까요/)).toBeInTheDocument();
  });
});
