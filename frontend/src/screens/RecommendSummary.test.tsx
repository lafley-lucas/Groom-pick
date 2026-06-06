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
        { category: "cleansing", order: 1, state: "recommend", product_primary: prod("s1", "독도 클렌저", "cleansing"), product_alt: null, rest: [] },
        { category: "moisture", order: 2, state: "owned", product_primary: null, product_alt: null, rest: [] },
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
        <Route path="/quest" element={<div>QUEST</div>} />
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

  it("has a guide link to /quest and a home button to /", () => {
    renderAt({ scan: scan() });
    fireEvent.click(screen.getByText(/눈썹 따라하기/));
    expect(screen.getByText("QUEST")).toBeTruthy();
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
});
