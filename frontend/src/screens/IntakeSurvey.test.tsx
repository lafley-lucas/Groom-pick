/** 통합 설문 — 5문항(피부3+그루밍2) 진행, 완료 시 그루밍 저장 + 피부타입 백그라운드 확정 + /trouble 이동. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const h = vi.hoisted(() => ({
  postSkinType: vi.fn(() =>
    Promise.resolve({ skin_type: "combination", sensitive_flag: "none", steps: [] }),
  ),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, postSkinType: h.postSkinType };
});
// 카메라 프리로드는 테스트에서 no-op(WebGL 미지원).
vi.mock("../camera/useFaceLandmarker", () => ({ preloadFaceLandmarker: vi.fn() }));

import IntakeSurvey from "./IntakeSurvey";

beforeEach(() => {
  sessionStorage.clear();
  h.postSkinType.mockClear();
});

function renderSurvey() {
  return render(
    <MemoryRouter initialEntries={["/start"]}>
      <Routes>
        <Route path="/start" element={<IntakeSurvey />} />
        <Route path="/trouble" element={<div>TROUBLE</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

// 현재 화면의 첫 보기 버튼을 누른다(한 화면 한 문항 — 보기 버튼만 존재).
function pickFirst() {
  fireEvent.click(screen.getAllByRole("button")[0]);
}

describe("IntakeSurvey", () => {
  it("진행 표시가 1/5에서 시작하고, 4번째에서 그루밍 안내가 뜬다", () => {
    renderSurvey();
    expect(screen.getByText("설문 · 1/5")).toBeTruthy();
    pickFirst(); // q1
    pickFirst(); // q2
    expect(screen.getByText("설문 · 3/5")).toBeTruthy();
    pickFirst(); // q3 → 그루밍 시작
    expect(screen.getByText("설문 · 4/5")).toBeTruthy();
    expect(screen.getByText(/눈썹 정리, 할 줄 알아/)).toBeTruthy();
  });

  it("5문항을 끝내면 그루밍을 세션에 저장하고, 피부타입을 보내고, /trouble 로 간다", () => {
    renderSurvey();
    pickFirst(); // skin q1=A
    pickFirst(); // skin q2=A
    pickFirst(); // skin q3=A
    pickFirst(); // brow=can (첫 보기)
    pickFirst(); // hair=full (첫 보기) → 완료

    expect(screen.getByText("TROUBLE")).toBeTruthy();
    expect(h.postSkinType).toHaveBeenCalledWith({ q1: "A", q2: "A", q3: "A" });
    const saved = JSON.parse(sessionStorage.getItem("gp_grooming")!);
    expect(saved).toEqual({ brow: "can", hair: "full" });
  });

  it("진단이 아니라는 고정 문구를 노출한다(#8)", () => {
    renderSurvey();
    expect(screen.getByText(/진단이 아니야/)).toBeTruthy();
  });
});
