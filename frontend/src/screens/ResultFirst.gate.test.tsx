/** 결과 전 로그인 게이트(결정: 스캔 직후·결과 전). 비로그인이면 게이트, 로그인 클릭 시 결과를
 *  stash하고 카카오 OAuth 호출, 스킵하면 결과를 보여준다. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScanResponse } from "../api";

const h = vi.hoisted(() => ({
  signIn: vi.fn(() => Promise.resolve()),
  getSession: vi.fn(() => Promise.resolve({ data: { session: null } })),
}));
vi.mock("../supabase", () => ({
  supabase: { auth: { getSession: h.getSession, signInWithOAuth: h.signIn } },
}));

import ResultFirst from "./ResultFirst";

function scan(): ScanResponse {
  return {
    branch: "S-First",
    suppress_score: true,
    prompt_version: "v",
    model: "m",
    is_face_visible: true,
    overall_score: 60,
    overall_band_label_key: "ongoing",
    overall_note: "",
    scan_id: "scan-gate",
    axes: [{ axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "x", quest: "trim" }],
    eyebrow_products: [
      { id: "e1", name: "테스트 눈썹칼", category: "trimmer", price_band: "₩900", source_url: "https://e.com/e1", vendor: "올영", edu_note: "메모", is_starter: true },
    ],
  };
}

beforeEach(() => {
  h.signIn.mockClear();
  h.getSession.mockResolvedValue({ data: { session: null } });
  sessionStorage.clear();
});

describe("ResultFirst 로그인 게이트", () => {
  it("비로그인이면 결과 대신 로그인 게이트를 보이고, 카카오 로그인 시 결과를 stash + OAuth 호출한다", async () => {
    render(
      <MemoryRouter>
        <ResultFirst scan={scan()} />
      </MemoryRouter>,
    );
    // 결과(눈썹 추천템)는 아직 안 보이고 게이트가 보인다.
    expect(await screen.findByText("거의 다 됐어!")).toBeTruthy();
    expect(screen.queryByText("테스트 눈썹칼")).toBeNull();

    fireEvent.click(screen.getByText("카카오로 로그인하고 결과 보기"));
    expect(h.signIn).toHaveBeenCalledTimes(1);
    // 리다이렉트 왕복 동안 결과를 sessionStorage에 보관했다.
    expect(sessionStorage.getItem("groompick_pending_scan")).toContain("scan-gate");
  });

  it("'로그인 없이 결과만 볼게'를 누르면 결과를 보여준다", async () => {
    render(
      <MemoryRouter>
        <ResultFirst scan={scan()} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByText("로그인 없이 결과만 볼게"));
    expect(await screen.findByText("테스트 눈썹칼")).toBeTruthy();
  });
});
