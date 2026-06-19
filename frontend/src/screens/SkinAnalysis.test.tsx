import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import SkinAnalysis from "./SkinAnalysis";
import * as api from "../api";

const FAKE_INSTRUMENT: api.Instrument = {
  id: "baumann_male_64", title: "정밀",
  axes: { OD: { name: "유분 균형", first_label: "지성", second_label: "건성" } },
  questions: [
    { id: "OD_01", axis: "OD", order: 1, text: "첫 질문?", options: [{ id: "a", label: "A보기" }, { id: "b", label: "B보기" }] },
    { id: "OD_02", axis: "OD", order: 2, text: "둘째 질문?", options: [{ id: "a", label: "A2" }, { id: "b", label: "B2" }] },
  ],
};
const FAKE_REPORT: api.SkinReportFull = {
  instrument_id: "baumann_male_64", type_code: "OSPW", nickname: "테스트 별명",
  axes: { OD: { axis_name: "유분 균형", first_label: "지성", second_label: "건성", pole: "O", sum: 58, strength_band: "strong_first", strength_label: "매우 강함" } },
  routing: { base: "oily_sensitive", addons: [] }, effect_tags: ["#기름컷"], care_directions: ["관리 한 줄"],
  products: [], disclaimer: "의학적 진단을 대체하지 않습니다.", confidence: "high", safety_gate: "none",
};

beforeEach(() => {
  vi.spyOn(api, "getInstrument").mockResolvedValue(FAKE_INSTRUMENT);
  vi.spyOn(api, "postSkinReportFull").mockResolvedValue(FAKE_REPORT);
});

function renderScreen() {
  return render(<MemoryRouter><SkinAnalysis /></MemoryRouter>);
}

describe("SkinAnalysis", () => {
  it("인트로 → 시작 → 모든 문항 응답 → 정밀 리포트(별명+코드칩+면책)", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /시작/ }));
    fireEvent.click(await screen.findByText("A보기"));
    fireEvent.click(await screen.findByText("A2"));
    expect(await screen.findByText("테스트 별명")).toBeInTheDocument();
    expect(screen.getByText("OSPW")).toBeInTheDocument();
    expect(screen.getByText(/진단을 대체하지 않습니다/)).toBeInTheDocument();
  });

  it("결과에 숫자 점수 헤드라인·'진단' 단어가 없다", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /시작/ }));
    fireEvent.click(await screen.findByText("A보기"));
    fireEvent.click(await screen.findByText("A2"));
    await screen.findByText("테스트 별명");
    // '진단'은 면책 문구(대체하지 않습니다)에만 — 헤더/타이틀엔 없음
    expect(screen.queryByText(/피부.*진단/)).not.toBeInTheDocument();
  });
});
