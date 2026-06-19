/** IntakeChoice — 방법/제품/셀피. funnel 불변식(어느 길이든 셀피 CTA), 전환마킹, 에러회복. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const mockPostIntakeAxis = vi.fn();
const mockPostConvert = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    postIntakeAxis: (axis: string, choice: string) => mockPostIntakeAxis(axis, choice),
    postConvert: (id: string) => mockPostConvert(id),
  };
});

import IntakeChoice from "./IntakeChoice";

function renderChoice(axis: string) {
  return render(
    <MemoryRouter initialEntries={[`/intake/${axis}`]}>
      <Routes>
        <Route path="/intake/:axis" element={<IntakeChoice />} />
        <Route path="/capture" element={<div>capture-screen</div>} />
        <Route path="/trouble" element={<div>trouble-screen</div>} />
        <Route path="/start" element={<div>start-screen</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockPostIntakeAxis.mockReset();
  mockPostConvert.mockReset();
});

describe("IntakeChoice", () => {
  it("renders the three entry choices for a valid axis", () => {
    renderChoice("skin");
    expect(screen.getByText(/정리 방법부터/)).toBeTruthy();
    expect(screen.getByText(/추천템 보기/)).toBeTruthy();
    expect(screen.getByText(/바로 사진 찍기/)).toBeTruthy();
  });

  it("redirects an invalid / locked axis to /start", () => {
    renderChoice("shave");
    expect(screen.getByText("start-screen")).toBeTruthy();
  });

  it("skin selfie creates an intake, marks conversion, then goes to /trouble (CP-6a)", async () => {
    mockPostIntakeAxis.mockResolvedValue({
      id: "intake-9",
      inferred_axis: "skin",
      converted_to_selfie: false,
      bridge_copy_key: "skin",
      entry_choice: "selfie",
    });
    mockPostConvert.mockResolvedValue({ id: "intake-9", converted_to_selfie: true });
    renderChoice("skin");
    fireEvent.click(screen.getByText(/바로 사진 찍기/));
    await waitFor(() => expect(mockPostIntakeAxis).toHaveBeenCalledWith("skin", "selfie"));
    // 피부 축은 셀카 전 트러블 자가보고를 거친다.
    await waitFor(() => expect(screen.getByText("trouble-screen")).toBeTruthy());
    expect(mockPostConvert).toHaveBeenCalledWith("intake-9");
  });

  it("eyebrow selfie goes straight to capture (no trouble report)", async () => {
    mockPostIntakeAxis.mockResolvedValue({
      id: "intake-e",
      inferred_axis: "eyebrow",
      converted_to_selfie: false,
      bridge_copy_key: "eyebrow",
      entry_choice: "selfie",
    });
    mockPostConvert.mockResolvedValue({ id: "intake-e", converted_to_selfie: true });
    renderChoice("eyebrow");
    fireEvent.click(screen.getByText(/바로 사진 찍기/));
    await waitFor(() => expect(screen.getByText("capture-screen")).toBeTruthy());
  });

  it("method choice shows a panel that still funnels to a selfie CTA", async () => {
    mockPostIntakeAxis.mockResolvedValue({
      id: "intake-m",
      inferred_axis: "eyebrow",
      converted_to_selfie: false,
      bridge_copy_key: "eyebrow",
      entry_choice: "method",
    });
    renderChoice("eyebrow");
    fireEvent.click(screen.getByText(/정리 방법부터/));
    expect(await screen.findByText(/사진으로 확인/)).toBeTruthy();
  });

  it("surfaces a recoverable error when intake creation fails (method/products path)", async () => {
    // 셀피 경로는 낙관적 전환(에러 시에도 막다른 길 없이 진행)이라, 차단형 경로인 방법/제품에서
    // 인테이크 실패 시 회복 가능한 에러를 노출하는지 검증한다(§9-A).
    mockPostIntakeAxis.mockRejectedValue(new Error("network"));
    renderChoice("skin");
    fireEvent.click(screen.getByText(/정리 방법부터/));
    expect(await screen.findByText(/다시 눌러주세요/)).toBeTruthy();
  });

  it("selfie path navigates optimistically even if intake creation fails (no dead end)", async () => {
    // #1 렉 제거: 셀피는 백엔드 왕복을 기다리지 않고 즉시 전환. 인테이크가 실패해도 스캔이
    // 유저/기본 라우팅을 만들므로 막다른 길이 아니다 — /trouble(피부)로 그대로 넘어간다.
    mockPostIntakeAxis.mockRejectedValue(new Error("network"));
    renderChoice("skin");
    fireEvent.click(screen.getByText(/바로 사진 찍기/));
    await waitFor(() => expect(screen.getByText("trouble-screen")).toBeTruthy());
  });
});
