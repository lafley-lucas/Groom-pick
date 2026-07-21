// v2 설문 러너 — 혼합 포맷 렌더, 자동 진행/이전, payload 셰이프(리커트=value·선지형=option_id),
// 제출 후 공통 리포트 렌더. 채점·반전은 서버 권위(클라는 raw만 — F-2).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Instrument, SkinReportFull } from "../api";

const h = vi.hoisted(() => ({
  getInstrument: vi.fn(),
  postSkinReportV2: vi.fn(),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getInstrument: h.getInstrument,
    postSkinReportV2: h.postSkinReportV2,
  };
});

import SurveyV2 from "./SurveyV2";

const INST: Instrument = {
  id: "quick_male_12_v2",
  title: "테스트 instrument",
  axes: { SR: { name: "민감도", first_label: "민감", second_label: "저항" } },
  scale_labels: { "1": "전혀 아니다", "5": "정확히 그렇다" },
  questions: [
    {
      id: "q3", axis: "SR", order: 1, text: "화끈거리거나 뾰루지·붉은 점이 생긴다",
      options: [], format: "likert5",
      context: "면도하고 나면", statement: "화끈거리거나 뾰루지·붉은 점이 생긴다",
      anchors: { "1": "전혀 없다", "5": "거의 매번" },
    },
    {
      id: "q10", axis: null, order: 2, text: "지금 얼굴에 올라온 트러블은 어느 정도인가요?",
      format: "categorical",
      options: [
        { id: "none", label: "없음 / 거의 없음" },
        { id: "severe", label: "넓게 붉고 붓거나 곪고 아픔" },
      ],
    },
  ],
};

const REPORT: SkinReportFull = {
  instrument_id: "quick_male_12_v2",
  type_code: "OSPW",
  nickname: "풀옵션 관리형 지성",
  result_copy: { headline: "", tips: [] },
  axes: {
    SR: {
      axis_name: "민감도", first_label: "민감", second_label: "저항",
      pole: "S", sum: 12, strength_band: "weak", strength_label: "약함(경계)",
    },
  },
  routing: { base: "oily_sensitive", addons: [] },
  effect_tags: ["#개기름컷"],
  care_directions: ["자외선 차단을 우선해요."],
  products: [],
  disclaimer: "이 리포트는 시각 인지·관리 방향용이며 의학적 진단을 대체하지 않습니다.",
  confidence: "med",
  safety_gate: "none",
  estimate: true,
};

function renderQuick() {
  return render(
    <MemoryRouter initialEntries={["/test/quick"]}>
      <SurveyV2 track="quick" />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  h.getInstrument.mockReset().mockResolvedValue(INST);
  h.postSkinReportV2.mockReset().mockResolvedValue(REPORT);
});

describe("SurveyV2", () => {
  it("리커트 문항은 3요소 + 진행바, 선지형은 버튼 스택으로 렌더(CP-2)", async () => {
    renderQuick();
    expect(await screen.findByText("면도하고 나면")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^3점/ }));
    expect(await screen.findByText(/없음 \/ 거의 없음/)).toBeInTheDocument();
  });

  it("payload: 리커트=raw value·선지형=option_id, meta.duration 포함(F-2/§5)", async () => {
    renderQuick();
    fireEvent.click(await screen.findByRole("radio", { name: /^4점/ }));
    fireEvent.click(await screen.findByText(/없음 \/ 거의 없음/));
    await waitFor(() => expect(h.postSkinReportV2).toHaveBeenCalled());
    const [instrumentId, answers, duration] = h.postSkinReportV2.mock.calls[0];
    expect(instrumentId).toBe("quick_male_12_v2");
    expect(answers).toEqual([
      { question_id: "q3", value: 4 },
      { question_id: "q10", option_id: "none" },
    ]);
    expect(typeof duration).toBe("number");
  });

  it("이전 버튼이 마지막 답을 물리고 한 문항 돌아간다", async () => {
    renderQuick();
    fireEvent.click(await screen.findByRole("radio", { name: /^2점/ }));
    await screen.findByText(/없음 \/ 거의 없음/);
    fireEvent.click(screen.getByText("이전"));
    expect(await screen.findByText("면도하고 나면")).toBeInTheDocument();
  });

  it("제출 후 공통 리포트(추정 배지 포함)를 렌더하고 스태시한다", async () => {
    renderQuick();
    fireEvent.click(await screen.findByRole("radio", { name: /^3점/ }));
    fireEvent.click(await screen.findByText(/없음 \/ 거의 없음/));
    expect(await screen.findByText("OSPW")).toBeInTheDocument();
    expect(screen.getByText("간단 체크 기반 추정")).toBeInTheDocument();
    expect(sessionStorage.getItem("gp_type_report_v2")).toContain("OSPW");
  });

  it("스태시가 있으면 새로고침 시 설문 대신 리포트를 복원한다", async () => {
    sessionStorage.setItem("gp_type_report_v2", JSON.stringify(REPORT));
    renderQuick();
    expect(await screen.findByText("OSPW")).toBeInTheDocument();
    expect(h.getInstrument).not.toHaveBeenCalled();
  });
});
