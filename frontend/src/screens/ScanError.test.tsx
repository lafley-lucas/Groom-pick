import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ScanErrorView } from "./ScanError";
import ScanError from "./ScanError";
import { copy } from "../copy";
import type { ScanErrorKind } from "../api";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

beforeEach(() => {
  navigateMock.mockReset();
});

function renderView(kind: ScanErrorKind) {
  return render(
    <MemoryRouter>
      <ScanErrorView kind={kind} />
    </MemoryRouter>,
  );
}

const ALL_KINDS: ScanErrorKind[] = [
  "network",
  "engine",
  "timeout",
  "rate_limited",
  "overloaded",
  "too_big",
];
// 재촬영이 유효한 복구인 분기(CTA → /capture). 한도초과(rate_limited)는 제외(홈으로).
const RETAKE_KINDS: ScanErrorKind[] = ["network", "engine", "timeout", "overloaded", "too_big"];

describe("ScanError screen (F2.4) — 원인별 분기", () => {
  it.each(ALL_KINDS)("renders the %s-specific head/sub", (kind) => {
    renderView(kind);
    expect(screen.getByText(copy.scanError[kind].head)).toBeInTheDocument();
    expect(screen.getByText(copy.scanError[kind].sub)).toBeInTheDocument();
  });

  it("every kind shows a GENUINELY DIFFERENT headline", () => {
    const heads = ALL_KINDS.map((k) => copy.scanError[k].head);
    expect(new Set(heads).size).toBe(ALL_KINDS.length);
  });

  it.each(RETAKE_KINDS)("the %s CTA recovers via a fresh capture (no dead end, §9-A)", (kind) => {
    renderView(kind);
    fireEvent.click(screen.getByText(copy.scanError[kind].cta));
    expect(navigateMock).toHaveBeenCalledWith("/capture");
  });

  it("rate_limited CTA goes HOME (다시 찍어도 또 막히는 악순환 방지)", () => {
    renderView("rate_limited");
    fireEvent.click(screen.getByText(copy.scanError.rate_limited.cta));
    expect(navigateMock).toHaveBeenCalledWith("/");
  });

  it("falls back to /capture when navigated with no kind (refresh/deep-link)", () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: "/scan-error" }]}>
        <ScanError />
      </MemoryRouter>,
    );
    // <Navigate to="/capture" replace /> renders nothing visible; assert no error UI leaked.
    expect(screen.queryByText(copy.scanError.network.head)).not.toBeInTheDocument();
  });
});
