// 트랙 선택(§B-1) — 카드 2장, 사진 카피 0(CP-1).
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import TrackSelect from "./TrackSelect";

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={["/test"]}>
      <Routes>
        <Route path="/test" element={<TrackSelect />} />
        <Route path="/test/quick" element={<div>quick-probe</div>} />
        <Route path="/test/precision" element={<div>precision-probe</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("TrackSelect", () => {
  it("간단 12문항·정밀 64문항 카드 2장, 사진 카피 없음(CP-1)", () => {
    const { container } = renderScreen();
    expect(screen.getByText(/간단 체크 · 12문항/)).toBeInTheDocument();
    expect(screen.getByText(/정밀 리포트 · 64문항/)).toBeInTheDocument();
    expect(container.textContent).not.toContain("사진");
    expect(container.textContent).not.toContain("셀피");
    expect(container.textContent).not.toContain("카메라");
    // "진단" 금지(F-5) — 테스트/리포트 언어만.
    expect(container.textContent).not.toContain("진단");
  });

  it("카드 클릭이 각 트랙으로 간다", () => {
    renderScreen();
    fireEvent.click(screen.getByText(/간단 체크 · 12문항/));
    expect(screen.getByText("quick-probe")).toBeInTheDocument();
  });
});
