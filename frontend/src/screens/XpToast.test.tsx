/** XpToast (CP-11, §8) — "+N XP" 표시, 레벨업 표기, duration 후 onDone 자동 호출. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import XpToast from "./XpToast";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("XpToast", () => {
  it("shows the awarded XP", () => {
    render(<XpToast xp={30} />);
    expect(screen.getByText("+30 XP")).toBeTruthy();
  });

  it("shows a level-up note only when leveledUp", () => {
    const { rerender } = render(<XpToast xp={50} leveledUp levelName="관리 입문" />);
    expect(screen.getByText(/관리 입문 달성/)).toBeTruthy();
    rerender(<XpToast xp={50} leveledUp={false} />);
    expect(screen.queryByText(/달성/)).toBeNull();
  });

  it("calls onDone after the duration", () => {
    const onDone = vi.fn();
    render(<XpToast xp={20} onDone={onDone} durationMs={1500} />);
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1500));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
