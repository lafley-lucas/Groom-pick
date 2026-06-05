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

const KINDS: ScanErrorKind[] = ["network", "engine", "timeout"];

describe("ScanError screen (F2.3) — three distinct error states", () => {
  it.each(KINDS)("renders the %s-specific head/sub", (kind) => {
    renderView(kind);
    expect(screen.getByText(copy.scanError[kind].head)).toBeInTheDocument();
    expect(screen.getByText(copy.scanError[kind].sub)).toBeInTheDocument();
  });

  it("the three kinds show GENUINELY DIFFERENT headlines", () => {
    const heads = KINDS.map((k) => copy.scanError[k].head);
    expect(new Set(heads).size).toBe(KINDS.length);
  });

  it.each(KINDS)("the %s CTA recovers via a fresh capture (no dead end, §9-A)", (kind) => {
    renderView(kind);
    fireEvent.click(screen.getByText(copy.scanError[kind].cta));
    // The image was already discarded (#9/A5) — every recovery routes to /capture, never a
    // re-send of the old bytes and never a dead end.
    expect(navigateMock).toHaveBeenCalledWith("/capture");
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
