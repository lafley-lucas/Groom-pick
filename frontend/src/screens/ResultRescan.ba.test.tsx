/**
 * #3: 비포/애프터는 '관리한 축(checkAxis)으로 확인하러 들어온' 경우에만, 그 축 섹션 안에서만 뜬다.
 * - checkAxis 없음 → 전/후 안 뜸(일반 재촬영/다른 축 진입에서 새어나오지 않음).
 * - checkAxis=eyebrow → 눈썹 섹션에 '눈썹 전 / 후'가 뜨고, 다른 축엔 안 뜸.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScanResponse } from "../api";

const mockGetBA = vi.fn();
vi.mock("../scan/localPhotos", () => ({
  getBeforeAfter: () => mockGetBA(),
  clearLocalPhotos: () => Promise.resolve(),
}));

import ResultRescan from "./ResultRescan";

function scan(): ScanResponse {
  return {
    branch: "S-Rescan-Valid",
    suppress_score: true,
    prompt_version: "v",
    model: "m",
    is_face_visible: true,
    overall_score: 60,
    overall_band_label_key: "ongoing",
    overall_note: "",
    scan_id: "scan-ba",
    completed_axes: ["eyebrow"],
    axes: [
      { axis: "eyebrow", score: 66, band_label_key: "well_groomed", observations: "정리됨", quest: "" },
      { axis: "skin", score: 55, band_label_key: "ongoing", observations: "", quest: "" },
    ],
    before_after: {
      comparable: true,
      any_improvement: true,
      any_managed: true,
      axes: [
        { axis: "eyebrow", band_before: "start", band_after: "well_groomed", direction: "up", improvement: true, managed: true },
        { axis: "skin", band_before: "ongoing", band_after: "ongoing", direction: "same", improvement: false, managed: false },
      ],
    },
  };
}

beforeEach(() => {
  mockGetBA.mockReset();
  mockGetBA.mockResolvedValue({ before: "data:image/jpeg;base64,AAA", after: "data:image/jpeg;base64,BBB" });
});

function renderRescan(checkAxis?: string) {
  return render(
    <MemoryRouter>
      <ResultRescan scan={scan()} checkAxis={checkAxis} />
    </MemoryRouter>,
  );
}

describe("ResultRescan before/after gating (#3)", () => {
  it("shows NO before/after when entered WITHOUT a managed-axis check", async () => {
    renderRescan(undefined);
    // 사진이 기기에 있어도, 확인하러 들어온 게 아니면 전/후는 안 뜬다.
    await waitFor(() => expect(mockGetBA).not.toHaveBeenCalled());
    expect(screen.queryByText(/전 \/ 후/)).toBeNull();
  });

  it("shows the eyebrow before/after ONLY when checkAxis=eyebrow", async () => {
    renderRescan("eyebrow");
    // 관리한 축(eyebrow) 섹션에 전/후가 뜬다(라벨은 축 표시명 + ' 전 / 후').
    expect(await screen.findByText(/전 \/ 후/)).toBeTruthy();
    await waitFor(() => expect(mockGetBA).toHaveBeenCalled());
  });
});
