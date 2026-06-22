/**
 * BUG3: 결과화면은 '관리된(=퀘스트 완료) 축'엔 제품을 숨기고 '관리 완료' 안내만 보이며,
 * 완료 안 한 축엔 추천 제품을 계속 노출한다. (completed_axes로 분기)
 */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScanResponse } from "../api";

import AxisResults from "./AxisResults";

function baseScan(overrides: Partial<ScanResponse> = {}): ScanResponse {
  return {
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
    eyebrow_products: [
      {
        id: "e1",
        name: "테스트 눈썹칼",
        category: "trimmer",
        price_band: "₩900",
        source_url: "https://example.com/e1",
        vendor: "올리브영",
        edu_note: "결 방향으로 살살",
        is_starter: true,
      },
    ],
    ...overrides,
  };
}

function renderAxis(scan: ScanResponse) {
  return render(
    <MemoryRouter>
      <AxisResults scan={scan} />
    </MemoryRouter>,
  );
}

describe("AxisResults — 완료 축 제품 숨김 (BUG3)", () => {
  it("eyebrow가 완료 안 됐으면 '눈썹 추천템' 헤더를 노출하고, 눌러야 제품이 보인다(피부 단계와 동일)", () => {
    renderAxis(baseScan({ completed_axes: [] }));
    expect(screen.getByText("눈썹 추천템")).toBeTruthy();
    // 피부 단계처럼 펼치기 전엔 제품 숨김.
    expect(screen.queryByText("테스트 눈썹칼")).toBeNull();
    fireEvent.click(screen.getByText("눈썹 추천템"));
    expect(screen.getByText("테스트 눈썹칼")).toBeTruthy();
  });

  it("펼친 뒤 대표 1개만 보이고 나머지(+대안)는 '다른 추천템 보기'로 접는다", () => {
    const alt = (id: string, name: string) => ({
      id, name, category: "trimmer", price_band: "₩6,490",
      source_url: "https://example.com/" + id, vendor: "쿠팡", edu_note: "메모", is_starter: false,
    });
    renderAxis(baseScan({ completed_axes: [], eyebrow_alternatives: [alt("e2", "전동 정리기"), alt("e3", "눈썹 가위")] }));
    fireEvent.click(screen.getByText("눈썹 추천템")); // 헤더 펼치기
    // 대표(eyebrow_products[0])는 보이고, 대안은 펼치기 전 숨김.
    expect(screen.getByText("테스트 눈썹칼")).toBeTruthy();
    expect(screen.queryByText("전동 정리기")).toBeNull();
    fireEvent.click(screen.getByText(/다른 추천템 보기/));
    expect(screen.getByText("전동 정리기")).toBeTruthy();
    expect(screen.getByText("눈썹 가위")).toBeTruthy();
  });

  it("eyebrow가 완료됐으면 제품 대신 '관리 완료' 안내를 보인다", () => {
    renderAxis(baseScan({ completed_axes: ["eyebrow"] }));
    // 제품 섹션/제품명은 숨긴다.
    expect(screen.queryByText("눈썹 추천템")).toBeNull();
    expect(screen.queryByText("테스트 눈썹칼")).toBeNull();
    // 대신 관리 완료 안내.
    expect(screen.getByText(/관리 완료/)).toBeTruthy();
  });
});
