/** TroubleReport (CP-6a, §5.5) — 1문항 자가보고, 선택값을 /capture로 전달(이미지 없이). */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import TroubleReport from "./TroubleReport";

function CaptureProbe() {
  const loc = useLocation();
  const s = loc.state as { troubleSelfReport?: string; intakeId?: string } | null;
  return <div>{`capture trouble=${s?.troubleSelfReport} intake=${s?.intakeId}`}</div>;
}

function renderTrouble(intakeId?: string) {
  return render(
    <MemoryRouter
      initialEntries={[{ pathname: "/trouble", state: intakeId ? { intakeId } : undefined }]}
    >
      <Routes>
        <Route path="/trouble" element={<TroubleReport />} />
        <Route path="/capture" element={<CaptureProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("TroubleReport (CP-6a)", () => {
  it("renders the question, the 3 options, and the non-diagnosis note (#8)", () => {
    renderTrouble();
    expect(screen.getByText(/트러블, 얼마나/)).toBeTruthy();
    expect(screen.getByText(/없음 · 거의 없음/)).toBeTruthy();
    expect(screen.getByText(/한두 개/)).toBeTruthy();
    expect(screen.getByText(/여러 개가 넓게/)).toBeTruthy();
    expect(screen.getByText(/진단이 아니에요/)).toBeTruthy();
  });

  it("picking 'severe' forwards trouble_self_report + intakeId to /capture", () => {
    renderTrouble("intake-x");
    fireEvent.click(screen.getByText(/여러 개가 넓게/));
    expect(screen.getByText("capture trouble=severe intake=intake-x")).toBeTruthy();
  });

  it("picking 'none' forwards none", () => {
    renderTrouble();
    fireEvent.click(screen.getByText(/없음 · 거의 없음/));
    expect(screen.getByText(/capture trouble=none/)).toBeTruthy();
  });
});
