/** 결과 분기 라우팅 — 비교(전/후)는 '비교 퀘스트(checkAxis)'로 들어올 때만. 일반 재스캔은
 *  분기가 S-Rescan이어도 비교 프레임 없이 fresh 결과(플랜+제품)를 보여준다(#1B). */
import { describe, it, expect, vi } from "vitest";
vi.mock("../supabase", () => ({ supabase: null }));
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScanResponse } from "../api";
import { pickResultScreen } from "./Result";

function rescanScan(): ScanResponse {
  return {
    branch: "S-Rescan-Valid",
    suppress_score: true,
    prompt_version: "v",
    model: "m",
    is_face_visible: true,
    overall_score: 60,
    overall_band_label_key: "ongoing",
    overall_note: "",
    scan_id: "s-rescan",
    is_first_scan: false,
    axes: [
      { axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "x", quest: "trim" },
      { axis: "skin", score: 55, band_label_key: "ongoing", observations: "y", quest: "spf" },
    ],
    before_after: {
      comparable: true,
      any_improvement: true,
      axes: [
        { axis: "eyebrow", band_before: "start", band_after: "ongoing", direction: "up", improvement: true },
        { axis: "skin", band_before: "start", band_after: "start", direction: "same", improvement: false },
      ],
    },
    eyebrow_products: [],
  };
}

function beforeAfterShown(node: React.ReactNode): boolean {
  const { container } = render(<MemoryRouter>{node}</MemoryRouter>);
  return (container.textContent ?? "").includes("→ 후");
}

describe("pickResultScreen — 비교는 checkAxis로만", () => {
  it("일반 재스캔(checkAxis 없음): 비교(전/후) 없이 fresh 결과", () => {
    expect(beforeAfterShown(pickResultScreen(rescanScan(), undefined))).toBe(false);
  });

  it("비교 퀘스트(checkAxis=eyebrow): 전/후 비교를 보여준다", () => {
    expect(beforeAfterShown(pickResultScreen(rescanScan(), "eyebrow"))).toBe(true);
  });
});
