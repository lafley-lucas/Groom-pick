import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// 결과 렌더/네비 테스트는 로그인과 무관 — supabase=null로 두어 결과 전 로그인 게이트를 우회한다.
vi.mock("../supabase", () => ({ supabase: null }));

import { pickResultScreen } from "./Result";
import type { ScanResponse } from "../api";
import { copy } from "../copy";
import { setCapturedImage, clearCapturedImage } from "../scan/capturedImage";

// The server is authoritative on the branch; pickResultScreen renders the named screen.
// We assert each branch renders its screen, and the two load-bearing constraints:
//   * S-First does NOT render the absolute number as a large headline (M5);
//   * S-Reject shows the #10 face-only line and no score.
//
// #1B: 비교(전/후) 화면(ResultRescan/RescanHold)은 '비교 퀘스트(checkAxis)'로 들어왔을 때만 렌더된다.
// 비교 화면의 동작을 검증하는 테스트는 checkAxis를 넘겨 그 경로를 재현한다(일반 재스캔은 fresh 결과로
// 라우팅됨 — 그 동작은 Result.routing.test.tsx에서 검증).

function base(overrides: Partial<ScanResponse>): ScanResponse {
  return {
    branch: "S-First",
    suppress_score: true,
    prompt_version: "vtest",
    model: "mock",
    is_face_visible: true,
    overall_score: 55,
    overall_band_label_key: "ongoing",
    overall_note: "starting point",
    scan_id: "scan-test",
    axes: [
      { axis: "eyebrow", score: 60, band_label_key: "ongoing", observations: "neat", quest: "trim strays" },
      { axis: "skin", score: 50, band_label_key: "start", observations: "some shine", quest: "use spf" },
    ],
    ...overrides,
  };
}

function renderScan(scan: ScanResponse, checkAxis?: string) {
  return render(<MemoryRouter>{pickResultScreen(scan, checkAxis)}</MemoryRouter>);
}

