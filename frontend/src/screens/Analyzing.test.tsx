import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Analyzing from "./Analyzing";
import { copy } from "../copy";

// F2.2: the analyzing screen is NEVER an empty spinner — it rotates through the staged phase
// copy on a ~900ms timer, and after the 8s threshold (driven by Capture, surfaced via the
// `slow` prop here) it shows the gentle "taking longer" line. Timers are faked.

function renderAnalyzing(slow?: boolean) {
  return render(
    <MemoryRouter>
      <Analyzing slow={slow} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  // Flush the interval-driven state update inside act so React doesn't warn (the rotation
  // setInterval is still pending when a non-advancing test ends).
  act(() => {
    vi.runOnlyPendingTimers();
  });
  vi.useRealTimers();
});

describe("Analyzing screen (F2.2)", () => {
  it("renders the FIRST phase line immediately (never a blank spinner)", () => {
    renderAnalyzing();
    expect(screen.getByText(`${copy.analyzing.phases[0]}…`)).toBeInTheDocument();
  });

  it("rotates to the next phase line every ~900ms", () => {
    renderAnalyzing();
    expect(screen.getByText(`${copy.analyzing.phases[0]}…`)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.getByText(`${copy.analyzing.phases[1]}…`)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.getByText(`${copy.analyzing.phases[2]}…`)).toBeInTheDocument();
  });

  it("clamps at the LAST phase (holds until the result lands)", () => {
    renderAnalyzing();
    act(() => {
      // advance well past the number of phases.
      vi.advanceTimersByTime(900 * (copy.analyzing.phases.length + 4));
    });
    const last = copy.analyzing.phases[copy.analyzing.phases.length - 1];
    expect(screen.getByText(`${last}…`)).toBeInTheDocument();
  });

  it("does NOT show the slow line by default", () => {
    renderAnalyzing(false);
    expect(screen.queryByText(copy.analyzing.slow)).not.toBeInTheDocument();
  });

  it("shows the gentle slow line once slow=true (8s threshold reached)", () => {
    renderAnalyzing(true);
    expect(screen.getByText(copy.analyzing.slow)).toBeInTheDocument();
  });

  it("always restates the #10 face-only line (analysis-adjacent)", () => {
    renderAnalyzing();
    expect(screen.getByText(copy.analyzing.faceOnly)).toBeInTheDocument();
  });
});
