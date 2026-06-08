/**
 * Result-screen CTA navigation audit (공통 하단 네비 ResultActions).
 *
 * 새 계약(요청 반영): 모든 결과 분기 하단에 동일한 3버튼이 노출된다.
 *   * [이대로 진행하기] -> /picks (추천템 모아보기), scan을 router state로 전달(#9: 점수만)
 *   * [다시 찍기]       -> /capture (새 스캔)
 *   * [홈으로 돌아가기] -> /
 * (이전엔 '진행' 버튼이 /quest로 갔고 화면마다 라벨이 달랐다 — 이제 /picks로 통일.)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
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

import ResultLowConf from "./ResultLowConf";
import RescanHold from "./RescanHold";
import ResultRescan from "./ResultRescan";

function base(overrides: Partial<ScanResponse> = {}): ScanResponse {
  return {
    branch: "S-LowConf",
    suppress_score: true,
    prompt_version: "vtest",
    model: "mock",
    is_face_visible: true,
    overall_score: 55,
    overall_band_label_key: "ongoing",
    overall_note: "",
    scan_id: "scan-nav",
    axes: [
      { axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "neat", quest: "trim" },
      { axis: "skin", score: 50, band_label_key: "start", observations: "shine", quest: "spf" },
    ],
    ...overrides,
  };
}

function renderScreen(node: React.ReactNode) {
  return render(<MemoryRouter>{node}</MemoryRouter>);
}

beforeEach(() => navigateMock.mockReset());

describe("result-screen 공통 네비(ResultActions)", () => {
  it("ResultLowConf: '이대로 진행하기' -> /picks with scan state", () => {
    renderScreen(<ResultLowConf scan={base()} />);
    fireEvent.click(screen.getByText("이대로 진행하기"));
    const [to, opts] = navigateMock.mock.calls[0];
    expect(to).toBe("/picks");
    expect((opts as { state?: { scan?: ScanResponse } })?.state?.scan?.scan_id).toBe("scan-nav");
  });

  it("ResultLowConf: '다시 찍기' -> /capture (fresh scan)", () => {
    renderScreen(<ResultLowConf scan={base()} />);
    fireEvent.click(screen.getByText("다시 찍기"));
    expect(navigateMock.mock.calls[0][0]).toBe("/capture");
  });

  it("ResultLowConf: '홈으로 돌아가기' -> /", () => {
    renderScreen(<ResultLowConf scan={base()} />);
    fireEvent.click(screen.getByText("홈으로 돌아가기"));
    expect(navigateMock.mock.calls[0][0]).toBe("/");
  });

  it("RescanHold: '이대로 진행하기' -> /picks", () => {
    renderScreen(<RescanHold scan={base({ branch: "S-Rescan-Hold" })} />);
    fireEvent.click(screen.getByText("이대로 진행하기"));
    expect(navigateMock.mock.calls[0][0]).toBe("/picks");
  });

  it("RescanHold: '다시 찍기' -> /capture", () => {
    renderScreen(<RescanHold scan={base({ branch: "S-Rescan-Hold" })} />);
    fireEvent.click(screen.getByText("다시 찍기"));
    expect(navigateMock.mock.calls[0][0]).toBe("/capture");
  });

  it("ResultRescan: '이대로 진행하기' -> /picks", () => {
    const scan = base({
      branch: "S-Rescan-Valid",
      before_after: {
        comparable: true,
        any_improvement: false,
        axes: [
          { axis: "eyebrow", band_before: "start", band_after: "start", direction: "same", improvement: false },
        ],
      },
    });
    renderScreen(<ResultRescan scan={scan} />);
    fireEvent.click(screen.getByText("이대로 진행하기"));
    expect(navigateMock.mock.calls[0][0]).toBe("/picks");
  });
});
