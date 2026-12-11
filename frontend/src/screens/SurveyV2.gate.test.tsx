/** v2 설문 → 결과 직전 카카오 로그인 게이트. 비로그인이면 설문을 끝낼 때마다 결과 전에 게이트,
 *  로그인돼 있으면 게이트 없이 결과 + 기기→계정 연결, 카카오 왕복 후엔 스태시로 결과 복원. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Instrument, SkinReportFull } from "../api";

const h = vi.hoisted(() => ({
  getInstrument: vi.fn(),
  postSkinReportV2: vi.fn(),
  postAuthLink: vi.fn(),
  getSession: vi.fn(),
  signIn: vi.fn(() => Promise.resolve({})),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getInstrument: h.getInstrument,
    postSkinReportV2: h.postSkinReportV2,
    postAuthLink: h.postAuthLink,
  };
});
vi.mock("../supabase", () => ({
  supabase: {
    auth: {
      getSession: h.getSession,
      signInWithOAuth: h.signIn,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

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

const SESSION = { access_token: "tok-1", user: { id: "kakao-user-1", user_metadata: { name: "테스터" } } };

function renderQuick() {
  return render(
    <MemoryRouter initialEntries={["/test/quick"]}>
      <SurveyV2 track="quick" />
    </MemoryRouter>,
  );
}

async function finishSurvey() {
  fireEvent.click(await screen.findByRole("radio", { name: /^3점/ }));
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  h.getInstrument.mockReset().mockResolvedValue(INST);
  h.postSkinReportV2.mockReset().mockResolvedValue(REPORT);
  h.postAuthLink.mockReset().mockResolvedValue({ linked: true, nickname: "테스터", avatar_url: null });
  h.getSession.mockReset().mockResolvedValue({ data: { session: null } });
  h.signIn.mockClear();
});

describe("SurveyV2 결과 전 로그인 게이트", () => {
  it("비로그인이면 설문을 끝내자마자 결과 대신 게이트가 뜬다(결과는 아직 안 보임)", async () => {
    renderQuick();
    await finishSurvey();
    expect(await screen.findByText("거의 다 됐어요!")).toBeInTheDocument();
    expect(screen.getByText(/이 타입 결과와 추천 루틴이 내 계정에 연결돼요/)).toBeInTheDocument();
    expect(screen.queryByText("OSPW")).not.toBeInTheDocument();
    // 결과는 서버 제출 + 스태시까지 끝난 상태 — 게이트는 '보기' 직전에만 선다.
    expect(h.postSkinReportV2).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("gp_type_report_v2")).toContain("OSPW");
  });

  it("카카오 버튼은 이 설문 경로로 돌아오도록 OAuth를 시작하고 복귀 경로를 적어 둔다", async () => {
    renderQuick();
    await finishSurvey();
    fireEvent.click(await screen.findByText("카카오로 로그인하고 결과 보기"));
    expect(h.signIn).toHaveBeenCalledTimes(1);
    const arg = (h.signIn.mock.calls[0] as unknown as [{ provider: string; options: { redirectTo: string } }])[0];
    expect(arg.provider).toBe("kakao");
    expect(arg.options.redirectTo).toBe(`${window.location.origin}/test/quick`);
    expect(JSON.parse(sessionStorage.getItem("gp_login_return") ?? "{}").path).toBe("/test/quick");
  });

  it("'로그인 없이'를 누르면 결과가 보이고, 새로고침해도 같은 결과엔 다시 묻지 않는다", async () => {
    const first = renderQuick();
    await finishSurvey();
    fireEvent.click(await screen.findByText("로그인 없이 결과만 볼게요"));
    expect(await screen.findByText("OSPW")).toBeInTheDocument();
    first.unmount();

    renderQuick(); // 새로고침 = 스태시 복원
    expect(await screen.findByText("OSPW")).toBeInTheDocument();
    expect(screen.queryByText("거의 다 됐어요!")).not.toBeInTheDocument();
  });

  it("건너뛴 적이 있어도 새로 설문을 끝내면 게이트가 다시 뜬다", async () => {
    sessionStorage.setItem("gp_login_gate_skipped", "1");
    renderQuick();
    await finishSurvey();
    expect(await screen.findByText("거의 다 됐어요!")).toBeInTheDocument();
  });

  it("이미 로그인돼 있으면 게이트 없이 결과를 보여주고 기기를 계정에 연결한다", async () => {
    h.getSession.mockResolvedValue({ data: { session: SESSION } });
    renderQuick();
    await finishSurvey();
    expect(await screen.findByText("OSPW")).toBeInTheDocument();
    expect(screen.queryByText("거의 다 됐어요!")).not.toBeInTheDocument();
    await waitFor(() => expect(h.postAuthLink).toHaveBeenCalledWith("tok-1"));
  });

  it("카카오에서 로그인하고 돌아오면(스태시 + 세션) 게이트 없이 결과 + 계정 연결", async () => {
    sessionStorage.setItem("gp_type_report_v2", JSON.stringify(REPORT));
    h.getSession.mockResolvedValue({ data: { session: SESSION } });
    renderQuick();
    expect(await screen.findByText("OSPW")).toBeInTheDocument();
    expect(screen.queryByText("거의 다 됐어요!")).not.toBeInTheDocument();
    expect(h.getInstrument).not.toHaveBeenCalled();
    await waitFor(() => expect(h.postAuthLink).toHaveBeenCalledWith("tok-1"));
  });

  it("카카오에서 로그인 안 하고 돌아오면(스태시만) 게이트를 다시 보여준다", async () => {
    sessionStorage.setItem("gp_type_report_v2", JSON.stringify(REPORT));
    renderQuick();
    expect(await screen.findByText("거의 다 됐어요!")).toBeInTheDocument();
    expect(h.getInstrument).not.toHaveBeenCalled();
  });

  it("세션 확인이 실패해도 결과로 가는 길은 막히지 않는다(게이트 → 로그인 없이)", async () => {
    h.getSession.mockRejectedValue(new Error("network"));
    renderQuick();
    await finishSurvey();
    fireEvent.click(await screen.findByText("로그인 없이 결과만 볼게요"));
    expect(await screen.findByText("OSPW")).toBeInTheDocument();
  });
});
