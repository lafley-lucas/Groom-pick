import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import LockedAxisCard from "./LockedAxisCard";
import { copy } from "../copy";

// F4.4 — the LockedAxisCard guarantees:
//  - NO score / band / analysis / "diagnosis" rendered (the axis has none; M5/#8),
//  - the "알림 받기" button toggles to its requested state and fires onRequestNotify,
//  - isValidated=true renders NOTHING (the axis is real now; the card disappears).
function renderCard(props: Partial<React.ComponentProps<typeof LockedAxisCard>> = {}) {
  const onRequestNotify = vi.fn();
  const utils = render(
    <ul>
      <LockedAxisCard
        axis="shave"
        isValidated={false}
        notifyRequested={false}
        onRequestNotify={onRequestNotify}
        {...props}
      />
    </ul>,
  );
  return { ...utils, onRequestNotify };
}

describe("LockedAxisCard (F4.4)", () => {
  it("renders the axis label + launch line, with NO score/band/diagnosis (M5/#8)", () => {
    const { container } = renderCard();
    expect(screen.getByText(/면도/)).toBeTruthy();
    // launch line is present (config-driven graceful copy).
    expect(screen.getByText(copy.lockedAxis.steer)).toBeTruthy();
    // no bare groomed-state number (e.g. "42점"), no diagnosis word.
    expect(container.textContent).not.toMatch(/\d{2,3}\s*점/);
    expect(container.textContent).not.toMatch(/진단|등급|점수/);
  });

  it("the notify button toggles to its requested state and fires onRequestNotify", () => {
    const { onRequestNotify } = renderCard();
    const btn = screen.getByText(copy.lockedAxis.notify);
    fireEvent.click(btn);
    expect(onRequestNotify).toHaveBeenCalledWith("shave");
  });

  it("a requested card shows the done label and disables the button (one device, one signal)", () => {
    renderCard({ notifyRequested: true });
    const btn = screen.getByText(copy.lockedAxis.notifyDone) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("renders NOTHING when the axis is validated (the card disappears, F4.4)", () => {
    const { container } = renderCard({ isValidated: true });
    // only the wrapping <ul> remains; no card content.
    expect(container.querySelector("li")).toBeNull();
    expect(screen.queryByText(/면도/)).toBeNull();
  });
});
