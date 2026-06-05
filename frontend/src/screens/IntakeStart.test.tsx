/** IntakeStart — 축 선택. 눈썹/피부 활성 이동, 수염류는 준비중 토스트(이동 없음). */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import IntakeStart from "./IntakeStart";

function renderStart() {
  return render(
    <MemoryRouter initialEntries={["/start"]}>
      <Routes>
        <Route path="/start" element={<IntakeStart />} />
        <Route path="/intake/:axis" element={<div>axis-choice-screen</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("IntakeStart", () => {
  it("renders eyebrow, skin, and the coming-soon (준비중) card", () => {
    renderStart();
    expect(screen.getByText("눈썹")).toBeTruthy();
    expect(screen.getByText("피부")).toBeTruthy();
    expect(screen.getByText(/수염/)).toBeTruthy();
  });

  it("tapping the locked card shows a toast and does NOT navigate", () => {
    renderStart();
    fireEvent.click(screen.getByText(/수염/));
    // 토스트 고유 문구로 단언 (카드 부제목도 '1주일 뒤'를 포함하므로 그건 피한다)
    expect(screen.getByText(/곧 열려요/)).toBeTruthy();
    expect(screen.queryByText("axis-choice-screen")).toBeNull();
  });

  it("navigates to the axis choice when an active axis is picked", () => {
    renderStart();
    fireEvent.click(screen.getByText("눈썹"));
    expect(screen.getByText("axis-choice-screen")).toBeTruthy();
  });
});
