/** 결과 전 로그인 게이트 — Result.tsx 레벨(분기 무관). 비로그인 + 첫 스캔(얼굴 보임)이면 결과 대신
 *  게이트, 두 번째 스캔부터·스킵하면 결과. 저신뢰(S-LowConf) 첫 스캔도 게이트가 뜬다. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import type { ScanResponse } from "../api";

const h = vi.hoisted(() => ({
  getSession: vi.fn(() => Promise.resolve({ data: { session: null } })),
  signIn: vi.fn(() => Promise.resolve()),
}));
vi.mock("../supabase", () => ({
  supabase: { auth: { getSession: h.getSession, signInWithOAuth: h.signIn } },
}));

import Result from "./Result";

function scan(over: Partial<ScanResponse> = {}): ScanResponse {
  return {
    branch: "S-First",
    suppress_score: true,
    prompt_version: "v",
    model: "m",
    is_face_visible: true,
    overall_score: 60,
    overall_band_label_key: "ongoing",
    overall_note: "",
    scan_id: "s-gate",
    is_first_scan: true,
    axes: [{ axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "x", quest: "trim" }],
    eyebrow_products: [],
    ...over,
  };
}

function renderResult(s: ScanResponse) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/result", state: { scan: s } }]}>
      <Routes>
        <Route path="/result" element={<Result />} />
        <Route path="/capture" element={<div>capture-screen</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  h.signIn.mockClear();
  h.getSession.mockResolvedValue({ data: { session: null } });
  sessionStorage.clear();
});

describe("Result 로그인 게이트", () => {
  it("비로그인 + 첫 스캔이면 결과 대신 게이트를 보이고, 카카오 로그인 시 결과를 stash + OAuth 호출", async () => {
    renderResult(scan({ is_first_scan: true }));
    expect(await screen.findByText("거의 다 됐어요!")).toBeTruthy();

    fireEvent.click(screen.getByText("카카오로 로그인하고 결과 보기"));
    expect(h.signIn).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("groompick_pending_scan")).toContain("s-gate");
  });

  it("저신뢰(S-LowConf) 첫 스캔도 게이트가 뜬다(분기 무관)", async () => {
    renderResult(scan({ branch: "S-LowConf", is_first_scan: true }));
    expect(await screen.findByText("거의 다 됐어요!")).toBeTruthy();
  });

  it("첫 스캔이 아니면 게이트 없이 결과로 간다", async () => {
    renderResult(scan({ is_first_scan: false }));
    await waitFor(() => expect(screen.queryByText("거의 다 됐어요!")).toBeNull());
    // 결과 화면(ResultFirst)이 렌더됐다 — 게이트 버튼은 없다.
    expect(screen.queryByText("카카오로 로그인하고 결과 보기")).toBeNull();
  });

  it("'로그인 없이 결과만 볼게'를 누르면 결과를 보여준다", async () => {
    renderResult(scan({ is_first_scan: true }));
    fireEvent.click(await screen.findByText("로그인 없이 결과만 볼게요"));
    await waitFor(() => expect(screen.queryByText("거의 다 됐어요!")).toBeNull());
  });
});
