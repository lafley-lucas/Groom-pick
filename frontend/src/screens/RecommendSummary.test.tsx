/** RecommendSummary (/picks) — 피부 5단계 픽 + 눈썹 픽 모아보기, 가이드 링크, 홈 버튼. */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import type { ScanResponse, ProductCard } from "../api";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, postProductAction: () => Promise.resolve({ recorded: "link_clicked", product_id: "x" }) };
});

import RecommendSummary from "./RecommendSummary";

function prod(id: string, name: string, category: string): ProductCard {
  return { id, name, category, price_band: "₩900", source_url: "https://e.com/" + id, vendor: "올영", edu_note: null, is_starter: true };
}

function scan(overrides: Partial<ScanResponse> = {}): ScanResponse {
  return {
    branch: "S-First",
    suppress_score: true,
    prompt_version: "v",
    model: "m",
    is_face_visible: true,
    overall_score: 55,
    overall_band_label_key: "ongoing",
    overall_note: "",
    scan_id: "scan-9",
    axes: [],
    skin: {
      band: "관리 필요",
      observations: "",
      medical_routing: false,
      steps: [
        { category: "cleansing", order: 1, state: "recommend", time_of_day: "both" as const, product_primary: prod("s1", "독도 클렌저", "cleansing"), product_alt: null, rest: [] },
        { category: "moisture", order: 2, state: "owned", time_of_day: "both" as const, product_primary: null, product_alt: null, rest: [] },
      ],
    },
    eyebrow_products: [prod("e1", "올리브영 눈썹칼", "trimmer")],
    ...overrides,
  };
}

function renderAt(state: unknown) {
  function HomeProbe() {
    const l = useLocation();
    return <div>HOME at {l.pathname}</div>;
  }
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/picks", state }]}>
      <Routes>
        <Route path="/picks" element={<RecommendSummary />} />
        <Route path="/" element={<HomeProbe />} />
        <Route path="/guide/:axis" element={<div>GUIDE</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("RecommendSummary (/picks)", () => {
  it("gathers skin recommend picks + eyebrow picks (owned step excluded)", () => {
    renderAt({ scan: scan() });
    expect(screen.getByText("독도 클렌저")).toBeTruthy(); // skin recommend
    expect(screen.getByText("올리브영 눈썹칼")).toBeTruthy(); // eyebrow
    // owned 단계(moisture)는 제품이 없으므로 픽에 안 들어감 — '독도 클렌저'만 피부 픽.
    expect(screen.getAllByText(/구매하러 가기/).length).toBe(2);
  });

  it("추천이 있으면 PB '한번에 집으로' CTA를 노출한다", () => {
    renderAt({ scan: scan() });
    expect(screen.getByText(/한번에 집으로/)).toBeTruthy();
  });

  it("추천이 하나도 없으면 CTA를 숨긴다", () => {
    const empty = scan({
      skin: { band: "관리 필요", observations: "", medical_routing: false, steps: [] },
      eyebrow_products: [],
    });
    renderAt({ scan: empty });
    expect(screen.queryByText(/한번에 집으로/)).toBeNull();
  });

  it("has an eyebrow guide link to /guide/eyebrow and a home button to /", () => {
    // #3 FIX: '눈썹 따라하기 가이드'는 /guide/eyebrow 로 — 현재 열린 퀘스트(피부일 수 있음)가 아니라
    // 항상 눈썹 가이드를 보여준다.
    renderAt({ scan: scan() });
    fireEvent.click(screen.getByText(/눈썹 따라하기/));
    expect(screen.getByText("GUIDE")).toBeTruthy();
  });

  it("home button returns to /", () => {
    renderAt({ scan: scan() });
    fireEvent.click(screen.getByText("홈으로 돌아가기"));
    expect(screen.getByText(/HOME at \//)).toBeTruthy();
  });

  it("redirects to / when there is no scan state (direct/refresh)", () => {
    renderAt(undefined);
    expect(screen.getByText(/HOME at \//)).toBeTruthy();
  });

  // --- #6: '다른 추천템 보기' — 후보군(대표 외 제품)을 카테고리별로 펼친다 ---
  it("shows '다른 추천템 보기' and reveals candidate products on click", () => {
    const withCandidates = scan({
      skin: {
        band: "관리 필요",
        observations: "",
        medical_routing: false,
        steps: [
          {
            category: "suncream",
            order: 1,
            state: "recommend",
            time_of_day: "am" as const,
            product_primary: prod("p-base", "베이스 선크림", "suncream"),
            product_alt: prod("p-stick", "선스틱 후보", "suncream"),
            rest: [prod("p-rest", "세번째 선크림", "suncream")],
          },
        ],
      },
    });
    renderAt({ scan: withCandidates });

    // 대표(베이스)는 바로 보이고, 후보(선스틱/세번째)는 펼치기 전엔 숨겨져 있다.
    expect(screen.getByText("베이스 선크림")).toBeTruthy();
    expect(screen.queryByText("선스틱 후보")).toBeNull();

    fireEvent.click(screen.getByText("다른 추천템 보기"));
    // 펼치면 후보 2개(카테고리별 최대 2개)가 나타난다.
    expect(screen.getByText("선스틱 후보")).toBeTruthy();
    expect(screen.getByText("세번째 선크림")).toBeTruthy();
  });

  it("hides the '다른 추천템' button when there are no extra candidates", () => {
    renderAt({ scan: scan() }); // 기본 픽스처는 alt/rest가 없음
    expect(screen.queryByText("다른 추천템 보기")).toBeNull();
  });

  it("includes eyebrow alternatives in '다른 추천템 보기'", () => {
    const withEyebrowAlts = scan({
      eyebrow_products: [prod("e1", "와이드눈썹칼", "trimmer")],
      eyebrow_alternatives: [
        prod("e2", "전동 눈썹 정리기", "trimmer"),
        prod("e3", "눈썹 가위", "trimmer"),
      ],
    });
    renderAt({ scan: withEyebrowAlts });

    expect(screen.getByText("와이드눈썹칼")).toBeTruthy(); // 기본 픽
    expect(screen.queryByText("전동 눈썹 정리기")).toBeNull(); // 펼치기 전 숨김

    fireEvent.click(screen.getByText("다른 추천템 보기"));
    expect(screen.getByText("전동 눈썹 정리기")).toBeTruthy();
    expect(screen.getByText("눈썹 가위")).toBeTruthy();
  });

  it("shows the toggle when only eyebrow has candidates (no skin extras)", () => {
    const eyebrowOnly = scan({
      skin: { band: "관리 필요", observations: "", medical_routing: false, steps: [] },
      eyebrow_alternatives: [prod("e2", "전동 눈썹 정리기", "trimmer")],
    });
    renderAt({ scan: eyebrowOnly });
    expect(screen.getByText("다른 추천템 보기")).toBeTruthy();
  });
});
