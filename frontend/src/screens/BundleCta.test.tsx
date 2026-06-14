/** BundleCta — PB '한번에 집으로' 관심 수집형 CTA: 클릭 시 GA demand 이벤트 + '신청됨' 전환. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ProductCard } from "../api";

const h = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("../ga", () => ({ trackEvent: h.trackEvent }));

import BundleCta from "./BundleCta";

function prod(id: string): ProductCard {
  return { id, name: id, category: "skin", price_band: "₩900", source_url: null, edu_note: null, is_starter: true };
}

beforeEach(() => {
  sessionStorage.clear();
  h.trackEvent.mockClear();
});

describe("BundleCta", () => {
  it("제품이 없으면 아무것도 렌더하지 않는다", () => {
    const { container } = render(<BundleCta products={[]} axisMix="" />);
    expect(container.firstChild).toBeNull();
  });

  it("클릭 시 demand 이벤트를 보내고(개수·축구성) '신청됨'으로 바뀐다", () => {
    render(<BundleCta products={[prod("a"), prod("b")]} axisMix="skin+eyebrow" />);
    const btn = screen.getByRole("button");
    expect(btn.textContent).toContain("2개 한번에 집으로");

    fireEvent.click(btn);

    expect(h.trackEvent).toHaveBeenCalledWith("bundle_intent", { count: 2, axis_mix: "skin+eyebrow" });
    expect(screen.getByText(/관심 등록됨/)).toBeTruthy();
    expect(screen.getByText(/한 번에 최저가로/)).toBeTruthy();
    // 재클릭 방지(disabled).
    expect(screen.getByRole("button").hasAttribute("disabled")).toBe(true);
  });

  it("같은 세션에 이미 신청했으면 처음부터 '신청됨' 상태", () => {
    sessionStorage.setItem("gp_bundle_intent", "1");
    render(<BundleCta products={[prod("a")]} axisMix="skin" />);
    expect(screen.getByText(/관심 등록됨/)).toBeTruthy();
  });
});
