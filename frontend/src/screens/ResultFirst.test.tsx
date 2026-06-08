/**
 * ResultFirst 하단 네비(ResultActions) — 새 계약.
 *
 * '이대로 진행하기'는 추천템 모아보기(/picks)로 가고, scan을 router state로 넘긴다(#9: 점수만,
 * 이미지 없음). /picks가 피부 5단계 픽 + 눈썹 픽을 모아 보여준다.
 */
import { describe, it, expect, vi } from "vitest";
// 결과 렌더/네비 테스트는 로그인과 무관 — supabase=null로 두어 결과 전 로그인 게이트를 우회한다.
vi.mock("../supabase", () => ({ supabase: null }));
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScanResponse } from "../api";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

import ResultFirst from "./ResultFirst";

const scan: ScanResponse = {
  branch: "S-First",
  suppress_score: true,
  prompt_version: "vtest",
  model: "mock",
  is_face_visible: true,
  overall_score: 58,
  overall_band_label_key: "ongoing",
  overall_note: "",
  scan_id: "scan-1",
  axes: [
    { axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "neat", quest: "trim" },
    { axis: "skin", score: 55, band_label_key: "ongoing", observations: "shine", quest: "spf" },
  ],
};

describe("ResultFirst 하단 네비", () => {
  it("'이대로 진행하기' -> /picks (NOT /capture)", () => {
    navigateMock.mockReset();
    render(
      <MemoryRouter>
        <ResultFirst scan={scan} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("이대로 진행하기"));

    const [to] = navigateMock.mock.calls[0];
    expect(to).toBe("/picks");
    expect(to).not.toBe("/capture");
  });

  it("forwards the scan as router state to /picks", () => {
    navigateMock.mockReset();
    render(
      <MemoryRouter>
        <ResultFirst scan={scan} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("이대로 진행하기"));
    const [, opts] = navigateMock.mock.calls[0];
    expect((opts as { state?: { scan?: ScanResponse } })?.state?.scan?.scan_id).toBe("scan-1");
  });
});