describe("result screen branching (server-authoritative)", () => {
  it("S-First renders the 'start here' headline + first-quest CTA", () => {
    renderScan(base({ branch: "S-First" }));
    expect(screen.getByText(copy.resultFirst.kicker)).toBeInTheDocument();
    // 공통 하단 네비(ResultActions): 이대로 진행하기 → /picks (추천템 모아보기).
    expect(screen.getByText("이대로 진행하기")).toBeInTheDocument();
  });

  it("S-First does NOT render the raw overall score (55) as text (M5)", () => {
    const { container } = renderScan(base({ branch: "S-First", overall_score: 55 }));
    // The absolute score must not be headlined anywhere on the first-result screen.
    expect(container.textContent).not.toContain("55");
  });

  it("S-First renders NO F3 marker overlay even with a stashed photo (M5 — opt-in detail only)", () => {
    // Stash a captured image as if a scan just happened; the first-result screen must STILL not
    // show the photo or any region marker (the marker is opt-in detail, never on S-First).
    setCapturedImage("BASE64BYTES");
    const { container } = renderScan(base({ branch: "S-First" }));
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("polygon")).toBeNull();
    expect(screen.queryByText(copy.faceMarker.expand)).toBeNull();
    clearCapturedImage();
  });

  it("S-LowConf shows the candor (low-accuracy) message", () => {
    // 글자 다이어트로 상단 배지·헤드는 제거했지만, candor 메시지(조명/가림 안내 + '같은 결과로
    // 진행해도 괜찮아요')는 sub 한 줄로 그대로 노출되어야 한다.
    renderScan(base({ branch: "S-LowConf" }));
    expect(screen.getByText(new RegExp(copy.resultLowConf.sub))).toBeInTheDocument();
  });

  it("S-Rescan-Hold shows the comparison-held badge (비교 퀘스트 경로)", () => {
    renderScan(base({ branch: "S-Rescan-Hold" }), "eyebrow");
    expect(screen.getByText(new RegExp(copy.rescanHold.badge))).toBeInTheDocument();
  });

  it("S-Reject shows the #10 face-only line and no score/observations", () => {
    // Pass non-null score/axes to prove the Reject screen ignores them and leaks nothing.
    const { container } = renderScan(
      base({
        branch: "S-Reject",
        is_face_visible: false,
        overall_score: 42,
        axes: [
          { axis: "eyebrow", score: 42, band_label_key: "start", observations: "x", quest: "y" },
        ],
      }),
    );
    expect(screen.getByText(copy.reject.faceOnly)).toBeInTheDocument();
    expect(container.textContent).not.toContain("42");
    expect(container.textContent).not.toContain(copy.bandLabel.start);
  });

  it("S-Rescan-Valid renders the dedicated before/after screen (⑥, 비교 퀘스트 경로)", () => {
    renderScan(
      base({
        branch: "S-Rescan-Valid",
        before_after: {
          comparable: true,
          any_improvement: false,
          axes: [
            { axis: "eyebrow", band_before: "start", band_after: "start", direction: "same", improvement: false },
            { axis: "skin", band_before: "ongoing", band_after: "ongoing", direction: "same", improvement: false },
          ],
        },
      }),
      "eyebrow",
    );
    // Nothing improved here, so the honest neutral headline (not "한 걸음") is shown (C2/#4).
    expect(screen.getByText(copy.rescanValid.headSteady)).toBeInTheDocument();
    // 공통 하단 네비(ResultActions)도 rescan 화면에 노출.
    expect(screen.getByText("이대로 진행하기")).toBeInTheDocument();
  });

  it("S-Rescan-Valid celebrates ONLY when an axis truly improved (up + comparable)", () => {
    renderScan(
      base({
        branch: "S-Rescan-Valid",
        before_after: {
          comparable: true,
          any_improvement: true,
          axes: [
            { axis: "eyebrow", band_before: "start", band_after: "ongoing", direction: "up", improvement: true },
            { axis: "skin", band_before: "ongoing", band_after: "ongoing", direction: "same", improvement: false },
          ],
        },
      }),
      "eyebrow",
    );
    // celebration present on a real improvement
    expect(screen.getByText(copy.rescanValid.celebrate)).toBeInTheDocument();
    // the steady "유지" note must NOT show when something improved
    expect(screen.queryByText(copy.rescanValid.steadyNote)).not.toBeInTheDocument();
  });

  it("S-Rescan-Valid shows '관리 완료' when the after-read meets the lenient managed bar", () => {
    renderScan(
      base({
        branch: "S-Rescan-Valid",
        before_after: {
          comparable: true,
          any_improvement: false,
          any_managed: true,
          axes: [
            { axis: "eyebrow", band_before: "ongoing", band_after: "ongoing", direction: "same", improvement: false, managed: true },
            { axis: "skin", band_before: "ongoing", band_after: "ongoing", direction: "same", improvement: false, managed: false },
          ],
        },
      }),
      "eyebrow",
    );
    // managed(관대 기준 통과) → 긍정 축하 + '관리 완료' 배지가 보인다(변화 체감).
    expect(screen.getByText(copy.rescanValid.celebrate)).toBeInTheDocument();
    expect(screen.getByText(/관리 완료/)).toBeInTheDocument();
  });

  it("S-Rescan-Valid renders a non-up axis NEUTRALLY with no blame and no number (#4/M5)", () => {
    const { container } = renderScan(
      base({
        branch: "S-Rescan-Valid",
        before_after: {
          comparable: true,
          any_improvement: false,
          // a 'down' direction must be shown neutrally as "유지 중", never "나빠"/blame.
          axes: [
            { axis: "eyebrow", band_before: "ongoing", band_after: "start", direction: "down", improvement: false },
            { axis: "skin", band_before: "ongoing", band_after: "ongoing", direction: "same", improvement: false },
          ],
        },
      }),
      "eyebrow",
    );
    // No celebration (nothing improved); the steady note carries the neutral framing.
    expect(screen.queryByText(copy.rescanValid.celebrate)).not.toBeInTheDocument();
    expect(screen.getByText(copy.rescanValid.steadyNote)).toBeInTheDocument();
    // #4: no blame wording anywhere.
    expect(container.textContent).not.toMatch(/나빠|떨어|하락|감점|나쁨/);
    // M5: no raw number is rendered on the rescan screen (the payload carries none).
    expect(container.textContent).not.toMatch(/\d/);
  });
});
